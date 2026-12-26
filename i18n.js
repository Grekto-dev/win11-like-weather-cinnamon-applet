// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Textos do applet (painel, popup, dica, notificações) no idioma escolhido nas configurações.
// Os textos da página de configurações vêm de po/ (gettext); ver configureApplet em applet.js.

const LANGUAGES = ["en", "pt"];

const TEXT = {
    en: {
        loading: "Updating…",
        offline: "No connection",
        staleSince: "No connection • data from %s",
        updatedAt: "Updated at %s",
        problemNoKey: "Enter your WeatherAPI.com key in the applet settings.",
        problemBadKey: "WeatherAPI.com rejected the API key. Check it in the applet settings.",
        problemQuota: "The monthly WeatherAPI.com quota is used up.",
        problemBadLocation: "WeatherAPI.com does not recognise this location. Choose another one in the applet settings.",
        problemNetwork: "Could not reach WeatherAPI.com. The applet keeps trying.",
        problemServer: "WeatherAPI.com answered with an error. The applet keeps trying.",
        feelsLike: "Feels like %s",
        details: "Details and insights",
        uv: "UV index",
        wind: "Wind",
        humidity: "Humidity",
        visibility: "Visibility",
        sun: "Sunrise / Sunset",
        air: "Air quality & pollen",
        aqi: "AQI (WeatherAPI)",
        pollen: "Pollen (Open-Meteo)",
        pollenValue: "%s (%s grains/m³)",
        pollenNoCoverage: "Not available in this region",
        pollenError: "Unavailable right now",
        unknown: "Unknown",
        alert: "Weather alert",
        alertUntil: "until %s",
        refresh: "Update now",
        retry: "Try again",
        openSettings: "Open the settings",
        about: "About...",
        configure: "Configure...",
        remove: "Remove '%s'",
        testMissing: "missing key",
        testInvalid: "invalid answer",
        testFailed: "failed (%s)",
    },
    pt: {
        loading: "Atualizando…",
        offline: "Sem conexão",
        staleSince: "Sem conexão • dados de %s",
        updatedAt: "Atualizado às %s",
        problemNoKey: "Informe sua chave da WeatherAPI.com nas configurações do applet.",
        problemBadKey: "A WeatherAPI.com recusou a chave de API. Confira nas configurações do applet.",
        problemQuota: "A cota mensal da WeatherAPI.com acabou.",
        problemBadLocation: "A WeatherAPI.com não reconhece este local. Escolha outro nas configurações do applet.",
        problemNetwork: "Não foi possível acessar a WeatherAPI.com. O applet continua tentando.",
        problemServer: "A WeatherAPI.com respondeu com erro. O applet continua tentando.",
        feelsLike: "Sensação %s",
        details: "Detalhes e Insights",
        uv: "Índice UV",
        wind: "Vento",
        humidity: "Umidade",
        visibility: "Visibilidade",
        sun: "Nascer / Pôr do Sol",
        air: "Qualidade do Ar & Pólen",
        aqi: "AQI (WeatherAPI)",
        pollen: "Pólen (Open-Meteo)",
        pollenValue: "%s (%s grãos/m³)",
        pollenNoCoverage: "Indisponível nesta região",
        pollenError: "Indisponível no momento",
        unknown: "Desconhecida",
        alert: "Alerta meteorológico",
        alertUntil: "até %s",
        refresh: "Atualizar agora",
        retry: "Tentar novamente",
        openSettings: "Abrir as configurações",
        about: "Sobre...",
        configure: "Configurar...",
        remove: "Remover '%s'",
        testMissing: "chave ausente",
        testInvalid: "resposta inválida",
        testFailed: "falhou (%s)",
    },
};

