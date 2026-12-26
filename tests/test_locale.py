#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Tradução da página de configurações: completa e compilada. Uso: python3 tests/test_locale.py (precisa do msgfmt)"""
import ast, gettext, io, json, os, subprocess, tempfile, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PO = os.path.join(ROOT, "po", "pt_BR.po")
MO = os.path.join(ROOT, "locale", "pt_BR", "LC_MESSAGES", "win11-weather@cinnamon.mo")


def marked(name):
    """Textos passados a _() num programa (literais colados contam como um só)."""
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        tree = ast.parse(f.read())
    return {n.args[0].value for n in ast.walk(tree) if isinstance(n, ast.Call) and getattr(n.func, "id", None) == "_"
            and isinstance(n.args[0], ast.Constant)}


def schema_texts(schema):
    layout = schema.pop("layout", {})
    texts = {part["title"] for part in layout.values() if isinstance(part, dict) and "title" in part}
    texts |= {s[k] for s in schema.values() for k in ("description", "tooltip", "units") if k in s}
    return texts | {o for s in schema.values() for o in s.get("options", {})}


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
        texts = schema_texts(schema) | marked("location-picker.py") | marked("api-page.py")
        self.assertGreater(len(texts), 45)
        catalog = gettext.GNUTranslations(io.BytesIO(compile_po()))._catalog
        own_names = {"Português", "English"}                # cada idioma no próprio nome
        self.assertEqual(sorted(t for t in texts - own_names if t not in catalog), [])


if __name__ == "__main__":
    unittest.main()
