// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, CODES, HOUR } = require("./harness");

const provider = load("accuweather");
const DAY = 24 * HOUR;
const unix = (text) => Date.parse(text) / 1000;
const iso = (seconds) => new Date(seconds * 1000 - 3 * HOUR).toISOString().slice(0, 19) + "-03:00";

// A chave de local fica na memória do módulo: cada teste usa uma coordenada própria.
let place = 0;
const at = (extra = {}) => context({ lat: -16 - ++place / 1000, ...extra });

// Respostas montadas como os esquemas de https://developer.accuweather.com/core-weather (inventadas).
const location = (country = "BR") => ({ Key: "43081", LocalizedName: "Goiânia", Country: { ID: country },
    TimeZone: { GmtOffset: -3 } });
const metric = (v) => ({ Metric: { Value: v, Unit: "C", UnitType: 17 }, Imperial: { Value: 0, Unit: "F", UnitType: 18 } });

function current() {
    const time = unix("2026-12-26T15:05:00-03:00");
    return [{ LocalObservationDateTime: iso(time), EpochTime: time, WeatherText: "Parcialmente ensolarado", WeatherIcon: 3,
        HasPrecipitation: false, IsDayTime: true, Temperature: metric(31.2), RealFeelTemperature: metric(33.1),
        RelativeHumidity: 40, Wind: { Direction: { Degrees: 90 }, Speed: metric(11.1) }, UVIndex: 6, UVIndexFloat: 6.4,
        Visibility: metric(16.1) }];
}

function hourly() {
    const start = unix("2026-12-26T16:00:00-03:00");
    return [...Array(12).keys()].map((i) => ({ DateTime: iso(start + i * 3600), EpochDateTime: start + i * 3600,
        WeatherIcon: i < 3 ? 18 : 33, IsDaylight: i < 3, Temperature: { Value: 30 - i, Unit: "C" },
        PrecipitationProbability: i * 5 }));
}

function fiveDays(first = "2026-12-26", items = []) {
    const start = unix(`${first}T07:00:00-03:00`);
    return { Headline: { Text: "x" }, DailyForecasts: [...Array(5).keys()].map((i) => {
        const t = start + i * 86400;
        return { Date: iso(t), EpochDate: t, Sun: { EpochRise: t - 3600, EpochSet: t + 43200 },
            Temperature: { Minimum: { Value: 19, Unit: "C" }, Maximum: { Value: 32, Unit: "C" } },
            Day: { Icon: 17, PrecipitationProbability: 40 }, Night: { Icon: 35, PrecipitationProbability: 55 },
            AirAndPollen: items };
    }) };
}

const ITEMS = [
    { Name: "AirQuality", Value: 61, Category: "Moderate", CategoryValue: 2, Type: "Ozone" },
    { Name: "Grass", Value: 25, Category: "High", CategoryValue: 3 },
    { Name: "Mold", Value: 70000, Category: "Extreme", CategoryValue: 5 },
    { Name: "Ragweed", Value: 2, Category: "Low", CategoryValue: 1 },
    { Name: "Tree", Value: 12, Category: "Low", CategoryValue: 1 },
    { Name: "UVIndex", Value: 9, Category: "Very High", CategoryValue: 4 },
];

function warning(extra = {}, area = {}) {
    return { CountryCode: "BR", AlertID: 1, Description: { Localized: "Tempestade", English: "Thunderstorm" }, Priority: 2,
        Level: "Severe", Source: "INMET", Disclaimer: "Aviso legal", Link: "http://www.accuweather.com/pt/br/x",
        Area: [{ Name: "Goiás", EpochStartTime: unix("2026-12-26T12:00:00-03:00"),
            EpochEndTime: unix("2026-12-27T00:00:00-03:00"), LastAction: { English: "New" }, Text: "Chuva forte.",
            ...area }], ...extra };
}

const answers = (more = []) => server([["geoposition", location()], ["currentconditions", current()],
    ["hourly/12hour", hourly()], ["daily/5day", fiveDays()], ["alerts/v1", [warning()]], ...more]);

test("ficha", () => {
    validateCard(provider, "accuweather");
    assert.ok(!provider.card.keys[0].optional);
});

