// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// OpenWeather: https://openweathermap.org/api/current , /api/forecast5 , /api/air-pollution , /api/one-call-3
//
// Plano gratuito: tempo atual, previsão de 3 em 3 h por 5 dias e poluição do ar. Os avisos só existem no
// One Call, assinatura à parte (com cartão). Dados sob ODbL, com crédito obrigatório.

const HOUR = 3600000;
const HOST = "https://api.openweathermap.org";

// Códigos da OpenWeather (https://openweathermap.org/api/weather-conditions) nos códigos comuns.
const CODES = {
    200: 1273, 201: 1276, 202: 1276, 210: 1087, 211: 1087, 212: 1087, 221: 1087, 230: 1273, 231: 1273, 232: 1273,
    300: 1153, 301: 1153, 302: 1183, 310: 1183, 311: 1183, 312: 1189, 313: 1240, 314: 1243, 321: 1240,
    500: 1183, 501: 1189, 502: 1195, 503: 1195, 504: 1195, 511: 1201, 520: 1240, 521: 1243, 522: 1246, 531: 1240,
    600: 1213, 601: 1219, 602: 1225, 611: 1204, 612: 1249, 613: 1252, 615: 1204, 616: 1207, 620: 1255, 621: 1258,
    622: 1258,
    701: 1030, 711: 1030, 721: 1030, 731: 1030, 741: 1135, 751: 1030, 761: 1030, 762: 1030, 771: 1009, 781: 1009,
    800: 1000, 801: 1003, 802: 1003, 803: 1006, 804: 1009,
};

// Gravidade do grupo que molha (centena do código): trovoada, neve, chuva, garoa.
const WET = { 2: 4, 6: 3, 5: 2, 3: 1 };

// Categorias da US EPA: limite de cima das categorias 1 a 5 (acima do último, 6). Fonte: EPA, "Technical
// Assistance Document for the Reporting of Daily Air Quality", EPA-403/B-26-003 (maio de 2026), tabela 6:
// https://document.airnow.gov/technical-assistance-document-for-the-reporting-of-daily-air-quailty.pdf
// A API dá µg/m³; os gases são convertidos para ppm/ppb a 25 °C e 1 atm (40 CFR 50.3; 24,45 L/mol).
// A tabela é de médias (PM: 24 h; O₃ e CO: 8 h) e aqui entra a leitura atual: é uma estimativa.
const EPA = {
    pm2_5: { digits: 1, limits: [9.0, 35.4, 55.4, 125.4, 225.4] },
    pm10: { digits: 0, limits: [54, 154, 254, 354, 424] },
    // O₃ em ppm: até 0,105 a tabela de 8 h; acima, muito insalubre até 0,404 (tabela de 1 h).
    o3: { mass: 48.00, perUnit: 1000, digits: 3, limits: [0.054, 0.070, 0.085, 0.105, 0.404] },
    co: { mass: 28.01, perUnit: 1000, digits: 1, limits: [4.4, 9.4, 12.4, 15.4, 30.4] },
    // SO₂ de 1 h não passa da categoria 4: dali para cima o documento pede a média de 24 h.
    so2: { mass: 64.07, perUnit: 1, digits: 0, limits: [35, 75, 185, Infinity] },
    no2: { mass: 46.01, perUnit: 1, digits: 0, limits: [53, 100, 360, 649, 1249] },
};

const number = (v) => (Number.isFinite(v) ? v : null);
const instant = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null);
const first = (item) => (Array.isArray(item.weather) && item.weather[0]) || {};
const group = (item) => Math.floor(first(item).id / 100);
const rank = (item) => WET[group(item)] || 0;
const chance = (item) => (Number.isFinite(item.pop) ? Math.round(item.pop * 100) : null);
const volume = (item) => ((item.rain && item.rain["3h"]) || 0) + ((item.snow && item.snow["3h"]) || 0);
const hasTemp = (item) => Boolean(item && item.main && Number.isFinite(item.main.temp));

function url(ctx, path, extra = "") {
    return `${HOST}/${path}?lat=${ctx.lat}&lon=${ctx.lon}${extra}&appid=${encodeURIComponent(ctx.keys.key)}`;
}

function options(ctx) {
    return `&units=metric&lang=${ctx.lang === "pt" ? "pt_br" : "en"}`;
}

