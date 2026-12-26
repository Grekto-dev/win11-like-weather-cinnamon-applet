// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Entrada e saída do popup deslizando de trás da barra, como no Windows 11. Tempos e curvas medidos no
// Windows para o Win11-Like Sound, do mesmo autor (GPL-3.0), de onde vem este arquivo.
const { St, Clutter } = imports.gi;
const Main = imports.ui.main;

const TIMING = {
    in: { duration: 250, mode: Clutter.AnimationMode.EASE_OUT_QUINT },
    out: { duration: 150, mode: Clutter.AnimationMode.EASE_IN_CUBIC },
};
const SHADOW = 24;          // a sombra passa da caixa do ator; o recorte não pode comê-la

function clearTransform(actor) {
    actor.remove_all_transitions();
    actor.remove_clip();
    actor.translation_x = 0;
    actor.translation_y = 0;
}

// Desliza `actor`, já na posição final, para dentro (ou para fora) da borda do painel, que o recorta.
function slide(actor, panel, side, out, onDone) {
    const [px, py] = panel.get_transformed_position();
    const [pw, ph] = panel.get_transformed_size();
    const [x, y] = actor.get_position();
    const [, , w, h] = actor.get_preferred_size();
    const vertical = side === St.Side.TOP || side === St.Side.BOTTOM;
    const prop = vertical ? "translation_y" : "translation_x";
    const hidden = {
        [St.Side.TOP]: py + ph - (y + h),
        [St.Side.BOTTOM]: py - y,
        [St.Side.LEFT]: px + pw - (x + w),
        [St.Side.RIGHT]: px - x,
    }[side];

    // Só aparece o que já passou da borda do painel.
    const clip = () => {
        const moved = actor[prop];
        const far = SHADOW + (vertical ? h : w);
        let [from, to] = [-SHADOW, far];
        if (side === St.Side.TOP) from = py + ph - (y + moved);
        else if (side === St.Side.BOTTOM) to = py - (y + moved);
        else if (side === St.Side.LEFT) from = px + pw - (x + moved);
        else to = px - (x + moved);
        const size = Math.max(0, to - from);
        if (vertical) actor.set_clip(-SHADOW, from, w + 2 * SHADOW, size);
        else actor.set_clip(from, -SHADOW, size, h + 2 * SHADOW);
    };

    actor.remove_all_transitions();
    if (!out) actor[prop] = hidden;
    clip();
    actor.ease({
        [prop]: out ? hidden : 0,
        ...(out ? TIMING.out : TIMING.in),
        onUpdate: clip,
        onComplete: () => {
            if (!out) clearTransform(actor);
            // O Cinnamon calculou a área que recebe o mouse com o popup ainda deslocado.
            Main.layoutManager._chrome.updateRegions();
            if (onDone) onDone();
        },
    });
}

module.exports = { slide, clearTransform };
