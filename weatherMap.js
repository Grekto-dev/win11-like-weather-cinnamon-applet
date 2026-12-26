// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Mapeamento dos códigos de tempo (os da WeatherAPI.com) e dos avisos para os ícones SVG originais do applet (icons/).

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

// level: "red" | "orange" | "yellow". Os nomes cobrem os avisos da WeatherAPI.com e os tipos do INMET.
function getAlertIcon(eventName, level) {
    const ev = String(eventName || "").toLowerCase();
    const has = (...words) => words.some((w) => ev.includes(w));

    let glyph = "other";
    if (has("blizzard", "nevasca")) glyph = "blizzard";
    else if (has("thunder", "trovoada", "tempestade")) glyph = "thunderstorm";
    else if (has("cyclone", "hurricane", "typhoon", "tropical", "tornado", "ciclone", "furac", "tufão", "tufao")) glyph = "cyclone";
    else if (has("flood", "surge", "surf", "enchente", "alagamento", "inunda", "ressaca")) glyph = "flood";
    else if (has("hail", "granizo")) glyph = "hail";
    else if (has("rain", "chuva")) glyph = "rainstorm";
    else if (has("snow", "winter", "neve")) glyph = "snow";
    else if (has("frost", "geada", "freez")) glyph = "frost";
    else if (has("cold", "frio", "friagem", "declínio de temp")) glyph = "cold";
    else if (has("heat", "calor", "high temp")) glyph = "heat";
    else if (has("wind", "vento", "gale", "vendaval")) glyph = "wind";
    else if (has("fog", "nevoeiro")) glyph = "fog";
    else if (has("air quality", "qualidade do ar", "poluição", "poluicao", "smoke", "fumaça", "fumaca")) glyph = "air-quality";
    else if (has("fire", "incêndio", "incendio", "queimada")) glyph = "wildfire";
    else if (has("drought", "low humidity", "seca", "estiagem", "umidade")) glyph = "drought";

    return `alerts/${glyph}-${level}.svg`;
}

module.exports = { getConditionIcon, getAlertIcon };
