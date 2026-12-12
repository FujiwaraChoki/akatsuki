#!/usr/bin/env python3
"""Build a native desktop release or exercise the packager on a local executable."""

import argparse
import gzip
import hashlib
import json
import os
import platform
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
BINARY = "akatsuki-desktop"
APP_ID = "vc.akatsuki.desktop"
VERSION = tomllib.loads((ROOT / "Cargo.toml").read_text())["workspace"]["package"]["version"]
# Public origins, shared with the web release. Used only by the explicit --hosted build.
HOSTED = {
    "convexUrl": "https://healthy-stoat-314.convex.cloud",
    "convexSiteUrl": "https://healthy-stoat-314.convex.site",
    "syncUrl": "https://sync.akatsuki.vc",
    "apiUrl": "https://api.akatsuki.vc",
}


def self_hosted():
    origins = {}
    for key, name in (
        ("convexUrl", "AKATSUKI_CONVEX_URL"),
        ("convexSiteUrl", "AKATSUKI_CONVEX_SITE_URL"),
        ("syncUrl", "AKATSUKI_SYNC_URL"),
        ("apiUrl", "AKATSUKI_API_URL"),
    ):
        value = os.environ.get(name, "").strip()
        if not value and key == "apiUrl":
            continue
        try:
            url = urlsplit(value)
            valid = (
                url.scheme == "https" and url.hostname and url.username is None
                and url.path in ("", "/") and "?" not in value and "#" not in value
                and "\\" not in value and not any(c.isspace() for c in value)
                and (url.port is None or url.port > 0)
            )
        except ValueError:
            valid = False
        if not valid:
            raise SystemExit(f"{name} must be a public HTTPS origin without credentials, path or query.")
        origins[key] = value.rstrip("/")
    return origins


def build(origins):
    # Cargo tracks the option_env! value, so switching installations rebuilds the binary.
    env = dict(os.environ, AKATSUKI_DESKTOP_ENDPOINTS=json.dumps(origins))
    result = subprocess.run(
        ["cargo", "build", "--release", "--locked", "-p", BINARY, "--message-format=json-render-diagnostics"],
        cwd=ROOT, env=env, check=True, stdout=subprocess.PIPE, text=True,
    )
    for line in result.stdout.splitlines():
        message = json.loads(line)
        if message.get("executable") and message["target"]["name"] == BINARY:
            return Path(message["executable"])
    raise SystemExit("Cargo did not report an akatsuki-desktop executable.")


def notices(directory):
    directory.mkdir(parents=True)
    for source in [ROOT / "LICENSE", ROOT / "THIRD_PARTY.md",
                   *sorted((ROOT / "packages/tokens/fonts").glob("OFL-*.txt"))]:
        shutil.copyfile(source, directory / source.name)


