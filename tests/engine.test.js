// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Escolha da fonte de cada dado, reserva e regras dos termos, sem Cinnamon:  node --test tests/engine.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Sources = require("../engine.js");
const Store = require("../store.js");
const HttpCache = require("../httpcache.js");

const DIR = path.join(__dirname, "..", "providers");
const CARDS = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => [f.slice(0, -5), require(`../providers/${f}`)]));
const KEYS = { weatherapi: { key: "w" }, openmeteo: {}, openweather: { key: "o" }, accuweather: { key: "a", logo: "/l.svg" }, inmet: {}, metno: {},
    tomorrow: { key: "t" } };
const BR = { country: "BR", municipality: "5208707" };
const PT = { country: "PT", municipality: null };
const choose = (extra = {}) => Sources.selection(extra, CARDS);
const plan = (extra, place = BR, keys = KEYS) => Sources.plan(choose(extra), CARDS, keys, place);
const MINUTE = 60000;

test("o que não foi escolhido, ou não existe mais, volta ao padrão", () => {
    assert.deepEqual(choose(undefined), Sources.DEFAULTS);
    assert.deepEqual(choose({ now: "google", pollen: "metno", alerts: "off" }), { ...Sources.DEFAULTS, alerts: "off" });
    assert.equal(choose({ days: "metno" }).days, "metno");
});

test("cada dado vem da fonte escolhida, com a Open-Meteo de reserva", () => {
    const p = plan({ now: "openweather", pollen: "openmeteo" });
    assert.deepEqual(p.now, { provider: "openweather", problem: null, fallback: "openmeteo" });
    assert.deepEqual(p.pollen, { provider: "openmeteo", problem: null, fallback: null });
    assert.deepEqual(plan({ now: "openweather" }, BR, {}).now, { provider: "openweather", problem: "noKey", fallback: "openmeteo" });
});

test("avisos automáticos: INMET no Brasil; fora, a fonte do tempo se não cobrar por eles", () => {
    assert.equal(plan({}).alerts.provider, "inmet");
    assert.equal(plan({}, PT).alerts.provider, "weatherapi");
    assert.equal(plan({ now: "openweather" }, PT).alerts.provider, "weatherapi", "avisos da OpenWeather pedem assinatura");
    assert.equal(plan({ now: "openweather" }, PT, { openweather: { key: "o" } }).alerts.provider, null);
    assert.equal(plan({ alerts: "openweather" }).alerts.provider, "openweather", "escolhida de propósito, vale");
    assert.equal(plan({ alerts: "off" }).alerts.provider, null);
    assert.equal(plan({ alerts: "inmet" }, PT).alerts.problem, "badLocation");
    assert.equal(plan({ alerts: "inmet" }, { country: "BR", municipality: null }).alerts.problem, "noPlace");
});

test("AccuWeather não se mistura: responde por tudo, sem reserva nem INMET", () => {
    for (const choice of [{ now: "accuweather" }, { pollen: "accuweather" }]) {
        const p = plan(choice);
        for (const kind of ["now", "hours", "days", "air", "pollen"])
            assert.deepEqual(p[kind], { provider: "accuweather", problem: null, fallback: null }, kind);
        assert.equal(p.alerts.provider, null, "os avisos dela são do plano Prime");
    }
    assert.equal(plan({ now: "accuweather", alerts: "accuweather" }).alerts.provider, "accuweather");
    assert.equal(plan({ now: "accuweather", alerts: "off" }).alerts.provider, null);
    assert.equal(plan({ now: "accuweather" }, BR, { accuweather: { key: "a" } }).now.problem, "noKey", "sem o logotipo exigido, não usa");
});

// ---------------------------------------------------------------- o motor

function engine(answers) {
    const world = { now: Date.parse("2026-12-26T15:00:00Z"), calls: [] };
    const day = (i) => ({ date: new Date(world.now + i * 86400000).toISOString().slice(0, 10), from: i });
    world.days = (n) => [...Array(n).keys()].map(day);
    world.engine = new Sources.Engine({
        cards: CARDS, now: () => world.now, changed: () => {},
        problem: (_id, error) => error.problem || "server",
        request: (id, kinds, maxAge) => {
            world.calls.push({ id, kinds, maxAge });
            const answer = answers(id, kinds, world);
            return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ value: answer, at: world.now });
        },
    });
    world.run = async (p, options = { interval: 15 }) => {
        world.engine.refresh(p, options);
        for (let i = 0; i < 5; i++) await new Promise(setImmediate);
        return world.engine.view(p, options.interval);
    };
    world.asked = () => world.calls.splice(0).map((c) => `${c.id}:${c.kinds.join()}`).sort();
    return world;
}
const good = (id, kinds, w) => Object.fromEntries(kinds.map((k) => [k, k === "days" ? w.days(id === "weatherapi" ? 3 : 8) : `${k} de ${id}`]));
const fail = (problem) => Object.assign(new Error(problem), { problem });

