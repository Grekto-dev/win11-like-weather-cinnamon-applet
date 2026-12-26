// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Módulos puros do applet, sem Cinnamon:  node --test tests/modules.test.js
"use strict";
process.env.TZ = "America/Sao_Paulo";       // as datas esperadas abaixo são as de Brasília
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const I18n = require("../i18n.js");
const Format = require("../format.js");
const Policy = require("../fetchPolicy.js");
const WeatherMap = require("../weatherMap.js");
const Alerts = require("../alerts.js");
const Forecast = require("../forecast.js");
const Content = require("../content.js");

const at = (text) => new Date(`${text}:00-03:00`).getTime();      // horário de Brasília -> ms
const iconExists = (rel) => fs.existsSync(path.join(__dirname, "..", "icons", rel));

test("os dois idiomas têm os mesmos textos e os mesmos campos", () => {
    const fields = (s) => (s.match(/%s/g) || []).length;
    assert.deepEqual(Object.keys(I18n.TEXT.pt).sort(), Object.keys(I18n.TEXT.en).sort());
    for (const k of Object.keys(I18n.TEXT.en)) assert.equal(fields(I18n.TEXT.pt[k]), fields(I18n.TEXT.en[k]), k);
    assert.deepEqual(Object.keys(I18n.CONDITIONS.pt), Object.keys(I18n.CONDITIONS.en));
});

test("todo problema de rede tem explicação", () => {
    for (const p of ["noKey", "badKey", "quota", "badLocation", "network", "server"]) {
        const key = "problem" + p[0].toUpperCase() + p.slice(1);
        for (const lang of I18n.LANGUAGES) assert.ok(I18n.TEXT[lang][key], `${lang} ${key}`);
    }
});

test("textos com valor, idioma desconhecido e caracteres especiais", () => {
    assert.equal(I18n.tr("pt", "updatedAt", "12:30"), "Atualizado às 12:30");
    assert.equal(I18n.tr("xx", "offline"), "No connection");
    assert.equal(I18n.tr("en", "remove", "A $& B"), "Remove 'A $& B'");
    assert.equal(I18n.conditionText("pt", 1000, 0), "Limpo");
    assert.equal(I18n.conditionText("pt", 1000, 1), "Ensolarado");
    assert.equal(I18n.conditionText("en", 4242, 1), "Partly cloudy");
    assert.equal(I18n.aqiLabel("pt", 6), "Perigosa");
    assert.equal(I18n.aqiLabel("pt", null), "Desconhecida");
    assert.equal(I18n.windDirection("pt", "WNW"), "ONO");
    assert.equal(I18n.windDirection("en", "WNW"), "WNW");
});

test("temperatura, vento e distância", () => {
    assert.equal(Format.temperature(-0.4, 31.3, "C"), "0°C");
    assert.equal(Format.temperature(34.2, 93.6, "F"), "94°F");
    assert.equal(Format.temperature(34.2, 93.6, "F", true), "94°");
    assert.equal(Format.speed(9.7, 6, "C"), "10 km/h");
    assert.equal(Format.speed(9.7, 6, "F"), "6 mph");
    assert.equal(Format.distance(9.5, 5.9, "C", "pt"), "9,5 km");
    assert.equal(Format.distance(9.5, 5.9, "F", "en"), "5.9 mi");
    assert.equal(Format.decimal(-0.04, "pt"), "0");
    assert.equal(Format.percent(63), "63%");
});

test("valor que a API não informou aparece como travessão, nunca como zero", () => {
    for (const missing of [undefined, null, NaN]) {
        assert.equal(Format.decimal(missing, "pt"), "—");
        assert.equal(Format.percent(missing), "—");
        for (const unit of ["C", "F"]) {
            assert.equal(Format.temperature(missing, missing, unit), "—");
            assert.equal(Format.speed(missing, missing, unit), "—");
            assert.equal(Format.distance(missing, missing, unit, "pt"), "—");
        }
    }
});

test("horários da API nos dois relógios", () => {
    const cases = [["05:44 AM", "05:44", "5:44 AM"], ["06:51 PM", "18:51", "6:51 PM"], ["12:05 AM", "00:05", "12:05 AM"],
        ["12:30 PM", "12:30", "12:30 PM"], ["No sunrise", "—", "—"], [undefined, "—", "—"]];
    for (const [api, h24, h12] of cases) {
        assert.equal(Format.apiClock(api, true), h24);
        assert.equal(Format.apiClock(api, false), h12);
    }
});

