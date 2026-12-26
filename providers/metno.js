// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// MET Norway: https://api.met.no/weatherapi/locationforecast/2.0/documentation
//
// Termos (https://api.met.no/doc/TermsOfService): User-Agent com contato, no máximo 4 casas nas coordenadas e não
// repetir a mesma consulta antes do Expires (nem antes de 30 min nos países nórdicos ou 3 h no resto do mundo).
// O cache e o If-Modified-Since são do applet: aqui não há acesso aos cabeçalhos.

// "complete" e não "compact": só ele traz chance de chuva, UV e máximas/mínimas de 6 h.
const URL_BASE = "https://api.met.no/weatherapi/locationforecast/2.0/complete";
const HOUR = 3600000;
const HOURS = 24;
const DAYS = 8;

// Lista oficial (https://github.com/metno/weathericons/blob/main/weather/legend.csv), sem os sufixos.
// "lightssleet…" e "lightssnow…" têm o "s" a mais na própria API. Não há código de chuva com neve com
// trovoada: usa o de chuva com trovoada.
const SYMBOLS = {
    clearsky: 1000, fair: 1000, partlycloudy: 1003, cloudy: 1006, fog: 1135,
    lightrain: 1183, rain: 1189, heavyrain: 1195,
    lightrainshowers: 1240, rainshowers: 1243, heavyrainshowers: 1243,
    lightrainandthunder: 1273, rainandthunder: 1276, heavyrainandthunder: 1276,
    lightrainshowersandthunder: 1273, rainshowersandthunder: 1276, heavyrainshowersandthunder: 1276,
    lightsleet: 1204, sleet: 1207, heavysleet: 1207,
    lightsleetshowers: 1249, sleetshowers: 1252, heavysleetshowers: 1252,
    lightsleetandthunder: 1273, sleetandthunder: 1276, heavysleetandthunder: 1276,
    lightssleetshowersandthunder: 1273, sleetshowersandthunder: 1276, heavysleetshowersandthunder: 1276,
    lightsnow: 1213, snow: 1219, heavysnow: 1225,
    lightsnowshowers: 1255, snowshowers: 1258, heavysnowshowers: 1258,
    lightsnowandthunder: 1279, snowandthunder: 1282, heavysnowandthunder: 1282,
    lightssnowshowersandthunder: 1279, snowshowersandthunder: 1282, heavysnowshowersandthunder: 1282,
};
const THUNDER = [1273, 1276, 1279, 1282];
const SNOW = [1213, 1219, 1225, 1255, 1258];
const SLEET = [1204, 1207, 1249, 1252];

const number = (v) => (Number.isFinite(v) ? v : null);
const details = (part) => (part && part.details) || {};
const symbolOf = (part) => (part && part.summary && part.summary.symbol_code) || "";
const known = (symbol) => SYMBOLS[symbol.replace(/_(day|night|polartwilight)$/, "")];

// Os termos pedem para cortar (não arredondar) as coordenadas em 4 casas.
const coordinate = (v) => Math.trunc(v * 10000) / 10000;

function sky(cloud) {
    if (!Number.isFinite(cloud)) return null;
    return cloud < 15 ? 1000 : cloud < 55 ? 1003 : cloud < 88 ? 1006 : 1009;
}

// Sem sufixo (céu encoberto, chuva contínua…) ou no crepúsculo polar, quem responde é a posição do sol.
function daylight(symbol, time, ctx) {
    if (/_day$/.test(symbol)) return true;
    if (/_night$/.test(symbol)) return false;
    return ctx.isDay(time);
}

function read(step) {
    const data = (step && step.data) || {};
    return { time: Date.parse(step && step.time), at: details(data.instant), one: data.next_1_hours,
        six: data.next_6_hours, twelve: data.next_12_hours };
}

function now(steps, ctx) {
    const past = steps.filter((s) => s.time <= ctx.now);
    const s = past.length ? past[past.length - 1] : steps[0];
    if (ctx.now - s.time > 6 * HOUR) throw new Error("resposta só com previsão vencida");
    const symbol = symbolOf(s.one) || symbolOf(s.six) || symbolOf(s.twelve);
    const wind = s.at.wind_speed;
    return {
        time: s.time, tempC: s.at.air_temperature, feelsC: number(s.at.apparent_air_temperature),
        code: known(symbol) || sky(s.at.cloud_area_fraction) || 1009, isDay: daylight(symbol, s.time, ctx), text: null,
        windKph: Number.isFinite(wind) ? Math.round(wind * 36) / 10 : null, windDeg: number(s.at.wind_from_direction),
        humidity: number(s.at.relative_humidity), visibilityKm: null, uv: number(s.at.ultraviolet_index_clear_sky),
    };
}

