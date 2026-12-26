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
        problemNoKey: "%s: the key is missing in the settings.",
        problemBadKey: "%s rejected the key. Check it in the settings.",
        problemQuota: "The %s quota is used up.",
        problemPlan: "The plan of your %s key does not include this data.",
        problemBadLocation: "%s does not cover this location.",
        problemNetwork: "Could not reach %s.",
        problemServer: "%s answered with an error.",
        problemNoPlace: "%s needs the city chosen from the list in the settings.",
        problemUnsupported: "%s does not provide this data.",
        showingReserve: "Showing %s data: %s.",
        kindNow: "current weather",
        kindHours: "next hours",
        kindDays: "next days",
        kindAir: "air quality",
        kindPollen: "pollen",
        alertsMissing: "There may be warnings not listed here.",
        feelsLike: "Feels like %s",
        maxMin: "High %s • Low %s",
        uv: "UV index",
        wind: "Wind",
        humidity: "Humidity",
        visibility: "Visibility",
        sunrise: "Sunrise",
        sunset: "Sunset",
        aqi: "Air quality",
        pollen: "Pollen",
        pollenValue: "%s (%s grains/m³)",
        pollenNoCoverage: "Not available in this region",
        pollenError: "Unavailable right now",
        daysError: "Some days are missing: %s did not answer.",
        unknown: "Unknown",
        alert: "Weather alert",
        alertsMore: "%s more warnings",
        alertsNoPlace: "To get the INMET warnings, choose the city from the list in the settings.",
        inForce: "In force",
        inForceUntil: "In force until %s",
        startsAt: "From %s",
        range: "%s to %s",
        today: "Today",
        tomorrow: "Tomorrow",
        openWarning: "Open the warning",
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
        problemNoKey: "%s: falta a chave nas configurações.",
        problemBadKey: "%s recusou a chave. Confira nas configurações.",
        problemQuota: "A cota de %s acabou.",
        problemPlan: "O plano da sua chave de %s não inclui este dado.",
        problemBadLocation: "%s não atende este local.",
        problemNetwork: "Não foi possível acessar %s.",
        problemServer: "%s respondeu com erro.",
        problemNoPlace: "%s precisa da cidade escolhida na lista das configurações.",
        problemUnsupported: "%s não fornece este dado.",
        showingReserve: "Mostrando dados de %s: %s.",
        kindNow: "tempo agora",
        kindHours: "próximas horas",
        kindDays: "próximos dias",
        kindAir: "qualidade do ar",
        kindPollen: "pólen",
        alertsMissing: "Pode haver avisos que não aparecem aqui.",
        feelsLike: "Sensação %s",
        maxMin: "Máx. %s • Mín. %s",
        uv: "Índice UV",
        wind: "Vento",
        humidity: "Umidade",
        visibility: "Visibilidade",
        sunrise: "Nascer do sol",
        sunset: "Pôr do sol",
        aqi: "Qualidade do ar",
        pollen: "Pólen",
        pollenValue: "%s (%s grãos/m³)",
        pollenNoCoverage: "Indisponível nesta região",
        pollenError: "Indisponível no momento",
        daysError: "Faltam alguns dias: %s não respondeu.",
        unknown: "Desconhecida",
        alert: "Alerta meteorológico",
        alertsMore: "Mais %s avisos",
        alertsNoPlace: "Para receber os avisos do INMET, escolha a cidade na lista das configurações.",
        inForce: "Em vigor",
        inForceUntil: "Em vigor até %s",
        startsAt: "A partir de %s",
        range: "%s a %s",
        today: "Hoje",
        tomorrow: "Amanhã",
        openWarning: "Ver o aviso completo",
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

const WEEKDAYS = {
    en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    pt: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
};

// Tipos e graus de aviso do INMET, que só publica em português (lista da legenda de avisos.inmet.gov.br).
const INMET = {
    "Perigo Potencial": "Potential danger",
    "Perigo": "Danger",
    "Grande Perigo": "Great danger",
    "Acumulado de Chuva": "Heavy rainfall totals",
    "Baixa Umidade": "Low humidity",
    "Chuvas Intensas": "Heavy rain",
    "Declínio de Temperatura": "Temperature drop",
    "Estiagem": "Dry spell",
    "Friagem": "Cold spell",
    "Geada": "Frost",
    "Granizo": "Hail",
    "Incêndios": "Wildfires",
    "Neve": "Snow",
    "Onda de Calor": "Heat wave",
    "Onda de Frio": "Cold wave",
    "Ressaca": "Rough sea",
    "Seca": "Drought",
    "Tempestade": "Storm",
    "Tempestade de Raios": "Lightning storm",
    "Tornados": "Tornadoes",
    "Vendaval": "Gale",
    "Ventos Costeiros": "Coastal winds",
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

// "2026-12-27" -> "dom"
function weekday(lang, date) {
    return WEEKDAYS[normalize(lang)][new Date(`${date}T00:00:00Z`).getUTCDay()] || "";
}

// Texto do INMET no idioma do applet; o que não estiver na lista fica como veio.
function inmetText(lang, text) {
    return normalize(lang) === "pt" ? text : INMET[text] || text;
}

module.exports = {
    LANGUAGES, TEXT, CONDITIONS, AQI, POLLEN, WEEKDAYS, INMET,
    normalize, tr, conditionText, aqiLabel, pollenLabel, windDirection, weekday, inmetText,
};
