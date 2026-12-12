#!/usr/bin/env python3
"""Exercise the desktop packager without running Cargo or accessing any services."""

import hashlib
import json
import os
import runpy
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("package-desktop.py")
package = runpy.run_path(str(SCRIPT))


class DesktopPackaging(unittest.TestCase):
    @patch.dict(os.environ, {
        "AKATSUKI_CONVEX_URL": "https://db.example/",
        "AKATSUKI_CONVEX_SITE_URL": "https://auth.example",
        "AKATSUKI_SYNC_URL": "https://sync.example:8443",
        "AKATSUKI_DESKTOP_ENDPOINTS": "ignore this value",
        "UNRELATED_SECRET": "do not embed this",
    }, clear=True)
    def test_build_embeds_only_the_selected_origins(self):
        artifact = {"target": {"name": "akatsuki-desktop"}, "executable": "/build/akatsuki-desktop"}
        with patch("subprocess.run") as cargo:
            cargo.return_value.stdout = json.dumps(artifact)
            self.assertEqual(package["build"](package["self_hosted"]()), Path(artifact["executable"]))
        self.assertIn("--locked", cargo.call_args.args[0])
        self.assertIn("--release", cargo.call_args.args[0])
        embedded = cargo.call_args.kwargs["env"]["AKATSUKI_DESKTOP_ENDPOINTS"]
        self.assertEqual(json.loads(embedded), {
            "convexUrl": "https://db.example",
            "convexSiteUrl": "https://auth.example",
            "syncUrl": "https://sync.example:8443",
        })
        os.environ["AKATSUKI_API_URL"] = "https://api.example"
        self.assertEqual(package["self_hosted"]()["apiUrl"], "https://api.example")

    @patch.dict(os.environ, {
        "AKATSUKI_CONVEX_URL": "https://db.example",
        "AKATSUKI_CONVEX_SITE_URL": "https://auth.example",
    }, clear=True)
    def test_refuses_missing_or_unsafe_worker_urls_without_echoing_values(self):
        for value in ("", "http://sync.example", "https://user:secret@sync.example",
                      "https://sync.example/secret", "https://sync.example?secret", "https://sync.example#secret",
                      "https://sync.example:99999", "https://sync.example\\secret"):
            with self.subTest(url=value), self.assertRaises(SystemExit) as error:
                os.environ["AKATSUKI_SYNC_URL"] = value
                package["self_hosted"]()
            self.assertIn("AKATSUKI_SYNC_URL", str(error.exception))
            self.assertNotIn("secret", str(error.exception))

    @unittest.skipUnless(sys.platform == "linux", "requires a native ELF executable")
    def test_linux_archive_and_checksum_are_reproducible(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Exercise --binary with a small native executable. No GUI or Rust build needed.
            binary = Path("/bin/true")
            outputs = []
            for name in ("one", "two"):
                out = Path(tmp) / name
                subprocess.run([sys.executable, SCRIPT, "--binary", binary, "--output", out],
                               check=True, stdout=subprocess.DEVNULL)
                archive, = out.glob("*-linux-*-local.tar.gz")
                checksum = out / (archive.name + ".sha256")
                digest = hashlib.sha256(archive.read_bytes()).hexdigest()
                self.assertEqual(checksum.read_text(), f"{digest}  {archive.name}\n")
                outputs.append(digest)
            self.assertEqual(outputs[0], outputs[1])
            folder = archive.name.removesuffix(".tar.gz")
            with tarfile.open(archive) as tar:
                for entry in tar:
                    self.assertEqual((entry.uid, entry.gid, entry.mtime), (0, 0, 0))
                executable = tar.getmember(f"{folder}/bin/akatsuki-desktop")
                self.assertEqual(executable.mode, 0o755)
                self.assertEqual(tar.extractfile(executable).read(), binary.read_bytes())
                share = f"{folder}/share"
                launcher = tar.extractfile(f"{share}/applications/vc.akatsuki.desktop.desktop").read()
                self.assertIn(b"Exec=akatsuki-desktop\n", launcher)
                self.assertIn(b"Icon=vc.akatsuki.desktop\n", launcher)
                self.assertIn(f"{share}/icons/hicolor/512x512/apps/vc.akatsuki.desktop.png", tar.getnames())
                for name in ("LICENSE", "THIRD_PARTY.md", "OFL-Geist.txt", "OFL-GeistMono.txt",
                             "OFL-InstrumentSerif.txt"):
                    self.assertIn(f"{share}/doc/akatsuki-desktop/{name}", tar.getnames())


if __name__ == "__main__":
    unittest.main()
