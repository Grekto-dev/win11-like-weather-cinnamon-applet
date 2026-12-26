// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, CODES, HOUR } = require("./harness");

const provider = load("metno");
const ALL = ["now", "hours", "days"];
const local = (text) => Date.parse(`${text}-03:00`);

// Lista oficial: https://github.com/metno/weathericons/blob/main/weather/legend.csv
const VARIANTS = ["clearsky", "fair", "partlycloudy", "lightrainshowers", "rainshowers", "heavyrainshowers",
    "lightrainshowersandthunder", "rainshowersandthunder", "heavyrainshowersandthunder", "lightsleetshowers",
    "sleetshowers", "heavysleetshowers", "lightssleetshowersandthunder", "sleetshowersandthunder",
    "heavysleetshowersandthunder", "lightsnowshowers", "snowshowers", "heavysnowshowers", "lightssnowshowersandthunder",
    "snowshowersandthunder", "heavysnowshowersandthunder"];
const PLAIN = ["cloudy", "lightrain", "rain", "heavyrain", "lightrainandthunder", "rainandthunder",
    "heavyrainandthunder", "lightsleet", "sleet", "heavysleet", "lightsleetandthunder", "sleetandthunder",
    "heavysleetandthunder", "lightsnow", "snow", "heavysnow", "lightsnowandthunder", "snowandthunder",
    "heavysnowandthunder", "fog"];

// Formato de https://docs.api.met.no/doc/ForecastJSON: passos de 1 h, depois de 6 h (00, 06, 12 e 18 UTC); o último
// passo só tem o "instant". O que depende do horário é uma função do instante em ms.
function forecast({ temp = () => 25, cloud = () => 10, symbol = () => "fair_day", max = null, min = null, chance = null,
    start = "2026-12-26T18:00:00Z", sixFrom = "2026-12-29T00:00:00Z", end = "2027-01-04T18:00:00Z" } = {}) {
    const times = [];
    for (let t = Date.parse(start); t < Date.parse(sixFrom); t += HOUR) times.push(t);
    for (let t = Date.parse(sixFrom); t <= Date.parse(end); t += 6 * HOUR) times.push(t);
    const timeseries = times.map((t, i) => {
        const data = { instant: { details: { air_pressure_at_sea_level: 1015.2, air_temperature: temp(t),
            cloud_area_fraction: cloud(t), relative_humidity: 48.6, wind_from_direction: 151.8, wind_speed: 2.5 } } };
        const odds = chance ? { probability_of_precipitation: chance(t) } : {};
        const part = (details) => ({ summary: { symbol_code: symbol(t) }, details: { ...details, ...odds } });
        if (i < times.length - 1) {
            if (t < Date.parse(sixFrom)) data.next_1_hours = part({ precipitation_amount: 3.2 });
            data.next_6_hours = part({ precipitation_amount: 8.4, air_temperature_max: max ? max(t) : temp(t),
                air_temperature_min: min ? min(t) : temp(t) });
        }
        return { time: new Date(t).toISOString().replace(".000Z", "Z"), data };
    });
    return { type: "Feature", geometry: { type: "Point", coordinates: [-49.2538, -16.6786, 750] },
        properties: { meta: { updated_at: "2026-12-26T17:30:00Z", units: { air_temperature: "celsius", wind_speed: "m/s" } },
            timeseries } };
}

const run = (body, kinds = ALL, ctx = context({ keys: {} })) => provider.fetch(kinds, ctx, server([["complete", body]]).get);

test("ficha", () => {
    validateCard(provider, "metno");
    assert.deepEqual(provider.card.keys, []);
    assert.match(provider.card.notes.pt, /aceita os termos/);
    assert.match(provider.card.notes.en, /accept .*Terms/);
});

test("uma consulta só, coordenadas cortadas em 4 casas e sem chave", async () => {
    const ctx = context({ keys: {} });
    const net = server([["api.met.no", forecast()]]);
    const out = await provider.fetch(ALL, ctx, net.get);
    validate(out, ALL, ctx);
    assert.deepEqual(net.calls.map((c) => c.url),
        ["https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=-16.6786&lon=-49.2538"]);
    assert.deepEqual(out.now, { time: local("2026-12-26T15:00:00"), tempC: 25, feelsC: null, code: 1000, isDay: true,
        text: null, windKph: 9, windDeg: 151.8, humidity: 48.6, visibilityKm: null, uv: null });
    assert.equal(out.hours.length, 24);
    assert.equal(out.hours[0].time, local("2026-12-26T15:00:00"));
    assert.ok(out.hours.every((h, i) => i === 0 || h.time - out.hours[i - 1].time === HOUR));
});

test("sensação e UV quando a série traz", async () => {
    const body = forecast();
    Object.assign(body.properties.timeseries[0].data.instant.details,
        { apparent_air_temperature: 27.3, ultraviolet_index_clear_sky: 4.7 });
    const { now } = await run(body, ["now"]);
    assert.deepEqual([now.feelsC, now.uv], [27.3, 4.7]);
});

test("chance de chuva: null quando não vem, mesmo com milímetros", async () => {
    const dry = await run(forecast({ symbol: () => "rain" }));
    assert.ok(dry.hours.every((h) => h.rain === null));
    assert.ok(dry.days.every((d) => d.rain === null));
    const wet = await run(forecast({ chance: (t) => (t === local("2026-12-27T14:00:00") ? 63.5 : 0) }));
    assert.equal(wet.hours[0].rain, 0);
    assert.deepEqual(wet.days.slice(0, 3).map((d) => d.rain), [0, 63.5, 0]);
});

