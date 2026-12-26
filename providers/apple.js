// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Apple WeatherKit: https://developer.apple.com/documentation/weatherkitrestapi

const BASE = "https://weatherkit.apple.com/api/v1/weather";
const DATA_SET = { now: "currentWeather", hours: "forecastHourly", days: "forecastDaily", alerts: "weatherAlerts" };
const HOUR = 3600000;

// conditionCode nos códigos comuns. A documentação REST não lista os valores: são os casos de
// https://developer.apple.com/documentation/weatherkit/weathercondition, comparados sem caixa.
// Vento, calor e frio não dizem como está o céu: caem na nebulosidade, como um código desconhecido.
const CONDITIONS = {
    clear: 1000, mostlyclear: 1000, partlycloudy: 1003, mostlycloudy: 1006, cloudy: 1009,
    foggy: 1135, haze: 1030, smoky: 1030, blowingdust: 1030,
    drizzle: 1153, rain: 1189, heavyrain: 1195, sunshowers: 1240,
    isolatedthunderstorms: 1087, scatteredthunderstorms: 1273, thunderstorms: 1276, strongstorms: 1276,
    tropicalstorm: 1276, hurricane: 1276, hail: 1237,
    flurries: 1210, sunflurries: 1255, snow: 1219, heavysnow: 1225, sleet: 1204, wintrymix: 1207,
    blizzard: 1117, blowingsnow: 1114, freezingdrizzle: 1168, freezingrain: 1201,
};

function code(condition, cloudCover) {
    const known = CONDITIONS[String(condition).toLowerCase()];
    if (known) return known;
    if (!Number.isFinite(cloudCover)) return 1006;
    return cloudCover < 0.15 ? 1000 : cloudCover < 0.55 ? 1003 : cloudCover < 0.88 ? 1006 : 1009;
}

const number = (v) => (Number.isFinite(v) ? v : null);
const percent = (v) => (Number.isFinite(v) ? Math.round(v * 100) : null);     // a API usa 0 a 1
const instant = (text) => {
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms : null;
};
const dateTime = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

// A API pede o nome do fuso (para separar os dias) e o applet só sabe a diferença para o UTC. Horas inteiras
// têm zona "Etc", de sinal invertido (UTC-3 é "Etc/GMT+3"); as quebradas, uma cidade que usa a diferença.
const PARTIAL = {
    "-570": "Pacific/Marquesas", "-210": "America/St_Johns", "-150": "America/St_Johns", 210: "Asia/Tehran",
    270: "Asia/Kabul", 330: "Asia/Kolkata", 345: "Asia/Kathmandu", 390: "Asia/Yangon", 525: "Australia/Eucla",
    570: "Australia/Darwin", 630: "Australia/Adelaide", 765: "Pacific/Chatham", 825: "Pacific/Chatham",
};

function timezone(offset) {
    const minutes = Math.round((offset || 0) / 60000);
    if (PARTIAL[minutes]) return PARTIAL[minutes];
    const hours = Math.round(minutes / 60);
    return hours ? `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}` : "Etc/UTC";
}

function language(ctx) {
    if (ctx.lang !== "pt") return "en";
    return ctx.country === "PT" ? "pt-PT" : "pt-BR";
}

async function request(kinds, ctx, get) {
    const query = [`dataSets=${kinds.map((k) => DATA_SET[k]).join(",")}`,
        `timezone=${encodeURIComponent(timezone(ctx.offset))}`];
    if (ctx.country) query.push(`countryCode=${encodeURIComponent(ctx.country)}`);
    if (kinds.includes("hours")) query.push(`hourlyEnd=${encodeURIComponent(dateTime(ctx.now + 24 * HOUR))}`);
    const token = await ctx.appleToken();
    const body = await get(`${BASE}/${language(ctx)}/${ctx.lat}/${ctx.lon}?${query.join("&")}`,
        { headers: { Authorization: `Bearer ${token}` } });
    if (!body || typeof body !== "object") throw new Error("resposta inesperada do WeatherKit");
    return body;
}

// Um conjunto de dados pedido tem de vir, e disponível.
function dataSet(body, name) {
    const data = body[name];
    if (!data || (data.metadata && data.metadata.temporarilyUnavailable)) throw new Error(`resposta sem ${name}`);
    return data;
}

