// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// De onde vem cada dado: a fonte escolhida, a reserva (Open-Meteo) quando ela falha, e o que mostrar enquanto
// isso. Funções puras e uma classe sem nada do Cinnamon: quem faz as consultas é quem a cria.

const { maxAgeMinutes } = require("./fetchPolicy");

const KINDS = ["now", "hours", "days", "air", "pollen", "alerts"];
const DEFAULTS = { now: "weatherapi", hours: "weatherapi", days: "weatherapi", air: "weatherapi", pollen: "openmeteo", alerts: "auto" };
const FALLBACK = "openmeteo";
const DAYS_WANTED = 7;          // dias depois de hoje

// Minutos de validade de cada dado; o tempo de agora e as horas seguem o intervalo escolhido pelo usuário.
function validity(kind, interval) {
    return { now: interval, hours: interval, days: 60, air: Math.max(interval, 30), pollen: 60, alerts: Math.min(interval, 10) }[kind];
}

// Escolhas guardadas, com o que faltar ou não valer mais trocado pelo padrão.
function selection(stored, cards) {
    const out = {};
    for (const kind of KINDS) {
        const id = stored && stored[kind];
        const valid = (kind === "alerts" && (id === "auto" || id === "off")) || (cards[id] && cards[id].provides.includes(kind));
        out[kind] = valid ? id : DEFAULTS[kind];
    }
    return out;
}

function hasKeys(card, keys) {
    const mine = keys[card.id] || {};
    return card.keys.every((k) => k.optional || Boolean(mine[k.id]));
}

// A fonte cujos termos proíbem misturar os dados com outros, se algum dado a usa.
function exclusive(chosen, cards) {
    return KINDS.map((kind) => chosen[kind]).find((id) => cards[id] && cards[id].exclusive) || null;
}

// Para cada dado: {provider, fallback, problem}. provider null = não há de onde pedir (problem diz por quê, ou
// null se o dado está desligado). place: {country, municipality}.
function plan(chosen, cards, keys, place) {
    const out = {};
    const usable = (id, kind) => cards[id] && cards[id].provides.includes(kind) && hasKeys(cards[id], keys) &&
        (!cards[id].countries || cards[id].countries.includes(place.country)) && (id !== "inmet" || Boolean(place.municipality));
    const only = exclusive(chosen, cards);
    for (const kind of KINDS) {
        let id = chosen[kind];
        if (only) {
            // Tudo vem dela, sem reserva nem complemento. O que ela não entrega fica sem.
            const wanted = !(kind === "alerts" && (id === "off" || (id !== only && cards[only].paidAlerts)));
            const provider = wanted && cards[only].provides.includes(kind) ? only : null;
            out[kind] = { provider, fallback: null, problem: provider && !hasKeys(cards[only], keys) ? "noKey" : null };
            continue;
        }
        if (kind === "alerts") {
            if (id === "off") {
                out[kind] = { provider: null, fallback: null, problem: null };
                continue;
            }
            // Automático: INMET no Brasil; fora dele, a fonte do tempo que dê avisos sem plano pago.
            if (id === "auto")
                id = ["inmet", chosen.now, "weatherapi"].find((other) => usable(other, kind) && !cards[other].paidAlerts) || null;
            if (id === null) {
                out[kind] = { provider: null, fallback: null, problem: null };
                continue;
            }
        }
        const card = cards[id];
        const problem = !card || !card.provides.includes(kind) ? "unsupported"
            : !hasKeys(card, keys) ? "noKey"
                : card.countries && !card.countries.includes(place.country) ? "badLocation"
                    : id === "inmet" && !place.municipality ? "noPlace" : null;
        out[kind] = {
            provider: id, problem,
            fallback: id !== FALLBACK && usable(FALLBACK, kind) ? FALLBACK : null,
        };
    }
    return out;
}

// Depois destas falhas não adianta insistir a cada ciclo (minutos). O pedido do usuário e uma chave nova não esperam.
const BACKOFF = { plan: 360, quota: 60, badKey: 60 };

