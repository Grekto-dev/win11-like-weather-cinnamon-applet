const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Clutter = imports.gi.Clutter;
const Mainloop = imports.mainloop;
const Soup = imports.gi.Soup;
const ByteArray = imports.byteArray;

const UUID = "win11-weather@cinnamon";
const APPLET_DIR = imports.ui.appletManager.appletMeta[UUID].path;
const WeatherMap = imports.ui.appletManager.applets[UUID].weatherMap;

function getConditionTextPt(code, isDay) {
    const day = Boolean(isDay);
    const map = {
        1000: day ? "Ensolarado" : "Limpo",
        1003: "Parc. nublado",
        1006: "Nublado",
        1009: "Encoberto",
        1030: "Névoa",
        1063: "Chuva fraca",
        1066: "Neve fraca",
        1069: "Chuva/neve leve",
        1072: "Garoa congelante",
        1087: "Trovoada",
        1114: "Neve com vento",
        1117: "Nevasca",
        1135: "Nevoeiro",
        1147: "Nevoeiro",
        1150: "Garoa",
        1153: "Garoa",
        1168: "Garoa congelante",
        1171: "Garoa congelante",
        1180: "Chuva fraca",
        1183: "Chuva fraca",
        1186: "Chuva",
        1189: "Chuva",
        1192: "Chuva forte",
        1195: "Chuva forte",
        1198: "Chuva congelante",
        1201: "Chuva congelante",
        1204: "Chuva/neve leve",
        1207: "Chuva e neve",
        1210: "Neve fraca",
        1213: "Neve fraca",
        1216: "Neve",
        1219: "Neve",
        1222: "Neve forte",
        1225: "Neve forte",
        1237: "Granizo",
        1240: "Chuva fraca",
        1243: "Chuva",
        1246: "Chuva forte",
        1249: "Chuva/neve leve",
        1252: "Chuva e neve",
        1255: "Neve fraca",
        1258: "Neve forte",
        1261: "Granizo leve",
        1264: "Granizo",
        1273: "Trovoada",
        1276: "Tempestade",
        1279: "Trovoada/neve",
        1282: "Tempestade/neve"
    };
    return map[code] || (day ? "Parc. nublado" : "Pred. limpo");
}

function getConditionTextEn(code, isDay) {
    const day = Boolean(isDay);
    const map = {
        1000: day ? "Sunny" : "Clear",
        1003: "Partly cloudy",
        1006: "Mostly cloudy",
        1009: "Overcast",
        1030: "Mist",
        1063: "Light rain",
        1066: "Light snow",
        1069: "Light rain/snow",
        1072: "Freezing drizzle",
        1087: "Thunderstorm",
        1114: "Blowing snow",
        1117: "Blizzard",
        1135: "Fog",
        1147: "Freezing fog",
        1150: "Drizzle",
        1153: "Drizzle",
        1168: "Freezing drizzle",
        1171: "Freezing drizzle",
        1180: "Light rain",
        1183: "Light rain",
        1186: "Rain",
        1189: "Rain",
        1192: "Heavy rain",
        1195: "Heavy rain",
        1198: "Freezing rain",
        1201: "Freezing rain",
        1204: "Light sleet",
        1207: "Sleet",
        1210: "Light snow",
        1213: "Light snow",
        1216: "Snow",
        1219: "Snow",
        1222: "Heavy snow",
        1225: "Heavy snow",
        1237: "Hail",
        1240: "Light rain",
        1243: "Rain showers",
        1246: "Heavy rain",
        1249: "Light rain/snow",
        1252: "Rain and snow",
        1255: "Light snow",
        1258: "Heavy snow",
        1261: "Light hail",
        1264: "Hail",
        1273: "Thunderstorm",
        1276: "Heavy t-storm",
        1279: "Snow/thunder",
        1282: "Heavy snow/t-storm"
    };
    return map[code] || (day ? "Partly cloudy" : "Mostly clear");
}

function Win11WeatherApplet(metadata, orientation, panelHeight, instanceId) {
    this._init(metadata, orientation, panelHeight, instanceId);
}

