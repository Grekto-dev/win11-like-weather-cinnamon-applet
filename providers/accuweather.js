// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// AccuWeather Core Weather API: https://developer.accuweather.com/core-weather e /documentation

const HOST = "https://dataservice.accuweather.com";
// Os termos de uso permitem guardar dados da API por no máximo duas semanas.
const PLACE_MS = 14 * 24 * 3600000;

// Ícones 1–44 (/documentation/weather-icons) nos códigos comuns. 9, 10, 27 e 28 não existem.
const CODES = {
    1: 1000, 2: 1000, 3: 1003, 4: 1003, 5: 1003, 6: 1006, 7: 1006, 8: 1009, 11: 1135,
    12: 1240, 13: 1240, 14: 1240, 15: 1276, 16: 1273, 17: 1273, 18: 1189,
    19: 1213, 20: 1255, 21: 1255, 22: 1219, 23: 1219, 24: 1237, 25: 1237, 26: 1198, 29: 1204,
    30: 1000, 31: 1000, 32: 1003,      // calor, frio e vento não dizem como está o céu
    33: 1000, 34: 1000, 35: 1003, 36: 1003, 37: 1003, 38: 1006, 39: 1240, 40: 1240, 41: 1273, 42: 1273,
    43: 1255, 44: 1219,
};
// Segundo o FAQ, ar e pólen só existem nos EUA e na Europa (países da região EUR em
// /documentation/regions-and-countries, mais Porto Rico, Rússia e Islândia).
const COVERED = ("US PR AL AD AT BY BE BA BG HR CY CZ DK EE FO FI FR DE GI GR GG HU IE IM IT JE XK LV LI LT LU " +
    "MK MT MD MC ME NL NO PL PT RO SM RS SK SI ES SJ SE CH UA GB VA RU IS").split(" ");

// Chave de local por coordenada: cada consulta é cobrada, então ela é pedida uma vez e fica só na memória.
const places = new Map();

const number = (v) => (Number.isFinite(v) ? v : null);
const metric = (v) => number(v && v.Metric && v.Metric.Value);
const value = (v) => number(v && v.Value);
const millis = (seconds) => (Number.isFinite(seconds) ? seconds * 1000 : null);
const code = (icon) => CODES[icon] || 1006;

// A chave vai no cabeçalho, nunca no endereço.
function request(ctx, get, path) {
    return get(`${HOST}${path}`, { headers: { Authorization: `Bearer ${ctx.keys.key}` } });
}

function language(ctx) {
    if (ctx.lang !== "pt") return "en-us";
    return ctx.country === "PT" ? "pt-pt" : "pt-br";
}

function place(ctx, get) {
    const id = `${ctx.lat},${ctx.lon}`;
    const known = places.get(id);
    if (known && ctx.now - known.at < PLACE_MS) return known.promise;
    // Guarda a promessa, para os grupos pedidos ao mesmo tempo não pagarem a mesma consulta.
    const promise = request(ctx, get, `/locations/v1/cities/geoposition/search?q=${ctx.lat},${ctx.lon}`).then((body) => {
        if (!body || !body.Key) throw new Error("AccuWeather: nenhum local para estas coordenadas");
        return { key: encodeURIComponent(body.Key), country: (body.Country && body.Country.ID) || ctx.country };
    });
    places.set(id, { at: ctx.now, promise });
    promise.catch(() => places.delete(id));
    return promise;
}

// Diferença para o UTC escrita no fim das datas ISO 8601 da API.
function offsetOf(text) {
    const found = /([+-])(\d\d):(\d\d)$/.exec(text || "");
    if (!found) return null;
    return (found[1] === "-" ? -1 : 1) * (Number(found[2]) * 60 + Number(found[3])) * 60000;
}

function withOffset(out, text) {
    const offset = offsetOf(text);
    if (offset !== null) out.offset = offset;
    return out;
}

