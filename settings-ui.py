#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gtk

LOCATIONS = {
    "BR": {
        "name": "Brasil",
        "states": {
            "GO": {"name": "Goiás", "cities": ["Goiânia", "Anápolis", "Aparecida de Goiânia", "Rio Verde"]},
            "SP": {"name": "São Paulo", "cities": ["São Paulo", "Campinas", "Santos", "Ribeirão Preto"]},
            "RJ": {"name": "Rio de Janeiro", "cities": ["Rio de Janeiro", "Niterói", "Petrópolis"]},
            "MG": {"name": "Minas Gerais", "cities": ["Belo Horizonte", "Uberlândia", "Juiz de Fora"]},
            "DF": {"name": "Distrito Federal", "cities": ["Brasília"]},
            "BA": {"name": "Bahia", "cities": ["Salvador", "Feira de Santana"]},
            "PR": {"name": "Paraná", "cities": ["Curitiba", "Londrina"]},
            "RS": {"name": "Rio Grande do Sul", "cities": ["Porto Alegre", "Caxias do Sul"]},
        },
    },
    "US": {
        "name": "United States",
        "states": {
            "CA": {"name": "California", "cities": ["Los Angeles", "San Francisco", "San Diego"]},
            "NY": {"name": "New York", "cities": ["New York", "Buffalo"]},
            "FL": {"name": "Florida", "cities": ["Miami", "Orlando"]},
            "TX": {"name": "Texas", "cities": ["Austin", "Houston", "Dallas"]},
        },
    },
    "PT": {
        "name": "Portugal",
        "states": {
            "LIS": {"name": "Lisboa", "cities": ["Lisboa", "Sintra"]},
            "POR": {"name": "Porto", "cities": ["Porto", "Vila Nova de Gaia"]},
        },
    },
}

TEXTS = {
    "en": {
        "title": "Win11 Weather Settings",
        "api_key": "WeatherAPI.com API Key:",
        "language": "Language:",
        "country": "Country:",
        "state": "State:",
        "city": "City:",
        "custom_city": "Custom City Name (optional):",
        "custom_latlon": "Custom Lat,Lon (optional):",
        "unit": "Temperature Unit:",
        "interval": "Update Interval (min):",
        "save": "Save",
        "close": "Close",
    },
    "pt": {
        "title": "Configurações do Win11 Weather",
        "api_key": "Chave da API (WeatherAPI.com):",
        "language": "Idioma:",
        "country": "País:",
        "state": "Estado:",
        "city": "Cidade:",
        "custom_city": "Cidade personalizada (opcional):",
        "custom_latlon": "Latitude,Longitude (opcional):",
        "unit": "Unidade de temperatura:",
        "interval": "Intervalo de atualização (min):",
        "save": "Salvar",
        "close": "Fechar",
    },
}


def find_config_path(instance_id):
    candidates = [
        os.path.expanduser(f"~/.config/cinnamon/spices/win11-weather@cinnamon/{instance_id}.json"),
        os.path.expanduser(f"~/.cinnamon/configs/win11-weather@cinnamon/{instance_id}.json"),
    ]
    for p in candidates:
        if os.path.exists(p):
            return p
    return candidates[0]