test("os quatro grupos, com uma só consulta de local e a chave só no cabeçalho", async () => {
    const ctx = at();
    const net = answers();
    const results = await Promise.all(provider.card.groups.map((kinds) => provider.fetch(kinds, ctx, net.get)));
    results.forEach((out, i) => validate(out, provider.card.groups[i], ctx));
    assert.equal(net.calls.length, 5);
    assert.equal(net.calls.filter((c) => c.url.includes("geoposition")).length, 1);
    for (const call of net.calls) {
        assert.ok(call.url.startsWith("https://dataservice.accuweather.com/"));
        assert.doesNotMatch(call.url, /CHAVE|apikey/);
        assert.equal(call.headers.Authorization, "Bearer CHAVE-DE-TESTE");
    }
    await provider.fetch(["now"], { ...ctx, now: ctx.now + HOUR }, net.get);
    assert.equal(net.calls.length, 6);
});

test("tempo de agora", async () => {
    const ctx = at();
    const net = answers();
    const out = await provider.fetch(["now"], ctx, net.get);
    validate(out, ["now"], ctx);
    assert.equal(out.offset, -3 * HOUR);
    assert.deepEqual(out.now, { time: Date.parse("2026-12-26T15:05:00-03:00"), tempC: 31.2, feelsC: 33.1, code: 1003,
        isDay: true, text: "Parcialmente ensolarado", windKph: 11.1, windDeg: 90, humidity: 40, visibilityKm: 16.1, uv: 6.4 });
    assert.match(net.calls[1].url, /\/currentconditions\/v1\/43081\?language=pt-br&details=true$/);
    const bare = [{ EpochTime: current()[0].EpochTime, Temperature: metric(20), Wind: null, RealFeelTemperature: null }];
    const poor = await provider.fetch(["now"], at(), server([["geoposition", location()], ["currentconditions", bare]]).get);
    assert.deepEqual([poor.now.feelsC, poor.now.windKph, poor.now.humidity, poor.now.uv, poor.now.text],
        [null, null, null, null, null]);
});

