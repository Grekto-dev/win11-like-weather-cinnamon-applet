// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Respostas partilhadas entre os applets (um por monitor): o require() do Cinnamon entrega o mesmo módulo a
// todos, então a segunda barra aproveita a consulta da primeira em vez de gastar outra da cota.

const entries = new Map();

// Resolve com {value, at}. maxAge (ms) é a idade até a qual a resposta guardada serve; quem pede enquanto a
// consulta está no ar espera por ela. maxAge 0 (pedido do usuário) sempre consulta de novo, sem esperar uma
// consulta que possa estar travada. Depois de uma falha nada fica guardado: a nova tentativa vai à rede.
function get(key, maxAge, now, loader) {
    const entry = entries.get(key);
    if (entry && maxAge > 0) {
        if (entry.pending) return entry.pending;
        if (now() - entry.at < maxAge && now() >= entry.at) return Promise.resolve(entry);
    }
    const slot = {};
    entries.set(key, slot);
    slot.pending = loader().then((value) => {
        const fresh = { value, at: now() };
        if (entries.get(key) === slot) entries.set(key, fresh);      // uma consulta mais nova tem preferência
        return fresh;
    }, (error) => {
        if (entries.get(key) === slot) entries.delete(key);
        throw error;
    });
    return slot.pending;
}

function clear() {
    entries.clear();
}

module.exports = { get, clear };