// Grupos de consulta de uma fonte que cobrem os dados pedidos: [["now","hours"], ["air"]].
function jobs(card, kinds) {
    return card.groups.map((group) => group.filter((k) => kinds.includes(k))).filter((group) => group.length);
}

class Engine {
    // request(id, kinds, maxAge) -> Promise<{value, at}>, value = o que o adaptador devolve.
    // problem(id, error) -> motivo. changed() é chamado a cada resposta. now() -> ms.
    constructor({ cards, request, problem, changed, now }) {
        this._env = { cards, request, problem, changed, now };
        this.reset();
    }

    // Local, chave ou fonte mudaram: nada do que havia vale mais.
    reset() {
        this._generation = (this._generation || 0) + 1;
        this._slots = new Map();        // "fonte|dado" -> {data, at, problem, offset}
        this._pending = new Map();      // consulta no ar -> senha; só a resposta da última vale
        this._plan = null;
    }

    // O idioma mudou: o que há continua na tela, sem os textos da fonte, até chegar a resposta nova.
    expire() {
        for (const [key, slot] of this._slots) {
            const data = key.endsWith("|now") && slot.data ? { ...slot.data, text: null } : slot.data;
            this._slots.set(key, { ...slot, data, expired: true });
        }
    }

    // Há consulta no ar?
    busy() {
        return this._pending.size > 0;
    }

    _slot(id, kind) {
        return this._slots.get(`${id}|${kind}`) || { data: undefined, at: 0, problem: null };
    }

    // force: o usuário pediu; nada guardado serve.
    refresh(plan_, { interval, force = false }) {
        this._plan = plan_;
        this._interval = interval;
        this._force = force;
        const byProvider = new Map();
        const want = (id, kind) => byProvider.set(id, [...(byProvider.get(id) || []), kind]);
        for (const [kind, p] of Object.entries(plan_)) {
            if (p.provider && !p.problem) want(p.provider, kind);
            else if (p.problem && p.fallback) want(p.fallback, kind);
        }
        for (const [id, kinds] of byProvider) this._fetch(id, kinds);
    }

    // Validade do dado, respeitando o intervalo mínimo da fonte.
    _validity(id, kind) {
        return Math.max(validity(kind, this._interval), this._env.cards[id].minMinutes || 0) * 60000;
    }

    _stale(id, kind) {
        const slot = this._slot(id, kind);
        if (this._force) return true;
        if (slot.expired) return true;
        if (slot.problem !== null) return !(slot.until > this._env.now());
        // 30 s de folga: o temporizador do ciclo dispara um pouco antes da hora.
        return slot.data === undefined || this._env.now() - slot.at >= this._validity(id, kind) - 30000;
    }

    _fetch(id, kinds) {
        const card = this._env.cards[id];
        for (const group of jobs(card, kinds)) {
            const due = group.filter((kind) => this._stale(id, kind));
            if (!due.length) {
                this._followUp(id, group);
                continue;
            }
            const key = `${id}|${group.join()}`;
            // O pedido do usuário não espera por uma consulta que pode estar travada.
            if (this._pending.has(key) && !this._force) continue;
            const ticket = this._ticket = (this._ticket || 0) + 1;
            this._pending.set(key, ticket);
            const generation = this._generation;
            const maxAge = this._force ? 0 : Math.min(...group.map((k) => this._validity(id, k))) - 30000;
            this._env.request(id, group, maxAge).then(({ value, at }) => {
                if (generation !== this._generation || this._pending.get(key) !== ticket) return;
                this._pending.delete(key);
                for (const kind of group) this._slots.set(`${id}|${kind}`, { data: value[kind], at, problem: null, offset: value.offset });
                this._followUp(id, group);
                this._env.changed();
            }).catch((error) => {
                if (generation !== this._generation || this._pending.get(key) !== ticket) return;
                this._pending.delete(key);
                const problem = this._env.problem(id, error);
                const until = this._env.now() + (BACKOFF[problem] || 0) * 60000;
                for (const kind of group) this._slots.set(`${id}|${kind}`, { ...this._slot(id, kind), problem, until });
                this._followUp(id, group);
                this._env.changed();
            });
        }
    }

