// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Textos e ícones do painel e do popup, prontos para desenhar, a partir dos dados recebidos.
// Funções puras: quem desenha é applet.js (painel) e flyout.js (popup).

const { tr, conditionText, aqiLabel, pollenLabel, windDirection, weekday, inmetText } = require("./i18n");
const Format = require("./format");
const Forecast = require("./forecast");
const Alerts = require("./alerts");
const { getConditionIcon, getAlertIcon } = require("./weatherMap");

const HOURS = 7;
const DAYS = 7;
const MAX_ALERTS = 4;

const SOURCES = {
    weather: { name: "WeatherAPI.com", url: "https://www.weatherapi.com/" },
    openMeteo: { name: "Open-Meteo", url: "https://open-meteo.com/" },
    inmet: { name: "INMET", url: "https://portal.inmet.gov.br/" },
};

// s: o que o applet sabe neste momento.
//   state "ready" | "loading" | "offline"; problem, needsUser; lang, unit, use24h, now (ms)
//   place, weather, dataTime (Date), busy (consulta pedida pelo usuário em andamento)
//   days, daysFailed; pollen, pollenFailed
//   alerts (de Alerts.group), alertsNote (chave de texto ou null), inmet (o INMET atende este local)

function reason(s) {
    const problem = s.problem || "network";
    return tr(s.lang, "problem" + problem[0].toUpperCase() + problem.slice(1));
}

function dataClock(s) {
    return Format.dateClock(s.dataTime, s.use24h);
}

function alertTitle(s, alert) {
    return inmetText(s.lang, alert.event) || tr(s.lang, "alert");
}

function alertStatus(s, alert) {
    return [inmetText(s.lang, alert.danger), Alerts.periodsText(alert, s.now, s.use24h, s.lang)].filter(Boolean).join(" • ");
}

// Botão da barra: ícone, duas linhas, texto curto (barra lateral) e dica. "alert" é o que o botão mostra
// quando chega a vez do aviso em vigor mais grave; "change", o instante em que o texto deixa de valer.
function panel(s) {
    const empty = { first: "", alert: null, change: null };
    if (s.state === "loading")
        return { ...empty, icon: null, second: tr(s.lang, "loading"), short: "…", tip: tr(s.lang, "loading") };
    if (s.state !== "ready")
        return { ...empty, icon: "unavailable.svg", second: tr(s.lang, "offline"), short: "", tip: reason(s) };

    const cur = s.weather.current;
    const temp = Format.temperature(cur.temp_c, cur.temp_f, s.unit);
    const short = Format.temperature(cur.temp_c, cur.temp_f, s.unit, true);
    const sky = conditionText(s.lang, cur.condition.code, cur.is_day);
    const active = s.alerts.filter((a) => a.active);
    const tip = [[s.place, temp, sky].filter(Boolean).join(" • ")];
    for (const a of active) tip.push(`${alertTitle(s, a)} • ${alertStatus(s, a)}`);
    if (s.problem) tip.push(tr(s.lang, "staleSince", dataClock(s)));
    return {
        icon: getConditionIcon(cur.condition.code, cur.is_day), first: temp, second: sky, short, tip: tip.join("\n"),
        change: Alerts.nextChange(s.alerts, s.now),
        alert: active.length ? {
            icon: getAlertIcon(active[0].event, active[0].level), level: active[0].level, short,
            since: active[0].periods[0].start || 0,
            first: Format.excerpt(alertTitle(s, active[0]), 26), second: `${temp} • ${tr(s.lang, "inForce")}`,
        } : null,
    };
}

function now(s) {
    const cur = s.weather.current;
    const today = Forecast.today(s.weather, s.now);
    const lines = [tr(s.lang, "feelsLike", Format.temperature(cur.feelslike_c, cur.feelslike_f, s.unit))];
    if (today && today.day) {
        const deg = (key) => Format.temperature(today.day[`${key}_c`], today.day[`${key}_f`], s.unit, true);
        lines.push(tr(s.lang, "maxMin", deg("maxtemp"), deg("mintemp")));
    }
    return {
        icon: getConditionIcon(cur.condition.code, cur.is_day),
        temp: Format.number(s.unit === "F" ? cur.temp_f : cur.temp_c), unit: s.unit === "F" ? "°F" : "°C",
        sky: cur.condition.text || conditionText(s.lang, cur.condition.code, cur.is_day), lines,
    };
}

