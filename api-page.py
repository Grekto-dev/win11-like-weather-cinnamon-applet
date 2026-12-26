#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Aba "APIs" da página de configurações (widget `custom`): a fonte de cada dado, as chaves e o botão de testar.

As fichas das fontes vêm de providers/*.json. Gravam-se as chaves genéricas `sources`, `api-keys`, `api-key` e
`openmeteo-key`, que o applet acompanha. O teste vai por `test-request` e volta em `test-result`."""
import copy
import gettext
import glob
import json
import os

import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk, Pango  # noqa: E402
from xapp.SettingsWidgets import SettingsWidget  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
UUID = "win11-weather@cinnamon"
_ = lambda s: s
for _dir in (os.path.expanduser("~/.local/share/locale"), "/usr/share/locale"):
    try:
        _ = gettext.translation(UUID, _dir).gettext
        break
    except OSError:
        pass

# Os mesmos de engine.js (tests/test_api_page.py confere).
KINDS = [("now", _("Current weather")), ("hours", _("Next hours")), ("days", _("Next days")),
         ("air", _("Air quality")), ("pollen", _("Pollen")), ("alerts", _("Warnings"))]
DEFAULTS = {"now": "weatherapi", "hours": "weatherapi", "days": "weatherapi", "air": "weatherapi",
            "pollen": "openmeteo", "alerts": "auto"}
FALLBACK = "openmeteo"
OWN_KEYS = {"weatherapi": "api-key", "openmeteo": "openmeteo-key"}      # as duas opções mais antigas
ORDER = ["weatherapi", "openmeteo", "metno", "openweather", "visualcrossing", "pirateweather", "tomorrow",
         "meteosource", "accuweather", "apple", "inmet"]
TYPING_MS = 800                 # grava depois que o usuário para de digitar
ANSWER_SECONDS = 40


def load_cards(folder=os.path.join(HERE, "providers")):
    cards = {}
    for path in glob.glob(os.path.join(folder, "*.json")):
        with open(path, encoding="utf-8") as f:
            card = json.load(f)
        if os.path.exists(path[:-2]):             # a ficha só vale com o adaptador ao lado
            cards[card["id"]] = card
    return {i: cards[i] for i in sorted(cards, key=lambda i: ORDER.index(i) if i in ORDER else len(ORDER))}


def wrapped(text="", dim=False, small=False):
    label = Gtk.Label(xalign=0, wrap=True, wrap_mode=Pango.WrapMode.WORD_CHAR, max_width_chars=70, width_chars=40)
    if small:
        label.set_markup(f"<small>{GLib.markup_escape_text(text)}</small>")
    else:
        label.set_text(text)
    if dim:
        label.get_style_context().add_class("dim-label")
    return label


def open_link(widget, url):
    Gtk.show_uri_on_window(widget.get_toplevel(), url, Gtk.get_current_event_time())


class Card(Gtk.Box):
    """Uma fonte: o que ela exige, os campos das chaves, obter chave, termos e testar."""

    def __init__(self, page, card):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=10)
        self.page, self.card = page, card
        self.entries = {}
        title = Gtk.Label(xalign=0)
        title.set_markup(f"<b>{GLib.markup_escape_text(card['name'])}</b>")
        self.pack_start(title, False, False, 0)
        notes = card["notes"]
        self.pack_start(wrapped(notes.get(page.lang) or notes["en"], dim=True, small=True), False, False, 0)

        grid = Gtk.Grid(column_spacing=10, row_spacing=6)
        for row, field in enumerate(card["keys"]):
            label = Gtk.Label(label=field["label"].get(page.lang) or field["label"]["en"], xalign=0)
            grid.attach(label, 0, row, 1, 1)
            grid.attach(self._field(field), 1, row, 1, 1)
        if card["keys"]:
            self.pack_start(grid, False, False, 0)

        buttons = Gtk.Box(spacing=8)
        if card.get("signup"):
            self._button(buttons, _("Get a key"), lambda b: open_link(b, card["signup"]))
        for extra in card.get("help", []):
            self._button(buttons, extra["label"].get(page.lang) or extra["label"]["en"],
                         lambda b, url=extra["url"]: open_link(b, url))
        self._button(buttons, _("Terms of use"), lambda b: open_link(b, card["terms"]))
        self.test = self._button(buttons, _("Test"), lambda _b: page.run_test(card["id"]))
        self.pack_start(buttons, False, False, 0)
        self.result = wrapped(small=True)
        self.result.set_no_show_all(True)
        self.pack_start(self.result, False, False, 0)

    def _button(self, box, text, on_click):
        button = Gtk.Button(label=text)
        button.connect("clicked", on_click)
        box.pack_start(button, False, False, 0)
        return button

    def _field(self, field):
        value = self.page.key_value(self.card["id"], field["id"])
        if field.get("type") == "file":
            chooser = Gtk.FileChooserButton(title=field["label"].get(self.page.lang) or field["label"]["en"],
                                            action=Gtk.FileChooserAction.OPEN, hexpand=True)
            if value:
                chooser.set_filename(value)
            chooser.connect("file-set", lambda c: self.page.save_key(self.card["id"], field["id"], c.get_filename() or ""))
            self.entries[field["id"]] = chooser
            return chooser
        secret = field.get("type") != "text"
        entry = Gtk.Entry(text=value, hexpand=True, visibility=not secret)
        if secret:
            entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
            entry.set_icon_from_icon_name(Gtk.EntryIconPosition.SECONDARY, "view-reveal-symbolic")
            entry.set_icon_tooltip_text(Gtk.EntryIconPosition.SECONDARY, _("Show or hide"))
            entry.connect("icon-press", lambda e, *_a: e.set_visibility(not e.get_visibility()))
        entry.connect("changed", lambda e: self.page.typed(self.card["id"], field["id"], e.get_text()))
        entry.connect("activate", lambda _e: self.page.flush())
        entry.connect("focus-out-event", lambda *_a: self.page.flush() or False)
        self.entries[field["id"]] = entry
        return entry

    def show_result(self, text):
        self.result.set_markup(f"<small>{GLib.markup_escape_text(text)}</small>")
        self.result.show()


class ApiPage(SettingsWidget):
    def __init__(self, info, key, settings):
        super().__init__()
        self.settings = settings
        self.set_orientation(Gtk.Orientation.VERTICAL)
        self.set_spacing(6)
        self.lang = settings.get_value("language") if settings.has_key("language") else "en"
        self.cards = load_cards()
        self._pending = {}              # (fonte, campo) -> valor digitado e ainda não gravado
        self._timer = 0
        self._waiting = None            # (fonte, nonce, temporizador)
        self._filling = False           # preenchendo as listas pelo código: não é escolha do usuário

        self.pack_start(self._title(_("Source of each item")), False, False, 0)
        self.combos = {}
        grid = Gtk.Grid(column_spacing=14, row_spacing=6)
        chosen = self.selection()
        for row, (kind, text) in enumerate(KINDS):
            grid.attach(Gtk.Label(label=text, xalign=0), 0, row, 1, 1)
            combo = Gtk.ComboBoxText(hexpand=True)
            if kind == "alerts":
                combo.append("auto", _("Automatic"))
                combo.append("off", _("Off"))
            for provider, card in self.cards.items():
                if kind in card["provides"]:
                    combo.append(provider, card["name"])
            combo.set_active_id(chosen[kind])
            combo.connect("changed", self._picked, kind)
            grid.attach(combo, 1, row, 1, 1)
            self.combos[kind] = combo
        self.pack_start(grid, False, False, 0)
        self.pack_start(wrapped(_("Automatic warnings: INMET in Brazil; elsewhere, the source of the current weather when its free plan has them. "
                                  "If a chosen source fails, Open-Meteo takes its place and the popup says so "
                                  "(warnings have no reserve). Sources whose terms forbid mixing data, such as AccuWeather, serve everything."), dim=True, small=True), False, False, 0)

        self.pack_start(self._title(_("Keys and accounts"), top=14), False, False, 0)
        self.boxes = {}
        for provider, card in self.cards.items():
            box = Card(self, card)
            box.show_all()
            box.set_no_show_all(True)
            self.pack_start(box, False, False, 0)
            self.boxes[provider] = box
        self._show_cards()
        settings.listen("test-result", lambda _key, value: self._answer(value))
        self.connect("destroy", lambda _w: self.flush())

    def _title(self, text, top=0):
        label = Gtk.Label(xalign=0, margin_top=top)
        label.set_markup(f"<big><b>{GLib.markup_escape_text(text)}</b></big>")
        return label

    # ---------------------------------------------------------------- escolhas

    def selection(self):
        stored = self.settings.get_value("sources") or {}
        out = {}
        for kind, _text in KINDS:
            value = stored.get(kind)
            valid = (kind == "alerts" and value in ("auto", "off")) or (
                value in self.cards and kind in self.cards[value]["provides"])
            out[kind] = value if valid else DEFAULTS[kind]
        return out

    def _exclusive(self, provider):
        return bool(self.cards.get(provider, {}).get("exclusive"))

    def _picked(self, combo, kind):
        value = combo.get_active_id()
        if not value or self._filling:
            return
        chosen = self.selection()
        if self._exclusive(value):
            # Os termos proíbem misturar: ela passa a responder por tudo (os avisos vão para o automático).
            for other, _text in KINDS:
                if other == "alerts":
                    chosen[other] = chosen[other] if chosen[other] == "off" else "auto"
                elif other in self.cards[value]["provides"]:
                    chosen[other] = value
        elif any(self._exclusive(v) for v in chosen.values()) and value != "off":
            # Saindo dela: o resto volta ao padrão, senão ela continuaria respondendo por tudo.
            chosen = {other: (DEFAULTS[other] if self._exclusive(v) else v) for other, v in chosen.items()}
        chosen[kind] = value
        self.settings.set_value("sources", chosen)
        self._filling = True
        for other, widget in self.combos.items():
            widget.set_active_id(chosen[other])
        self._filling = False
        self._show_cards()

    def used(self):
        """Fontes que as escolhas atuais podem consultar: as escolhidas, o INMET no automático e a reserva."""
        chosen = set(self.selection().values())
        only = next((p for p in chosen if self._exclusive(p)), None)
        if only:
            return [only]
        if self.selection()["alerts"] == "auto":
            chosen.add("inmet")
        chosen.add(FALLBACK)
        return [p for p in self.cards if p in chosen]

    def _show_cards(self):
        used = self.used()
        for provider, box in self.boxes.items():
            box.set_visible(provider in used)

    # ---------------------------------------------------------------- chaves

    def key_value(self, provider, field):
        if provider in OWN_KEYS:
            return str(self.settings.get_value(OWN_KEYS[provider]) or "")
        return str(((self.settings.get_value("api-keys") or {}).get(provider) or {}).get(field) or "")

    def save_key(self, provider, field, value):
        value = value.strip()
        if provider in OWN_KEYS:
            self.settings.set_value(OWN_KEYS[provider], value)
            return
        keys = copy.deepcopy(self.settings.get_value("api-keys") or {})     # cópia: o gravador compara com o atual
        keys.setdefault(provider, {})[field] = value
        self.settings.set_value("api-keys", keys)

    def typed(self, provider, field, value):
        self._pending[(provider, field)] = value
        if self._timer:
            GLib.source_remove(self._timer)
        self._timer = GLib.timeout_add(TYPING_MS, self._typing_done)

    def _typing_done(self):
        self._timer = 0
        self.flush()
        return GLib.SOURCE_REMOVE

    def flush(self):
        if self._timer:
            GLib.source_remove(self._timer)
            self._timer = 0
        pending, self._pending = self._pending, {}
        for (provider, field), value in pending.items():
            self.save_key(provider, field, value)

    # ---------------------------------------------------------------- teste

    def run_test(self, provider):
        self.flush()
        self._stop_waiting()
        nonce = GLib.get_real_time()
        self.boxes[provider].show_result(_("Testing…"))
        self._waiting = (provider, nonce, GLib.timeout_add_seconds(ANSWER_SECONDS, self._no_answer))
        self.settings.set_value("test-request", {"id": provider, "nonce": nonce})

    def _stop_waiting(self):
        if self._waiting:
            GLib.source_remove(self._waiting[2])
            self._waiting = None

    def _no_answer(self):
        provider = self._waiting[0]
        self._waiting = None
        self.boxes[provider].show_result(_("No answer. Is the applet on the panel?"))
        return GLib.SOURCE_REMOVE

    def _answer(self, value):
        if not self._waiting or not value or value.get("nonce") != self._waiting[1]:
            return
        provider = self._waiting[0]
        self._stop_waiting()
        names = dict(KINDS)
        lines = [f"{'✓' if line['ok'] else '✗'} {', '.join(names.get(k, k) for k in line['kinds'])}: {line['text']}"
                 for line in value.get("lines", [])]
        self.boxes[provider].show_result("\n".join(lines))
