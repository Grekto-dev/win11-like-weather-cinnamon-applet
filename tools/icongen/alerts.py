# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Alertas meteorológicos (categoria alerts/): 16 glifos x 3 níveis = 48 ícones.

Cada ícone = badge (squircle com degradê da cor do nível) + glifo branco (marrom no amarelo).
Os glifos são funções `glifo(c, bg) -> str` que desenham em coordenadas CENTRADAS (0,0 = centro
do badge, extensão ~ ±24) e recebem a cor do glifo `c` e a "cor de recorte" `bg`
(um paint que reproduz o fundo do badge, usado nos vãos/halos para separar formas sobrepostas).
Um laço no fim do arquivo registra os 3 níveis de cada glifo.
"""
import math
from core import *

# ---------------- parâmetros do estilo ----------------
BADGE = (3, 3, 66, 66, 21)          # x, y, w, h, raio (squircle grande)
LEVELS = {                          # nível -> (topo, base, cor do glifo)
    "yellow": ("#FFC21A", "#F5A000", "#4A3200"),
    "orange": ("#FF8F33", "#E05A08", "#FFFFFF"),
    "red":    ("#F0585A", "#C62828", "#FFFFFF"),
}
HALO = 3.2        # largura do vão entre formas sobrepostas
BG = "url(#badge-cut)"   # paint do fundo, no espaço centrado (ver make())


# ---------------- primitivas de glifo (devolvem strings SVG) ----------------
def _n(*vals):
    return " ".join(f(v) for v in vals)


def rrect(x, y, w, h, r, fill):
    return f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" rx="{f(r)}" fill="{fill}"/>'


def circ(cx, cy, r, fill):
    return f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="{fill}"/>'


def shape(d, fill):
    return f'<path d="{d}" fill="{fill}"/>'


def stroke(d, color, w):
    """Traço grosso de pontas redondas (linha = forma preenchida de largura w)."""
    return (f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{f(w)}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


def poly(pts, fill, rad=2.0):
    return shape(rounded_poly(pts, rad), fill)


def drop_shape(cx, cy, w, h, tilt, fill):
    r = w / 2
    t, c = -h / 2, h / 2 - r
    d = (f'M0 {f(t)}C{f(r * .25)} {f(t + (c - t) * .35)} {f(r)} {f(c - r * .9)} {f(r)} {f(c)}'
         f'A{f(r)} {f(r)} 0 0 1 {f(-r)} {f(c)}'
         f'C{f(-r)} {f(c - r * .9)} {f(-r * .25)} {f(t + (c - t) * .35)} 0 {f(t)}Z')
    return f'<path transform="translate({f(cx)} {f(cy)}) rotate({tilt})" d="{d}" fill="{fill}"/>'


def cloud_g(c, bg, dx=0, dy=0, s=1.0, halo=True):
    """Nuvem do glifo (união de base + 3 círculos), com halo do fundo ao redor."""
    parts = ('<rect x="-22" y="-2" width="44" height="16" rx="8"/>'
             '<circle cx="-11" cy="2" r="9"/><circle cx="2" cy="-5" r="13.5"/>'
             '<circle cx="14" cy="3.5" r="8.5"/>')
    out = f'<g transform="translate({f(dx)} {f(dy)}) scale({f(s)})">'
    if halo:
        out += (f'<g fill="{bg}" stroke="{bg}" stroke-width="{f(2 * HALO / s)}" '
                f'stroke-linejoin="round">{parts}</g>')
    return out + f'<g fill="{c}">{parts}</g></g>'


def wave_h(y, amp=3.2, x0=-24, step=12.0, n=4):
    d = f"M{f(x0)} {f(y)}Q{f(x0 + step / 2)} {f(y - amp * 2)} {f(x0 + step)} {f(y)}"
    for i in range(n - 1):
        d += f"T{f(x0 + step * (i + 2))} {f(y)}"
    return d


def flake(c, bg, cx=0, cy=0, R=22.0, w=5.5, branch=True, halo=0.0):
    """Floco: 3 eixos (6 braços) + ramos em V + miolo. halo>0 desenha antes um vão do fundo."""
    d = ""
    for i in range(6):
        a = math.radians(90 + i * 60)
        ux, uy = math.cos(a), math.sin(a)
        d += f"M{_n(cx, cy)}L{_n(cx + R * ux, cy + R * uy)}"
        if branch:
            bx, by = cx + 0.62 * R * ux, cy + 0.62 * R * uy
            L = 0.3 * R
            for sg in (-1, 1):
                aa = a + sg * math.radians(40)
                d += f"M{_n(bx, by)}L{_n(bx + L * math.cos(aa), by + L * math.sin(aa))}"
    out = ""
    if halo:
        out += stroke(d, bg, w + 2 * halo) + circ(cx, cy, w * 0.9 + halo, bg)
    return out + stroke(d, c, w) + circ(cx, cy, w * 0.9, c)


def thermo(c, bg, cx, level, top=-23):
    """Termômetro: corpo preenchido + coluna de mercúrio (recorte do fundo) até y=level."""
    return (rrect(cx - 6, top, 12, 32, 6, c) + circ(cx, 13, 11, c)
            + rrect(cx - 2.4, level, 4.8, 13 - level, 2.4, bg) + circ(cx, 13, 6, bg))


# ---------------- glifos ----------------
def g_thunderstorm(c, bg):
    d = rounded_poly([(11, 0), (0, 17), (7.5, 17), (4, 30), (18, 10), (10.5, 10), (15, 0)], 2.2)
    t = 'translate(-8 -1.5) scale(0.92)'
    return (cloud_g(c, bg, 0, -9, 0.95)
            + f'<path transform="{t}" d="{d}" fill="{bg}" stroke="{bg}" stroke-width="6.5" stroke-linejoin="round"/>'
            + f'<path transform="{t}" d="{d}" fill="{c}"/>')


def g_rainstorm(c, bg):
    out = ""
    for x, y in ((-13, 15), (0, 18.5), (13, 15)):
        out += drop_shape(x, y, 10.5, 16, 14, c)
    return out + cloud_g(c, bg, 0, -7, 0.98)


def g_wind(c, bg):
    w = 6
    return (stroke("M-23 -9H7C16 -9 20 -15 17 -19C14 -23 7 -21 7 -16", c, w)
            + stroke("M-23 2H15C23 2 26 9 21 12C17 15 11 12 12 8", c, w)
            + stroke("M-23 13H-1C6 13 8 18 4 21C1 23 -4 21 -3 18", c, w))


def g_heat(c, bg):
    out = thermo(c, bg, -10, -9)
    for x, ph in ((10, 1), (21, -1)):
        a = 3.6 * ph
        out += stroke(f"M{x} -21C{x + a} -16 {x + a} -12 {x} -7S{x - a} 2 {x} 7S{x + a} 13 {x} 16", c, 5.4)
    return out


def g_cold(c, bg):
    return thermo(c, bg, -9, 5) + flake(c, bg, 13, -4, R=12, w=4.4, branch=False)


def g_snow(c, bg):
    return flake(c, bg, 0, 0, R=23, w=5.2, branch=True)


def g_blizzard(c, bg):
    out = (stroke("M-24 -9H-4", c, 5) + stroke("M-24 3H-8", c, 5) + stroke("M-24 15H4", c, 5)
           )
    return out + flake(c, bg, 8, -2, R=17, w=5, branch=True, halo=3)


def g_frost(c, bg):
    s = 15.5
    out = poly([(0, -24), (6, 0), (0, 24), (-6, 0)], c, 1.8)
    out += poly([(-24, 0), (0, -6), (24, 0), (0, 6)], c, 1.8)
    out += poly([(-s, -s), (-1, 3), (s, s), (1, -3)], c, 1.6)
    out += poly([(s, -s), (3, 1), (-s, s), (-3, -1)], c, 1.6)
    return out + circ(0, 0, 3.6, bg)


def g_flood(c, bg):
    house = [(0, -24), (20, -6), (13.5, -6), (13.5, 8), (-13.5, 8), (-13.5, -6), (-20, -6)]
    w1 = wave_h(8.5, 3.0)
    w2 = wave_h(19.5, 3.0)
    return (poly(house, c, 2.2) + ''
            + stroke(w1, bg, 5.5 + 2 * HALO) + stroke(w1, c, 5.5) + stroke(w2, c, 5.5))


def g_fog(c, bg):
    return (rrect(-17, -21, 41, 9, 4.5, c) + rrect(-24, -4.5, 41, 9, 4.5, c)
            + rrect(-17, 12, 41, 9, 4.5, c))


def g_hail(c, bg):
    out = ""
    for x, y in ((-13, 18), (1, 22), (14.5, 17)):
        out += circ(x, y, 6.2, c)
    return out + cloud_g(c, bg, 0, -8, 0.98)


def g_cyclone(c, bg):
    pts = []
    n = 70
    for i in range(n + 1):
        t = i / n
        th = math.radians(200) + t * 2.25 * 2 * math.pi
        r = 3.5 + 19.5 * t
        pts.append((r * math.cos(th), r * math.sin(th)))
    d = "M" + "L".join(_n(x, y) for x, y in pts)
    return stroke(d, c, 6.4)


def g_air_quality(c, bg):
    out = ""
    for y in (3, 12.5, 22):
        out += stroke(wave_h(y, 2.2, -23, 11.5, 4), c, 4.4)
    for x, y, r in ((-12, -12, 5.8), (-1, -18, 5.4), (10, -11.5, 5.8), (18, -18, 4)):
        out += circ(x, y, r, c)
    return out


def g_wildfire(c, bg):
    flame = ("M1 -24C5 -14 17 -9 17 5C17 16 10 23.5 0 23.5C-10 23.5 -17 16 -17 6"
             "C-17 0 -14 -4 -10 -8C-9 -2 -7 0 -4.5 1C-6.5 -9 -4 -18 1 -24Z")
    inner = "M0 7C5 11 8.5 14 8 18C7.5 22 -7.5 22 -8 18C-8.5 13 -3.5 12 0 7Z"
    return shape(flame, c) + shape(inner, bg)


def g_drought(c, bg):
    # gota riscada: gota grande + barra diagonal com vão do fundo
    return (drop_shape(0, -1, 34, 46, 0, c)
            + stroke("M-21 -21L21 21", bg, 5.5 + 2 * HALO) + stroke("M-21 -21L21 21", c, 5.5))


def g_other(c, bg):
    return poly([(-7.5, -23), (7.5, -23), (5, 5), (-5, 5)], c, 3.5) + circ(0, 16, 6.4, c)


GLYPHS = [
    ("thunderstorm", g_thunderstorm), ("rainstorm", g_rainstorm), ("wind", g_wind),
    ("heat", g_heat), ("cold", g_cold), ("flood", g_flood), ("fog", g_fog), ("hail", g_hail),
    ("snow", g_snow), ("blizzard", g_blizzard), ("frost", g_frost), ("cyclone", g_cyclone),
    ("air-quality", g_air_quality), ("wildfire", g_wildfire), ("drought", g_drought),
    ("other", g_other),
]


# ---------------- montagem: badge + glifo, 3 níveis por glifo ----------------
def make(glyph, level):
    top, bot, gc = LEVELS[level]
    s = Svg()
    bx, by, bw, bh, br = BADGE
    s.grad("badge-fill", top, bot, units="userSpaceOnUse", box=(bx, by, bw, bh))
    # mesmo degradê no espaço centrado (glifo em translate(36 36)): reproduz o fundo nos vãos
    s.grad("badge-cut", top, bot, units="userSpaceOnUse", box=(bx - 36, by - 36, bw, bh))
    s.add(f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="{br}" fill="url(#badge-fill)"/>')
    s.add(f'<g transform="translate(36 36)">{glyph(gc, BG)}</g>')
    return s


def _register(name, glyph, level):
    @icon(f"alerts/{name}-{level}")
    def _fn():
        return make(glyph, level)
    return _fn


for _name, _glyph in GLYPHS:
    for _level in LEVELS:
        _register(_name, _glyph, _level)
