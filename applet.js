// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const Main = imports.ui.main;
const { St, Gio, GLib, Clutter, Pango, Soup } = imports.gi;
const ByteArray = imports.byteArray;

// require() recarrega estes módulos junto com o applet; por imports.* o Cinnamon manteria a versão
// antiga na memória até ser reiniciado.
const { tr, normalize, conditionText, aqiLabel, pollenLabel, windDirection } = require("./i18n");
const Format = require("./format");
const Policy = require("./fetchPolicy");
const WeatherMap = require("./weatherMap");

const UUID = "win11-weather@cinnamon";
const PANEL_ICON_SIZE = 24;
const PANEL_MARGIN = 4;             // margem do botão até a borda do painel
const NARROW_PANEL = 36;            // barra lateral mais estreita que isto precisa da margem para o texto
const MAX_ALERTS = 3;
const POLLEN_MINUTES = 60;          // a Open-Meteo atualiza o pólen uma vez por dia
const SETTLE_MS = 600;              // a página de configurações grava várias chaves seguidas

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
        this._pollen = null;        // {status: "ok"|"none"|"error", level, max}
        this._pollenQuery = null;
        this._pollenAt = 0;

        this._httpSession = new Soup.Session();
        this._httpSession.timeout = 15;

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
        this._themeId = this._theme.connect("changed", () => this._layoutPanel());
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
        this.actor.connect("style-changed", () => this._applyTone(this.actor, this._mainBox));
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

    _dataTime() {
        const epoch = this._lastWeather.current.last_updated_epoch;
        return Format.dateClock(new Date(epoch ? epoch * 1000 : this._lastOk), this._use24h());
    }

    _reason() {
        const p = this._problem || "network";
        return this._tr("problem" + p[0].toUpperCase() + p.slice(1));
    }

    _render() {
        if (this._destroyed) return;
        const state = this._state();
        if (state === "ready") {
            const cur = this._lastWeather.current;
            const temp = Format.temperature(cur.temp_c, cur.temp_f, this.unit);
            const cond = conditionText(this._lang(), cur.condition.code, cur.is_day);
            const tip = [this._placeName(), temp, cond].filter(Boolean).join(" • ");
            const short = this._isVertical() ? Format.temperature(cur.temp_c, cur.temp_f, this.unit, true) : temp;
            this._setPanel(WeatherMap.getConditionIcon(cur.condition.code, cur.is_day), short, cond);
            this.set_applet_tooltip(this._problem ? `${tip}\n${this._tr("staleSince", this._dataTime())}` : tip);
        } else if (state === "loading") {
            this._setPanel(null, this._isVertical() ? "…" : "", this._tr("loading"));
            this.set_applet_tooltip(this._tr("loading"));
        } else {
            this._setPanel("unavailable.svg", "", this._tr("offline"));
            this.set_applet_tooltip(this._reason());
        }
        this._fillMenu(state);
    }

    _setPanel(icon, temp, cond) {
        this._icon.visible = icon !== null;
        if (icon) this._icon.gicon = this._gicon(icon);
        this._tempLabel.set_text(temp);
        this._condLabel.set_text(cond);
        this._condLabel.style_class = temp ? "win11-weather-cond" : "win11-weather-offline";
        this._showPanelTexts();
    }

    // ------------------------------------------------------------ popup

    _buildMenu(orientation) {
        this._content = new St.BoxLayout({ style_class: "win11-popup-container", vertical: true });
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);
        this.menu.actor.connect("style-changed", () => this._applyTone(this.menu.actor, this._content));
        this.menu.connect("open-state-changed", (_menu, open) => {
            if (open && !this._problem && this._ageMinutes() > this._interval()) this._refresh();
        });

        // Rola só quando não cabe na tela: o Cinnamon limita a altura do popup, mas isso só funciona
        // se houver dentro dele uma parte que possa encolher.
        const scroll = new St.ScrollView({ x_fill: true, y_fill: true, overlay_scrollbars: true });
        scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        scroll.set_clip_to_allocation(true);
        // O item rolável não pode ter padding: o St redesenharia só parte dele ao rolar.
        const viewport = new St.BoxLayout({ vertical: true });
        viewport.add_child(this._content);
        scroll.add_actor(viewport);
        const bar = scroll.get_vscroll_bar();
        bar.connect("scroll-start", () => { this.menu.passEvents = true; });
        bar.connect("scroll-stop", () => { this.menu.passEvents = false; });

        const section = new PopupMenu.PopupMenuSection();
        section.actor.add_child(scroll);
        this.menu.addMenuItem(section);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._settingsItem = new PopupMenu.PopupMenuItem("");
        this._settingsItem.connect("activate", () => this.configureApplet());
        this.menu.addMenuItem(this._settingsItem);
        this._refreshItem = new PopupMenu.PopupMenuItem("");
        this._refreshItem.connect("activate", () => this._refresh());
        this.menu.addMenuItem(this._refreshItem);
    }

    _label(text, styleClass, wrap = false) {
        const label = new St.Label({ text: String(text), style_class: styleClass });
        if (wrap) {
            label.clutter_text.line_wrap = true;
            label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            label.y_align = Clutter.ActorAlign.CENTER;
        }
        return label;
    }

    // Coluna de textos com quebra de linha, de largura fixa (no CSS): a altura calculada pela área de
    // rolagem supõe a barra visível, e com largura variável sobraria uma linha em branco. Sem y_align:
    // com alinhamento vertical o Clutter reserva a altura de uma linha só, e o resto vaza da caixa.
    _textColumn(styleClass) {
        return new St.BoxLayout({ style_class: styleClass, vertical: true });
    }

    _svg(relPath, size) {
        return new St.Icon({
            gicon: this._gicon(relPath), icon_type: St.IconType.FULLCOLOR, icon_size: size,
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    _fillMenu(state) {
        this._settingsItem.setLabel(this._tr("openSettings"));
        this._settingsItem.actor.visible = state === "offline" && Policy.needsUser(this._problem);
        this._refreshItem.setLabel(this._tr(state === "offline" ? "retry" : "refresh"));
        this._content.destroy_all_children();
        if (state === "ready") this._fillWeather();
        else this._fillNotice(state);
        this._applyTone(this.menu.actor, this._content);
    }

    _fillNotice(state) {
        const row = new St.BoxLayout({ style_class: "win11-popup-header", vertical: false });
        const text = this._textColumn("win11-popup-header-text");
        if (state === "offline") {
            row.add_child(this._svg("unavailable.svg", 40));
            text.add_child(this._label(this._tr("offline"), "win11-popup-city"));
            text.add_child(this._label(this._reason(), "win11-popup-desc", true));
        } else {
            text.add_child(this._label(this._tr("loading"), "win11-popup-city"));
        }
        row.add_child(text);
        this._content.add_child(row);
    }

    _fillWeather() {
        const w = this._lastWeather;
        const cur = w.current;
        const lang = this._lang();
        const box = this._content;

        const header = new St.BoxLayout({ style_class: "win11-popup-header", vertical: false });
        header.add_child(this._svg(WeatherMap.getConditionIcon(cur.condition.code, cur.is_day), 52));
        const head = this._textColumn("win11-popup-header-text");
        head.add_child(this._label(this._placeName(), "win11-popup-city", true));
        head.add_child(this._label(Format.temperature(cur.temp_c, cur.temp_f, this.unit), "win11-popup-big-temp"));
        const sky = cur.condition.text || conditionText(lang, cur.condition.code, cur.is_day);
        head.add_child(this._label(sky, "win11-popup-desc", true));
        const feels = Format.temperature(cur.feelslike_c, cur.feelslike_f, this.unit);
        head.add_child(this._label(this._tr("feelsLike", feels), "win11-popup-desc"));
        header.add_child(head);
        box.add_child(header);

        for (const alert of this._alerts(w)) box.add_child(this._alertBox(alert));

        box.add_child(this._label(this._tr("details"), "win11-popup-section-title"));
        const from = windDirection(lang, cur.wind_dir);
        const wind = Format.speed(cur.wind_kph, cur.wind_mph, this.unit) + (from ? ` (${from})` : "");
        const rows = [
            this._row("insights/uv.svg", "uv", Format.decimal(cur.uv, lang)),
            this._row("insights/wind.svg", "wind", wind),
            this._row("insights/humidity.svg", "humidity", Format.percent(cur.humidity)),
            this._row("insights/visibility.svg", "visibility", Format.distance(cur.vis_km, cur.vis_miles, this.unit, lang)),
        ];
        const today = w.forecast && w.forecast.forecastday ? w.forecast.forecastday[0] : null;
        if (today && today.astro) {
            const h24 = this._use24h();
            rows.push(this._row("insights/sunrise.svg", "sun",
                `${Format.apiClock(today.astro.sunrise, h24)} / ${Format.apiClock(today.astro.sunset, h24)}`));
        }
        box.add_child(this._card(rows));

        box.add_child(this._label(this._tr("air"), "win11-popup-section-title"));
        const epa = cur.air_quality ? cur.air_quality["us-epa-index"] : null;
        box.add_child(this._card([
            this._row(epa >= 1 && epa <= 6 ? `air/aqi-${epa}.svg` : null, "aqi", aqiLabel(lang, epa)),
            this._row("air/pollen.svg", "pollen", this._pollenText()),
        ]));

        box.add_child(this._problem
            ? this._label(this._tr("staleSince", this._dataTime()), "win11-popup-stale")
            : this._label(this._tr("updatedAt", this._dataTime()), "win11-popup-footer"));
    }

    _card(rows) {
        const card = new St.BoxLayout({ style_class: "win11-popup-card", vertical: true });
        for (const row of rows) card.add_child(row);
        return card;
    }

    _row(icon, labelKey, value) {
        const row = new St.BoxLayout({ style_class: "win11-popup-row", vertical: false });
        if (icon) row.add_child(this._svg(icon, 18));
        row.add_child(this._label(`${this._tr(labelKey)}: `, "win11-popup-label"));
        row.add_child(this._label(value, "win11-popup-value"));
        return row;
    }

    _pollenText() {
        const p = this._pollen;
        if (!p || this._pollenQuery !== this._lastQuery) return "…";
        if (p.status === "ok") return this._tr("pollenValue", pollenLabel(this._lang(), p.level), p.max);
        return this._tr(p.status === "none" ? "pollenNoCoverage" : "pollenError");
    }

    // Alertas em vigor ou futuros, sem repetição, do mais grave para o menos grave.
    _alerts(w) {
        const all = w.alerts && Array.isArray(w.alerts.alert) ? w.alerts.alert : [];
        const rank = { red: 0, orange: 1, yellow: 2 };
        const seen = new Set();
        const valid = all.filter((a) => {
            const id = [a.event, a.severity, a.expires].join("|");
            const expires = Date.parse(a.expires);
            if (seen.has(id) || expires < Date.now()) return false;
            seen.add(id);
            return true;
        });
        valid.sort((a, b) => rank[WeatherMap.getAlertLevel(a.severity)] - rank[WeatherMap.getAlertLevel(b.severity)]);
        return valid.slice(0, MAX_ALERTS);
    }

    _alertBox(alert) {
        const level = WeatherMap.getAlertLevel(alert.severity);
        const row = new St.BoxLayout({ style_class: `win11-popup-alert win11-popup-alert-${level}`, vertical: false });
        row.add_child(this._svg(WeatherMap.getAlertIcon(alert.event, alert.severity), 22));
        const text = this._textColumn("win11-popup-alert-text");
        const until = Format.alertDeadline(alert.expires, new Date(), this._use24h(), this._lang());
        const title = alert.event || this._tr("alert");
        const detail = Format.excerpt(alert.desc || alert.headline, 180);
        const heading = this._label(until ? `${title} • ${this._tr("alertUntil", until)}` : title, "win11-popup-value", true);
        heading.y_expand = !detail;
        text.add_child(heading);
        if (detail) text.add_child(this._label(detail, "win11-popup-label", true));
        row.add_child(text);
        return row;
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

    _refresh() {
        if (this._destroyed) return;
        if (this._cancellable) this._cancellable.cancel();
        const cancellable = this._cancellable = new Gio.Cancellable();
        this._requested = this._signature();
        this._schedule(this._interval() * 60);

        if (!this._key(this.apiKey)) {
            this._fail("noKey");
            return;
        }
        const query = this._locationQuery();
        const url = this._weatherUrl("forecast.json", `&days=2&aqi=yes&alerts=yes&lang=${this._lang()}`);
        this._getJson(url, cancellable, (problem, data) => {
            if (problem || !data.location || !data.current || !data.current.condition) {
                this._fail(problem || "server");
                return;
            }
            this._problem = null;
            this._failures = 0;
            this._lastWeather = data;
            this._lastQuery = query;
            this._lastOk = Date.now();
            this._render();
            this._fetchPollen(query, data.location, cancellable);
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

    // O clima já está na tela: o pólen chega depois e só atualiza a própria linha.
    _fetchPollen(query, place, cancellable) {
        const known = this._pollen && this._pollenQuery === query && this._pollen.status !== "error";
        if (known && Date.now() - this._pollenAt < POLLEN_MINUTES * 60000) return;
        const url = this._openMeteoUrl("air-quality-api.open-meteo.com", "air-quality",
            `latitude=${place.lat}&longitude=${place.lon}` +
            "&current=alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen");
        this._getJson(url, cancellable, (problem, data) => {
            const summary = problem ? null : WeatherMap.summarizePollen(data.current);
            this._pollen = problem ? { status: "error" } : summary ? { status: "ok", ...summary } : { status: "none" };
            this._pollenQuery = query;
            this._pollenAt = Date.now();
            this._render();
        });
    }

    // callback(problema, dados): problema é null ou um motivo de fetchPolicy.js. Nada é chamado depois
    // de cancelado (nova consulta ou applet removido).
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
            const problem = error ? "network" : Policy.classify(status, body);
            if (problem !== this._problem) {
                const detail = error ? error.message : `HTTP ${status}`;
                global.logWarning(`[win11-weather] ${detail} (${Policy.redact(url)})`);
            }
            callback(problem, null, error ? error.message : `HTTP ${status}`);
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
        this._applyTone(this.actor, this._mainBox);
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
        for (const timer of ["_updateId", "_settleId", "_reopenId"]) this._clearTimer(timer);
        if (this._cancellable) this._cancellable.cancel();
        this._network.disconnect(this._networkId);
        this._theme.disconnect(this._themeId);
        this._desktop.disconnect(this._clockId);
        this.settings.finalize();
        this.menu.close(false);
        this.menuManager.removeMenu(this.menu);
        this.menu.destroy();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new Win11WeatherApplet(metadata, orientation, panelHeight, instanceId);
}