test("datas: hoje, amanhã, dia e hora", () => {
    const now = new Date(at("2026-12-26T13:00"));
    assert.equal(Format.moment(at("2026-12-26T18:05"), now, true, "pt"), "18:05");
    assert.equal(Format.moment(at("2026-12-28T09:00"), now, true, "pt"), "28/12 09:00");
    assert.equal(Format.moment(at("2026-12-28T09:00"), now, false, "en"), "12/28 9:00 AM");
    assert.equal(Format.dayName(at("2026-12-26T23:59"), now, "pt"), "Hoje");
    assert.equal(Format.dayName(at("2026-12-27T00:00"), now, "pt"), "Amanhã");
    assert.equal(Format.dayName(at("2026-12-28T00:00"), now, "en"), "12/28");
    assert.equal(Format.dayName(at("2027-01-01T08:00"), new Date(at("2026-12-31T23:30")), "en"), "Tomorrow");
    assert.deepEqual([0, 9, 12, 15].map((h) => Format.hourLabel(h, true)), ["00:00", "09:00", "12:00", "15:00"]);
    assert.deepEqual([0, 9, 12, 15].map((h) => Format.hourLabel(h, false)), ["12 AM", "9 AM", "12 PM", "3 PM"]);
    assert.equal(Format.hourLabel(NaN, true), "—");
    assert.equal(I18n.weekday("pt", "2026-12-27"), "dom");
    assert.equal(I18n.weekday("en", "2027-01-02"), "Sat");
});

test("resumo de texto longo termina em palavra inteira", () => {
    assert.equal(Format.excerpt("  um\n dois ", 50), "um dois");
    assert.equal(Format.excerpt("um dois três quatro", 12), "um dois três…");
    assert.equal(Format.excerpt("chuva, vento e granizo", 7), "chuva…");
    assert.equal(Format.excerpt("x".repeat(30), 10), "x".repeat(10) + "…");
    assert.equal(Format.excerpt(null, 10), "");
});

test("novas tentativas e validade do dado", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 99].map((n) => Policy.retryDelay(n, 15)), [10, 30, 60, 120, 300, 300, 300]);
    assert.equal(Policy.retryDelay(9, 1), 60, "nunca espera mais que o intervalo normal");
    assert.ok(Policy.isUsable(60, 15) && !Policy.isUsable(61, 15));
    assert.ok(Policy.isUsable(209, 180) && !Policy.isUsable(211, 180), "intervalo longo não some entre duas consultas");
    assert.ok(!Policy.isUsable(Infinity, 15), "nunca houve dado");
});

test("motivos de erro da WeatherAPI.com", () => {
    const e = (code) => ({ error: { code } });
    assert.equal(Policy.classify(401, e(2006)), "badKey");
    assert.equal(Policy.classify(401, null), "badKey");
    assert.equal(Policy.classify(403, e(2008)), "badKey");
    assert.equal(Policy.classify(403, e(2007)), "quota");
    assert.equal(Policy.classify(400, e(1006)), "badLocation");
    assert.equal(Policy.classify(429, e(2012)), "server");
    assert.equal(Policy.classify(400, e(9999)), "server");
    assert.equal(Policy.classify(502, null), "server");
});

test("o endereço registrado no log não leva a chave", () => {
    assert.equal(Policy.redact("https://api.weatherapi.com/v1/forecast.json?key=SEGREDO&q=1,2"),
        "https://api.weatherapi.com/v1/forecast.json");
});

test("cores de alerta na escala CAP e pólen sem cobertura", () => {
    assert.deepEqual(["Extreme", "Severe", "Moderate", "Minor", "Unknown", null].map(WeatherMap.getAlertLevel),
        ["red", "orange", "yellow", "yellow", "yellow", "yellow"]);
    assert.equal(WeatherMap.summarizePollen({ grass_pollen: null }), null);
    assert.equal(WeatherMap.summarizePollen(null), null);
    assert.deepEqual(WeatherMap.summarizePollen({ grass_pollen: 0 }), { level: "low", max: 0 });
    assert.deepEqual(WeatherMap.summarizePollen({ grass_pollen: 12.4, birch_pollen: 100 }), { level: "veryHigh", max: 100 });
});

