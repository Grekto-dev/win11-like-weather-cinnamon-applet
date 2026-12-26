# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Insights (insights/), qualidade do ar (air/) e 'indisponível'. Desenho original do projeto.

Tudo é formado por formas preenchidas com degradê de 2 paradas (sem contornos); traços grossos
com ponta redonda são usados apenas em glifos (vento, ondas do AQI, flocos, ponteiro).
"""
import math
from core import *

# ---------------- paleta local ----------------
RED = ("#FF7A6B", "#E53935")           # coluna do termômetro quente / ponteiro
BLUE = ("#5CBBF8", "#1E88E5")          # coluna fria / gotas
WIND = ("#9FB4CF", "#5C7391")          # azul-acinzentado
EYE = ("#F6FAFF", "#A9C4E4")           # esclera
IRIS = ("#5CBBF8", "#1E6FC9")
PUPIL = ("#2B4468", "#13233C")
SNOW = ("#8FD3FF", "#3F9BEA")
WHITE = ("#FFFFFF", "#EAF1F6")
POLLEN = ("#FFE066", "#FFA81A")
POLLEN_CORE = ("#FFA21F", "#E5600B")
FLAME = ("#FFA040", "#E8392B")
FLAME_CORE = ("#FFF07A", "#FFB300")
AQI = {
    1: ("#4CC46B", "#2E9E4F"),
    2: ("#FFD83D", "#F2B705"),
    3: ("#FFA040", "#F0700E"),
    4: ("#F0585A", "#C62828"),
    5: ("#A56BD6", "#7B3FB0"),
    6: ("#9C3A55", "#6E1B33"),
}
BAN = ("#F0585A", "#C62828")


def paint(s, gid, cols, box):
    """Registra degradê (espaço do usuário, luz cima-esquerda) e devolve 'url(#id)'."""
    s.grad(gid, *cols, units="userSpaceOnUse", box=box)
    return f"url(#{gid})"


def drop_path(w, h):
    """Gota (ponta em cima) centrada na origem, caixa w x h."""
    r = w / 2
    t, c = -h / 2, h / 2 - r
    return (f'M0 {f(t)}C{f(r * 0.25)} {f(t + (c - t) * 0.35)} {f(r)} {f(c - r * 0.9)} {f(r)} {f(c)}'
            f'A{f(r)} {f(r)} 0 0 1 {f(-r)} {f(c)}'
            f'C{f(-r)} {f(c - r * 0.9)} {f(-r * 0.25)} {f(t + (c - t) * 0.35)} 0 {f(t)}Z')


def drop2(s, cx, cy, w, h, tilt=0, gid=None):
    gid = gid or f"drop-{int(w)}x{int(h)}"
    fill = paint(s, gid, PAL["drop"], (-w / 2, -h / 2, w, h))
    s.add(f'<path transform="translate({f(cx)} {f(cy)}) rotate({tilt})" d="{drop_path(w, h)}" fill="{fill}"/>')


def strokes(s, gid, cols, box, width, d_list):
    """Grupo de traços grossos de ponta redonda com um degradê comum."""
    p = paint(s, gid, cols, box)
    paths = "".join(f'<path d="{d}"/>' for d in d_list)
    s.add(f'<g fill="none" stroke="{p}" stroke-width="{f(width)}" stroke-linecap="round" '
          f'stroke-linejoin="round">{paths}</g>')


def disc(s, gid, cols, cx, cy, r):
    p = paint(s, gid, cols, (cx - r, cy - r, 2 * r, 2 * r))
    s.add(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="{p}"/>')


def snowflake(s, cx, cy, r, w):
    d = []
    for i in range(3):
        a = math.radians(90 + i * 60)
        dx, dy = r * math.cos(a), r * math.sin(a)
        d.append(f"M{f(cx - dx)} {f(cy - dy)}L{f(cx + dx)} {f(cy + dy)}")
    strokes(s, "snow-fill", SNOW, (cx - r, cy - r, 2 * r, 2 * r), w, d)


# ======================================================================
# insights/
# ======================================================================
@icon("insights/uv")
def uv():
    s = Svg()
    cx = cy = 36
    # raios curtos e grossos, colados ao disco
    ri, ro = 21.5, 28
    lines = []
    for i in range(8):
        a = math.radians(i * 45)
        lines.append(f"M{f(cx + ri * math.cos(a))} {f(cy + ri * math.sin(a))}"
                     f"L{f(cx + ro * math.cos(a))} {f(cy + ro * math.sin(a))}")
    strokes(s, "sun-rays", PAL["sun"], (cx - ro, cy - ro, 2 * ro, 2 * ro), 5, lines)
    disc(s, "sun-fill", PAL["sun"], cx, cy, 17)
    # marcador 'UV' desenhado com traços
    strokes(s, "uv-mark", WHITE, (22, 27, 28, 18), 3.8, [
        "M24 28V38A4.5 4.5 0 0 0 33 38V28",      # U
        "M38 28L42.5 43L47 28",                  # V
    ])
    return s


@icon("insights/wind")
def wind():
    s = Svg()
    # três linhas de vento; a ponta de cada uma enrola para dentro
    strokes(s, "wind-fill", WIND, (5, 14, 62, 46), 6, [
        "M8 26H40A8.5 8.5 0 1 0 31.5 17.5",
        "M8 38H54A8.5 8.5 0 1 1 45.5 46.5",
        "M16 50H33A6.5 6.5 0 1 1 26.5 56.5",
    ])
    return s


@icon("insights/humidity")
def humidity():
    s = Svg()
    drop2(s, 29, 35, 36, 50, gid="drop-big")
    drop2(s, 53, 49, 18, 26, gid="drop-small")
    return s


@icon("insights/drop")
def single_drop():
    """Gota sozinha, para acompanhar porcentagens em 10 px."""
    s = Svg()
    drop2(s, 36, 36, 46, 66, gid="drop-one")
    return s


@icon("insights/visibility")
def visibility():
    s = Svg()
    almond = "M5 36Q36 8 67 36Q36 64 5 36Z"
    s.add(f'<path d="{almond}" fill="{paint(s, "eye-white", EYE, (5, 14, 62, 44))}"/>')
    disc(s, "eye-iris", IRIS, 36, 36, 14.5)
    disc(s, "eye-pupil", PUPIL, 36, 36, 7)
    s.add('<circle cx="31.5" cy="31.5" r="3" fill="#FFFFFF"/>')
    return s


def _sun_horizon(arrow_up):
    s = Svg()
    cy = 53
    p = paint(s, "sun-half", PAL["sun"], (16, cy - 20, 40, 20))
    s.add(f'<path d="M16 {cy}A20 20 0 0 1 56 {cy}Z" fill="{p}"/>')
    bar = paint(s, "horizon", WIND, (6, cy, 60, 6))
    s.add(f'<rect x="6" y="{cy}" width="60" height="6.5" rx="3.25" fill="{bar}"/>')
    # seta (triângulo arredondado) logo acima do disco
    if arrow_up:
        pts = [(36, 9), (48, 29), (24, 29)]
        cols = ("#FFC21A", "#FF9A00")
    else:
        pts = [(24, 10), (48, 10), (36, 30)]
        cols = ("#FFA040", "#F0700E")
    gid = "arrow-up" if arrow_up else "arrow-down"
    a = paint(s, gid, cols, (24, 9, 24, 21))
    s.add(f'<path d="{rounded_poly(pts, 2.5)}" fill="{a}"/>')
    return s


@icon("insights/sunrise")
def sunrise():
    return _sun_horizon(True)


@icon("insights/sunset")
def sunset():
    return _sun_horizon(False)


def _thermo(s, col, level_top):
    tube = paint(s, "thermo-body", PAL["storm"], (11, 5, 26, 60))
    s.add(f'<rect x="17" y="5" width="14" height="46" rx="7" fill="{tube}"/>')
    s.add(f'<circle cx="24" cy="51" r="13" fill="{tube}"/>')
    c = paint(s, "thermo-col", col, (18, level_top, 12, 64 - level_top))
    s.add(f'<rect x="20.5" y="{level_top}" width="7" height="{f(52 - level_top)}" rx="3.5" fill="{c}"/>')
    s.add(f'<circle cx="24" cy="51" r="8.5" fill="{c}"/>')


@icon("insights/temp-hot")
def temp_hot():
    s = Svg()
    _thermo(s, RED, 14)
    sun(s, 42, 28, 0.95)
    return s


@icon("insights/temp-cold")
def temp_cold():
    s = Svg()
    _thermo(s, BLUE, 34)
    snowflake(s, 45, 27, 12, 4.2)
    return s


@icon("insights/pressure")
def pressure():
    s = Svg()
    cy = 49
    body = paint(s, "gauge-body", PAL["storm"], (6, cy - 30, 60, 30))
    s.add(f'<path d="M6 {cy}A30 30 0 0 1 66 {cy}Z" fill="{body}"/>')
    face = paint(s, "gauge-face", PAL["cloud"], (14, cy - 22, 44, 22))
    s.add(f'<path d="M14 {cy}A22 22 0 0 1 58 {cy}Z" fill="{face}"/>')
    base = paint(s, "gauge-base", PAL["storm"], (6, cy, 60, 8))
    s.add(f'<rect x="6" y="{cy}" width="60" height="8" rx="4" fill="{base}"/>')
    strokes(s, "gauge-needle", RED, (36, cy - 22, 16, 22), 5, [f"M36 {cy}L47 {cy - 18}"])
    disc(s, "gauge-hub", PAL["dark"], 36, cy, 6)
    return s


@icon("insights/precipitation")
def precipitation():
    s = Svg()
    for x in (22, 35, 48):
        drop2(s, x, 49, 10, 16, gid="drop-pr")
    cloud(s, 9, 10, 0.8)
    return s


# ======================================================================
# air/
# ======================================================================
def _aqi(level):
    s = Svg()
    disc(s, "aqi-badge", AQI[level], 36, 36, 32)
    waves = []
    for y in (26, 36, 46):
        waves.append(f"M17 {y}Q21.5 {y - 8} 26 {y}T35 {y}T44 {y}T53 {y}")
    strokes(s, "aqi-glyph", WHITE, (17, 20, 36, 32), 5, waves)
    return s


for _n in range(1, 7):
    icon(f"air/aqi-{_n}")(lambda _n=_n: _aqi(_n))


@icon("air/pollen")
def pollen():
    s = Svg()
    p = paint(s, "pollen-petal", POLLEN, (6, 6, 60, 60))
    petals = []
    for i in range(5):
        a = math.radians(-90 + i * 72)
        petals.append(f'<circle cx="{f(36 + 17.5 * math.cos(a))}" cy="{f(36 + 17.5 * math.sin(a))}" r="12.5"/>')
    s.add(f'<g fill="{p}">' + "".join(petals) + '</g>')
    disc(s, "pollen-core", POLLEN_CORE, 36, 36, 11)
    return s


@icon("air/wildfire")
def wildfire():
    s = Svg()
    outer = ("M36 5C38 17 57 26 57 44C57 57 48 66 36 66C24 66 15 57 15 44"
             "C15 36 19 30 24 25C24 32 27 37 31 38C28 26 30 14 36 5Z")
    s.add(f'<path d="{outer}" fill="{paint(s, "flame-outer", FLAME, (15, 5, 42, 61))}"/>')
    inner = ("M36 34C40 41 48 45 48 54C48 61 43 65 36 65C29 65 24 61 24 54C24 46 31 42 36 34Z")
    s.add(f'<path d="{inner}" fill="{paint(s, "flame-core", FLAME_CORE, (24, 34, 24, 31))}"/>')
    return s


# ======================================================================
# unavailable
# ======================================================================
@icon("unavailable")
def unavailable():
    s = Svg()
    cloud(s, 4, 6, 0.95, "storm")
    cx, cy, r = 51, 50, 17
    disc(s, "ban-fill", BAN, cx, cy, r)
    s.add(f'<rect x="{cx - 10.5}" y="{cy - 3}" width="21" height="6" rx="3" fill="#FFFFFF" '
          f'transform="rotate(45 {cx} {cy})"/>')
    return s