test("poucos dias: a reserva completa, e a fonte escolhida vence nos dias que dá", async () => {
    const w = engine(good);
    const view = await w.run(plan({}));
    assert.equal(view.data.days.length, 8);
    assert.equal(view.filled, "openmeteo");
    assert.equal(view.from.days, "weatherapi");
    assert.deepEqual(view.failures, []);
    assert.deepEqual(w.asked(), ["inmet:alerts", "openmeteo:days", "openmeteo:pollen", "weatherapi:now,hours,days,air"]);
});

test("fonte que falha: a reserva assume e a falha é dita; sem reserva que responda, fica o último dado", async () => {
    let broken = false;
    const w = engine((id, kinds, world) => (broken && (id === "openweather" || id === "inmet") ? fail("server") : good(id, kinds, world)));
    const p = plan({ now: "openweather" });
    assert.equal((await w.run(p)).data.now, "now de openweather");
    broken = true;
    w.now += 16 * MINUTE;
    const view = await w.run(p);
    assert.equal(view.data.now, "now de openmeteo");
    assert.equal(view.from.now, "openmeteo");
    assert.equal(view.data.alerts, "alerts de inmet", "os avisos não têm reserva");
    assert.ok(view.stale.alerts);
    assert.deepEqual(view.failures.map((f) => [f.kind, f.provider, f.problem, f.replaced]),
        [["now", "openweather", "server", true], ["alerts", "inmet", "server", false]]);
});

test("a fonte inteira falha: a reserva é consultada uma vez só para o tempo", async () => {
    const w = engine((id, kinds, world) => (id === "weatherapi" ? fail("network") : good(id, kinds, world)));
    await w.run(plan({}));
    assert.deepEqual(w.asked(), ["inmet:alerts", "openmeteo:air", "openmeteo:now,hours,days", "openmeteo:pollen", "weatherapi:now,hours,days,air"]);
});

test("outro idioma: o que há fica na tela, sem o texto da fonte, e tudo é pedido de novo", async () => {
    const w = engine((id, kinds, world) => ({ ...good(id, kinds, world), ...(kinds.includes("now") ? { now: { text: "Sol", tempC: 1 } } : {}) }));
    const p = plan({});
    await w.run(p);
    w.asked();
    w.engine.expire();
    assert.deepEqual(w.engine.view(p, 15).data.now, { text: null, tempC: 1 });
    await w.run(p);
    assert.ok(w.asked().includes("weatherapi:now,hours,days,air"));
    assert.equal(w.engine.view(p, 15).data.now.text, "Sol");
});

test("a reserva também não responde: os dias que faltam são ditos", async () => {
    const w = engine((id, kinds, world) => (id === "openmeteo" ? fail("network") : good(id, kinds, world)));
    const view = await w.run(plan({}));
    assert.equal(view.data.days.length, 3);
    assert.equal(view.fillFailed, "openmeteo");
});

test("plano, cota e chave recusada: não insiste a cada ciclo; o pedido do usuário insiste", async () => {
    const w = engine((id, kinds, world) => (kinds.includes("pollen") && id === "openmeteo" ? fail("plan") : good(id, kinds, world)));
    const p = plan({});
    await w.run(p);
    w.asked();
    w.now += 20 * MINUTE;
    await w.run(p);
    assert.ok(!w.asked().includes("openmeteo:pollen"), "dentro do recuo de 6 h");
    await w.run(p, { interval: 15, force: true });
    assert.ok(w.asked().includes("openmeteo:pollen"));
    w.now += 361 * MINUTE;
    await w.run(p);
    assert.ok(w.asked().includes("openmeteo:pollen"), "passado o recuo");
    w.engine.reset();
    await w.run(p);
    assert.ok(w.asked().includes("openmeteo:pollen"), "chave ou local novos");
});