function current(c, ctx) {
    const time = instant(c.asOf);
    if (time === null || !Number.isFinite(c.temperature)) throw new Error("resposta sem a temperatura atual");
    return {
        time, tempC: c.temperature, feelsC: number(c.temperatureApparent), code: code(c.conditionCode, c.cloudCover),
        isDay: typeof c.daylight === "boolean" ? c.daylight : ctx.isDay(time), text: null,
        windKph: number(c.windSpeed), windDeg: number(c.windDirection), humidity: percent(c.humidity),
        visibilityKm: Number.isFinite(c.visibility) ? c.visibility / 1000 : null, uv: number(c.uvIndex),
    };
}

function hourly(data, ctx) {
    if (!Array.isArray(data.hours)) throw new Error("resposta sem as horas");
    return data.hours.map((h) => {
        const time = instant(h.forecastStart);
        return {
            time, tempC: h.temperature, code: code(h.conditionCode, h.cloudCover),
            isDay: typeof h.daylight === "boolean" ? h.daylight : ctx.isDay(time), rain: percent(h.precipitationChance),
        };
    }).filter((x) => Number.isFinite(x.tempC) && x.time !== null && x.time > ctx.now - HOUR)
        .sort((a, b) => a.time - b.time);
}

function daily(data, ctx) {
    if (!Array.isArray(data.days)) throw new Error("resposta sem os dias");
    const localDate = (ms) => new Date(ms + (ctx.offset || 0)).toISOString().slice(0, 10);
    const today = localDate(ctx.now);
    return data.days.map((d) => {
        const start = instant(d.forecastStart);
        return {
            date: start === null ? "" : localDate(start),
            code: code(d.conditionCode, d.daytimeForecast && d.daytimeForecast.cloudCover),
            maxC: d.temperatureMax, minC: d.temperatureMin, rain: percent(d.precipitationChance),
            sunrise: instant(d.sunrise), sunset: instant(d.sunset),
        };
    }).filter((x) => x.date >= today && Number.isFinite(x.maxC) && Number.isFinite(x.minC))
        .sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 8);
}

const https = (url) => (typeof url === "string" && url.startsWith("https://") ? url : "");

// Regras da Apple para avisos: texto sem alteração, nome completo do órgão emissor e link para a página do
// aviso. O título é a descrição como veio; o órgão (e a área) vão no texto.
function warnings(body, ctx) {
    const data = body.weatherAlerts;
    if (data === undefined || data === null) return [];     // sem avisos, o conjunto pode nem vir
    if (!Array.isArray(data.alerts) || (data.metadata && data.metadata.temporarilyUnavailable))
        throw new Error("resposta sem a lista de avisos");
    const active = (a) => instant(a.expireTime) === null || instant(a.expireTime) > ctx.now;
    return data.alerts.filter((a) => a.description && active(a))
        .map((a) => ({
            event: a.description, danger: "",
            level: a.severity === "extreme" ? "red" : a.severity === "severe" ? "orange" : "yellow",
            start: instant(a.eventOnsetTime || a.effectiveTime), end: instant(a.eventEndTime || a.expireTime),
            text: [a.source, a.areaName].filter(Boolean).join(" · "),
            url: https(a.detailsUrl) || https(data.detailsUrl),
        }));
}

async function fetch(kinds, ctx, get) {
    if (kinds.includes("alerts")) {
        // Sem país a API não manda avisos, e uma lista vazia diria que não há nenhum.
        if (!ctx.country) throw new Error("o WeatherKit precisa do código do país para os avisos");
        return { alerts: warnings(await request(kinds, ctx, get), ctx) };
    }
    const body = await request(kinds, ctx, get);
    const out = {};
    if (kinds.includes("now")) out.now = current(dataSet(body, DATA_SET.now), ctx);
    if (kinds.includes("hours")) out.hours = hourly(dataSet(body, DATA_SET.hours), ctx);
    if (kinds.includes("days")) out.days = daily(dataSet(body, DATA_SET.days), ctx);
    return out;
}

// Sem problem(): a documentação só prevê 400 (parâmetro inválido, sem formato de corpo) e 401, e a regra
// geral já trata os dois.
module.exports = { fetch };
