//! Turns fetched pictures into small PNGs (D-140): raster images are decoded with size limits and shrunk,
//! BIMI SVG logos are rasterized with `resvg`. The output is always a freshly encoded PNG of at most
//! [`AVATAR_PX`] square, so no remote bytes (and never SVG) reach a client.
//!
//! SVG safety: the input is capped at [`SVG_MAX_BYTES`], must be plain UTF-8 text (gzip `svgz` is refused,
//! no decompression bombs), and `usvg` gets resolvers that load nothing: `<image>` references (files,
//! URLs, `data:`) are dropped, so rendering never touches the disk or the network. Text has no fonts in
//! the worker build and is not drawn; BIMI's SVG Tiny PS profile forbids scripts and external references
//! anyway.

use std::io::Cursor;

use image::{DynamicImage, GenericImageView as _, ImageFormat, RgbaImage, imageops::FilterType};
use resvg::{tiny_skia, usvg};

/// Side of the square avatar.
pub const AVATAR_PX: u32 = 96;
/// Largest SVG logo accepted.
pub const SVG_MAX_BYTES: usize = 256 * 1024;
/// Largest raster input dimension.
pub const MAX_INPUT_PX: u32 = 4096;
/// Logos smaller than this (16 px favicons) look worse than initials and are dropped.
pub const MIN_LOGO_PX: u32 = 32;

/// How a picture is fitted into the square.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fit {
    /// A person: centre-crop to a square, then shrink.
    Cover,
    /// A logo: shrink to fit and centre on a transparent square.
    Contain,
}

fn encode_png(img: &RgbaImage) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    DynamicImage::ImageRgba8(img.clone()).write_to(&mut Cursor::new(&mut out), ImageFormat::Png).ok()?;
    Some(out)
}

fn fully_transparent(img: &RgbaImage) -> bool {
    img.pixels().all(|p| p.0[3] == 0)
}

/// Decodes a raster image (PNG, JPEG, GIF, WebP, ICO, BMP: whatever the bytes are, never trusting a
/// header), fits it into the square and re-encodes it as PNG. `None` for anything else, undecodable or
/// too large input, a logo under [`MIN_LOGO_PX`], or a blank picture.
pub fn raster_to_png(bytes: &[u8], fit: Fit) -> Option<Vec<u8>> {
    let format = match crate::fetch::sniff_image(bytes)? {
        "image/png" => ImageFormat::Png,
        "image/jpeg" => ImageFormat::Jpeg,
        "image/gif" => ImageFormat::Gif,
        "image/webp" => ImageFormat::WebP,
        "image/x-icon" => ImageFormat::Ico,
        "image/bmp" => ImageFormat::Bmp,
        _ => return None,
    };
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_INPUT_PX);
    limits.max_image_height = Some(MAX_INPUT_PX);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let img = reader.decode().ok()?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 || (fit == Fit::Contain && w.max(h) < MIN_LOGO_PX) {
        return None;
    }
    let out = match fit {
        Fit::Cover => {
            let side = w.min(h);
            let cropped = img.crop_imm((w - side) / 2, (h - side) / 2, side, side);
            let target = side.min(AVATAR_PX);
            cropped.resize_exact(target, target, FilterType::Lanczos3).to_rgba8()
        }
        Fit::Contain => {
            let scaled =
                if w.max(h) > AVATAR_PX { img.resize(AVATAR_PX, AVATAR_PX, FilterType::Lanczos3) } else { img };
            let (sw, sh) = scaled.dimensions();
            let side = sw.max(sh);
            let mut canvas = RgbaImage::new(side, side);
            image::imageops::overlay(
                &mut canvas,
                &scaled.to_rgba8(),
                i64::from((side - sw) / 2),
                i64::from((side - sh) / 2),
            );
            canvas
        }
    };
    if fully_transparent(&out) {
        return None;
    }
    encode_png(&out)
}

