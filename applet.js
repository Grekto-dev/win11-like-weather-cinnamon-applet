// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const Main = imports.ui.main;
const { St, Gio, GLib, Clutter, Soup } = imports.gi;
const ByteArray = imports.byteArray;

// Fontes de dados: cada uma tem a ficha (.json) e o adaptador (.js) em providers/ (ver providers/CONTRACT.md).
const PROVIDERS = ["weatherapi", "openmeteo", "metno", "openweather", "visualcrossing", "pirateweather", "tomorrow",
    "meteosource", "accuweather", "apple", "inmet"];
// O require() do Cinnamon lê um arquivo por vez, com a tela inteira parada: num HD ocupado, estes arquivos
// levavam até 1,8 s. Pedidos antes todos juntos, levam 0,1 s, e o require() já os acha na memória.
const MODULES = ["i18n", "format", "fetchPolicy", "weatherMap", "alerts", "sun", "store", "httpcache", "engine", "content", "anim",
    "flyout"];
preload([...MODULES.map((m) => `${m}.js`), ...[].concat(...PROVIDERS.map((p) => [`providers/${p}.js`, `providers/${p}.json`]))]);

// require() recarrega estes módulos junto com o applet; por imports.* o Cinnamon manteria a versão
// antiga na memória até ser reiniciado.
const { tr, normalize } = require("./i18n");
const Policy = require("./fetchPolicy");
const Alerts = require("./alerts");
const Sun = require("./sun");
const Store = require("./store");
const HttpCache = require("./httpcache");
const Sources = require("./engine");
const Content = require("./content");
const { WeatherMenu, Flyout } = require("./flyout");

const UUID = "win11-weather@cinnamon";
const PANEL_ICON_SIZE = 24;
const PANEL_MARGIN = 4;             // margem do botão até a borda do painel
const NARROW_PANEL = 36;            // barra lateral mais estreita que isto precisa da margem para o texto
const SETTLE_MS = 600;              // a página de configurações grava várias chaves seguidas
const TOKEN_MINUTES = 30;           // validade em que se reaproveita o token assinado da Apple
// Minutos em que o aviso em vigor fica no botão da barra, a cada ciclo; no resto do tempo, a temperatura.
// No Windows, o aviso ficou uns 4 minutos e a temperatura mais de 30 (docs/REFERENCE.md).
const TURN = { alert: 3, cycle: 30 };