test("a leitura antecipada cobre todos os módulos", () => {
    const root = path.join(__dirname, "..");
    const listed = /const MODULES = (\[[^\]]*\]);/.exec(fs.readFileSync(path.join(root, "applet.js"), "utf8"))[1];
    const files = fs.readdirSync(root).filter((f) => f.endsWith(".js") && f !== "applet.js").map((f) => f.slice(0, -3));
    assert.deepEqual(JSON.parse(listed).sort(), files.sort());
});

// ---------------------------------------------------------------- avisos

// Respostas reais do INMET em 26/12/2026 (fonte: INMET), para Goiânia e Porto Alegre.
const STORM = "Chuva entre 20 e 30 mm/h ou até 50 mm/dia, ventos intensos (40-60 km/h), e queda de granizo. Baixo risco " +
    "de corte de energia elétrica, estragos em plantações, queda de galhos de árvores e de alagamentos.";
const inmet = (id, tipo, perigo, from, to, text) => ({
    alerta: `INMET publica aviso iniciando em: ${from}. Terminando em: ${to}. ${text}`, perigo, cor: "#F80703", tipo, id,
});
const GOIANIA = [
    inmet(56826, "Onda de Calor", "Grande Perigo", "23/12/2026 12:25", "28/12/2026 18:00",
        "Risco à saúde. Temperatura 5ºC acima da média por período maior do que 5 dias. "),
    inmet(56864, "Tempestade", "Perigo Potencial", "27/12/2026 00:00", "27/12/2026 23:59", STORM),
];
const PORTO_ALEGRE = [
    inmet(56850, "Tempestade", "Perigo Potencial", "28/12/2026 00:00", "28/12/2026 23:59", STORM),
    inmet(56865, "Tempestade", "Perigo Potencial", "29/12/2026 00:00", "29/12/2026 23:59", STORM),
    inmet(56869, "Tempestade", "Perigo Potencial", "26/12/2026 08:15", "26/12/2026 23:59", STORM),
    inmet(56871, "Tempestade", "Perigo Potencial", "30/12/2026 00:00", "30/12/2026 23:59", STORM),
];
const NOON = at("2026-12-26T12:00");
const periods = (body, now = NOON, use24h = true, lang = "pt") =>
    Alerts.group(Alerts.fromInmet(body), now).map((g) => Alerts.periodsText(g, now, use24h, lang));

test("município do INMET: código do IBGE do local escolhido", () => {
    assert.equal(Alerts.municipality({ id: 3462377, country: "BR", admin2: "5208707" }), "5208707");
    assert.equal(Alerts.municipality({ id: 3448439, country: "BR", admin2: "" }), "3550308", "a cidade de São Paulo");
    assert.equal(Alerts.municipality({ id: 3452266, country: "BR", admin2: "5107008" }), "5107040",
        "Primavera do Leste, que o GeoNames põe em Poxoréu");
    assert.equal(Alerts.municipality({ id: 2267057, country: "PT", admin2: "1106" }), null);
    assert.equal(Alerts.municipality({ id: 1, country: "BR", admin2: "" }), null);
    assert.equal(Alerts.municipality(null), null);
    assert.equal(Alerts.inmetUrl("5208707"), "https://apiprevmet3.inmet.gov.br/avisos/getByGeocode/5208707");
});

test("resposta do INMET: horário de Brasília, grau, texto e endereço", () => {
    const [heat, storm] = Alerts.fromInmet(GOIANIA);
    assert.deepEqual(heat, {
        event: "Onda de Calor", danger: "Grande Perigo", level: "red", start: at("2026-12-23T12:25"), end: at("2026-12-28T18:00"),
        text: "Risco à saúde. Temperatura 5ºC acima da média por período maior do que 5 dias.", url: "https://avisos.inmet.gov.br/56826",
    });
    assert.equal(storm.level, "yellow");
    assert.equal(Alerts.fromInmet([{ ...GOIANIA[0], perigo: "Perigo" }])[0].level, "orange");
    assert.deepEqual(Alerts.fromInmet([]), [], "lista vazia: nenhum aviso");
    for (const other of [null, {}, "erro", { message: "x" }]) assert.equal(Alerts.fromInmet(other), null, "não é resposta válida");
});

