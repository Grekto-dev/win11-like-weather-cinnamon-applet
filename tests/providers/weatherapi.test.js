// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// WeatherAPI.com e INMET no formato comum, com respostas no formato de cada API.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const weatherapi = load("weatherapi");
const inmet = load("inmet");
const ALL = ["now", "hours", "days", "air", "alerts"];

function forecast(offset = -3, localtime = "2026-12-26 15:10") {
    const start = Date.parse("2026-12-26T00:00:00Z") - offset * HOUR;
    const date = (i) => new Date(Date.parse("2026-12-26T00:00:00Z") + i * 24 * HOUR).toISOString().slice(0, 10);
    const [h, m] = localtime.slice(11).split(":").map(Number);
    return {
        location: { localtime, localtime_epoch: (start + (h * 60 + m) * 60000) / 1000 + 38 },
        current: { last_updated_epoch: (start + 15 * HOUR) / 1000, temp_c: 34, is_day: 1, feelslike_c: 36.4,
            condition: { code: 1003, text: "Parcialmente nublado" }, wind_kph: 9.7, wind_degree: 250, humidity: 40, vis_km: 10, uv: 11.5,
            air_quality: { "us-epa-index": 1 } },
        forecast: { forecastday: [0, 1, 2].map((i) => ({
            date: date(i), astro: { sunrise: "05:44 AM", sunset: "06:51 PM" },
            day: { maxtemp_c: 35 + i, mintemp_c: 21 + i, daily_chance_of_rain: 10 * i, daily_chance_of_snow: 0, condition: { code: 1000 } },
            hour: [...Array(24).keys()].map((n) => ({ time_epoch: start / 1000 + (i * 24 + n) * 3600, temp_c: 20 + (n % 10), is_day: 1,
                chance_of_rain: n, chance_of_snow: 0, condition: { code: 1000 } })),
        })) },
        alerts: { alert: [{ event: "Flood  Warning", severity: "Severe", effective: "2026-12-26T10:00:00-03:00",
            expires: "2026-12-27T10:00:00-03:00", desc: "a\n b" }] },
    };
}

test("fichas", () => {
    validateCard(weatherapi, "weatherapi");
    validateCard(inmet, "inmet");
});

test("tempo, horas, dias, ar e avisos numa consulta", async () => {
    const ctx = context();
    const net = server([["forecast.json", forecast()]]);
    const out = await weatherapi.fetch(ALL, ctx, net.get);
    validate(out, ALL, ctx);
    assert.equal(net.calls.length, 1);
    assert.match(net.calls[0].url, /key=CHAVE-DE-TESTE&q=-16\.67861,-49\.25389&lang=pt&days=8&aqi=yes&alerts=yes$/);
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual([out.now.tempC, out.now.windDeg, out.now.text, out.air.epa], [34, 250, "Parcialmente nublado", 1]);
    assert.deepEqual([out.hours.length, out.hours[0].time, out.hours[0].rain], [24, Date.parse("2026-12-26T15:00:00-03:00"), 15]);
    assert.equal(out.days[0].sunrise, Date.parse("2026-12-26T05:44:00-03:00"));
    assert.equal(out.days[0].sunset, Date.parse("2026-12-26T18:51:00-03:00"));
    assert.deepEqual(out.alerts, [{ event: "Flood Warning", danger: "", level: "orange", start: Date.parse("2026-12-26T10:00:00-03:00"),
        end: Date.parse("2026-12-27T10:00:00-03:00"), text: "a b", url: "" }]);
});

test("relógio do local em fusos quebrados", async () => {
    for (const offset of [5.5, -3, 0]) {
        const net = server([["forecast.json", forecast(offset)]]);
        assert.equal((await weatherapi.fetch(["now"], context(), net.get)).offset, offset * HOUR);
    }
});

test("resposta incompleta: erro no que é essencial, null no resto", async () => {
    const ask = (body, kinds = ["now"]) => weatherapi.fetch(kinds, context(), server([["forecast.json", body]]).get);
    for (const bad of [{}, { location: {}, current: {} }]) await assert.rejects(ask(bad));
    const bare = { location: {}, current: { condition: { code: 1063 }, temp_c: 34 } };
    const out = await ask(bare, ALL);
    assert.deepEqual([out.now.feelsC, out.now.windKph, out.now.text, out.air, out.days, out.alerts], [null, null, null, null, [], []]);
    assert.equal(out.offset, -3 * HOUR, "sem a informação, vale o conhecido");
});

test("pólen: consulta própria, só em plano pago", async () => {
    const body = { location: {}, current: { pollen: { Grass: 41, Birch: 2 } } };
    const net = server([["current.json", body]]);
    assert.deepEqual((await weatherapi.fetch(["pollen"], context(), net.get)).pollen, { level: "moderate", value: 41, unit: "grains" });
    assert.match(net.calls[0].url, /&pollen=yes$/);
    await assert.rejects(weatherapi.fetch(["pollen"], context(), server([["current.json", { location: {}, current: {} }]]).get),
        (e) => e.problem === "plan");
});

test("códigos de erro da WeatherAPI.com", () => {
    const e = (code) => ({ error: { code } });
    assert.deepEqual([2006, 2008, 1002].map((c) => weatherapi.problem(403, e(c))), ["badKey", "badKey", "badKey"]);
    assert.deepEqual([2007, 2011].map((c) => weatherapi.problem(403, e(c))), ["quota", "quota"]);
    assert.equal(weatherapi.problem(403, e(2009)), "plan");
    assert.equal(weatherapi.problem(400, e(1006)), "badLocation");
    assert.equal(weatherapi.problem(401, null), "badKey");
    assert.equal(weatherapi.problem(502, null), null);
});

test("INMET: resposta que não é lista não quer dizer sem avisos", async () => {
    const ctx = context({ municipality: "5208707" });
    const out = await inmet.fetch(["alerts"], ctx, server([["getByGeocode/5208707", []]]).get);
    validate(out, ["alerts"], ctx);
    await assert.rejects(inmet.fetch(["alerts"], ctx, server([["getByGeocode", { message: "x" }]]).get));
});
