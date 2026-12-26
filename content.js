// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Textos e ícones do painel e do popup, prontos para desenhar, a partir dos dados recebidos.
// Funções puras: quem desenha é applet.js (painel) e flyout.js (popup).

const { tr, conditionText, aqiLabel, pollenLabel, windDirection, weekday, inmetText } = require("./i18n");
const Format = require("./format");
const Alerts = require("./alerts");
const { getConditionIcon, getAlertIcon } = require("./weatherMap");

const HOURS = 7;
const DAYS = 7;
const MAX_ALERTS = 4;
const HOUR = 3600000;
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const KM_PER_MILE = 1.609344;

// s: o que o applet sabe neste momento.
//   lang, unit, use24h, now (ms), place (nome), offset (ms: relógio do local - UTC)
//   data {now, hours, days, air, pollen}, from {dado: fonte}, at {dado: ms}, stale {dado}, pending {dado}
//   failures [{kind, provider, problem, replaced}], cards {id: ficha}, logos {id: {light, dark, width, height}}
//   filled (fonte que completou os dias), fillFailed (fonte que devia completar e falhou)
//   sun {sunrise, sunset} de hoje (ms|null)
//   alerts (de Alerts.group), alertsFrom (fonte ou null), placeNote (chave de texto ou null), busy

const celsiusToF = (c) => (Number.isFinite(c) ? c * 9 / 5 + 32 : null);
const miles = (km) => (Number.isFinite(km) ? km / KM_PER_MILE : null);

function temperature(s, c, short) {
    return Format.temperature(Number.isFinite(c) ? c : null, celsiusToF(c), s.unit, short);
}

function compass(degrees) {
    return Number.isFinite(degrees) ? COMPASS[Math.round(degrees / 22.5) % 16] : "";
}

function name(s, id) {
    return s.cards[id] ? s.cards[id].name : id;
}

// "OpenWeather recusou a chave. …"
function reason(s, failure) {
    const problem = failure.problem || "server";
    return tr(s.lang, "problem" + problem[0].toUpperCase() + problem.slice(1), name(s, failure.provider));
}

// Por que não há o tempo de agora: a falha da fonte escolhida.
function mainFailure(s) {
    return s.failures.find((f) => f.kind === "now") || { provider: s.from.now || "openmeteo", problem: "network" };
}

function state(s) {
    return s.data.now ? "ready" : s.pending.now ? "loading" : "offline";
}

function dataClock(s) {
    return Format.dateClock(new Date(s.data.now.time || s.at.now), s.use24h);
}

function localDate(s, t = s.now) {
    return new Date(t + s.offset).toISOString().slice(0, 10);
}

function today(s) {
    const date = localDate(s);
    return (s.data.days || []).find((d) => d.date === date) || null;
}

function sky(s) {
    const cur = s.data.now;
    return cur.text || conditionText(s.lang, cur.code, cur.isDay);
}

// Só o texto do INMET é traduzido: o das outras fontes vai como veio.
const official = (s, text) => (s.alertsFrom === "inmet" ? inmetText(s.lang, text) : text);

function alertTitle(s, alert) {
    return official(s, alert.event) || tr(s.lang, "alert");
}

function alertStatus(s, alert) {
    return [official(s, alert.danger), Alerts.periodsText(alert, s.now, s.use24h, s.lang)].filter(Boolean).join(" • ");
}

