// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const provider = load("openweather");
const unix = (text) => Date.parse(`${text}-03:00`) / 1000;
const condition = (id, icon = "01d", description = "céu limpo") => [{ id, main: "x", description, icon }];

// Formato de https://openweathermap.org/api/current com units=metric.
function current(extra = {}) {
    return {
        coord: { lon: -49.25, lat: -16.68 }, weather: condition(501, "10d", "chuva moderada"), base: "stations",
        main: { temp: 34.5, feels_like: 35.2, temp_min: 34.5, temp_max: 34.5, pressure: 1012, humidity: 40 },
        visibility: 10000, wind: { speed: 2.5, deg: 121, gust: 3.4 }, rain: { "1h": 2.7 }, clouds: { all: 75 },
        dt: unix("2026-12-26T15:05:00"),
        sys: { country: "BR", sunrise: unix("2026-12-26T05:45:00"), sunset: unix("2026-12-26T18:55:00") },
        timezone: -10800, id: 3462377, name: "Goiânia", cod: 200, ...extra,
    };
}

// Formato de https://openweathermap.org/api/forecast5: 40 passos de 3 h.
function forecast(change = () => ({}), start = unix("2026-12-26T18:00:00"), timezone = -10800) {
    const list = [...Array(40).keys()].map((i) => {
        const dt = start + i * 10800;
        const hour = new Date((dt + timezone) * 1000).getUTCHours();
        const local = new Date((dt + timezone) * 1000).toISOString().slice(0, 10);
        return {
            dt, main: { temp: 20 + hour / 2, feels_like: 22, temp_min: 0, temp_max: 50, humidity: 60 },
            weather: condition(800), clouds: { all: 5 }, wind: { speed: 1, deg: 90 }, visibility: 10000, pop: 0,
            sys: { pod: hour >= 6 && hour < 18 ? "d" : "n" }, ...change(local, hour, i),
        };
    });
    return { cod: "200", message: 0, cnt: 40, list, city: { name: "Goiânia", timezone, sunrise: 0, sunset: 0 } };
}

// Formato de https://openweathermap.org/api/air-pollution.
function pollution(components, aqi = 1) {
    return { coord: [-16.68, -49.25], list: [{ dt: unix("2026-12-26T15:00:00"), main: { aqi }, components }] };
}

const net = (now = current(), next = forecast()) => server([["/data/2.5/weather", now], ["/data/2.5/forecast", next]]);
const ask = (kinds, answers, ctx = context()) => provider.fetch(kinds, ctx, answers.get);

test("ficha", () => {
    validateCard(provider, "openweather");
    assert.match(provider.card.credit, /Weather data provided by OpenWeather/);
    assert.deepEqual(provider.card.groups, [["now", "hours", "days"], ["air"], ["alerts"]]);
});

