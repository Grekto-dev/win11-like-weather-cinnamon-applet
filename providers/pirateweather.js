// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Pirate Weather: https://docs.pirateweather.net/en/latest/API/
// Uma consulta traz tudo e conta como uma chamada. A chave vai no caminho do endereço, a forma principal da
// documentação (ela se contradiz sobre aceitar cabeçalhos); o applet a esconde no log.

const BASE = "https://api.pirateweather.net/forecast/";
const HOUR = 3600000;

// Conjunto "icon=pirate". Vento e "none" não têm código: decide a nebulosidade.
const ICONS = {
    "clear": 1000, "mostly-clear": 1000, "partly-cloudy": 1003, "mostly-cloudy": 1006, "cloudy": 1009,
    "thunderstorm": 1276, "possible-thunderstorm": 1087,
    "drizzle": 1153, "light-rain": 1183, "rain": 1189, "heavy-rain": 1195, "possible-rain": 1063,
    "flurries": 1210, "light-snow": 1213, "snow": 1219, "heavy-snow": 1225, "possible-snow": 1066,
    "very-light-sleet": 1261, "light-sleet": 1261, "sleet": 1237, "heavy-sleet": 1264, "possible-sleet": 1069,
    "mixed": 1207, "precipitation": 1189, "possible-precipitation": 1063,
    "fog": 1135, "mist": 1030, "haze": 1030, "smoke": 1030,
};

// A API marca dado ausente com -999.
const number = (v) => (Number.isFinite(v) && v !== -999 ? v : null);
const instant = (seconds) => (number(seconds) === null ? null : seconds * 1000);
// Frações de 0 a 1 em porcentagem.
const percent = (v) => (number(v) === null ? null : Math.round(Math.min(Math.max(v, 0), 1) * 100));

function code(point) {
    const icon = String(point.icon || "").replace(/-(day|night)$/, "");
    // A chuva congelante usa o ícone de "sleet"; o tipo (version=2) a distingue.
    if (point.precipType === "ice" && /sleet/.test(icon)) return icon === "heavy-sleet" ? 1201 : 1198;
    if (ICONS[icon]) return ICONS[icon];
    const cover = number(point.cloudCover);
    if (cover === null) return 1003;
    return cover <= 0.375 ? 1000 : cover <= 0.875 ? 1003 : 1009;
}

function isDay(icon, time, ctx) {
    if (/-day$/.test(icon)) return true;
    if (/-night$/.test(icon)) return false;
    return ctx.isDay(time);
}

// Categoria da US EPA a partir do índice (AQI) americano.
function epa(aqi) {
    if (number(aqi) === null || aqi < 0) return null;
    return { epa: aqi <= 50 ? 1 : aqi <= 100 ? 2 : aqi <= 150 ? 3 : aqi <= 200 ? 4 : aqi <= 300 ? 5 : 6 };
}

function alert(a, ctx) {
    const severity = String(a.severity || "").toLowerCase();
    return {
        event: a.title || (ctx.lang === "pt" ? "Aviso meteorológico" : "Weather alert"), danger: "",
        level: severity === "extreme" ? "red" : severity === "severe" ? "orange" : "yellow",
        start: instant(a.time), end: instant(a.expires), text: a.description || "",
        url: typeof a.uri === "string" && a.uri.startsWith("https://") ? a.uri : "",
    };
}

async function fetch(kinds, ctx, get) {
    const air = kinds.includes("air");
    const skip = ["minutely", "flags"];
    if (!kinds.includes("now") && !air) skip.push("currently");
    if (!kinds.includes("hours") && !air) skip.push("hourly");
    if (!kinds.includes("days")) skip.push("daily");
    if (!kinds.includes("alerts")) skip.push("alerts");
    // "ca": °C, km/h e km. O índice de qualidade do ar só vem com version=2; "aqiunits=us" pede a escala da EPA.
    const body = await get(`${BASE}${encodeURIComponent(ctx.keys.key)}/${ctx.lat},${ctx.lon}?units=ca&version=2&aqiunits=us&icon=pirate` +
        `&lang=${ctx.lang === "pt" ? "pt" : "en"}&exclude=${skip.join(",")}`);
    if (!body || !Number.isFinite(body.offset)) throw new Error("resposta sem previsão");
    const offset = body.offset * HOUR;
    const c = body.currently;
    const hours = body.hourly && body.hourly.data;
    const days = body.daily && body.daily.data;
    const out = { offset };

    if (kinds.includes("now")) {
        if (!c || number(c.temperature) === null || number(c.time) === null) throw new Error("resposta sem as condições atuais");
        const time = c.time * 1000;
        out.now = {
            time, tempC: c.temperature, feelsC: number(c.apparentTemperature), code: code(c),
            isDay: isDay(c.icon, time, ctx), text: c.summary && c.summary !== "none" ? c.summary : null,
            windKph: number(c.windSpeed), windDeg: number(c.windBearing), humidity: percent(c.humidity),
            visibilityKm: number(c.visibility), uv: number(c.uvIndex),
        };
    }
    if (kinds.includes("hours")) {
        if (!Array.isArray(hours)) throw new Error("resposta sem as horas");
        out.hours = hours
            .filter((h) => number(h.temperature) !== null && h.time * 1000 > ctx.now - HOUR)
            .slice(0, 24)
            .map((h) => ({
                time: h.time * 1000, tempC: h.temperature, code: code(h), isDay: isDay(h.icon, h.time * 1000, ctx),
                rain: percent(h.precipProbability),
            }));
    }
    if (kinds.includes("days")) {
        if (!Array.isArray(days)) throw new Error("resposta sem os dias");
        const today = new Date(ctx.now + offset).toISOString().slice(0, 10);
        out.days = days
            .filter((d) => number(d.temperatureMax) !== null && number(d.temperatureMin) !== null)
            .map((d) => ({
                // "time" é a meia-noite local; somar meio dia resiste à mudança de horário de verão.
                date: new Date(d.time * 1000 + offset + 12 * HOUR).toISOString().slice(0, 10), code: code(d),
                maxC: d.temperatureMax, minC: d.temperatureMin, rain: percent(d.precipProbability),
                sunrise: instant(d.sunriseTime), sunset: instant(d.sunsetTime),
            }))
            .filter((d) => d.date >= today)
            .slice(0, 8);
    }
    if (air) {
        const hour = (hours || []).find((h) => h.time * 1000 > ctx.now - HOUR && h.time * 1000 <= ctx.now);
        out.air = epa(c && number(c.airQualityIndex) !== null ? c.airQualityIndex : hour && hour.airQualityIndex);
    }
    if (kinds.includes("alerts")) {
        // Sem aviso, o bloco pode vir vazio ou nem vir.
        out.alerts = (body.alerts || []).map((a) => alert(a, ctx)).filter((a) => a.end === null || a.end > ctx.now);
    }
    return out;
}

// 401 (chave inválida) e 429 (cota do mês) seguem a regra geral; 400 também é o erro de coordenada.
function problem(status, body) {
    const text = typeof body === "string" ? body : JSON.stringify(body || "");
    return status === 400 && /latitude|longitude|location/i.test(text) ? "badLocation" : null;
}

module.exports = { fetch, problem };
