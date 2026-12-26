// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, context, server, validate, validateCard, HOUR } = require("./harness");

const provider = load("apple");
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const at = (text) => Date.parse(`${text}-03:00`);

const apple = (extra = {}) => context({ keys: {}, appleToken: async () => "TOKEN-DE-TESTE", ...extra });

const metadata = { attributionURL: "https://developer.apple.com/weatherkit/data-source-attribution/",
    expireTime: "2026-12-26T19:10:00Z", latitude: -16.679, longitude: -49.254, readTime: "2026-12-26T18:10:00Z",
    units: "m", version: 1 };

// Formato dos objetos Weather, CurrentWeather, HourWeatherConditions e DayWeatherConditions da documentação.
function weather() {
    const start = at("2026-12-26T15:00:00");
    const names = ["MostlyClear", "PartlyCloudy", "Rain", "Thunderstorms", "Breezy", "Foggy", "CodigoNovo", "Clear", "Cloudy", "Snow"];
    return {
        currentWeather: { name: "CurrentWeather", metadata, asOf: "2026-12-26T18:10:00Z", cloudCover: 0.62,
            conditionCode: "MostlyCloudy", daylight: true, humidity: 0.26, precipitationIntensity: 0, pressure: 1012,
            pressureTrend: "falling", temperature: 34.5, temperatureApparent: 34, temperatureDewPoint: 12, uvIndex: 3,
            visibility: 27700, windDirection: 6, windGust: 20, windSpeed: 8.7 },
        forecastHourly: { name: "HourlyForecast", metadata, hours: [...Array(25).keys()].map((i) => ({
            forecastStart: iso(start + (i - 1) * HOUR), cloudCover: 0.2, conditionCode: "Drizzle", daylight: i < 5,
            humidity: 0.4, precipitationChance: i / 100, precipitationType: "rain", pressure: 1012, temperature: 30,
            temperatureApparent: 31, uvIndex: 1, visibility: 20000, windSpeed: 5 })) },
        forecastDaily: { name: "DailyForecast", metadata, days: names.map((name, i) => {
            const day = at("2026-12-26T00:00:00") + i * 24 * HOUR;
            return { forecastStart: iso(day), forecastEnd: iso(day + 24 * HOUR), conditionCode: name, maxUvIndex: 8,
                moonPhase: "full", precipitationAmount: 0, precipitationChance: 0.39, precipitationType: "clear",
                snowfallAmount: 0, temperatureMax: 36, temperatureMin: 22,
                ...(i === 9 ? {} : { sunrise: iso(day + 6 * HOUR), sunset: iso(day + 19 * HOUR) }),
                daytimeForecast: { cloudCover: 0.3 } };
        }) },
    };
}

// Formato de WeatherAlertCollection / WeatherAlertSummary.
function alert(severity, extra = {}) {
    return { areaName: "Goiânia", certainty: "likely", countryCode: "BR", description: "Tempestade",
        detailsUrl: "https://weatherkit.apple.com/alertDetails/index.html?ids=abc", effectiveTime: "2026-12-26T12:00:00Z",
        eventOnsetTime: "2026-12-26T17:00:00Z", eventEndTime: "2026-12-27T03:00:00Z", expireTime: "2026-12-27T03:00:00Z",
        id: "0828a382-f63c-4139-9f4f-91a05a4c7cdd", issuedTime: "2026-12-26T12:00:00Z", responses: ["shelter"],
        severity, source: "Instituto Nacional de Meteorologia", ...extra };
}

test("ficha", () => {
    validateCard(provider, "apple");
    assert.deepEqual(provider.card.keys.map((k) => k.id), ["teamId", "serviceId", "keyId", "privateKey"]);
    assert.equal(provider.card.keys[3].type, "file");
});

