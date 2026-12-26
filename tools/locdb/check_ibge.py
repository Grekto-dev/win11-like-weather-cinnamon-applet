#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Confere com o IBGE o município de cada lugar do Brasil em data/locations.sqlite.

O INMET organiza os avisos por município, e alguns lugares do GeoNames trazem o código do município vizinho,
ou nenhum. Este programa escreve a tabela IBGE_FIX de alerts.js: os lugares cujo nome e cuja posição são, os
dois, de um município diferente do informado. Rode de novo se o banco for refeito.

    python3 tools/locdb/check_ibge.py        # baixa ~4 MB do IBGE; precisa só da biblioteca padrão"""
import collections
import gzip
import json
import math
import os
import re
import sqlite3
import sys
import unicodedata
import urllib.request

DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "locations.sqlite")
API = "https://servicodados.ibge.gov.br/api/"
NAMES = API + "v1/localidades/municipios?view=nivelado"
MESH = API + "v3/malhas/paises/BR?formato=application/vnd.geo%2Bjson&qualidade=intermediaria&intrarregiao=municipio"


def fetch(url):
    request = urllib.request.Request(url, headers={"Accept-Encoding": "gzip"})
    with urllib.request.urlopen(request, timeout=300) as r:
        data = r.read()
        return json.loads(gzip.decompress(data) if r.headers.get("Content-Encoding") == "gzip" else data)


def plain(name):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", (name or "").lower()).encode("ascii", "ignore").decode())


def inside(x, y, ring):
    odd = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            odd = not odd
    return odd


class Mesh:
    """Polígonos dos municípios, com um índice de quadrados de um grau."""

    def __init__(self, geojson):
        self.cells = collections.defaultdict(list)
        for feature in geojson["features"]:
            shape = feature["geometry"]
            for rings in [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]:
                xs, ys = zip(*rings[0])
                for cx in range(math.floor(min(xs)), math.floor(max(xs)) + 1):
                    for cy in range(math.floor(min(ys)), math.floor(max(ys)) + 1):
                        self.cells[cx, cy].append((str(feature["properties"]["codarea"]), rings))

    def municipality(self, lat, lon):
        for code, (outer, *holes) in self.cells[math.floor(lon), math.floor(lat)]:
            if inside(lon, lat, outer) and not any(inside(lon, lat, h) for h in holes):
                return code
        return None


def main():
    names = {str(m["municipio-id"]): m["municipio-nome"] for m in fetch(NAMES)}
    mesh = Mesh(fetch(MESH))
    db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    total = 0
    for place, admin2, name, name_pt, lat, lon in db.execute(
            "SELECT id, admin2, name, name_pt, lat, lon FROM place WHERE country='BR' ORDER BY id"):
        total += 1
        code = mesh.municipality(lat, lon)
        if code and code != admin2 and plain(names.get(code)) in (plain(name), plain(name_pt)):
            print(f'    {place}: "{code}",'.ljust(28) + f"// {name}")
    print(f"{total} lugares conferidos com {len(names)} municípios", file=sys.stderr)


if __name__ == "__main__":
    main()
