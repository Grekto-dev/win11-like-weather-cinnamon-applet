// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, CODES, HOUR } = require("./harness");

const provider = load("meteosource");
const WEATHER = ["now", "hours", "days"];
const naive = (ms) => new Date(ms).toISOString().slice(0, 19);
const paid = (plan) => context({ keys: { key: "CHAVE-DE-TESTE", plan } });

// Formato de https://www.meteosource.com/api/v1/free/openapi.json (timezone=auto: datas locais sem fuso).
function point() {
    const start = Date.parse("2026-12-26T15:00:00Z");
    const wind = { speed: 5, angle: 180, dir: "S" };
    const precipitation = { total: 0, type: "none" };
    const icons = [4, 11, 14, 2, 9, 7, 12];
    return {
        lat: "16.67861S", lon: "49.25389W", elevation: 750, timezone: "America/Sao_Paulo", units: "metric",
        current: { icon: "partly_sunny", icon_num: 4, summary: "Partly sunny", temperature: 30.5, wind, precipitation,
            cloud_cover: 40 },
        hourly: { data: [...Array(24).keys()].map((i) => ({ date: naive(start + i * HOUR), weather: "light_rain",
            icon: i < 4 ? 10 : 26, summary: "Light rain", temperature: 28, wind, cloud_cover: { total: 70 }, precipitation })) },
        daily: { data: icons.map((icon, i) => ({ day: naive(Date.parse("2026-12-26T00:00:00Z") + i * 24 * HOUR).slice(0, 10),
            weather: "x", icon, summary: "x", all_day: { weather: "x", icon, temperature: 27, temperature_min: 20,
                temperature_max: 33, wind, cloud_cover: { total: 50 }, precipitation }, morning: null, afternoon: null,
            evening: null })) },
    };
}

test("ficha", () => validateCard(provider, "meteosource"));

test("plano grátis: uma consulta, chave no cabeçalho, o que não há é null", async () => {
    const ctx = context();
    const net = server([["/api/v1/free/point", point()]]);
    const out = await provider.fetch(WEATHER, ctx, net.get);
    validate(out, WEATHER, ctx);
    assert.equal(net.calls.length, 1);
    assert.equal(net.calls[0].headers["X-API-Key"], "CHAVE-DE-TESTE");
    assert.doesNotMatch(net.calls[0].url, /CHAVE|key=/);
    assert.match(net.calls[0].url, /lat=-16.67861&lon=-49.25389&sections=current,hourly,daily&timezone=auto&language=en&units=metric$/);
    assert.deepEqual(out.now, { time: ctx.now, tempC: 30.5, feelsC: null, code: 1003, isDay: true, text: null, windKph: 18,
        windDeg: 180, humidity: null, visibilityKm: null, uv: null });
    // 15:00 no local é 18:00 UTC.
    assert.equal(out.hours[0].time, Date.parse("2026-12-26T18:00:00Z"));
    assert.deepEqual([out.hours[0].code, out.hours[0].isDay, out.hours[0].rain], [1183, true, null]);
    assert.deepEqual([out.hours[4].code, out.hours[4].isDay], [1000, false]);
    assert.deepEqual(out.days.map((d) => d.code), [1003, 1189, 1276, 1000, 1135, 1009, 1063]);
    assert.deepEqual([out.days[0].date, out.days[0].maxC, out.days[0].minC, out.days[0].rain, out.days[0].sunrise],
        ["2026-12-26", 33, 20, null, null]);
    assert.equal("offset" in out, false);
});

test("o texto só vem no idioma pedido", async () => {
    const net = server([["/free/point", point()]]);
    const en = await provider.fetch(["now"], context({ lang: "en" }), net.get);
    assert.equal(en.now.text, "Partly sunny");
});

test("plano pago: endereço, idioma e campos a mais", async () => {
    const body = point();
    Object.assign(body.current, { feels_like: 33, humidity: 45, uv_index: 7.5, visibility: 24.1 });
    for (const h of body.hourly.data) h.probability = { precipitation: 35, storm: 5, freeze: 0 };
    body.daily.data[0].all_day.probability = { precipitation: 60 };
    body.daily.data[0].astro = { sun: { rise: "2026-12-26T05:40:00", set: "2026-12-26T18:55:00" } };
    const ctx = paid("Standard");
    const net = server([["/api/v1/standard/point", body]]);
    const out = await provider.fetch(WEATHER, ctx, net.get);
    validate(out, WEATHER, ctx);
    assert.match(net.calls[0].url, /language=pt/);
    assert.deepEqual([out.now.feelsC, out.now.humidity, out.now.uv, out.now.text], [33, 45, 7.5, "Partly sunny"]);
    assert.deepEqual([out.hours[0].rain, out.days[0].rain], [35, 60]);
    assert.equal(out.days[0].sunrise, Date.parse("2026-12-26T08:40:00Z"));
});

