// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Módulos puros do applet, sem Cinnamon:  node --test tests/modules.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const I18n = require("../i18n.js");
const Format = require("../format.js");
const Policy = require("../fetchPolicy.js");
const WeatherMap = require("../weatherMap.js");

test("os dois idiomas têm os mesmos textos e os mesmos campos", () => {
    const fields = (s) => (s.match(/%s/g) || []).length;
    assert.deepEqual(Object.keys(I18n.TEXT.pt).sort(), Object.keys(I18n.TEXT.en).sort());
    for (const k of Object.keys(I18n.TEXT.en)) assert.equal(fields(I18n.TEXT.pt[k]), fields(I18n.TEXT.en[k]), k);
    assert.deepEqual(Object.keys(I18n.CONDITIONS.pt), Object.keys(I18n.CONDITIONS.en));
});

test("todo problema de rede tem explicação", () => {
    for (const p of ["noKey", "badKey", "quota", "badLocation", "network", "server"]) {
        const key = "problem" + p[0].toUpperCase() + p.slice(1);
        for (const lang of I18n.LANGUAGES) assert.ok(I18n.TEXT[lang][key], `${lang} ${key}`);
    }
});

test("textos com valor, idioma desconhecido e caracteres especiais", () => {
    assert.equal(I18n.tr("pt", "updatedAt", "12:30"), "Atualizado às 12:30");
    assert.equal(I18n.tr("xx", "offline"), "No connection");
    assert.equal(I18n.tr("en", "remove", "A $& B"), "Remove 'A $& B'");
    assert.equal(I18n.conditionText("pt", 1000, 0), "Limpo");
    assert.equal(I18n.conditionText("pt", 1000, 1), "Ensolarado");
    assert.equal(I18n.conditionText("en", 4242, 1), "Partly cloudy");
    assert.equal(I18n.aqiLabel("pt", 6), "Perigosa");
    assert.equal(I18n.aqiLabel("pt", null), "Desconhecida");
    assert.equal(I18n.windDirection("pt", "WNW"), "ONO");
    assert.equal(I18n.windDirection("en", "WNW"), "WNW");
});

test("temperatura, vento e distância", () => {
    assert.equal(Format.temperature(-0.4, 31.3, "C"), "0°C");
    assert.equal(Format.temperature(34.2, 93.6, "F"), "94°F");
    assert.equal(Format.temperature(34.2, 93.6, "F", true), "94°");
    assert.equal(Format.speed(9.7, 6, "C"), "10 km/h");
    assert.equal(Format.speed(9.7, 6, "F"), "6 mph");
    assert.equal(Format.distance(9.5, 5.9, "C", "pt"), "9,5 km");
    assert.equal(Format.distance(9.5, 5.9, "F", "en"), "5.9 mi");
    assert.equal(Format.decimal(-0.04, "pt"), "0");
    assert.equal(Format.percent(63), "63%");
});

test("valor que a API não informou aparece como travessão, nunca como zero", () => {
    for (const missing of [undefined, null, NaN]) {
        assert.equal(Format.decimal(missing, "pt"), "—");
        assert.equal(Format.percent(missing), "—");
        for (const unit of ["C", "F"]) {
            assert.equal(Format.temperature(missing, missing, unit), "—");
            assert.equal(Format.speed(missing, missing, unit), "—");
            assert.equal(Format.distance(missing, missing, unit, "pt"), "—");
        }
    }
});

test("horários da API nos dois relógios", () => {
    const cases = [["05:44 AM", "05:44", "5:44 AM"], ["06:51 PM", "18:51", "6:51 PM"], ["12:05 AM", "00:05", "12:05 AM"],
        ["12:30 PM", "12:30", "12:30 PM"], ["No sunrise", "—", "—"], [undefined, "—", "—"]];
    for (const [api, h24, h12] of cases) {
        assert.equal(Format.apiClock(api, true), h24);
        assert.equal(Format.apiClock(api, false), h12);
    }
});

test("validade do alerta", () => {
    const now = new Date(2026, 11, 26, 13, 0);
    assert.equal(Format.alertDeadline(new Date(2026, 11, 26, 18, 5).toISOString(), now, true, "pt"), "18:05");
    assert.equal(Format.alertDeadline(new Date(2026, 11, 28, 9, 0).toISOString(), now, true, "pt"), "28/12 09:00");
    assert.equal(Format.alertDeadline(new Date(2026, 11, 28, 9, 0).toISOString(), now, false, "en"), "12/28 9:00 AM");
    for (const bad of [null, "", "amanhã"]) assert.equal(Format.alertDeadline(bad, now, true, "pt"), null);
});

test("resumo de texto longo termina em palavra inteira", () => {
    assert.equal(Format.excerpt("  um\n dois ", 50), "um dois");
    assert.equal(Format.excerpt("um dois três quatro", 12), "um dois três…");
    assert.equal(Format.excerpt("chuva, vento e granizo", 7), "chuva…");
    assert.equal(Format.excerpt("x".repeat(30), 10), "x".repeat(10) + "…");
    assert.equal(Format.excerpt(null, 10), "");
});

test("novas tentativas e validade do dado", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 99].map((n) => Policy.retryDelay(n, 15)), [10, 30, 60, 120, 300, 300, 300]);
    assert.equal(Policy.retryDelay(9, 1), 60, "nunca espera mais que o intervalo normal");
    assert.ok(Policy.isUsable(60, 15) && !Policy.isUsable(61, 15));
    assert.ok(Policy.isUsable(209, 180) && !Policy.isUsable(211, 180), "intervalo longo não some entre duas consultas");
    assert.ok(!Policy.isUsable(Infinity, 15), "nunca houve dado");
});

test("motivos de erro da WeatherAPI.com", () => {
    const e = (code) => ({ error: { code } });
    assert.equal(Policy.classify(401, e(2006)), "badKey");
    assert.equal(Policy.classify(401, null), "badKey");
    assert.equal(Policy.classify(403, e(2008)), "badKey");
    assert.equal(Policy.classify(403, e(2007)), "quota");
    assert.equal(Policy.classify(400, e(1006)), "badLocation");
    assert.equal(Policy.classify(429, e(2012)), "server");
    assert.equal(Policy.classify(400, e(9999)), "server");
    assert.equal(Policy.classify(502, null), "server");
});

test("o endereço registrado no log não leva a chave", () => {
    assert.equal(Policy.redact("https://api.weatherapi.com/v1/forecast.json?key=SEGREDO&q=1,2"),
        "https://api.weatherapi.com/v1/forecast.json");
});

test("cores de alerta na escala CAP e pólen sem cobertura", () => {
    assert.deepEqual(["Extreme", "Severe", "Moderate", "Minor", "Unknown", null].map(WeatherMap.getAlertLevel),
        ["red", "orange", "yellow", "yellow", "yellow", "yellow"]);
    assert.equal(WeatherMap.summarizePollen({ grass_pollen: null }), null);
    assert.equal(WeatherMap.summarizePollen(null), null);
    assert.deepEqual(WeatherMap.summarizePollen({ grass_pollen: 0 }), { level: "low", max: 0 });
    assert.deepEqual(WeatherMap.summarizePollen({ grass_pollen: 12.4, birch_pollen: 100 }), { level: "veryHigh", max: 100 });
});
