# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Motor de consulta do banco de locais (data/locations.sqlite). Somente stdlib.

Hierarquia: país -> estado/região (admin1) -> subdivisão opcional (admin2) -> município/lugar.
Cada nível é carregado sob demanda, já filtrado pelo nível anterior; todos aceitam um filtro de texto
(sem acento, sem diferenciar maiúsculas, todas as palavras precisam aparecer).

Dados: GeoNames (https://www.geonames.org/), licença CC BY 4.0.
"""
import json
import math
import os
import re
import sqlite3
import sys
import unicodedata

DEFAULT_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "locations.sqlite")
OTHER = "-"          # "outros": lugares sem estado/região conhecido no banco


def norm(s):
    """Mesma normalização usada ao gerar o banco (tools/locdb/build_db.py)."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^0-9a-z\u0400-\u04ff\u0370-\u03ff\u0590-\u05ff\u0600-\u06ff\u0900-\u0dff\u0e00-\u0eff"
               r"\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _like(tokens):
    """cláusula AND de LIKE '%tok%' (escapando % e _ — norm() já os remove)."""
    return " AND ".join("search LIKE ?" for _ in tokens), [f"%{t}%" for t in tokens]


class LocationDB:
    def __init__(self, path=None, lang="en"):
        self.path = path or DEFAULT_DB
        if not os.path.isfile(self.path):
            raise FileNotFoundError(self.path)
        self.db = sqlite3.connect(f"file:{self.path}?mode=ro", uri=True, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lang = lang

    # ---------------- util ----------------
    def set_lang(self, lang):
        self.lang = lang

    def _pt(self):
        return (self.lang or "").lower().startswith("pt")

    def _disp(self, row):
        """nome exibido: português quando o idioma é pt e existir tradução."""
        if self._pt() and row["name_pt"]:
            return row["name_pt"]
        return row["name"]

    def _disp_admin1(self, row):
        """O GeoNames traz alguns estados com o nome por extenso ("Estado da Bahia") e outros não ("Goiás")."""
        return re.sub(r"^Estado d[aeo] ", "", self._disp(row))

    def meta(self):
        return {r["key"]: r["value"] for r in self.db.execute("SELECT key, value FROM meta")}

    def close(self):
        self.db.close()

    # ---------------- níveis ----------------
    def countries(self, text=""):
        toks = norm(text).split()
        where, args = _like(toks) if toks else ("1", [])
        rows = self.db.execute(f"SELECT code, name, name_pt FROM country WHERE {where}", args).fetchall()
        out = [(r["code"], self._disp(r)) for r in rows]
        out.sort(key=lambda x: norm(x[1]))
        return out

    def admin1(self, country, text=""):
        """estados/regiões do país. Acrescenta ('-', 'Outros') se houver lugares sem estado conhecido."""
        toks = norm(text).split()
        where, args = _like(toks) if toks else ("1", [])
        rows = self.db.execute(
            f"SELECT code, name, name_pt FROM admin1 WHERE country=? AND {where}", [country] + args).fetchall()
        out = [(r["code"], self._disp_admin1(r)) for r in rows]
        out.sort(key=lambda x: norm(x[1]))
        has_other = self.db.execute(
            "SELECT 1 FROM place WHERE country=? AND (admin1='' OR admin1 NOT IN "
            "(SELECT code FROM admin1 WHERE country=?)) LIMIT 1", (country, country)).fetchone()
        if has_other and (not toks or norm("outros others other").find(toks[0]) >= 0):
            out.append((OTHER, "Outros" if self._pt() else "Others"))
        return out

    def admin2(self, country, admin1, text=""):
        """subdivisões (condados, departamentos, municípios…) que contêm ao menos um lugar do banco."""
        if admin1 in (None, OTHER):
            return []
        toks = norm(text).split()
        where, args = _like(toks) if toks else ("1", [])
        rows = self.db.execute(
            f"SELECT code, name, name_pt FROM admin2 a WHERE country=? AND admin1=? AND {where} AND EXISTS "
            "(SELECT 1 FROM place p WHERE p.country=a.country AND p.admin1=a.admin1 AND p.admin2=a.code)",
            [country, admin1] + args).fetchall()
        out = [(r["code"], self._disp(r)) for r in rows]
        out.sort(key=lambda x: norm(x[1]))
        return out

    def places(self, country, admin1=None, admin2=None, text="", limit=1000):
        """lugares do país (opcionalmente restritos a estado/subdivisão), filtrados por texto.
        Devolve (linhas, total). Se houver mais de `limit`, vêm os mais populosos, em ordem alfabética."""
        cond, args = ["country=?"], [country]
        if admin1 == OTHER:
            cond.append("(admin1='' OR admin1 NOT IN (SELECT code FROM admin1 WHERE country=?))")
            args.append(country)
        elif admin1 is not None:
            cond.append("admin1=?")
            args.append(admin1)
        if admin2:
            cond.append("admin2=?")
            args.append(admin2)
        toks = norm(text).split()
        if toks:
            w, a = _like(toks)
            cond.append(w)
            args += a
        where = " AND ".join(cond)
        total = self.db.execute(f"SELECT COUNT(*) FROM place WHERE {where}", args).fetchone()[0]
        order = "pop DESC"
        if toks:     # prefixo primeiro
            rows = self.db.execute(
                f"SELECT * FROM place WHERE {where} ORDER BY (search LIKE ?) DESC, (search LIKE ?) DESC, "
                "pop DESC LIMIT ?", args + [f"%|{' '.join(toks)}|%", f"%|{' '.join(toks)}%", limit]).fetchall()
        else:
            rows = self.db.execute(f"SELECT * FROM place WHERE {where} ORDER BY {order} LIMIT ?",
                                   args + [limit]).fetchall()
        out = [self._place(r) for r in rows]
        out.sort(key=lambda p: norm(p["name"]))
        return out, total

    def search(self, text, country=None, limit=40):
        """busca global (ou dentro de um país); prefixo e população primeiro."""
        toks = norm(text).split()
        if not toks:
            return []
        w, a = _like(toks)
        cond, args = [w], a
        if country:
            cond.append("country=?")
            args.append(country)
        q = " ".join(toks)
        rows = self.db.execute(
            f"SELECT * FROM place WHERE {' AND '.join(cond)} "
            "ORDER BY (search LIKE ?) DESC, (search LIKE ?) DESC, pop DESC LIMIT ?",
            args + [f"%|{q}|%", f"%|{q}%", limit]).fetchall()   # nome exato > começa com > contém
        return [self._place(r) for r in rows]

    # ---------------- lugar ----------------
    def _names(self, country, admin1, admin2):
        c = self.db.execute("SELECT name, name_pt FROM country WHERE code=?", (country,)).fetchone()
        a1 = self.db.execute("SELECT name, name_pt FROM admin1 WHERE country=? AND code=?",
                             (country, admin1)).fetchone() if admin1 else None
        a2 = self.db.execute("SELECT name, name_pt FROM admin2 WHERE country=? AND admin1=? AND code=?",
                             (country, admin1, admin2)).fetchone() if admin2 else None
        return (self._disp(c) if c else country, self._disp_admin1(a1) if a1 else "", self._disp(a2) if a2 else "")

    def _place(self, r):
        cn, a1n, a2n = self._names(r["country"], r["admin1"], r["admin2"])
        d = {"id": r["id"], "name": self._disp(r), "country": r["country"], "admin1": r["admin1"],
             "admin2": r["admin2"], "lat": r["lat"], "lon": r["lon"], "pop": r["pop"],
             "country_name": cn, "admin1_name": a1n, "admin2_name": a2n}
        d["label"] = self.label(d)
        return d

    @staticmethod
    def label(p):
        parts = [p["name"]]
        if p.get("admin1_name"):
            parts.append(p["admin1_name"])
        parts.append(p["country_name"])
        return ", ".join(parts)

    def get_place(self, place_id):
        r = self.db.execute("SELECT * FROM place WHERE id=?", (place_id,)).fetchone()
        return self._place(r) if r else None

    def nearest(self, lat, lon):
        """lugar do banco mais próximo de uma coordenada, em qualquer país; None a mais de ~3 graus de todos."""
        k = math.cos(math.radians(lat)) ** 2
        r = self.db.execute(
            "SELECT * FROM place WHERE lat BETWEEN ? AND ? "
            "ORDER BY (lat-?)*(lat-?) + (lon-?)*(lon-?)*? LIMIT 1",
            (lat - 3, lat + 3, lat, lat, lon, lon, k)).fetchone()
        return self._place(r) if r and abs(r["lon"] - lon) * math.sqrt(k) <= 3 else None


if __name__ == "__main__":      # locationdb.py LAT LON [IDIOMA] -> lugar mais próximo, em JSON (usado por applet.js)
    db = LocationDB(lang=sys.argv[3]) if len(sys.argv) > 3 else LocationDB()
    print(json.dumps(db.nearest(float(sys.argv[1]), float(sys.argv[2]))))
