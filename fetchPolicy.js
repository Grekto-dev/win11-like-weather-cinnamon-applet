// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Regras de atualização: o que fazer quando a consulta falha e por quanto tempo o último dado vale.
// Funções puras: nada aqui depende do Cinnamon.

// Uma falha momentânea (DNS, Wi-Fi trocando de rede, volta da suspensão) se resolve em segundos;
// esperar o intervalo inteiro deixava o painel em "Sem conexão" por 10 a 15 minutos.
const RETRY_SECONDS = [10, 30, 60, 120, 300];

function retryDelay(failures, intervalMinutes) {
    const step = RETRY_SECONDS[Math.min(Math.max(failures, 1), RETRY_SECONDS.length) - 1];
    return Math.min(step, intervalMinutes * 60);
}

// Minutos em que o último dado recebido ainda pode ser mostrado durante uma falha.
function maxAgeMinutes(intervalMinutes) {
    return Math.max(60, intervalMinutes + 30);
}

// Idade negativa (o ajuste automático da hora recuou o relógio) conta como dado recente.
function isUsable(ageMinutes, intervalMinutes) {
    return ageMinutes <= maxAgeMinutes(intervalMinutes);
}

// Motivo de um erro HTTP quando o adaptador da fonte não diz outro (ver providers/CONTRACT.md).
function classify(status) {
    if (status === 401) return "badKey";
    if (status === 402 || status === 403) return "plan";
    if (status === 429) return "quota";
    return "server";
}

// Problemas de configuração aparecem na hora, mesmo havendo dado anterior: quem acabou de digitar
// a chave ou o local precisa saber que não funcionou.
function needsUser(problem) {
    return ["noKey", "badKey", "badLocation", "plan"].includes(problem);
}

function retriesSoon(problem) {
    return problem === "network" || problem === "server";
}

// Endereço para o log sem os parâmetros: a chave da API vai na query string.
function redact(url) {
    return String(url).split("?")[0];
}

module.exports = {
    RETRY_SECONDS, retryDelay, maxAgeMinutes, isUsable, classify, needsUser, retriesSoon, redact,
};
