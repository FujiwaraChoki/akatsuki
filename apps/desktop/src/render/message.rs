//! A message body from its raw RFC 822 bytes: parsed and sanitized locally with `crates/mime`
//! (the same sanitizer version as the worker, §14.3), laid out for the native renderer, and kept
//! as sanitized HTML for "Open original".

use std::collections::HashMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use akatsuki_core::model::{ListUnsubscribe, find_verification_code};
use akatsuki_core::wire::worker::AttachmentMeta;
use akatsuki_mime::sanitize::tree_to_text;
use akatsuki_mime::{
    MimeError, RemoteImagePolicy, SANITIZER_VERSION, SanitizeOptions, parse_message, part_content, sanitize_html,
};

use super::body::{Layout, layout_html, layout_text};
use crate::ui::body::DecodedImages;

/// Inline (`cid:`) images up to this size are shown.
pub const MAX_INLINE_IMAGE_BYTES: u64 = 2 * 1024 * 1024;

/// A rendered body.
#[derive(Clone, Debug)]
pub struct Rendered {
    /// Sanitized HTML, when the message has an HTML part.
    pub html: Option<String>,
    /// Plain text (the text part, or text extracted from the HTML).
    pub text: Option<String>,
    /// Native layout.
    pub layout: Layout,
    /// Attachments (not inline images).
    pub attachments: Vec<AttachmentMeta>,
    /// Remote images that are blocked.
    pub remote_images: u32,
    /// Tracking pixels removed.
    pub trackers: u32,
    /// Inline images: part id → (MIME type, bytes).
    pub inline_images: HashMap<String, (String, Vec<u8>)>,
    /// Pre-decoded GPUI images for `cid:` and `data:` sources.
    pub decoded_images: DecodedImages,
    /// `List-Unsubscribe`.
    #[allow(dead_code)]
    pub list_unsubscribe: Option<ListUnsubscribe>,
    /// The one-time code of a sign-in or verification email, found once here for the reader's
    /// "Copy code" card.
    pub verification_code: Option<String>,
    /// [`SANITIZER_VERSION`] used.
    pub sanitizer_version: u32,
}

fn split_header_body(raw: &[u8]) -> Option<(&[u8], &[u8])> {
    if let Some(rest) = raw.strip_prefix(b"\r\n") {
        return Some((&[], rest));
    }
    if let Some(rest) = raw.strip_prefix(b"\n") {
        return Some((&[], rest));
    }
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'\n' {
            if raw.get(i + 1) == Some(&b'\n') {
                return Some((&raw[..i], &raw[i + 2..]));
            }
            if raw.get(i + 1..i + 3) == Some(b"\r\n") {
                let hdr_end = if i > 0 && raw[i - 1] == b'\r' { i - 1 } else { i };
                return Some((&raw[..hdr_end], &raw[i + 3..]));
            }
        }
        i += 1;
    }
    None
}

fn parse_part_headers(headers: &[u8]) -> (Option<String>, Option<String>) {
    let mut content_type: Option<String> = None;
    let mut cte: Option<String> = None;
    let mut cur_name: Option<String> = None;
    let mut cur_val = String::new();
    let flush = |name: &mut Option<String>, val: &mut String, ct: &mut Option<String>, te: &mut Option<String>| {
        if let Some(n) = name.take() {
            if n.eq_ignore_ascii_case("content-type") && ct.is_none() {
                *ct = Some(val.trim().to_owned());
            } else if n.eq_ignore_ascii_case("content-transfer-encoding") && te.is_none() {
                *te = Some(val.trim().to_owned());
            }
        }
        val.clear();
    };
    for line in headers.split(|&b| b == b'\n') {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.starts_with(b" ") || line.starts_with(b"\t") {
            if cur_name.is_some() {
                cur_val.push(' ');
                cur_val.push_str(String::from_utf8_lossy(line).trim());
            }
            continue;
        }
        flush(&mut cur_name, &mut cur_val, &mut content_type, &mut cte);
        if let Some(colon) = line.iter().position(|&b| b == b':') {
            cur_name = Some(String::from_utf8_lossy(&line[..colon]).trim().to_owned());
            cur_val.push_str(String::from_utf8_lossy(&line[colon + 1..]).trim());
        }
    }
    flush(&mut cur_name, &mut cur_val, &mut content_type, &mut cte);
    (content_type, cte)
}

fn parse_content_type(ct: &str) -> (String, Option<String>) {
    let mut parts = ct.split(';');
    let mime = parts.next().unwrap_or("").trim().to_ascii_lowercase();
    let mut boundary = None;
    if mime.starts_with("multipart/") {
        for param in parts {
            let param = param.trim();
            if let Some((k, v)) = param.split_once('=')
                && k.trim().eq_ignore_ascii_case("boundary")
            {
                let v = v.trim();
                let unquoted = if let Some(inner) = v.strip_prefix('"') {
                    inner.split('"').next().unwrap_or("")
                } else {
                    v.split_whitespace().next().unwrap_or("")
                };
                if !unquoted.is_empty() {
                    boundary = Some(unquoted.to_owned());
                    break;
                }
            }
        }
    }
    (mime, boundary)
}

