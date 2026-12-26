#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Tradução da página de configurações: completa e compilada. Uso: python3 tests/test_locale.py (precisa do msgfmt)"""
import gettext, io, json, os, re, subprocess, tempfile, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PO = os.path.join(ROOT, "po", "pt_BR.po")
MO = os.path.join(ROOT, "locale", "pt_BR", "LC_MESSAGES", "win11-weather@cinnamon.mo")


def compile_po():
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "x.mo")
        subprocess.run(["msgfmt", "-o", out, PO], check=True, stderr=subprocess.DEVNULL)
        with open(out, "rb") as f:
            return f.read()


class T(unittest.TestCase):
    def test_compiled_catalogue_is_up_to_date(self):
        with open(MO, "rb") as f:
            self.assertEqual(f.read(), compile_po(), "rode tools/build-locale.sh")

    def test_everything_is_translated(self):
        with open(os.path.join(ROOT, "settings-schema.json"), encoding="utf-8") as f:
            schema = json.load(f)
        texts = {s[k] for s in schema.values() for k in ("description", "tooltip", "units") if k in s}
        texts |= {o for s in schema.values() for o in s.get("options", {})}
        with open(os.path.join(ROOT, "location-picker.py"), encoding="utf-8") as f:
            texts |= {eval(m) for m in re.findall(r'\b_\(("(?:[^"\\]|\\.)*")\)', f.read())}
        self.assertGreater(len(texts), 25)
        catalog = gettext.GNUTranslations(io.BytesIO(compile_po()))._catalog
        own_names = {"Português", "English"}                # cada idioma no próprio nome
        self.assertEqual(sorted(t for t in texts - own_names if t not in catalog), [])


if __name__ == "__main__":
    unittest.main()
