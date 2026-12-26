// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const provider = load("visualcrossing");
const unix = (text) => Date.parse(`${text}-03:00`) / 1000;
const ALL = ["now", "hours", "days", "air", "alerts"];

// Formato da Timeline API (days[].hours[], currentConditions, alerts), com unitGroup=metric.
function timeline() {
    const icons = ["rain", "rain", "showers-day", "wind", "clear-day", "snow", "thunder-showers-day", "fog"];
    const chances = [10, 100, 40, 0, 0, 90, 40, 0];
    const days = icons.map((icon, i) => {
        const start = unix("2026-12-26T00:00:00") + i * 86400;
        return {
            datetime: new Date((start - 3 * 3600) * 1000).toISOString().slice(0, 10), datetimeEpoch: start,
            tempmax: 34, tempmin: 21, precipprob: chances[i], cloudcover: 40, icon,
            sunriseEpoch: start + 5 * 3600, sunsetEpoch: start + 19 * 3600,
            hours: [...Array(24).keys()].map((h) => ({
                datetime: `${String(h).padStart(2, "0")}:00:00`, datetimeEpoch: start + h * 3600, temp: 28,
                precipprob: h, cloudcover: 70, icon: h < 18 ? "partly-cloudy-day" : "rain", aqius: 120,
            })),
        };
    });
    return {
        queryCost: 1, latitude: -16.67861, longitude: -49.25389, timezone: "America/Sao_Paulo", tzoffset: -3, days,
        currentConditions: { datetime: "15:00:00", datetimeEpoch: unix("2026-12-26T15:00:00"), temp: 33.2, feelslike: 34,
            humidity: 41.5, windspeed: 9.4, winddir: 12, visibility: 10, uvindex: 6, cloudcover: 30,
            conditions: "Parcialmente nublado", icon: "partly-cloudy-day", aqius: 55 },
        alerts: [
            { event: "Severe Thunderstorm Warning", headline: "Severe Thunderstorm Warning issued", id: "x",
                onset: "2026-12-26T14:00:00", onsetEpoch: unix("2026-12-26T14:00:00"),
                ends: "2026-12-26T20:00:00", endsEpoch: unix("2026-12-26T20:00:00"),
                language: "en", link: "https://alerts.weather.gov/cap/x", description: "Heavy rain." },
            { headline: "Aviso sem nome de evento", onset: "2026-12-26T16:00:00", ends: "2026-12-27T10:00:00-03:00",
                link: "http://sem-tls.example" },
            { event: "Vencido", endsEpoch: unix("2026-12-26T10:00:00") },
        ],
    };
}

test("ficha", () => validateCard(provider, "visualcrossing"));

test("tudo numa consulta de previsão só", async () => {
    const ctx = context();
    const net = server([["weather.visualcrossing.com", timeline()]]);
    const out = await provider.fetch(ALL, ctx, net.get);
    validate(out, ALL, ctx);
    assert.equal(net.calls.length, 1);
    const url = net.calls[0].url;
    assert.match(url, /\/timeline\/-16\.67861,-49\.25389\/next8days\?/);
    for (const part of ["unitGroup=metric", "iconSet=icons2", "lang=pt", "include=current,days,hours,alerts", ",aqius&",
        "key=CHAVE-DE-TESTE"]) assert.ok(url.includes(part), part);
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual([out.now.tempC, out.now.code, out.now.text, out.now.visibilityKm, out.now.uv, out.now.isDay],
        [33.2, 1003, "Parcialmente nublado", 10, 6, true]);
    assert.equal(out.hours.length, 24);
    assert.deepEqual([out.hours[0].time, out.hours[0].code, out.hours[0].rain], [unix("2026-12-26T15:00:00") * 1000, 1006, 15]);
    assert.deepEqual([out.hours[3].code, out.hours[3].isDay], [1189, true]);         // "rain" não diz se é dia:
    assert.deepEqual([out.hours[4].code, out.hours[4].isDay], [1189, false]);        // vale o sol (18 h e 19 h)
    assert.deepEqual(out.days.map((d) => d.code), [1003, 1189, 1063, 1003, 1000, 1219, 1087, 1135]);
    assert.deepEqual(out.air, { epa: 2 });
    assert.equal(out.alerts.length, 2);
    assert.deepEqual(out.alerts[0], { event: "Severe Thunderstorm Warning", danger: "", level: "yellow",
        start: unix("2026-12-26T14:00:00") * 1000, end: unix("2026-12-26T20:00:00") * 1000, text: "Heavy rain.",
        url: "https://alerts.weather.gov/cap/x" });
    assert.deepEqual([out.alerts[1].event, out.alerts[1].url], ["Aviso sem nome de evento", ""]);
    assert.equal(out.alerts[1].start, unix("2026-12-26T16:00:00") * 1000);           // texto sem fuso: hora do local
    assert.equal(out.alerts[1].end, unix("2026-12-27T10:00:00") * 1000);
});

test("pede só o necessário; ar pela hora em curso ou null", async () => {
    const ctx = context({ lang: "en", keys: { key: "a&b" } });
    const body = timeline();
    delete body.currentConditions.aqius;
    delete body.alerts;
    const net = server([["timeline", body]]);
    validate(await provider.fetch(["now"], ctx, net.get), ["now"], ctx);
    assert.doesNotMatch(net.calls[0].url, /aqius|,alerts/);
    assert.match(net.calls[0].url, /lang=en.*key=a%26b$/);
    assert.deepEqual((await provider.fetch(["air"], ctx, net.get)).air, { epa: 3 });
    assert.deepEqual((await provider.fetch(["alerts"], ctx, net.get)).alerts, []);
    for (const day of body.days) for (const hour of day.hours) delete hour.aqius;
    assert.equal((await provider.fetch(["air"], ctx, server([["timeline", body]]).get)).air, null);
});

test("resposta estranha é erro; motivos das falhas", async () => {
    for (const body of [{}, { days: null }])
        await assert.rejects(provider.fetch(ALL, context(), server([["timeline", body]]).get));
    await assert.rejects(provider.fetch(["now"], context(), server([["timeline", { days: [] }]]).get));
    assert.equal(provider.problem(400, "Bad API Request: invalid location parameter"), "badLocation");
    for (const status of [401, 429, 500]) assert.equal(provider.problem(status, null), null);
});
