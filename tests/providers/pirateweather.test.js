// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const provider = load("pirateweather");
const unix = (text) => Date.parse(`${text}-03:00`) / 1000;
const ALL = ["now", "hours", "days", "air", "alerts"];

// Formato de https://docs.pirateweather.net/en/latest/API/data-blocks/ com units=ca e version=2.
function forecast() {
    const start = unix("2026-12-26T15:00:00");
    const icons = ["possible-rain-day", "rain", "thunderstorm", "mostly-cloudy-day", "wind", "fog", "clear-day", "none"];
    return {
        latitude: -16.67861, longitude: -49.25389, timezone: "America/Sao_Paulo", offset: -3, elevation: 749,
        currently: { time: start + 600, summary: "Parcialmente nublado", icon: "partly-cloudy-day", temperature: 33.2,
            apparentTemperature: 35.1, humidity: 0.41, windSpeed: 9.4, windBearing: 12, visibility: 16.09, uvIndex: 6.3,
            cloudCover: 0.5, airQualityIndex: 55 },
        hourly: { data: [...Array(48).keys()].map((i) => ({ time: start + i * 3600, icon: i < 4 ? "light-rain" : "clear-night",
            temperature: 28, precipProbability: i / 100, precipType: "rain", cloudCover: 0.9, airQualityIndex: 120 })) },
        daily: { data: icons.map((icon, i) => {
            const day = unix("2026-12-26T00:00:00") + i * 86400;
            return { time: day, icon, temperatureMax: 34, temperatureMin: 21, temperatureHigh: 33, temperatureLow: 22,
                precipProbability: 0.35, cloudCover: 0.2, sunriseTime: day + 5 * 3600, sunsetTime: i ? day + 19 * 3600 : -999 };
        }) },
        alerts: [
            { title: "Tempestade", regions: ["Goiás"], severity: "Severe", time: start - 3600, expires: start + 7200,
                description: "Chuva forte.", uri: "https://alerts.example/1" },
            { title: "Onda de calor", severity: "Extreme", time: start, expires: -999, description: "Calor.", uri: "http://x" },
            { title: "Vento", severity: "Unknown", time: start, expires: start - 3600, description: "", uri: "" },
        ],
    };
}

test("ficha", () => validateCard(provider, "pirateweather"));

test("tudo numa chamada, com a chave no caminho do endereço", async () => {
    const ctx = context();
    const net = server([["api.pirateweather.net/forecast", forecast()]]);
    const out = await provider.fetch(ALL, ctx, net.get);
    validate(out, ALL, ctx);
    assert.equal(net.calls.length, 1);
    const { url, headers } = net.calls[0];
    assert.equal(headers, undefined);
    for (const part of ["/forecast/CHAVE-DE-TESTE/-16.67861,-49.25389?", "units=ca", "version=2", "aqiunits=us", "icon=pirate", "lang=pt",
        "exclude=minutely,flags"]) assert.ok(url.includes(part), part);
    assert.ok(url.endsWith("exclude=minutely,flags"), "nenhum bloco pedido fica de fora");
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual([out.now.tempC, out.now.feelsC, out.now.code, out.now.humidity, out.now.visibilityKm, out.now.text],
        [33.2, 35.1, 1003, 41, 16.09, "Parcialmente nublado"]);
    assert.equal(out.hours.length, 24);
    assert.deepEqual([out.hours[0].code, out.hours[4].code, out.hours[4].isDay, out.hours[4].rain], [1183, 1000, false, 4]);
    assert.deepEqual(out.days.map((d) => d.code), [1063, 1189, 1276, 1006, 1000, 1135, 1000, 1000]);
    assert.deepEqual([out.days[0].date, out.days[0].maxC, out.days[0].rain, out.days[0].sunset], ["2026-12-26", 34, 35, null]);
    assert.deepEqual(out.air, { epa: 2 });
    assert.deepEqual(out.alerts.map((a) => [a.event, a.level, a.end === null, a.url]), [
        ["Tempestade", "orange", false, "https://alerts.example/1"], ["Onda de calor", "red", true, ""]]);
});

test("-999 é ausência; chuva congelante; blocos não pedidos ficam de fora", async () => {
    const ctx = context({ lang: "en" });
    const body = forecast();
    Object.assign(body.currently, { icon: "light-sleet", precipType: "ice", visibility: -999, uvIndex: -999, airQualityIndex: -999 });
    delete body.alerts;
    const net = server([["forecast", body]]);
    const now = (await provider.fetch(["now"], ctx, net.get)).now;
    assert.deepEqual([now.code, now.visibilityKm, now.uv], [1198, null, null]);
    assert.match(net.calls[0].url, /lang=en&exclude=minutely,flags,hourly,daily,alerts$/);
    assert.deepEqual((await provider.fetch(["air"], ctx, net.get)).air, { epa: 3 });     // o da hora em curso
    assert.deepEqual((await provider.fetch(["alerts"], ctx, net.get)).alerts, []);
    assert.match(net.calls[2].url, /exclude=minutely,flags,currently,hourly,daily$/);
    for (const hour of body.hourly.data) hour.airQualityIndex = -999;
    assert.equal((await provider.fetch(["air"], ctx, server([["forecast", body]]).get)).air, null);
});

test("resposta estranha é erro; motivos das falhas", async () => {
    for (const body of [{}, { offset: -3 }, { offset: -3, currently: {} }])
        await assert.rejects(provider.fetch(["now"], context(), server([["forecast", body]]).get));
    for (const kind of ["hours", "days"])
        await assert.rejects(provider.fetch([kind], context(), server([["forecast", { offset: -3 }]]).get));
    assert.equal(provider.problem(400, { message: "Invalid Location Specification" }), "badLocation");
    for (const status of [401, 404, 429, 500]) assert.equal(provider.problem(status, null), null);
});