test("tempo, horas e dias numa consulta só, com o token no cabeçalho", async () => {
    const ctx = apple();
    const net = server([["weatherkit.apple.com/api/v1/weather/pt-BR/-16.67861/-49.25389?", weather()]]);
    const out = await provider.fetch(["now", "hours", "days"], ctx, net.get);
    validate(out, ["now", "hours", "days"], ctx);
    assert.equal(net.calls.length, 1);
    assert.equal(net.calls[0].headers.Authorization, "Bearer TOKEN-DE-TESTE");
    const query = net.calls[0].url.split("?")[1].split("&");
    assert.ok(query.includes("dataSets=currentWeather,forecastHourly,forecastDaily"));
    assert.ok(query.includes("timezone=Etc%2FGMT%2B3"));
    assert.ok(query.includes("countryCode=BR"));
    assert.ok(query.includes("hourlyEnd=2026-12-27T18%3A10%3A00Z"));
    assert.deepEqual(out.now, { time: at("2026-12-26T15:10:00"), tempC: 34.5, feelsC: 34, code: 1006, isDay: true,
        text: null, windKph: 8.7, windDeg: 6, humidity: 26, visibilityKm: 27.7, uv: 3 });
    assert.equal(out.hours.length, 24, "a hora passada fica de fora");
    assert.deepEqual([out.hours[0].time, out.hours[0].code, out.hours[0].rain], [at("2026-12-26T15:00:00"), 1153, 1]);
    assert.deepEqual(out.days.map((d) => d.date.slice(5)), ["12-26", "12-27", "12-28", "12-29", "12-30", "12-31", "01-01", "01-02"]);
    assert.deepEqual(out.days.map((d) => d.code), [1000, 1003, 1189, 1276, 1003, 1135, 1003, 1000]);
    assert.deepEqual([out.days[0].rain, out.days[0].sunrise], [39, at("2026-12-26T06:00:00")]);
});

test("só o que foi pedido; idioma, fuso e campos opcionais ausentes", async () => {
    const body = weather();
    delete body.currentWeather.daylight;
    delete body.currentWeather.windDirection;
    const net = server([["/weather/en/", { currentWeather: body.currentWeather }]]);
    const out = await provider.fetch(["now"], apple({ lang: "en", country: "", offset: 5.5 * HOUR }), net.get);
    assert.equal(out.now.windDeg, null);
    assert.equal(out.now.isDay, true);
    assert.match(net.calls[0].url, /dataSets=currentWeather&timezone=Asia%2FKolkata$/);
    for (const [offset, zone] of [[9 * HOUR, "Etc%2FGMT-9"], [0, "Etc%2FUTC"]]) {
        const other = server([["/weather/pt-PT/", body]]);
        await provider.fetch(["now"], apple({ offset, country: "PT" }), other.get);
        assert.ok(other.calls[0].url.includes(`timezone=${zone}&`));
    }
});

test("avisos: severidade, órgão emissor, link e vencidos", async () => {
    const ctx = apple();
    const alerts = [alert("extreme"), alert("severe", { detailsUrl: undefined, eventOnsetTime: undefined }),
        alert("moderate"), alert("unknown", { expireTime: "2026-12-26T13:00:00Z" })];
    const net = server([["dataSets=weatherAlerts&", { weatherAlerts: { name: "WeatherAlertCollection", metadata,
        detailsUrl: "https://weatherkit.apple.com/alertDetails/all", alerts } }]]);
    const out = await provider.fetch(["alerts"], ctx, net.get);
    validate(out, ["alerts"], ctx);
    assert.match(net.calls[0].url, /countryCode=BR/);
    assert.deepEqual(out.alerts.map((a) => a.level), ["red", "orange", "yellow"]);
    assert.deepEqual(out.alerts[0], { event: "Tempestade", danger: "", level: "red", start: at("2026-12-26T14:00:00"),
        end: at("2026-12-27T00:00:00"), text: "Instituto Nacional de Meteorologia · Goiânia", url: alerts[0].detailsUrl });
    assert.equal(out.alerts[1].url, "https://weatherkit.apple.com/alertDetails/all");
    assert.equal(out.alerts[1].start, at("2026-12-26T09:00:00"));
    assert.deepEqual(await provider.fetch(["alerts"], ctx, server([["weatherAlerts", {}]]).get), { alerts: [] });
});

test("falhas são erros, não dados vazios", async () => {
    for (const body of [{}, { currentWeather: {} }, { currentWeather: { metadata: { temporarilyUnavailable: true } } }])
        await assert.rejects(provider.fetch(["now"], apple(), server([["weather", body]]).get));
    await assert.rejects(provider.fetch(["days"], apple(), server([["weather", { forecastDaily: {} }]]).get));
    await assert.rejects(provider.fetch(["alerts"], apple(), server([["weather", { weatherAlerts: {} }]]).get));
    await assert.rejects(provider.fetch(["alerts"], apple({ country: "" }), server([]).get), /país/);
    await assert.rejects(provider.fetch(["now"], apple(), server([["weather", { fail: { status: 401 } }]]).get), { status: 401 });
    const net = server([]);
    await assert.rejects(provider.fetch(["now"], apple({ appleToken: async () => { throw new Error("sem chave"); } }), net.get));
    assert.equal(net.calls.length, 0, "sem token não há requisição");
});
