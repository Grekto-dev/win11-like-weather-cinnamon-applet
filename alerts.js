// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Avisos meteorológicos num formato só: INMET no Brasil, WeatherAPI.com nos demais países.
// Funções puras: nada aqui depende do Cinnamon.
//
// Aviso: {event, danger, level: "red"|"orange"|"yellow", start, end (ms ou null), text, url}

const { getAlertLevel } = require("./weatherMap");
const { tr } = require("./i18n");
const Format = require("./format");

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const RANK = { red: 0, orange: 1, yellow: 2 };

const INMET_SITE = "https://avisos.inmet.gov.br/";
const INMET_LEVEL = { "grande perigo": "red", "perigo": "orange", "perigo potencial": "yellow" };

// O INMET organiza os avisos por município (código do IBGE), que no Brasil é o "admin2" do seletor de
// local. Nestes lugares o GeoNames traz o código do município vizinho, ou nenhum, como na cidade de São
// Paulo. Tabela feita por tools/locdb/check_ibge.py, com a malha municipal do IBGE.
const IBGE_FIX = {
    3387105: "2210938",     // Sussuapara
    3389226: "1720002",     // Santa Terezinha do Tocantins
    3390364: "2708956",     // Senador Rui Palmeira
    3392369: "2310605",     // Penaforte
    3395091: "2509370",     // Mato Grosso
    3395396: "2206001",     // Marcos Parente
    3397867: "1600253",     // Itaubal
    3397972: "2105351",     // Itaipava do Grajaú
    3398344: "2105203",     // Igarapé Grande
    3398885: "2104404",     // Gonçalves Dias
    3401833: "2504504",     // Condado
    3402270: "1722107",     // Xambioá
    3403488: "2209856",     // São João da Canabrava
    3404464: "2102374",     // Cachoeira Grande
    3404695: "2102358",     // Buritirana
    3406940: "1702901",     // Axixá do Tocantins
    3411874: "1702554",     // Augustinópolis
    3411906: "1718881",     // Santa Maria do Tocantins
    3445344: "3205069",     // Venda Nova do Imigrante
    3446036: "4321956",     // Trindade do Sul
    3448439: "3550308",     // São Paulo
    3452266: "5107040",     // Primavera do Leste
    3456299: "5003157",     // Coronel Sapucaia
    3456380: "1714203",     // Natividade
    3456703: "3204054",     // Pedro Canário
    3457177: "5213053",     // Mimoso de Goiás
    3460493: "5004700",     // Ivinhema
    3461088: "4207650",     // Iporã do Oeste
    3461788: "4206603",     // Guarujá do Sul
    3461860: "2911808",     // Guaratinga
    3462920: "3108206",     // Bonfinópolis de Minas
    3464046: "4206702",     // Herval d’Oeste
    3466324: "1705102",     // Chapada da Natividade
    3479315: "1718899",     // Santa Rita do Tocantins
    3479328: "1706258",     // Crixás do Tocantins
    3664301: "1301506",     // Envira
    6317461: "1600279",     // Laranjal do Jari
    6317531: "2106375",     // Maranhãozinho
    12544681: "2512721",    // Pedro Régis
    12544713: "2503803",    // Caldas Brandão
    12544885: "2512747",    // Riachão
    12555169: "2411908",    // São Francisco do Oeste
};

// Código do município de um lugar do banco de locais; null fora do Brasil ou sem código.
function municipality(place) {
    if (!place || place.country !== "BR") return null;
    const code = IBGE_FIX[place.id] || String(place.admin2 || "");
    return /^\d{7}$/.test(code) ? code : null;
}

function inmetUrl(code) {
    return `https://apiprevmet3.inmet.gov.br/avisos/getByGeocode/${code}`;
}

function clean(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
}

// Os horários do INMET são sempre os de Brasília (UTC-3), mesmo nos avisos para o Acre ou o Amazonas.
function brasilia([day, month, year, hour, minute]) {
    return Date.UTC(year, month - 1, day, Number(hour) + 3, minute);
}

// "INMET publica aviso iniciando em: 23/12/2026 12:25. Terminando em: 28/12/2026 18:00. Risco à saúde. …"
const PERIOD = new RegExp("^.*?iniciando em:\\s*(\\d{2})/(\\d{2})/(\\d{4})\\s+(\\d{1,2}):(\\d{2})\\.?\\s*" +
    "terminando em:\\s*(\\d{2})/(\\d{2})/(\\d{4})\\s+(\\d{1,2}):(\\d{2})\\.?\\s*", "i");