async function now(ctx, get) {
    const { key } = await place(ctx, get);
    const body = await request(ctx, get, `/currentconditions/v1/${key}?language=${language(ctx)}&details=true`);
    const c = Array.isArray(body) ? body[0] : null;
    if (!c || !Number.isFinite(c.EpochTime) || metric(c.Temperature) === null)
        throw new Error("AccuWeather: resposta sem as condições atuais");
    const wind = c.Wind || {};
    return withOffset({ now: {
        time: c.EpochTime * 1000, tempC: metric(c.Temperature), feelsC: metric(c.RealFeelTemperature),
        code: code(c.WeatherIcon), isDay: typeof c.IsDayTime === "boolean" ? c.IsDayTime : ctx.isDay(c.EpochTime * 1000),
        text: c.WeatherText || null, windKph: metric(wind.Speed),
        windDeg: number(wind.Direction && wind.Direction.Degrees), humidity: number(c.RelativeHumidity),
        visibilityKm: metric(c.Visibility), uv: number(c.UVIndexFloat) === null ? number(c.UVIndex) : c.UVIndexFloat,
    } }, c.LocalObservationDateTime);
}

async function hours(ctx, get) {
    const { key } = await place(ctx, get);
    const body = await request(ctx, get,
        `/forecasts/v1/hourly/12hour/${key}?language=${language(ctx)}&details=true&metric=true`);
    const list = (Array.isArray(body) ? body : []).map((h) => ({
        time: millis(h.EpochDateTime), tempC: value(h.Temperature), code: code(h.WeatherIcon),
        isDay: typeof h.IsDaylight === "boolean" ? h.IsDaylight : ctx.isDay(millis(h.EpochDateTime)),
        rain: number(h.PrecipitationProbability),
    })).filter((h) => h.time !== null && h.tempC !== null && h.time > ctx.now - 3600000)
        .sort((a, b) => a.time - b.time);
    if (!list.length) throw new Error("AccuWeather: resposta sem a previsão por hora");
    return withOffset({ hours: list }, body[0].DateTime);
}

function day(d) {
    const temperature = d.Temperature || {};
    const chances = [d.Day, d.Night].map((half) => half && half.PrecipitationProbability).filter(Number.isFinite);
    const sun = d.Sun || {};
    return {
        date: d.Date.slice(0, 10), code: code(d.Day && d.Day.Icon),
        maxC: value(temperature.Maximum), minC: value(temperature.Minimum),
        rain: chances.length ? Math.max(...chances) : null,
        sunrise: millis(sun.EpochRise), sunset: millis(sun.EpochSet),
    };
}

// AirAndPollen traz a categoria de 1 (boa) a 6 (perigosa) de cada item.
const graded = (item) => Number.isInteger(item.CategoryValue) && item.CategoryValue >= 1 && item.CategoryValue <= 6;

function air(items) {
    const found = items.find((i) => /air ?quality/i.test(i.Name) && graded(i));
    return found ? { epa: found.CategoryValue } : null;
}

function pollen(items) {
    const worst = items.filter((i) => /grass|tree|ragweed|weed/i.test(i.Name) && graded(i))
        .sort((a, b) => b.CategoryValue - a.CategoryValue || (b.Value || 0) - (a.Value || 0))[0];
    if (!worst) return null;
    const level = ["low", "moderate", "high", "veryHigh"][Math.min(worst.CategoryValue, 4) - 1];
    return { level, value: number(worst.Value), unit: "grains" };
}

