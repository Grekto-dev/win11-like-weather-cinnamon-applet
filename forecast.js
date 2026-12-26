// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Previsão: próximas horas (WeatherAPI.com) e próximos dias (WeatherAPI.com, completada pela Open-Meteo,
// porque o plano gratuito da primeira só dá três dias). Funções puras: nada aqui depende do Cinnamon.

const HOUR = 3600000;

function forecastDays(weather) {
    return weather && weather.forecast && Array.isArray(weather.forecast.forecastday) ? weather.forecast.forecastday : [];
}

// Diferença entre o relógio do local e o UTC, em ms. A API manda os dois: "2026-12-26 14:56" e o epoch.
function utcOffset(place) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})/.exec(place && place.localtime);
    if (!m || !place.localtime_epoch) return -new Date().getTimezoneOffset() * 60000;
    const local = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) / 1000;
    return Math.round((local - place.localtime_epoch) / 900) * 900000;
}

// Data de hoje no local, "2026-12-26": pode não ser a mesma do computador.
function localDate(weather, now) {
    return new Date(now + utcOffset(weather.location)).toISOString().slice(0, 10);
}

function today(weather, now) {
    const date = localDate(weather, now);
    return forecastDays(weather).find((d) => d.date === date) || null;
}

// Chance de chuva ou de neve, a maior das duas; null se a API não informou.
function chance(...values) {
    const known = values.filter(Number.isFinite);
    return known.length ? Math.max(...known) : null;
}

// Da hora atual em diante, como no Windows.
function nextHours(weather, now, count) {
    return [].concat(...forecastDays(weather).map((d) => d.hour || []))
        .filter((h) => h.time_epoch * 1000 > now - HOUR)
        .slice(0, count)
        .map((h) => ({
            hour: Number(String(h.time).slice(11, 13)),
            tempC: h.temp_c, tempF: h.temp_f,
            rain: chance(h.chance_of_rain, h.chance_of_snow),
        }));
}

// Códigos WMO de tempo úmido (Open-Meteo) nos códigos da WeatherAPI.com, que o applet usa em tudo.
const FOG = { 45: 1135, 48: 1147 };
const WET = {
    51: 1150, 53: 1153, 55: 1153, 56: 1168, 57: 1171, 61: 1183, 63: 1189, 65: 1195, 66: 1198, 67: 1201,
    71: 1213, 73: 1219, 75: 1225, 77: 1213, 80: 1240, 81: 1243, 82: 1246, 85: 1255, 86: 1258,
    95: 1276, 96: 1276, 99: 1276,
};
const SNOW = [71, 73, 75, 77, 85, 86];
const STORM = [95, 96, 99];

// O código diário da Open-Meteo é o da pior hora do dia: uma garoa de madrugada pintaria de chuva um dia
// de sol. Por isso a chance de chuva decide se ela aparece, e a nebulosidade média decide o céu.
function dailyCode(wmo, cloudCover, rain) {
    const byCover = cloudCover < 15 ? 1000 : cloudCover < 55 ? 1003 : cloudCover < 88 ? 1006 : 1009;
    const sky = Number.isFinite(cloudCover) ? byCover : { 0: 1000, 1: 1003, 2: 1003 }[wmo] || 1009;
    if (FOG[wmo]) return sky === 1009 ? FOG[wmo] : sky;
    if (!WET[wmo]) return sky;
    const likely = Number.isFinite(rain) ? rain : 100;
    if (likely < 30) return sky;
    if (likely < 50) return SNOW.includes(wmo) ? 1066 : STORM.includes(wmo) ? 1087 : 1063;     // isolada, entre nuvens
    return WET[wmo];
}

const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,cloud_cover_mean";

function openMeteoQuery(lat, lon, days) {
    return `latitude=${lat}&longitude=${lon}&daily=${DAILY}&timezone=auto&forecast_days=${days}`;
}

// null = a resposta não tem a previsão diária.
function fromOpenMeteo(body) {
    const d = body && body.daily;
    if (!d || !Array.isArray(d.time)) return null;
    const at = (key, i) => (d[key] ? d[key][i] : null);
    const fahrenheit = (c) => (Number.isFinite(c) ? c * 9 / 5 + 32 : null);
    return d.time.map((date, i) => {
        const [maxC, minC] = [at("temperature_2m_max", i), at("temperature_2m_min", i)];
        const rain = at("precipitation_probability_max", i);
        return {
            date, rain, maxC, minC, maxF: fahrenheit(maxC), minF: fahrenheit(minC),
            code: dailyCode(at("weather_code", i), at("cloud_cover_mean", i), rain),
        };
    }).filter((day) => Number.isFinite(day.maxC));
}

function fromWeatherApi(weather) {
    return forecastDays(weather).filter((d) => d.day && d.day.condition).map((d) => ({
        date: d.date, code: d.day.condition.code,
        maxC: d.day.maxtemp_c, maxF: d.day.maxtemp_f, minC: d.day.mintemp_c, minF: d.day.mintemp_f,
        rain: chance(d.day.daily_chance_of_rain, d.day.daily_chance_of_snow),
    }));
}

// De amanhã em diante, como no Windows (o dia de hoje já está no alto do popup). Onde as duas fontes têm o
// dia, vale a WeatherAPI.com, a mesma da temperatura atual.
function nextDays(weather, extended, now, count) {
    const byDate = new Map();
    for (const day of [...(extended || []), ...fromWeatherApi(weather)]) byDate.set(day.date, day);
    const date = localDate(weather, now);
    return [...byDate.values()].filter((d) => d.date > date).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, count);
}

module.exports = { utcOffset, localDate, today, nextHours, dailyCode, openMeteoQuery, fromOpenMeteo, nextDays };