test("aviso do INMET em formato desconhecido continua aparecendo", () => {
    const [a] = Alerts.fromInmet([{ tipo: "Vendaval", perigo: "Perigo", alerta: "Ventos de  até 100 km/h.", id: "x/../y" }]);
    assert.deepEqual([a.start, a.end, a.text, a.url], [null, null, "Ventos de até 100 km/h.", "https://avisos.inmet.gov.br/"]);
    const [g] = Alerts.group([a], NOON);
    assert.ok(g.active);
    assert.equal(Alerts.periodsText(g, NOON, true, "pt"), "Em vigor");
});

test("avisos iguais de dias seguidos viram um só", () => {
    assert.deepEqual(periods(GOIANIA), ["Em vigor até 28/12 18:00", "Amanhã"]);
    assert.deepEqual(periods(PORTO_ALEGRE), ["Em vigor até 23:59 • 28/12 a 30/12"]);
    assert.deepEqual(periods(PORTO_ALEGRE, NOON, false, "en"), ["In force until 11:59 PM • 12/28 to 12/30"]);
    const other = { ...PORTO_ALEGRE[0], perigo: "Perigo" };
    assert.equal(periods([...PORTO_ALEGRE, other]).length, 2, "grau diferente é outro aviso");
    assert.deepEqual(periods([GOIANIA[1], { ...GOIANIA[1] }]), ["Amanhã"], "repetido");
});

test("como o período de um aviso é escrito", () => {
    const one = (from, to, now = NOON) => periods([inmet(1, "Tempestade", "Perigo", from, to, "x")], now)[0];
    assert.equal(one("27/12/2026 11:00", "27/12/2026 23:59"), "Amanhã, 11:00 a 23:59");
    assert.equal(one("26/12/2026 18:00", "26/12/2026 23:59"), "Hoje, 18:00 a 23:59");
    assert.equal(one("29/12/2026 11:00", "30/12/2026 18:00"), "29/12 11:00 a 30/12 18:00");
    assert.equal(one("29/12/2026 00:00", "29/12/2026 23:59"), "29/12");
    assert.equal(one("27/12/2026 00:00", "28/12/2026 23:59"), "27/12 a 28/12");
    assert.equal(one("25/12/2026 00:00", "25/12/2026 23:59"), undefined, "vencido");
    const open = Alerts.group([{ event: "a", level: "red", start: at("2026-12-27T10:00"), end: null }], NOON)[0];
    assert.equal(Alerts.periodsText(open, NOON, true, "pt"), "A partir de 27/12 10:00");
});

test("no Acre, o aviso de um dia inteiro continua sendo daquele dia", () => {
    process.env.TZ = "America/Rio_Branco";
    try {
        assert.equal(periods([PORTO_ALEGRE[0]])[0], "28/12");
        assert.equal(periods([GOIANIA[1]])[0], "Amanhã");
        assert.equal(periods([GOIANIA[0]])[0], "Em vigor até 28/12 16:00", "horário exato: no relógio de quem lê");
    } finally {
        process.env.TZ = "America/Sao_Paulo";
    }
});

test("próxima mudança: o começo ou o fim que vier primeiro", () => {
    const groups = (body, now) => Alerts.group(Alerts.fromInmet(body), now);
    assert.equal(Alerts.nextChange(groups(GOIANIA, NOON), NOON), at("2026-12-27T00:00"), "a tempestade de amanhã começa");
    const sunday = at("2026-12-27T10:00");
    assert.equal(Alerts.nextChange(groups(GOIANIA, sunday), sunday), at("2026-12-27T23:59"), "e termina");
    assert.equal(Alerts.nextChange(groups(PORTO_ALEGRE, NOON), NOON), at("2026-12-26T23:59"));
    assert.equal(Alerts.nextChange([], NOON), null);
    assert.equal(Alerts.nextChange(Alerts.group([{ event: "a", level: "red", start: null, end: null }], NOON), NOON), null);
});

