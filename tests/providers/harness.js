// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Apoio aos testes das fontes: roda um adaptador com respostas prontas e confere o formato comum.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "..", "..", "providers");
const HOUR = 3600000;
const KINDS = ["now", "hours", "days", "air", "pollen", "alerts"];
const CODES = [1000, 1003, 1006, 1009, 1030, 1063, 1066, 1069, 1072, 1087, 1114, 1117, 1135, 1147, 1150, 1153, 1168, 1171, 1180,
    1183, 1186, 1189, 1192, 1195, 1198, 1201, 1204, 1207, 1210, 1213, 1216, 1219, 1222, 1225, 1237, 1240, 1243, 1246, 1249,
    1252, 1255, 1258, 1261, 1264, 1273, 1276, 1279, 1282];

function load(id) {
    const source = fs.readFileSync(path.join(DIR, `${id}.js`), "utf8");
    assert.doesNotMatch(source, /\brequire\s*\(|\bimports\.|URLSearchParams|new URL\b|\bBuffer\b|\bsetTimeout\b/,
        "o adaptador roda no Cinnamon: sem require nem APIs do Node ou do navegador");
    return { ...require(path.join(DIR, `${id}.js`)), card: JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), "utf8")) };
}

function context(extra = {}) {
    return {
        lat: -16.67861, lon: -49.25389, lang: "pt", now: Date.parse("2026-12-26T15:10:00-03:00"), offset: -3 * HOUR,
        country: "BR", keys: { key: "CHAVE-DE-TESTE" }, isDay: (t) => {
            const h = new Date(t - 3 * HOUR).getUTCHours();
            return h >= 6 && h < 19;
        }, ...extra,
    };
}

// answers: função (url, options) -> corpo, ou lista de [trecho da URL, corpo]. {status, body} em `fail` simula erro HTTP.
function server(answers) {
    const calls = [];
    const get = async (url, options = {}) => {
        calls.push({ url, ...options });
        assert.match(url, /^https:\/\//);
        const found = typeof answers === "function" ? answers(url, options) : (answers.find(([part]) => url.includes(part)) || [])[1];
        if (found === undefined) assert.fail(`requisição não prevista: ${url.split("?")[0]}`);
        if (found && found.fail) throw Object.assign(new Error(`HTTP ${found.fail.status}`), found.fail);
        return JSON.parse(JSON.stringify(found));
    };
    return { get, calls };
}

const nullable = (v, min, max, what) => assert.ok(v === null || (Number.isFinite(v) && v >= min && v <= max), `${what}: ${v}`);
const temp = (v, what) => assert.ok(Number.isFinite(v) && v > -90 && v < 60, `${what}: ${v} °C`);
const instant = (v, ctx, what) => assert.ok(Number.isFinite(v) && Math.abs(v - ctx.now) < 40 * 24 * HOUR, `${what}: ${v} não é um instante em ms`);
const sorted = (list, what) => assert.deepEqual(list, [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), `${what} fora de ordem`);

const CHECKS = {
    now(n, ctx) {
        instant(n.time, ctx, "now.time");
        temp(n.tempC, "now.tempC");
        assert.ok(n.feelsC === null || Number.isFinite(n.feelsC));
        assert.ok(CODES.includes(n.code), `código ${n.code}`);
        assert.equal(typeof n.isDay, "boolean");
        assert.ok(n.text === null || (typeof n.text === "string" && n.text.length));
        nullable(n.windKph, 0, 500, "windKph");
        nullable(n.windDeg, 0, 360, "windDeg");
        nullable(n.humidity, 0, 100, "humidity");
        nullable(n.visibilityKm, 0, 300, "visibilityKm");
        nullable(n.uv, 0, 25, "uv");
    },
    hours(list, ctx) {
        assert.ok(list.length >= 8, `só ${list.length} horas`);
        sorted(list.map((h) => h.time), "hours");
        assert.ok(list[0].time > ctx.now - 3 * HOUR && list[0].time <= ctx.now + 3 * HOUR, "a primeira hora é a atual");
        for (const h of list) {
            instant(h.time, ctx, "hours.time");
            temp(h.tempC, "hours.tempC");
            assert.ok(CODES.includes(h.code), `código ${h.code}`);
            assert.equal(typeof h.isDay, "boolean");
            nullable(h.rain, 0, 100, "hours.rain");
        }
    },
    days(list, ctx) {
        assert.ok(list.length >= 1 && list.length <= 16);
        sorted(list.map((d) => d.date), "days");
        assert.equal(new Set(list.map((d) => d.date)).size, list.length, "dia repetido");
        assert.ok(list[0].date >= new Date(ctx.now + ctx.offset).toISOString().slice(0, 10), "não começar em dia passado");
        for (const d of list) {
            assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
            temp(d.maxC, "maxC");
            temp(d.minC, "minC");
            assert.ok(d.maxC >= d.minC, "máxima menor que a mínima");
            assert.ok(CODES.includes(d.code), `código ${d.code}`);
            nullable(d.rain, 0, 100, "days.rain");
            for (const key of ["sunrise", "sunset"]) if (d[key] !== null) instant(d[key], ctx, key);
        }
    },
    air(a) {
        if (a !== null) assert.ok([1, 2, 3, 4, 5, 6].includes(a.epa), `epa ${a.epa}`);
    },
    pollen(p) {
        if (p === null) return;
        assert.ok(["low", "moderate", "high", "veryHigh"].includes(p.level));
        assert.ok(p.value === null || Number.isFinite(p.value));
        assert.ok(["grains", "upi"].includes(p.unit));
    },
    alerts(list, ctx) {
        assert.ok(Array.isArray(list));
        for (const a of list) {
            assert.equal(typeof a.event, "string");             // vazio: o popup usa um título genérico
            assert.equal(a.danger, "");
            assert.ok(["red", "orange", "yellow"].includes(a.level));
            for (const key of ["start", "end"]) if (a[key] !== null) instant(a[key], ctx, `alerts.${key}`);
            assert.equal(typeof a.text, "string");
            assert.ok(a.url === "" || a.url.startsWith("https://"));
        }
    },
};

// A resposta de fetch(kinds) tem exatamente as chaves pedidas, no formato do contrato.
function validate(result, kinds, ctx) {
    assert.deepEqual(Object.keys(result).filter((k) => k !== "offset").sort(), [...kinds].sort());
    if ("offset" in result) assert.ok(Number.isFinite(result.offset) && Math.abs(result.offset) <= 14 * HOUR, "offset em ms");
    for (const kind of kinds) CHECKS[kind](result[kind], ctx);
}

// A ficha é completa e coerente com o adaptador.
function validateCard(provider, id) {
    const c = provider.card;
    assert.equal(c.id, id);
    assert.ok(c.name && c.credit);
    assert.ok(c.provides.length && c.provides.every((k) => KINDS.includes(k)));
    assert.deepEqual([].concat(...c.groups).sort(), [...c.provides].sort(), "cada dado em exatamente um grupo");
    assert.ok(c.keys.every((k) => /^[a-zA-Z]+$/.test(k.id) && k.label.pt && k.label.en));
    for (const key of ["site", "terms"]) assert.match(c[key], /^https:\/\//, key);
    assert.match(c.signup, /^(https:\/\/.*)?$/);
    assert.ok(c.notes.pt && c.notes.en);
    assert.equal(typeof provider.fetch, "function");
}

module.exports = { load, context, server, validate, validateCard, CODES, HOUR };
