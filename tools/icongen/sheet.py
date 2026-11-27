#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Folha de contato: sheet.py DIR_COM_SVGS SAIDA.png [--cols N] [--px 96]
Cada ícone aparece em --px sobre fundo claro e escuro, e em 24 px, com o nome embaixo."""
import argparse, glob, os, subprocess, tempfile
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out")
ap.add_argument("--cols", type=int, default=6); ap.add_argument("--px", type=int, default=96)
a = ap.parse_args()
files = sorted(glob.glob(os.path.join(a.src, "**", "*.svg"), recursive=True))
px, pad, lab = a.px, 10, 16
cw, ch = px + 2 * pad, px + 24 + 2 * pad + lab
rows = -(-len(files) // a.cols)
W, H = a.cols * cw, rows * ch
img = Image.new("RGB", (W, H * 2), "#F3F3F3")
d = ImageDraw.Draw(img)
d.rectangle([0, H, W, 2 * H], fill="#202020")
tmp = tempfile.mkdtemp()


def render(p, n):
    o = os.path.join(tmp, f"{n}.png")
    subprocess.run(["rsvg-convert", "-w", str(n), "-h", str(n), p, "-o", o], check=True)
    return Image.open(o).convert("RGBA")


for i, p in enumerate(files):
    r, c = divmod(i, a.cols)
    big, small = render(p, px), render(p, 24)
    name = os.path.relpath(p, a.src)[:-4]
    for bgi, fg in ((0, "#333"), (1, "#ddd")):
        x, y = c * cw + pad, bgi * H + r * ch + pad
        img.paste(big, (x, y), big)
        img.paste(small, (x + px // 2 - 12, y + px + 4), small)
        d.text((c * cw + 4, bgi * H + r * ch + ch - lab), name[-22:], fill=fg)
img.save(a.out)
print("ok", a.out, len(files))