test("ordem: gravidade, em vigor, início", () => {
    const a = (event, level, from, to) => ({ event, level, start: at(from), end: at(to), text: "" });
    const got = Alerts.group([
        a("amarelo hoje", "yellow", "2026-12-26T00:00", "2026-12-26T23:00"),
        a("vermelho amanhã", "red", "2026-12-27T00:00", "2026-12-27T23:00"),
        a("vermelho depois", "red", "2026-12-29T00:00", "2026-12-29T23:00"),
        a("laranja", "orange", "2026-12-26T00:00", "2026-12-26T23:00"),
        a("vermelho hoje", "red", "2026-12-26T06:00", "2026-12-26T23:00"),
    ], NOON).map((g) => g.event);
    assert.deepEqual(got, ["vermelho hoje", "vermelho amanhã", "vermelho depois", "laranja", "amarelo hoje"]);
});

test("avisos da WeatherAPI.com no mesmo formato", () => {
    const [a] = Alerts.fromWeatherApi({ alerts: { alert: [{ event: "Flood  Warning", severity: "Severe",
        effective: "2026-12-26T10:00:00-03:00", expires: "2026-12-27T10:00:00-03:00", desc: "a\n b", headline: "h" }] } });
    assert.deepEqual(a, { event: "Flood Warning", danger: "", level: "orange", start: at("2026-12-26T10:00"),
        end: at("2026-12-27T10:00"), text: "a b", url: "" });
    for (const none of [null, {}, { alerts: {} }, { alerts: { alert: null } }]) assert.deepEqual(Alerts.fromWeatherApi(none), []);
    const bare = Alerts.fromWeatherApi({ alerts: { alert: [{ event: "", severity: null, expires: "amanhã" }] } });
    assert.deepEqual([bare[0].start, bare[0].end, bare[0].level], [null, null, "yellow"]);
});

test("todo tipo de aviso do INMET tem desenho próprio e nome em inglês", () => {
    const danger = ["Perigo Potencial", "Perigo", "Grande Perigo"];
    const events = Object.keys(I18n.INMET).filter((k) => !danger.includes(k));
    assert.equal(events.length, 19);
    for (const event of events) {
        const icon = WeatherMap.getAlertIcon(event, "red");
        assert.ok(!icon.includes("other") && iconExists(icon), `${event}: ${icon}`);
    }
    assert.equal(WeatherMap.getAlertIcon("Winter Storm Warning", "orange"), "alerts/snow-orange.svg");
    assert.equal(I18n.inmetText("en", "Onda de Calor"), "Heat wave");
    assert.equal(I18n.inmetText("pt", "Onda de Calor"), "Onda de Calor");
    assert.equal(I18n.inmetText("en", "Tipo novo"), "Tipo novo");
});

// ---------------------------------------------------------------- previsão