fn split_multipart<'a>(body: &'a [u8], boundary: &str) -> Vec<&'a [u8]> {
    let mut delim = Vec::with_capacity(boundary.len() + 2);
    delim.extend_from_slice(b"--");
    delim.extend_from_slice(boundary.as_bytes());

    let mut out = Vec::new();
    let mut part_start: Option<usize> = None;
    let mut pos = 0;
    while pos <= body.len() {
        let line_start = pos;
        let line_end = match body[pos..].iter().position(|&b| b == b'\n') {
            Some(off) => pos + off,
            None => body.len(),
        };
        let next_pos = if line_end < body.len() { line_end + 1 } else { body.len() + 1 };
        let line = body[line_start..line_end].strip_suffix(b"\r").unwrap_or(&body[line_start..line_end]);
        if let Some(rest) = line.strip_prefix(delim.as_slice()) {
            let closing = rest.starts_with(b"--");
            let opening = !closing && rest.iter().all(|b| b.is_ascii_whitespace());
            if opening || closing {
                if let Some(start) = part_start {
                    // RFC 2046 §5.1.1: the CRLF/LF immediately preceding the boundary belongs to the delimiter.
                    let mut end = line_start;
                    if end > start && body[end - 1] == b'\n' {
                        end -= 1;
                        if end > start && body[end - 1] == b'\r' {
                            end -= 1;
                        }
                    }
                    out.push(&body[start..end]);
                }
                if closing {
                    break;
                }
                part_start = Some(next_pos.min(body.len()));
            }
        }
        pos = next_pos;
    }
    out
}

fn decode_part_body(body: &[u8], cte: Option<&str>) -> Option<Vec<u8>> {
    let enc = cte.unwrap_or("").trim().to_ascii_lowercase();
    match enc.as_str() {
        "" | "7bit" | "8bit" | "binary" => Some(body.to_vec()),
        "base64" => {
            let compact: Vec<u8> = body.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
            STANDARD.decode(&compact).ok()
        }
        _ => None,
    }
}

fn walk_mime(
    raw: &[u8],
    prefix: &str,
    depth: u32,
    wanted: &HashMap<&str, &str>,
    out: &mut HashMap<String, (String, Vec<u8>)>,
) {
    if depth > 32 || out.len() == wanted.len() {
        return;
    }
    let Some((headers, body)) = split_header_body(raw) else { return };
    let (ct, cte) = parse_part_headers(headers);
    let (mime, boundary) = ct.as_deref().map(parse_content_type).unwrap_or_default();
    if mime.starts_with("multipart/")
        && let Some(boundary) = boundary
    {
        for (i, child) in split_multipart(body, &boundary).into_iter().enumerate() {
            let path = if prefix.is_empty() { format!("{}", i + 1) } else { format!("{prefix}.{}", i + 1) };
            walk_mime(child, &path, depth + 1, wanted, out);
            if out.len() == wanted.len() {
                return;
            }
        }
        return;
    }
    let path = if prefix.is_empty() { "1" } else { prefix };
    if let Some(&expected_mime) = wanted.get(path)
        && mime == expected_mime
        && let Some(bytes) = decode_part_body(body, cte.as_deref())
    {
        out.insert(path.to_owned(), (mime, bytes));
    }
}

fn extract_inline_parts(raw: &[u8], wanted: &HashMap<&str, &str>, out: &mut HashMap<String, (String, Vec<u8>)>) {
    walk_mime(raw, "", 0, wanted, out);
}