test("todos os ícones documentados (2 a 36) têm correspondente", async () => {
    for (let icon = 2; icon <= 36; icon++) {
        const body = point();
        body.current.icon_num = icon;
        const out = await provider.fetch(["now"], context(), server([["point", body]]).get);
        assert.ok(CODES.includes(out.now.code), `${icon} -> ${out.now.code}`);
    }
});

test("sem plano pago, ar e avisos nem são pedidos", async () => {
    const net = server([]);
    for (const [kind, ctx] of [["air", context()], ["alerts", context()], ["air", paid("startup")], ["air", paid("outro")]])
        await assert.rejects(provider.fetch([kind], ctx, net.get), (error) =>
            error.problem === "plan" && provider.problem(error.status, error.body) === "plan");
    assert.equal(net.calls.length, 0);
});

test("qualidade do ar: a hora em curso, na categoria da US EPA", async () => {
    const ctx = paid("flexi");
    const body = { timezone: "UTC", data: [
        { date: "2026-12-26T18:00:00", air_quality: 2, pm25: 40, pm10: 20, ozone_surface: 60, no2_surface: 10,
            so2_surface: 4, co_surface: 130 },
        { date: "2026-12-26T21:00:00", air_quality: 6, pm25: 300 }] };
    const net = server([["/api/v1/flexi/air_quality", body]]);
    const out = await provider.fetch(["air"], ctx, net.get);
    validate(out, ["air"], ctx);
    assert.deepEqual(out, { air: { epa: 3 } });
    assert.match(net.calls[0].url, /timezone=UTC$/);
    const none = await provider.fetch(["air"], ctx, server([["air_quality", { data: [] }]]).get);
    assert.deepEqual(none, { air: null });
});

test("avisos", async () => {
    const ctx = paid("startup");
    const alert = (severity, event, expires) => ({ event, severity, certainty: "Likely", onset: "2026-12-26T14:00:00",
        expires, sender: "NWS", headline: "Headline", description: "Description" });
    const net = server([["/api/v1/startup/point", { alerts: { data: [
        alert("Extreme", "Tornado Warning", "2026-12-27T00:00:00"), alert("Severe", "Aviso de vento", "2026-12-27T00:00:00"),
        alert("Minor", "Geada", null), alert("Severe", "Antigo", "2026-12-26T15:00:00")] } }]]);
    const out = await provider.fetch(["alerts"], ctx, net.get);
    validate(out, ["alerts"], ctx);
    assert.match(net.calls[0].url, /sections=alerts&timezone=UTC&language=pt/);
    assert.deepEqual(out.alerts.map((a) => a.level), ["red", "orange", "yellow"]);
    assert.equal(out.alerts[0].start, Date.parse("2026-12-26T14:00:00Z"));
    const none = await provider.fetch(["alerts"], ctx, server([["point", { alerts: { data: [] } }]]).get);
    assert.deepEqual(none, { alerts: [] });
});

test("resposta estranha é erro, não dado vazio", async () => {
    for (const body of [{}, { current: {}, hourly: {}, daily: {} }, { hourly: { data: [] }, daily: { data: [] } }])
        for (const kind of WEATHER)
            await assert.rejects(provider.fetch([kind], context(), server([["point", body]]).get), `${kind}`);
    await assert.rejects(provider.fetch(["air"], paid("flexi"), server([["air_quality", {}]]).get));
    await assert.rejects(provider.fetch(["alerts"], paid("flexi"), server([["point", {}]]).get));
});

test("erros da API", async () => {
    const http = server([["point", { fail: { status: 402, body: { detail: "limit" } } }]]);
    await assert.rejects(provider.fetch(["now"], context(), http.get), { status: 402 });
    assert.equal(provider.problem(402, { detail: "x" }), "quota");
    assert.equal(provider.problem(429, null), "quota");
    assert.equal(provider.problem(403, { detail: "x" }), "badKey");
    assert.equal(provider.problem(400, { detail: "Invalid lat parameter" }), "badLocation");
    assert.equal(provider.problem(422, { detail: [{ loc: ["query", "lon"], msg: "x" }] }), "badLocation");
    assert.equal(provider.problem(400, { detail: "Invalid units" }), null);
    assert.equal(provider.problem(500, null), null);
});