Win11WeatherApplet.prototype = {
    __proto__: Applet.Applet.prototype,

    _init: function (metadata, orientation, panelHeight, instanceId) {
        Applet.Applet.prototype._init.call(this, orientation, panelHeight, instanceId);

        this._httpSession = new Soup.Session();
        this._httpSession.timeout = 15;
        this._timerId = null;
        this._lastWeather = null;
        this._lastPollen = null;

        // Settings
        this._instanceId = instanceId;
        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        this.settings.bind("api-key", "apiKey", this._onSettingsChanged);
        this.settings.bind("language", "language", this._onSettingsChanged);
        this.settings.bind("country", "country", this._onSettingsChanged);
        this.settings.bind("state", "state", this._onSettingsChanged);
        this.settings.bind("city", "city", this._onSettingsChanged);
        this.settings.bind("custom-city", "customCity", this._onSettingsChanged);
        this.settings.bind("custom-latlon", "customLatLon", this._onSettingsChanged);
        this.settings.bind("unit", "unit", this._onSettingsChanged);
        this.settings.bind("update-interval", "updateInterval", this._onSettingsChanged);

        // Taskbar UI (icon on the left, temperature + condition stacked on the right)
        this._mainBox = new St.BoxLayout({ style_class: "win11-weather-box", vertical: false });
        this._icon = new St.Icon({
            icon_name: "action-unavailable-symbolic",
            icon_type: St.IconType.SYMBOLIC,
            icon_size: 24,
            style_class: "win11-weather-icon"
        });

        this._textBox = new St.BoxLayout({
            style_class: "win11-weather-text-box",
            vertical: true,
            y_align: Clutter.ActorAlign.CENTER
        });
        this._tempLabel = new St.Label({
            text: "",
            style_class: "win11-weather-temp",
            x_align: Clutter.ActorAlign.START
        });
        this._condLabel = new St.Label({
            text: "Sem conexão",
            style_class: "win11-weather-offline",
            x_align: Clutter.ActorAlign.START
        });

        this._textBox.add_actor(this._tempLabel);
        this._textBox.add_actor(this._condLabel);
        this._mainBox.add_actor(this._icon);
        this._mainBox.add_actor(this._textBox);
        this.actor.add_actor(this._mainBox);
        this.actor.set_style("padding: 0px 4px; margin: 4px 2px;");

        // Popup Menu
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        this._showOffline("Sem conexão");
        this._scheduleUpdate(true);
    },

    on_applet_clicked: function () {
        this.menu.toggle();
    },

    on_applet_removed_from_panel: function () {
        if (this._timerId) {
            Mainloop.source_remove(this._timerId);
            this._timerId = null;
        }
    },

    _onSettingsChanged: function () {
        this._scheduleUpdate(true);
    },

    _scheduleUpdate: function (immediate) {
        if (this._timerId) {
            Mainloop.source_remove(this._timerId);
            this._timerId = null;
        }
        if (immediate) {
            this._fetchAll();
        }
        const mins = Math.max(5, this.updateInterval || 15);
        this._timerId = Mainloop.timeout_add_seconds(mins * 60, () => {
            this._fetchAll();
            return true;
        });
    },

    _getSvgGIcon: function (relPath) {
        const fullPath = `${APPLET_DIR}/icons/${relPath}`;
        const file = Gio.file_new_for_path(fullPath);
        if (file.query_exists(null)) {
            return new Gio.FileIcon({ file: file });
        }
        return null;
    },

    _showOffline: function (tooltipText) {
        const offlineFile = Gio.file_new_for_path(`${APPLET_DIR}/icons/unavailable.svg`);
        if (offlineFile.query_exists(null)) {
            this._icon.icon_type = St.IconType.FULLCOLOR;
            this._icon.gicon = new Gio.FileIcon({ file: offlineFile });
        } else {
            this._icon.icon_type = St.IconType.SYMBOLIC;
            this._icon.icon_name = "action-unavailable-symbolic";
            this._icon.gicon = null;
        }

        this._tempLabel.hide();
        this._condLabel.set_text("Sem conexão");
        this._condLabel.style_class = "win11-weather-offline";
        this.set_applet_tooltip(tooltipText || "Sem conexão ou chave de API ausente");

        this._buildOfflineMenu();
    },

    _httpGetJson: function (url, callback) {
        const msg = Soup.Message.new("GET", url);
        if (!msg) {
            callback(new Error("URL inválida"), null);
            return;
        }

        if (typeof this._httpSession.send_and_read_async === "function") {
            // libsoup 3.0
            this._httpSession.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (session, res) => {
                try {
                    const bytes = session.send_and_read_finish(res);
                    if (msg.get_status() !== 200) {
                        global.logError(`[win11-weather] HTTP ${msg.get_status()} for ${url}`);
                        callback(new Error(`HTTP ${msg.get_status()}`), null);
                        return;
                    }
                    const text = ByteArray.toString(bytes.get_data());
                    callback(null, JSON.parse(text));
                } catch (e) {
                    global.logError(`[win11-weather] Fetch error: ${e}`);
                    callback(e, null);
                }
            });
        } else {
            // libsoup 2.4 fallback
            this._httpSession.queue_message(msg, (session, message) => {
                if (message.status_code !== 200) {
                    global.logError(`[win11-weather] HTTP24 ${message.status_code} for ${url}`);
                    callback(new Error(`HTTP ${message.status_code}`), null);
                    return;
                }
                try {
                    callback(null, JSON.parse(message.response_body.data));
                } catch (e) {
                    global.logError(`[win11-weather] Parse24 error: ${e}`);
                    callback(e, null);
                }
            });
        }
    },

    _openSettings: function () {
        GLib.spawn_command_line_async(`python3 "${APPLET_DIR}/settings-ui.py" ${this._instanceId}`);
    },

    _readConfigFallback: function (key, defVal) {
        try {
            const path = `${GLib.get_home_dir()}/.config/cinnamon/spices/${UUID}/${this._instanceId}.json`;
            const [ok, contents] = GLib.file_get_contents(path);
            if (ok) {
                const parsed = JSON.parse(ByteArray.toString(contents));
                if (parsed[key] && parsed[key].value !== undefined) {
                    return parsed[key].value;
                }
            }
        } catch (e) {}
        return defVal;
    },

    _getCfg: function (key, defVal) {
        const fileVal = this._readConfigFallback(key, undefined);
        if (fileVal !== undefined && fileVal !== null && fileVal !== "") return fileVal;
        const v = this.settings.getValue(key);
        if (v !== undefined && v !== null && v !== "") return v;
        return defVal;
    },

    _getSelectedLocation: function () {
        const latlon = (this._getCfg("custom-latlon", "") || "").trim();
        if (latlon) return latlon;
        const customCity = (this._getCfg("custom-city", "") || "").trim();
        if (customCity) return customCity;
        return (this._getCfg("city", "Goiânia") || "Goiânia").trim();
    },

    _fetchAll: function () {
        const key = (this._getCfg("api-key", "") || "").trim();
        const loc = encodeURIComponent(this._getSelectedLocation());
        const lang = this._getCfg("language", "en") === "pt" ? "pt" : "en";

        if (!key) {
            this._showOffline("Insira sua chave da WeatherAPI.com nas configurações do applet.");
            return;
        }

        const weatherUrl = `https://api.weatherapi.com/v1/forecast.json?key=${encodeURIComponent(key)}&q=${loc}&days=2&aqi=yes&alerts=yes&lang=${lang}`;

        this._httpGetJson(weatherUrl, (err, weatherData) => {
            if (err || !weatherData || !weatherData.current) {
                this._showOffline("Sem conexão com a WeatherAPI.com");
                return;
            }

            this._lastWeather = weatherData;
            const lat = weatherData.location.lat;
            const lon = weatherData.location.lon;

            // Busca pólen na Open-Meteo usando as coordenadas retornadas
            const pollenUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen`;

            this._httpGetJson(pollenUrl, (pErr, pollenData) => {
                this._lastPollen = (!pErr && pollenData && pollenData.current) ? pollenData.current : null;
                this._updateUI();
            });
        });
    },

    _updateUI: function () {
        const w = this._lastWeather;
        if (!w) return;

        const cur = w.current;
        const isC = this.unit !== "F";
        const temp = Math.round(isC ? cur.temp_c : cur.temp_f);
        const unitStr = isC ? "°C" : "°F";

        const iconRel = WeatherMap.getConditionIcon(cur.condition.code, cur.is_day);
        const gicon = this._getSvgGIcon(iconRel);
        if (gicon) {
            this._icon.icon_type = St.IconType.FULLCOLOR;
            this._icon.gicon = gicon;
        }

        const lang = this._getCfg("language", "en");
        const condText = lang === "pt"
            ? getConditionTextPt(cur.condition.code, cur.is_day)
            : getConditionTextEn(cur.condition.code, cur.is_day);

        this._tempLabel.set_text(`${temp}${unitStr}`);
        this._tempLabel.show();
        this._condLabel.set_text(condText);
        this._condLabel.style_class = "win11-weather-cond";

        this.set_applet_tooltip(`${w.location.name} • ${temp}${unitStr} • ${condText}`);
        this._buildPopupMenu();
    },

    _buildOfflineMenu: function () {
        this.menu.removeAll();
        const item = new PopupMenu.PopupMenuItem("Sem conexão — configure sua chave API nas configurações.", { reactive: false });
        this.menu.addMenuItem(item);

        const retryItem = new PopupMenu.PopupMenuItem("Tentar novamente");
        retryItem.connect("activate", () => this._fetchAll());
        this.menu.addMenuItem(retryItem);
    },

    _makeInsightRow: function (svgRel, label, value) {
        const row = new St.BoxLayout({ style_class: "win11-popup-row", vertical: false });
        const gicon = this._getSvgGIcon(svgRel);
        if (gicon) {
            row.add_actor(new St.Icon({ gicon: gicon, icon_type: St.IconType.FULLCOLOR, icon_size: 18 }));
        }
        row.add_actor(new St.Label({ text: `${label}: `, style_class: "win11-popup-label" }));
        row.add_actor(new St.Label({ text: String(value), style_class: "win11-popup-value" }));
        return row;
    },

    _buildPopupMenu: function () {
        this.menu.removeAll();
        const w = this._lastWeather;
        const cur = w.current;
        const isC = this.unit !== "F";
        const unitStr = isC ? "°C" : "°F";
        const temp = Math.round(isC ? cur.temp_c : cur.temp_f);
        const feels = Math.round(isC ? cur.feelslike_c : cur.feelslike_f);

        const container = new St.BoxLayout({ style_class: "win11-popup-container", vertical: true });

        // Header
        const header = new St.BoxLayout({ style_class: "win11-popup-header", vertical: false });
        const bigGicon = this._getSvgGIcon(WeatherMap.getConditionIcon(cur.condition.code, cur.is_day));
        if (bigGicon) {
            header.add_actor(new St.Icon({ gicon: bigGicon, icon_type: St.IconType.FULLCOLOR, icon_size: 52 }));
        }
        const headText = new St.BoxLayout({ vertical: true });
        headText.add_actor(new St.Label({ text: `${w.location.name}, ${w.location.region}`, style_class: "win11-popup-city" }));
        headText.add_actor(new St.Label({ text: `${temp}${unitStr}`, style_class: "win11-popup-big-temp" }));
        headText.add_actor(new St.Label({ text: `${cur.condition.text} • Sensação ${feels}${unitStr}`, style_class: "win11-popup-desc" }));
        header.add_actor(headText);
        container.add_actor(header);

        // Alerts
        const alerts = (w.alerts && w.alerts.alert) ? w.alerts.alert : [];
        if (alerts.length > 0) {
            const a = alerts[0];
            const alertBox = new St.BoxLayout({ style_class: "win11-popup-alert", vertical: false });
            const alertIcon = this._getSvgGIcon(WeatherMap.getAlertIcon(a.event, a.severity));
            if (alertIcon) {
                alertBox.add_actor(new St.Icon({ gicon: alertIcon, icon_type: St.IconType.FULLCOLOR, icon_size: 22 }));
            }
            alertBox.add_actor(new St.Label({ text: a.event || "Alerta Meteorológico", style_class: "win11-popup-value" }));
            container.add_actor(alertBox);
        }

        // Insights
        container.add_actor(new St.Label({ text: "Detalhes e Insights", style_class: "win11-popup-section-title" }));
        const insightsCard = new St.BoxLayout({ style_class: "win11-popup-card", vertical: true });
        insightsCard.add_actor(this._makeInsightRow("insights/uv.svg", "Índice UV", cur.uv));
        insightsCard.add_actor(this._makeInsightRow("insights/wind.svg", "Vento", `${Math.round(cur.wind_kph)} km/h (${cur.wind_dir})`));
        insightsCard.add_actor(this._makeInsightRow("insights/humidity.svg", "Umidade", `${cur.humidity}%`));
        insightsCard.add_actor(this._makeInsightRow("insights/visibility.svg", "Visibilidade", `${cur.vis_km} km`));

        const astro = w.forecast && w.forecast.forecastday && w.forecast.forecastday[0] ? w.forecast.forecastday[0].astro : null;
        if (astro) {
            insightsCard.add_actor(this._makeInsightRow("insights/sunrise.svg", "Nascer / Pôr do Sol", `${astro.sunrise} / ${astro.sunset}`));
        }
        container.add_actor(insightsCard);

        // AQI + Pollen
        container.add_actor(new St.Label({ text: "Qualidade do Ar & Pólen", style_class: "win11-popup-section-title" }));
        const airCard = new St.BoxLayout({ style_class: "win11-popup-card", vertical: true });
        const epa = cur.air_quality ? cur.air_quality["us-epa-index"] : null;
        airCard.add_actor(new St.Label({ text: `AQI (WeatherAPI): ${WeatherMap.getAqiLabel(epa)}`, style_class: "win11-popup-value" }));

        const pollen = WeatherMap.getPollenLevel(this._lastPollen);
        airCard.add_actor(new St.Label({ text: `Pólen (Open-Meteo): ${pollen.label} (${pollen.max} grãos/m³)`, style_class: "win11-popup-label" }));
        container.add_actor(airCard);

        const menuSection = new PopupMenu.PopupMenuSection();
        menuSection.actor.add_actor(container);
        this.menu.addMenuItem(menuSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const refreshItem = new PopupMenu.PopupMenuItem("Atualizar agora");
        refreshItem.connect("activate", () => this._fetchAll());
        this.menu.addMenuItem(refreshItem);
    }
};

function main(metadata, orientation, panelHeight, instanceId) {
    return new Win11WeatherApplet(metadata, orientation, panelHeight, instanceId);
}
