#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Teste do seletor (widget GTK) sem abrir janela: usa um 'settings' falso.
Precisa do python do sistema e de um display:  DISPLAY=:0 /usr/bin/python3 tests/test_location_picker.py"""
import importlib.util, os, sys, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib


class FakeSettings:
    def __init__(self):
        self.v = {"language": "pt", "location": {"id": 3462377, "country": "BR", "admin1": "29",
                                                  "admin2": "5208707", "label": "Goiânia, Goiás, Brasil",
                                                  "lat": -16.67861, "lon": -49.25389}}
        self.writes, self.listeners = [], {}

    def has_key(self, k): return k in self.v
    def get_value(self, k): return self.v[k]
    def listen(self, k, cb): self.listeners.setdefault(k, []).append(cb)

    def set_value(self, k, val):
        self.v[k] = val
        self.writes.append((k, val))


def load():
    spec = importlib.util.spec_from_file_location("loc_picker", os.path.join(ROOT, "location-picker.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def pump():
    ctx = GLib.MainContext.default()
    while ctx.pending():
        ctx.iteration(False)


class T(unittest.TestCase):
    def setUp(self):
        self.m = load()
        self.s = FakeSettings()
        self.w = self.m.LocationPicker({}, "location-picker", self.s)

    def keys(self, col):
        return [r[0] for r in col.store]

    def test_initial_selection_does_not_write(self):
        self.assertEqual(self.s.writes, [])
        self.assertEqual(self.w.c_country.selected(), "BR")
        self.assertEqual(self.w.c_admin1.selected(), "29")
        self.assertEqual(self.w.c_place.selected(), "3462377")
        self.assertEqual(self.w.c_admin2.selected(), "")

    def test_cascade_and_commit(self):
        w = self.w
        w.c_country.select("US"); w._pick_country("US")
        self.assertGreater(len(self.keys(w.c_admin1)), 50)
        self.assertEqual(self.keys(w.c_place), [])                 # só carrega depois do estado
        w.c_admin1.select("TX"); w._pick_admin1("TX")
        self.assertGreater(len(self.keys(w.c_place)), 500)
        self.assertEqual(self.keys(w.c_admin2)[0], "")             # "(Todas)"
        w.c_place.entry.set_text("austin"); w._filter_place("austin")
        ks = self.keys(w.c_place)
        self.assertTrue(ks)
        w.c_place.select(ks[0]); w._pick_place(ks[0])
        k, val = self.s.writes[-1]
        self.assertEqual(k, "location")
        self.assertEqual(val["country"], "US")
        self.assertIn("lat", val); self.assertTrue(val["label"])

    def test_country_without_admin1_loads_places(self):
        w = self.w
        w._pick_country("MC")        # Mônaco
        self.assertTrue(self.keys(w.c_place) or self.keys(w.c_admin1))

    def test_global_search_jumps(self):
        w = self.w
        w.search.set_text("lisboa"); w._run_search()
        self.assertTrue(len(w.model) > 0)
        first = w.model[0]
        w._on_search_pick(w.search.get_completion(), w.model, w.model.get_iter_first())
        k, val = self.s.writes[-1]
        self.assertEqual(val["country"], "PT")
        self.assertEqual(w.c_country.selected(), "PT")

    def test_language_switch_relabels(self):
        w = self.w
        self.s.v["language"] = "en"
        w._on_language("language", "en")
        self.assertIn("Brazil", [r[1] for r in w.c_country.store])
        self.assertEqual(self.s.writes[-1][0], "location")          # o popup mostra o nome guardado
        self.assertEqual(self.s.writes[-1][1]["label"], "Goiânia, Goiás, Brazil")
        self.assertEqual(self.s.writes[-1][1]["lat"], -16.67861)


if __name__ == "__main__":
    unittest.main(verbosity=2)
