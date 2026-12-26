// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, CODES, HOUR } = require("./harness");

const provider = load("tomorrow");
const WEATHER = ["now", "hours", "days"];
const local = (ms) => `${new Date(ms - 3 * HOUR).toISOString().slice(0, 19)}-03:00`;
const at = (text) => Date.parse(`${text}-03:00`);

// Formato de https://docs.tomorrow.io/recipes/build-your-own-weather-app-with-one-call (timezone no local).
function timelines() {
    const values = (extra) => ({ temperature: 31, temperatureApparent: 32.5, weatherCode: 1101, windSpeed: 5,
        windDirection: 90, humidity: 40, visibility: 16, uvIndex: 6, precipitationProbability: 10, ...extra });
    const interval = (ms, v) => ({ startTime: local(ms), values: v });
    const first = at("2026-12-26T09:00:00");
    const days = [...Array(7).keys()].map((i) => at("2026-12-25T06:00:00") + i * 24 * HOUR);
    const codes = [10000, 42080, 80000, 11010, 21080, 40000, 10010];
    return { data: { timelines: [
        { timestep: "current", intervals: [interval(at("2026-12-26T15:09:00"), values())] },
        { timestep: "1h", intervals: [...Array(36).keys()].map((i) => interval(first + i * HOUR,
            values({ weatherCode: 4200, precipitationProbability: i }))) },
        { timestep: "1d", intervals: days.map((ms, i) => interval(ms, values({ temperatureMax: 33 + i, temperatureMin: 20,
            weatherCodeDay: codes[i], sunriseTime: local(ms), sunsetTime: local(ms + 13 * HOUR),
            precipitationProbability: 55 }))) },
    ] }, warnings: [{ code: 246009, type: "Missing Time Range" }] };
}

test("ficha", () => validateCard(provider, "tomorrow"));

test("tempo, horas e dias numa consulta só, com a chave no cabeçalho", async () => {
    const ctx = context();
    const net = server([["/v4/timelines", timelines()]]);
    const out = await provider.fetch(WEATHER, ctx, net.get);
    validate(out, WEATHER, ctx);
    assert.equal(net.calls.length, 1);
    assert.equal(net.calls[0].headers.apikey, "CHAVE-DE-TESTE");
    assert.doesNotMatch(net.calls[0].url, /CHAVE|apikey/);
    for (const part of ["location=-16.67861,-49.25389", "units=metric", "timesteps=current,1h,1d", "timezone=auto",
        "startTime=nowMinus6h", "endTime=nowPlus5d"]) assert.ok(net.calls[0].url.includes(part), part);
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual([out.now.tempC, out.now.feelsC, out.now.code, out.now.windKph, out.now.visibilityKm, out.now.uv],
        [31, 32.5, 1003, 18, 16, 6]);
    assert.equal(out.now.time, at("2026-12-26T15:09:00"));
    assert.deepEqual([out.hours.length, out.hours[0].time, out.hours[0].code, out.hours[0].rain],
        [24, at("2026-12-26T15:00:00"), 1183, 6]);
    assert.deepEqual(out.days.map((d) => d.date.slice(5)), ["12-26", "12-27", "12-28", "12-29", "12-30", "12-31"]);
    assert.deepEqual(out.days.map((d) => d.code), [1189, 1276, 1003, 1135, 1153, 1009]);
    assert.equal(out.days[0].sunrise, at("2026-12-26T06:00:00"));
});

test("só o que foi pedido", async () => {
    const out = await provider.fetch(["days"], context(), server([["timelines", timelines()]]).get);
    validate(out, ["days"], context());
});

test("todos os códigos documentados têm correspondente", async () => {
    const documented = [1000, 1100, 1101, 1102, 1001, 1103, 2100, 2101, 2102, 2103, 2106, 2107, 2108, 2000, 4204, 4203, 4205,
        4000, 4200, 4213, 4214, 4215, 4209, 4208, 4210, 4001, 4211, 4202, 4212, 4201, 5115, 5116, 5117, 5001, 5100, 5102,
        5103, 5104, 5122, 5105, 5106, 5107, 5000, 5101, 5119, 5120, 5121, 5110, 5108, 5114, 5112, 6000, 6003, 6002, 6004,
        6204, 6206, 6205, 6203, 6209, 6200, 6213, 6214, 6215, 6001, 6212, 6220, 6222, 6207, 6202, 6208, 6201, 7110, 7111,
        7112, 7102, 7108, 7107, 7109, 7000, 7105, 7106, 7115, 7117, 7103, 7113, 7114, 7116, 7101, 8001, 8003, 8002, 8000];
    for (const id of documented) {
        for (const value of [id, id * 10, id * 10 + 1]) {
            const body = timelines();
            body.data.timelines[0].intervals[0].values.weatherCode = value;
            const out = await provider.fetch(["now"], context(), server([["timelines", body]]).get);
            assert.ok(CODES.includes(out.now.code), `${value} -> ${out.now.code}`);
        }
    }
});