def linux_archive(binary, stage, stem):
    tree = stage / stem
    (tree / "bin").mkdir(parents=True)
    shutil.copyfile(binary, tree / "bin" / BINARY)
    apps = tree / "share/applications"
    apps.mkdir(parents=True)
    (apps / f"{APP_ID}.desktop").write_text(f"""[Desktop Entry]
Type=Application
Name=Akatsuki
GenericName=Email Client
Exec={BINARY}
Icon={APP_ID}
Terminal=false
Categories=Network;Email;
""")
    icons = tree / "share/icons/hicolor/512x512/apps"
    icons.mkdir(parents=True)
    shutil.copyfile(ROOT / "apps/landing/public/icon-512.png", icons / f"{APP_ID}.png")
    notices(tree / "share/doc" / BINARY)
    # For identical input bytes produce identical archives, independent of paths, umask and time.
    archive = stage / f"{stem}.tar.gz"
    with archive.open("wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as stream:
        with tarfile.open(fileobj=stream, mode="w") as tar:
            for path in [tree, *sorted(tree.rglob("*"))]:
                info = tar.gettarinfo(str(path), str(path.relative_to(stage)))
                info.uid = info.gid = info.mtime = 0
                info.uname = info.gname = ""
                info.mode = 0o755 if path.is_dir() or path.parent == tree / "bin" else 0o644
                if path.is_dir():
                    tar.addfile(info)
                else:
                    with path.open("rb") as source:
                        tar.addfile(info, source)
    return archive


def macos_archive(binary, stage, stem):
    app = stage / "Akatsuki.app"
    contents = app / "Contents"
    resources = contents / "Resources"
    notices(resources / "Notices")
    (contents / "MacOS").mkdir()
    executable = contents / "MacOS" / BINARY
    shutil.copyfile(binary, executable)
    executable.chmod(0o755)
    iconset = stage / "Akatsuki.iconset"
    iconset.mkdir()
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            icon = iconset / f"icon_{size}x{size}{'@2x' if scale == 2 else ''}.png"
            subprocess.run(
                ["sips", "-Z", str(size * scale), ROOT / "apps/mobile/assets/icon.png", "--out", icon],
                check=True, stdout=subprocess.DEVNULL,
            )
    subprocess.run(["iconutil", "-c", "icns", iconset, "-o", resources / "Akatsuki.icns"], check=True)
    plist = contents / "Info.plist"
    plist.write_bytes(plistlib.dumps({
        "CFBundleName": "Akatsuki",
        "CFBundleDisplayName": "Akatsuki",
        "CFBundlePackageType": "APPL",
        "CFBundleExecutable": BINARY,
        "CFBundleIdentifier": APP_ID,
        "CFBundleIconFile": "Akatsuki.icns",
        "CFBundleShortVersionString": VERSION,
        "CFBundleVersion": VERSION,
        "LSApplicationCategoryType": "public.app-category.productivity",
        "NSHighResolutionCapable": True,
        "NSMicrophoneUsageDescription": "Akatsuki uses the microphone when you dictate a message.",
    }))
    subprocess.run(["plutil", "-lint", plist], check=True)
    archive = stage / f"{stem}-unsigned.zip"
    subprocess.run(["ditto", "-c", "-k", "--keepParent", app, archive], check=True)
    return archive


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--hosted", action="store_true", help="build for the public Akatsuki service")
    modes.add_argument("--self-hosted", action="store_true", help="build with your AKATSUKI_* service URLs")
    modes.add_argument("--binary", type=Path, help="package a prebuilt local binary for a smoke test")
    parser.add_argument("--output", type=Path, default=ROOT / "dist/desktop", help="output directory")
    args = parser.parse_args()
    if sys.platform not in ("darwin", "linux"):
        parser.error("Run on Linux or macOS to package for that system.")
    binary = args.binary or build(HOSTED if args.hosted else self_hosted())
    if not binary.is_file() or not os.access(binary, os.X_OK):
        parser.error(f"Missing executable at {binary}")
    mac = sys.platform == "darwin"
    if mac:
        arch = subprocess.check_output(["lipo", "-archs", binary], text=True).strip().replace(" ", "-")
    else:
        with binary.open("rb") as source:
            header = source.read(20)
        machines = {"x86_64": 62, "aarch64": 183}
        arch = platform.machine()
        if header[:6] != b"\x7fELF\x02\x01" or int.from_bytes(header[18:20], "little") != machines.get(arch):
            parser.error("Expected a native 64-bit x86 or ARM Linux executable.")
    mode = "local" if args.binary else "hosted" if args.hosted else "self-hosted"
    stem = f"akatsuki-{VERSION}-{'macos' if mac else 'linux'}-{arch}-{mode}"
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output) as temp:
        archive = (macos_archive if mac else linux_archive)(binary, Path(temp), stem)
        with archive.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        checksum = archive.with_name(archive.name + ".sha256")
        checksum.write_text(f"{digest}  {archive.name}\n")
        for artifact in (archive, checksum):
            print(artifact.replace(args.output / artifact.name))


if __name__ == "__main__":
    main()
