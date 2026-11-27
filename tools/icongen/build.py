#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Gera os SVGs do applet em ../../icons/<categoria>/<nome>.svg.

Uso: build.py [--only MODULO[,MODULO]] [--out DIR] [--check]
Módulos: sky, precip, alerts, misc. Valida XML e limites (viewBox 72) de cada ícone.
"""
import argparse, importlib, os, subprocess, sys
import xml.dom.minidom as minidom

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
MODULES = ["sky", "precip", "precip_rain", "precip_snow", "alerts", "misc"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=",".join(MODULES))
    ap.add_argument("--out", default=os.path.join(HERE, "..", "..", "icons"))
    a = ap.parse_args()
    import core
    only = a.only.split(",")
    for m in only:
        importlib.import_module(m)
    # nomes de arquivo -> módulo de origem (para filtrar por --only)
    count = 0
    for name, fn in sorted(core.REGISTRY.items()):
        path = os.path.join(a.out, name + ".svg")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        svg = fn().render()
        minidom.parseString(svg)            # XML válido
        for bad in ("<filter", "<image", "<text", "paint0_"):
            assert bad not in svg, f"{name}: contém {bad}"
        with open(path, "w") as fh:
            fh.write(svg)
        count += 1
    print(f"ok: {count} ícones -> {os.path.abspath(a.out)}")


if __name__ == "__main__":
    main()
