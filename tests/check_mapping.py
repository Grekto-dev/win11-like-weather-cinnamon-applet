#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Verifica que todo ícone referenciado pelos arquivos .js existe em icons/.
Uso: tests/check_mapping.py   (usa node, ou /home/.../node se o do PATH falhar)"""
import glob, json, os, re, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = next((n for n in (os.environ.get("NODE"), shutil.which("node"),
                         *sorted(glob.glob(os.path.expanduser("~/.hermes/tools/node-*/bin/node"))))
             if n and subprocess.run([n, "-v"], capture_output=True).returncode == 0), None)
if not NODE:
    sys.exit("node não encontrado (defina NODE=...)")

CODES = [1000, 1003, 1006, 1009, 1030, 1063, 1066, 1069, 1072, 1087, 1114, 1117, 1135, 1147, 1150, 1153,
         1168, 1171, 1180, 1183, 1186, 1189, 1192, 1195, 1198, 1201, 1204, 1207, 1210, 1213, 1216, 1219,
         1222, 1225, 1237, 1240, 1243, 1246, 1249, 1252, 1255, 1258, 1261, 1264, 1273, 1276, 1279, 1282,
         9999]
EVENTS = ["Severe Thunderstorm Warning", "Heavy rain", "Flood Warning", "Strong wind", "Extreme heat", "Cold wave",
          "Frost advisory", "Dense fog", "Hail", "Heavy snow", "Blizzard Warning", "Tropical cyclone", "Air quality alert",
          "Wildfire", "Drought", "Something else", "", "Tempestade", "Geada", "Nevoeiro", "Granizo", "Ciclone"]
LEVELS = ["yellow", "orange", "red"]

js = f"""
const {{ getConditionIcon, getAlertIcon }} = require({json.dumps(os.path.join(ROOT, "weatherMap.js"))});
const out = [];
for (const c of {CODES}) for (const d of [0, 1]) out.push(getConditionIcon(c, d));
for (const e of {json.dumps(EVENTS)}) for (const l of {json.dumps(LEVELS)}) out.push(getAlertIcon(e, l));
console.log(JSON.stringify(out));
"""
r = subprocess.run([NODE, "-e", js], capture_output=True, text=True)
if r.returncode:
    sys.exit(r.stderr)
used = set(json.loads(r.stdout))
source = "".join(open(f).read() for f in glob.glob(os.path.join(ROOT, "*.js")))
used |= set(re.findall(r'"((?:insights|air|alerts|conditions)/[\w-]+\.svg)"', source))
used |= set(re.findall(r'"([\w-]+\.svg)"', source))
used |= {f"air/aqi-{n}.svg" for n in range(1, 7)}
missing = sorted(p for p in used if not os.path.isfile(os.path.join(ROOT, "icons", p)))
print(f"{len(used)} ícones referenciados; faltando: {len(missing)}")
for m in missing:
    print("  -", m)
sys.exit(1 if missing else 0)
