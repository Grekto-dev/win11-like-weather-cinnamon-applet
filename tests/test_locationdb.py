#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Testes do motor de locais (data/locations.sqlite). Uso: python3 tests/test_locationdb.py"""
import json, os, re, subprocess, sys, time, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
from locationdb import LocationDB, OTHER, norm


class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pt = LocationDB(lang="pt")
        cls.en = LocationDB(lang="en")

    def test_norm(self):
        self.assertEqual(norm("  São  Paulo-SP! "), "sao paulo sp")
        self.assertEqual(norm("Москва"), "москва")

    def test_counts(self):
        m = eval(self.pt.meta()["counts"])
        self.assertGreaterEqual(m["country"], 240)
        self.assertGreaterEqual(m["admin1"], 3500)
        self.assertGreaterEqual(m["place"], 200000)

    def test_cascade_brazil(self):
        c = dict(self.pt.countries())
        self.assertEqual(c["BR"], "Brasil")
        a1 = dict(self.pt.admin1("BR"))
        self.assertEqual(len(a1), 27)                     # 26 estados + DF
        self.assertEqual([n for n in a1.values() if n.startswith("Estado ")], [])
        self.assertEqual(self.pt.search("salvador", country="BR", limit=1)[0]["label"], "Salvador, Bahia, Brasil")
        rows, total = self.pt.places("BR", "29")          # Goiás
        self.assertTrue(240 <= total <= 260, total)       # 246 municípios
        self.assertIn("Goiânia", [p["name"] for p in rows])

    def test_municipality_fixes_still_apply(self):
        """A tabela IBGE_FIX de alerts.js corrige este banco: se ele for refeito, tools/locdb/check_ibge.py."""
        with open(os.path.join(ROOT, "alerts.js"), encoding="utf-8") as f:
            fixes = re.findall(r'^    (\d+): "(\d{7})",', f.read(), re.M)
        self.assertGreater(len(fixes), 40)
        for place, code in fixes:
            found = self.pt.get_place(int(place))
            self.assertEqual(found["country"], "BR")
            self.assertNotEqual(found["admin2"], code, f"{found['label']}: correção desnecessária")

    def test_nearest(self):
        self.assertEqual(self.pt.nearest(-16.7, -49.3)["admin2"], "5208707")
        self.assertEqual(self.pt.nearest(38.72, -9.14)["country"], "PT")
        self.assertIsNone(self.pt.nearest(0, -30), "no meio do Atlântico")
        out = subprocess.run([sys.executable, os.path.join(ROOT, "locationdb.py"), "-23.55", "-46.63"],
                             capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out)["id"], 3448439, "como o applet chama")

    def test_filters(self):
        self.assertEqual([k for k, _ in self.pt.countries("brasil")], ["BR"])
        self.assertEqual([n for _, n in self.pt.admin1("BR", "goias")], ["Goiás"])
        rows, total = self.pt.places("BR", "29", None, "goian")
        self.assertTrue(rows and all("goian" in norm(p["name"]) for p in rows))

    def test_admin2_and_other(self):
        a2 = self.pt.admin2("US", "TX")
        self.assertGreater(len(a2), 100)
        rows, total = self.pt.places("US", "TX", a2[0][0])
        self.assertGreater(total, 0)
        self.assertEqual(self.pt.admin2("US", None), [])

    def test_limit(self):
        rows, total = self.pt.places("US", None, None, "", limit=50)
        self.assertEqual(len(rows), 50)
        self.assertGreater(total, 10000)

    def test_search(self):
        self.assertEqual(self.pt.search("goiania")[0]["label"], "Goiânia, Goiás, Brasil")
        self.assertIn("Tóquio", self.pt.search("東京")[0]["name"])
        self.assertTrue(self.pt.search("moskva")[0]["country"] in ("RU", "TJ"))
        self.assertEqual(self.pt.search("zzzzqqqq"), [])
        self.assertEqual(self.pt.search(""), [])

    def test_language(self):
        self.assertEqual(self.en.get_place(3462377)["label"], "Goiânia, Goiás, Brazil")
        self.assertEqual(self.pt.get_place(3462377)["label"], "Goiânia, Goiás, Brasil")

    def test_every_country_with_places_has_reachable_places(self):
        # para todo país: soma dos lugares por estado + "outros" == total de lugares do país
        for code, _n in self.en.countries():
            _, tot = self.en.places(code)
            if not tot:
                continue
            s = sum(self.en.places(code, k)[1] for k, _x in self.en.admin1(code))
            self.assertEqual(s, tot, code)

    def test_speed(self):
        def queries():
            self.pt.search("san")
            self.pt.places("US", None, None, "spring")
        queries()                       # traz o banco do disco: o que se mede é a consulta
        t = time.time()
        queries()
        self.assertLess(time.time() - t, 1.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
