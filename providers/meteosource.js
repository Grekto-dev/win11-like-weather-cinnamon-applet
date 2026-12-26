// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Meteosource: https://www.meteosource.com/documentation (OpenAPI por plano: /api/v1/<plano>/openapi.json)

const HOUR = 3600000;
const PAID = ["startup", "standard", "flexi"];
const AIR_PLANS = ["standard", "flexi"];

// Número do ícone (WeatherIconCode) nos códigos comuns. 1 = "não disponível".
const CODES = {
    2: 1000, 3: 1000, 4: 1003, 5: 1006, 6: 1006, 7: 1009, 8: 1009, 9: 1135, 10: 1183, 11: 1189, 12: 1063, 13: 1240,
    14: 1276, 15: 1273, 16: 1213, 17: 1219, 18: 1066, 19: 1255, 20: 1204, 21: 1069, 22: 1207, 23: 1201, 24: 1198, 25: 1237,
    // 26 a 36: os de noite.
    26: 1000, 27: 1000, 28: 1003, 29: 1006, 30: 1006, 31: 1009, 32: 1240, 33: 1273, 34: 1255, 35: 1204, 36: 1198,
};
// Estes têm um par noturno: quando vêm, é dia.
const DAY_ONLY = [2, 3, 4, 5, 6, 8, 13, 15, 19, 20, 24];

// Categorias da US EPA: limite de cima das categorias 1 a 5 (acima do último, 6). Fonte: EPA, "Technical
// Assistance Document for the Reporting of Daily Air Quality", tabela 6 (a mesma estimativa da OpenWeather):
// https://document.airnow.gov/technical-assistance-document-for-the-reporting-of-daily-air-quailty.pdf
// A API dá µg/m³; os gases são convertidos para ppm/ppb a 25 °C e 1 atm (24,45 L/mol).
const EPA = {
    pm25: { digits: 1, limits: [9.0, 35.4, 55.4, 125.4, 225.4] },
    pm10: { digits: 0, limits: [54, 154, 254, 354, 424] },
    ozone_surface: { mass: 48.00, perUnit: 1000, digits: 3, limits: [0.054, 0.070, 0.085, 0.105, 0.404] },
    co_surface: { mass: 28.01, perUnit: 1000, digits: 1, limits: [4.4, 9.4, 12.4, 15.4, 30.4] },
    // SO₂ de 1 h não passa da categoria 4: dali para cima o documento pede a média de 24 h.
    so2_surface: { mass: 64.07, perUnit: 1, digits: 0, limits: [35, 75, 185, Infinity] },
    no2_surface: { mass: 46.01, perUnit: 1, digits: 0, limits: [53, 100, 360, 649, 1249] },
};

const number = (v) => (Number.isFinite(v) ? v : null);
const kph = (wind) => (wind && Number.isFinite(wind.speed) ? wind.speed * 3.6 : null);      // m/s em units=metric
const chance = (p) => number(p && p.precipitation);                                          // só nos planos pagos

// Datas vêm sem fuso ("2026-07-24T07:00:00"), no fuso pedido; offset é o desse fuso.
function instant(text, offset) {
    if (typeof text !== "string") return null;
    const zoned = /(Z|[+-]\d\d:?\d\d)$/.test(text);
    const ms = Date.parse(zoned ? text : `${text}Z`);
    if (!Number.isFinite(ms)) return null;
    return zoned ? ms : ms - offset;
}

function plan(ctx) {
    const chosen = String(ctx.keys.plan || "").toLowerCase();
    return PAID.includes(chosen) ? chosen : "free";
}

// O pedido nem sai: o endereço deste dado não existe no plano.
function denied() {
    return Object.assign(new Error("o plano da chave não inclui este dado"), { problem: "plan", status: 403, body: { detail: "plan" } });
}

function request(ctx, get, path, query) {
    return get(`https://www.meteosource.com/api/v1/${plan(ctx)}/${path}?lat=${ctx.lat}&lon=${ctx.lon}&${query}`,
        { headers: { "X-API-Key": ctx.keys.key } });
}

function isDay(icon, time, ctx) {
    if (icon >= 26 && icon <= 36) return false;
    return DAY_ONLY.includes(icon) ? true : ctx.isDay(time);
}

