// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// WeatherAPI.com: https://www.weatherapi.com/docs/ e https://www.weatherapi.com/docs/pollen/

const POLLEN = ["Hazel", "Alder", "Birch", "Oak", "Grass", "Mugwort", "Ragweed"];

const number = (v) => (Number.isFinite(v) ? v : null);

// Chance de chuva ou de neve, a maior das duas; null se a API não informou.
function chance(...values) {
    const known = values.filter(Number.isFinite);
    return known.length ? Math.max(...known) : null;
}

// Diferença entre o relógio do local e o UTC, em ms. A API manda os dois: "2026-12-26 14:56" e o epoch.
function utcOffset(place, fallback) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})/.exec(place && place.localtime);
    if (!m || !place.localtime_epoch) return fallback;
    const local = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) / 1000;
    return Math.round((local - place.localtime_epoch) / 900) * 900000 + 0;      // sem -0
}

// "05:44 AM" numa data do local -> ms; "No sunrise" -> null.
function sunTime(date, text, offset) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*([AP])M\s*$/i.exec(String(text || ""));
    if (!m) return null;
    const hour = Number(m[1]) % 12 + (m[3].toUpperCase() === "P" ? 12 : 0);
    const [year, month, day] = date.split("-").map(Number);
    return Date.UTC(year, month - 1, day, hour, Number(m[2])) - offset;
}

function alertLevel(severity) {
    const s = String(severity || "").toLowerCase();
    return s.includes("extreme") ? "red" : s.includes("severe") ? "orange" : "yellow";
}

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

function instant(iso) {
    const t = Date.parse(iso);
    return isNaN(t) ? null : t;
}

function current(c, ctx) {
    if (!c || !c.condition || !Number.isFinite(c.temp_c)) throw new Error("resposta sem o tempo atual");
    return {
        time: c.last_updated_epoch ? c.last_updated_epoch * 1000 : ctx.now, tempC: c.temp_c, feelsC: number(c.feelslike_c),
        code: c.condition.code, isDay: c.is_day !== 0, text: c.condition.text || null, windKph: number(c.wind_kph),
        windDeg: number(c.wind_degree), humidity: number(c.humidity), visibilityKm: number(c.vis_km), uv: number(c.uv),
    };
}

async function fetch(kinds, ctx, get) {
    const pollen = kinds.includes("pollen");
    const query = `key=${encodeURIComponent(ctx.keys.key)}&q=${ctx.lat},${ctx.lon}&lang=${ctx.lang}` +
        (pollen ? "&pollen=yes" : "&days=8&aqi=yes&alerts=yes");
    const body = await get(`https://api.weatherapi.com/v1/${pollen ? "current" : "forecast"}.json?${query}`);
    if (!body.location || !body.current) throw new Error("resposta sem o local ou o tempo atual");
    const offset = utcOffset(body.location, ctx.offset);
    const out = { offset };
    const forecast = body.forecast && Array.isArray(body.forecast.forecastday) ? body.forecast.forecastday : [];

    if (kinds.includes("pollen")) {
        const p = body.current.pollen;
        // O campo só vem nos planos que incluem pólen.
        if (!p) throw Object.assign(new Error("o plano da chave não inclui pólen"), { problem: "plan" });
        const values = POLLEN.map((k) => p[k]).filter((v) => Number.isFinite(v) && v >= 0);
        const max = values.length ? Math.max(...values) : null;
        out.pollen = max === null ? null : {
            level: max > 300 ? "veryHigh" : max > 100 ? "high" : max > 20 ? "moderate" : "low", value: Math.round(max), unit: "grains",
        };
    }
    if (kinds.includes("now")) out.now = current(body.current, ctx);
    if (kinds.includes("hours")) {
        out.hours = [].concat(...forecast.map((d) => d.hour || []))
            .filter((h) => h.time_epoch * 1000 > ctx.now - 3600000 && Number.isFinite(h.temp_c))
            .slice(0, 24)
            .map((h) => ({
                time: h.time_epoch * 1000, tempC: h.temp_c, code: h.condition ? h.condition.code : body.current.condition.code,
                isDay: h.is_day === undefined ? ctx.isDay(h.time_epoch * 1000) : h.is_day !== 0,
                rain: chance(h.chance_of_rain, h.chance_of_snow),
            }));
    }
    if (kinds.includes("days")) {
        out.days = forecast.filter((d) => d.day && d.day.condition && Number.isFinite(d.day.maxtemp_c)).map((d) => ({
            date: d.date, code: d.day.condition.code, maxC: d.day.maxtemp_c, minC: d.day.mintemp_c,
            rain: chance(d.day.daily_chance_of_rain, d.day.daily_chance_of_snow),
            sunrise: sunTime(d.date, d.astro && d.astro.sunrise, offset), sunset: sunTime(d.date, d.astro && d.astro.sunset, offset),
        }));
    }
    if (kinds.includes("air")) {
        const epa = body.current.air_quality ? body.current.air_quality["us-epa-index"] : null;
        out.air = epa >= 1 && epa <= 6 ? { epa } : null;
    }
    if (kinds.includes("alerts")) {
        const list = body.alerts && Array.isArray(body.alerts.alert) ? body.alerts.alert : [];
        out.alerts = list.map((a) => ({
            event: clean(a.event), danger: "", level: alertLevel(a.severity), start: instant(a.effective),
            end: instant(a.expires), text: clean(a.desc || a.headline), url: "",
        }));
    }
    return out;
}

// Códigos em https://www.weatherapi.com/docs/ (Error Codes).
const KEY_CODES = [1002, 2006, 2008];       // ausente, inválida, desativada
const PLAN_CODES = [2009, 2010];            // sem acesso ao recurso, bloqueada
const QUOTA_CODES = [2007, 2011];           // cota mensal do plano, limite mensal da chave

function problem(status, body) {
    const code = body && body.error ? Number(body.error.code) : 0;
    if (QUOTA_CODES.includes(code)) return "quota";
    if (code === 1006) return "badLocation";
    if (KEY_CODES.includes(code) || status === 401) return "badKey";
    if (PLAN_CODES.includes(code)) return "plan";
    return null;
}

module.exports = { fetch, problem };
