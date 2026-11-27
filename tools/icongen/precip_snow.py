# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Neve, chuva com neve, granizo e trovoada com neve. (categoria conditions/)"""
from core import *

# degradê próprio do gelo: topo = PAL['ice'][0]; base mais saturada para contrastar com fundo claro
FLAKE_TOP, FLAKE_BOT = PAL["ice"][0], "#2F8CE6"
FLAKE_R = 5.0          # raio local do floco (traços de 10 px de ponta a ponta quando scale=1)
FLAKE_W = 2.5          # espessura do traço


def flake(svg, cx, cy, size=9.0):
    """Floco: asterisco de 3 traços de pontas arredondadas (0/60/120 graus). 'size' = diâmetro em px."""
    k = size / (2 * FLAKE_R)
    cy -= 1.8      # os 3 traços não têm ponta vertical: sobe um pouco para encostar na nuvem
    svg.grad("flake-fill", FLAKE_TOP, FLAKE_BOT, units="userSpaceOnUse",
             box=(-FLAKE_R, -FLAKE_R, 2 * FLAKE_R, 2 * FLAKE_R), dirv=(0, 0, 0.25, 1))
    r = FLAKE_R - FLAKE_W / 2
    lines = []
    for a in (0, 60, 120):
        c, s_ = math.cos(math.radians(a)), math.sin(math.radians(a))
        lines.append(f'<line x1="{f(-r * c)}" y1="{f(-r * s_)}" x2="{f(r * c)}" y2="{f(r * s_)}"/>')
    svg.add(f'<g transform="translate({f(cx)} {f(cy)}) scale({f(k)})" stroke="url(#flake-fill)" '
            f'stroke-width="{f(FLAKE_W)}" stroke-linecap="round">' + "".join(lines) + '</g>')


def pellet(svg, cx, cy, r=4.2):
    """Pelota de granizo: círculo pequeno com o degradê do gelo."""
    svg.grad("pellet-fill", FLAKE_TOP, FLAKE_BOT, units="userSpaceOnUse",
             box=(-1, -1, 2, 2), dirv=(0.1, 0, 0.5, 1))
    svg.add(f'<circle transform="translate({f(cx)} {f(cy)}) scale({f(r)})" r="1" fill="url(#pellet-fill)"/>')


def wind(svg, x1, y, x2, up=True, w=3.6, rr=4.0):
    """Linha curta de vento com gancho arredondado na ponta (cor de nuvem cinza)."""
    svg.grad("wind-fill", *PAL["storm"], units="userSpaceOnUse", box=(0, 0, 72, 72), dirv=(0, 0, 1, 1))
    sw = 0 if up else 1
    ey = y - 2 * rr if up else y + 2 * rr
    d = f'M{f(x1)} {f(y)}H{f(x2 - rr)}A{f(rr)} {f(rr)} 0 0 {sw} {f(x2 - rr)} {f(ey)}'
    svg.add(f'<path d="{d}" fill="none" stroke="url(#wind-fill)" stroke-width="{f(w)}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


# --- layouts ---------------------------------------------------------------
# nuvem cheia (sozinha): cloud(6, 8, 0.95); base em y~46. Precipitação fica atrás.
FULL = (6, 8, 0.95)
# nuvem menor com sol/lua atrás (showers): base em y~56
SHOW = (14, 22, 0.83)


def _backdrop(s, night):
    """Sol (disco) ou lua crescente espiando por trás da nuvem de 'showers'."""
    if night:
        moon(s, 26, 24, R=20.0, cut=(11, -9), cr=23.0)
    else:
        sun(s, 24, 22, 1.2)


def _showers(night, items):
    """items: lista de funções (svg) -> None desenhadas atrás da nuvem."""
    s = Svg()
    _backdrop(s, night)
    for it in items:
        it(s)
    cloud(s, *SHOW)
    return s


def _fl(x, y, size=9.0):
    return lambda s: flake(s, x, y, size)


def _dr(x, y, w=7.5, h=12.0, tilt=12):
    return lambda s: drop(s, x, y, tilt, w, h)


def _pl(x, y, r=4.2):
    return lambda s: pellet(s, x, y, r)


# ---------------- neve ----------------
@icon("conditions/light-snow")
def light_snow():
    s = Svg()
    flake(s, 28, 52, 11); flake(s, 44, 53, 11)
    cloud(s, *FULL)
    return s


@icon("conditions/snow")
def snow():
    s = Svg()
    flake(s, 19, 52, 11); flake(s, 36, 56, 11); flake(s, 53, 52, 11)
    cloud(s, *FULL)
    return s


@icon("conditions/heavy-snow")
def heavy_snow():
    s = Svg()
    for x, y in ((19, 50), (36, 51), (53, 50)):
        flake(s, x, y, 11)
    for x, y in ((27, 61), (45, 61)):
        flake(s, x, y, 10)
    cloud(s, 6, 6, 0.95, "dark")
    return s


@icon("conditions/light-snow-showers-day")
def light_snow_showers_day():
    return _showers(False, [_fl(33, 59, 10), _fl(48, 60, 10)])


@icon("conditions/light-snow-showers-night")
def light_snow_showers_night():
    return _showers(True, [_fl(33, 59, 10), _fl(48, 60, 10)])


@icon("conditions/snow-showers-day")
def snow_showers_day():
    return _showers(False, [_fl(24, 59, 10), _fl(40, 62, 10), _fl(56, 59, 10)])


@icon("conditions/snow-showers-night")
def snow_showers_night():
    return _showers(True, [_fl(24, 59, 10), _fl(40, 62, 10), _fl(56, 59, 10)])


@icon("conditions/blowing-snow")
def blowing_snow():
    s = Svg()
    wind(s, 40, 36, 66, up=True)
    wind(s, 30, 43, 60, up=False)
    flake(s, 14, 51, 11); flake(s, 29, 56, 11); flake(s, 19, 63, 9)
    cloud(s, 4, 6, 0.88)
    return s


# ---------------- chuva com neve ----------------
@icon("conditions/sleet")
def sleet():
    s = Svg()
    drop(s, 17, 52, 12, 7.5, 12)
    flake(s, 30, 52, 11)
    drop(s, 43, 52, 12, 7.5, 12)
    flake(s, 56, 52, 11)
    cloud(s, *FULL)
    return s


@icon("conditions/sleet-showers-day")
def sleet_showers_day():
    return _showers(False, [_dr(33, 59), _fl(48, 60, 11)])


@icon("conditions/sleet-showers-night")
def sleet_showers_night():
    return _showers(True, [_dr(33, 59), _fl(48, 60, 11)])


# ---------------- granizo ----------------
@icon("conditions/ice-pellets")
def ice_pellets():
    s = Svg()
    for x, y in ((20, 50), (36, 52), (52, 50)):
        pellet(s, x, y, 4.6)
    for x, y in ((28, 60), (44, 60)):
        pellet(s, x, y, 4.4)
    cloud(s, 6, 6, 0.95)
    return s


@icon("conditions/hail-day")
def hail_day():
    return _showers(False, [_pl(27, 59), _pl(41, 62), _pl(55, 59)])


@icon("conditions/hail-night")
def hail_night():
    return _showers(True, [_pl(27, 59), _pl(41, 62), _pl(55, 59)])


# ---------------- trovoada com neve ----------------
@icon("conditions/thunder-snow")
def thunder_snow():
    s = Svg()
    flake(s, 17, 52, 10)
    flake(s, 55, 52, 10)
    cloud(s, 6, 6, 0.95, "dark")
    bolt(s, 28, 36, 1.0)
    return s
