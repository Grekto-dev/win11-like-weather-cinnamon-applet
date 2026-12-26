// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Tomorrow.io: https://docs.tomorrow.io/reference/get-timelines e https://docs.tomorrow.io/reference/get-events

const BASE = "https://api.tomorrow.io/v4";
const HOUR = 3600000;
// Uma consulta só serve o agora, as horas e os dias: o plano grátis tem 25 por hora.
const FIELDS = "temperature,temperatureApparent,weatherCode,windSpeed,windDirection,humidity,visibility,uvIndex," +
    "precipitationProbability,temperatureMax,temperatureMin,weatherCodeDay,sunriseTime,sunsetTime";
const POLLEN = ["treeIndex", "grassIndex", "weedIndex"];
// Categorias prontas de aviso (https://docs.tomorrow.io/reference/insights-categories-overview).
const INSIGHTS = ["air", "fires", "wind", "winter", "thunderstorms", "floods", "temperature", "tropical", "marine", "fog",
    "tornado"];

// Código comum -> códigos da Tomorrow.io, inclusive os mistos ("parcialmente nublado com chuva").
const GROUPS = {
    1000: [1000, 1100], 1003: [1101, 1103], 1006: [1102], 1009: [1001],
    1030: [2100, 2101, 2102, 2103], 1135: [2000, 2106, 2107, 2108],
    1153: [4000, 4203, 4204, 4205], 1183: [4200, 4213, 4214, 4215], 1189: [4001, 4208, 4209, 4210],
    1195: [4201, 4202, 4211, 4212],
    1210: [5001, 5115, 5116, 5117], 1213: [5100, 5102, 5103, 5104, 5122], 1219: [5000, 5105, 5106, 5107, 5110],
    1225: [5101, 5119, 5120, 5121], 1207: [5108, 5114],
    1168: [6000, 6002, 6003, 6004, 6204, 6206], 1198: [6200, 6203, 6205, 6209],
    1201: [6001, 6201, 6202, 6207, 6208, 6212, 6213, 6214, 6215, 6220, 6222],
    1237: [5112, 7000, 7105, 7106, 7107, 7108, 7109, 7115, 7117], 1261: [7102, 7110, 7111, 7112],
    1264: [7101, 7103, 7113, 7114, 7116],
    1276: [8000, 8001, 8002, 8003],
};
const CODES = {};
for (const [common, list] of Object.entries(GROUPS)) for (const id of list) CODES[id] = Number(common);

const number = (v) => (Number.isFinite(v) ? v : null);

// weatherCodeDay vem com um quinto dígito (0 = dia, 1 = noite). Desconhecido (0) ou ausente: null.
function code(value) {
    return CODES[value >= 10000 ? Math.floor(value / 10) : value] || null;
}

