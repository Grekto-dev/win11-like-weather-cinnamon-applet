// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Formatação de números, unidades e horários. Funções puras: nada aqui depende do Cinnamon.

const NONE = "—";       // a API não informou o valor

// Valor ausente não é zero: Math.round(null) daria 0. O "+ 0" transforma -0 em 0.
function measure(value, digits, lang, suffix) {
    if (!Number.isFinite(value)) return NONE;
    const scale = 10 ** digits;
    const text = String(Math.round(value * scale) / scale + 0);
    return (lang === "pt" ? text.replace(".", ",") : text) + suffix;
}

function decimal(value, lang) {
    return measure(value, 1, lang, "");
}

function percent(value) {
    return measure(value, 0, "", "%");
}

// bare: sem a letra da unidade, para a barra lateral, onde sobram poucos pixels.
function temperature(celsius, fahrenheit, unit, bare = false) {
    const f = unit === "F";
    return measure(f ? fahrenheit : celsius, 0, "", bare ? "°" : f ? "°F" : "°C");
}

// Quem usa Fahrenheit lê vento em mph e distância em milhas.
function speed(kph, mph, unit) {
    return unit === "F" ? measure(mph, 0, "", " mph") : measure(kph, 0, "", " km/h");
}

function distance(km, miles, unit, lang) {
    return unit === "F" ? measure(miles, 1, lang, " mi") : measure(km, 1, lang, " km");
}

function pad(n) {
    return String(n).padStart(2, "0");
}

function clock(hours, minutes, use24h) {
    if (use24h) return `${pad(hours)}:${pad(minutes)}`;
    return `${hours % 12 || 12}:${pad(minutes)} ${hours < 12 ? "AM" : "PM"}`;
}

// "05:44 AM" (formato da WeatherAPI.com) no relógio do usuário. Perto dos polos a API responde
// "No sunrise"/"No sunset": aí não há horário para mostrar.
function apiClock(text, use24h) {
    const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(String(text || "").trim());
    if (!m) return NONE;
    const hours = (Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0);
    return clock(hours, Number(m[2]), use24h);
}

function dateClock(date, use24h) {
    return clock(date.getHours(), date.getMinutes(), use24h);
}

// Validade de um alerta: só a hora se for hoje; senão, dia e hora. null = data ilegível.
function alertDeadline(iso, now, use24h, lang) {
    const date = new Date(iso);
    if (!iso || isNaN(date.getTime())) return null;
    const time = dateClock(date, use24h);
    if (date.toDateString() === now.toDateString()) return time;
    const day = lang === "pt"
        ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`
        : `${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
    return `${day} ${time}`;
}

// Primeiras palavras de um texto longo (a descrição de um alerta chega a milhares de caracteres).
function excerpt(text, limit) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= limit) return clean;
    const cut = clean.slice(0, limit + 1);
    const space = cut.lastIndexOf(" ");
    return cut.slice(0, space > limit / 2 ? space : limit).replace(/[\s,;:.]+$/, "") + "…";
}

module.exports = {
    decimal, percent, temperature, speed, distance, clock, apiClock, dateClock, alertDeadline, excerpt,
};
