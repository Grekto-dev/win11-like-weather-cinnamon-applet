# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Chuva: garoa, chuva fraca/forte, aguaceiros dia/noite, chuva congelante, trovoada forte.
(categoria conditions/)"""
from core import *


def _pellet(s, cx, cy, r=4.0):
    """Pelota de gelo: disco com o degradê 'ice' + brilho pequeno."""
    s.grad("ice-fill", *PAL["ice"])
    s.add(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="url(#ice-fill)"/>')


@icon("conditions/drizzle")
def drizzle():
    s = Svg()
    for x, y in [(20, 47), (36, 48), (52, 47)]:
        drop(s, x, y, tilt=10, w=5.2, h=8)
    for x, y in [(28, 55), (44, 55), (59, 54)]:
        drop(s, x, y, tilt=10, w=5.2, h=8)
    cloud(s, 6, 6, 0.95)
    return s


@icon("conditions/light-rain")
def light_rain():
    s = Svg()
    for x, y in [(29, 51), (43, 54)]:
        drop(s, x, y)
    cloud(s, 6, 8, 0.95)
    return s


@icon("conditions/heavy-rain")
def heavy_rain():
    s = Svg()
    for x, y in [(21, 49), (36, 50), (51, 49)]:
        drop(s, x, y, w=9.5, h=15)
    for x, y in [(28.5, 58), (43.5, 58)]:
        drop(s, x, y, w=9.5, h=15)
    cloud(s, 6, 3, 0.95, "dark")
    return s


def _showers_icon(night, xs):
    s = Svg()
    if night:
        moon(s, 27, 24, R=19.0, cut=(10.0, -8.0), cr=21.0)
    else:
        sun(s, 26, 23, 14.5 / SUN_R)
    for x, y in xs:
        drop(s, x, y, w=7.5, h=11.5)
    cloud(s, 13, 22, 0.8)
    return s


LIGHT_SH = [(30, 57), (44, 59)]
SH = [(23, 57), (37, 59), (51, 57)]


@icon("conditions/light-showers-day")
def light_showers_day():
    return _showers_icon(False, LIGHT_SH)


@icon("conditions/light-showers-night")
def light_showers_night():
    return _showers_icon(True, LIGHT_SH)


@icon("conditions/showers-day")
def showers_day():
    return _showers_icon(False, SH)


@icon("conditions/showers-night")
def showers_night():
    return _showers_icon(True, SH)


@icon("conditions/freezing-rain")
def freezing_rain():
    s = Svg()
    drop(s, 20, 51)
    drop(s, 52, 51)
    drop(s, 41, 57, w=7, h=11)
    _pellet(s, 33, 52, 4.2)
    _pellet(s, 27, 60, 3.4)
    cloud(s, 6, 8, 0.95)
    return s


@icon("conditions/thunderstorm-heavy")
def thunderstorm_heavy():
    s = Svg()
    drop(s, 17, 46, w=7, h=11.5)
    drop(s, 55, 46, w=7, h=11.5)
    cloud(s, 6, 3, 0.95, "dark")
    bolt(s, 26, 30, 1.2)
    return s
