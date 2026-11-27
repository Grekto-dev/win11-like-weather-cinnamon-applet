#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Gera data/locations.sqlite a partir dos dumps públicos do GeoNames (CC BY 4.0).

    python3 tools/locdb/build_db.py [--src DIR] [--out data/locations.sqlite] [--no-download]

Baixa para --src (padrão: ./.cache/geonames, ignorado pelo git) se os arquivos não existirem:
  countryInfo.txt, admin1CodesASCII.txt, admin2Codes.txt, allCountries.zip, alternateNamesV2.zip

Conteúdo do banco
  country(code, iso3, name, name_pt, continent, search)
  admin1 (country, code, name, name_pt, search)     estados / províncias / regiões
  admin2 (country, admin1, code, name, name_pt, search)   condados / departamentos / distritos
  place  (id, country, admin1, admin2, name, name_pt, search, lat, lon, pop, fcode)

Lugares incluídos: lugares povoados (classe P) que não sejam seções/bairros, ruínas ou históricos,
com população >= MIN_POP ou que sejam sede administrativa (PPLC, PPLA..PPLA5, PPLG), mesmo com
população desconhecida.
"""
import argparse, io, os, re, sqlite3, sys, time, urllib.request, zipfile

sys.path.insert(0, os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")))
from locationdb import norm   # mesma normalização da busca


def pack(*names):
    """campo de busca: |nome|ascii|apelido|… (permite achar "nome exato" com LIKE '%|q|%')."""
    seen = []
    for n in names:
        n = norm(n)
        if n and n not in seen:
            seen.append(n)
    return "|" + "|".join(seen) + "|"

BASE = "https://download.geonames.org/export/dump/"
FILES = ["countryInfo.txt", "admin1CodesASCII.txt", "admin2Codes.txt", "allCountries.zip",
         "alternateNamesV2.zip"]
MIN_POP = 500
SEATS = {"PPLC", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLA5", "PPLG"}
PLAIN = {"PPL", "PPLL", "PPLS", "PPLF"}          # entram se pop >= MIN_POP
PT_LANGS = {"pt-BR": 3, "pt": 2, "pt-PT": 1}


def download(src):
    os.makedirs(src, exist_ok=True)
    for fn in FILES:
        p = os.path.join(src, fn)
        if os.path.exists(p) and os.path.getsize(p) > 0:
            continue
        print("baixando", fn, flush=True)
        urllib.request.urlretrieve(BASE + fn, p)


def lines(path, inner=None):
    if path.endswith(".zip"):
        with zipfile.ZipFile(path) as z:
            with z.open(inner) as fh:
                for ln in io.TextIOWrapper(fh, encoding="utf-8", newline="\n"):
                    yield ln.rstrip("\n").split("\t")
    else:
        with open(path, encoding="utf-8", newline="") as fh:
            for ln in fh:
                if ln.startswith("#"):
                    continue
                yield ln.rstrip("\r\n").split("\t")


SCHEMA = """
PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE country(code TEXT PRIMARY KEY, iso3 TEXT, name TEXT, name_pt TEXT, continent TEXT,
                     search TEXT, geonameid INTEGER);
CREATE TABLE admin1(country TEXT, code TEXT, name TEXT, name_pt TEXT, search TEXT, geonameid INTEGER,
                    PRIMARY KEY(country, code));
CREATE TABLE admin2(country TEXT, admin1 TEXT, code TEXT, name TEXT, name_pt TEXT, search TEXT,
                    geonameid INTEGER, PRIMARY KEY(country, admin1, code));
CREATE TABLE place(id INTEGER PRIMARY KEY, country TEXT, admin1 TEXT, admin2 TEXT, name TEXT,
                   name_pt TEXT, search TEXT, lat REAL, lon REAL, pop INTEGER, fcode TEXT);
