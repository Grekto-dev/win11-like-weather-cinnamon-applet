// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Mapeamento de códigos da WeatherAPI.com para os ícones SVG originais do applet (icons/).

function getConditionIcon(code, isDay) {
    const day = Boolean(isDay);
    const dn = (d, n) => (day ? d : n);

    const map = {
        1000: dn("clear-day", "clear-night"),
        1003: dn("partly-cloudy-day", "partly-cloudy-night"),
        1006: dn("mostly-cloudy-day", "mostly-cloudy-night"),
        1009: "cloudy",
        1030: dn("haze-day", "haze-night"),
        1063: dn("light-showers-day", "light-showers-night"),
        1066: dn("light-snow-showers-day", "light-snow-showers-night"),
        1069: dn("sleet-showers-day", "sleet-showers-night"),
        1072: "freezing-rain",
        1087: "thunderstorm",
        1114: "blowing-snow",
        1117: "heavy-snow",
        1135: "fog",
        1147: "fog",
        1150: "drizzle",
        1153: "drizzle",
        1168: "freezing-rain",
        1171: "freezing-rain",
        1180: "light-rain",
        1183: "light-rain",
        1186: "rain",
        1189: "rain",
        1192: "heavy-rain",
        1195: "heavy-rain",
        1198: "freezing-rain",
        1201: "freezing-rain",
        1204: "sleet",
        1207: "sleet",
        1210: "light-snow",
        1213: "light-snow",
        1216: "snow",
        1219: "snow",
        1222: "heavy-snow",
        1225: "heavy-snow",
        1237: "ice-pellets",
        1240: dn("light-showers-day", "light-showers-night"),
        1243: dn("showers-day", "showers-night"),
        1246: dn("showers-day", "showers-night"),
        1249: dn("sleet-showers-day", "sleet-showers-night"),
        1252: dn("sleet-showers-day", "sleet-showers-night"),
        1255: dn("light-snow-showers-day", "light-snow-showers-night"),
        1258: dn("snow-showers-day", "snow-showers-night"),
        1261: dn("hail-day", "hail-night"),
        1264: dn("hail-day", "hail-night"),
        1273: "thunderstorm",
        1276: "thunderstorm-heavy",
        1279: "thunder-snow",
        1282: "thunder-snow"
    };

    const name = map[code] || dn("partly-cloudy-day", "partly-cloudy-night");
    return `conditions/${name}.svg`;
}

function getConditionTextPt(code, isDay) {
    const day = Boolean(isDay);
    const map = {
        1000: day ? "Ensolarado" : "Limpo",
        1003: day ? "Parc. nublado" : "Parc. nublado",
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
        1282: "Tempestade/neve"
    };
    return map[code] || (day ? "Parc. nublado" : "Pred. limpo");
}

function getAlertIcon(eventName, severity) {
    const ev = (eventName || "").toLowerCase();
    const sev = (severity || "").toLowerCase();
    const level = sev.includes("extreme") || sev.includes("severe") ? "red" :
                  sev.includes("moderate") ? "orange" : "yellow";
    const has = (...words) => words.some((w) => ev.includes(w));

    let glyph = "other";
    if (has("blizzard", "nevasca")) glyph = "blizzard";
    else if (has("thunder", "trovoada", "tempestade")) glyph = "thunderstorm";
    else if (has("cyclone", "hurricane", "typhoon", "tropical", "ciclone", "furac", "tufão", "tufao")) glyph = "cyclone";
    else if (has("flood", "enchente", "alagamento", "inunda")) glyph = "flood";
    else if (has("hail", "granizo")) glyph = "hail";
    else if (has("rain", "chuva")) glyph = "rainstorm";
    else if (has("snow", "neve")) glyph = "snow";
    else if (has("frost", "geada", "freez")) glyph = "frost";
    else if (has("cold", "frio")) glyph = "cold";
    else if (has("heat", "calor", "high temp")) glyph = "heat";
    else if (has("wind", "vento", "gale")) glyph = "wind";
    else if (has("fog", "nevoeiro")) glyph = "fog";
    else if (has("air quality", "qualidade do ar", "poluição", "poluicao", "smoke", "fumaça", "fumaca")) glyph = "air-quality";
    else if (has("fire", "incêndio", "incendio", "queimada")) glyph = "wildfire";
    else if (has("drought", "seca")) glyph = "drought";

    return `alerts/${glyph}-${level}.svg`;
}

function getAqiLabel(epaIndex) {
    const labels = {
        1: "Boa",
        2: "Moderada",
        3: "Ruim (Sensíveis)",
        4: "Ruim",
        5: "Muito Ruim",
        6: "Perigosa"
    };
    return labels[epaIndex] || "Desconhecida";
}

function getPollenLevel(currentPollen) {
    if (!currentPollen) return { label: "Indisponível", max: 0 };
    const values = [
        currentPollen.alder_pollen || 0,
        currentPollen.birch_pollen || 0,
        currentPollen.grass_pollen || 0,
        currentPollen.mugwort_pollen || 0,
        currentPollen.olive_pollen || 0,
        currentPollen.ragweed_pollen || 0
    ];
    const max = Math.max(...values);
    let label = "Baixo";
    if (max >= 100) label = "Muito Alto";
    else if (max >= 50) label = "Alto";
    else if (max >= 10) label = "Moderado";
    return { label, max: Math.round(max) };
}