// Dias, ar e pólen saem da mesma resposta.
async function daily(kinds, ctx, get) {
    const { key, country } = await place(ctx, get);
    const covered = !country || COVERED.includes(country);
    const out = {};
    if (kinds.includes("air")) out.air = null;
    if (kinds.includes("pollen")) out.pollen = null;
    if (!covered && !kinds.includes("days")) return out;       // nada a consultar
    const body = await request(ctx, get,
        `/forecasts/v1/daily/5day/${key}?language=${language(ctx)}&details=true&metric=true`);
    const list = body && body.DailyForecasts;
    if (!Array.isArray(list) || !list.length || !list.every((d) => d && typeof d.Date === "string"))
        throw new Error("AccuWeather: resposta sem a previsão diária");
    const offset = offsetOf(list[0].Date);
    const today = new Date(ctx.now + (offset === null ? ctx.offset : offset)).toISOString().slice(0, 10);
    if (kinds.includes("days")) {
        out.days = list.map(day).filter((d) => d.date >= today && d.maxC !== null && d.minC !== null)
            .sort((a, b) => (a.date < b.date ? -1 : 1));
        if (!out.days.length) throw new Error("AccuWeather: previsão diária sem os próximos dias");
    }
    const current = list.find((d) => d.Date.slice(0, 10) === today);
    const items = covered && current && Array.isArray(current.AirAndPollen) ? current.AirAndPollen : [];
    if (kinds.includes("air")) out.air = air(items);
    if (kinds.includes("pollen")) out.pollen = pollen(items);
    return withOffset(out, list[0].Date);
}

// A documentação não lista os valores de AlarmLevel e Level: reconhece cores e severidades CAP; o resto é amarelo.
function severity(alert) {
    const text = `${alert.AlarmLevel || ""} ${alert.Level || ""}`.toLowerCase();
    if (/\b(red|extreme)\b/.test(text)) return "red";
    return /\b(orange|severe)\b/.test(text) ? "orange" : "yellow";
}

function secure(url) {
    const full = String(url || "").replace(/^http:\/\/((www|m)\.accuweather\.com\/)/i, "https://$1");
    return full.startsWith("https://") ? full : "";
}

function alert(a, ctx) {
    const areas = Array.isArray(a.Area) ? a.Area : [];
    const active = areas.filter((x) => !/^(cancel|expire)$/i.test((x.LastAction && x.LastAction.English) || ""));
    if (areas.length && !active.length) return null;
    const starts = active.map((x) => x.EpochStartTime).filter(Number.isFinite);
    const ends = active.map((x) => x.EpochEndTime).filter(Number.isFinite);
    const end = ends.length ? Math.max(...ends) * 1000 : null;
    if (end !== null && end <= ctx.now) return null;
    const description = a.Description || {};
    const texts = active.map((x) => x.Text || x.Summary).filter(Boolean);
    const source = a.Source ? `${ctx.lang === "pt" ? "Fonte" : "Source"}: ${a.Source}` : "";
    // O aviso legal (Disclaimer) precisa aparecer junto com o alerta.
    const text = [...new Set(texts.length ? texts : [a.Text]), a.Disclaimer, source].filter(Boolean).join("\n\n");
    return {
        event: description.Localized || description.English || a.Type || a.Category ||
            (ctx.lang === "pt" ? "Aviso" : "Alert"),
        danger: "", level: severity(a), start: starts.length ? Math.min(...starts) * 1000 : null, end, text,
        url: secure(a.Link || a.MobileLink),
    };
}

async function alerts(ctx, get) {
    const { key } = await place(ctx, get);
    const body = await request(ctx, get, `/alerts/v1/${key}?language=${language(ctx)}&details=true`);
    if (!Array.isArray(body)) throw new Error("AccuWeather: resposta sem a lista de avisos");
    // Priority 1 é o aviso mais importante.
    const sorted = [...body].sort((a, b) => (a.Priority || Infinity) - (b.Priority || Infinity) || 0);
    return { alerts: sorted.map((a) => alert(a, ctx)).filter(Boolean) };
}

function fetch(kinds, ctx, get) {
    if (kinds.includes("now")) return now(ctx, get);
    if (kinds.includes("hours")) return hours(ctx, get);
    if (kinds.includes("alerts")) return alerts(ctx, get);
    return daily(kinds, ctx, get);
}

// 401, 403 e 429 seguem a regra geral (chave, plano e limite); falta só o local recusado.
function problem(status, body) {
    const path = body ? `${body.instance || ""} ${body.Reference || ""}` : "";
    return status === 400 && path.includes("/locations/") ? "badLocation" : null;
}

module.exports = { fetch, problem };
