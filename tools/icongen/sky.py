# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Condições de céu: limpo, parcialmente nublado, nublado, névoa, vento. (categoria conditions/)"""
from core import *


@icon("conditions/clear-day")
def clear_day():
    s = Svg(); sun(s, 36, 36, 1.0, rays=True); return s


@icon("conditions/clear-night")
def clear_night():
    s = Svg(); moon(s, 38, 35, R=27.0, cut=(14.0, -11.5), cr=30.0); return s


@icon("conditions/partly-cloudy-day")
def partly_cloudy_day():
    s = Svg()
    sun(s, 27, 28, 17.0 / SUN_R)
    cloud(s, 11, 30, 0.92)
    return s


@icon("conditions/cloudy")
def cloudy():
    s = Svg()
    cloud(s, 21, 9, 0.78, "storm")     # trás, menor, mais escura, espiando por cima
    cloud(s, 4, 24, 0.95, "cloud")     # frente
    return s


# ---------------- helpers locais (névoa, vento) ----------------
PAL["fog"] = ("#EEF3F9", "#A9BBD3")        # nuvem cinza-clara + faixas de névoa
PAL["haze"] = ("#F2F6FB", "#A5B8D2")       # faixas translúcidas sobre sol/lua
PAL["wind"] = ("#C9D5E5", "#8496B3")       # linhas de vento


def _band(svg, x, y, w, h, gid, opacity=1.0):
    """Faixa horizontal totalmente arredondada, gradiente próprio (userSpace)."""
    svg.grad(gid, *PAL["haze" if gid.startswith("haze") else "fog"],
             units="userSpaceOnUse", box=(x, y, w, h), dirv=(0.0, 0.0, 0.0, 1.0))
    op = "" if opacity >= 1 else f' fill-opacity="{opacity}"'
    svg.add(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" rx="{f(h / 2)}" '
            f'fill="url(#{gid})"{op}/>')


def _haze(svg, body):
    """Disco (sol/lua) + 3 faixas de névoa translúcidas sobrepostas, grupo compacto."""
    body(svg)
    for i, (x, w) in enumerate([(7, 58), (12, 52), (7, 58)]):
        _band(svg, x, 20 + i * 11.5, w, 12, f"haze-band{i}", 0.62)


def _wind_line(svg, gid, x0, y, xe, r, up, sw=6.0):
    """Linha grossa arredondada que termina numa espiral de ~270 graus."""
    svg.grad(gid, *PAL["wind"], units="userSpaceOnUse", box=(x0, y - 2 * r, xe - x0 + r, 4 * r),
             dirv=(0.0, 0.0, 1.0, 1.0))
    if up:
        d = f"M{f(x0)} {f(y)}H{f(xe)}A{f(r)} {f(r)} 0 1 0 {f(xe - r)} {f(y - r)}"
    else:
        d = f"M{f(x0)} {f(y)}H{f(xe)}A{f(r)} {f(r)} 0 1 1 {f(xe - r)} {f(y + r)}"
    svg.add(f'<path d="{d}" fill="none" stroke="url(#{gid})" stroke-width="{f(sw)}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


# ---------------- ícones ----------------
def _pc_night(s, mx, my, R, cx, cy, k):
    moon(s, mx, my, R=R, cut=(R * 0.52, -R * 0.43), cr=R * 1.11)
    cloud(s, cx, cy, k)


@icon("conditions/partly-cloudy-night")
def partly_cloudy_night():
    s = Svg()
    _pc_night(s, 29, 28, 18.0, 11, 30, 0.92)
    return s


@icon("conditions/mostly-cloudy-day")
def mostly_cloudy_day():
    s = Svg()
    sun(s, 24, 25, 11.5 / SUN_R)
    cloud(s, 5, 21, 1.0)
    return s


@icon("conditions/mostly-cloudy-night")
def mostly_cloudy_night():
    s = Svg()
    _pc_night(s, 25, 25, 15.0, 5, 21, 1.0)
    return s


@icon("conditions/haze-day")
def haze_day():
    s = Svg()
    _haze(s, lambda s: sun(s, 36, 36, 22.0 / SUN_R))
    return s


@icon("conditions/haze-night")
def haze_night():
    s = Svg()
    _haze(s, lambda s: moon(s, 36, 36, R=25.0, cut=(12.5, -10.0), cr=28.0))
    return s


@icon("conditions/fog")
def fog():
    s = Svg()
    PAL["fog-cloud"] = PAL["fog"]
    cloud(s, 7, 6, 0.9, "fog")
    for i, (x, w) in enumerate([(7, 58), (13, 46), (20, 32)]):
        _band(s, x, 41 + i * 9.5, w, 8, f"fog-band{i}")
    return s


@icon("conditions/windy")
def windy():
    s = Svg()
    # linhas colam na nuvem por baixo; cada ponta enrola para baixo, sem se tocar
    _wind_line(s, "wind-0", 9, 31.5, 57, 6, False, 6.5)
    _wind_line(s, "wind-1", 9, 43.5, 38, 5, False, 6.5)
    _wind_line(s, "wind-2", 9, 55, 21, 4, False, 6.5)
    cloud(s, 8, 5, 0.58)
    return s