test("o intervalo mínimo da fonte vale mais que o do usuário", async () => {
    const w = engine(good);
    const p = plan({ now: "tomorrow", hours: "tomorrow", alerts: "off" });
    await w.run(p, { interval: 5 });
    w.asked();
    w.now += 6 * MINUTE;
    await w.run(p, { interval: 5 });
    assert.ok(!w.asked().some((c) => c.startsWith("tomorrow")));
    w.now += 5 * MINUTE;
    await w.run(p, { interval: 5 });
    assert.ok(w.asked().includes("tomorrow:now,hours"));
});

// ---------------------------------------------------------------- partilha entre as barras e cache HTTP

test("dois applets, uma consulta; a falha não fica guardada", async () => {
    Store.clear();
    let now = 1000;
    let count = 0;
    let release;
    const slow = () => { count++; return new Promise((resolve) => { release = resolve; }); };
    const first = Store.get("k", 60000, () => now, slow);
    const second = Store.get("k", 60000, () => now, slow);
    release("a");
    assert.deepEqual([(await first).value, (await second).value, count], ["a", "a", 1]);
    now += 59000;
    assert.equal((await Store.get("k", 60000, () => now, async () => "b")).value, "a", "ainda vale");
    assert.equal((await Store.get("k", 0, () => now, async () => "c")).value, "c", "pedido do usuário");
    now += 61000;
    await assert.rejects(Store.get("k", 60000, () => now, async () => { throw new Error("x"); }));
    assert.equal((await Store.get("k", 60000, () => now, async () => "d")).value, "d");
});

test("pedido do usuário não espera consulta travada, e a resposta atrasada não vale", async () => {
    Store.clear();
    const answers = [];
    const loader = () => new Promise((resolve) => answers.push(resolve));
    const hung = Store.get("t", 60000, () => 1, loader);
    const forced = Store.get("t", 0, () => 2, loader);
    assert.equal(answers.length, 2);
    answers[1]("novo");
    await forced;
    answers[0]("velho");
    await hung;
    assert.equal((await Store.get("t", 60000, () => 3, loader)).value, "novo");

    const w = engine(good);
    let release;
    const real = w.engine._env.request;
    w.engine._env.request = (id, kinds) => (id === "weatherapi" ? new Promise((r) => { release = release || r; }) : real(id, kinds));
    const p = plan({});
    await w.run(p);
    assert.ok(w.engine.busy(), "a WeatherAPI não respondeu");
    w.engine._env.request = real;
    const view = await w.run(p, { interval: 15, force: true });
    assert.equal(view.data.now, "now de weatherapi");
    release({ value: { now: "atrasado" }, at: 0 });
    await new Promise(setImmediate);
    assert.equal(w.engine.view(p, 15).data.now, "now de weatherapi");
});

test("cache HTTP: Expires, intervalo mínimo por país, 304 e chaves diferentes", () => {
    HttpCache.clear();
    const t = Date.parse("2026-12-26T15:00:00Z");
    assert.equal(HttpCache.minMinutes(CARDS.metno, "BR"), 180);
    assert.equal(HttpCache.minMinutes(CARDS.metno, "NO"), 30);
    assert.equal(HttpCache.minMinutes(CARDS.openmeteo, "BR"), 0);
    const id = HttpCache.key("https://x/y", { a: "1" });
    assert.notEqual(id, HttpCache.key("https://x/y", { a: "2" }), "chave no cabeçalho");
    assert.equal(HttpCache.lookup(id), null);
    const out = HttpCache.save(id, { body: { n: 1 }, expires: new Date(t + 30 * MINUTE).toUTCString(), lastModified: "Sat, 01" }, t, 180);
    out.n = 2;
    const entry = HttpCache.lookup(id);
    assert.equal(entry.body.n, 1, "quem recebe não altera o guardado");
    assert.ok(HttpCache.isFresh(entry, t + 179 * MINUTE) && !HttpCache.isFresh(entry, t + 181 * MINUTE));
    assert.ok(!HttpCache.isFresh(entry, t - MINUTE), "relógio recuado");
    assert.deepEqual(HttpCache.conditional({ a: "1" }, entry), { a: "1", "If-Modified-Since": "Sat, 01" });
    assert.deepEqual(HttpCache.save(id, { expires: null }, t + 200 * MINUTE, 0), { n: 1 }, "304 mantém o corpo");
    assert.equal(HttpCache.lookup(id).lastModified, "Sat, 01");
    const long = HttpCache.save(id, { body: { n: 3 }, expires: new Date(t + 500 * MINUTE).toUTCString() }, t, 15);
    assert.ok(long && HttpCache.isFresh(HttpCache.lookup(id), t + 499 * MINUTE), "o Expires maior vence");
});