// Faixas de nebulosidade dos códigos 800 a 804.
function skyCode(cover) {
    if (!Number.isFinite(cover)) return 1009;
    return cover < 11 ? 1000 : cover < 51 ? 1003 : cover < 85 ? 1006 : 1009;
}

function code(item) {
    return CODES[first(item).id] || skyCode(item.clouds && item.clouds.all);
}

// "sys.pod" na previsão e o final do ícone ("10d", "10n") no tempo atual.
function isDay(item, time, ctx) {
    const mark = (item.sys && item.sys.pod) || String(first(item).icon || "").slice(-1);
    return mark === "d" ? true : mark === "n" ? false : ctx.isDay(time);
}

function now(body, ctx) {
    const main = body.main;
    const wind = body.wind || {};
    const time = instant(body.dt) || ctx.now;
    const text = String(first(body).description || "");
    return {
        time, tempC: main.temp, feelsC: number(main.feels_like), code: code(body), isDay: isDay(body, time, ctx),
        text: text ? text.charAt(0).toUpperCase() + text.slice(1) : null,
        windKph: Number.isFinite(wind.speed) ? Math.round(wind.speed * 36) / 10 : null,     // m/s → km/h
        windDeg: number(wind.deg), humidity: number(main.humidity), uv: null,
        visibilityKm: Number.isFinite(body.visibility) ? body.visibility / 1000 : null,
    };
}

function hours(list, ctx) {
    // O passo em andamento (começou há menos de 3 h) ainda conta.
    return list.filter((item) => item.dt * 1000 > ctx.now - 3 * HOUR).map((item) => ({
        time: item.dt * 1000, tempC: item.main.temp, code: code(item), isDay: isDay(item, item.dt * 1000, ctx),
        rain: chance(item),
    }));
}

// Mesma regra da fonte modelo: a chance de chuva decide se ela aparece; a nebulosidade média decide o céu.
function dayCode(items, rain) {
    const wet = items.filter(rank).sort((a, b) =>
        rank(b) - rank(a) || volume(b) - volume(a) || (b.pop || 0) - (a.pop || 0));
    if (wet.length) {
        const likely = rain === null ? 100 : rain;
        if (likely >= 50) return code(wet[0]);
        if (likely >= 30) return { 4: 1087, 3: 1066 }[rank(wet[0])] || 1063;
    }
    const hazy = items.filter((item) => group(item) === 7);
    if (hazy.length * 2 > items.length) return code(hazy[0]);
    const covers = items.map((item) => item.clouds && item.clouds.all).filter(Number.isFinite);
    return skyCode(covers.length ? covers.reduce((a, b) => a + b, 0) / covers.length : NaN);
}

// A API gratuita não tem previsão diária: os dias são montados com os passos de 3 h, pela data do local.
function days(list, current, offset, ctx) {
    const date = (ms) => new Date(ms + offset).toISOString().slice(0, 10);
    const today = date(ctx.now);
    const byDate = new Map([[today, []]]);
    for (const item of list) {
        const day = date(item.dt * 1000);
        if (day < today) continue;
        if (!byDate.has(day)) byDate.set(day, []);
        byDate.get(day).push(item);
    }
    const out = [];
    for (const [day, items] of byDate) {
        // O último dia costuma vir pela metade: sem a tarde, a máxima sairia errada.
        if (day !== today && items.length < 6) continue;
        // Hoje só restam os passos que faltam; a leitura atual entra na máxima e na mínima.
        const observed = day === today && date(current.dt * 1000) === today ? current : null;
        const temps = items.map((item) => item.main.temp).concat(observed ? [observed.main.temp] : []);
        if (!temps.length) continue;
        const pops = items.map(chance).filter((v) => v !== null);
        const rain = pops.length ? Math.max(...pops) : null;
        const sun = (key) => {
            const t = day === today ? instant(current.sys && current.sys[key]) : null;
            return t !== null && date(t) === today ? t : null;
        };
        out.push({
            date: day, code: dayCode(items.length ? items : [current], rain), maxC: Math.max(...temps),
            minC: Math.min(...temps), rain, sunrise: sun("sunrise"), sunset: sun("sunset"),
        });
    }
    return out;
}

