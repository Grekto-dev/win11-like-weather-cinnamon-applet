#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Teste do applet rodando de verdade, num Cinnamon isolado (Xvfb), com a rede simulada.

    XVFB=/caminho/Xvfb /usr/bin/python3 tests/shell/test_applet.py [-v] [Classe.teste]

Não usa a sessão, as configurações nem a chave de API do usuário."""
import copy
import datetime
import json
import os
import shutil
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import shell  # noqa: E402

KEY = "CHAVE-DE-TESTE-123"
WEATHER = json.loads(shell.read(os.path.join(HERE, "fixtures", "weather.json")))
NO_POLLEN = {"current": {k: None for k in ("alder_pollen", "birch_pollen", "grass_pollen", "mugwort_pollen",
                                           "olive_pollen", "ragweed_pollen")}}
EURO_POLLEN = {"current": {**NO_POLLEN["current"], "birch_pollen": 63.4, "grass_pollen": 4}}
GOIANIA = {"id": 3462377, "country": "BR", "admin1": "29", "admin2": "5208707", "label": "Goiânia, Goiás, Brasil",
           "lat": -16.67861, "lon": -49.25389}
LISBON = {"id": 2267057, "country": "PT", "admin1": "14", "admin2": "", "label": "Lisboa, Portugal", "lat": 38.71667,
          "lon": -9.13333}
DOWN = {"error": "Nome ou serviço desconhecido"}


SCROLL = """const s=a._content.get_parent().get_parent(),d=s.get_vscroll_bar().get_adjustment();
 return {overflow:d.upper-d.page_size>1,bar:s.vscrollbar_visible};"""


def weather(**current):
    w = copy.deepcopy(WEATHER)
    w["current"].update(current)
    return w


def http(status, code):
    return {"status": status, "body": {"error": {"code": code, "message": "x"}}}


def iso(hours):
    t = datetime.datetime.now().astimezone() + datetime.timedelta(hours=hours)
    return t.isoformat(timespec="seconds")


def setUpModule():
    shell.start(os.environ.get("APPLET_DIR", ROOT))


def tearDownModule():
    shell.stop()


class Case(unittest.TestCase):
    """Cada teste começa com o applet recém-carregado, configurado e com dado na tela."""
    location = GOIANIA
    pollen = NO_POLLEN

    def setUp(self):
        shell.gsettings("org.cinnamon.desktop.interface", "clock-use-24h", "true")
        shell.run("a.menu.close(false);return 1;")
        self.mark = shell.log_size()
        shell.network(shell.ok(WEATHER), shell.ok(self.pollen))
        for key, value in (("api-key", KEY), ("language", "pt"), ("unit", "C"), ("custom-latlon", ""),
                           ("update-interval", 15), ("location", self.location)):
            shell.setting(key, value)
        shell.run("a._settleId&&a._clearTimer('_settleId');a._pollen=null;a._lastWeather=null;a._refresh();return 1;")
        self.wait_state("ready")
        self.assertTrue(shell.wait(lambda: "…" not in shell.popup()))
        shell.run("a.__calls.length=0;return 1;")

    def tearDown(self):
        self.assertEqual(shell.errors(self.mark), [])

    def wait_state(self, state, timeout=5):
        self.assertTrue(shell.wait(lambda: shell.panel()["state"] == state, timeout), shell.panel())

    def refresh(self):
        shell.run("a._refresh();return 1;")
        time.sleep(0.3)

    def assert_no_overflow(self):
        """Cada texto tem a altura de que precisa e cada ator cabe dentro de quem o contém."""
        bad = shell.run("""const St=imports.gi.St;const bad=[];const walk=(n)=>{const [x,y]=n.get_transformed_position(),[w,h]=n.get_size();
 for(const c of n.get_children()){if(!c.visible)continue;const [cx,cy]=c.get_transformed_position(),[cw,ch]=c.get_size();
  const what=c instanceof St.Label?c.get_text():(c.get_style_class_name()||c.constructor.name);
  if(cx<x-1||cy<y-1||cx+cw>x+w+1||cy+ch>y+h+1)bad.push('fora da caixa: '+what);
  if(c instanceof St.Label){if(ch+c.margin_top+c.margin_bottom+1<c.get_preferred_height(cw)[1])bad.push('cortado: '+what);}else if(!(c instanceof St.Icon))walk(c);}};
 walk(a._content);return bad;""")
        self.assertEqual(bad, [])


class Data(Case):
    def test_panel_and_popup(self):
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["icon"]), ("34°C", "Chuva fraca", "light-showers-day.svg"))
        self.assertEqual(p["tip"], "Goiânia, Goiás, Brasil • 34°C • Chuva fraca")
        t = shell.popup()
        for text in ("10 km/h (NNE)", "05:44 / 18:51", "Boa", "[Atualizar agora]"):
            self.assertIn(text, t)
        self.assertTrue(t[-2].startswith("Atualizado às "), t)
        self.assertNotIn("[Abrir as configurações]", t)

    def test_pollen_without_coverage_is_not_low(self):
        self.assertIn("Indisponível nesta região", shell.popup())
        self.assertFalse([t for t in shell.popup() if "Baixo" in t])

    def test_pollen_failure_does_not_hold_or_hide_the_weather(self):
        shell.run("a._pollen=null;return 1;")
        shell.network(shell.ok(weather(temp_c=20)), {**DOWN, "delay": 1500})
        self.refresh()
        self.assertEqual(shell.panel()["temp"], "20°C")
        self.assertIn("…", shell.popup())
        self.assertTrue(shell.wait(lambda: "Indisponível no momento" in shell.popup()))
        self.assertIsNone(shell.panel()["problem"])

    def test_pollen_is_not_asked_again_every_cycle(self):
        self.refresh()
        self.assertEqual(len(shell.calls()), 1, shell.calls())

    def test_manual_coordinates_show_the_station_name(self):
        shell.setting("custom-latlon", " -23.55, -46.63 ")
        self.assertTrue(shell.wait(lambda: any("-23.55" in c for c in shell.calls()), 3))
        self.wait_state("ready")
        self.assertTrue(shell.popup()[0].startswith(WEATHER["location"]["name"]), shell.popup()[0])

    def test_polar_day_has_no_clock(self):
        w = weather()
        w["forecast"]["forecastday"][0]["astro"].update(sunrise="No sunrise", sunset="No sunset")
        shell.network(shell.ok(w))
        self.refresh()
        self.assertIn("— / —", shell.popup())


class EuropeanPollen(Case):
    location = LISBON
    pollen = EURO_POLLEN

    def test_value(self):
        self.assertIn("Alto (63 grãos/m³)", shell.popup())


class Failures(Case):
    def test_brief_failure_keeps_the_data_and_recovers_by_itself(self):
        shell.network(DOWN)
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["state"], p["problem"]), ("34°C", "Chuva fraca", "ready", "network"))
        self.assertIn("Sem conexão • dados de ", p["tip"])
        self.assertTrue([t for t in shell.popup() if t.startswith("Sem conexão • dados de ")])
        shell.network(shell.ok(weather(temp_c=21)))
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "21°C", 14), "não voltou sozinho em 14 s")
        self.assertEqual((shell.panel()["problem"], shell.panel()["failures"]), (None, 0))

    def test_clock_stepping_back_keeps_the_data(self):
        shell.run("a._lastOk=Date.now()+90000;a._render();return 1;")
        self.assertEqual(shell.panel()["temp"], "34°C")

    def test_incomplete_answer_never_breaks_the_popup(self):
        w = weather()
        for key in ("uv", "humidity", "vis_km", "wind_kph", "wind_dir", "air_quality", "last_updated_epoch", "feelslike_c"):
            del w["current"][key]
        del w["current"]["condition"]["text"]
        del w["forecast"], w["alerts"]
        shell.network(shell.ok(w))
        self.refresh()
        shown = shell.popup()
        for text in shown:
            self.assertNotRegex(text, r"NaN|undefined|null|\(\)|—.")
        self.assertIn("Desconhecida", shown)
        self.assertEqual(shown[2], "Chuva fraca")       # sem o texto da API, vale o do applet
        broken = weather()
        del broken["current"]["condition"]
        shell.network(shell.ok(broken))
        self.refresh()
        self.assertEqual((shell.panel()["problem"], shell.panel()["temp"]), ("server", "34°C"))

    def test_long_outage_says_no_connection(self):
        shell.network(DOWN)
        shell.run("a._lastOk=Date.now()-61*60000;return 1;")
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["icon"]), (None, "Sem conexão", "unavailable.svg"))
        self.assertIn("O applet continua tentando", p["tip"])
        self.assertIn("[Tentar novamente]", shell.popup())

    def test_delay_grows_up_to_five_minutes(self):
        shell.network(DOWN)
        shell.run("a.__delays=[];a.__s=a._schedule;a._schedule=function(s){this.__delays.push(s);a.__s.call(this,s);};return 1;")
        try:
            for _ in range(7):
                self.refresh()
            delays = [d for d in shell.run("return a.__delays;") if d != 900]
        finally:
            shell.run("delete a._schedule;return 1;")
        self.assertEqual(delays, [10, 30, 60, 120, 300, 300, 300])

    def test_rejected_key_is_explained_and_never_logged(self):
        shell.network(http(401, 2006))
        self.refresh()
        self.assertEqual(shell.panel()["cond"], "Sem conexão")
        self.assertIn("recusou a chave", shell.panel()["tip"])
        self.assertIn("[Abrir as configurações]", shell.popup())
        written = shell.log(self.mark)
        self.assertIn("HTTP 401 (https://api.weatherapi.com/v1/forecast.json)", written)
        self.assertNotIn(KEY, written)

    def test_missing_key(self):
        shell.setting("api-key", "   ")
        self.assertTrue(shell.wait(lambda: shell.panel()["problem"] == "noKey", 3))
        self.assertEqual(shell.calls(), [])
        self.assertIn("Informe sua chave", shell.panel()["tip"])

    def test_spent_quota_keeps_data_without_insisting(self):
        shell.network(http(403, 2007))
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["problem"], p["failures"]), ("34°C", "quota", 0))

    def test_unknown_location(self):
        shell.network(http(400, 1006))
        self.refresh()
        self.assertIn("não reconhece este local", shell.panel()["tip"])

    def test_server_error_and_garbage_are_temporary(self):
        for answer in (http(500, 9999), {"status": 200, "body": "<html>portal</html>"}, {"status": 200, "body": {}}):
            shell.network(answer)
            self.refresh()
            self.assertEqual((shell.panel()["problem"], shell.panel()["temp"]), ("server", "34°C"), answer)

    def test_returning_network_updates_at_once(self):
        shell.network(DOWN)
        self.refresh()
        shell.run("a._schedule(600);return 1;")
        shell.network(shell.ok(weather(temp_c=22)))
        shell.run("a._network.emit('network-changed',true);return 1;")
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "22°C", 4))

    def test_network_signal_is_ignored_when_data_is_fresh(self):
        shell.run("a._network.emit('network-changed',true);return 1;")
        time.sleep(2.6)
        self.assertEqual(shell.calls(), [])


class Options(Case):
    def test_language_changes_every_text_at_once(self):
        shell.network({"delay": 60000})                     # sem resposta: só o que muda na hora
        shell.setting("language", "en")
        p, t = shell.panel(), shell.popup()
        self.assertEqual(p["cond"], "Light rain")
        for text in ("Details and insights", "UV index: ", "Wind: ", "Good", "Not available in this region", "[Update now]"):
            self.assertIn(text, t)
        portuguese = shell.ev("(()=>{const {TEXT}=imports.misc.fileUtils.LoadedModules.find(m=>m.path.endsWith('/i18n.js')).module;"
                              "return Object.keys(TEXT.pt).filter(k=>TEXT.pt[k]!==TEXT.en[k]).map(k=>TEXT.pt[k].split('%s')[0].trim()).filter(Boolean);})()")
        self.assertGreater(len(portuguese), 25)
        shown = " | ".join([*t, p["tip"], p["cond"]]).replace(WEATHER["current"]["condition"]["text"], "")
        self.assertEqual([s for s in portuguese if s in shown], [])
        menu = shell.run("return [a.context_menu_item_about,a.context_menu_item_configure,a.context_menu_item_remove].map(i=>i.label.get_text());")
        self.assertEqual(menu, ["About...", "Configure...", "Remove 'Win11 Weather'"])
        shell.setting("language", "pt")
        self.assertIn("Detalhes e Insights", shell.popup())

    def test_portuguese_wind_direction(self):
        shell.network(shell.ok(weather(wind_dir="WSW")))
        self.refresh()
        self.assertIn("10 km/h (OSO)", shell.popup())

    def test_fahrenheit_brings_miles_without_a_request(self):
        shell.setting("unit", "F")
        t = shell.popup()
        self.assertEqual(shell.panel()["temp"], "93°F")
        self.assertIn("6 mph (NNE)", t)
        self.assertIn("6 mi", t)
        self.assertFalse([x for x in t if "km" in x])
        time.sleep(1)
        self.assertEqual(shell.calls(), [])

    def test_twelve_hour_clock(self):
        shell.gsettings("org.cinnamon.desktop.interface", "clock-use-24h", "false")
        self.assertTrue(shell.wait(lambda: "5:44 AM / 6:51 PM" in shell.popup()), shell.popup())

    def test_new_location_never_shows_the_old_data(self):
        shell.network({**shell.ok(weather(temp_c=11)), "delay": 700})
        shell.setting("location", LISBON)
        self.assertEqual((shell.panel()["temp"], shell.panel()["cond"]), (None, "Atualizando…"))
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "11°C"))
        self.assertTrue(shell.panel()["tip"].startswith("Lisboa, Portugal"))

    def test_late_answer_of_a_replaced_request_is_dropped(self):
        shell.network({**shell.ok(weather(temp_c=1)), "delay": 900})
        shell.run("a._refresh();return 1;")
        shell.network(shell.ok(weather(temp_c=2)))
        shell.run("a._refresh();return 1;")
        time.sleep(1.3)
        self.assertEqual(shell.panel()["temp"], "2°C")

    def test_several_changes_make_one_request(self):
        for v in (20, 25, 30):
            shell.setting("update-interval", v)
        time.sleep(1.2)
        self.assertEqual(len(shell.calls()), 1, shell.calls())


class Alerts(Case):
    def show(self, *alerts):
        w = weather()
        w["alerts"] = {"alert": list(alerts)}
        shell.network(shell.ok(w))
        self.refresh()
        return shell.run("""const St=imports.gi.St;return a._content.get_children()
 .filter(c=>(c.get_style_class_name()||'').includes('win11-popup-alert')).map(c=>{const o=[];
 const walk=n=>{if(n instanceof St.Label)o.push(n.get_text());else n.get_children().forEach(walk);};walk(c);
 return {level:c.get_style_class_name().match(/alert-(\\w+)/)[1],icon:c.get_first_child().gicon.get_file().get_basename(),texts:o};});""")

    def alert(self, event, severity, hours=24, desc="Texto do aviso."):
        return {"event": event, "severity": severity, "expires": iso(hours), "desc": desc, "headline": "h"}

    def test_all_of_them_worst_first_in_the_official_colours(self):
        got = self.show(self.alert("Chuvas Intensas", "Moderate"), self.alert("Tempestade", "Severe"),
                        self.alert("Onda de Calor", "Extreme"))
        self.assertEqual([(g["level"], g["icon"]) for g in got],
                         [("red", "heat-red.svg"), ("orange", "thunderstorm-orange.svg"), ("yellow", "rainstorm-yellow.svg")])
        self.assertTrue(got[0]["texts"][0].startswith("Onda de Calor • até "), got)
        self.assertEqual(got[0]["texts"][1], "Texto do aviso.")

    def test_repeated_and_expired_are_left_out(self):
        twice = self.alert("Tempestade", "Severe")
        got = self.show(twice, dict(twice), self.alert("Geada", "Moderate", hours=-1))
        self.assertEqual(len(got), 1)

    def test_long_description_is_cut_and_incomplete_alert_survives(self):
        got = self.show(self.alert("Flood Warning", "Severe", desc="palavra " * 400), {"event": "", "severity": None})
        self.assertLess(len(got[0]["texts"][1]), 185)
        self.assertTrue(got[0]["texts"][1].endswith("…"))
        self.assertEqual(got[1]["texts"], ["Alerta meteorológico"])


class Popup(Case):
    def test_stays_open_and_attached_when_the_content_changes(self):
        shell.run("a.menu.open(false);return 1;")
        time.sleep(0.5)
        before = shell.box("a.menu.actor")
        w = weather(temp_c=17)
        w["alerts"] = {"alert": [{"event": "Tempestade", "severity": "Severe", "expires": iso(5), "desc": "d " * 120}]}
        shell.network(shell.ok(w))
        self.refresh()
        time.sleep(0.4)
        after = shell.box("a.menu.actor")
        self.assertTrue(shell.run("return a.menu.isOpen;"))
        self.assertIn("17°C", shell.popup())
        self.assertGreater(after[3], before[3])
        self.assertEqual(after[1] + after[3], before[1] + before[3], "o popup deve continuar colado à barra")
        shell.run("a.menu.close(false);return 1;")
        self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)

    def test_wrapped_texts_stay_inside_their_boxes(self):
        w = weather()
        w["alerts"] = {"alert": [
            {"event": "Onda de Calor", "severity": "Extreme", "expires": iso(50), "desc": "Risco à saúde. " * 9},
            {"event": "Aviso de tempestade severa com nome comprido o bastante para quebrar a linha do título",
             "severity": "Severe", "expires": iso(30), "desc": "Curto."},
            {"event": "Geada", "severity": "Moderate"}]}
        for answer in (shell.ok(w), http(401, 2006), http(400, 1006)):
            for language in ("pt", "en"):
                shell.setting("language", language)
                shell.network(answer)
                self.refresh()
                shell.run("a.menu.open(false);return 1;")
                time.sleep(0.5)
                with self.subTest(status=answer["status"], language=language):
                    self.assert_no_overflow()
                shell.run("a.menu.close(false);return 1;")

    def test_no_blank_space_and_steady_width(self):
        """O texto do tempo muda de tamanho o dia todo: o popup não pode mudar de largura nem sobrar embaixo."""
        widths = set()
        for text in ("Sol", "Chuva irregular nas proximidades", "Chuva irregular nas proximidades e vento",
                     "Possibilidade de chuva torrencial com trovoada em algumas regiões próximas"):
            for alerts in ([], [{"event": "Tempestade", "severity": "Severe", "expires": iso(9), "desc": "Risco. " * 30}]):
                w = weather()
                w["current"]["condition"]["text"] = text
                w["alerts"] = {"alert": alerts}
                shell.network(shell.ok(w))
                self.refresh()
                shell.run("a.menu.open(false);return 1;")
                time.sleep(0.4)
                with self.subTest(text=text, alerts=len(alerts)):
                    content, scroll = shell.box("a._content"), shell.box("a._content.get_parent().get_parent()")
                    self.assertEqual(content[3], shell.run("return Math.round(a._content.get_preferred_height(a._content.width)[1]);"))
                    self.assertEqual(scroll[3], content[3], "sobra abaixo do conteúdo")
                widths.add(shell.box("a.menu.actor")[2])
                shell.run("a.menu.close(false);return 1;")
        self.assertEqual(len(widths), 1, widths)

    def test_long_texts_wrap_inside_the_popup(self):
        w = weather()
        w["current"]["condition"]["text"] = "Possibilidade de chuva torrencial com trovoada em algumas regiões próximas"
        shell.network(shell.ok(w))
        shell.setting("location", {**GOIANIA, "label": "São José do Vale do Rio Preto, Rio de Janeiro, Brasil"})
        time.sleep(1)
        shell.run("a.menu.open(false);return 1;")
        time.sleep(0.5)
        self.assertLess(shell.box("a.menu.actor")[2], 420)
        self.assert_no_overflow()


class Lifecycle(Case):
    def test_reload_picks_up_helper_modules(self):
        """Editar um módulo auxiliar e recarregar o applet basta; antes era preciso reiniciar o Cinnamon."""
        copy_dir = tempfile.mkdtemp(dir=shell.RUN)
        app = os.path.join(copy_dir, "app")
        shutil.copytree(ROOT, app, ignore=shutil.ignore_patterns(".git", "data", "tests", "tools"))
        link = f"{shell.RUN}/home/.local/share/cinnamon/applets/{shell.UUID}"
        real = os.readlink(link)

        def point(target):
            os.symlink(target, link + ".tmp")
            os.replace(link + ".tmp", link)
            shell.ev(f"(()=>{{imports.ui.extension.reloadExtension('{shell.UUID}',imports.ui.extension.Type.APPLET);return 1;}})()")
            time.sleep(1.5)
        try:
            point(app)
            i18n = os.path.join(app, "i18n.js")
            text = shell.read(i18n).replace('offline: "Sem conexão"', 'offline: "TEXTO NOVO"')
            with open(i18n, "w") as f:
                f.write(text)
            point(app)
            shell.setting("api-key", "")
            self.assertTrue(shell.wait(lambda: shell.panel()["cond"] == "TEXTO NOVO", 3), shell.panel())
        finally:
            point(real)

    def test_removed_applet_goes_quiet(self):
        shell.network({**shell.ok(weather(temp_c=5)), "delay": 800})
        shell.run("global.__gone=a;a.__render=0;const r=a._render;a._render=function(){this.__render++;r.call(this);};"
                  "a._refresh();a._onQueryChanged();a.menu.open(false);return 1;")
        enabled = shell.ev("global.settings.get_strv('enabled-applets')")
        try:
            shell.ev("(()=>{global.__gone.__render=0;global.settings.set_strv('enabled-applets',[]);return 1;})()")
            time.sleep(2)
            left = shell.ev("(()=>{const g=global.__gone;return {render:g.__render,calls:g.__calls.length,"
                            "timers:[g._updateId,g._settleId,g._reopenId]};})()")
            self.assertEqual(left, {"render": 0, "calls": 1, "timers": [0, 0, 0]})
            self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)
        finally:
            shell.ev(f"(()=>{{delete global.__gone;global.settings.set_strv('enabled-applets',{json.dumps(enabled)});return 1;}})()")
            self.assertTrue(shell.wait(lambda: shell.ev(f"{shell.INSTANCES}.length") == 1))
            time.sleep(0.5)

    def test_no_disk_access_while_drawing(self):
        """O applet pode morar num HD lento: desenhar não pode consultar o disco na thread do Cinnamon."""
        hits = shell.run("""const Gio=imports.gi.Gio;const P=Gio.File.new_for_path('/').constructor.prototype;const log=[];
 const names=['query_exists','query_info','load_contents','enumerate_children'].filter(n=>typeof P[n]==='function');
 const saved={};names.forEach(n=>{saved[n]=P[n];P[n]=function(...x){log.push(n+' '+this.get_path());return saved[n].apply(this,x);};});
 try{a._gicons.clear();a._render();}finally{names.forEach(n=>{P[n]=saved[n];});}return {names:names.length,log};""")
        self.assertGreater(hits["names"], 0)
        self.assertEqual(hits["log"], [])


class SettingsPage(Case):
    def windows(self):
        return shell.ev("global.display.list_windows(0).filter(w=>w.get_wm_class()==='Xlet-settings.py').map(w=>w.get_pid())")

    def tearDown(self):
        shell.ev("(()=>{global.display.list_windows(0).forEach(w=>w.delete(global.get_current_time()));return 1;})()")
        shell.wait(lambda: not self.windows())
        super().tearDown()

    def test_window_follows_the_language(self):
        shell.run("const G=imports.gi.GLib;a.__langs=[];const real=G.spawn_async;G.spawn_async=function(d,argv,env,f,s){"
                  "a.__langs.push(env.find(x=>x.startsWith('LANGUAGE=')));return real.call(G,d,argv,env,f,s);};"
                  "global.__spawn=()=>{G.spawn_async=real;};return 1;")
        try:
            shell.run("a.configureApplet();return 1;")
            self.assertTrue(shell.wait(lambda: len(self.windows()) == 1, 20))
            first = self.windows()[0]
            shell.run("a.configureApplet();return 1;")
            time.sleep(1.5)
            self.assertEqual(self.windows(), [first], "um segundo clique só traz a janela para a frente")
            shell.setting("language", "en")
            self.assertTrue(shell.wait(lambda: len(self.windows()) == 1 and self.windows() != [first], 20))
            self.assertEqual(shell.run("return a.__langs;"), ["LANGUAGE=pt_BR", "LANGUAGE=en"])
        finally:
            shell.ev("(()=>{global.__spawn();delete global.__spawn;return 1;})()")

    def test_translation_is_installed(self):
        rel = f"locale/pt_BR/LC_MESSAGES/{shell.UUID}.mo"
        with open(os.path.join(ROOT, rel), "rb") as a, open(f"{shell.RUN}/home/.local/share/{rel}", "rb") as b:
            self.assertEqual(a.read(), b.read())

    def test_key_test_button(self):
        shell.ev("(()=>{const M=imports.ui.main;global.__notify=M.notify;global.__said=[];"
                 "M.notify=(title,text)=>{global.__said.push(text);};return 1;})()")
        try:
            def said():
                shell.run("global.__said.length=0;a._testKeys();return 1;")
                self.assertTrue(shell.wait(lambda: shell.ev("global.__said.length") == 1))
                return shell.ev("global.__said[0]")
            shell.network(shell.ok(WEATHER), shell.ok(NO_POLLEN))
            self.assertEqual(said(), "WeatherAPI.com: OK\nOpen-Meteo: OK")
            shell.network(http(401, 2006), DOWN)
            self.assertEqual(said(), "WeatherAPI.com: falhou (HTTP 401)\nOpen-Meteo: falhou (Nome ou serviço desconhecido)")
            shell.run("a.apiKey='';return 1;")
            self.assertEqual(said(), "WeatherAPI.com: chave ausente")
        finally:
            shell.ev("(()=>{imports.ui.main.notify=global.__notify;delete global.__notify;delete global.__said;return 1;})()")


class Looks(Case):
    """Temas, alturas e lados de painel, medidos nos atores."""

    def tearDown(self):
        shell.run("a.menu.close(false);return 1;")
        shell.gsettings("org.cinnamon.theme", "name", "Mint-Y-Dark-Aqua")
        shell.gsettings("org.cinnamon", "panels-enabled", "['1:0:bottom']")
        shell.gsettings("org.cinnamon", "panels-height", "['1:48']")
        shell.gsettings("org.cinnamon.desktop.interface", "text-scaling-factor", "1.0")
        time.sleep(1)
        super().tearDown()

    def contrast(self, label, surface):
        """Contraste WCAG entre a cor do texto e o fundo do tema em que ele está."""
        fg, bg = shell.run(f"const f={label}.get_theme_node().get_foreground_color(),b={surface}.get_theme_node().get_background_color();"
                           "return [[f.red,f.green,f.blue],[b.red,b.green,b.blue]];")

        def lum(c):
            c = [v / 255 for v in c]
            c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
        a, b = sorted((lum(fg), lum(bg)), reverse=True)
        return (a + 0.05) / (b + 0.05)

    def test_readable_in_dark_and_light_themes(self):
        for theme in ("Mint-Y-Dark-Aqua", "Mint-Y", "Mint-L"):
            if not os.path.isdir(f"/usr/share/themes/{theme}/cinnamon"):
                continue
            shell.gsettings("org.cinnamon.theme", "name", theme)
            time.sleep(1.5)
            shell.run("a.menu.open(false);return 1;")
            time.sleep(0.6)
            with self.subTest(theme=theme):
                for label in ("a._tempLabel", "a._condLabel"):
                    self.assertGreater(self.contrast(label, "a.panel.actor"), 4.5, label)
                labels = shell.run("""const St=imports.gi.St;global.__labels=[];const walk=n=>{if(n instanceof St.Label)global.__labels.push(n);
 else n.get_children().forEach(walk);};walk(a._content);return global.__labels.map(l=>l.get_text());""")
                for i, text in enumerate(labels):
                    self.assertGreater(self.contrast(f"global.__labels[{i}]", "a.menu.actor"), 4.5, text)
            shell.run("delete global.__labels;a.menu.close(false);return 1;")

    def fits(self, where):
        """Todo texto e ícone visível do botão cabe dentro do painel."""
        px, py, pw, ph = shell.box("a.panel.actor")
        for actor in ("a._icon", "a._tempLabel", "a._condLabel"):
            if not shell.run(f"return {actor}.visible&&{actor}.mapped;"):
                continue
            x, y, w, h = shell.box(actor)
            nat_w, nat_h = shell.run(f"return [{actor}.get_preferred_width(-1)[1],{actor}.get_preferred_height(-1)[1]].map(Math.round);")
            msg = f"{where}: {actor} {[x, y, w, h]} natural {[nat_w, nat_h]} no painel {[px, py, pw, ph]}"
            self.assertTrue(x >= px and y >= py and x + w <= px + pw and y + h <= py + ph, msg)
            self.assertTrue(w >= nat_w and h >= nat_h, "cortado, " + msg)

    def test_every_panel_height(self):
        for height, two_lines in ((24, False), (28, False), (32, False), (36, False), (40, True), (48, True), (60, True)):
            shell.gsettings("org.cinnamon", "panels-height", f"['1:{height}']")
            time.sleep(0.8)
            with self.subTest(height=height):
                self.assertEqual(shell.box("a.panel.actor")[3], height)
                self.fits(f"altura {height}")
                self.assertEqual(shell.run("return a._textBox.get_vertical();"), two_lines)
                if not two_lines:
                    temp, cond = shell.box("a._tempLabel"), shell.box("a._condLabel")
                    self.assertGreaterEqual(cond[0] - (temp[0] + temp[2]), 5, "temperatura e condição coladas")

    def test_large_text(self):
        for height in (28, 40, 48, 60):
            shell.gsettings("org.cinnamon.desktop.interface", "text-scaling-factor", "1.0")
            shell.gsettings("org.cinnamon", "panels-height", f"['1:{height}']")
            time.sleep(1)
            shell.gsettings("org.cinnamon.desktop.interface", "text-scaling-factor", "1.4")
            time.sleep(1.2)
            with self.subTest(height=height):
                self.fits(f"texto a 140%, altura {height}")
        shell.run("a.menu.open(false);return 1;")
        time.sleep(0.5)
        self.assert_no_overflow()
        self.assertEqual(shell.box("a._content")[3], shell.box("a._content.get_parent().get_parent()")[3])

    def test_narrow_side_panels(self):
        shell.gsettings("org.cinnamon", "panels-enabled", "['1:0:left']")
        for width in (28, 32, 36, 40):
            shell.gsettings("org.cinnamon", "panels-height", f"['1:{width}']")
            time.sleep(1)
            for unit, celsius, fahrenheit in (("C", -12, 10.4), ("F", 40, 104)):
                shell.network(shell.ok(weather(temp_c=celsius, temp_f=fahrenheit)))
                shell.setting("unit", unit)
                self.refresh()
                with self.subTest(width=width, unit=unit):
                    self.fits(f"barra lateral de {width}")

    def test_side_panel_is_never_empty(self):
        shell.gsettings("org.cinnamon", "panels-enabled", "['1:0:left']")
        time.sleep(1.5)
        shell.network({"delay": 60000})
        shell.run("a._lastWeather=null;a._render();a._refresh();return 1;")
        self.assertEqual(shell.panel()["state"], "loading")
        self.assertEqual(shell.panel()["temp"], "…")
        self.fits("painel lateral carregando")

    def test_side_and_top_panels(self):
        for side in ("left", "right", "top"):
            shell.gsettings("org.cinnamon", "panels-enabled", f"['1:0:{side}']")
            time.sleep(1.5)
            with self.subTest(side=side):
                self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0, "o Cinnamon reclamou do tipo de painel")
                self.fits(f"painel {side}")
                p = shell.panel()
                self.assertEqual((p["temp"], p["cond"]), ("34°C", "Chuva fraca") if side == "top" else ("34°", None))
                self.assertIn("34°C • Chuva fraca", p["tip"])
                shell.run("a.menu.open(false);return 1;")
                time.sleep(0.5)
                x, y, w, h = shell.box("a.menu.actor")
                self.assertTrue(x >= 0 and y >= 0 and x + w <= 1920 and y + h <= 1080, (x, y, w, h))
                shell.run("a.menu.close(false);return 1;")


class SmallScreen(Case):
    """Notebook de 1366x768: o popup mais alto possível ainda cabe na tela."""

    @classmethod
    def setUpClass(cls):
        shell.start(os.environ.get("APPLET_DIR", ROOT), NESTED_SIZE="1366x768")

    @classmethod
    def tearDownClass(cls):
        shell.start(os.environ.get("APPLET_DIR", ROOT))

    def test_popup_with_many_alerts_fits(self):
        w = weather()
        w["alerts"] = {"alert": [
            {"event": f"Aviso {i} de tempestade severa com granizo e ventos intensos", "severity": "Severe",
             "expires": iso(30 + i), "desc": "Risco de corte de energia e queda de árvores. " * 9} for i in range(5)]}
        shell.network(shell.ok(w))
        self.refresh()
        shell.run("a.menu.open(false);return 1;")
        time.sleep(0.6)
        x, y, width, height = shell.box("a.menu.actor")
        top = shell.box("a.panel.actor")[1]
        self.assertTrue(y >= 0 and y + height <= top, f"popup {[x, y, width, height]}, barra em {top}")
        _, ry, _, rh = shell.box("a._refreshItem.actor")
        self.assertTrue(0 <= ry and ry + rh <= top, "o botão de atualizar deve ficar visível")
        self.assertEqual(shell.run(SCROLL), {"overflow": True, "bar": True})
        # rolar e redesenhar tudo têm de dar a mesma imagem: nenhum resto do desenho anterior
        area = [0, 0, width, top]
        shell.run("const d=a._content.get_parent().get_parent().get_vscroll_bar().get_adjustment();d.value=d.upper;return 1;")
        time.sleep(0.6)
        scrolled = shell.read_bytes(shell.shot(f"{shell.RUN}/a.png", area))
        shell.ev("(()=>{global.stage.queue_redraw();return 1;})()")
        time.sleep(0.6)
        self.assertEqual(scrolled, shell.read_bytes(shell.shot(f"{shell.RUN}/b.png", area)), "restos ao rolar")
        shell.run("a.menu.close(false);return 1;")
        shell.network(shell.ok(WEATHER))
        self.refresh()
        shell.run("a.menu.open(false);return 1;")
        time.sleep(0.6)
        self.assertEqual(shell.run(SCROLL), {"overflow": False, "bar": False}, "sem alertas cabe inteiro, sem barra")
        self.assertEqual(shell.box("a._content")[2], shell.box("a.menu.box")[2], "a barra não pode reservar espaço")
        shell.run("a.menu.close(false);return 1;")


if __name__ == "__main__":
    unittest.main()