// Botão da barra: ícone, duas linhas, texto curto (barra lateral) e dica. "alert" é o que o botão mostra
// quando chega a vez do aviso em vigor mais grave; "change", o instante em que o texto deixa de valer.
function panel(s) {
    const empty = { first: "", alert: null, change: null };
    const current = state(s);
    if (current === "loading")
        return { ...empty, icon: null, second: tr(s.lang, "loading"), short: "…", tip: tr(s.lang, "loading") };
    if (current !== "ready")
        return { ...empty, icon: "unavailable.svg", second: tr(s.lang, "offline"), short: "", tip: reason(s, mainFailure(s)) };

    const cur = s.data.now;
    const temp = temperature(s, cur.tempC);
    const short = temperature(s, cur.tempC, true);
    // O botão é estreito: texto curto do applet, não a descrição da fonte.
    const text = conditionText(s.lang, cur.code, cur.isDay);
    const active = s.alerts.filter((a) => a.active);
    const tip = [[s.place, temp, text].filter(Boolean).join(" • ")];
    for (const a of active) tip.push(`${alertTitle(s, a)} • ${alertStatus(s, a)}`);
    if (s.stale.now) tip.push(tr(s.lang, "staleSince", dataClock(s)));
    for (const f of s.failures.filter((x) => x.kind === "now" && x.replaced)) tip.push(reason(s, f));
    const source = s.cards[s.from.now];
    if (source && source.exclusive) tip.push(source.credit);      // o crédito também aparece sem abrir o popup
    return {
        icon: getConditionIcon(cur.code, cur.isDay), first: temp, second: text, short, tip: tip.join("\n"),
        change: Alerts.nextChange(s.alerts, s.now),
        alert: active.length ? {
            icon: getAlertIcon(active[0].event, active[0].level), level: active[0].level, short,
            since: active[0].periods[0].start || 0,
            first: Format.excerpt(alertTitle(s, active[0]), 26), second: `${temp} • ${tr(s.lang, "inForce")}`,
        } : null,
    };
}

function nowBlock(s) {
    const cur = s.data.now;
    const day = today(s);
    const lines = [tr(s.lang, "feelsLike", temperature(s, cur.feelsC))];
    if (day) lines.push(tr(s.lang, "maxMin", temperature(s, day.maxC, true), temperature(s, day.minC, true)));
    return {
        icon: getConditionIcon(cur.code, cur.isDay),
        temp: Format.number(s.unit === "F" ? celsiusToF(cur.tempC) : cur.tempC), unit: s.unit === "F" ? "°F" : "°C",
        sky: sky(s), lines,
    };
}

function details(s) {
    const t = (key, ...args) => tr(s.lang, key, ...args);
    const cur = s.data.now;
    const from = windDirection(s.lang, compass(cur.windDeg));
    const epa = s.data.air ? s.data.air.epa : null;
    let pollen = "…";
    if (s.data.pollen) {
        const p = s.data.pollen;
        const label = pollenLabel(s.lang, p.level);
        pollen = p.unit === "grains" && p.value !== null ? t("pollenValue", label, p.value) : label;
    } else if (s.data.pollen === null) pollen = t("pollenNoCoverage");
    else if (!s.pending.pollen) pollen = t("pollenError");
    // O nascer e o pôr do sol no relógio do local, mesmo que o computador esteja em outro fuso.
    const local = (time) => {
        if (!time) return "—";
        const d = new Date(time + s.offset);
        return Format.clock(d.getUTCHours(), d.getUTCMinutes(), s.use24h);
    };
    return [
        ["insights/uv.svg", "uv", Format.decimal(cur.uv, s.lang)],
        ["insights/wind.svg", "wind", Format.speed(cur.windKph, miles(cur.windKph), s.unit) + (from ? ` (${from})` : "")],
        ["insights/humidity.svg", "humidity", Format.percent(cur.humidity)],
        ["insights/visibility.svg", "visibility", Format.distance(cur.visibilityKm, miles(cur.visibilityKm), s.unit, s.lang)],
        ["insights/sunrise.svg", "sunrise", local(s.sun.sunrise)],
        ["insights/sunset.svg", "sunset", local(s.sun.sunset)],
        [epa >= 1 && epa <= 6 ? `air/aqi-${epa}.svg` : "unavailable.svg", "aqi", s.pending.air ? "…" : aqiLabel(s.lang, epa)],
        ["air/pollen.svg", "pollen", pollen],
    ].map(([icon, label, value]) => ({ icon, label: t(label), value }));
}

