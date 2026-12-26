// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Open-Meteo: https://open-meteo.com/en/docs e https://open-meteo.com/en/docs/air-quality-api

const CURRENT = "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,cloud_cover," +
    "wind_speed_10m,wind_direction_10m,uv_index,visibility";
const HOURLY = "temperature_2m,precipitation_probability,weather_code,is_day";
const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,cloud_cover_mean,sunrise,sunset";
const POLLEN = ["alder_pollen", "birch_pollen", "grass_pollen", "mugwort_pollen", "olive_pollen", "ragweed_pollen"];

// Códigos WMO nos códigos comuns.
const FOG = { 45: 1135, 48: 1147 };
const WET = {
    51: 1150, 53: 1153, 55: 1153, 56: 1168, 57: 1171, 61: 1183, 63: 1189, 65: 1195, 66: 1198, 67: 1201,
    71: 1213, 73: 1219, 75: 1225, 77: 1237, 80: 1240, 81: 1243, 82: 1246, 85: 1255, 86: 1258,
    95: 1276, 96: 1276, 99: 1276,
};
const SNOW = [71, 73, 75, 77, 85, 86];
const STORM = [95, 96, 99];

function code(wmo) {
    return FOG[wmo] || WET[wmo] || { 0: 1000, 1: 1000, 2: 1003 }[wmo] || 1009;
}

// O código diário é o da pior hora do dia: uma garoa de madrugada pintaria de chuva um dia de sol. Por isso a
// chance de chuva decide se ela aparece, e a nebulosidade média decide o céu.
function dailyCode(wmo, cloudCover, rain) {
    const byCover = cloudCover < 15 ? 1000 : cloudCover < 55 ? 1003 : cloudCover < 88 ? 1006 : 1009;
    const sky = Number.isFinite(cloudCover) ? byCover : code(wmo in WET || wmo in FOG ? 3 : wmo);
    if (FOG[wmo]) return sky === 1009 ? FOG[wmo] : sky;
    if (!WET[wmo]) return sky;
    const likely = Number.isFinite(rain) ? rain : 100;
    if (likely < 30) return sky;
    if (likely < 50) return SNOW.includes(wmo) ? 1066 : STORM.includes(wmo) ? 1087 : 1063;     // isolada, entre nuvens
    return WET[wmo];
}

const number = (v) => (Number.isFinite(v) ? v : null);

function url(ctx, host, path, query) {
    const key = ctx.keys.key;
    // Plano comercial: hosts "customer-*" + parâmetro apikey.
    const full = `https://${key ? "customer-" : ""}${host}/v1/${path}?latitude=${ctx.lat}&longitude=${ctx.lon}&${query}`;
    return key ? `${full}&apikey=${encodeURIComponent(key)}` : full;
}

async function weather(kinds, ctx, get) {
    const body = await get(url(ctx, "api.open-meteo.com", "forecast",
        `current=${CURRENT}&hourly=${HOURLY}&daily=${DAILY}&forecast_hours=24&forecast_days=8&timezone=auto&timeformat=unixtime`));
    const { current: c, hourly: h, daily: d } = body;
    if (!c || !h || !d || !Array.isArray(h.time) || !Array.isArray(d.time)) throw new Error("resposta sem previsão");
    const offset = (body.utc_offset_seconds || 0) * 1000;
    const out = { offset };
    if (kinds.includes("now")) {
        if (!Number.isFinite(c.temperature_2m)) throw new Error("resposta sem a temperatura atual");
        out.now = {
            time: c.time * 1000, tempC: c.temperature_2m, feelsC: number(c.apparent_temperature), code: code(c.weather_code),
            isDay: c.is_day !== 0, text: null, windKph: number(c.wind_speed_10m), windDeg: number(c.wind_direction_10m),
            humidity: number(c.relative_humidity_2m), uv: number(c.uv_index),
            visibilityKm: Number.isFinite(c.visibility) ? c.visibility / 1000 : null,
        };
    }
    if (kinds.includes("hours")) {
        out.hours = h.time.map((t, i) => ({
            time: t * 1000, tempC: h.temperature_2m[i], code: code(h.weather_code[i]), isDay: h.is_day[i] !== 0,
            rain: number(h.precipitation_probability[i]),
        })).filter((x) => Number.isFinite(x.tempC) && x.time > ctx.now - 3600000);
    }
    if (kinds.includes("days")) {
        out.days = d.time.map((t, i) => {
            const rain = number(d.precipitation_probability_max[i]);
            return {
                date: new Date(t * 1000 + offset).toISOString().slice(0, 10),
                code: dailyCode(d.weather_code[i], d.cloud_cover_mean[i], rain),
                maxC: d.temperature_2m_max[i], minC: d.temperature_2m_min[i], rain,
                sunrise: d.sunrise[i] ? d.sunrise[i] * 1000 : null, sunset: d.sunset[i] ? d.sunset[i] * 1000 : null,
            };
        }).filter((x) => Number.isFinite(x.maxC) && Number.isFinite(x.minC));
    }
    return out;
}

// Categoria da US EPA a partir do índice (AQI) americano.
function epa(aqi) {
    if (!Number.isFinite(aqi)) return null;
    return { epa: aqi <= 50 ? 1 : aqi <= 100 ? 2 : aqi <= 150 ? 3 : aqi <= 200 ? 4 : aqi <= 300 ? 5 : 6 };
}

// Sem cobertura (fora da Europa) a API responde null em tudo: isso não é "pólen baixo".
function pollen(current) {
    const values = POLLEN.map((k) => current[k]).filter(Number.isFinite);
    if (!values.length) return null;
    const max = Math.max(...values);
    const level = max >= 100 ? "veryHigh" : max >= 50 ? "high" : max >= 10 ? "moderate" : "low";
    return { level, value: Math.round(max), unit: "grains" };
}

async function airQuality(kinds, ctx, get) {
    const fields = [...(kinds.includes("air") ? ["us_aqi"] : []), ...(kinds.includes("pollen") ? POLLEN : [])];
    const body = await get(url(ctx, "air-quality-api.open-meteo.com", "air-quality", `current=${fields.join(",")}`));
    if (!body.current) throw new Error("resposta sem os dados atuais");
    const out = {};
    if (kinds.includes("air")) out.air = epa(body.current.us_aqi);
    if (kinds.includes("pollen")) out.pollen = pollen(body.current);
    return out;
}

function fetch(kinds, ctx, get) {
    return kinds.includes("air") || kinds.includes("pollen") ? airQuality(kinds, ctx, get) : weather(kinds, ctx, get);
}

// {"error": true, "reason": "…"} com status 400; 429 no limite de consultas.
function problem(status, body) {
    return status === 400 && body && /latitude|longitude/i.test(body.reason || "") ? "badLocation" : null;
}

module.exports = { fetch, problem };