// Três dias como a WeatherAPI.com manda: hora a hora, no relógio do local (deslocamento em horas).
function weather(first = "2026-12-26", offset = -3, now = "14:56") {
    const start = Date.parse(`${first}T00:00:00Z`) - offset * 3600000;
    const pad = (n) => String(n).padStart(2, "0");
    const date = (i) => new Date(Date.parse(`${first}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    const [h, m] = now.split(":").map(Number);
    return {
        location: { name: "Goiania", region: "Goias", country: "Brazil", localtime: `${first} ${now}`,
            localtime_epoch: (start + (h * 60 + m) * 60000) / 1000 + 38 },
        current: { last_updated_epoch: start / 1000 + 51300, temp_c: 34, temp_f: 93.2, is_day: 1, feelslike_c: 36.4, feelslike_f: 97.5,
            condition: { code: 1003, text: "Parcialmente nublado" }, wind_kph: 9.7, wind_mph: 6, wind_dir: "WSW", humidity: 40,
            vis_km: 10, vis_miles: 6, uv: 11.5, air_quality: { "us-epa-index": 1 } },
        forecast: { forecastday: [0, 1, 2].map((i) => ({
            date: date(i), astro: { sunrise: "05:44 AM", sunset: "06:51 PM" },
            day: { maxtemp_c: 35 + i, maxtemp_f: 95 + i, mintemp_c: 21 + i, mintemp_f: 70 + i, daily_chance_of_rain: 10 * i,
                daily_chance_of_snow: 0, condition: { code: [1000, 1003, 1063][i] } },
            hour: [...Array(24).keys()].map((n) => ({ time: `${date(i)} ${pad(n)}:00`, time_epoch: start / 1000 + (i * 24 + n) * 3600,
                temp_c: n, temp_f: n + 32, chance_of_rain: n, chance_of_snow: 0 })),
        })) },
    };
}
const clock = (w) => w.location.localtime_epoch * 1000;

test("relógio e data do local, em qualquer fuso", () => {
    assert.equal(Forecast.utcOffset(weather().location), -3 * 3600000);
    assert.equal(Forecast.utcOffset(weather("2026-12-26", 5.5).location), 5.5 * 3600000);
    assert.equal(Forecast.utcOffset({ localtime: "2026-12-26 9:05", localtime_epoch: Date.UTC(2026, 11, 26, 9, 5) / 1000 }), 0);
    assert.equal(Forecast.utcOffset({}), -3 * 3600000, "sem a informação, vale o do computador");
    const tokyo = weather("2026-12-27", 9, "02:00");        // em Brasília ainda é dia 26
    assert.equal(Forecast.localDate(tokyo, clock(tokyo)), "2026-12-27");
    assert.equal(Forecast.today(tokyo, clock(tokyo)).date, "2026-12-27");
});

test("próximas horas: da atual em diante, passando da meia-noite", () => {
    const w = weather();
    assert.deepEqual(Forecast.nextHours(w, clock(w), 5).map((h) => h.hour), [14, 15, 16, 17, 18]);
    const late = weather("2026-12-26", -3, "22:10");
    assert.deepEqual(Forecast.nextHours(late, clock(late), 4).map((h) => h.hour), [22, 23, 0, 1]);
    assert.deepEqual(Forecast.nextHours(w, at("2026-12-26T15:00"), 1).map((h) => h.hour), [15], "na virada, a hora nova");
    const h = Forecast.nextHours(w, clock(w), 1)[0];
    assert.deepEqual([h.tempC, h.tempF, h.rain], [14, 46, 14]);
    assert.deepEqual(Forecast.nextHours({ location: {} }, NOON, 5), []);
});

// Resposta real da Open-Meteo para Goiânia em 26/12/2026.
const METEO = { daily: {
    time: ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"],
    weather_code: [3, 2, 53, 51, 1, 51, 51, 1], temperature_2m_max: [35.6, 36.8, 36.7, 36.3, 37.4, 37.2, 35.8, 37.3],
    temperature_2m_min: [22.5, 23.0, 24.5, 23.4, 24.0, 25.6, 22.8, 25.9],
    precipitation_probability_max: [25, 13, 39, 10, 2, 45, 24, 21], cloud_cover_mean: [49, 24, 7, 11, 13, 51, 52, 20],
} };

test("sete dias a partir de amanhã, com a WeatherAPI.com na frente", () => {
    const w = weather();
    const days = Forecast.nextDays(w, Forecast.fromOpenMeteo(METEO), clock(w), 7);
    assert.deepEqual(days.map((d) => d.date.slice(5)), ["12-27", "12-28", "12-29", "12-30", "12-31", "01-01", "01-02"]);
    assert.deepEqual(days.map((d) => d.maxC), [36, 37, 36.3, 37.4, 37.2, 35.8, 37.3]);
    assert.ok(Math.abs(days[2].maxF - 97.34) < 0.01, "graus Fahrenheit calculados");
    assert.equal(Forecast.nextDays(w, null, clock(w), 7).length, 2, "sem a Open-Meteo, os dias que há");
    assert.equal(Forecast.nextDays(w, null, clock(w) + 86400000, 7)[0].date, "2026-12-28", "depois da meia-noite, o dia anda");
});

test("o céu do dia vem da nebulosidade; a chuva, da chance", () => {
    assert.deepEqual(Forecast.fromOpenMeteo(METEO).map((d) => d.code), [1003, 1003, 1063, 1000, 1000, 1063, 1003, 1003]);
    assert.equal(Forecast.dailyCode(3, 5, 0), 1000, "código 3 (encoberto) num dia com 5% de nuvens");
    assert.equal(Forecast.dailyCode(65, 90, 80), 1195);
    assert.equal(Forecast.dailyCode(75, 90, 40), 1066);
    assert.equal(Forecast.dailyCode(95, 90, 40), 1087);
    assert.equal(Forecast.dailyCode(63, 90, null), 1189, "chance não informada");
    assert.equal(Forecast.dailyCode(2, null, 0), 1003);
    assert.equal(Forecast.dailyCode(3, undefined, 0), 1009);
    assert.equal(Forecast.dailyCode(45, 96, 0), 1135);
    assert.equal(Forecast.dailyCode(45, 40, 0), 1003, "neblina só de manhã");
    for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99])
        assert.ok(iconExists(WeatherMap.getConditionIcon(Forecast.dailyCode(code, 95, 90), true)), String(code));
});

test("resposta sem previsão diária não vira previsão vazia", () => {
    for (const bad of [null, {}, { daily: {} }, { error: true }]) assert.equal(Forecast.fromOpenMeteo(bad), null);
    const holes = { daily: { time: ["2026-12-27", "2026-12-28"], temperature_2m_max: [30, null], temperature_2m_min: [null, 1] } };
    const [day, none] = Forecast.fromOpenMeteo(holes);
    assert.deepEqual([day.maxC, day.minC, day.minF, day.rain, none], [30, null, null, null, undefined]);
});

// ---------------------------------------------------------------- conteúdo do painel e do popup

function state(extra = {}) {
    const w = weather();
    return {
        state: "ready", problem: null, needsUser: false, lang: "pt", unit: "C", use24h: true, now: clock(w), place: "Goiânia, Goiás, Brasil",
        weather: w, dataTime: new Date(at("2026-12-26T14:45")), days: Forecast.fromOpenMeteo(METEO), daysFailed: false,
        pollen: { summary: null }, pollenFailed: false, alerts: Alerts.group(Alerts.fromInmet(GOIANIA), clock(w)), alertsNote: null,
        inmet: true, ...extra,
    };
}

test("popup completo", () => {
    const p = Content.popup(state());
    assert.equal(p.notice, null);
    assert.deepEqual(p.now, { icon: "conditions/partly-cloudy-day.svg", temp: "34", unit: "°C", sky: "Parcialmente nublado",
        lines: ["Sensação 36°C", "Máx. 35° • Mín. 21°"] });
    assert.deepEqual(p.hours.map((h) => h.label), ["14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"]);
    assert.deepEqual(p.hours[0], { label: "14:00", temp: "14°", rain: "14%" });
    assert.deepEqual(p.days.map((d) => d.label), ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"]);
    assert.deepEqual(p.days[0], { label: "dom", icon: "conditions/partly-cloudy-day.svg", max: "36°", min: "22°", rain: "10%" });
    assert.deepEqual(p.alerts.map((a) => [a.title, a.status, a.icon]), [
        ["Onda de Calor", "Grande Perigo • Em vigor até 28/12 18:00", "alerts/heat-red.svg"],
        ["Tempestade", "Perigo Potencial • Amanhã", "alerts/thunderstorm-yellow.svg"]]);
    assert.deepEqual(p.details.map((d) => `${d.label}: ${d.value}`), ["Índice UV: 11,5", "Vento: 10 km/h (OSO)", "Umidade: 40%",
        "Visibilidade: 10 km", "Nascer do sol: 05:44", "Pôr do sol: 18:51", "Qualidade do ar: Boa", "Pólen: Indisponível nesta região"]);
    assert.deepEqual([p.updated, p.stale, p.sources.map((s) => s.name)],
        ["Atualizado às 14:45", false, ["WeatherAPI.com", "Open-Meteo", "INMET"]]);
    assert.deepEqual([p.daysNote, p.alertsNote, p.alertsMore], [null, null, null]);
    const again = Content.popup(state({ busy: true, problem: "network" }));
    assert.deepEqual([again.updated, again.stale], ["Atualizando…", false], "consulta pedida pelo usuário");
});

test("popup em inglês, Fahrenheit e relógio de 12 horas", () => {
    const p = Content.popup(state({ lang: "en", unit: "F", use24h: false }));
    assert.deepEqual([p.now.temp, p.now.unit, p.now.lines], ["93", "°F", ["Feels like 98°F", "High 95° • Low 70°"]]);
    assert.deepEqual([p.hours[0].label, p.hours[0].temp, p.days[2].label, p.days[2].max], ["2 PM", "46°", "Tue", "97°"]);
    assert.deepEqual([p.alerts[0].title, p.alerts[0].status], ["Heat wave", "Great danger • In force until 12/28 6:00 PM"]);
    assert.equal(p.details[4].value, "5:44 AM");
});

test("o que falta é dito, não escondido", () => {
    const p = Content.popup(state({ days: null, daysFailed: true, pollen: null, pollenFailed: true, alertsNote: "alertsError" }));
    assert.equal(p.days.length, 2);
    assert.match(p.daysNote, /Open-Meteo não respondeu/);
    assert.match(p.alertsNote, /INMET não respondeu/);
    assert.equal(p.details[7].value, "Indisponível no momento");
    assert.equal(Content.popup(state({ pollen: null })).details[7].value, "…");
    assert.equal(Content.popup(state({ days: null })).daysNote, null, "ainda carregando não é falha");
    const many = Alerts.group([...Array(6).keys()].map((i) => ({ event: `E${i}`, level: "yellow", start: null, end: null, text: "" })), NOON);
    const q = Content.popup(state({ alerts: many }));
    assert.deepEqual([q.alerts.length, q.alertsMore], [4, "Mais 2 avisos"]);
});

test("resposta incompleta nunca mostra lixo", () => {
    const w = weather();
    w.current = { condition: { code: 1063 }, temp_c: 34, temp_f: 93 };
    delete w.forecast;
    const text = JSON.stringify([Content.popup(state({ weather: w, days: null })), Content.panel(state({ weather: w }))]);
    assert.doesNotMatch(text, /NaN|undefined|\(\)|Infinity/);
    assert.match(text, /Sensação —/);
    assert.equal(Content.popup(state({ weather: w })).now.sky, "Chuva fraca", "sem o texto da API, vale o do applet");
});

test("sem dado: motivo, botão certo e os avisos do INMET, que não dependem da WeatherAPI.com", () => {
    const off = (problem, needsUser) => Content.popup(state({ state: "offline", weather: null, problem, needsUser }));
    assert.deepEqual(off("badKey", true).notice, { icon: "unavailable.svg", title: "Sem conexão",
        text: "A WeatherAPI.com recusou a chave de API. Confira nas configurações do applet.", action: "configure",
        actionLabel: "Abrir as configurações" });
    assert.equal(off("network", false).notice.action, "refresh");
    assert.equal(off("network", false).alerts.length, 2);
    assert.deepEqual(off("network", false).sources.map((s) => s.name), ["INMET"]);
    assert.equal(Content.popup(state({ state: "loading", weather: null, alerts: [] })).notice.title, "Atualizando…");
});

test("painel: tempo, aviso em vigor mais grave e dica com os dois", () => {
    const p = Content.panel(state());
    assert.deepEqual([p.first, p.second, p.short, p.icon], ["34°C", "Parc. nublado", "34°", "conditions/partly-cloudy-day.svg"]);
    assert.deepEqual(p.alert, { icon: "alerts/heat-red.svg", level: "red", short: "34°", since: at("2026-12-23T12:25"),
        first: "Onda de Calor", second: "34°C • Em vigor" });
    assert.equal(p.change, at("2026-12-27T00:00"));
    assert.equal(p.tip, "Goiânia, Goiás, Brasil • 34°C • Parc. nublado\nOnda de Calor • Grande Perigo • Em vigor até 28/12 18:00");
    const tomorrow = Alerts.group(Alerts.fromInmet([GOIANIA[1]]), NOON);
    assert.equal(Content.panel(state({ alerts: tomorrow })).alert, null, "aviso futuro só no popup");
    assert.match(Content.panel(state({ problem: "network", alerts: [] })).tip, /\nSem conexão • dados de 14:45$/);
    const off = Content.panel(state({ state: "offline", problem: "badKey" }));
    assert.deepEqual([off.icon, off.first, off.second, off.alert], ["unavailable.svg", "", "Sem conexão", null]);
    assert.equal(Content.panel(state({ state: "loading" })).short, "…");
});