/// Rasterizes an SVG logo to a [`AVATAR_PX`] PNG (contained, centred, transparent background).
pub fn svg_to_png(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() > SVG_MAX_BYTES || bytes.starts_with(&[0x1f, 0x8b]) {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    // Load nothing while parsing: no files, no URLs, no embedded images.
    let opt = usvg::Options {
        resources_dir: None,
        image_href_resolver: usvg::ImageHrefResolver {
            resolve_data: Box::new(|_, _, _| None),
            resolve_string: Box::new(|_, _| None),
        },
        ..usvg::Options::default()
    };
    let tree = usvg::Tree::from_str(text, &opt).ok()?;
    let size = tree.size();
    let (w, h) = (size.width(), size.height());
    if !(w.is_finite() && h.is_finite()) || w <= 0.0 || h <= 0.0 {
        return None;
    }
    let px = AVATAR_PX as f32;
    let scale = (px / w).min(px / h);
    let dx = (px - w * scale) / 2.0;
    let dy = (px - h * scale) / 2.0;
    let mut pixmap = tiny_skia::Pixmap::new(AVATAR_PX, AVATAR_PX)?;
    resvg::render(&tree, tiny_skia::Transform::from_row(scale, 0.0, 0.0, scale, dx, dy), &mut pixmap.as_mut());
    let mut img = RgbaImage::new(AVATAR_PX, AVATAR_PX);
    for (dst, src) in img.pixels_mut().zip(pixmap.pixels()) {
        let c = src.demultiply();
        dst.0 = [c.red(), c.green(), c.blue(), c.alpha()];
    }
    if fully_transparent(&img) {
        return None;
    }
    encode_png(&img)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A solid `w`×`h` PNG.
    pub(crate) fn png(w: u32, h: u32) -> Vec<u8> {
        let img = RgbaImage::from_pixel(w, h, image::Rgba([200, 30, 40, 255]));
        encode_png(&img).unwrap()
    }

    fn dims(png: &[u8]) -> (u32, u32) {
        image::load_from_memory_with_format(png, ImageFormat::Png).unwrap().dimensions()
    }

    #[test]
    fn photos_are_cropped_square_and_shrunk() {
        let out = raster_to_png(&png(400, 300), Fit::Cover).unwrap();
        assert_eq!(dims(&out), (96, 96));
        // Small photos are not blown up.
        assert_eq!(dims(&raster_to_png(&png(40, 60), Fit::Cover).unwrap()), (40, 40));
        // JPEG in, PNG out.
        let mut jpeg = Vec::new();
        DynamicImage::ImageRgb8(image::RgbImage::from_pixel(120, 120, image::Rgb([1, 2, 3])))
            .write_to(&mut Cursor::new(&mut jpeg), ImageFormat::Jpeg)
            .unwrap();
        let out = raster_to_png(&jpeg, Fit::Cover).unwrap();
        assert!(out.starts_with(&[0x89, b'P', b'N', b'G']));
    }

    #[test]
    fn logos_are_contained_and_tiny_ones_dropped() {
        assert_eq!(dims(&raster_to_png(&png(300, 100), Fit::Contain).unwrap()), (96, 96));
        assert_eq!(dims(&raster_to_png(&png(48, 48), Fit::Contain).unwrap()), (48, 48));
        assert_eq!(raster_to_png(&png(16, 16), Fit::Contain), None, "a 16 px favicon is worse than initials");
        let blank = encode_png(&RgbaImage::new(64, 64)).unwrap();
        assert_eq!(raster_to_png(&blank, Fit::Contain), None);
    }

    #[test]
    fn refuses_non_images_and_bombs() {
        assert_eq!(raster_to_png(b"<html><body>hi</body></html>", Fit::Cover), None);
        assert_eq!(raster_to_png(b"<svg xmlns='http://www.w3.org/2000/svg'/>", Fit::Cover), None);
        assert_eq!(raster_to_png(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0], Fit::Cover), None);
        // A PNG header claiming 100000 × 100000 pixels is refused by the limits before any allocation.
        let mut huge = png(1, 1);
        huge[16..20].copy_from_slice(&100_000u32.to_be_bytes());
        huge[20..24].copy_from_slice(&100_000u32.to_be_bytes());
        assert_eq!(raster_to_png(&huge, Fit::Cover), None);
    }

    pub(crate) const LOGO_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny-ps" viewBox="0 0 100 100"><title>Example</title><rect width="100" height="100" fill="#1a73e8"/><circle cx="50" cy="50" r="30" fill="#ffffff"/></svg>"##;

    #[test]
    fn rasterizes_bimi_svg() {
        let out = svg_to_png(LOGO_SVG.as_bytes()).unwrap();
        assert!(out.starts_with(&[0x89, b'P', b'N', b'G']));
        assert_eq!(dims(&out), (96, 96));
        let img = image::load_from_memory(&out).unwrap().to_rgba8();
        assert_eq!(img.get_pixel(48, 48).0, [255, 255, 255, 255]);
        assert_eq!(img.get_pixel(2, 2).0, [0x1a, 0x73, 0xe8, 255]);
    }

    #[test]
    fn svg_loads_nothing_and_refuses_junk() {
        // An image pointing at a local file, a URL and a data: URL draws nothing: the result is blank.
        let refs = r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><image href="/etc/passwd" width="10" height="10"/><image xlink:href="https://evil.example/x.png" width="10" height="10"/><image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/></svg>"#;
        assert_eq!(svg_to_png(refs.as_bytes()), None);
        assert_eq!(svg_to_png(b"not svg"), None);
        assert_eq!(svg_to_png(&[0x1f, 0x8b, 8, 0, 0, 0]), None, "svgz is refused");
        let big = format!("<svg xmlns=\"http://www.w3.org/2000/svg\">{}</svg>", " ".repeat(SVG_MAX_BYTES));
        assert_eq!(svg_to_png(big.as_bytes()), None);
        // Entity expansion ("billion laughs") does not explode.
        let laughs = r#"<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">]><svg xmlns="http://www.w3.org/2000/svg"><text>&d;&d;&d;&d;</text></svg>"#;
        assert_eq!(svg_to_png(laughs.as_bytes()), None);
    }
}