async function weather(kinds, ctx, get) {
    const wantsCurrent = kinds.includes("now") || kinds.includes("days");
    const wantsForecast = kinds.includes("hours") || kinds.includes("days");
    const [current, forecast] = await Promise.all([
        wantsCurrent ? get(url(ctx, "data/2.5/weather", options(ctx))) : null,
        wantsForecast ? get(url(ctx, "data/2.5/forecast", options(ctx))) : null,
    ]);
    if (wantsCurrent && !hasTemp(current)) throw new Error("resposta sem o tempo atual");
    const list = forecast && Array.isArray(forecast.list) ? forecast.list.filter(hasTemp) : [];
    if (wantsForecast && !list.length) throw new Error("resposta sem previsão");

    const shift = forecast && forecast.city && Number.isFinite(forecast.city.timezone) ? forecast.city.timezone
        : current && current.timezone;
    const out = {};
    if (Number.isFinite(shift)) out.offset = shift * 1000;
    const offset = Number.isFinite(shift) ? shift * 1000 : ctx.offset;
    if (kinds.includes("now")) out.now = now(current, ctx);
    if (kinds.includes("hours")) out.hours = hours(list, ctx);
    if (kinds.includes("days")) out.days = days(list, current, offset, ctx);
    return out;
}

// Categoria da US EPA pelo pior poluente. O índice 1 a 5 da OpenWeather ("main.aqi") é outra escala.
function epa(components) {
    let worst = null;
    for (const [key, rule] of Object.entries(EPA)) {
        const raw = components && components[key];
        if (!Number.isFinite(raw) || raw < 0) continue;
        const value = rule.mass ? raw * 24.45 / rule.mass / rule.perUnit : raw;
        const scale = 10 ** rule.digits;
        const truncated = Math.floor(value * scale + 1e-9) / scale;
        const found = rule.limits.findIndex((limit) => truncated <= limit);
        const category = found < 0 ? 6 : found + 1;
        worst = Math.max(worst || 1, category);
    }
    return worst === null ? null : { epa: worst };
}

async function air(ctx, get) {
    const body = await get(url(ctx, "data/2.5/air_pollution"));
    if (!body || !Array.isArray(body.list)) throw new Error("resposta sem a qualidade do ar");
    return { air: epa(body.list[0] && body.list[0].components) };
}

// Sem avisos, a resposta vem sem a lista "alerts". A API não informa a severidade: todos ficam amarelos.
async function alerts(ctx, get) {
    let body;
    try {
        body = await get(url(ctx, "data/3.0/onecall", `&exclude=current,minutely,hourly,daily${options(ctx)}`));
    } catch (error) {
        // Aqui o 401 é a chave sem a assinatura One Call. A marca avisa problem() sem levar a URL adiante.
        if (error && error.status === 401)
            throw Object.assign(new Error("HTTP 401 no One Call"), { status: 401, body: { oneCall: true } });
        throw error;
    }
    if (!body || !Number.isFinite(body.timezone_offset) || (body.alerts && !Array.isArray(body.alerts)))
        throw new Error("resposta sem os avisos");
    const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
    const list = (body.alerts || []).filter((a) => a && clean(a.event)).map((a) => ({
        event: clean(a.event), danger: "", level: "yellow", start: instant(a.start), end: instant(a.end),
        text: clean(a.description), url: "",
    })).filter((a) => a.end === null || a.end > ctx.now);
    return { offset: body.timezone_offset * 1000, alerts: list };
}

function fetch(kinds, ctx, get) {
    if (kinds.includes("air")) return air(ctx, get);
    if (kinds.includes("alerts")) return alerts(ctx, get);
    return weather(kinds, ctx, get);
}

// 401: chave errada ou ainda não ativada (no One Call, assinatura que falta). 429: limite do plano.
// 404: não há dado para o pedido. 400: parâmetro inválido.
function problem(status, body) {
    if (status === 401) return body && body.oneCall ? "plan" : "badKey";
    if (status === 429) return "quota";
    if (status === 404) return "badLocation";
    const detail = `${(body && body.message) || ""} ${(body && body.parameters) || ""}`;
    return status === 400 && /\b(lat|lon|latitude|longitude)\b/i.test(detail) ? "badLocation" : null;
}

module.exports = { fetch, problem };