test("ar e pólen; sem os campos é plano, com null é sem medição", async () => {
    const ctx = context();
    const answer = (values, warnings) => server([["timelines",
        { data: { timelines: [{ timestep: "current", intervals: [{ startTime: "2026-12-26T18:10:00Z", values }] }] }, warnings }]]);
    const net = answer({ epaIndex: 72, treeIndex: 1, grassIndex: 4, weedIndex: null });
    const out = await provider.fetch(["air", "pollen"], ctx, net.get);
    validate(out, ["air", "pollen"], ctx);
    assert.deepEqual(out, { air: { epa: 2 }, pollen: { level: "high", value: null, unit: "upi" } });
    assert.match(net.calls[0].url, /fields=epaIndex,treeIndex,grassIndex,weedIndex&timesteps=current$/);
    const none = await provider.fetch(["air", "pollen"], ctx,
        answer({ epaIndex: null, treeIndex: null, grassIndex: null, weedIndex: null }).get);
    assert.deepEqual(none, { air: null, pollen: null });
    const outside = await provider.fetch(["pollen"], ctx, answer({}, [{ type: "Location Bounded Field" }]).get);
    assert.deepEqual(outside, { pollen: null });
    await assert.rejects(provider.fetch(["air"], ctx, answer({}).get), { problem: "plan" });
});

// Formato de https://docs.tomorrow.io/reference/get-events e .../events-overview.
test("avisos", async () => {
    const ctx = context();
    const event = (severity, title, end) => ({ insight: "thunderstorms", severity, startTime: "2026-12-26T14:00:00Z",
        endTime: end, eventValues: { title, description: "Chuva intensa.", instruction: "Procure abrigo.", origin: "INMET" } });
    const net = server([["/v4/events", { data: { events: [
        event("Extreme", "Tempestade", "2026-12-27T00:00:00Z"), event("severe", "Vendaval", "2026-12-27T00:00:00+0000"),
        event("unknown", "Chuva", "2026-12-27T00:00:00Z"), event("severe", "Antigo", "2026-12-26T15:00:00Z"),
        event("unknown", "Chuva", "2026-12-27T00:00:00Z")] } }]]);
    const out = await provider.fetch(["alerts"], ctx, net.get);
    validate(out, ["alerts"], ctx);
    assert.deepEqual(out.alerts.map((a) => [a.event, a.level]),
        [["Tempestade", "red"], ["Vendaval", "orange"], ["Chuva", "yellow"]]);
    assert.equal(out.alerts[0].text, "Chuva intensa.\n\nProcure abrigo.");
    assert.equal(net.calls[0].headers.apikey, "CHAVE-DE-TESTE");
    assert.match(net.calls[0].url, /insights=air&insights=fires/);
    assert.doesNotMatch(net.calls[0].url, /CHAVE|apikey/);
    const empty = await provider.fetch(["alerts"], ctx, server([["events", { data: { events: [] } }]]).get);
    assert.deepEqual(empty, { alerts: [] });
});

test("resposta estranha é erro, não dado vazio", async () => {
    const empty = { data: { timelines: [] } };
    for (const body of [{}, { data: {} }, empty])
        for (const kind of WEATHER)
            await assert.rejects(provider.fetch([kind], context(), server([["timelines", body]]).get), `${kind}`);
    await assert.rejects(provider.fetch(["alerts"], context(), server([["events", {}]]).get));
});

test("erros da API", async () => {
    const http = server([["timelines", { fail: { status: 429, body: { code: 429001 } } }]]);
    await assert.rejects(provider.fetch(["now"], context(), http.get), { status: 429 });
    const cases = [[401, 401001, "badKey"], [402, 402001, "quota"], [403, 403001, "plan"], [403, 403002, "quota"],
        [403, 403003, "plan"], [429, 429001, "quota"], [500, 500001, null]];
    for (const [status, code, reason] of cases) assert.equal(provider.problem(status, { code }), reason, `${code}`);
    assert.equal(provider.problem(400, { code: 400002, message: "Invalid location" }), "badLocation");
    assert.equal(provider.problem(400, { code: 400002, message: "Invalid fields" }), null);
    assert.equal(provider.problem(401, null), null);
});