    // A reserva só é consultada quando a fonte escolhida falha ou dá menos dias do que o popup mostra.
    // Tudo o que falta de uma vez vai numa consulta só.
    _followUp(id, kinds) {
        const wanted = new Map();
        for (const kind of kinds) {
            const p = this._plan && this._plan[kind];
            if (!p || id !== p.provider || !p.fallback) continue;
            const slot = this._slot(id, kind);
            if (slot.problem === null && !(kind === "days" && this._short(slot))) continue;
            wanted.set(p.fallback, [...(wanted.get(p.fallback) || []), kind]);
        }
        for (const [fallback, list] of wanted) this._fetch(fallback, list);
    }

    _short(slot) {
        if (!Array.isArray(slot.data)) return true;
        const today = new Date(this._env.now() + (slot.offset || 0)).toISOString().slice(0, 10);
        return slot.data.filter((d) => d.date > today).length < DAYS_WANTED;
    }

    // O que mostrar agora:
    //   data {dado: valor}, from {dado: fonte}, at {dado: ms}, offset,
    //   failures [{kind, provider, problem, replaced}] (replaced: a reserva ocupa o lugar),
    //   stale {dado: true} (vale o último recebido), pending {dado: true} (ainda sem resposta)
    view(plan_, interval) {
        const out = { data: {}, from: {}, at: {}, failures: [], stale: {}, pending: {}, offset: undefined };
        const now = this._env.now();
        // O tempo e as horas envelhecem; o resto é filtrado pela própria data ou muda devagar.
        const usable = (slot, kind) => slot.data !== undefined &&
            (!(kind === "now" || kind === "hours") || now - slot.at <= maxAgeMinutes(interval) * 60000);
        for (const [kind, p] of Object.entries(plan_)) {
            if (!p.provider) continue;
            const primary = this._slot(p.provider, kind);
            const reserve = p.fallback ? this._slot(p.fallback, kind) : null;
            const failed = p.problem || primary.problem;
            const fresh = !failed && usable(primary, kind);
            const good = reserve && !reserve.problem && usable(reserve, kind);
            let pick = null, id = null;
            if (fresh) [pick, id] = [primary, p.provider];
            else if (good) [pick, id] = [reserve, p.fallback];
            else if (!p.problem && usable(primary, kind)) [pick, id] = [primary, p.provider];
            else if (reserve && usable(reserve, kind)) [pick, id] = [reserve, p.fallback];
            if (failed) out.failures.push({ kind, provider: p.provider, problem: failed, replaced: Boolean(good) });
            const waiting = (slot) => slot && slot.data === undefined && !slot.problem;
            if (!pick) {
                if ((!failed && waiting(primary)) || (failed && waiting(reserve))) out.pending[kind] = true;
                continue;
            }
            let data = pick.data;
            if (kind === "days" && id === p.provider && reserve && reserve.problem && this._short(primary))
                out.fillFailed = p.fallback;
            // A fonte dá poucos dias: a reserva completa os que faltam.
            if (kind === "days" && id === p.provider && reserve && Array.isArray(reserve.data) && Array.isArray(data)) {
                const byDate = new Map(reserve.data.map((d) => [d.date, d]));
                const own = new Set(data.map((d) => d.date));
                if (reserve.data.some((d) => !own.has(d.date))) out.filled = p.fallback;
                for (const d of data) byDate.set(d.date, d);
                data = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
            }
            out.data[kind] = data;
            out.from[kind] = id;
            out.at[kind] = pick.at;
            if (id === p.provider && failed) out.stale[kind] = true;
            if (pick.problem) out.stale[kind] = true;
            if (Number.isFinite(pick.offset) && (out.offset === undefined || kind === "now")) out.offset = pick.offset;
        }
        return out;
    }
}

module.exports = { KINDS, DEFAULTS, FALLBACK, DAYS_WANTED, validity, selection, hasKeys, exclusive, plan, jobs, Engine };
