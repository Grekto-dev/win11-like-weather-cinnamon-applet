// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// INMET: https://avisos.inmet.gov.br/ (o portal consulta esta mesma rota; o CAP de cada aviso está em /avisos/rss/<id>)

const SITE = "https://avisos.inmet.gov.br/";
const LEVEL = { "grande perigo": "red", "perigo": "orange", "perigo potencial": "yellow" };

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

// Os horários são sempre os de Brasília (UTC-3), mesmo nos avisos para o Acre ou o Amazonas.
function brasilia([day, month, year, hour, minute]) {
    return Date.UTC(year, month - 1, day, Number(hour) + 3, minute);
}

// "INMET publica aviso iniciando em: 23/12/2026 12:25. Terminando em: 28/12/2026 18:00. Risco à saúde. …"
const PERIOD = new RegExp("^.*?iniciando em:\\s*(\\d{2})/(\\d{2})/(\\d{4})\\s+(\\d{1,2}):(\\d{2})\\.?\\s*" +
    "terminando em:\\s*(\\d{2})/(\\d{2})/(\\d{4})\\s+(\\d{1,2}):(\\d{2})\\.?\\s*", "i");

// Além do formato comum, cada aviso traz "danger": o grau como o INMET o chama.
async function fetch(kinds, ctx, get) {
    const body = await get(`https://apiprevmet3.inmet.gov.br/avisos/getByGeocode/${ctx.municipality}`);
    // Uma resposta que não é lista não quer dizer "nenhum aviso".
    if (!Array.isArray(body)) throw new Error("a resposta não é uma lista de avisos");
    return {
        alerts: body.filter((a) => a && a.tipo).map((a) => {
            const text = clean(a.alerta);
            const m = PERIOD.exec(text);
            return {
                event: clean(a.tipo),
                danger: clean(a.perigo),
                level: LEVEL[clean(a.perigo).toLowerCase()] || "yellow",
                start: m ? brasilia(m.slice(1, 6)) : null,
                end: m ? brasilia(m.slice(6, 11)) : null,
                text: m ? text.slice(m[0].length) : text,
                url: SITE + (/^\d+$/.test(a.id) ? a.id : ""),
            };
        }),
    };
}

module.exports = { fetch };