test("horas e dias", async () => {
    const ctx = at();
    const net = answers();
    const { hours } = await provider.fetch(["hours"], ctx, net.get);
    assert.equal(hours.length, 12);
    assert.deepEqual([hours[0].tempC, hours[0].code, hours[0].rain, hours[3].isDay], [30, 1189, 0, false]);
    assert.match(net.calls[1].url, /\/hourly\/12hour\/43081\?.*metric=true/);
    const early = server([["geoposition", location()], ["daily/5day", fiveDays("2026-12-25")]]);
    const out = await provider.fetch(["days"], at(), early.get);
    validate(out, ["days"], ctx);
    assert.deepEqual(out.days.map((d) => d.date), ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"]);
    assert.deepEqual([out.days[0].code, out.days[0].maxC, out.days[0].minC, out.days[0].rain], [1273, 32, 19, 55]);
    assert.equal(out.days[0].sunrise, Date.parse("2026-12-26T06:00:00-03:00"));
    assert.match(early.calls[1].url, /details=true&metric=true$/);
});

test("ar e pólen só onde há cobertura", async () => {
    const europe = at({ country: "PT" });
    const net = server([["geoposition", location("PT")], ["daily/5day", fiveDays("2026-12-26", ITEMS)]]);
    const out = await provider.fetch(["days", "air", "pollen"], europe, net.get);
    validate(out, ["days", "air", "pollen"], europe);
    assert.deepEqual(out.air, { epa: 2 });
    assert.deepEqual(out.pollen, { level: "high", value: 25, unit: "grains" });
    assert.match(net.calls[1].url, /language=pt-pt/);
    // Fora dos EUA e da Europa, nem consulta; junto com os dias, não vira "ar bom".
    const outside = server([["geoposition", location("BR")], ["daily/5day", fiveDays("2026-12-26", ITEMS)]]);
    const ctx = at();
    assert.deepEqual(await provider.fetch(["air", "pollen"], ctx, outside.get), { air: null, pollen: null });
    assert.equal(outside.calls.length, 1);
    const both = await provider.fetch(["days", "air", "pollen"], ctx, outside.get);
    assert.deepEqual([both.air, both.pollen, both.days.length], [null, null, 5]);
    // Item sem categoria válida é ausência de dado.
    const empty = server([["geoposition", location("US")],
        ["daily/5day", fiveDays("2026-12-26", [{ Name: "AirQuality", Value: 0, CategoryValue: 0 }])]]);
    const none = await provider.fetch(["air", "pollen"], at(), empty.get);
    assert.deepEqual([none.air, none.pollen], [null, null]);
});

test("avisos", async () => {
    const ctx = at();
    const body = [
        warning({ Priority: 5, Level: null, AlarmLevel: null, Link: null }),
        warning({ Priority: 1, AlarmLevel: "Red" }),
        warning({}, { LastAction: { English: "Cancel" } }),
        warning({}, { EpochEndTime: unix("2026-12-26T10:00:00-03:00") }),
    ];
    const out = await provider.fetch(["alerts"], ctx, server([["geoposition", location()], ["alerts/v1", body]]).get);
    validate(out, ["alerts"], ctx);
    assert.deepEqual(out.alerts.map((a) => a.level), ["red", "yellow"]);
    assert.deepEqual(out.alerts[0], { event: "Tempestade", danger: "", level: "red",
        start: Date.parse("2026-12-26T12:00:00-03:00"), end: Date.parse("2026-12-27T00:00:00-03:00"),
        text: "Chuva forte.\n\nAviso legal\n\nFonte: INMET", url: "https://www.accuweather.com/pt/br/x" });
    assert.equal(out.alerts[1].url, "");
    const orange = await provider.fetch(["alerts"], ctx, server([["geoposition", location()], ["alerts/v1", [warning()]]]).get);
    assert.equal(orange.alerts[0].level, "orange");
    const quiet = await provider.fetch(["alerts"], at(), server([["geoposition", location()], ["alerts/v1", []]]).get);
    assert.deepEqual(quiet, { alerts: [] });
});

test("todos os ícones 1-44 viram códigos conhecidos", async () => {
    const icons = [...Array(44).keys()].map((i) => i + 1).filter((i) => ![9, 10, 27, 28].includes(i));
    const list = icons.map((icon, i) => ({ ...hourly()[0], EpochDateTime: hourly()[0].EpochDateTime + i * 3600, WeatherIcon: icon }));
    const out = await provider.fetch(["hours"], at(), server([["geoposition", location()], ["hourly", list]]).get);
    assert.equal(out.hours.length, 40);
    for (const h of out.hours) assert.ok(CODES.includes(h.code), `${h.code}`);
    const code = (icon) => out.hours[icons.indexOf(icon)].code;
    assert.deepEqual([1, 7, 8, 11, 12, 15, 22, 26, 33, 44].map(code),
        [1000, 1006, 1009, 1135, 1240, 1276, 1219, 1198, 1000, 1219]);
});

test("a chave de local vence em duas semanas e a falha não fica guardada", async () => {
    const ctx = at();
    const failing = server([["geoposition", { fail: { status: 401, body: {} } }]]);
    await assert.rejects(provider.fetch(["now"], ctx, failing.get), { status: 401 });
    const net = answers();
    await provider.fetch(["now"], ctx, net.get);
    await provider.fetch(["now"], { ...ctx, now: ctx.now + 13 * DAY }, net.get);
    await provider.fetch(["now"], { ...ctx, now: ctx.now + 14 * DAY }, net.get);
    assert.equal(net.calls.filter((c) => c.url.includes("geoposition")).length, 2);
});

test("resposta estranha é erro, não dado vazio; erros da API", async () => {
    for (const [kinds, body] of [[["now"], []], [["hours"], {}], [["days"], {}], [["air"], {}], [["alerts"], {}]])
        await assert.rejects(provider.fetch(kinds, at(),
            server([["geoposition", location("US")], ["/43081", body]]).get), /AccuWeather/);
    await assert.rejects(provider.fetch(["now"], at(), server([["geoposition", null]]).get), /nenhum local/);
    assert.equal(provider.problem(400, { instance: "/locations/v1/cities/geoposition/search" }), "badLocation");
    for (const status of [400, 401, 403, 429, 503]) assert.equal(provider.problem(status, { instance: "/forecasts/v1" }), null);
    assert.equal(provider.problem(500, null), null);
});