/// Parses, sanitizes and lays out a raw message.
pub fn render_raw(raw: &[u8]) -> Result<Rendered, MimeError> {
    let parsed = parse_message(raw)?;
    let opts = SanitizeOptions { remote_images: RemoteImagePolicy::Original, cid_map: parsed.cid_map.clone() };
    let sanitized = parsed.html.as_deref().map(|h| sanitize_html(h, &opts));
    let text = parsed.text.clone().or_else(|| sanitized.as_ref().map(|s| tree_to_text(&s.tree)));
    let layout = match &sanitized {
        Some(s) => layout_html(&s.tree),
        None => {
            let t = text.clone().unwrap_or_default();
            let q = akatsuki_mime::quote::text_quote_start(&t);
            layout_text(&t, q)
        }
    };
    let inline_specs: Vec<_> = parsed
        .attachments
        .iter()
        .filter(|a| a.inline && a.mime_type.starts_with("image/") && a.size <= MAX_INLINE_IMAGE_BYTES)
        .collect();
    let mut inline_images = HashMap::with_capacity(inline_specs.len());
    if !inline_specs.is_empty() {
        let wanted: HashMap<&str, &str> =
            inline_specs.iter().map(|a| (a.part_id.as_str(), a.mime_type.as_str())).collect();
        extract_inline_parts(raw, &wanted, &mut inline_images);
        for a in inline_specs {
            if !inline_images.contains_key(&a.part_id)
                && let Ok(Some(part)) = part_content(raw, &a.part_id)
            {
                inline_images.insert(a.part_id.clone(), (part.mime_type, part.bytes));
            }
        }
    }
    let decoded_images = DecodedImages::build(&inline_images, &layout);
    let html = sanitized.as_ref().map(|s| s.html.clone());
    let subject = Some(parsed.subject.as_str()).filter(|s| !s.trim().is_empty());
    let verification_code = find_verification_code(subject, text.as_deref(), html.as_deref());
    Ok(Rendered {
        html,
        text,
        layout,
        attachments: parsed.attachments.iter().filter(|a| !a.inline).cloned().collect(),
        remote_images: sanitized.as_ref().map_or(0, |s| s.remote_image_count),
        trackers: sanitized.as_ref().map_or(0, |s| s.trackers_removed),
        inline_images,
        decoded_images,
        list_unsubscribe: parsed.list_unsubscribe,
        verification_code,
        sanitizer_version: SANITIZER_VERSION,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::body::Block;

    #[test]
    fn renders_html_and_plain_messages() {
        let raw = b"From: Ada <ada@example.com>\r\nSubject: Hi\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello plain\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello <b>html</b></p><img src=\"https://x.example/a.png\"><script>bad()</script>\r\n--b--\r\n";
        let r = render_raw(raw).unwrap();
        assert!(r.html.as_deref().unwrap().contains("Hello"));
        assert!(!r.html.as_deref().unwrap().contains("script"));
        assert_eq!(r.text.as_deref().map(str::trim), Some("Hello plain"));
        assert_eq!(r.remote_images, 1);
        assert!(matches!(&r.layout.blocks[0], Block::Para(p) if p.text == "Hello html"));

        let r =
            render_raw(b"From: a@b.c\r\nSubject: x\r\n\r\nLine one\r\n\r\nOn Mon, Bo wrote:\r\n> quoted\r\n").unwrap();
        assert!(r.html.is_none());
        assert_eq!(r.layout.blocks.len(), 1);
        assert!(!r.layout.quoted.is_empty());
        assert_eq!(r.verification_code, None, "ordinary mail has no code");
    }

    #[test]
    fn finds_the_verification_code_once() {
        let raw = b"From: Acme <no-reply@acme.example>\r\nSubject: Your Acme sign-in code\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHi,\r\n\r\nYour verification code is 282543. It expires in 10 minutes.\r\n";
        let r = render_raw(raw).unwrap();
        assert_eq!(r.verification_code.as_deref(), Some("282543"));
    }

    #[test]
    fn extracts_multiple_inline_images_in_single_pass_and_caches_decoded_images() {
        let png1: &[u8] = b"\x89PNG\r\n\x1a\nfirst-image-bytes";
        let png2: &[u8] = b"\x89PNG\r\n\x1a\nsecond-image-bytes";
        let b1 = STANDARD.encode(png1);
        let b2 = STANDARD.encode(png2);
        let data_uri = format!("data:image/png;base64,{b1}");
        let raw = format!(
            "From: Ada <ada@example.com>\r\n\
             Subject: Images\r\n\
             MIME-Version: 1.0\r\n\
             Content-Type: multipart/mixed; boundary=\"outer\"\r\n\
             \r\n\
             --outer\r\n\
             Content-Type: multipart/related; boundary=\"inner\"\r\n\
             \r\n\
             --inner\r\n\
             Content-Type: text/html; charset=utf-8\r\n\
             \r\n\
             <p>Look</p><img src=\"cid:img1\"><img src=\"cid:img2\"><img src=\"{data_uri}\">\r\n\
             --inner\r\n\
             Content-Type: image/png\r\n\
             Content-ID: <img1>\r\n\
             Content-Transfer-Encoding: base64\r\n\
             \r\n\
             {b1}\r\n\
             --inner\r\n\
             Content-Type: image/png\r\n\
             Content-ID: <img2>\r\n\
             Content-Transfer-Encoding: base64\r\n\
             \r\n\
             {b2}\r\n\
             --inner--\r\n\
             --outer--\r\n"
        );
        let raw = raw.as_bytes();
        let parsed = parse_message(raw).unwrap();
        let wanted: HashMap<&str, &str> = parsed
            .attachments
            .iter()
            .filter(|a| a.inline)
            .map(|a| (a.part_id.as_str(), a.mime_type.as_str()))
            .collect();
        assert_eq!(wanted.len(), 2);
        let mut extracted = HashMap::new();
        extract_inline_parts(raw, &wanted, &mut extracted);
        assert_eq!(extracted.len(), 2);
        for (part_id, (mime, bytes)) in &extracted {
            let reference = part_content(raw, part_id).unwrap().unwrap();
            assert_eq!(mime, &reference.mime_type);
            assert_eq!(bytes, &reference.bytes);
        }

        let r = render_raw(raw).unwrap();
        assert_eq!(r.inline_images.len(), 2);
        assert_eq!(r.decoded_images.cid.len(), 2);
        assert_eq!(r.decoded_images.data.len(), 1);
        assert!(r.decoded_images.data.contains_key(&data_uri));
        assert_eq!(r.text.as_deref().map(str::trim), Some("Look"));
    }
}
