// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Visual Crossing: https://www.visualcrossing.com/resources/documentation/weather-api/timeline-weather-api/
// Tudo vem de uma só consulta de previsão, que custa 1 registro. Ela também evita duas requisições
// simultâneas, que o plano grátis não aceita.

const BASE = "https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/";
const ELEMENTS = "datetime,datetimeEpoch,temp,tempmax,tempmin,feelslike,humidity,precipprob,windspeed,winddir," +
    "visibility,uvindex,cloudcover,conditions,icon,sunriseEpoch,sunsetEpoch";
const HOUR = 3600000;

// Conjunto "icons2" nos códigos comuns. "wind" não tem código: decide a nebulosidade.
const ICONS = {
    "snow": 1219, "snow-showers-day": 1255, "snow-showers-night": 1255, "thunder-rain": 1276,
    "thunder-showers-day": 1273, "thunder-showers-night": 1273, "rain": 1189, "showers-day": 1240,
    "showers-night": 1240, "fog": 1135, "cloudy": 1009, "partly-cloudy-day": 1003, "partly-cloudy-night": 1003,
    "clear-day": 1000, "clear-night": 1000,
};

const number = (v) => (Number.isFinite(v) ? v : null);
const instant = (seconds) => (Number.isFinite(seconds) ? seconds * 1000 : null);

function sky(cover) {
    if (!Number.isFinite(cover)) return 1003;
    return cover <= 20 ? 1000 : cover < 55 ? 1003 : cover <= 90 ? 1006 : 1009;
}

function code(icon, cover) {
    if (/^partly-cloudy/.test(icon)) return cover >= 55 ? 1006 : 1003;
    return ICONS[icon] || sky(cover);
}

// O ícone diário marca chuva com qualquer quantidade prevista: a chance decide se ela aparece.
function dailyCode(icon, cover, rain) {
    if (!/rain|snow|showers/.test(icon) || !Number.isFinite(rain) || rain >= 50) return code(icon, cover);
    if (rain < 30) return sky(cover);
    return /snow/.test(icon) ? 1066 : /thunder/.test(icon) ? 1087 : 1063;
}

function isDay(icon, time, ctx) {
    if (/-day$/.test(icon)) return true;
    if (/-night$/.test(icon)) return false;
    return ctx.isDay(time);
}

// Categoria da US EPA a partir do índice (AQI) americano.
function epa(aqi) {
    if (!Number.isFinite(aqi) || aqi < 0) return null;
    return { epa: aqi <= 50 ? 1 : aqi <= 100 ? 2 : aqi <= 150 ? 3 : aqi <= 200 ? 4 : aqi <= 300 ? 5 : 6 };
}

// Os avisos trazem a data em texto (onset/ends) e, no exemplo oficial, também em segundos (…Epoch).
function when(seconds, text, offset) {
    if (Number.isFinite(seconds)) return seconds * 1000;
    if (!text) return null;
    const zoned = /(Z|[+-]\d\d:?\d\d)$/.test(text);
    const time = zoned ? Date.parse(text) : Date.parse(`${text}Z`) - offset;
    return Number.isFinite(time) ? time : null;
}

// A documentação não traz a severidade dos avisos da Timeline: todos saem como amarelos.
function alert(a, ctx, offset) {
    return {
        event: a.event || a.headline || (ctx.lang === "pt" ? "Aviso meteorológico" : "Weather alert"),
        danger: "", level: "yellow",
        start: when(a.onsetEpoch, a.onset, offset), end: when(a.endsEpoch, a.ends, offset),
        text: a.description || a.headline || "",
        url: typeof a.link === "string" && a.link.startsWith("https://") ? a.link : "",
    };
}

async function fetch(kinds, ctx, get) {
    const include = `current,days,hours${kinds.includes("alerts") ? ",alerts" : ""}`;
    const elements = ELEMENTS + (kinds.includes("air") ? ",aqius" : "");
    // "next8days" começa hoje: é um recorte da previsão, sem registros de histórico.
    const body = await get(`${BASE}${ctx.lat},${ctx.lon}/next8days?unitGroup=metric&iconSet=icons2` +
        `&lang=${ctx.lang === "pt" ? "pt" : "en"}&include=${include}&elements=${elements}&contentType=json` +
        `&key=${encodeURIComponent(ctx.keys.key)}`);
    if (!body || !Array.isArray(body.days)) throw new Error("resposta sem previsão");
    const offset = Number.isFinite(body.tzoffset) ? body.tzoffset * HOUR : ctx.offset;
    const c = body.currentConditions || {};
    const hours = [].concat(...body.days.map((d) => d.hours || []));
    const out = Number.isFinite(body.tzoffset) ? { offset } : {};

    if (kinds.includes("now")) {
        if (!Number.isFinite(c.temp) || !Number.isFinite(c.datetimeEpoch)) throw new Error("resposta sem as condições atuais");
        const time = c.datetimeEpoch * 1000;
        out.now = {
            time, tempC: c.temp, feelsC: number(c.feelslike), code: code(c.icon, c.cloudcover),
            isDay: isDay(c.icon, time, ctx), text: c.conditions || null, windKph: number(c.windspeed),
            windDeg: number(c.winddir), humidity: number(c.humidity), visibilityKm: number(c.visibility),
            uv: number(c.uvindex),
        };
    }
    if (kinds.includes("hours")) {
        out.hours = hours
            .filter((h) => Number.isFinite(h.temp) && h.datetimeEpoch * 1000 > ctx.now - HOUR)
            .slice(0, 24)
            .map((h) => ({
                time: h.datetimeEpoch * 1000, tempC: h.temp, code: code(h.icon, h.cloudcover),
                isDay: isDay(h.icon, h.datetimeEpoch * 1000, ctx), rain: number(h.precipprob),
            }));
    }
    if (kinds.includes("days")) {
        const today = new Date(ctx.now + offset).toISOString().slice(0, 10);
        out.days = body.days
            .filter((d) => d.datetime >= today && Number.isFinite(d.tempmax) && Number.isFinite(d.tempmin))
            .slice(0, 8)
            .map((d) => ({
                date: d.datetime, code: dailyCode(d.icon, d.cloudcover, d.precipprob), maxC: d.tempmax,
                minC: d.tempmin, rain: number(d.precipprob),
                sunrise: instant(d.sunriseEpoch), sunset: instant(d.sunsetEpoch),
            }));
    }
    if (kinds.includes("air")) {
        // Sem o índice nas condições atuais, vale o da hora em curso.
        const hour = hours.find((h) => h.datetimeEpoch * 1000 > ctx.now - HOUR && h.datetimeEpoch * 1000 <= ctx.now);
        out.air = epa(Number.isFinite(c.aqius) ? c.aqius : hour && hour.aqius);
    }
    if (kinds.includes("alerts")) {
        out.alerts = (body.alerts || []).map((a) => alert(a, ctx, offset))
            .filter((a) => a.end === null || a.end > ctx.now);
    }
    return out;
}

// 401 é chave, conta ou recurso fora do plano (a regra geral já diz "badKey") e 429 é limite.
function problem(status, body) {
    const text = typeof body === "string" ? body : JSON.stringify(body || "");
    return status === 400 && /location|latitude|longitude/i.test(text) ? "badLocation" : null;
}

module.exports = { fetch, problem };