// O que falhou e de onde vem o que está no lugar. Falhas iguais da mesma fonte saem numa frase só.
function notes(s) {
    const groups = new Map();
    for (const f of s.failures) {
        const alerts = f.kind === "alerts";
        const key = [f.provider, f.problem, f.replaced, alerts].join("|");
        if (!groups.has(key)) groups.set(key, { ...f, alerts, kinds: [] });
        groups.get(key).kinds.push(f.kind);
    }
    const out = [];
    for (const g of groups.values()) {
        const parts = [reason(s, g)];
        if (g.alerts) parts.push(tr(s.lang, "alertsMissing"));
        else if (g.replaced) {
            const kinds = g.kinds.map((k) => tr(s.lang, "kind" + k[0].toUpperCase() + k.slice(1))).join(", ");
            parts.push(tr(s.lang, "showingReserve", name(s, "openmeteo"), kinds));
        }
        out.push(parts.join(" "));
    }
    if (s.placeNote) out.push(tr(s.lang, s.placeNote));
    return out;
}

// Créditos, com link, de quem forneceu o que está na tela, no formato que os termos de cada fonte pedem.
function sources(s) {
    const ids = [...Object.values(s.from), s.filled, s.alertsFrom].filter(Boolean);
    return [...new Set(ids)].filter((id) => s.cards[id]).map((id) => {
        const card = s.cards[id];
        return {
            name: card.credit, url: card.site, links: card.links || [], logo: (s.logos && s.logos[id]) || null,
            legal: card.legal ? card.legal[s.lang] || card.legal.en : null,
        };
    });
}

function popup(s) {
    const t = (key, ...args) => tr(s.lang, key, ...args);
    const current = state(s);
    const out = {
        notice: null, title: s.place, now: null, hours: [], days: [], daysNote: null, details: [],
        alerts: s.alerts.slice(0, MAX_ALERTS).map((a) => ({
            key: a.key, level: a.level, icon: getAlertIcon(a.event, a.level), title: alertTitle(s, a),
            status: alertStatus(s, a), text: a.text, url: a.url, linkLabel: a.url ? t("openWarning") : "",
        })),
        alertsMore: s.alerts.length > MAX_ALERTS ? t("alertsMore", s.alerts.length - MAX_ALERTS) : null,
        notes: current === "loading" ? [] : notes(s),
        updated: null, stale: false, sources: sources(s),
    };
    if (current === "ready") {
        out.now = nowBlock(s);
        out.hours = (s.data.hours || []).filter((h) => h.time > s.now - HOUR).slice(0, HOURS).map((h) => ({
            label: Format.hourLabel(new Date(h.time + s.offset).getUTCHours(), s.use24h),
            temp: temperature(s, h.tempC, true), rain: Format.percent(h.rain),
        }));
        const date = localDate(s);
        const days = (s.data.days || []).filter((d) => d.date > date).slice(0, DAYS);
        out.days = days.map((d) => ({
            label: weekday(s.lang, d.date), icon: getConditionIcon(d.code, true), rain: Format.percent(d.rain),
            max: temperature(s, d.maxC, true), min: temperature(s, d.minC, true),
        }));
        // Só falta dia quando a fonte escolhida dá poucos e a reserva não respondeu.
        if (days.length && days.length < DAYS && s.fillFailed) out.daysNote = t("daysError", name(s, s.fillFailed));
        out.details = details(s);
        out.stale = Boolean(s.stale.now) && !s.busy;
        out.updated = s.busy ? t("loading") : t(s.stale.now ? "staleSince" : "updatedAt", dataClock(s));
    } else if (current === "loading") {
        out.notice = { icon: null, title: t("loading"), text: "", action: null, actionLabel: "" };
    } else {
        const failure = mainFailure(s);
        const needsUser = ["noKey", "badKey", "badLocation", "plan"].includes(failure.problem);
        out.notice = {
            icon: "unavailable.svg", title: t("offline"), text: reason(s, failure),
            action: needsUser ? "configure" : "refresh", actionLabel: t(needsUser ? "openSettings" : "retry"),
        };
        out.notes = out.notes.filter((n) => n !== out.notice.text);
    }
    return out;
}

module.exports = { HOURS, DAYS, MAX_ALERTS, state, panel, popup };