"""


def main():
    ap = argparse.ArgumentParser()
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.normpath(os.path.join(here, "..", ".."))
    ap.add_argument("--src", default=os.path.join(root, ".cache", "geonames"))
    ap.add_argument("--out", default=os.path.join(root, "data", "locations.sqlite"))
    ap.add_argument("--no-download", action="store_true")
    a = ap.parse_args()
    if not a.no_download:
        download(a.src)
    t0 = time.time()
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    tmp = a.out + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    db = sqlite3.connect(tmp)
    db.executescript(SCHEMA)

    # países
    countries, gid2key = {}, {}
    for r in lines(os.path.join(a.src, "countryInfo.txt")):
        if len(r) < 17 or not r[0]:
            continue
        code, iso3, name, continent, gid = r[0], r[1], r[4], r[8], int(r[16] or 0)
        countries[code] = name
        if gid:
            gid2key[gid] = ("country", code)
        db.execute("INSERT INTO country VALUES(?,?,?,?,?,?,?)", (code, iso3, name, None, continent, pack(name), gid))

    # admin1
    admin1 = set()
    for r in lines(os.path.join(a.src, "admin1CodesASCII.txt")):
        key, name, ascii_, gid = r[0], r[1], r[2], int(r[3] or 0)
        cc, _, code = key.partition(".")
        if cc not in countries:
            continue
        admin1.add((cc, code))
        gid2key[gid] = ("admin1", (cc, code))
        db.execute("INSERT INTO admin1 VALUES(?,?,?,?,?,?)", (cc, code, name, None, pack(name, ascii_), gid))

    # admin2
    for r in lines(os.path.join(a.src, "admin2Codes.txt")):
        parts = r[0].split(".")
        if len(parts) != 3 or parts[0] not in countries:
            continue
        gid = int(r[3] or 0)
        gid2key[gid] = ("admin2", tuple(parts))
        db.execute("INSERT OR IGNORE INTO admin2 VALUES(?,?,?,?,?,?,?)",
                   (parts[0], parts[1], parts[2], r[1], None, pack(r[1], r[2]), gid))

    # lugares
    n = kept = 0
    batch = []
    important = set()      # lugares que recebem apelidos de busca (nome nativo etc.)
    for r in lines(os.path.join(a.src, "allCountries.zip"), "allCountries.txt"):
        n += 1
        if len(r) < 15 or r[6] != "P":
            continue
        fc, cc = r[7], r[8]
        pop = int(r[14] or 0)
        if fc in SEATS or (fc in PLAIN and pop >= MIN_POP):
            if cc not in countries:
                continue
            gid = int(r[0])
            gid2key[gid] = ("place", gid)
            if fc in SEATS or pop >= 50000:
                important.add(gid)
            batch.append((gid, cc, r[10], r[11], r[1], None, pack(r[1], r[2]),
                          float(r[4]), float(r[5]), pop, fc))
            kept += 1
            if len(batch) >= 20000:
                db.executemany("INSERT OR IGNORE INTO place VALUES(?,?,?,?,?,?,?,?,?,?,?)", batch)
                batch.clear()
    db.executemany("INSERT OR IGNORE INTO place VALUES(?,?,?,?,?,?,?,?,?,?,?)", batch)
    print(f"allCountries: {n} linhas lidas, {kept} lugares mantidos ({time.time()-t0:.0f}s)", flush=True)

    # nomes alternativos: português (exibição) e apelidos de busca (outros idiomas / nome nativo)
    LANG_OK = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]+)?$")
    best, alias = {}, {}
    for r in lines(os.path.join(a.src, "alternateNamesV2.zip"), "alternateNamesV2.txt"):
        if len(r) < 8:
            continue
        gid = int(r[1])
        k = gid2key.get(gid)
        if k is None or r[6] == "1" or r[7] == "1":      # coloquial / histórico
            continue
        lang, nm = r[2], r[3]
        if lang in PT_LANGS:
            # prefere nome não abreviado, depois o marcado como preferido
            score = PT_LANGS[lang] * 10 + (4 if r[4] == "1" else 0) + (0 if r[5] == "1" else 6)
            if gid not in best or score > best[gid][0]:
                best[gid] = (score, nm)
        if (lang == "" or LANG_OK.match(lang)) and (
                k[0] in ("country", "admin1") or (k[0] == "place" and gid in important)):
            al = alias.setdefault(gid, set())
            if len(al) < 60:
                al.add(norm(nm))
    db.executescript("CREATE INDEX t_c ON country(geonameid); CREATE INDEX t_a1 ON admin1(geonameid);"
                     "CREATE INDEX t_a2 ON admin2(geonameid);")
    for gid, (_, nm) in best.items():
        kind, key = gid2key[gid]
        idcol = "id" if kind == "place" else "geonameid"
        db.execute(f"UPDATE {kind} SET name_pt=? WHERE {idcol}=? AND name<>?", (nm, gid, nm))
        alias.setdefault(gid, set()).add(norm(nm))   # nome em pt entra como apelido
    for gid, names in alias.items():
        kind, key = gid2key[gid]
        idcol = "id" if kind == "place" else "geonameid"
        row = db.execute(f"SELECT search FROM {kind} WHERE {idcol}=?", (gid,)).fetchone()
        have = set(row[0].strip("|").split("|")) if row else set()
        extra = "|".join(sorted(n for n in names if n and n not in have))[:600]
        if extra:
            db.execute(f"UPDATE {kind} SET search=search||?||'|' WHERE {idcol}=?", (extra, gid))

    db.executescript("DROP INDEX t_c; DROP INDEX t_a1; DROP INDEX t_a2;")
    db.executescript("""
        CREATE INDEX place_geo ON place(country, admin1, admin2);
        CREATE INDEX place_pop ON place(pop DESC);
        CREATE INDEX admin1_cc ON admin1(country);
        CREATE INDEX admin2_cc ON admin2(country, admin1);
    """)
    cnt = {t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
           for t in ("country", "admin1", "admin2", "place")}
    meta = {
        "source": "GeoNames (https://www.geonames.org/) — CC BY 4.0",
        "built_at": time.strftime("%Y-%m-%d"),
        "min_pop": str(MIN_POP),
        "counts": repr(cnt),
        "schema": "1",
    }
    db.executemany("INSERT INTO meta VALUES(?,?)", meta.items())
    db.commit()
    db.execute("VACUUM")
    db.close()
    os.replace(tmp, a.out)
    os.chmod(a.out, 0o644)
    print("pronto:", cnt, f"{os.path.getsize(a.out)/1e6:.1f} MB", f"{time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