// Só os passos de 1 h: depois deles a série passa a ser de 6 em 6 h.
function hours(steps, ctx) {
    const list = steps.filter((s) => symbolOf(s.one) && s.time > ctx.now - HOUR).slice(0, HOURS).map((s) => {
        const symbol = symbolOf(s.one);
        return {
            time: s.time, tempC: s.at.air_temperature, code: known(symbol) || sky(s.at.cloud_area_fraction) || 1009,
            isDay: daylight(symbol, s.time, ctx), rain: number(details(s.one).probability_of_precipitation),
        };
    });
    if (!list.length) throw new Error("resposta sem previsão por hora");
    return list;
}

// Tempo do dia: chuva (ou neve) de 3 h ou mais vence, pelo tipo que dura mais; menos que isso é "isolada";
// sem nada, a nebulosidade média (ou a neblina, se ocupar metade do dia).
function dayCode(day) {
    const wet = [...day.wet].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const total = wet.reduce((sum, [, length]) => sum + length, 0);
    if (total >= 3) return wet[0][0];
    if (total > 0) {
        const has = (codes) => wet.some(([code]) => codes.includes(code));
        return has(THUNDER) ? 1087 : has(SNOW) ? 1066 : has(SLEET) ? 1069 : 1063;
    }
    if (day.fog && day.fog * 2 >= day.length) return 1135;
    return sky(day.cloudLength ? day.cloud / day.cloudLength : null) || 1009;
}

// A API não tem resumo diário: os dias do local são montados a partir da série.
function days(steps, ctx) {
    const dateOf = (t) => new Date(t + ctx.offset).toISOString().slice(0, 10);
    const byDate = new Map();
    const dayOf = (t) => {
        const date = dateOf(t);
        if (!byDate.has(date))
            byDate.set(date, { date, temps: [], rain: [], length: 0, cloud: 0, cloudLength: 0, fog: 0, wet: new Map() });
        return byDate.get(date);
    };
    const chance = (day, part) => {
        const value = details(part).probability_of_precipitation;
        if (Number.isFinite(value)) day.rain.push(value);
    };
    let covered = -Infinity;
    for (const s of steps) {
        const own = dayOf(s.time);
        own.temps.push(s.at.air_temperature);
        // Máxima, mínima e chance de 6 h só valem para um dia se o período couber inteiro nele.
        if (s.six && dateOf(s.time) === dateOf(s.time + 6 * HOUR - 1)) {
            const d = details(s.six);
            own.temps.push(...[d.air_temperature_max, d.air_temperature_min].filter(Number.isFinite));
            chance(own, s.six);
        }
        // Períodos sem sobreposição, para o tempo do dia; o que cruza a meia-noite fica no dia do seu meio.
        const part = s.one || s.six;
        const length = s.one ? 1 : 6;
        if (!part || s.time < covered) continue;
        covered = s.time + length * HOUR;
        const day = dayOf(s.time + length * HOUR / 2);
        day.length += length;
        if (s.one) chance(day, s.one);
        // A nebulosidade é do instante, não do período: conta no dia dele.
        const cloud = s.at.cloud_area_fraction;
        if (Number.isFinite(cloud)) {
            own.cloud += cloud * length;
            own.cloudLength += length;
        }
        const code = known(symbolOf(part));
        if (code === 1135) day.fog += length;
        else if (code >= 1063) day.wet.set(code, (day.wet.get(code) || 0) + length);
    }
    const today = dateOf(ctx.now);
    // Um dia futuro pela metade (o fim da série) daria máxima e mínima falsas.
    return [...byDate.values()]
        .filter((d) => d.temps.length && (d.date === today || (d.date > today && d.length >= 18)))
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .slice(0, DAYS)
        .map((d) => ({
            date: d.date, code: dayCode(d), maxC: Math.max(...d.temps), minC: Math.min(...d.temps),
            rain: d.rain.length ? Math.max(...d.rain) : null, sunrise: null, sunset: null,
        }));
}

async function fetch(kinds, ctx, get) {
    const body = await get(`${URL_BASE}?lat=${coordinate(ctx.lat)}&lon=${coordinate(ctx.lon)}`);
    const series = body && body.properties && body.properties.timeseries;
    if (!Array.isArray(series)) throw new Error("resposta sem previsão");
    const steps = series.map(read).filter((s) => Number.isFinite(s.time) && Number.isFinite(s.at.air_temperature));
    if (!steps.length) throw new Error("resposta sem previsão");
    const out = {};
    if (kinds.includes("now")) out.now = now(steps, ctx);
    if (kinds.includes("hours")) out.hours = hours(steps, ctx);
    if (kinds.includes("days")) out.days = days(steps, ctx);
    return out;
}

// 403: User-Agent recusado ou bloqueio (não é o plano de ninguém). 422: local sem cobertura. 429 (excesso de
// consultas) segue a regra geral.
function problem(status) {
    return status === 422 ? "badLocation" : status === 403 ? "server" : null;
}

module.exports = { fetch, problem };