async function weather(kinds, ctx, get) {
    const language = plan(ctx) === "free" ? "en" : ctx.lang;        // o plano grátis só tem inglês
    const body = await request(ctx, get, "point",
        `sections=current,hourly,daily&timezone=auto&language=${language}&units=metric`);
    const out = {};

    if (kinds.includes("now")) {
        const c = body && body.current;
        if (!c || !Number.isFinite(c.temperature) || !CODES[c.icon_num]) throw new Error("resposta sem o tempo atual");
        out.now = {
            time: ctx.now, tempC: c.temperature, feelsC: number(c.feels_like), code: CODES[c.icon_num],
            isDay: isDay(c.icon_num, ctx.now, ctx), text: language === ctx.lang && c.summary ? c.summary : null,
            windKph: kph(c.wind), windDeg: number(c.wind && c.wind.angle), humidity: number(c.humidity),
            visibilityKm: number(c.visibility), uv: number(c.uv_index),
        };
    }
    if (kinds.includes("hours")) {
        const data = body && body.hourly && body.hourly.data;
        if (!Array.isArray(data)) throw new Error("resposta sem a previsão por hora");
        out.hours = data.map((h) => {
            const time = instant(h.date, ctx.offset);
            return { time, tempC: h.temperature, code: CODES[h.icon], isDay: isDay(h.icon, time, ctx), rain: chance(h.probability) };
        }).filter((h) => h.time > ctx.now - HOUR && Number.isFinite(h.tempC) && h.code).slice(0, 24);
        if (!out.hours.length) throw new Error("resposta sem horas a partir de agora");
    }
    if (kinds.includes("days")) {
        const data = body && body.daily && body.daily.data;
        if (!Array.isArray(data)) throw new Error("resposta sem a previsão por dia");
        const today = new Date(ctx.now + ctx.offset).toISOString().slice(0, 10);
        out.days = data.map((d) => {
            const all = d.all_day || {};
            const sun = (d.astro && d.astro.sun) || {};
            return {
                date: String(d.day).slice(0, 10), code: CODES[d.icon] || CODES[all.icon], maxC: all.temperature_max,
                minC: all.temperature_min, rain: chance(all.probability),
                sunrise: instant(sun.rise, ctx.offset), sunset: instant(sun.set, ctx.offset),
            };
        }).filter((d) => d.date >= today && d.code && Number.isFinite(d.maxC) && Number.isFinite(d.minC));
        if (!out.days.length) throw new Error("resposta sem dias a partir de hoje");
    }
    return out;
}

// O índice "air_quality" (1 a 6) da Meteosource é outra escala: a categoria sai das concentrações.
function epa(values) {
    let worst = null;
    for (const [key, rule] of Object.entries(EPA)) {
        const raw = values && values[key];
        if (!Number.isFinite(raw) || raw < 0) continue;
        const value = rule.mass ? raw * 24.45 / rule.mass / rule.perUnit : raw;
        const scale = 10 ** rule.digits;
        const truncated = Math.floor(value * scale + 1e-9) / scale;
        const found = rule.limits.findIndex((limit) => truncated <= limit);
        worst = Math.max(worst || 1, found < 0 ? 6 : found + 1);
    }
    return worst === null ? null : { epa: worst };
}

async function air(ctx, get) {
    if (!AIR_PLANS.includes(plan(ctx))) throw denied();
    const body = await request(ctx, get, "air_quality", "timezone=UTC");
    if (!body || !Array.isArray(body.data)) throw new Error("resposta sem a qualidade do ar");
    // A lista é a previsão por hora: vale a hora em curso.
    const hour = body.data.find((h) => {
        const time = instant(h.date, 0);
        return time > ctx.now - HOUR && time <= ctx.now + HOUR;
    });
    return { air: epa(hour) };
}

async function alerts(ctx, get) {
    if (plan(ctx) === "free") throw denied();
    const language = ctx.lang === "pt" ? "pt" : "en";
    const body = await request(ctx, get, "point", `sections=alerts&timezone=UTC&language=${language}&units=metric`);
    if (!body || body.alerts === undefined || (body.alerts && !Array.isArray(body.alerts.data)))
        throw new Error("resposta sem a lista de avisos");
    const list = body.alerts ? body.alerts.data : [];
    return {
        alerts: list.map((a) => {
            const severity = String(a.severity || "").toLowerCase();
            return {
                event: a.event || a.headline || (language === "pt" ? "Aviso meteorológico" : "Weather alert"), danger: "",
                level: severity === "extreme" ? "red" : severity === "severe" ? "orange" : "yellow",
                start: instant(a.onset, 0), end: instant(a.expires, 0), text: a.description || a.headline || "", url: "",
            };
        }).filter((a) => a.end === null || a.end > ctx.now),
    };
}

function fetch(kinds, ctx, get) {
    if (kinds.includes("air")) return air(ctx, get);
    if (kinds.includes("alerts")) return alerts(ctx, get);
    return weather(kinds, ctx, get);
}

// {"detail": "…"}: 400 parâmetro inválido, 402 limite do dia, 403 chave, 429 limite por minuto, 422 validação.
function problem(status, body) {
    const detail = body && body.detail;
    if (detail === "plan") return "plan";
    if (status === 402 || status === 429) return "quota";
    if (status === 403) return "badKey";
    if ((status === 400 || status === 422) && /\blat\b|\blon\b|latitude|longitude|location|place/i.test(JSON.stringify(detail || "")))
        return "badLocation";
    return null;
}

module.exports = { fetch, problem };
