# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Condições com precipitação e trovoadas. (categoria conditions/)"""
from core import *

RAIN_DROPS = [(20, 51), (36, 55), (52, 51)]


@icon("conditions/rain")
def rain():
    s = Svg()
    for x, y in RAIN_DROPS:
        drop(s, x, y)               # atrás da nuvem: a ponta fica encostada
    cloud(s, 6, 8, 0.95)
    return s


@icon("conditions/thunderstorm")
def thunderstorm():
    s = Svg()
    drop(s, 19, 52, w=6.5, h=10.5)
    drop(s, 53, 52, w=6.5, h=10.5)
    cloud(s, 6, 6, 0.95, "storm")
    bolt(s, 28, 36, 1.0)
    return s
