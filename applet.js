// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const Main = imports.ui.main;
const { St, Gio, GLib, Clutter, Soup } = imports.gi;
const ByteArray = imports.byteArray;

// O require() do Cinnamon lê um arquivo por vez, com a tela inteira parada: num HD ocupado, estes módulos
// levavam até 1,8 s. Pedidos antes todos juntos, levam 0,1 s, e o require() já os acha na memória.
const MODULES = ["i18n", "format", "fetchPolicy", "weatherMap", "alerts", "forecast", "content", "anim", "flyout"];
preload(MODULES);

// require() recarrega estes módulos junto com o applet; por imports.* o Cinnamon manteria a versão
// antiga na memória até ser reiniciado.
const { tr, normalize } = require("./i18n");
const Policy = require("./fetchPolicy");
const WeatherMap = require("./weatherMap");
const Alerts = require("./alerts");
const Forecast = require("./forecast");
const Content = require("./content");
const { WeatherMenu, Flyout } = require("./flyout");

const UUID = "win11-weather@cinnamon";
const PANEL_ICON_SIZE = 24;
const PANEL_MARGIN = 4;             // margem do botão até a borda do painel
const NARROW_PANEL = 36;            // barra lateral mais estreita que isto precisa da margem para o texto
const SETTLE_MS = 600;              // a página de configurações grava várias chaves seguidas
// Validade, em minutos, das consultas que completam a principal. A Open-Meteo recalcula a previsão de hora
// em hora no máximo, e o pólen uma vez por dia; o INMET publica avisos a qualquer momento.
const FRESH = { pollen: 60, days: 60, alerts: 10 };
// Minutos em que o aviso em vigor fica no botão da barra, a cada ciclo; no resto do tempo, a temperatura.
// No Windows, o aviso ficou uns 4 minutos e a temperatura mais de 30 (docs/REFERENCE.md).
const TURN = { alert: 3, cycle: 30 };

function preload(names) {
    const context = GLib.MainContext.new();
    context.push_thread_default();
    let pending = names.length;
    for (const name of names) {
        Gio.File.new_for_path(`${__dirname}/${name}.js`).load_contents_async(null, (file, res) => {
            pending--;
            try {
                file.load_contents_finish(res);
            } catch (e) {
                // o require() do mesmo arquivo dirá o que houve
            }
        });
    }
    while (pending) context.iteration(true);
    context.pop_thread_default();
}

