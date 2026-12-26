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

// Traduz a resposta de erro da WeatherAPI.com (status HTTP + corpo {"error":{"code":…}}) no motivo.
// Códigos em https://www.weatherapi.com/docs/error-codes/
const KEY_CODES = [1002, 2006, 2008, 2009, 2010];       // ausente, inválida, desativada, sem acesso, bloqueada
const QUOTA_CODES = [2007, 2011];                       // cota mensal do plano, limite mensal da chave

function classify(status, body) {
    const code = body && body.error ? Number(body.error.code) : 0;
    if (QUOTA_CODES.includes(code)) return "quota";
    if (code === 1006) return "badLocation";
    if (KEY_CODES.includes(code) || status === 401) return "badKey";
    return "server";
}

// Problemas de configuração aparecem na hora, mesmo havendo dado anterior: quem acabou de digitar
// a chave ou o local precisa saber que não funcionou.
function needsUser(problem) {
    return ["noKey", "badKey", "badLocation"].includes(problem);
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