function preload(names) {
    const context = GLib.MainContext.new();
    context.push_thread_default();
    let pending = names.length;
    for (const name of names) {
        Gio.File.new_for_path(`${__dirname}/${name}`).load_contents_async(null, (file, res) => {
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
        this._requested = null;     // assinatura da última consulta feita
        this._context = null;       // local, chaves e idioma a que os dados recebidos se referem
        this._failures = 0;
        this._nearest = null;       // {query, place}: lugar mais próximo das coordenadas digitadas à mão
        this._finding = null;       // coordenadas cujo lugar está sendo procurado
        this._logged = new Map();   // fonte -> último motivo registrado no log
        this._apple = null;         // token assinado: {of, token, at}
        this._needsKeys = false;    // o aviso do popup pede para rever as chaves
        this._brands = new Map();   // endereço de logotipo -> arquivo baixado, ou null enquanto não há
        this._turnId = 0;
        this._busy = false;         // consulta pedida pelo usuário, ainda sem resposta

        this._httpSession = new Soup.Session();
        this._httpSession.timeout = 15;
        this._httpSession.user_agent = `win11-weather-cinnamon/${metadata.version} (+${metadata.website})`;

        this._loadCards();
        this._engine = new Sources.Engine({
            cards: this._cards, now: () => Date.now(),
            request: (id, kinds, maxAge) => this._request(id, kinds, maxAge),
            problem: (id, error) => this._problemOf(id, error),
            changed: () => this._onData(),
        });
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
        this.settings.bind("api-keys", "apiKeys", query);
        this.settings.bind("sources", "sources", query);
        this.settings.bind("location", "location", query);
        this.settings.bind("custom-latlon", "customLatLon", query);
        this.settings.bind("language", "language", () => this._onLanguageChanged());
        this.settings.bind("unit", "unit", () => this._render());
        this.settings.bind("panel-alerts", "panelAlerts", () => this._render());
        this.settings.bind("update-interval", "updateInterval", query);
        this.settings.bind("test-request", "testRequest", () => this._testProvider());
    }

    // ------------------------------------------------------------ fontes

    // As fichas já estão na memória (preload); uma fonte sem os dois arquivos fica de fora.
    _loadCards() {
        this._cards = {};
        for (const id of PROVIDERS) {
            try {
                const file = Gio.File.new_for_path(`${this.metadata.path}/providers/${id}.json`);
                this._cards[id] = JSON.parse(ByteArray.toString(file.load_contents(null)[1]));
            } catch (e) {
                global.logWarning(`[win11-weather] ficha da fonte ${id}: ${e.message}`);
            }
        }
    }

    _adapter(id) {
        return require(`./providers/${id}`);
    }

    // {fonte: {campo: valor}}. As duas chaves mais antigas continuam nas opções próprias.
    _keys() {
        const out = {};
        for (const id of Object.keys(this._cards)) {
            const stored = (this.apiKeys && this.apiKeys[id]) || {};
            out[id] = {};
            for (const field of this._cards[id].keys) out[id][field.id] = String(stored[field.id] || "").trim();
        }
        if (out.weatherapi) out.weatherapi.key = String(this.apiKey || "").trim();
        if (out.openmeteo) out.openmeteo.key = String(this.openMeteoKey || "").trim();
        return out;
    }

    _selection() {
        return Sources.selection(this.sources, this._cards);
    }

    _plan() {
        return Sources.plan(this._selection(), this._cards, this._keys(), this._place());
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

    // ------------------------------------------------------------ local

    _manualCoordinates() {
        const text = String(this.customLatLon || "").replace(/\s+/g, "");
        return /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(text) ? text : null;
    }

    // Coordenadas manuais ("lat,lon") têm prioridade; depois o local escolhido no seletor. Para as manuais,
    // país, município e nome vêm do lugar mais próximo no banco de locais (ver _findPlace).
    _place() {
        const manual = this._manualCoordinates();
        let lat, lon, found;
        if (manual) {
            [lat, lon] = manual.split(",").map(Number);
            found = this._nearest && this._nearest.query === manual ? this._nearest.place : null;
        } else {
            found = this.location || null;
            [lat, lon] = found ? [Number(found.lat), Number(found.lon)] : [NaN, NaN];
        }
        return {
            lat, lon, country: (found && found.country) || "", municipality: Alerts.municipality(found),
            label: (found && found.label) || (manual ? manual.replace(",", ", ") : ""),
        };
    }

    // No seletor o país e o município já vêm com o local. Para coordenadas digitadas à mão, só o banco de
    // locais sabe, e quem o lê é o Python.
    _findPlace(callback) {
        const query = this._manualCoordinates();
        const wanted = `${query} ${this._lang()}`;
        if (!query || (this._nearest && this._nearest.wanted === wanted)) {
            callback();
            return;
        }
        if (this._finding === query) return;
        this._finding = query;
        const done = (place) => {
            if (this._destroyed || this._finding !== query) return;
            this._finding = null;
            this._nearest = { query, wanted, place };
            if (this._manualCoordinates() === query) {
                this._render();
                callback();
            }
        };
        this._python(["locationdb.py", ...query.split(","), this._lang()], (ok, out, error) => {
            let place = null;
            try {
                place = ok ? JSON.parse(out) : null;
            } catch (e) {
                error = e.message;
            }
            if (!ok) this._log(error, "locationdb.py");
            done(place);
        });
    }

    // Roda um dos programas em Python do applet, sem parar o Cinnamon: callback(ok, saída, erro).
    _python([script, ...args], callback) {
        try {
            const process = Gio.Subprocess.new(["/usr/bin/python3", `${this.metadata.path}/${script}`, ...args],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
            process.communicate_utf8_async(null, null, (_process, res) => {
                try {
                    const [, out, err] = process.communicate_utf8_finish(res);
                    callback(process.get_successful(), out, String(err || "").trim().split("\n").pop());
                } catch (e) {
                    callback(false, "", e.message);
                }
            });
        } catch (e) {
            callback(false, "", e.message);
        }
    }

    // O que, mudando, invalida os dados já recebidos.
    _dataContext() {
        const place = this._place();
        return JSON.stringify([this._keys(), place.lat, place.lon]);
    }

    _signature() {
        return JSON.stringify([this._dataContext(), this._selection(), this._interval(), this._lang()]);
    }

    // A tela muda na hora; a rede espera o usuário terminar. O Cinnamon avisa "location" a cada
    // gravação de qualquer opção, por isso a comparação com a última consulta.
    _onQueryChanged() {
        if (this._destroyed) return;
        // Local ou chave novos: o dado anterior sai da tela já, sem esperar a consulta.
        const context = this._dataContext();
        if (this._context !== null && context !== this._context) {
            this._context = context;
            this._engine.reset();
            this._requested = null;
        }
        this._render();
        this._clearTimer("_settleId");
        this._settleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
            this._settleId = 0;
            if (this._view().failures.length || this._signature() !== this._requested) this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _onLanguageChanged() {
        if (this._destroyed) return;
        this._relabelContextMenu();
        this._engine.expire();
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
            if (this._view().failures.length || this._ageMinutes() > this._interval()) this._schedule(2);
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

    _view() {
        return this._engine.view(this._plan(), this._interval());
    }

    // Relógio de parede, porque o monotônico não conta o tempo suspenso.
    _ageMinutes(view = this._view()) {
        return view.at.now ? (Date.now() - view.at.now) / 60000 : Infinity;
    }

    // Tudo o que content.js precisa para escrever o painel e o popup.
    _snapshot() {
        const now = Date.now();
        const view = this._view();
        const place = this._place();
        // Sem a informação da fonte, o local está no fuso do computador.
        const offset = view.offset === undefined ? -new Date(now).getTimezoneOffset() * 60000 : view.offset;
        const date = new Date(now + offset).toISOString().slice(0, 10);
        const day = (view.data.days || []).find((d) => d.date === date);
        const computed = Sun.sunTimes(date, place.lat, place.lon);
        const chosen = this._selection().alerts;
        const missing = place.country === "BR" && !place.municipality && (chosen === "auto" || chosen === "inmet") &&
            !Sources.exclusive(this._selection(), this._cards);
        return {
            now, lang: this._lang(), unit: this.unit, use24h: this._use24h(), place: place.label, offset,
            data: view.data, from: view.from, at: view.at, stale: view.stale, pending: view.pending, filled: view.filled,
            fillFailed: view.fillFailed, logos: this._logos([...Object.values(view.from), view.from.alerts]),
            failures: view.failures.filter((f) => f.problem !== "noPlace"), cards: this._cards, busy: this._busy,
            sun: { sunrise: (day && day.sunrise) || computed.sunrise, sunset: (day && day.sunset) || computed.sunset },
            alerts: Alerts.group(view.data.alerts || [], now), alertsFrom: view.from.alerts || null,
            placeNote: missing ? "alertsNoPlace" : null,
        };
    }

    _render() {
        if (this._destroyed) return;
        const snapshot = this._snapshot();
        this._drawPanel(Content.panel(snapshot));
        const popup = Content.popup(snapshot);
        this._needsKeys = Boolean(popup.notice && popup.notice.action === "configure");
        this.flyout.relabel(this._tr("refresh"), this._tr("configure"));
        this._applyTone(this._menuProbe, this.flyout.actor);
        this.flyout.draw(popup);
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
            configure: () => leave(() => this.configureApplet(this._needsKeys ? 1 : 0)),
            open: (url) => leave(() => Gio.app_info_launch_default_for_uri(url, global.create_app_launch_context())),
        });
        this.menu.connect("open-state-changed", (_menu, open) => {
            if (open && !this._view().failures.length && this._ageMinutes() > this._interval()) this._refresh();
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

    // ------------------------------------------------------------ logotipos exigidos pelos termos
    // Não vão no repositório: o applet baixa o oficial do próprio provedor quando a fonte é usada, ou usa o
    // arquivo que o usuário escolheu (o provedor que bloqueia o download automático).

    _logos(ids) {
        const out = {};
        for (const id of new Set(ids)) {
            const logo = this._cards[id] && this._cards[id].logo;
            if (!logo) continue;
            const keys = this._keys()[id];
            const local = (path) => (path ? path.replace(/^file:\/\//, "") : null);
            out[id] = {
                width: logo.width, height: logo.height, plate: Boolean(logo.plate),
                light: logo.field ? local(keys[logo.field]) : this._brand(id, "light", logo.light),
                dark: logo.field ? local(keys[logo.darkField]) : this._brand(id, "dark", logo.dark),
            };
        }
        return out;
    }

    // Arquivo do logotipo, ou null enquanto baixa (o popup é redesenhado quando chegar). Uma tentativa por sessão.
    _brand(id, tone, address) {
        const url = typeof address === "string" ? address : address[this._lang()] || address.en;
        if (this._brands.has(url)) return this._brands.get(url);
        const folder = `${GLib.get_user_cache_dir()}/${UUID}/brands`;
        const path = `${folder}/${id}-${tone}-${url.split("/").pop()}`;
        const have = GLib.file_test(path, GLib.FileTest.EXISTS);
        this._brands.set(url, have ? path : null);
        if (have) return path;
        this._download(url, (bytes) => {
            if (this._destroyed) return;
            GLib.mkdir_with_parents(folder, 0o755);
            Gio.File.new_for_path(path).replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.NONE, null,
                (file, res) => {
                    try {
                        file.replace_contents_finish(res);
                    } catch (e) {
                        this._log(e.message, url);
                        return;
                    }
                    this._brands.set(url, path);
                    this._render();
                });
        });
        return null;
    }

    _download(url, callback) {
        const msg = Soup.Message.new("GET", url);
        const done = (status, bytes) => {
            if (status === 200 && bytes && bytes.get_size()) callback(bytes);
            else this._log(`HTTP ${status}`, url);
        };
        if (typeof this._httpSession.send_and_read_async === "function") {
            this._httpSession.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (session, res) => {
                try {
                    done(msg.get_status(), session.send_and_read_finish(res));
                } catch (e) {
                    done(0, null);
                }
            });
        } else {
            this._httpSession.queue_message(msg, (_session, message) => done(message.status_code, message.response_body_data));
        }
    }

    // force: o usuário pediu; nada guardado serve.
    _refresh(force = false) {
        if (this._destroyed) return;
        this._requested = this._signature();
        this._schedule(this._interval() * 60);
        const context = this._dataContext();
        if (context !== this._context) {
            this._context = context;
            this._engine.reset();
        }
        this._busy = force;
        this._render();
        this._findPlace(() => {
            this._engine.refresh(this._plan(), { interval: this._interval(), force });
            this._onData();
        });
    }

    // A cada resposta: redesenha e, sem mais nada no ar, decide se vale tentar de novo logo.
    _onData() {
        if (this._destroyed) return;
        if (!this._engine.busy()) {
            this._busy = false;
            const view = this._view();
            if (view.failures.some((f) => Policy.retriesSoon(f.problem))) {
                this._failures++;
                this._schedule(Policy.retryDelay(this._failures, this._interval()));
            } else this._failures = 0;
        }
        this._render();
    }

    _providerContext(id) {
        const place = this._place();
        const view = this._view();
        const keys = this._keys()[id];
        return {
            lat: place.lat, lon: place.lon, country: place.country, municipality: place.municipality,
            lang: this._lang(), now: Date.now(), keys,
            offset: view.offset === undefined ? -new Date().getTimezoneOffset() * 60000 : view.offset,
            isDay: (t) => Sun.isDay(t, place.lat, place.lon),
            appleToken: () => this._appleToken(keys),
        };
    }

    // Consulta de um grupo de dados, partilhada entre os applets (um por monitor).
    _request(id, kinds, maxAge) {
        const ctx = this._providerContext(id);
        const key = JSON.stringify([id, kinds, ctx.lat, ctx.lon, ctx.municipality, ctx.lang, ctx.keys]);
        return Store.get(key, maxAge, () => Date.now(), () => this._adapter(id).fetch(kinds, ctx, this._get(id, ctx.keys)));
    }

    _problemOf(id, error) {
        const adapter = this._adapter(id);
        const problem = error.problem || (error.status === 0 ? "network"
            : (adapter.problem && error.status && adapter.problem(error.status, error.body)) || Policy.classify(error.status));
        if (this._logged.get(id) !== problem) {
            this._logged.set(id, problem);
            this._log(error.message, error.url || id);
        }
        return problem;
    }

    // Token da Apple (assinatura com a chave privada do usuário, feita em Python).
    _appleToken(keys) {
        const of = JSON.stringify(keys);
        if (this._apple && this._apple.of === of && Date.now() - this._apple.at < TOKEN_MINUTES * 60000)
            return Promise.resolve(this._apple.token);
        return new Promise((resolve, reject) => {
            this._python(["providers/apple_jwt.py", keys.teamId, keys.serviceId, keys.keyId, keys.privateKey], (ok, out, error) => {
                if (ok && out.trim()) {
                    this._apple = { of, token: out.trim(), at: Date.now() };
                    resolve(this._apple.token);
                } else reject(Object.assign(new Error(error || "assinatura falhou"), { problem: "badKey" }));
            });
        });
    }

    // A função get() dos adaptadores: resolve com o JSON; em erro, rejeita com status (0 = rede) e body.
    // Nas fontes com "httpCache", respeita o Expires e o intervalo mínimo (ver httpcache.js).
    _get(id, keys) {
        const card = this._cards[id];
        // Nada de chave no log: nem os parâmetros, nem a chave que vai no caminho do endereço.
        const hide = (url) => Object.values(keys).filter(Boolean).reduce((u, k) => u.split(encodeURIComponent(k)).join("…"), Policy.redact(url));
        return (url, options = {}) => new Promise((resolve, reject) => {
            const cacheKey = card.httpCache && !options.method ? HttpCache.key(url, options.headers) : null;
            const entry = cacheKey ? HttpCache.lookup(cacheKey) : null;
            if (HttpCache.isFresh(entry, Date.now())) {
                resolve(HttpCache.copy(entry.body));
                return;
            }
            const floor = cacheKey ? HttpCache.minMinutes(card, this._place().country) : 0;
            const fail = (status, message, body) => reject(Object.assign(new Error(message), { status, body, url: hide(url) }));
            const finish = (status, text, error, header) => {
                if (error) {
                    fail(0, error.message);
                    return;
                }
                if (status === 304 && entry) {
                    resolve(HttpCache.save(cacheKey, { expires: header("Expires") }, Date.now(), floor));
                    return;
                }
                let body = null;
                try {
                    body = JSON.parse(text);
                } catch (e) {
                    body = null;
                }
                if (status < 200 || status >= 300) fail(status, `HTTP ${status}`, body);
                else if (body === null) reject(Object.assign(new Error("a resposta não é JSON"), { url: hide(url) }));
                else if (!cacheKey) resolve(body);
                else {
                    resolve(HttpCache.save(cacheKey, { body, expires: header("Expires"), lastModified: header("Last-Modified") },
                        Date.now(), floor));
                }
            };
            const msg = Soup.Message.new(options.method || "GET", url);
            if (!msg) {
                fail(0, "endereço inválido");
                return;
            }
            const headers = entry ? HttpCache.conditional(options.headers, entry) : options.headers || {};
            for (const [name, value] of Object.entries(headers)) msg.request_headers.append(name, value);
            const type = headers["Content-Type"] || "application/json";
            if (typeof this._httpSession.send_and_read_async === "function") {
                // libsoup 3
                if (options.body) msg.set_request_body_from_bytes(type, new GLib.Bytes(ByteArray.fromString(options.body)));
                this._httpSession.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (session, res) => {
                    let text = "";
                    let error = null;
                    try {
                        text = ByteArray.toString(session.send_and_read_finish(res).get_data() || new Uint8Array());
                    } catch (e) {
                        error = e;
                    }
                    finish(error ? 0 : msg.get_status(), text, error, (name) => msg.response_headers.get_one(name));
                });
            } else {
                // libsoup 2.4: códigos abaixo de 100 são falhas de transporte
                if (options.body) msg.set_request(type, Soup.MemoryUse.COPY, options.body);
                this._httpSession.queue_message(msg, (_session, message) => {
                    const status = message.status_code;
                    finish(status, message.response_body.data, status < 100 ? new Error(message.reason_phrase) : null,
                        (name) => message.response_headers.get_one(name));
                });
            }
        });
    }

    // O endereço vai sem os parâmetros, que podem levar a chave da API.
    _log(detail, url) {
        global.logWarning(`[win11-weather] ${detail || "resposta inesperada"} (${Policy.redact(url)})`);
    }

    // ------------------------------------------------------------ botão "Testar" da página de configurações

    // Consulta de verdade, sem nada guardado, cada grupo de dados da fonte pedida; o resultado vai para
    // "test-result", que a página observa.
    _testProvider() {
        const request = this.testRequest || {};
        const card = this._cards[request.id];
        if (this._destroyed || !card || request.nonce === this._tested) return;
        this._tested = request.nonce;
        const lines = [];
        const report = () => this.settings.setValue("test-result", { id: card.id, nonce: request.nonce, lines });
        const place = this._place();
        const keys = this._keys()[card.id];
        const problem = !Sources.hasKeys(card, this._keys()) ? "noKey"
            : card.countries && !card.countries.includes(place.country) ? "badLocation"
                : card.id === "inmet" && !place.municipality ? "noPlace" : null;
        const reason = (p) => this._tr("problem" + p[0].toUpperCase() + p.slice(1), card.name);
        if (problem) {
            lines.push({ kinds: card.provides, ok: false, text: reason(problem) });
            report();
            return;
        }
        let left = card.groups.length;
        const done = (kinds, ok, text) => {
            lines.push({ kinds, ok, text });
            if (--left === 0 && !this._destroyed) report();
        };
        for (const kinds of card.groups) {
            const ctx = this._providerContext(card.id);
            let answer;
            try {
                answer = this._adapter(card.id).fetch(kinds, ctx, this._get(card.id, keys));
            } catch (e) {
                answer = Promise.reject(e);
            }
            answer.then(() => done(kinds, true, "OK"), (error) => done(kinds, false, reason(this._problemOf(card.id, error))));
        }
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
        this._engine.reset();           // as respostas no ar não chegam mais a ninguém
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
