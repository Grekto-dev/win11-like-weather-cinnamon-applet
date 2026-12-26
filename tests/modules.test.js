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
const Sun = require("../sun.js");
const INMET_SOURCE = require("../providers/inmet.js");
const Content = require("../content.js");

const at = (text) => new Date(`${text}:00-03:00`).getTime();      // horário de Brasília -> ms
const CARDS = Object.fromEntries(fs.readdirSync(path.join(__dirname, "..", "providers")).filter((f) => f.endsWith(".json"))
    .map((f) => [f.slice(0, -5), require(`../providers/${f}`)]));
const fromInmet = async (body) => (await INMET_SOURCE.fetch(["alerts"], { municipality: "5208707" }, async () => body)).alerts;
const iconExists = (rel) => fs.existsSync(path.join(__dirname, "..", "icons", rel));

test("os dois idiomas têm os mesmos textos e os mesmos campos", () => {
    const fields = (s) => (s.match(/%s/g) || []).length;
    assert.deepEqual(Object.keys(I18n.TEXT.pt).sort(), Object.keys(I18n.TEXT.en).sort());
    for (const k of Object.keys(I18n.TEXT.en)) assert.equal(fields(I18n.TEXT.pt[k]), fields(I18n.TEXT.en[k]), k);
    assert.deepEqual(Object.keys(I18n.CONDITIONS.pt), Object.keys(I18n.CONDITIONS.en));
});