// A documentação mostra "-04:00", "+0000" e "Z".
function instant(text) {
    if (typeof text !== "string") return null;
    const ms = Date.parse(text.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
    return Number.isFinite(ms) ? ms : null;
}

// Fuso escrito no próprio instante (timezone=auto). Em UTC ("Z") não há o que informar.
function offsetOf(text) {
    const m = /([+-])(\d\d):?(\d\d)$/.exec(text || "");
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : null;
}

const headers = (ctx) => ({ apikey: ctx.keys.key, accept: "application/json" });

async function timelines(query, ctx, get) {
    const body = await get(`${BASE}/timelines?location=${ctx.lat},${ctx.lon}&units=metric&${query}`, { headers: headers(ctx) });
    const list = body && body.data && body.data.timelines;
    if (!Array.isArray(list)) throw new Error("resposta sem as linhas do tempo");
    const step = (name) => {
        const found = list.find((t) => t.timestep === name);
        return found && Array.isArray(found.intervals) ? found.intervals.filter((x) => x.values) : [];
    };
    return { step, warnings: [].concat(body.warnings || [], body.data.warnings || []) };
}

async function weather(kinds, ctx, get) {
    // 6 h para trás é o que os campos aceitam no plano grátis; 5 dias à frente é o limite dele.
    const { step } = await timelines(
        `fields=${FIELDS}&timesteps=current,1h,1d&startTime=nowMinus6h&endTime=nowPlus5d&timezone=auto`, ctx, get);
    const current = step("current")[0];
    const hourly = step("1h");
    const daily = step("1d");
    const stamped = current || hourly[0] || daily[0];
    const known = offsetOf(stamped && stamped.startTime);
    const offset = known === null ? ctx.offset : known;
    const out = {};
    if (known !== null) out.offset = known;

    if (kinds.includes("now")) {
        const v = current && current.values;
        if (!v || !Number.isFinite(v.temperature) || code(v.weatherCode) === null)
            throw new Error("resposta sem o tempo atual");
        const time = instant(current.startTime) || ctx.now;
        out.now = {
            time, tempC: v.temperature, feelsC: number(v.temperatureApparent), code: code(v.weatherCode),
            isDay: ctx.isDay(time), text: null,
            windKph: Number.isFinite(v.windSpeed) ? v.windSpeed * 3.6 : null, windDeg: number(v.windDirection),
            humidity: number(v.humidity), visibilityKm: number(v.visibility), uv: number(v.uvIndex),
        };
    }
    if (kinds.includes("hours")) {
        out.hours = hourly.map((x) => {
            const time = instant(x.startTime);
            return {
                time, tempC: x.values.temperature, code: code(x.values.weatherCode), isDay: ctx.isDay(time),
                rain: number(x.values.precipitationProbability),
            };
        }).filter((x) => x.time > ctx.now - HOUR && Number.isFinite(x.tempC) && x.code !== null).slice(0, 24);
        if (!out.hours.length) throw new Error("resposta sem a previsão por hora");
    }
    if (kinds.includes("days")) {
        const today = new Date(ctx.now + offset).toISOString().slice(0, 10);
        const byDate = new Map();
        for (const x of daily) {
            const start = instant(x.startTime);
            if (start === null) continue;
            const v = x.values;
            // O "dia" da API começa às 6 h no local; a data é a desse início.
            const day = {
                date: new Date(start + offset).toISOString().slice(0, 10),
                code: code(v.weatherCodeDay) || code(v.weatherCodeFullDay) || code(v.weatherCode),
                maxC: v.temperatureMax, minC: v.temperatureMin, rain: number(v.precipitationProbability),
                sunrise: instant(v.sunriseTime), sunset: instant(v.sunsetTime),
            };
            if (day.date >= today && day.code !== null && Number.isFinite(day.maxC) && Number.isFinite(day.minC))
                byDate.set(day.date, day);
        }
        out.days = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
        if (!out.days.length) throw new Error("resposta sem a previsão por dia");
    }
    return out;
}

// Categoria da US EPA a partir do índice (AQI) americano.
function epa(aqi) {
    if (!Number.isFinite(aqi)) return null;
    return { epa: aqi <= 50 ? 1 : aqi <= 100 ? 2 : aqi <= 150 ? 3 : aqi <= 200 ? 4 : aqi <= 300 ? 5 : 6 };
}

// Índice 0 a 5 da Tomorrow.io (nenhum, muito baixo, baixo, médio, alto, muito alto). Não são grãos nem o UPI:
// só o nível segue adiante, sem o número.
function pollen(values) {
    const known = POLLEN.map((k) => values[k]).filter(Number.isFinite);
    if (!known.length) return null;
    const max = Math.max(...known);
    return { level: max >= 5 ? "veryHigh" : max >= 4 ? "high" : max >= 3 ? "moderate" : "low", value: null, unit: "upi" };
}

async function environment(kinds, ctx, get) {
    const fields = [...(kinds.includes("air") ? ["epaIndex"] : []), ...(kinds.includes("pollen") ? POLLEN : [])];
    const { step, warnings } = await timelines(`fields=${fields.join(",")}&timesteps=current`, ctx, get);
    const current = step("current")[0];
    const values = (current && current.values) || {};
    // Campo pedido que não volta (nem como null) não é "sem medição": a camada é paga.
    if (fields.every((k) => values[k] === undefined) && !warnings.some((w) => /location/i.test(w.type || "")))
        throw Object.assign(new Error("o plano da chave não inclui ar e pólen"), { problem: "plan" });
    const out = {};
    if (kinds.includes("air")) out.air = epa(values.epaIndex);
    if (kinds.includes("pollen")) out.pollen = pollen(values);
    return out;
}

function alert(event, ctx) {
    const v = event.eventValues || {};
    const severity = String(event.severity || "").toLowerCase();
    return {
        event: v.title || event.title || (ctx.lang === "pt" ? "Aviso meteorológico" : "Weather alert"), danger: "",
        level: severity === "extreme" ? "red" : severity === "severe" ? "orange" : "yellow",
        start: instant(event.startTime), end: instant(event.endTime),
        text: [v.description, v.instruction].filter((t) => typeof t === "string" && t).join("\n\n"), url: "",
    };
}

async function alerts(ctx, get) {
    const body = await get(`${BASE}/events?location=${ctx.lat},${ctx.lon}&${INSIGHTS.map((i) => `insights=${i}`).join("&")}`,
        { headers: headers(ctx) });
    const list = body && body.data && body.data.events;
    if (!Array.isArray(list)) throw new Error("resposta sem a lista de avisos");
    const unique = new Map();
    for (const event of list) {
        const a = alert(event, ctx);
        if (a.end === null || a.end > ctx.now) unique.set(`${a.event}|${a.start}|${a.end}`, a);
    }
    return { alerts: [...unique.values()] };
}

function fetch(kinds, ctx, get) {
    if (kinds.includes("alerts")) return alerts(ctx, get);
    if (kinds.includes("air") || kinds.includes("pollen")) return environment(kinds, ctx, get);
    return weather(kinds, ctx, get);
}

// Erros em {"code": 401001, "type": "…", "message": "…"}: https://docs.tomorrow.io/reference/api-errors
function problem(status, body) {
    const id = Number(body && body.code);
    if (id === 401001) return "badKey";
    if (id === 402001 || id === 403002 || id === 429001) return "quota";     // fichas, limite do recurso, taxa
    if (id === 403001 || id === 403003) return "plan";
    if (status === 400 && /location|latitude|longitude/i.test((body && body.message) || "")) return "badLocation";
    return null;
}

module.exports = { fetch, problem };
