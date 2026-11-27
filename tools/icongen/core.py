# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Núcleo do gerador de ícones (estilo 'flat suave'). Somente stdlib.

Desenho original do projeto; ver SPEC-base.md (regras de procedência).
Cada módulo de ícones registra funções com o decorador `@icon("categoria/nome")`.
"""
import math

# ---------------- parâmetros do estilo ----------------
PAL = {
    "sun":   ("#FFC21A", "#FF8F00"),
    "moon":  ("#FFE08A", "#F2A93B"),
    "cloud": ("#F8FBFE", "#BCD0E6"),
    "storm": ("#B8C4D6", "#7F90AB"),
    "dark":  ("#9AA8BF", "#66758F"),     # nuvem pesada (chuva forte / tempestade severa)
    "drop":  ("#5CBBF8", "#1E88E5"),
    "ice":   ("#BFE6FF", "#6DB8F2"),     # flocos, granizo
    "bolt":  "#FFC619",                  # cor única, sem borda
}
SUN_R, SUN_RAY_IN, SUN_RAY_OUT, SUN_RAY_W = 14.0, 19.5, 26.5, 5.5
MOON_R = 22.0
CLOUD_W, CLOUD_H = 64.0, 40.0
CLOUD_BASE = (0, 16, 64, 24, 12)                       # x, y, w, h, raio (coords locais)
CLOUD_CIRCLES = [(19, 21, 10.5), (34, 16, 15), (49.5, 24, 10)]
DROP_W, DROP_H = 8.0, 12.5
LIGHT_DIR = (0.3, 0.0, 0.7, 1.0)    # gradiente: cima-esquerda -> baixo-direita (leve)

REGISTRY = {}   # "categoria/nome" -> função que devolve Svg


def icon(name):
    def deco(fn):
        if name in REGISTRY:
            raise ValueError(f"ícone duplicado: {name}")
        REGISTRY[name] = fn
        return fn
    return deco


def f(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return s if s != "-0" else "0"


class Svg:
    def __init__(self):
        self.defs, self.body, self._ids = [], [], set()

    def grad(self, gid, c1, c2, units="objectBoundingBox", box=None, dirv=None):
        if gid in self._ids:
            return
        self._ids.add(gid)
        x1, y1, x2, y2 = dirv or LIGHT_DIR
        if units == "userSpaceOnUse":
            bx, by, bw, bh = box
            x1, x2, y1, y2 = bx + x1 * bw, bx + x2 * bw, by + y1 * bh, by + y2 * bh
            attrs = (f'gradientUnits="userSpaceOnUse" x1="{f(x1)}" y1="{f(y1)}" '
                     f'x2="{f(x2)}" y2="{f(y2)}"')
        else:
            attrs = f'x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}"'
        self.defs.append(f'<linearGradient id="{gid}" {attrs}>'
                         f'<stop offset="0" stop-color="{c1}"/>'
                         f'<stop offset="1" stop-color="{c2}"/></linearGradient>')

    def add(self, s):
        self.body.append(s)

    def render(self, size=72):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
                f'width="{size}" height="{size}">\n<defs>\n' + "\n".join(self.defs) +
                '\n</defs>\n' + "\n".join(self.body) + '\n</svg>\n')


# ---------------- primitivas ----------------
def cloud(svg, x, y, s=1.0, kind="cloud"):
    """Nuvem 'fofa': base arredondada + 3 círculos; gradiente único (união sem emenda).
    kind: "cloud" (clara), "storm" (cinza), "dark" (pesada). Caixa local 64 x 40."""
    gid = f"cloud-{kind}"
    svg.grad(gid, *PAL[kind], units="userSpaceOnUse", box=(0, 0, CLOUD_W, CLOUD_H))
    bx, by, bw, bh, br = CLOUD_BASE
    parts = [f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="{br}"/>']
    parts += [f'<circle cx="{cx}" cy="{cy}" r="{r}"/>' for cx, cy, r in CLOUD_CIRCLES]
    svg.add(f'<g fill="url(#{gid})" transform="translate({f(x)} {f(y)}) scale({f(s)})">'
            + "".join(parts) + '</g>')


def sun(svg, cx, cy, k=1.0, rays=False):
    """Sol = disco com degradê; raios só quando o sol está sozinho (rays=True)."""
    r = SUN_R * k
    ro = SUN_RAY_OUT * k
    ext = ro if rays else r
    svg.grad("sun-fill", *PAL["sun"], units="userSpaceOnUse", box=(cx - ext, cy - ext, 2 * ext, 2 * ext))
    g = ""
    if rays:
        ri, w = SUN_RAY_IN * k, SUN_RAY_W * k
        lines = []
        for i in range(8):
            a = math.radians(i * 45)
            c, s_ = math.cos(a), math.sin(a)
            lines.append(f'<line x1="{f(cx + ri * c)}" y1="{f(cy + ri * s_)}" '
                         f'x2="{f(cx + ro * c)}" y2="{f(cy + ro * s_)}"/>')
        g = (f'<g stroke="url(#sun-fill)" stroke-width="{f(w)}" stroke-linecap="round">'
             + "".join(lines) + '</g>')
    svg.add(g + f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="url(#sun-fill)"/>')


def moon(svg, cx, cy, R=MOON_R, cut=(12.0, -9.5), cr=25.0):
    """Crescente = círculo externo menos círculo deslocado (path com dois arcos)."""
    dx, dy = cut
    d = math.hypot(dx, dy)
    a = (R * R - cr * cr + d * d) / (2 * d)
    h = math.sqrt(R * R - a * a)
    ux, uy = dx / d, dy / d
    mx, my = ux * a, uy * a
    p1 = (mx - uy * h, my + ux * h)
    p2 = (mx + uy * h, my - ux * h)
    svg.grad("moon-fill", *PAL["moon"], units="userSpaceOnUse", box=(cx - R, cy - R, 2 * R, 2 * R))
    d_ = (f'M{f(p1[0])} {f(p1[1])} A{f(R)} {f(R)} 0 1 1 {f(p2[0])} {f(p2[1])} '
          f'A{f(cr)} {f(cr)} 0 0 0 {f(p1[0])} {f(p1[1])}Z')
    svg.add(f'<path transform="translate({f(cx)} {f(cy)})" d="{d_}" fill="url(#moon-fill)" '
            f'stroke="url(#moon-fill)" stroke-width="2.4" stroke-linejoin="round"/>')


def drop(svg, cx, cy, tilt=12, w=DROP_W, h=DROP_H):
    """Gota (ponta em cima) centrada em (cx,cy), inclinada 'tilt' graus."""
    svg.grad("drop-fill", *PAL["drop"], units="userSpaceOnUse", box=(-w / 2, -h / 2, w, h))
    r = w / 2
    t, c = -h / 2, h / 2 - r
    d = (f'M0 {f(t)}C{f(r * 0.25)} {f(t + (c - t) * 0.35)} {f(r)} {f(c - r * 0.9)} {f(r)} {f(c)}'
         f'A{f(r)} {f(r)} 0 0 1 {f(-r)} {f(c)}'
         f'C{f(-r)} {f(c - r * 0.9)} {f(-r * 0.25)} {f(t + (c - t) * 0.35)} 0 {f(t)}Z')
    svg.add(f'<path transform="translate({f(cx)} {f(cy)}) rotate({tilt})" d="{d}" fill="url(#drop-fill)"/>')


def rounded_poly(pts, rad):
    """Polígono com cantos arredondados (curvas quadráticas)."""
    n, out = len(pts), []
    for i in range(n):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % n]

        def toward(a, b, dist):
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            t = min(dist, L / 2) / L
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        a, b = toward(p1, p0, rad), toward(p1, p2, rad)
        out.append(("M" if i == 0 else "L") + f"{f(a[0])} {f(a[1])}Q{f(p1[0])} {f(p1[1])} {f(b[0])} {f(b[1])}")
    return "".join(out) + "Z"


def bolt(svg, x, y, s=1.0, color=None):
    """Raio: caixa local ~ 18 x 30. Cor única, sem borda."""
    d = rounded_poly([(11, 0), (0, 17), (7.5, 17), (4, 30), (18, 10), (10.5, 10), (15, 0)], 2.2)
    svg.add(f'<path transform="translate({f(x)} {f(y)}) scale({f(s)})" d="{d}" '
            f'fill="{color or PAL["bolt"]}"/>')
