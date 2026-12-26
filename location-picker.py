#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Seletor de local para a página de configurações nativa do applet (widget `custom`).

País -> Estado/Região -> Subdivisão (opcional) -> Município, cada coluna carregada sob demanda e
já filtrada pela anterior, com filtro de texto em todas e uma busca global rápida.
O resultado fica numa única chave JSON (`location`): id, country, admin1, admin2, label, lat, lon.
"""
import gettext
import os
import sys

import gi
gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk, Pango
from xapp.SettingsWidgets import SettingsWidget

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from locationdb import LocationDB, OTHER  # noqa: E402

UUID = "win11-weather@cinnamon"
_ = lambda s: s
for _dir in (os.path.expanduser("~/.local/share/locale"), "/usr/share/locale"):
    try:
        _ = gettext.translation(UUID, _dir).gettext
        break
    except OSError:
        pass

LIMIT = 1000          # linhas máximas na lista de municípios
ALL = ""              # chave de "todas as subdivisões"


class Column(Gtk.Box):
    """título + campo de filtro + lista com rolagem; itens (chave, texto)."""

    def __init__(self, title, filter_hint, on_select, on_filter):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        self.on_select, self.on_filter = on_select, on_filter
        self._silent = False
        self._timer = 0
        head = Gtk.Label(xalign=0)
        head.set_markup(f"<b>{GLib.markup_escape_text(title)}</b>")
        self.entry = Gtk.SearchEntry(placeholder_text=filter_hint)
        self.entry.connect("search-changed", self._filter_changed)
        self.store = Gtk.ListStore(str, str)
        self.view = Gtk.TreeView(model=self.store, headers_visible=False)
        rend = Gtk.CellRendererText(ellipsize=Pango.EllipsizeMode.END)
        self.view.append_column(Gtk.TreeViewColumn("", rend, text=1))
        self.view.set_search_column(-1)
        self.view.get_selection().connect("changed", self._selected)
        sw = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, shadow_type=Gtk.ShadowType.IN)
        sw.set_min_content_height(230)
        sw.add(self.view)
        self.note = Gtk.Label(xalign=0, wrap=True)
        self.note.get_style_context().add_class("dim-label")
        for w in (head, self.entry, sw, self.note):
            self.pack_start(w, w is sw, True, 0)
        self.set_size_request(150, -1)

    def _filter_changed(self, _entry):
        if self._silent:
            return
        if self._timer:
            GLib.source_remove(self._timer)
        self._timer = GLib.timeout_add(160, self._fire_filter)

    def _fire_filter(self):
        self._timer = 0
        self.on_filter(self.entry.get_text())
        return False

    def _selected(self, sel):
        if self._silent:
            return
        model, it = sel.get_selected()
        if it:
            self.on_select(model[it][0])

    def set_items(self, items, selected=None, note=""):
        self._silent = True
        self.store.clear()
        for key, text in items:
            self.store.append((key, text))
        self.note.set_text(note)
        self._silent = False
        if selected is not None:
            self.select(selected)

    def clear(self, note=""):
        self.set_items([], note=note)

    def reset_filter(self):
        self._silent = True
        self.entry.set_text("")
        self._silent = False

    def select(self, key):
        self._silent = True
        sel = self.view.get_selection()
        sel.unselect_all()
        for row in self.store:
            if row[0] == key:
                sel.select_iter(row.iter)
                self.view.scroll_to_cell(row.path, None, True, 0.5, 0)
                break
        self._silent = False

    def selected(self):
        model, it = self.view.get_selection().get_selected()
        return model[it][0] if it else None


class LocationPicker(SettingsWidget):
    def __init__(self, info, key, settings):
        super().__init__()
        self.key, self.settings = "location", settings     # chave genérica (o applet a vincula)
        self.set_orientation(Gtk.Orientation.VERTICAL)
        self.set_spacing(8)
        self._silent = False
        self._search_timer = 0
        self.country = self.admin1 = None
        self.admin2 = ALL

        lang = settings.get_value("language") if settings.has_key("language") else "en"
        try:
            self.db = LocationDB(lang=lang)
        except (OSError, Exception) as exc:    # banco ausente/corrompido
            msg = Gtk.Label(wrap=True, xalign=0)
            msg.set_markup(_("<b>Location database not found.</b>\nRun: python3 tools/locdb/build_db.py") +
                           f"\n<small>{GLib.markup_escape_text(str(exc))}</small>")
            self.pack_start(msg, False, False, 0)
            self.db = None
            return

        # busca global
        self.model = Gtk.ListStore(str, int)
        self.search = Gtk.SearchEntry(placeholder_text=_("Search any city in the world…"))
        comp = Gtk.EntryCompletion(model=self.model, minimum_key_length=2, inline_completion=False,
                                   inline_selection=False, popup_single_match=True)
        comp.set_text_column(0)
        comp.set_match_func(lambda *a: True)
        comp.connect("match-selected", self._on_search_pick)
        self.search.set_completion(comp)
        self.search.connect("changed", self._on_search_changed)
        self.pack_start(self.search, False, False, 0)

        # colunas
        row = Gtk.Box(spacing=10, homogeneous=True)
        flt = _("Filter…")
        self.c_country = Column(_("Country"), flt, self._pick_country, self._filter_country)
        self.c_admin1 = Column(_("State / Region"), flt, self._pick_admin1, self._filter_admin1)
        self.c_admin2 = Column(_("Subdivision (optional)"), flt, self._pick_admin2, self._filter_admin2)
        self.c_place = Column(_("City / Municipality"), flt, self._pick_place, self._filter_place)
        for c in (self.c_country, self.c_admin1, self.c_admin2, self.c_place):
            row.pack_start(c, True, True, 0)
        self.pack_start(row, True, True, 0)

        self.current = Gtk.Label(xalign=0, wrap=True, selectable=True)
        self.pack_start(self.current, False, False, 0)
        self.attrib = Gtk.Label(xalign=0, wrap=True)
        self.attrib.set_markup(
            "<small>" + _("Data: GeoNames (CC BY 4.0) — geonames.org") + "</small>")
        self.pack_start(self.attrib, False, False, 0)

        settings.listen(key, self._on_setting_changed)
        if settings.has_key("language"):
            settings.listen("language", self._on_language)
        self._load_initial()

    # ------------------------------------------------------------ carga inicial
    def _value(self):
        v = self.settings.get_value(self.key)
        return v if isinstance(v, dict) else {}

    def _load_initial(self):
        self._silent = True
        self._show_current(self._value())
        self.c_country.set_items(self.db.countries())
        v = self._value()
        if v.get("country"):
            self._select_path(v.get("country"), v.get("admin1"), ALL, v.get("id"))
        self._silent = False

    def _select_path(self, country, admin1, admin2, place_id):
        """posiciona as quatro colunas num lugar (sem gravar)."""
        was = self._silent
        self._silent = True
        for c in (self.c_country, self.c_admin1, self.c_admin2, self.c_place):
            c.reset_filter()
        a1 = self.db.admin1(country)
        keys = {k for k, _t in a1}
        if admin1 not in keys:                      # estado desconhecido no banco -> grupo "Outros"
            admin1 = OTHER if OTHER in keys else None
        self.country, self.admin1, self.admin2 = country, admin1, admin2 or ALL
        self.c_country.set_items(self.db.countries(), selected=country)
        self.c_admin1.set_items(a1, selected=admin1)
        a2 = self._admin2_items()
        self.c_admin2.set_items(a2, selected=self.admin2)
        self._load_places(selected=place_id)
        self._silent = was

    # ------------------------------------------------------------ colunas
    def _admin2_items(self):
        if self.admin1 in (None, OTHER):
            return []
        items = self.db.admin2(self.country, self.admin1, self.c_admin2.entry.get_text())
        return [(ALL, _("(All)"))] + items if items or not self.c_admin2.entry.get_text() else items

    def _pick_country(self, code):
        if self._silent:
            return
        self.country, self.admin1, self.admin2 = code, None, ALL
        for c in (self.c_admin1, self.c_admin2, self.c_place):
            c.reset_filter()
        a1 = self.db.admin1(code)
        self.c_admin1.set_items(a1)
        self.c_admin2.clear()
        if a1:
            self.c_place.clear(_("Select a state or region."))
        else:
            self._load_places()

    def _filter_country(self, text):
        self.c_country.set_items(self.db.countries(text), selected=self.country)

    def _pick_admin1(self, code):
        if self._silent:
            return
        self.admin1, self.admin2 = code, ALL
        self.c_admin2.reset_filter()
        self.c_place.reset_filter()
        self.c_admin2.set_items(self._admin2_items(), selected=ALL)
        self._load_places()

    def _filter_admin1(self, text):
        if not self.country:
            return
        self.c_admin1.set_items(self.db.admin1(self.country, text), selected=self.admin1)

    def _pick_admin2(self, code):
        if self._silent:
            return
        self.admin2 = code
        self.c_place.reset_filter()
        self._load_places()

    def _filter_admin2(self, text):
        if self.admin1 in (None, OTHER):
            return
        self.c_admin2.set_items(self._admin2_items(), selected=self.admin2)

    def _filter_place(self, text):
        self._load_places(text=text)

    def _load_places(self, text=None, selected=None):
        if not self.country:
            return
        text = self.c_place.entry.get_text() if text is None else text
        rows, total = self.db.places(self.country, self.admin1, self.admin2 or None, text, LIMIT)
        show_a2 = not self.admin2
        items = []
        for p in rows:
            t = p["name"]
            if show_a2 and p["admin2_name"] and p["admin2_name"] != p["name"]:
                t += f"  ({p['admin2_name']})"
            items.append((str(p["id"]), t))
        note = ""
        if total > len(rows):
            note = _("Showing %(n)d of %(t)d — type to filter.") % {"n": len(rows), "t": total}
        elif total == 0:
            note = _("No results.")
        self._places = {str(p["id"]): p for p in rows}
        self.c_place.set_items(items, selected=str(selected) if selected else None, note=note)

    def _pick_place(self, pid):
        if self._silent:
            return
        p = self._places.get(pid) or self.db.get_place(int(pid))
        if p:
            self._commit(p)

    # ------------------------------------------------------------ gravação
    def _commit(self, p):
        value = {"id": p["id"], "country": p["country"], "admin1": p["admin1"], "admin2": p["admin2"],
                 "label": p["label"], "lat": round(p["lat"], 5), "lon": round(p["lon"], 5)}
        self._show_current(value)
        self.settings.set_value(self.key, value)

    def _show_current(self, v):
        if v and v.get("label"):
            self.current.set_markup(
                "<b>%s</b>  <small>(%.4f, %.4f)</small>" %
                (GLib.markup_escape_text(v["label"]), float(v.get("lat", 0)), float(v.get("lon", 0))))
        else:
            self.current.set_markup("<i>%s</i>" % _("No location selected."))

    def _on_setting_changed(self, key, value):
        if isinstance(value, dict):
            self._show_current(value)

    def _on_language(self, key, value):
        self.db.set_lang(value)
        v = self._value()
        self._silent = True
        self.c_country.set_items(self.db.countries())
        if v.get("country"):
            self._select_path(v["country"], v.get("admin1"), ALL, v.get("id"))
            p = self.db.get_place(v["id"]) if v.get("id") else None
            if p and p["label"] != v.get("label"):      # o applet mostra este nome no popup
                v = {**v, "label": p["label"]}
                self.settings.set_value(self.key, v)
            self._show_current(v)
        self._silent = False

    # ------------------------------------------------------------ busca global
    def _on_search_changed(self, entry):
        if self._search_timer:
            GLib.source_remove(self._search_timer)
        self._search_timer = GLib.timeout_add(220, self._run_search)

    def _run_search(self):
        self._search_timer = 0
        text = self.search.get_text()
        self.model.clear()
        self._search_results = {}
        for p in self.db.search(text, limit=30):
            self.model.append((p["label"], p["id"]))
        self.search.get_completion().complete()
        return False

    def _on_search_pick(self, completion, model, it):
        pid = model[it][1]
        p = self.db.get_place(pid)
        if p:
            self._silent = True
            self._select_path(p["country"], p["admin1"], ALL, p["id"])
            self._silent = False
            self._commit(p)
        GLib.idle_add(self.search.set_text, "")
        return True