test("todos os símbolos oficiais, com os sufixos", async () => {
    assert.equal(VARIANTS.length + PLAIN.length, 41);
    const symbols = [...PLAIN, ...VARIANTS.flatMap((s) => [`${s}_day`, `${s}_night`, `${s}_polartwilight`])];
    for (const symbol of symbols) {
        // Nebulosidade 100 %: um símbolo sem tradução cairia em 1009.
        const { now } = await run(forecast({ symbol: () => symbol, cloud: () => 100 }), ["now"]);
        assert.ok(CODES.includes(now.code) && now.code !== 1009, `${symbol}: ${now.code}`);
        // 15:10 no local: de dia pelo sol, salvo se o símbolo disser noite.
        assert.equal(now.isDay, !symbol.endsWith("_night"), symbol);
    }
    const night = context({ keys: {}, isDay: () => false });
    for (const symbol of ["cloudy", "clearsky_polartwilight"])
        assert.equal((await run(forecast({ symbol: () => symbol }), ["now"], night)).now.isDay, false);
    assert.equal((await run(forecast({ symbol: () => "novo", cloud: () => 70 }), ["now"])).now.code, 1006);
});

test("dias do local: passos de 1 h e de 6 h, sem o dia incompleto do fim", async () => {
    const ctx = context({ keys: {} });
    // 02:00 UTC do dia 28 ainda é dia 27 no local.
    const out = await run(forecast({ temp: (t) => (t === Date.parse("2026-12-28T02:00:00Z") ? 38 : 25) }), ["days"], ctx);
    validate(out, ["days"], ctx);
    assert.deepEqual(out.days.map((d) => d.date.slice(5)),
        ["12-26", "12-27", "12-28", "12-29", "12-30", "12-31", "01-01", "01-02"]);
    assert.deepEqual(out.days.slice(0, 3).map((d) => d.maxC), [25, 38, 25]);
    assert.ok(out.days.every((d) => d.sunrise === null && d.sunset === null));
    const short = await run(forecast({ end: "2026-12-31T12:00:00Z" }), ["days"]);
    assert.equal(short.days[short.days.length - 1].date, "2026-12-30", "31 só tem a madrugada");
});

test("máxima e mínima de 6 h só quando o período cabe no dia", async () => {
    // 15:00–21:00 local de 30/12 cabe no dia; 21:00 de 30/12 – 03:00 de 31/12 não.
    const inside = local("2026-12-30T15:00:00"), across = local("2026-12-30T21:00:00");
    const out = await run(forecast({ max: (t) => (t === inside ? 33 : t === across ? 45 : 25),
        min: (t) => (t === inside ? 18 : t === across ? 5 : 25) }), ["days"]);
    const [d30, d31] = ["2026-12-30", "2026-12-31"].map((date) => out.days.find((d) => d.date === date));
    assert.deepEqual([d30.maxC, d30.minC, d31.maxC, d31.minC], [33, 18, 25, 25]);
});

test("o fuso de ctx.offset separa os dias", async () => {
    const ctx = context({ keys: {}, offset: 12 * HOUR });
    const out = await run(forecast({ temp: (t) => (t === Date.parse("2026-12-27T13:00:00Z") ? 31 : 20) }), ["days"], ctx);
    validate(out, ["days"], ctx);
    assert.deepEqual(out.days.slice(0, 2).map((d) => [d.date, d.maxC]), [["2026-12-27", 20], ["2026-12-28", 31]]);
});

test("tempo do dia: o que dura, a pancada isolada, o céu e a neblina", async () => {
    const day = (t) => new Date(t - 3 * HOUR).getUTCDate();
    const hour = (t) => new Date(t - 3 * HOUR).getUTCHours();
    const out = await run(forecast({
        symbol: (t) => {
            if (day(t) === 27) return hour(t) < 5 ? "rain" : hour(t) === 5 ? "heavyrainandthunder" : "fair_day";
            if (day(t) === 28) return hour(t) === 4 ? "lightrain" : "fair_day";
            if (day(t) === 30) return "fog";
            return "fair_day";
        },
        cloud: (t) => (day(t) === 28 ? 30 : day(t) === 29 ? 95 : 5),
    }), ["days"]);
    assert.deepEqual(out.days.slice(1, 5).map((d) => d.code), [1189, 1063, 1009, 1135]);
});

test("resposta estranha ou vencida é erro", async () => {
    for (const body of [{}, { properties: {} }, { properties: { timeseries: [] } },
        { properties: { timeseries: [{ time: "2026-12-26T18:00:00Z", data: {} }] } }])
        await assert.rejects(run(body));
    const old = forecast({ start: "2026-12-20T00:00:00Z", sixFrom: "2026-12-20T12:00:00Z", end: "2026-12-21T00:00:00Z" });
    await assert.rejects(run(old, ["now"]), /vencida/);
    await assert.rejects(run(old, ["hours"]), /por hora/);
});

test("erros HTTP", async () => {
    await assert.rejects(run({ fail: { status: 429 } }), /429/);
    assert.equal(provider.problem(403, null), "server");
    assert.equal(provider.problem(422, null), "badLocation");
    assert.equal(provider.problem(429, null), null);
});