class Win11WeatherApplet extends Applet.Applet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.setAllowedLayout(Applet.AllowedLayout.BOTH);
        this.metadata = metadata;

        this._destroyed = false;
        this._gicons = new Map();
        this._updateId = 0;
        this._settleId = 0;
        this._reopenId = 0;
        this._settingsPid = 0;
        this._cancellable = null;
        this._requested = null;     // assinatura da última consulta feita
        this._problem = null;       // motivo da última falha (ver fetchPolicy.js) ou null
        this._failures = 0;
        this._lastWeather = null;
        this._lastQuery = null;     // local a que _lastWeather se refere
        this._lastOk = 0;
        this._extras = {};          // pollen, days, alerts: {query, at, data, failed}
        this._nearest = null;       // {query, code}: município das coordenadas digitadas à mão
        this._turnId = 0;
        this._busy = false;         // consulta pedida pelo usuário, ainda sem resposta

        this._httpSession = new Soup.Session();
        this._httpSession.timeout = 15;
        this._httpSession.user_agent = `win11-weather-cinnamon/${metadata.version} (+${metadata.website})`;

        this._bindSettings(instanceId);
        this._buildPanel();
        this._buildMenu(orientation);
        this._watchSystem();

        this._render();
        this._refresh();
    }

    // ------------------------------------------------------------ configurações
    // Página nativa do Cinnamon; ver settings-schema.json.

    _bindSettings(instanceId) {
        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        const query = () => this._onQueryChanged();
        this.settings.bind("api-key", "apiKey", query);
        this.settings.bind("openmeteo-key", "openMeteoKey", query);
        this.settings.bind("location", "location", query);
        this.settings.bind("custom-latlon", "customLatLon", query);
        this.settings.bind("language", "language", () => this._onLanguageChanged());
        this.settings.bind("unit", "unit", () => this._render());
        this.settings.bind("panel-alerts", "panelAlerts", () => this._render());
        this.settings.bind("update-interval", "updateInterval", query);
    }

    _lang() {
        return normalize(this.language);
    }

    _tr(key, ...args) {
        return tr(this._lang(), key, ...args);
    }

    _interval() {
        return Math.max(5, Number(this.updateInterval) || 15);
    }

    _key(value) {
        return String(value || "").trim();
    }

    // Coordenadas manuais ("lat,lon") têm prioridade; depois o local escolhido no seletor.
    _locationQuery() {
        const manual = this._manualCoordinates();
        if (manual) return manual;
        const loc = this.location;
        if (loc && isFinite(loc.lat) && isFinite(loc.lon)) return `${loc.lat},${loc.lon}`;
        return "auto:ip";
    }

    _manualCoordinates() {
        const text = String(this.customLatLon || "").replace(/\s+/g, "");
        return /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(text) ? text : null;
    }

    // O nome do seletor só vale quando é ele que define o local.
    _placeName() {
        if (!this._manualCoordinates() && this.location && this.location.label) return this.location.label;
        const place = this._lastWeather ? this._lastWeather.location : null;
        return place ? [place.name, place.region].filter(Boolean).join(", ") : "";
    }

    _signature() {
        return JSON.stringify([this._key(this.apiKey), this._key(this.openMeteoKey), this._locationQuery(),
            this._lang(), this._interval()]);
    }

    // A tela muda na hora; a rede espera o usuário terminar. O Cinnamon avisa "location" a cada
    // gravação de qualquer opção, por isso a comparação com a última consulta.
    _onQueryChanged() {
        if (this._destroyed) return;
        this._render();
        this._clearTimer("_settleId");
        this._settleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
            this._settleId = 0;
            if (this._problem || this._signature() !== this._requested) this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _onLanguageChanged() {
        if (this._destroyed) return;
        this._relabelContextMenu();
        this._onQueryChanged();
        this._reopenSettingsWindow();
    }

    _clearTimer(name) {
        if (this[name]) GLib.source_remove(this[name]);
        this[name] = 0;
    }

    // ------------------------------------------------------------ sistema

    _watchSystem() {
        // Rede de volta (Wi-Fi, fim da suspensão): atualiza logo, sem esperar o próximo ciclo.
        this._network = Gio.NetworkMonitor.get_default();
        this._networkId = this._network.connect("network-changed", (_monitor, available) => {
            if (!available || this._destroyed) return;
            if (this._problem || this._ageMinutes() > this._interval()) this._schedule(2);
        });
        // Tema ou tamanho do texto mudou: as duas linhas podem não caber mais na barra.
        this._theme = St.ThemeContext.get_for_stage(global.stage);
        this._themeId = this._theme.connect("changed", () => {
            this._layoutPanel();
            this._applyTone(this._menuProbe, this.flyout.actor);
        });
        this._desktop = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" });
        this._clockId = this._desktop.connect("changed::clock-use-24h", () => this._render());
    }

    _use24h() {
        return this._desktop.get_boolean("clock-use-24h");
    }

    // ------------------------------------------------------------ painel

    _buildPanel() {
        this._mainBox = new St.BoxLayout({ style_class: "win11-weather-box", vertical: false });
        this._icon = new St.Icon({
            icon_type: St.IconType.FULLCOLOR,
            icon_size: PANEL_ICON_SIZE,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._textBox = new St.BoxLayout({
            style_class: "win11-weather-text-box",
            vertical: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._tempLabel = new St.Label({ style_class: "win11-weather-temp", x_align: Clutter.ActorAlign.START });
        this._condLabel = new St.Label({ style_class: "win11-weather-cond", x_align: Clutter.ActorAlign.START });
        this._textBox.add_child(this._tempLabel);
        this._textBox.add_child(this._condLabel);
        this._mainBox.add_child(this._icon);
        this._mainBox.add_child(this._textBox);
        this.actor.add_child(this._mainBox);
        this.actor.connect("style-changed", () => this._onPanelStyle());
        this._layoutPanel();
    }

    _isVertical() {
        return this._orientation === St.Side.LEFT || this._orientation === St.Side.RIGHT;
    }

    // Barra horizontal: temperatura sobre a condição, ou lado a lado quando a barra é baixa demais
    // para duas linhas. Barra vertical: ícone sobre a temperatura (a condição fica na dica).
    _layoutPanel() {
        const vertical = this._isVertical();
        const thickness = this.panel ? this.panel.height / global.ui_scale : 0;     // 0: ainda fora da barra
        const room = thickness - 2 * PANEL_MARGIN;
        const sideMargin = thickness && thickness < NARROW_PANEL ? 1 : PANEL_MARGIN;
        this.actor.set_style(vertical ? `padding: 4px 0px; margin: 2px ${sideMargin}px;`
            : `padding: 0px 4px; margin: ${PANEL_MARGIN}px 2px;`);
        this._mainBox.set_vertical(vertical);
        this._icon.icon_size = thickness ? Math.max(12, Math.min(PANEL_ICON_SIZE, Math.floor(room))) : PANEL_ICON_SIZE;
        this._tempLabel.x_align = vertical ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.START;
        let stacked = true;
        if (!vertical && thickness && this.actor.get_stage()) {
            const lines = [this._tempLabel, this._condLabel].reduce((sum, l) => sum + l.get_preferred_height(-1)[1], 0);
            stacked = lines <= room * global.ui_scale;
        }
        this._textBox.set_vertical(stacked);
        this._textBox.style_class = stacked ? "win11-weather-text-box" : "win11-weather-text-line";
        this._showPanelTexts();
    }

    _showPanelTexts() {
        const vertical = this._isVertical();
        this._tempLabel.visible = this._tempLabel.get_text() !== "";
        this._condLabel.visible = !vertical;
        this._textBox.visible = this._tempLabel.visible || this._condLabel.visible;
    }

    // Alguns temas realçam o botão com uma cor viva (verde, azul): ali a cor do aviso não se lê.
    _onPanelStyle() {
        this._applyTone(this.actor, this._mainBox);
        if (!this.actor.get_stage()) return;
        const c = this.actor.get_theme_node().get_background_color();
        const vivid = c.alpha > 60 && Math.max(c.red, c.green, c.blue) - Math.min(c.red, c.green, c.blue) > 40;
        if (vivid) this._mainBox.add_style_class_name("wx-vivid");
        else this._mainBox.remove_style_class_name("wx-vivid");
    }

    // Tema claro ou escuro: vale a cor de texto que o próprio tema dá àquele lugar.
    _applyTone(source, target) {
        if (!source.get_stage()) return;
        const c = source.get_theme_node().get_foreground_color();
        const light = (0.2126 * c.red + 0.7152 * c.green + 0.0722 * c.blue) < 128;
        if (light) target.add_style_class_name("wx-light");
        else target.remove_style_class_name("wx-light");
    }

    // Os ícones acompanham o applet (tests/check_mapping.py garante que existem): nada de consultar o
    // disco aqui, porque isso pararia o Cinnamon inteiro enquanto um HD ocupado não respondesse.
    // A leitura antecipada, em segundo plano, deixa o arquivo em memória para quando o popup abrir;
    // sem ela, num HD, os ícones surgiam até 1 s depois do popup.
    _gicon(relPath) {
        let gicon = this._gicons.get(relPath);
        if (!gicon) {
            const file = Gio.File.new_for_path(`${this.metadata.path}/icons/${relPath}`);
            file.load_contents_async(null, (f, res) => {
                try {
                    f.load_contents_finish(res);
                } catch (e) {
                    global.logWarning(`[win11-weather] ${e.message}`);
                }
            });
            gicon = new Gio.FileIcon({ file });
            this._gicons.set(relPath, gicon);
        }
        return gicon;
    }

    // ------------------------------------------------------------ estado e desenho

    // Relógio de parede, porque o monotônico não conta o tempo suspenso.
    _ageMinutes() {
        return this._lastOk ? (Date.now() - this._lastOk) / 60000 : Infinity;
    }

    // "ready": há dado válido para o local atual; "loading": primeira consulta em andamento;
    // "offline": sem dado que possa ser mostrado.
    _state() {
        if (this._problem && Policy.needsUser(this._problem)) return "offline";
        if (this._lastWeather && this._lastQuery === this._locationQuery() &&
            Policy.isUsable(this._ageMinutes(), this._interval())) return "ready";
        return this._problem ? "offline" : "loading";
    }

    // Resposta guardada de uma consulta complementar, se for a do local atual.
    _extra(name, query) {
        const extra = this._extras[name];
        return extra && extra.query === query ? extra : { data: null, failed: false };
    }

    // Tudo o que content.js precisa para escrever o painel e o popup.
    _snapshot() {
        const now = Date.now();
        const state = this._state();
        const ready = state === "ready";
        const weather = ready ? this._lastWeather : null;
        const query = this._locationQuery();
        const [days, pollen] = [this._extra("days", query), this._extra("pollen", query)];
        const code = this._municipality();
        const warnings = this._extra("alerts", code);
        const inmet = Boolean(code);
        const official = inmet && warnings.data ? warnings.data : [];
        const brazil = weather !== null && weather.location.country === "Brazil";
        const epoch = ready ? weather.current.last_updated_epoch : 0;
        return {
            state, now, weather, busy: this._busy, problem: this._problem, needsUser: Policy.needsUser(this._problem),
            lang: this._lang(), unit: this.unit, use24h: this._use24h(), place: this._placeName(),
            dataTime: new Date(epoch ? epoch * 1000 : this._lastOk),
            days: days.data, daysFailed: days.failed, pollen: pollen.data, pollenFailed: pollen.failed,
            alerts: Alerts.group(official.length ? official : Alerts.fromWeatherApi(weather), now),
            alertsNote: warnings.failed ? "alertsError" : brazil && code === null ? "alertsNoPlace" : null, inmet,
        };
    }

    _render() {
        if (this._destroyed) return;
        const snapshot = this._snapshot();
        this._drawPanel(Content.panel(snapshot));
        this.flyout.relabel(this._tr("refresh"), this._tr("configure"));
        this.flyout.draw(Content.popup(snapshot));
        this._applyTone(this._menuProbe, this.flyout.actor);
    }

    // O aviso em vigor e o tempo se revezam no botão, como no Windows. O ciclo conta do início do aviso: ele
    // aparece assim que começa a valer, e os botões de dois monitores mostram sempre a mesma coisa.
    // Devolve se a vez é do aviso e quantos segundos faltam para a troca.
    _turn(since) {
        const [alert, cycle] = [TURN.alert * 60, TURN.cycle * 60];
        const elapsed = Math.max(0, (Date.now() - since) / 1000) % cycle;
        return elapsed < alert ? { alert: true, left: alert - elapsed } : { alert: false, left: cycle - elapsed };
    }

    _drawPanel(panel) {
        const alert = this.panelAlerts ? panel.alert : null;
        const turn = alert ? this._turn(alert.since) : null;
        const shown = turn && turn.alert ? alert : panel;
        this._icon.visible = shown.icon !== null;
        if (shown.icon) this._icon.gicon = this._gicon(shown.icon);
        this._tempLabel.set_text(this._isVertical() ? shown.short : shown.first);
        this._condLabel.set_text(shown.second);
        this._tempLabel.style_class = shown.level ? `win11-weather-temp win11-weather-${shown.level}` : "win11-weather-temp";
        this._condLabel.style_class = shown.first ? "win11-weather-cond" : "win11-weather-offline";
        this._showPanelTexts();
        this.set_applet_tooltip(panel.tip);

        // Próxima troca: fim da vez, ou um aviso que começa ou deixa de valer.
        this._clearTimer("_turnId");
        const waits = [turn && turn.left, panel.change && (panel.change - Date.now()) / 1000].filter((w) => w !== null);
        if (!waits.length) return;
        this._turnId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.max(1, Math.ceil(Math.min(...waits))), () => {
            this._turnId = 0;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ------------------------------------------------------------ popup

    _buildMenu(orientation) {
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new WeatherMenu(this, orientation);
        this.menuManager.addMenu(this.menu);
        const leave = (action) => {
            this.menu.close(true);
            action();
        };
        this.flyout = new Flyout(this.menu, {
            svg: (path, size) => this._svg(path, size),
            refresh: () => this._refresh(true),
            configure: () => leave(() => this.configureApplet()),
            open: (url) => leave(() => Gio.app_info_launch_default_for_uri(url, global.create_app_launch_context())),
        });
        this.menu.connect("open-state-changed", (_menu, open) => {
            if (open && !this._problem && this._ageMinutes() > this._interval()) this._refresh();
        });
        // O popup tem cores próprias; este ator invisível diz se os menus do tema em uso são claros.
        this._menuProbe = new St.Widget({ style_class: "menu", visible: false });
        Main.uiGroup.add_child(this._menuProbe);
    }

    // As horas passam e os avisos vencem entre uma consulta e outra.
    beforeOpen() {
        this._render();
    }

    _svg(relPath, size) {
        return new St.Icon({
            gicon: relPath ? this._gicon(relPath) : null, icon_type: St.IconType.FULLCOLOR, icon_size: size,
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    // ------------------------------------------------------------ rede

    _schedule(seconds) {
        this._clearTimer("_updateId");
        this._updateId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._updateId = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _weatherUrl(path, extra) {
        const key = encodeURIComponent(this._key(this.apiKey));
        return `https://api.weatherapi.com/v1/${path}?key=${key}&q=${encodeURIComponent(this._locationQuery())}${extra}`;
    }

    _openMeteoUrl(host, path, query) {
        const key = this._key(this.openMeteoKey);
        // Plano comercial da Open-Meteo: hosts "customer-*" + parâmetro apikey.
        const h = key ? `customer-${host}` : host;
        return `https://${h}/v1/${path}?${query}` + (key ? `&apikey=${encodeURIComponent(key)}` : "");
    }

    // force: o usuário pediu; vale também para as consultas complementares que ainda não venceram.
    _refresh(force = false) {
        if (this._destroyed) return;
        if (this._cancellable) this._cancellable.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();
        this._requested = this._signature();
        this._schedule(this._interval() * 60);
        this._fetchAlerts(cancellable, force);

        if (!this._key(this.apiKey)) {
            this._fail("noKey");
            return;
        }
        if (force !== this._busy) {
            this._busy = force;
            this._render();
        }
        const query = this._locationQuery();
        // O plano gratuito responde com três dias; os pagos, com o que for pedido.
        const url = this._weatherUrl("forecast.json", `&days=${Content.DAYS + 1}&aqi=yes&alerts=yes&lang=${this._lang()}`);
        this._getJson(url, cancellable, (problem, data, detail) => {
            this._busy = false;
            if (problem || !data.location || !data.current || !data.current.condition) {
                if (problem !== this._problem) this._log(detail, url);
                this._fail(problem || "server");
                return;
            }
            this._problem = null;
            this._failures = 0;
            this._lastWeather = data;
            this._lastQuery = query;
            this._lastOk = Date.now();
            this._render();
            this._fetchOpenMeteo(query, data, cancellable, force);
        });
    }

    _fail(problem) {
        this._problem = problem;
        if (Policy.retriesSoon(problem)) {
            this._failures++;
            this._schedule(Policy.retryDelay(this._failures, this._interval()));
        }
        this._render();
    }

    // Consulta que completa a principal. A última resposta boa do mesmo local continua valendo numa falha, e
    // só se pergunta de novo depois de `FRESH` minutos. parse() devolve null se a resposta não servir.
    _fetchExtra(name, query, url, cancellable, force, parse) {
        const old = this._extra(name, query);
        if (!force && old.data && !old.failed && Date.now() - old.at < FRESH[name] * 60000) return;
        this._getJson(url, cancellable, (problem, body, detail) => {
            const data = problem ? null : parse(body);
            if (data) this._extras[name] = { query, at: Date.now(), data, failed: false };
            else {
                if (!old.failed) this._log(detail, url);
                this._extras[name] = { query, at: old.at || 0, data: old.data, failed: true };
            }
            this._render();
        });
    }

    // O tempo de agora já está na tela: o pólen e os dias que faltam chegam depois.
    _fetchOpenMeteo(query, weather, cancellable, force) {
        const manual = /^(-?[\d.]+),(-?[\d.]+)$/.exec(query);
        const [lat, lon] = manual ? manual.slice(1) : [weather.location.lat, weather.location.lon];
        this._fetchExtra("pollen", query, this._openMeteoUrl("air-quality-api.open-meteo.com", "air-quality",
            `latitude=${lat}&longitude=${lon}` +
            "&current=alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen"),
        cancellable, force, (body) => ({ summary: WeatherMap.summarizePollen(body.current) }));
        if (Forecast.nextDays(weather, null, Date.now(), Content.DAYS).length === Content.DAYS) return;
        this._fetchExtra("days", query, this._openMeteoUrl("api.open-meteo.com", "forecast",
            Forecast.openMeteoQuery(lat, lon, Content.DAYS + 1)), cancellable, force, Forecast.fromOpenMeteo);
    }

    // Avisos do INMET: só no Brasil, e independentes da chave e do funcionamento da WeatherAPI.com.
    _fetchAlerts(cancellable, force) {
        this._findMunicipality(cancellable, (code) => {
            if (code) this._fetchExtra("alerts", code, Alerts.inmetUrl(code), cancellable, force, Alerts.fromInmet);
        });
    }

    // Código do município do local atual: null = não há; undefined = ainda procurando.
    _municipality() {
        const manual = this._manualCoordinates();
        if (!manual) return Alerts.municipality(this.location);
        return this._nearest && this._nearest.query === manual ? this._nearest.code : undefined;
    }

    // No seletor o município já vem com o local. Para coordenadas digitadas à mão, vale o do lugar mais
    // próximo no banco de locais, que só o Python lê.
    _findMunicipality(cancellable, callback) {
        const known = this._municipality();
        if (known !== undefined) {
            callback(known);
            return;
        }
        const query = this._manualCoordinates();
        const found = (place) => {
            this._nearest = { query, code: Alerts.municipality(place) };
            this._render();
            callback(this._nearest.code);
        };
        try {
            const argv = ["/usr/bin/python3", `${this.metadata.path}/locationdb.py`, ...query.split(",")];
            const process = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE);
            process.communicate_utf8_async(null, cancellable, (_process, res) => {
                if (this._destroyed || cancellable.is_cancelled()) return;
                try {
                    found(JSON.parse(process.communicate_utf8_finish(res)[1]));
                } catch (e) {
                    this._log(e.message, argv[1]);
                    found(null);
                }
            });
        } catch (e) {
            this._log(e.message, "python3");
            found(null);
        }
    }

    // O endereço vai sem os parâmetros, que levam a chave da API.
    _log(detail, url) {
        global.logWarning(`[win11-weather] ${detail || "resposta inesperada"} (${Policy.redact(url)})`);
    }

    // callback(problema, dados, detalhe): problema é null ou um motivo de fetchPolicy.js, e detalhe é o texto
    // para o log. Nada é chamado depois de cancelado (nova consulta ou applet removido).
    _getJson(url, cancellable, callback) {
        const finish = (status, text, error) => {
            if (this._destroyed || (cancellable && cancellable.is_cancelled())) return;
            let body = null;
            try {
                body = JSON.parse(text);
            } catch (e) {
                body = null;
            }
            if (!error && status === 200 && body) {
                callback(null, body);
                return;
            }
            callback(error ? "network" : Policy.classify(status, body), null, error ? error.message : `HTTP ${status}`);
        };

        const msg = Soup.Message.new("GET", url);
        if (typeof this._httpSession.send_and_read_async === "function") {
            // libsoup 3
            this._httpSession.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (session, res) => {
                let text = "";
                let error = null;
                try {
                    text = ByteArray.toString(session.send_and_read_finish(res).get_data() || new Uint8Array());
                } catch (e) {
                    error = e;
                }
                finish(error ? 0 : msg.get_status(), text, error);
            });
        } else {
            // libsoup 2.4: códigos abaixo de 100 são falhas de transporte
            this._httpSession.queue_message(msg, (_session, message) => {
                const status = message.status_code;
                finish(status, message.response_body.data, status < 100 ? new Error(message.reason_phrase) : null);
            });
        }
    }

    // ------------------------------------------------------------ botões da página de configurações

    _openWeatherApiSite() {
        Gio.app_info_launch_default_for_uri("https://www.weatherapi.com/signup.aspx", global.create_app_launch_context());
    }

    _testKeys() {
        const report = (lines) => Main.notify(this.metadata.name, lines.join("\n"));
        if (!this._key(this.apiKey)) {
            report([`WeatherAPI.com: ${this._tr("testMissing")}`]);
            return;
        }
        const verdict = (problem, data, detail) => {
            if (problem) return this._tr("testFailed", detail);
            return data.current ? "OK" : this._tr("testInvalid");
        };
        this._getJson(this._weatherUrl("current.json", ""), null, (...weather) => {
            const url = this._openMeteoUrl("air-quality-api.open-meteo.com", "air-quality",
                "latitude=0&longitude=0&current=grass_pollen");
            this._getJson(url, null, (...pollen) => {
                report([`WeatherAPI.com: ${verdict(...weather)}`, `Open-Meteo: ${verdict(...pollen)}`]);
            });
        });
    }

    // ------------------------------------------------------------ janela de configurações
    // É outro programa, cujos textos ficam fixos ao abrir: abre no idioma do applet e reabre quando
    // o idioma muda.

    _settingsWindows() {
        return global.display.list_windows(0).filter((w) =>
            w.get_wm_class() === "Xlet-settings.py" && w.get_title() === this.metadata.name);
    }

    _ownSettingsWindow() {
        return this._settingsWindows().find((w) => this._settingsPid && w.get_pid() === this._settingsPid) || null;
    }

    _reopenSettingsWindow() {
        const open = this._settingsWindows();
        const win = this._ownSettingsWindow() || (open.length === 1 ? open[0] : null);
        if (!win) return;
        win.delete(global.get_current_time());
        let tries = 0;
        this._clearTimer("_reopenId");
        this._reopenId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            if (this._settingsWindows().includes(win) && ++tries < 30) return GLib.SOURCE_CONTINUE;
            this._reopenId = 0;
            this.configureApplet();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A página procura as traduções em ~/.local/share/locale: põe ali o catálogo que acompanha o applet.
    _installLocale() {
        const rel = ["locale", "pt_BR", "LC_MESSAGES", `${UUID}.mo`];
        const src = Gio.File.new_for_path(GLib.build_filenamev([this.metadata.path, ...rel]));
        const dest = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), ...rel]));
        const attempt = (fn) => {
            try {
                fn();
            } catch (e) {
                global.logWarning(`[win11-weather] ${e.message}`);
            }
        };
        src.load_contents_async(null, (_file, read) => attempt(() => {
            const data = new GLib.Bytes(src.load_contents_finish(read)[1]);
            GLib.mkdir_with_parents(dest.get_parent().get_path(), 0o755);
            dest.replace_contents_bytes_async(data, null, false, Gio.FileCreateFlags.NONE, null,
                (_f, written) => attempt(() => dest.replace_contents_finish(written)));
        }));
    }

    configureApplet(tab = 0) {
        const open = this._ownSettingsWindow();
        if (open) {
            Main.activateWindow(open, global.get_current_time());
            return;
        }
        try {
            const env = GLib.environ_setenv(GLib.get_environ(), "LANGUAGE", this._lang() === "pt" ? "pt_BR" : "en", true);
            const argv = ["xlet-settings", "applet", UUID, "-i", String(this.instance_id), "-t", String(tab)];
            const [ok, pid] = GLib.spawn_async(null, argv, env, GLib.SpawnFlags.SEARCH_PATH, null);
            this._settingsPid = ok ? pid : 0;
        } catch (e) {
            super.configureApplet(tab);
        }
    }

    // ------------------------------------------------------------ ganchos do Cinnamon

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_applet_added_to_panel() {
        this._layoutPanel();
        this._onPanelStyle();
        this._installLocale();
    }

    on_panel_height_changed() {
        this._layoutPanel();
    }

    on_orientation_changed() {
        if (!this._mainBox) return;         // chamado ainda na construção
        this._layoutPanel();
        this._render();
    }

    // O Cinnamon monta o menu de contexto no idioma do sistema.
    finalizeContextMenu() {
        super.finalizeContextMenu();
        this._relabelContextMenu();
    }

    _relabelContextMenu() {
        const set = (item, text) => {
            if (item && item.label) item.label.set_text(text);
        };
        set(this.context_menu_item_about, this._tr("about"));
        set(this.context_menu_item_configure, this._tr("configure"));
        set(this.context_menu_item_remove, this._tr("remove", this.metadata.name));
    }

    on_applet_removed_from_panel() {
        this._destroyed = true;
        for (const timer of ["_updateId", "_settleId", "_reopenId", "_turnId"]) this._clearTimer(timer);
        if (this._cancellable) this._cancellable.cancel();
        this._network.disconnect(this._networkId);
        this._theme.disconnect(this._themeId);
        this._desktop.disconnect(this._clockId);
        this.settings.finalize();
        this.menu.close(false);
        this.menuManager.removeMenu(this.menu);
        this.menu.destroy();
        this._menuProbe.destroy();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new Win11WeatherApplet(metadata, orientation, panelHeight, instanceId);
}
