// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Nascer e pôr do sol pelas equações da NOAA (https://gml.noaa.gov/grad/solcalc/solareqns.PDF), para as fontes
// que não informam. Erro de um ou dois minutos. Funções puras: nada aqui depende do Cinnamon.

const DAY = 86400000;
const RAD = Math.PI / 180;

// Declinação (rad) e equação do tempo (minutos) no instante dado.
function sun(t) {
    const date = new Date(t);
    const day = (t - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY;
    const g = 2 * Math.PI / 365 * (day - 0.5);
    return {
        eqtime: 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) -
            0.040849 * Math.sin(2 * g)),
        decl: 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
            0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g),
    };
}

// Nascer e pôr do sol (ms) na data local "AAAA-MM-DD"; null nos dias polares, em que não há um dos dois.
function sunTimes(date, lat, lon) {
    const noon = Date.parse(`${date}T12:00:00Z`) - lon / 15 * 3600000;
    const { eqtime, decl } = sun(noon);
    const cos = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
    if (cos < -1 || cos > 1) return { sunrise: null, sunset: null };
    const half = Math.acos(cos) / RAD;
    const midnight = Date.parse(`${date}T00:00:00Z`);
    const at = (angle) => Math.round((720 - 4 * (lon + angle) - eqtime) * 60) * 1000 + midnight;
    return { sunrise: at(half), sunset: at(-half) };
}

// O sol está acima do horizonte no instante t?
function isDay(t, lat, lon) {
    const { eqtime, decl } = sun(t);
    const minutes = (t % DAY + DAY) % DAY / 60000 + eqtime + 4 * lon;
    const angle = (minutes / 4 - 180) * RAD;
    const cosZenith = Math.sin(lat * RAD) * Math.sin(decl) + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(angle);
    return cosZenith > Math.cos(90.833 * RAD);
}

module.exports = { sunTimes, isDay };
