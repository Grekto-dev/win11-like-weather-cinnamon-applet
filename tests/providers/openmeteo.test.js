// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const provider = load("openmeteo");
const unix = (text) => Date.parse(`${text}-03:00`) / 1000;

// Formato de https://open-meteo.com/en/docs com timeformat=unixtime.
function forecast() {
    const start = unix("2026-12-26T15:00:00");
    const days = [...Array(8).keys()].map((i) => unix("2026-12-26T00:00:00") + i * 86400);
    const many = (v) => days.map(() => v);
    const hours = [...Array(24).keys()].map((i) => start + i * 3600);
    return {
        utc_offset_seconds: -10800,
        current: { time: start + 600, temperature_2m: 34.5, relative_humidity_2m: 26, apparent_temperature: 34, is_day: 1,
            weather_code: 2, cloud_cover: 79, wind_speed_10m: 8.7, wind_direction_10m: 6, uv_index: 3.7, visibility: 57700 },
        hourly: { time: hours, temperature_2m: hours.map(() => 30), precipitation_probability: hours.map((_, i) => i),
            weather_code: hours.map(() => 61), is_day: hours.map((_, i) => (i < 4 ? 1 : 0)) },
        daily: { time: days, weather_code: [3, 2, 53, 51, 1, 63, 95, 45], temperature_2m_max: many(36), temperature_2m_min: many(22),
            precipitation_probability_max: [25, 13, 39, 10, 2, 100, 40, 0], cloud_cover_mean: [49, 24, 7, 11, 13, 90, 80, 95],
            sunrise: days.map((d) => d + 5 * 3600), sunset: days.map((d) => d + 19 * 3600) },
    };
}

test("ficha", () => validateCard(provider, "openmeteo"));

test("tempo, horas e dias numa consulta só", async () => {
    const ctx = context({ keys: {} });
    const net = server([["api.open-meteo.com/v1/forecast", forecast()]]);
    const out = await provider.fetch(["now", "hours", "days"], ctx, net.get);
    validate(out, ["now", "hours", "days"], ctx);
    assert.equal(net.calls.length, 1);
    assert.doesNotMatch(net.calls[0].url, /apikey/);
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual([out.now.tempC, out.now.code, out.now.visibilityKm, out.now.windDeg], [34.5, 1003, 57.7, 6]);
    assert.deepEqual([out.hours[0].rain, out.hours[0].code, out.hours[0].isDay], [0, 1183, true]);
    assert.deepEqual(out.days.map((d) => d.date.slice(5)), ["12-26", "12-27", "12-28", "12-29", "12-30", "12-31", "01-01", "01-02"]);
    assert.deepEqual(out.days.map((d) => d.code), [1003, 1003, 1063, 1000, 1000, 1189, 1087, 1135]);
});

test("ar e pólen; fora da Europa não há pólen", async () => {
    const ctx = context({ keys: {} });
    const none = { alder_pollen: null, birch_pollen: null, grass_pollen: null, mugwort_pollen: null, olive_pollen: null, ragweed_pollen: null };
    const out = await provider.fetch(["air", "pollen"], ctx, server([["air-quality", { current: { us_aqi: 55, ...none } }]]).get);
    validate(out, ["air", "pollen"], ctx);
    assert.deepEqual(out, { air: { epa: 2 }, pollen: null });
    const eu = await provider.fetch(["pollen"], ctx, server([["air-quality", { current: { ...none, birch_pollen: 63.4 } }]]).get);
    assert.deepEqual(eu.pollen, { level: "high", value: 63, unit: "grains" });
});

test("chave comercial muda o endereço", async () => {
    const net = server([["customer-api.open-meteo.com", forecast()]]);
    await provider.fetch(["now"], context({ keys: { key: "a b" } }), net.get);
    assert.match(net.calls[0].url, /apikey=a%20b$/);
});

test("resposta estranha é erro, não dado vazio", async () => {
    for (const body of [{}, { current: {}, hourly: {}, daily: {} }])
        await assert.rejects(provider.fetch(["now"], context({ keys: {} }), server([["forecast", body]]).get));
    assert.equal(provider.problem(400, { reason: "Latitude must be in range of -90 to 90°" }), "badLocation");
    assert.equal(provider.problem(500, {}), null);
});