test("tempo, horas e dias: duas consultas, métrico, em português", async () => {
    const ctx = context({ keys: { key: "a b&c" } });
    const answers = net();
    const out = await ask(["now", "hours", "days"], answers, ctx);
    validate(out, ["now", "hours", "days"], ctx);
    assert.equal(answers.calls.length, 2);
    for (const { url } of answers.calls) {
        assert.match(url, /^https:\/\/api\.openweathermap\.org\/data\/2\.5\//);
        assert.match(url, /units=metric&lang=pt_br&appid=a%20b%26c$/);
    }
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual(out.now, {
        time: unix("2026-12-26T15:05:00") * 1000, tempC: 34.5, feelsC: 35.2, code: 1189, isDay: true,
        text: "Chuva moderada", windKph: 9, windDeg: 121, humidity: 40, uv: null, visibilityKm: 10,
    });
    assert.equal(out.hours.length, 40);
    assert.deepEqual([out.hours[0].tempC, out.hours[0].code, out.hours[0].isDay, out.hours[0].rain], [29, 1000, false, 0]);
});

test("só o pedido é consultado", async () => {
    const one = net();
    assert.deepEqual(Object.keys(await ask(["now"], one)).sort(), ["now", "offset"]);
    assert.equal(one.calls.length, 1);
    const two = net();
    await ask(["hours"], two);
    assert.match(two.calls[0].url, /forecast/);
    assert.equal(two.calls.length, 1);
});

test("dias pela data do local, com a leitura atual em hoje e sem o último dia incompleto", async () => {
    const ctx = context();
    const out = await ask(["days"], net());
    validate(out, ["days"], ctx);
    // 40 passos desde 18h: 2 hoje, 4 dias inteiros e 6 passos em 31/12.
    assert.deepEqual(out.days.map((d) => d.date.slice(5)), ["12-26", "12-27", "12-28", "12-29", "12-30", "12-31"]);
    assert.deepEqual([out.days[0].maxC, out.days[0].minC], [34.5, 29]);
    assert.deepEqual([out.days[1].maxC, out.days[1].minC], [30.5, 20]);    // temp_min/temp_max não entram
    assert.equal(out.days[0].sunrise, unix("2026-12-26T05:45:00") * 1000);
    assert.equal(out.days[1].sunrise, null);
    // Começando às 15h, 31/12 só teria até o meio-dia: fica de fora.
    const shorter = await ask(["days"], net(current(), forecast(undefined, unix("2026-12-26T15:00:00"))));
    assert.equal(shorter.days.at(-1).date, "2026-12-30");
});

test("fim do dia: hoje sai da leitura atual", async () => {
    const ctx = context({ now: Date.parse("2026-12-26T22:30:00-03:00") });
    const late = current({ dt: unix("2026-12-26T22:20:00"), weather: condition(803, "04n", "nublado") });
    const out = await ask(["now", "days"], net(late, forecast(undefined, unix("2026-12-27T00:00:00"))), ctx);
    validate(out, ["now", "days"], ctx);
    assert.equal(out.now.isDay, false);
    assert.deepEqual([out.days[0].date, out.days[0].maxC, out.days[0].rain, out.days[0].code],
        ["2026-12-26", 34.5, null, 1006]);
});

test("outro fuso: a data é a do local, não a de Brasília", async () => {
    const ctx = context({ offset: 5.5 * HOUR });
    const out = await ask(["days"], net(current({ timezone: 19800 }),
        forecast(undefined, unix("2026-12-26T18:00:00"), 19800)), ctx);
    validate(out, ["days"], ctx);
    assert.equal(out.offset, 5.5 * HOUR);
    assert.equal(out.days[0].date, "2026-12-26");       // 23h40 no local
    assert.equal(out.days[1].date, "2026-12-27");
});

test("código do dia: chance de chuva e nebulosidade", async () => {
    const sky = (local, hour) => {
        if (local === "2026-12-27" && hour === 15) return { weather: condition(501), pop: 0.8, rain: { "3h": 4 } };
        if (local === "2026-12-27" && hour === 18) return { weather: condition(201), pop: 0.6 };
        if (local === "2026-12-28" && hour === 3) return { weather: condition(300), pop: 0.2 };
        if (local === "2026-12-29" && hour === 15) return { weather: condition(500), pop: 0.4 };
        if (local === "2026-12-30") return { weather: condition(804), clouds: { all: 100 } };
        return {};
    };
    const out = await ask(["days"], net(current(), forecast(sky)));
    assert.deepEqual(out.days.map((d) => d.code).slice(1, 5), [1276, 1000, 1063, 1009]);
    assert.deepEqual(out.days.map((d) => d.rain).slice(1, 4), [80, 20, 40]);
});

test("códigos da OpenWeather nos comuns", async () => {
    const expected = { 200: 1273, 211: 1087, 301: 1153, 502: 1195, 511: 1201, 601: 1219, 616: 1207, 741: 1135,
        800: 1000, 802: 1003, 803: 1006, 804: 1009 };
    for (const [id, code] of Object.entries(expected)) {
        const out = await ask(["now"], net(current({ weather: condition(Number(id)) })));
        assert.equal(out.now.code, code, id);
    }
});

test("ausência não vira zero", async () => {
    const bare = current({ main: { temp: 0 }, wind: undefined, visibility: undefined, weather: [], clouds: undefined });
    const out = await ask(["now"], net(bare));
    validate(out, ["now"], context());
    assert.deepEqual([out.now.tempC, out.now.feelsC, out.now.windKph, out.now.windDeg, out.now.humidity,
        out.now.visibilityKm, out.now.text], [0, null, null, null, null, null, null]);
    const next = forecast(() => ({ pop: undefined }));
    assert.equal((await ask(["hours"], net(current(), next))).hours[0].rain, null);
});

test("ar: categoria da US EPA pelas concentrações, não pelo índice da OpenWeather", async () => {
    const epa = async (components, aqi) => {
        const answers = server([["/data/2.5/air_pollution", pollution(components, aqi)]]);
        const out = await ask(["air"], answers);
        validate(out, ["air"], context());
        assert.doesNotMatch(answers.calls[0].url, /forecast|history/);
        return out.air && out.air.epa;
    };
    // Exemplo da documentação: PM2.5 23,253 (moderado) e PM10 92,214 (moderado); o índice deles diz 4.
    assert.equal(await epa({ co: 203.609, no: 0, no2: 0.396, o3: 75.102, so2: 0.648, pm2_5: 23.253, pm10: 92.214 }, 4), 2);
    for (const [value, category] of [[9.0, 1], [9.09, 1], [9.1, 2], [35.5, 3], [55.5, 4], [125.5, 5], [225.5, 6]])
        assert.equal(await epa({ pm2_5: value }), category, `pm2_5 ${value}`);
    assert.equal(await epa({ pm10: 54.9 }), 1);
    assert.equal(await epa({ pm10: 425 }), 6);
    // Gases em µg/m³ convertidos: 150 µg/m³ de O₃ ≈ 0,076 ppm; 200 de NO₂ ≈ 106 ppb.
    assert.equal(await epa({ pm2_5: 2, o3: 150 }), 3);
    assert.equal(await epa({ no2: 200 }), 3);
    assert.equal(await epa({ o3: 450 }), 5);
    assert.equal(await epa({ co: 20000 }), 5);
    assert.equal(await epa({ so2: 2000 }), 4);
    assert.equal(await epa({ no: 5, nh3: 1 }), null);
    assert.deepEqual(await ask(["air"], server([["air_pollution", { list: [] }]])), { air: null });
});

test("avisos pelo One Call", async () => {
    const ctx = context();
    const alert = (event, start, end) => ({ sender_name: "INMET", event, start: unix(start), end: unix(end),
        description: "Chuva entre 30 e 60 mm/h.\nRisco de alagamento.", tags: ["Rain"] });
    const body = { lat: -16.68, lon: -49.25, timezone: "America/Sao_Paulo", timezone_offset: -10800, alerts: [
        alert("Chuvas Intensas", "2026-12-26T12:00:00", "2026-12-27T10:00:00"),
        alert("Vencido", "2026-12-25T12:00:00", "2026-12-26T10:00:00"),
    ] };
    const answers = server([["/data/3.0/onecall", body]]);
    const out = await ask(["alerts"], answers, ctx);
    validate(out, ["alerts"], ctx);
    assert.match(answers.calls[0].url, /exclude=current,minutely,hourly,daily&units=metric&lang=pt_br&appid=/);
    assert.deepEqual(out.alerts, [{
        event: "Chuvas Intensas", danger: "", level: "yellow", start: unix("2026-12-26T12:00:00") * 1000,
        end: unix("2026-12-27T10:00:00") * 1000, text: "Chuva entre 30 e 60 mm/h. Risco de alagamento.", url: "",
    }]);
    const calm = await ask(["alerts"], server([["onecall", { lat: 0, lon: 0, timezone_offset: 0 }]]));
    assert.deepEqual(calm.alerts, []);
});

test("401: nos avisos é o plano; no resto é a chave", async () => {
    const denied = { fail: { status: 401, body: { cod: 401, message: "Invalid API key." } } };
    const failure = async (kinds) => {
        const error = await ask(kinds, server(() => denied)).then(() => assert.fail("devia falhar"), (e) => e);
        assert.doesNotMatch(`${error.message} ${JSON.stringify(error.body)}`, /CHAVE-DE-TESTE|appid/);
        return provider.problem(error.status, error.body);
    };
    assert.equal(await failure(["alerts"]), "plan");
    assert.equal(await failure(["now", "hours", "days"]), "badKey");
    assert.equal(await failure(["air"]), "badKey");
});

test("demais erros HTTP", async () => {
    assert.equal(provider.problem(429, { cod: 429 }), "quota");
    assert.equal(provider.problem(404, {}), "badLocation");
    assert.equal(provider.problem(400, { cod: 400, message: "wrong latitude" }), "badLocation");
    assert.equal(provider.problem(400, { cod: 400, message: "Invalid date format", parameters: ["date"] }), null);
    assert.equal(provider.problem(500, null), null);
    const limit = { fail: { status: 429, body: { cod: 429 } } };
    await assert.rejects(ask(["alerts"], server(() => limit)), { status: 429 });
});

test("resposta estranha é erro, não dado vazio", async () => {
    for (const kinds of [["now"], ["hours"], ["days"], ["air"], ["alerts"]])
        for (const body of [{}, { main: {}, list: null }])
            await assert.rejects(ask(kinds, server(() => body)), /resposta sem/, kinds[0]);
    await assert.rejects(ask(["hours"], server(() => ({ list: [] }))), /previsão/);
});
