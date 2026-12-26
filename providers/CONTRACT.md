# Contrato das fontes de dados

Cada fonte são **dois arquivos** nesta pasta e **um teste**:

- `providers/<id>.json`: a ficha, lida pelo applet (JS) e pela aba de configurações (Python);
- `providers/<id>.js`: a busca e a tradução para o formato comum;
- `tests/providers/<id>.test.js`: testes com respostas no formato da documentação oficial.

`openmeteo.json`, `openmeteo.js` e `tests/providers/openmeteo.test.js` são o modelo.

## Regras do `.js`

- Roda no motor do Cinnamon (cjs/SpiderMonkey) e no Node. **Sem `require`**, sem `imports`, sem APIs do Node ou do
  navegador (`URL`, `URLSearchParams`, `fetch`, `Buffer`, `setTimeout`, `Intl` com fuso nomeado). `async/await`,
  `Map`, `Date` e `JSON` podem.
- Só `module.exports = { fetch, problem };` (`problem` é opcional).
- Nunca escrever em log, nem devolver em texto, a chave ou uma URL com a chave.
- Primeiras duas linhas: `// SPDX-License-Identifier: GPL-3.0-or-later` e `// Copyright (C) 2026 Grekto-dev`, e uma
  linha com o endereço da documentação oficial usada. Comentários em português.

## `fetch(kinds, ctx, get)` → Promise

`kinds` é um subconjunto de **um** dos `groups` da ficha; a resposta traz exatamente essas chaves (mais `offset`,
opcional). Cada grupo é pedido à parte, para a falha de um não derrubar os outros: coloque em grupos diferentes o que
vem de requisições diferentes ou o que pode ser negado pelo plano.

`ctx`:

| campo | significado |
|---|---|
| `lat`, `lon` | números |
| `lang` | `"pt"` ou `"en"` |
| `now` | agora, em ms |
| `offset` | diferença conhecida entre o relógio do local e o UTC, em ms (pode ser a do computador) |
| `country` | `"BR"`, `"PT"`… ou `""` |
| `keys` | `{<id do campo da ficha>: valor}`, já sem espaços |
| `isDay(ms)` | dia ou noite no local, calculado pelo sol, para quando a API não informa |

`get(url, {headers, method, body})` faz a requisição e resolve com o **JSON já decodificado** (corpo `body` é texto).
Em erro HTTP, de rede ou de JSON, rejeita: deixe a exceção passar. O applet envia `User-Agent` identificado.
Se a resposta vier 200 mas sem a estrutura esperada, lance `new Error("…")` sem incluir a resposta inteira.
Ausência de dado não é zero: use `null`.

## `problem(status, body)` → motivo ou null

Traduz o erro HTTP desta API (conforme a documentação) para: `"badKey"`, `"quota"` (limite do plano estourado),
`"plan"` (o plano da chave não inclui este dado), `"badLocation"` ou `"server"`. `null` usa a regra geral (401 →
badKey, 402/403 → plan, 429 → quota, resto → server).

## Formato comum

Unidades sempre: °C, km/h, km, %, instantes em **ms** desde 1970 (UTC). Datas são as do **local**.

```
offset: ms | (ausente)        // local - UTC, se a API informar
now: {
  time: ms, tempC: n, feelsC: n|null, code: CÓDIGO, isDay: bool, text: string|null (no idioma ctx.lang),
  windKph: n|null, windDeg: 0..360|null (de onde sopra), humidity: n|null, visibilityKm: n|null, uv: n|null
}
hours: [ { time: ms (início do passo), tempC, code, isDay, rain: 0..100|null } ]
       // crescente; da hora atual em diante, pelo menos 8 passos; de 1 h quando a API permitir (3 h é aceito)
days:  [ { date: "AAAA-MM-DD", code, maxC, minC, rain: 0..100|null, sunrise: ms|null, sunset: ms|null } ]
       // crescente; de hoje em diante, até 8. Sem nascer/pôr do sol: null (o applet calcula)
air:     { epa: 1..6 } | null           // categoria da US EPA; null = sem medição para o local
pollen:  { level: "low"|"moderate"|"high"|"veryHigh", value: n|null, unit: "grains"|"upi" } | null   // null = sem cobertura
alerts:  [ { event: string, danger: "" , level: "red"|"orange"|"yellow", start: ms|null, end: ms|null,
             text: string, url: string (https ou "") } ]                    // [] = nenhum aviso
```

`level` dos avisos: severidade CAP Extreme → red, Severe → orange, o resto → yellow.

## `CÓDIGO` do tempo

São os códigos da WeatherAPI.com (o applet tem ícone e texto para cada um). Traduza os da sua API para o mais próximo:

1000 céu limpo · 1003 parcialmente nublado · 1006 nublado · 1009 encoberto · 1030 névoa · 1063 chuva isolada ·
1066 neve isolada · 1069 chuva com neve isolada · 1072 garoa congelante isolada · 1087 trovoada possível ·
1114 neve soprada · 1117 nevasca · 1135 neblina · 1147 neblina gelada · 1150 garoa fraca isolada · 1153 garoa fraca ·
1168 garoa congelante · 1171 garoa congelante forte · 1180 chuva fraca isolada · 1183 chuva fraca ·
1186 chuva moderada às vezes · 1189 chuva moderada · 1192 chuva forte às vezes · 1195 chuva forte ·
1198 chuva congelante fraca · 1201 chuva congelante moderada/forte · 1204 chuva com neve fraca ·
1207 chuva com neve moderada/forte · 1210 neve fraca isolada · 1213 neve fraca · 1216 neve moderada isolada ·
1219 neve moderada · 1222 neve forte isolada · 1225 neve forte · 1237 granizo/gelo em grãos ·
1240 pancada de chuva fraca · 1243 pancada moderada/forte · 1246 pancada torrencial · 1249 pancada de chuva com
neve fraca · 1252 idem moderada/forte · 1255 pancada de neve fraca · 1258 idem moderada/forte · 1261 pancada de
gelo em grãos fraca · 1264 idem moderada/forte · 1273 chuva fraca com trovoada · 1276 chuva moderada/forte com
trovoada · 1279 neve fraca com trovoada · 1282 neve moderada/forte com trovoada

## A ficha `.json`

```json
{
  "id": "openmeteo",
  "name": "Open-Meteo",
  "provides": ["now", "hours", "days", "air", "pollen"],
  "groups": [["now", "hours", "days"], ["air", "pollen"]],
  "keys": [{"id": "key", "label": {"pt": "Chave (só plano comercial)", "en": "Key (commercial plan only)"},
            "optional": true}],
  "signup": "https://…",                       // onde obter a chave ("" se não há)
  "site": "https://open-meteo.com/",            // para o link de crédito no popup
  "credit": "Open-Meteo",                       // texto do crédito exigido pelos termos
  "terms": "https://…",                         // termos de uso
  "notes": {"pt": "…", "en": "…"}               // 1–2 frases: limites do plano grátis, cartão, licença, ressalvas
}
```

`provides` lista só o que a API realmente entrega (mesmo que em plano pago: diga isso em `notes`). Campo de arquivo
(chave privada) usa `"type": "file"`. `optional: true` quer dizer que a fonte funciona sem o campo.

## Fidelidade

Endereços, parâmetros, nomes de campos, códigos de tempo e de erro, limites e exigências de crédito vêm da
**documentação oficial**, lida agora; nada de memória. O que a documentação não disser fica dito como não confirmado
no relatório final. Sem chave da fonte, não faça requisições reais a ela: os testes usam respostas montadas como os
exemplos da documentação.