// null = a resposta não é uma lista de avisos (diferente de lista vazia, que quer dizer "nenhum aviso").
function fromInmet(body) {
    if (!Array.isArray(body)) return null;
    return body.filter((a) => a && a.tipo).map((a) => {
        const text = clean(a.alerta);
        const m = PERIOD.exec(text);
        return {
            event: clean(a.tipo),
            danger: clean(a.perigo),
            level: INMET_LEVEL[clean(a.perigo).toLowerCase()] || "yellow",
            start: m ? brasilia(m.slice(1, 6)) : null,
            end: m ? brasilia(m.slice(6, 11)) : null,
            text: m ? text.slice(m[0].length) : text,
            url: INMET_SITE + (/^\d+$/.test(a.id) ? a.id : ""),
        };
    });
}

function fromWeatherApi(weather) {
    const list = weather && weather.alerts && Array.isArray(weather.alerts.alert) ? weather.alerts.alert : [];
    const time = (iso) => {
        const t = Date.parse(iso);
        return isNaN(t) ? null : t;
    };
    return list.map((a) => ({
        event: clean(a.event),
        danger: "",
        level: getAlertLevel(a.severity),
        start: time(a.effective),
        end: time(a.expires),
        text: clean(a.desc || a.headline),
        url: "",
    }));
}

// Avisos iguais emitidos para dias diferentes viram um só, com os períodos em sequência; os vencidos
// saem. Ordem: do mais grave para o menos grave; no empate, o que está em vigor e o que começa antes.
function group(list, now) {
    const groups = new Map();
    const current = list.filter((a) => a.end === null || a.end > now).sort((a, b) => (a.start || 0) - (b.start || 0));
    for (const a of current) {
        const key = [a.event, a.level, a.text].join("|");
        const known = groups.get(key);
        if (!known) {
            groups.set(key, { ...a, key, periods: [{ start: a.start, end: a.end }] });
            continue;
        }
        const last = known.periods[known.periods.length - 1];
        if (last.end === null) continue;
        if (a.start === null || a.start <= last.end + 2 * MINUTE)       // 23:59 de um dia e 00:00 do outro
            last.end = a.end === null ? null : Math.max(last.end, a.end);
        else known.periods.push({ start: a.start, end: a.end });
    }
    const first = (g) => g.periods[0].start || 0;
    return [...groups.values()].map((g) => ({ ...g, active: first(g) <= now }))
        .sort((a, b) => RANK[a.level] - RANK[b.level] || b.active - a.active || first(a) - first(b));
}

// Próximo instante (ms) em que algum aviso começa ou deixa de valer; null se não há.
function nextChange(groups, now) {
    const times = groups.flatMap((g) => g.periods.flatMap((p) => [p.start, p.end])).filter((t) => t !== null && t > now);
    return times.length ? Math.min(...times) : null;
}

// "Em vigor até 28/12 18:00", "Amanhã", "28/12 a 30/12", "Hoje, 18:00 a 23:59"…
function periodText({ start, end }, now, use24h, lang) {
    const today = new Date(now);
    if ((start || 0) <= now)
        return end === null ? tr(lang, "inForce") : tr(lang, "inForceUntil", Format.moment(end, today, use24h, lang));
    if (end === null) return tr(lang, "startsAt", Format.moment(start, today, use24h, lang));

    const day = (t) => Format.dayName(t, today, lang);
    const range = (a, b) => tr(lang, "range", a, b);
    // Dia inteiro (00:00 a 23:59 de Brasília): pelo meio do dia, a data não muda com o fuso do computador.
    if ((end - start + MINUTE) % DAY === 0) {
        const [first, last] = [start + DAY / 2, end - DAY / 2];
        return last - first < DAY / 2 ? day(first) : range(Format.dayMonth(first, lang), Format.dayMonth(last, lang));
    }
    const clock = (t) => Format.dateClock(new Date(t), use24h);
    if (Format.dayMonth(start, lang) === Format.dayMonth(end, lang)) return `${day(start)}, ${range(clock(start), clock(end))}`;
    return range(`${Format.dayMonth(start, lang)} ${clock(start)}`, `${Format.dayMonth(end, lang)} ${clock(end)}`);
}

function periodsText(alert, now, use24h, lang) {
    return alert.periods.map((p) => periodText(p, now, use24h, lang)).join(" • ");
}

module.exports = { INMET_SITE, municipality, inmetUrl, fromInmet, fromWeatherApi, group, nextChange, periodsText };