test("todo problema de uma fonte tem explicação", () => {
    for (const p of ["noKey", "badKey", "quota", "plan", "badLocation", "network", "server", "noPlace", "unsupported"]) {
        const key = "problem" + p[0].toUpperCase() + p.slice(1);
        for (const lang of I18n.LANGUAGES) assert.match(I18n.tr(lang, key, "Fonte X"), /Fonte X/, `${lang} ${key}`);
    }
    for (const kind of ["Now", "Hours", "Days", "Air", "Pollen"])
        for (const lang of I18n.LANGUAGES) assert.ok(I18n.TEXT[lang][`kind${kind}`], `${lang} ${kind}`);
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

test("motivo geral de um erro HTTP", () => {
    assert.deepEqual([401, 402, 403, 429, 404, 500, 502].map(Policy.classify),
        ["badKey", "plan", "plan", "quota", "server", "server", "server"]);
    assert.ok(["noKey", "badKey", "badLocation", "plan"].every(Policy.needsUser) && !Policy.needsUser("quota"));
    assert.ok(Policy.retriesSoon("network") && Policy.retriesSoon("server") && !Policy.retriesSoon("plan"));
});

test("o endereço registrado no log não leva a chave", () => {
    assert.equal(Policy.redact("https://api.weatherapi.com/v1/forecast.json?key=SEGREDO&q=1,2"),
        "https://api.weatherapi.com/v1/forecast.json");
});

test("nascer e pôr do sol calculados conferem com os da Open-Meteo", () => {
    const { sunrise, sunset } = Sun.sunTimes("2026-12-26", -16.67861, -49.25389);
    const near = (got, want) => assert.ok(Math.abs(got - at(want)) < 4 * 60000, `${new Date(got).toISOString()} ≠ ${want}`);
    near(sunrise, "2026-12-26T05:43");
    near(sunset, "2026-12-26T18:51");
    assert.ok(Sun.isDay(at("2026-12-26T12:00"), -16.7, -49.3) && !Sun.isDay(at("2026-12-26T02:00"), -16.7, -49.3));
    assert.deepEqual(Sun.sunTimes("2026-12-26", 80, 0), { sunrise: null, sunset: null }, "noite polar");
    assert.ok(!Sun.isDay(Date.UTC(2026, 11, 26, 12), 80, 0));
});

test("a leitura antecipada cobre todos os módulos e fontes", () => {
    const root = path.join(__dirname, "..");
    const applet = fs.readFileSync(path.join(root, "applet.js"), "utf8");
    const list = (name) => JSON.parse(new RegExp(`const ${name} = (\\[[^\\]]*\\]);`).exec(applet)[1]);
    const files = (dir, ext) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(ext) && f !== "applet.js")
        .map((f) => f.slice(0, -ext.length)).sort();
    assert.deepEqual(list("MODULES").sort(), files(".", ".js"));
    assert.deepEqual(list("PROVIDERS").sort(), files("providers", ".js"));
    assert.deepEqual(list("PROVIDERS").sort(), files("providers", ".json"));
    const page = fs.readFileSync(path.join(root, "api-page.py"), "utf8");
    const order = JSON.parse(/ORDER = (\[[^\]]*\])/.exec(page)[1].replace(/\s+/g, " "));
    assert.deepEqual(order, list("PROVIDERS"), "a aba lista as fontes na ordem do applet");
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
const periods = async (body, now = NOON, use24h = true, lang = "pt") =>
    Alerts.group(await fromInmet(body), now).map((g) => Alerts.periodsText(g, now, use24h, lang));

test("município do INMET: código do IBGE do local escolhido", () => {
    assert.equal(Alerts.municipality({ id: 3462377, country: "BR", admin2: "5208707" }), "5208707");
    assert.equal(Alerts.municipality({ id: 3448439, country: "BR", admin2: "" }), "3550308", "a cidade de São Paulo");
    assert.equal(Alerts.municipality({ id: 3452266, country: "BR", admin2: "5107008" }), "5107040",
        "Primavera do Leste, que o GeoNames põe em Poxoréu");
    assert.equal(Alerts.municipality({ id: 2267057, country: "PT", admin2: "1106" }), null);
    assert.equal(Alerts.municipality({ id: 1, country: "BR", admin2: "" }), null);
    assert.equal(Alerts.municipality(null), null);
});

test("resposta do INMET: horário de Brasília, grau, texto e endereço", async () => {
    let asked;
    await INMET_SOURCE.fetch(["alerts"], { municipality: "5208707" }, async (url) => { asked = url; return []; });
    assert.equal(asked, "https://apiprevmet3.inmet.gov.br/avisos/getByGeocode/5208707");
    const [heat, storm] = await fromInmet(GOIANIA);
    assert.deepEqual(heat, {
        event: "Onda de Calor", danger: "Grande Perigo", level: "red", start: at("2026-12-23T12:25"), end: at("2026-12-28T18:00"),
        text: "Risco à saúde. Temperatura 5ºC acima da média por período maior do que 5 dias.", url: "https://avisos.inmet.gov.br/56826",
    });
    assert.equal(storm.level, "yellow");
    assert.equal((await fromInmet([{ ...GOIANIA[0], perigo: "Perigo" }]))[0].level, "orange");
    assert.deepEqual(await fromInmet([]), [], "lista vazia: nenhum aviso");
    for (const other of [null, {}, "erro", { message: "x" }]) await assert.rejects(fromInmet(other), "não é resposta válida");
});

test("aviso do INMET em formato desconhecido continua aparecendo", async () => {
    const [a] = await fromInmet([{ tipo: "Vendaval", perigo: "Perigo", alerta: "Ventos de  até 100 km/h.", id: "x/../y" }]);
    assert.deepEqual([a.start, a.end, a.text, a.url], [null, null, "Ventos de até 100 km/h.", "https://avisos.inmet.gov.br/"]);
    const [g] = Alerts.group([a], NOON);
    assert.ok(g.active);
    assert.equal(Alerts.periodsText(g, NOON, true, "pt"), "Em vigor");
});

test("avisos iguais de dias seguidos viram um só", async () => {
    assert.deepEqual((await periods(GOIANIA)), ["Em vigor até 28/12 18:00", "Amanhã"]);
    assert.deepEqual((await periods(PORTO_ALEGRE)), ["Em vigor até 23:59 • 28/12 a 30/12"]);
    assert.deepEqual((await periods(PORTO_ALEGRE, NOON, false, "en")), ["In force until 11:59 PM • 12/28 to 12/30"]);
    const other = { ...PORTO_ALEGRE[0], perigo: "Perigo" };
    assert.equal((await periods([...PORTO_ALEGRE, other])).length, 2, "grau diferente é outro aviso");
    assert.deepEqual((await periods([GOIANIA[1], { ...GOIANIA[1] }])), ["Amanhã"], "repetido");
});

test("como o período de um aviso é escrito", async () => {
    const one = async (from, to, now = NOON) => (await periods([inmet(1, "Tempestade", "Perigo", from, to, "x")], now))[0];
    assert.equal(await one("27/12/2026 11:00", "27/12/2026 23:59"), "Amanhã, 11:00 a 23:59");
    assert.equal(await one("26/12/2026 18:00", "26/12/2026 23:59"), "Hoje, 18:00 a 23:59");
    assert.equal(await one("29/12/2026 11:00", "30/12/2026 18:00"), "29/12 11:00 a 30/12 18:00");
    assert.equal(await one("29/12/2026 00:00", "29/12/2026 23:59"), "29/12");
    assert.equal(await one("27/12/2026 00:00", "28/12/2026 23:59"), "27/12 a 28/12");
    assert.equal(await one("25/12/2026 00:00", "25/12/2026 23:59"), undefined, "vencido");
    const open = Alerts.group([{ event: "a", level: "red", start: at("2026-12-27T10:00"), end: null }], NOON)[0];
    assert.equal(Alerts.periodsText(open, NOON, true, "pt"), "A partir de 27/12 10:00");
});

test("no Acre, o aviso de um dia inteiro continua sendo daquele dia", async () => {
    process.env.TZ = "America/Rio_Branco";
    try {
        assert.equal((await periods([PORTO_ALEGRE[0]]))[0], "28/12");
        assert.equal((await periods([GOIANIA[1]]))[0], "Amanhã");
        assert.equal((await periods([GOIANIA[0]]))[0], "Em vigor até 28/12 16:00", "horário exato: no relógio de quem lê");
    } finally {
        process.env.TZ = "America/Sao_Paulo";
    }
});

test("próxima mudança: o começo ou o fim que vier primeiro", async () => {
    const groups = async (body, now) => Alerts.group(await fromInmet(body), now);
    assert.equal(Alerts.nextChange(await groups(GOIANIA, NOON), NOON), at("2026-12-27T00:00"), "a tempestade de amanhã começa");
    const sunday = at("2026-12-27T10:00");
    assert.equal(Alerts.nextChange(await groups(GOIANIA, sunday), sunday), at("2026-12-27T23:59"), "e termina");
    assert.equal(Alerts.nextChange(await groups(PORTO_ALEGRE, NOON), NOON), at("2026-12-26T23:59"));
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

// ---------------------------------------------------------------- conteúdo do painel e do popup

const HOUR = 3600000;
const HERE = at("2026-12-26T14:56");

function snapshot(extra = {}) {
    const date = (i) => new Date(Date.UTC(2026, 11, 26 + i)).toISOString().slice(0, 10);
    const day = (i) => ({ date: date(i), code: i === 1 ? 1003 : 1000, maxC: 35 + i, minC: 21 + i, rain: 10 * (i % 10), sunrise: null, sunset: null });
    return {
        now: HERE, lang: "pt", unit: "C", use24h: true, place: "Goiânia, Goiás, Brasil", offset: -3 * HOUR, busy: false,
        data: {
            now: { time: at("2026-12-26T14:45"), tempC: 34, feelsC: 36.4, code: 1003, isDay: true, text: "Parcialmente nublado",
                windKph: 9.7, windDeg: 250, humidity: 40, visibilityKm: 10, uv: 11.5 },
            hours: [...Array(12).keys()].map((i) => ({ time: at("2026-12-26T14:00") + i * HOUR, tempC: 14 + i, code: 1000, isDay: true, rain: 14 + i })),
            days: [...Array(8).keys()].map(day), air: { epa: 1 }, pollen: null,
        },
        from: { now: "weatherapi", hours: "weatherapi", days: "weatherapi", air: "weatherapi", pollen: "openmeteo", alerts: "inmet" },
        at: { now: HERE }, stale: {}, pending: {}, failures: [], cards: CARDS, logos: {}, filled: "openmeteo", fillFailed: undefined,
        sun: { sunrise: at("2026-12-26T05:44"), sunset: at("2026-12-26T18:51") },
        alerts: [], alertsFrom: "inmet", placeNote: null, ...extra,
    };
}
const alerted = async (body = GOIANIA, now = HERE) => Alerts.group(await fromInmet(body), now);

test("popup completo", async () => {
    const p = Content.popup(snapshot({ alerts: await alerted() }));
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
    assert.deepEqual([p.daysNote, p.notes, p.alertsMore], [null, [], null]);
    const again = Content.popup(snapshot({ busy: true, stale: { now: true } }));
    assert.deepEqual([again.updated, again.stale], ["Atualizando…", false], "consulta pedida pelo usuário");
    const old = Content.popup(snapshot({ stale: { now: true } }));
    assert.deepEqual([old.updated, old.stale], ["Sem conexão • dados de 14:45", true]);
});

test("popup em inglês, Fahrenheit e relógio de 12 horas", async () => {
    const p = Content.popup(snapshot({ lang: "en", unit: "F", use24h: false, alerts: await alerted() }));
    assert.deepEqual([p.now.temp, p.now.unit, p.now.lines], ["93", "°F", ["Feels like 98°F", "High 95° • Low 70°"]]);
    assert.deepEqual([p.hours[0].label, p.hours[0].temp, p.days[2].label, p.days[2].max], ["2 PM", "57°", "Tue", "100°"]);
    assert.deepEqual([p.alerts[0].title, p.alerts[0].status], ["Heat wave", "Great danger • In force until 12/28 6:00 PM"]);
    assert.equal(p.details[4].value, "5:44 AM");
});

test("o texto de um aviso de outra fonte não é traduzido", async () => {
    const p = Content.popup(snapshot({ lang: "en", alerts: await alerted(), alertsFrom: "apple" }));
    assert.equal(p.alerts[0].title, "Onda de Calor");
});

test("fontes: crédito, links, logotipo e marcas que cada uma pede", () => {
    const logo = { light: "/tmp/l.svg", dark: "/tmp/d.svg", width: 63, height: 24 };
    const p = Content.popup(snapshot({ from: { now: "openweather", days: "metno" }, filled: undefined, alertsFrom: null, logos: { openweather: logo } }));
    assert.deepEqual(p.sources.map((s) => [s.name, s.logo, s.links.map((l) => l.name), s.legal]), [
        ["Weather data provided by OpenWeather", logo, ["ODbL"], null],
        ["MET Norway", null, ["CC BY 4.0"], "Dados da MET Norway processados pelo applet."]]);
    const accu = snapshot({ from: { now: "accuweather" }, filled: undefined, alertsFrom: null });
    assert.match(Content.popup(accu).sources[0].legal, /marcas da AccuWeather/);
    assert.match(Content.panel(accu).tip, /\nAccuWeather$/, "o crédito aparece também sem abrir o popup");
});

test("o que falta é dito, não escondido", () => {
    const failures = [{ kind: "days", provider: "openweather", problem: "quota", replaced: true },
        { kind: "hours", provider: "openweather", problem: "quota", replaced: true },
        { kind: "alerts", provider: "inmet", problem: "network", replaced: false }];
    const p = Content.popup(snapshot({ failures, fillFailed: "openmeteo",
        data: { ...snapshot().data, days: snapshot().data.days.slice(0, 3), pollen: undefined } }));
    assert.deepEqual(p.notes, [
        "A cota de OpenWeather acabou. Mostrando dados de Open-Meteo: próximos dias, próximas horas.",
        "Não foi possível acessar INMET. Pode haver avisos que não aparecem aqui."]);
    assert.equal(p.days.length, 2);
    assert.match(p.daysNote, /Open-Meteo não respondeu/);
    assert.equal(p.details[7].value, "Indisponível no momento");
    assert.equal(Content.popup(snapshot({ pending: { pollen: true }, data: { ...snapshot().data, pollen: undefined } })).details[7].value, "…");
    assert.equal(Content.popup(snapshot({ data: { ...snapshot().data, days: snapshot().data.days.slice(0, 5) } })).daysNote, null,
        "fonte que dá poucos dias sem ter a quem pedir o resto não é falha");
    const many = Alerts.group([...Array(6).keys()].map((i) => ({ event: `E${i}`, level: "yellow", start: null, end: null, text: "" })), NOON);
    const q = Content.popup(snapshot({ alerts: many }));
    assert.deepEqual([q.alerts.length, q.alertsMore], [4, "Mais 2 avisos"]);
    assert.match(Content.popup(snapshot({ placeNote: "alertsNoPlace" })).notes[0], /escolha a cidade na lista/);
});

test("pólen em grãos e por índice", () => {
    const pollen = (value) => Content.popup(snapshot({ data: { ...snapshot().data, pollen: value } })).details[7].value;
    assert.match(pollen({ level: "high", value: 63, unit: "grains" }), /Alto.*63/);
    assert.equal(pollen({ level: "low", value: 1, unit: "upi" }), "Baixo");
});

test("resposta incompleta nunca mostra lixo", () => {
    const now = { time: HERE, tempC: 34, feelsC: null, code: 1063, isDay: true, text: null, windKph: null, windDeg: null,
        humidity: null, visibilityKm: null, uv: null };
    const bare = snapshot({ data: { now }, sun: { sunrise: null, sunset: null } });
    const text = JSON.stringify([Content.popup(bare), Content.panel(bare)]);
    assert.doesNotMatch(text, /NaN|undefined|\(\)|Infinity/);
    assert.match(text, /Sensação —/);
    assert.equal(Content.popup(bare).now.sky, "Chuva fraca", "sem o texto da API, vale o do applet");
});

test("sem dado: motivo, botão certo e os avisos, que não dependem da fonte do tempo", async () => {
    const alerts = await alerted();
    const off = (problem) => Content.popup(snapshot({ data: {}, from: { alerts: "inmet" }, filled: undefined, alerts,
        failures: [{ kind: "now", provider: "weatherapi", problem, replaced: false }] }));
    assert.deepEqual(off("badKey").notice, { icon: "unavailable.svg", title: "Sem conexão",
        text: "WeatherAPI.com recusou a chave. Confira nas configurações.", action: "configure",
        actionLabel: "Abrir as configurações" });
    assert.equal(off("plan").notice.action, "configure");
    assert.equal(off("network").notice.action, "refresh");
    assert.deepEqual(off("network").notes, [], "o motivo não se repete abaixo");
    assert.equal(off("network").alerts.length, 2);
    assert.deepEqual(off("network").sources.map((s) => s.name), ["INMET"]);
    const loading = Content.popup(snapshot({ data: {}, pending: { now: true }, from: {}, filled: undefined }));
    assert.equal(loading.notice.title, "Atualizando…");
});

test("painel: tempo, aviso em vigor mais grave e dica com os dois", async () => {
    const p = Content.panel(snapshot({ alerts: await alerted() }));
    assert.deepEqual([p.first, p.second, p.short, p.icon], ["34°C", "Parc. nublado", "34°", "conditions/partly-cloudy-day.svg"]);
    assert.deepEqual(p.alert, { icon: "alerts/heat-red.svg", level: "red", short: "34°", since: at("2026-12-23T12:25"),
        first: "Onda de Calor", second: "34°C • Em vigor" });
    assert.equal(p.change, at("2026-12-27T00:00"));
    assert.equal(p.tip, "Goiânia, Goiás, Brasil • 34°C • Parc. nublado\nOnda de Calor • Grande Perigo • Em vigor até 28/12 18:00");
    assert.equal(Content.panel(snapshot({ alerts: await alerted([GOIANIA[1]]) })).alert, null, "aviso futuro só no popup");
    assert.match(Content.panel(snapshot({ stale: { now: true } })).tip, /\nSem conexão • dados de 14:45$/);
    const replaced = [{ kind: "now", provider: "openweather", problem: "badKey", replaced: true }];
    assert.match(Content.panel(snapshot({ failures: replaced })).tip, /OpenWeather recusou a chave/);
    const off = Content.panel(snapshot({ data: {}, failures: [{ kind: "now", provider: "weatherapi", problem: "badKey" }] }));
    assert.deepEqual([off.icon, off.first, off.second, off.alert], ["unavailable.svg", "", "Sem conexão", null]);
    assert.equal(Content.panel(snapshot({ data: {}, pending: { now: true } })).short, "…");
});