// Textos curtos do painel por código da WeatherAPI.com. Valor em par = [dia, noite].
const CONDITIONS = {
    en: {
        1000: ["Sunny", "Clear"],
        1003: "Partly cloudy",
        1006: "Mostly cloudy",
        1009: "Overcast",
        1030: "Mist",
        1063: "Light rain",
        1066: "Light snow",
        1069: "Light rain/snow",
        1072: "Freezing drizzle",
        1087: "Thunderstorm",
        1114: "Blowing snow",
        1117: "Blizzard",
        1135: "Fog",
        1147: "Freezing fog",
        1150: "Drizzle",
        1153: "Drizzle",
        1168: "Freezing drizzle",
        1171: "Freezing drizzle",
        1180: "Light rain",
        1183: "Light rain",
        1186: "Rain",
        1189: "Rain",
        1192: "Heavy rain",
        1195: "Heavy rain",
        1198: "Freezing rain",
        1201: "Freezing rain",
        1204: "Light sleet",
        1207: "Sleet",
        1210: "Light snow",
        1213: "Light snow",
        1216: "Snow",
        1219: "Snow",
        1222: "Heavy snow",
        1225: "Heavy snow",
        1237: "Hail",
        1240: "Light rain",
        1243: "Rain showers",
        1246: "Heavy rain",
        1249: "Light rain/snow",
        1252: "Rain and snow",
        1255: "Light snow",
        1258: "Heavy snow",
        1261: "Light hail",
        1264: "Hail",
        1273: "Thunderstorm",
        1276: "Heavy t-storm",
        1279: "Snow/thunder",
        1282: "Heavy snow/t-storm",
        other: ["Partly cloudy", "Mostly clear"],
    },
    pt: {
        1000: ["Ensolarado", "Limpo"],
        1003: "Parc. nublado",
        1006: "Nublado",
        1009: "Encoberto",
        1030: "Névoa",
        1063: "Chuva fraca",
        1066: "Neve fraca",
        1069: "Chuva/neve leve",
        1072: "Garoa congelante",
        1087: "Trovoada",
        1114: "Neve com vento",
        1117: "Nevasca",
        1135: "Nevoeiro",
        1147: "Nevoeiro",
        1150: "Garoa",
        1153: "Garoa",
        1168: "Garoa congelante",
        1171: "Garoa congelante",
        1180: "Chuva fraca",
        1183: "Chuva fraca",
        1186: "Chuva",
        1189: "Chuva",
        1192: "Chuva forte",
        1195: "Chuva forte",
        1198: "Chuva congelante",
        1201: "Chuva congelante",
        1204: "Chuva/neve leve",
        1207: "Chuva e neve",
        1210: "Neve fraca",
        1213: "Neve fraca",
        1216: "Neve",
        1219: "Neve",
        1222: "Neve forte",
        1225: "Neve forte",
        1237: "Granizo",
        1240: "Chuva fraca",
        1243: "Chuva",
        1246: "Chuva forte",
        1249: "Chuva/neve leve",
        1252: "Chuva e neve",
        1255: "Neve fraca",
        1258: "Neve forte",
        1261: "Granizo leve",
        1264: "Granizo",
        1273: "Trovoada",
        1276: "Tempestade",
        1279: "Trovoada/neve",
        1282: "Tempestade/neve",
        other: ["Parc. nublado", "Pred. limpo"],
    },
};

// Índice da EPA (EUA), 1 a 6.
const AQI = {
    en: ["Good", "Moderate", "Unhealthy (sensitive groups)", "Unhealthy", "Very unhealthy", "Hazardous"],
    pt: ["Boa", "Moderada", "Ruim (Sensíveis)", "Ruim", "Muito Ruim", "Perigosa"],
};

const POLLEN = {
    en: { low: "Low", moderate: "Moderate", high: "High", veryHigh: "Very high" },
    pt: { low: "Baixo", moderate: "Moderado", high: "Alto", veryHigh: "Muito Alto" },
};

function normalize(lang) {
    return LANGUAGES.includes(lang) ? lang : "en";
}

function tr(lang, key, ...args) {
    let text = TEXT[normalize(lang)][key];
    if (text === undefined) text = TEXT.en[key] || key;
    for (const a of args) text = text.replace("%s", () => String(a));
    return text;
}

function conditionText(lang, code, isDay) {
    const table = CONDITIONS[normalize(lang)];
    const entry = table[code] || table.other;
    return Array.isArray(entry) ? entry[isDay ? 0 : 1] : entry;
}

function aqiLabel(lang, epaIndex) {
    return AQI[normalize(lang)][epaIndex - 1] || tr(lang, "unknown");
}

function pollenLabel(lang, level) {
    return POLLEN[normalize(lang)][level] || tr(lang, "unknown");
}

// Os pontos cardeais da API vêm em inglês; em português W (oeste) é O: "WSW" -> "OSO".
function windDirection(lang, dir) {
    const d = String(dir || "").toUpperCase();
    return normalize(lang) === "pt" ? d.replace(/W/g, "O") : d;
}

module.exports = {
    LANGUAGES, TEXT, CONDITIONS, AQI, POLLEN,
    normalize, tr, conditionText, aqiLabel, pollenLabel, windDirection,
};
