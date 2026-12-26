// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Cache HTTP para as fontes cujos termos o exigem (ficha com "httpCache"): não repetir a consulta antes do
// Expires nem do intervalo mínimo da fonte e, depois, perguntar com If-Modified-Since. Só na memória; o
// módulo é o mesmo para os applets dos dois monitores. Nada aqui depende do Cinnamon.

const entries = new Map();

// Minutos mínimos entre consultas iguais: a fonte pode dar um prazo menor para alguns países.
function minMinutes(card, country) {
    const near = card.minMinutesIn;
    if (near && near.countries.includes(country)) return near.minutes;
    return card.minMinutes || 0;
}

const key = (url, headers) => JSON.stringify([url, headers || {}]);

const lookup = (id) => entries.get(id) || null;

const copy = (body) => JSON.parse(JSON.stringify(body));

// A resposta guardada ainda vale, sem perguntar nada? Relógio recuado não conta como prazo.
const isFresh = (entry, now) => Boolean(entry) && now >= entry.at && now < entry.until;

function conditional(headers, entry) {
    return entry && entry.lastModified ? { ...headers, "If-Modified-Since": entry.lastModified } : { ...headers };
}

function until(expires, now, floor) {
    const date = Date.parse(expires || "");
    return Math.max(isNaN(date) ? 0 : date, now + floor * 60000);
}

// response: {body, expires, lastModified}. Um 304 traz body undefined: fica o que havia.
function save(id, response, now, floor) {
    const old = entries.get(id);
    const entry = {
        body: response.body === undefined ? old.body : response.body,
        lastModified: response.lastModified || (response.body === undefined ? old.lastModified : null),
        at: now,
        until: until(response.expires, now, floor),
    };
    entries.set(id, entry);
    return copy(entry.body);
}

function clear() {
    entries.clear();
}

module.exports = { minMinutes, key, lookup, isFresh, conditional, save, copy, clear };