class SettingsWindow(Gtk.Window):
    def __init__(self, instance_id):
        super().__init__(title="Win11 Weather Settings")
        self.set_border_width(14)
        self.set_default_size(420, -1)
        self.config_path = find_config_path(instance_id)
        self.data = self._load_config()

        self.lang = self._get("language", "en")
        self.labels = {}

        grid = Gtk.Grid(column_spacing=12, row_spacing=10)
        self.add(grid)

        # Language
        self.labels["language"] = Gtk.Label(xalign=0)
        self.lang_combo = Gtk.ComboBoxText()
        self.lang_combo.append("en", "English")
        self.lang_combo.append("pt", "Português (BR)")
        self.lang_combo.set_active_id(self.lang)
        self.lang_combo.connect("changed", self._on_lang_changed)
        grid.attach(self.labels["language"], 0, 0, 1, 1)
        grid.attach(self.lang_combo, 1, 0, 1, 1)

        # API Key
        self.labels["api_key"] = Gtk.Label(xalign=0)
        self.api_entry = Gtk.Entry(text=self._get("api-key", ""))
        self.api_entry.set_hexpand(True)
        grid.attach(self.labels["api_key"], 0, 1, 1, 1)
        grid.attach(self.api_entry, 1, 1, 1, 1)

        # Country
        self.labels["country"] = Gtk.Label(xalign=0)
        self.country_combo = Gtk.ComboBoxText()
        for code, info in LOCATIONS.items():
            self.country_combo.append(code, info["name"])
        self.country_combo.set_active_id(self._get("country", "BR"))
        self.country_combo.connect("changed", self._on_country_changed)
        grid.attach(self.labels["country"], 0, 2, 1, 1)
        grid.attach(self.country_combo, 1, 2, 1, 1)

        # State
        self.labels["state"] = Gtk.Label(xalign=0)
        self.state_combo = Gtk.ComboBoxText()
        self.state_combo.connect("changed", self._on_state_changed)
        grid.attach(self.labels["state"], 0, 3, 1, 1)
        grid.attach(self.state_combo, 1, 3, 1, 1)

        # City
        self.labels["city"] = Gtk.Label(xalign=0)
        self.city_combo = Gtk.ComboBoxText()
        grid.attach(self.labels["city"], 0, 4, 1, 1)
        grid.attach(self.city_combo, 1, 4, 1, 1)

        # Custom City
        self.labels["custom_city"] = Gtk.Label(xalign=0)
        self.custom_city_entry = Gtk.Entry(text=self._get("custom-city", ""))
        grid.attach(self.labels["custom_city"], 0, 5, 1, 1)
        grid.attach(self.custom_city_entry, 1, 5, 1, 1)

        # Custom Lat,Lon
        self.labels["custom_latlon"] = Gtk.Label(xalign=0)
        self.custom_latlon_entry = Gtk.Entry(text=self._get("custom-latlon", ""))
        grid.attach(self.labels["custom_latlon"], 0, 6, 1, 1)
        grid.attach(self.custom_latlon_entry, 1, 6, 1, 1)

        # Unit
        self.labels["unit"] = Gtk.Label(xalign=0)
        self.unit_combo = Gtk.ComboBoxText()
        self.unit_combo.append("C", "Celsius (°C)")
        self.unit_combo.append("F", "Fahrenheit (°F)")
        self.unit_combo.set_active_id(self._get("unit", "C"))
        grid.attach(self.labels["unit"], 0, 7, 1, 1)
        grid.attach(self.unit_combo, 1, 7, 1, 1)

        # Interval
        self.labels["interval"] = Gtk.Label(xalign=0)
        self.interval_spin = Gtk.SpinButton.new_with_range(5, 120, 5)
        self.interval_spin.set_value(self._get("update-interval", 15))
        grid.attach(self.labels["interval"], 0, 8, 1, 1)
        grid.attach(self.interval_spin, 1, 8, 1, 1)

        # Buttons
        btn_box = Gtk.Box(spacing=8, halign=Gtk.Align.END)
        self.save_btn = Gtk.Button()
        self.save_btn.connect("clicked", self._on_save)
        self.close_btn = Gtk.Button()
        self.close_btn.connect("clicked", lambda *_: Gtk.main_quit())
        btn_box.pack_start(self.close_btn, False, False, 0)
        btn_box.pack_start(self.save_btn, False, False, 0)
        grid.attach(btn_box, 0, 9, 2, 1)

        self._populate_states(self._get("state", "GO"))
        self._populate_cities(self._get("city", "Goiânia"))
        self._apply_language()

    def _load_config(self):
        if os.path.exists(self.config_path):
            with open(self.config_path, "r", encoding="utf-8") as f:
                return json.load(f)
        return {}

    def _get(self, key, default):
        entry = self.data.get(key)
        if isinstance(entry, dict) and "value" in entry:
            return entry["value"]
        return default

    def _set(self, key, value):
        if key not in self.data or not isinstance(self.data[key], dict):
            self.data[key] = {}
        self.data[key]["value"] = value

    def _apply_language(self):
        t = TEXTS.get(self.lang, TEXTS["en"])
        self.set_title(t["title"])
        for k, lbl in self.labels.items():
            lbl.set_text(t[k])
        self.save_btn.set_label(t["save"])
        self.close_btn.set_label(t["close"])

    def _on_lang_changed(self, combo):
        self.lang = combo.get_active_id() or "en"
        self._apply_language()

    def _on_country_changed(self, combo):
        self._populate_states(None)

    def _populate_states(self, target_state):
        self.state_combo.remove_all()
        c = self.country_combo.get_active_id()
        states = LOCATIONS.get(c, {}).get("states", {})
        for code, info in states.items():
            self.state_combo.append(code, info["name"])
        if target_state and target_state in states:
            self.state_combo.set_active_id(target_state)
        elif states:
            self.state_combo.set_active(0)
        self._populate_cities(None)

    def _on_state_changed(self, combo):
        self._populate_cities(None)

    def _populate_cities(self, target_city):
        self.city_combo.remove_all()
        c = self.country_combo.get_active_id()
        s = self.state_combo.get_active_id()
        cities = LOCATIONS.get(c, {}).get("states", {}).get(s, {}).get("cities", [])
        for city in cities:
            self.city_combo.append(city, city)
        if target_city and target_city in cities:
            self.city_combo.set_active_id(target_city)
        elif cities:
            self.city_combo.set_active(0)

    def _on_save(self, _btn):
        self._set("language", self.lang_combo.get_active_id() or "en")
        self._set("api-key", self.api_entry.get_text().strip())
        self._set("country", self.country_combo.get_active_id() or "BR")
        self._set("state", self.state_combo.get_active_id() or "")
        self._set("city", self.city_combo.get_active_id() or "")
        self._set("custom-city", self.custom_city_entry.get_text().strip())
        self._set("custom-latlon", self.custom_latlon_entry.get_text().strip())
        self._set("unit", self.unit_combo.get_active_id() or "C")
        self._set("update-interval", int(self.interval_spin.get_value()))

        os.makedirs(os.path.dirname(self.config_path), exist_ok=True)
        with open(self.config_path, "w", encoding="utf-8") as f:
            json.dump(self.data, f, indent=4, ensure_ascii=False)
        subprocess.Popen([
            "dbus-send", "--session", "--dest=org.Cinnamon", "--type=method_call",
            "/org/Cinnamon", "org.Cinnamon.ReloadXlet",
            "string:win11-weather@cinnamon", "string:APPLET"
        ])
        Gtk.main_quit()


if __name__ == "__main__":
    inst_id = sys.argv[1] if len(sys.argv) > 1 else "0"
    win = SettingsWindow(inst_id)
    win.connect("destroy", Gtk.main_quit)
    win.show_all()
    Gtk.main()