function details(s) {
    const t = (key, ...args) => tr(s.lang, key, ...args);
    const cur = s.weather.current;
    const today = Forecast.today(s.weather, s.now);
    const astro = (today && today.astro) || {};
    const from = windDirection(s.lang, cur.wind_dir);
    const epa = cur.air_quality ? cur.air_quality["us-epa-index"] : null;
    let pollen = "…";
    if (s.pollen) {
        const p = s.pollen.summary;
        pollen = p ? t("pollenValue", pollenLabel(s.lang, p.level), p.max) : t("pollenNoCoverage");
    } else if (s.pollenFailed) pollen = t("pollenError");
    return [
        ["insights/uv.svg", "uv", Format.decimal(cur.uv, s.lang)],
        ["insights/wind.svg", "wind", Format.speed(cur.wind_kph, cur.wind_mph, s.unit) + (from ? ` (${from})` : "")],
        ["insights/humidity.svg", "humidity", Format.percent(cur.humidity)],
        ["insights/visibility.svg", "visibility", Format.distance(cur.vis_km, cur.vis_miles, s.unit, s.lang)],
        ["insights/sunrise.svg", "sunrise", Format.apiClock(astro.sunrise, s.use24h)],
        ["insights/sunset.svg", "sunset", Format.apiClock(astro.sunset, s.use24h)],
        [epa >= 1 && epa <= 6 ? `air/aqi-${epa}.svg` : "unavailable.svg", "aqi", aqiLabel(s.lang, epa)],
        ["air/pollen.svg", "pollen", pollen],
    ].map(([icon, label, value]) => ({ icon, label: t(label), value }));
}

function popup(s) {
    const t = (key, ...args) => tr(s.lang, key, ...args);
    const ready = s.state === "ready";
    const out = {
        notice: null, title: s.place, now: null, hours: [], days: [], daysNote: null, details: [],
        alerts: s.alerts.slice(0, MAX_ALERTS).map((a) => ({
            key: a.key, level: a.level, icon: getAlertIcon(a.event, a.level), title: alertTitle(s, a),
            status: alertStatus(s, a), text: a.text, url: a.url, linkLabel: a.url ? t("openWarning") : "",
        })),
        alertsMore: s.alerts.length > MAX_ALERTS ? t("alertsMore", s.alerts.length - MAX_ALERTS) : null,
        alertsNote: s.alertsNote ? t(s.alertsNote) : null,
        updated: null, stale: false, sources: [],
    };
    if (ready) {
        out.now = now(s);
        out.hours = Forecast.nextHours(s.weather, s.now, HOURS).map((h) => ({
            label: Format.hourLabel(h.hour, s.use24h), temp: Format.temperature(h.tempC, h.tempF, s.unit, true),
            rain: Format.percent(h.rain),
        }));
        const days = Forecast.nextDays(s.weather, s.days, s.now, DAYS);
        out.days = days.map((d) => ({
            label: weekday(s.lang, d.date), icon: getConditionIcon(d.code, true), rain: Format.percent(d.rain),
            max: Format.temperature(d.maxC, d.maxF, s.unit, true), min: Format.temperature(d.minC, d.minF, s.unit, true),
        }));
        if (days.length < DAYS && s.daysFailed) out.daysNote = t("daysError");
        out.details = details(s);
        out.stale = Boolean(s.problem) && !s.busy;
        out.updated = s.busy ? t("loading") : t(s.problem ? "staleSince" : "updatedAt", dataClock(s));
        out.sources.push(SOURCES.weather, SOURCES.openMeteo);
    } else if (s.state === "loading") {
        out.notice = { icon: null, title: t("loading"), text: "", action: null, actionLabel: "" };
    } else {
        out.notice = {
            icon: "unavailable.svg", title: t("offline"), text: reason(s),
            action: s.needsUser ? "configure" : "refresh", actionLabel: t(s.needsUser ? "openSettings" : "retry"),
        };
    }
    if (s.inmet) out.sources.push(SOURCES.inmet);
    return out;
}

module.exports = { HOURS, DAYS, MAX_ALERTS, SOURCES, panel, popup };
