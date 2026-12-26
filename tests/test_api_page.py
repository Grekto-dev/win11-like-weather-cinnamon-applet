#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""A aba APIs, montada sem abrir janela:  DISPLAY=:0 /usr/bin/python3 tests/test_api_page.py"""
import copy
import importlib.util
import os
import re
import sys
import unittest

sys.dont_write_bytecode = True
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
spec = importlib.util.spec_from_file_location("api_page", os.path.join(ROOT, "api-page.py"))
page_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page_module)


class Settings:
    """O que a página usa do gravador de opções."""

    def __init__(self, **values):
        self.values = {"language": "pt", "sources": {}, "api-key": "", "openmeteo-key": "", "api-keys": {}, **values}
        self.listeners = {}
        self.writes = []

    def has_key(self, key):
        return key in self.values

    def get_value(self, key):
        return self.values.get(key)

    def set_value(self, key, value):
        self.writes.append(key)
        self.values[key] = copy.deepcopy(value)

    def listen(self, key, callback):
        self.listeners[key] = callback


def build(**values):
    settings = Settings(**values)
    return page_module.ApiPage({}, "api-page", settings), settings


class ApiPageTest(unittest.TestCase):
    def test_same_kinds_and_defaults_as_the_engine(self):
        with open(os.path.join(ROOT, "engine.js"), encoding="utf-8") as f:
            js = f.read()
        kinds = re.findall(r'"(\w+)"', re.search(r"const KINDS = \[(.*?)\];", js).group(1))
        defaults = dict(re.findall(r'(\w+): "(\w+)"', re.search(r"const DEFAULTS = \{(.*?)\};", js).group(1)))
        self.assertEqual([k for k, _t in page_module.KINDS], kinds)
        self.assertEqual(page_module.DEFAULTS, defaults)
        self.assertEqual(page_module.FALLBACK, re.search(r'const FALLBACK = "(\w+)"', js).group(1))

    def test_opening_the_page_writes_nothing(self):
        page, settings = build()
        self.assertEqual(settings.writes, [])
        self.assertEqual({k: c.get_active_id() for k, c in page.combos.items()}, page_module.DEFAULTS)
        self.assertEqual(page.used(), ["weatherapi", "openmeteo", "inmet"])

    def test_each_item_is_chosen_on_its_own_and_only_used_cards_show(self):
        page, settings = build()
        page.combos["now"].set_active_id("openweather")
        self.assertEqual(settings.values["sources"]["now"], "openweather")
        self.assertEqual(settings.values["sources"]["hours"], "weatherapi")
        self.assertTrue(page.boxes["openweather"].get_visible())
        self.assertFalse(page.boxes["apple"].get_visible())

    def test_accuweather_takes_everything_and_leaving_it_restores_the_rest(self):
        page, settings = build()
        page.combos["pollen"].set_active_id("accuweather")
        chosen = settings.values["sources"]
        self.assertEqual({chosen[k] for k in ("now", "hours", "days", "air", "pollen")}, {"accuweather"})
        self.assertEqual(chosen["alerts"], "auto")
        self.assertEqual(page.used(), ["accuweather"])
        self.assertEqual(page.combos["now"].get_active_id(), "accuweather")
        page.combos["hours"].set_active_id("metno")
        chosen = settings.values["sources"]
        self.assertEqual((chosen["hours"], chosen["now"], chosen["pollen"]), ("metno", "weatherapi", "openmeteo"))

    def test_keys_are_hidden_identifiers_are_not(self):
        page, _settings = build()
        self.assertFalse(page.boxes["openweather"].entries["key"].get_visibility())
        self.assertTrue(page.boxes["apple"].entries["teamId"].get_visibility())
        self.assertTrue(page.boxes["meteosource"].entries["plan"].get_visibility())

    def test_keys_are_saved_after_typing_stops_in_the_right_option(self):
        page, settings = build(**{"api-keys": {"tomorrow": {"key": "old"}}})
        page.boxes["openweather"].entries["key"].set_text(" abc ")
        page.boxes["weatherapi"].entries["key"].set_text("w1")
        self.assertEqual(settings.writes, [])
        page.flush()
        self.assertEqual(settings.values["api-keys"], {"tomorrow": {"key": "old"}, "openweather": {"key": "abc"}})
        self.assertEqual(settings.values["api-key"], "w1")

    def test_the_test_button_shows_the_answer_of_the_applet(self):
        page, settings = build()
        page.run_test("weatherapi")
        request = settings.values["test-request"]
        self.assertEqual(request["id"], "weatherapi")
        settings.listeners["test-result"]("test-result", {"nonce": 1, "lines": []})       # resposta antiga
        self.assertIn("Test", page.boxes["weatherapi"].result.get_text())
        settings.listeners["test-result"]("test-result", {"nonce": request["nonce"], "lines": [
            {"kinds": ["now", "air"], "ok": True, "text": "OK"}, {"kinds": ["pollen"], "ok": False, "text": "Sem plano"}]})
        text = page.boxes["weatherapi"].result.get_text()
        self.assertEqual(len(text.splitlines()), 2)
        self.assertTrue(text.startswith("✓ ") and "✗ " in text and "Sem plano" in text)


if __name__ == "__main__":
    unittest.main()
