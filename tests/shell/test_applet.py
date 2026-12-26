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

# O INMET escreve no horário de Brasília: com outro fuso, os textos esperados abaixo mudariam de dia.
os.environ["TZ"] = "America/Sao_Paulo"
time.tzset()

KEY = "CHAVE-DE-TESTE-123"
WEATHER = json.loads(shell.read(os.path.join(HERE, "fixtures", "weather.json")))
NO_POLLEN = {"current": {k: None for k in ("alder_pollen", "birch_pollen", "grass_pollen", "mugwort_pollen",
                                           "olive_pollen", "ragweed_pollen")}}
EURO_POLLEN = {"current": {**NO_POLLEN["current"], "birch_pollen": 63.4, "grass_pollen": 4}}
GOIANIA = {"id": 3462377, "country": "BR", "admin1": "29", "admin2": "5208707", "label": "Goiânia, Goiás, Brasil",
           "lat": -16.67861, "lon": -49.25389}
LISBON = {"id": 2267057, "country": "PT", "admin1": "14", "admin2": "", "label": "Lisboa, Portugal", "lat": 38.71667,
          "lon": -9.13333}
SAO_PAULO = {"id": 3448439, "country": "BR", "admin1": "27", "admin2": "", "label": "São Paulo, São Paulo, Brasil",
             "lat": -23.5475, "lon": -46.63611}
DOWN = {"error": "Nome ou serviço desconhecido"}


def weather(**current):
    """Resposta da WeatherAPI.com para agora: três dias, hora a hora, a partir de hoje."""
    w = copy.deepcopy(WEATHER)
    now = datetime.datetime.now().astimezone()
    w["location"].update(localtime=now.strftime("%Y-%m-%d %H:%M"), localtime_epoch=int(now.timestamp()))
    w["current"]["last_updated_epoch"] = int(now.timestamp()) - 300
    w["current"].update(current)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    for i in range(3):
        day = start + datetime.timedelta(days=i)
        w["forecast"]["forecastday"].append({
            "date": day.strftime("%Y-%m-%d"), "astro": {"sunrise": "05:44 AM", "sunset": "06:51 PM"},
            "day": {"maxtemp_c": 35 + i, "maxtemp_f": 95 + i, "mintemp_c": 21 + i, "mintemp_f": 70 + i,
                    "daily_chance_of_rain": 17, "daily_chance_of_snow": 0, "condition": {"code": (1000, 1003, 1063)[i]}},
            "hour": [{"time": f"{day:%Y-%m-%d} {h:02}:00", "time_epoch": int(day.timestamp()) + h * 3600,
                      "temp_c": 24 + h % 12, "temp_f": 75 + h % 12, "chance_of_rain": h, "chance_of_snow": 0} for h in range(24)]})
    return w


def meteo(days=8):
    """Previsão diária da Open-Meteo, a partir de hoje."""
    dates = [(datetime.date.today() + datetime.timedelta(days=i)).isoformat() for i in range(days)]
    return {"daily": {"time": dates, "weather_code": [3, 2, 53, 51, 1, 63, 95, 1][:days],
                      "temperature_2m_max": [35.6, 36.8, 36.7, 36.3, 37.4, 37.2, 35.8, 37.3][:days],
                      "temperature_2m_min": [22.5, 23.0, 24.5, 23.4, 24.0, 25.6, 22.8, 25.9][:days],
                      "precipitation_probability_max": [25, 13, 39, 10, 2, 100, 64, 21][:days],
                      "cloud_cover_mean": [49, 24, 7, 11, 13, 90, 80, 20][:days]}}


def inmet(number, event, danger, start, end, text="Risco à saúde."):
    """Um aviso como o INMET publica; start e end são horas a partir de agora ou textos "dd/mm/aaaa hh:mm"."""
    def when(t):
        zone = datetime.timezone(datetime.timedelta(hours=-3))
        return t if isinstance(t, str) else (datetime.datetime.now(zone) + datetime.timedelta(hours=t)).strftime("%d/%m/%Y %H:%M")
    return {"alerta": f"INMET publica aviso iniciando em: {when(start)}. Terminando em: {when(end)}. {text}", "perigo": danger,
            "cor": "#F80703", "tipo": event, "id": number}


def whole_day(offset):
    day = datetime.date.today() + datetime.timedelta(days=offset)
    return f"{day:%d/%m/%Y} 00:00", f"{day:%d/%m/%Y} 23:59"


STORM = ("Chuva entre 20 e 30 mm/h ou até 50 mm/dia, ventos intensos (40-60 km/h), e queda de granizo. Baixo risco de corte de "
         "energia elétrica, estragos em plantações, queda de galhos de árvores e de alagamentos.")


SCROLL = """const s=a.flyout.scroll,d=s.get_vscroll_bar().get_adjustment();
 return {overflow:d.upper-d.page_size>1,bar:s.vscrollbar_visible};"""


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
    inmet = []

    def setUp(self):
        shell.gsettings("org.cinnamon.desktop.interface", "clock-use-24h", "true")
        shell.run("a.menu.close(false);return 1;")
        self.mark = shell.log_size()
        self.network()
        for key, value in (("api-key", KEY), ("language", "pt"), ("unit", "C"), ("custom-latlon", ""), ("panel-alerts", True),
                           ("update-interval", 15), ("location", self.location)):
            shell.setting(key, value)
        shell.run("a._settleId&&a._clearTimer('_settleId');a._extras={};a._lastWeather=null;a._problem=null;"
                  "a.flyout._expanded.clear();a._refresh();return 1;")
        self.wait_state("ready")
        self.assertTrue(shell.wait(lambda: "…" not in shell.popup() and self.answered()))
        shell.run("a.__calls.length=0;return 1;")

    def tearDown(self):
        shell.run("a.menu.close(false);return 1;")
        self.assertEqual(shell.errors(self.mark), [])

    def network(self, weather_=None, **other):
        """Rede em ordem, exceto o que for dito: weather_, pollen, days, inmet."""
        answers = {"pollen": shell.ok(self.pollen), "days": shell.ok(meteo()), "inmet": shell.ok(self.inmet), **other}
        shell.network(weather_ or shell.ok(weather()), **answers)

    def answered(self):
        return shell.run("const x=a._extras;return !!(x.pollen&&x.days&&(x.alerts||!a._municipality()));")

    def wait_state(self, state, timeout=5):
        self.assertTrue(shell.wait(lambda: shell.panel()["state"] == state, timeout), shell.panel())

    def settle(self):
        """Espera o Cinnamon distribuir os tamanhos: antes disso, as medidas são as desejadas, não as da tela."""
        done = "return [a.menu.actor,a.flyout.actor,a.flyout.scroll,a.flyout.content].every(x=>!x.mapped||x.has_allocation());"
        self.assertTrue(shell.wait(lambda: shell.run(done)), "o popup não terminou de se arrumar")

    def refresh(self):
        shell.run("a._refresh();return 1;")
        time.sleep(0.3)
        self.settle()

    def open(self, seconds=0.5):
        shell.run("a.menu.open(false);return 1;")
        time.sleep(seconds)
        self.settle()

    def click(self, style, index=0):
        shell.run(f"{shell.find(style)}[{index}].emit('clicked',1);return 1;")
        time.sleep(0.2)
        self.settle()

    def assert_no_overflow(self):
        """Cada texto tem a altura e a largura de que precisa e cada ator cabe dentro de quem o contém."""
        self.settle()
        bad = shell.run("""const St=imports.gi.St;const bad=[];const walk=(n)=>{const [x,y]=n.get_transformed_position(),[w,h]=n.get_size();
 for(const c of n.get_children()){if(!c.visible)continue;const [cx,cy]=c.get_transformed_position(),[cw,ch]=c.get_size();
  const what=c instanceof St.Label?c.get_text():(c.get_style_class_name()||c.constructor.name);
  if(!c.rotation_angle_z&&(cx<x-1||cy<y-1||cx+cw>x+w+1||cy+ch>y+h+1))bad.push('fora da caixa: '+what);
  if(c instanceof St.Label){if(ch+c.margin_top+c.margin_bottom+1<c.get_preferred_height(cw)[1])bad.push('cortado: '+what);
   if(!c.clutter_text.line_wrap&&cw+1<c.get_preferred_width(-1)[1])bad.push('estreito: '+what);}
  else if(!(c instanceof St.Icon))walk(c);}};
 walk(a.flyout.content);walk(a.flyout.sources.get_parent().get_parent());return bad;""")
        self.assertEqual(bad, [])

    def assert_no_blank_space(self):
        self.settle()
        content, scroll = shell.box("a.flyout.content"), shell.box("a.flyout.scroll")
        natural = shell.run("return Math.round(a.flyout.content.get_preferred_height(a.flyout.content.width)[1]);")
        self.assertEqual((content[3], scroll[3]), (natural, natural), "sobra abaixo do conteúdo")


class Data(Case):
    def test_panel(self):
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["icon"]), ("34°C", "Chuva fraca", "light-showers-day.svg"))
        self.assertEqual(p["tip"], "Goiânia, Goiás, Brasil • 34°C • Chuva fraca")

    def test_popup(self):
        t = shell.popup()
        for text in ("Goiânia, Goiás, Brasil", "34", "°C", "Sensação 36°C", "Máx. 35° • Mín. 21°", "10 km/h (NNE)", "05:44", "18:51",
                     "Boa", "Indisponível nesta região"):
            self.assertIn(text, t)
        self.assertFalse([x for x in t if "Baixo" in x], "sem medição não é pólen baixo")
        self.assertTrue(t[-6].startswith("Atualizado às "), t)
        self.assertEqual(t[-5:], ["WeatherAPI.com", "•", "Open-Meteo", "•", "INMET"])

    def test_hours_and_days(self):
        now = datetime.datetime.now()
        t = shell.popup()
        hours = [f"{(now + datetime.timedelta(hours=i)).hour:02}:00" for i in range(7)]
        self.assertEqual([x for x in t if x.endswith(":00")][:7], hours)
        names = ("seg", "ter", "qua", "qui", "sex", "sáb", "dom")
        days = [names[(now + datetime.timedelta(days=i)).weekday()] for i in range(1, 8)]
        self.assertEqual([x for x in t if x in names], days)
        first = t.index(days[0])
        self.assertEqual(t[first:first + 4], [days[0], "36°", "22°", "17%"], "amanhã vem da WeatherAPI.com")
        last = t.index(days[-1])
        self.assertEqual(t[last:last + 4], [days[-1], "37°", "26°", "21%"], "o sétimo dia vem da Open-Meteo")
        icons = shell.run("const out=[];const walk=n=>{if(n.gicon)out.push(n.gicon.get_file().get_basename());n.get_children().forEach(walk);};"
                          f"walk({shell.find('wx-days')}[0]);return out.filter(i=>i!=='drop.svg');")
        self.assertEqual(icons, ["partly-cloudy-day.svg", "light-showers-day.svg", "clear-day.svg", "clear-day.svg", "rain.svg",
                                 "thunderstorm-heavy.svg", "partly-cloudy-day.svg"])

    def test_columns_line_up(self):
        self.open()
        columns = shell.run(f"return {shell.find('wx-column')}.map(c=>[c.get_transformed_position()[0],c.width].map(Math.round));")
        self.assertEqual(len(columns), 14)
        self.assertEqual(columns[:7], columns[7:], "a hora e o dia de cada coluna ficam alinhados")

    def test_missing_days_are_admitted(self):
        self.network(days=DOWN)
        shell.run("a._extras={};return 1;")
        self.refresh()
        t = shell.popup()
        self.assertEqual(shell.run(f"return {shell.find('wx-column')}.length;"), 9)
        self.assertTrue([x for x in t if "Open-Meteo não respondeu" in x], t)
        self.assertIsNone(shell.panel()["problem"], "o tempo de agora não depende disso")

    def test_old_days_survive_a_failure(self):
        shell.run("a._extras.days.at=0;return 1;")
        self.network(days=http(500, 0))
        self.refresh()
        self.assertEqual(shell.run(f"return {shell.find('wx-column')}.length;"), 14)
        self.assertFalse([x for x in shell.popup() if "não respondeu" in x])

    def test_pollen_failure_does_not_hold_or_hide_the_weather(self):
        shell.run("delete a._extras.pollen;return 1;")
        self.network(shell.ok(weather(temp_c=20)), pollen={**DOWN, "delay": 1500})
        self.refresh()
        self.assertEqual(shell.panel()["temp"], "20°C")
        self.assertIn("…", shell.popup())
        self.assertTrue(shell.wait(lambda: "Indisponível no momento" in shell.popup()))
        self.assertIsNone(shell.panel()["problem"])

    def test_only_the_weather_is_asked_every_cycle(self):
        self.refresh()
        self.assertEqual(len(shell.calls()), 1, shell.calls())

    def test_refresh_button_asks_everything_again(self):
        self.open()
        self.network({**shell.ok(weather(temp_c=12)), "delay": 500})
        self.click("wx-icon-button")
        self.assertIn("Atualizando…", shell.popup())
        self.assertTrue(shell.wait(lambda: "12" in shell.popup()))
        self.assertNotIn("Atualizando…", shell.popup())
        self.assertTrue(shell.wait(lambda: len(shell.calls()) == 4), shell.calls())
        self.assertTrue(shell.run("return a.menu.isOpen;"))

    def test_paid_plan_needs_no_second_source(self):
        w = weather()
        first = datetime.date.fromisoformat(w["forecast"]["forecastday"][0]["date"])
        extra = copy.deepcopy(w["forecast"]["forecastday"][2])
        w["forecast"]["forecastday"] += [{**extra, "hour": [], "date": (first + datetime.timedelta(days=i)).isoformat()} for i in range(3, 8)]
        self.network(shell.ok(w))
        shell.run("a._extras={};return 1;")
        self.refresh()
        self.assertFalse([c for c in shell.calls() if "daily=" in c], shell.calls())
        self.assertEqual(shell.run(f"return {shell.find('wx-column')}.length;"), 14)

    def test_requests_say_who_is_asking(self):
        self.assertRegex(shell.run("return a.__agent;"), r"^win11-weather-cinnamon/\d+\.\d+\.\d+ \(\+https://github\.com/")

    def test_polar_day_has_no_clock(self):
        w = weather()
        w["forecast"]["forecastday"][0]["astro"].update(sunrise="No sunrise", sunset="No sunset")
        self.network(shell.ok(w))
        self.refresh()
        t = shell.popup()
        self.assertEqual([t[t.index(k) + 1] for k in ("Nascer do sol", "Pôr do sol")], ["—", "—"])


class EuropeanPollen(Case):
    location = LISBON
    pollen = EURO_POLLEN

    def test_value(self):
        self.assertIn("Alto (63 grãos/m³)", shell.popup())


class Inmet(Case):
    """Avisos oficiais no Brasil."""
    inmet = [inmet(56864, "Tempestade", "Perigo Potencial", *whole_day(1), STORM),
             inmet(56826, "Onda de Calor", "Grande Perigo", -60, 51, "Risco à saúde.")]

    def titles(self):
        return shell.run(f"return {shell.find('wx-alert-text')}.map(t=>t.get_children().map(l=>l.get_text()));")

    def test_worst_first_with_the_official_degree(self):
        got = self.titles()
        self.assertEqual([g[0] for g in got], ["Onda de Calor", "Tempestade"])
        self.assertRegex(got[0][1], r"^Grande Perigo • Em vigor até \d\d/\d\d \d\d:\d\d$")
        self.assertEqual(got[1][1], "Perigo Potencial • Amanhã")

    def test_asked_by_municipality(self):
        shell.setting("location", SAO_PAULO)
        self.assertTrue(shell.wait(lambda: any("getByGeocode/3550308" in c for c in shell.calls()), 4), shell.calls())

    def test_not_asked_outside_brazil(self):
        w = weather()
        w["location"]["country"] = "Portugal"
        self.network(shell.ok(w))
        shell.setting("location", LISBON)
        self.assertTrue(shell.wait(lambda: any("38.71667" in c for c in shell.calls()), 4))
        self.wait_state("ready")
        time.sleep(0.3)
        self.assertFalse([c for c in shell.calls() if "inmet" in c])
        self.assertEqual(self.titles(), [], "os avisos do local anterior não ficam")
        self.assertNotIn("INMET", shell.popup())

    def test_another_city_never_shows_the_warnings_of_the_last_one(self):
        self.network(inmet={**shell.ok([inmet(9, "Geada", "Perigo", -2, 9)]), "delay": 900}, days={**shell.ok(meteo()), "delay": 900})
        shell.setting("location", SAO_PAULO)
        self.assertEqual(self.titles(), [])
        self.wait_state("ready")
        self.assertEqual(self.titles(), [], "os da cidade nova ainda não chegaram")
        self.assertEqual(shell.run(f"return {shell.find('wx-column')}.length;"), 9, "nem os dias da Open-Meteo")
        self.assertTrue(shell.wait(lambda: [t[0] for t in self.titles()] == ["Geada"], 4), self.titles())

    def test_manual_coordinates_use_the_nearest_municipality(self):
        shell.setting("custom-latlon", " -23.55, -46.63 ")
        self.assertTrue(shell.wait(lambda: any("getByGeocode/3550308" in c for c in shell.calls()), 20), shell.calls())
        self.wait_state("ready")
        self.assertTrue(shell.popup()[0].startswith(WEATHER["location"]["name"]), shell.popup()[0])

    def test_brazil_without_municipality_is_explained(self):
        shell.setting("location", {**GOIANIA, "id": 1, "admin2": ""})
        self.assertTrue(shell.wait(lambda: [t for t in shell.popup() if "escolha a cidade na lista" in t], 4), shell.popup())

    def test_silence_is_not_the_same_as_no_warnings(self):
        shell.run("a._extras.alerts.at=0;return 1;")
        for answer in (DOWN, http(500, 0), shell.ok({"message": "manutenção"})):
            self.network(inmet=answer)
            self.refresh()
            with self.subTest(answer=answer):
                self.assertTrue([t for t in shell.popup() if "O INMET não respondeu" in t])
                self.assertEqual(len(self.titles()), 2, "os avisos já conhecidos continuam valendo")
                self.assertIsNone(shell.panel()["problem"])
        self.network(inmet=shell.ok([]))
        self.refresh()
        self.assertFalse([t for t in shell.popup() if "não respondeu" in t])
        self.assertEqual(self.titles(), [])

    def test_shown_even_when_the_weather_fails(self):
        self.network(http(401, 2006))
        self.refresh()
        self.assertEqual(shell.panel()["cond"], "Sem conexão")
        self.assertEqual([g[0] for g in self.titles()], ["Onda de Calor", "Tempestade"])

    def test_english(self):
        shell.setting("language", "en")
        got = self.titles()
        self.assertEqual(got[1], ["Storm", "Potential danger • Tomorrow"])
        self.assertTrue(got[0][1].startswith("Great danger • In force until "), got)

    def test_expired_on_opening(self):
        """Entre uma consulta e outra o aviso vence: ao abrir o popup, ele já não está lá."""
        shell.run("a._extras.alerts.data[1].end=Date.now()+400;return 1;")
        shell.run("a._render();return 1;")
        self.assertEqual(len(self.titles()), 2)
        time.sleep(0.6)
        self.open()
        self.assertEqual([g[0] for g in self.titles()], ["Tempestade"])

    def test_opens_with_a_click_and_stays_open(self):
        self.open()
        before = shell.box("a.menu.actor")
        detail = f"{shell.find('wx-alert-detail')}.map(d=>d.visible)"
        self.assertEqual(shell.run(f"return {detail};"), [False, False])
        self.assertNotIn(STORM, shell.popup())
        self.click("wx-alert", 1)
        self.assertEqual(shell.run(f"return {detail};"), [False, True])
        self.assertIn(STORM, shell.popup())
        after = shell.box("a.menu.actor")
        self.assertGreater(after[3], before[3])
        self.assertEqual(after[1] + after[3], before[1] + before[3], "o popup continua colado à barra")
        self.assert_no_overflow()
        self.network(shell.ok(weather(temp_c=18)))
        self.refresh()
        self.assertEqual(shell.run(f"return {detail};"), [False, True], "uma atualização não fecha o que foi aberto")
        self.click("wx-alert", 1)
        self.assertEqual(shell.box("a.menu.actor")[3], before[3])

    def test_links_open_in_the_browser(self):
        shell.ev("(()=>{const G=imports.gi.Gio;global.__launch=G.app_info_launch_default_for_uri;global.__urls=[];"
                 "G.app_info_launch_default_for_uri=(u)=>{global.__urls.push(u);return true;};return 1;})()")
        try:
            self.click("wx-alert")
            for index in (0, 2, 3, 4):
                self.open(0.3)
                self.click("wx-link", index)
                self.assertFalse(shell.run("return a.menu.isOpen&&!a.menu._closing;"))
                time.sleep(0.3)
            self.assertEqual(shell.ev("global.__urls"), ["https://avisos.inmet.gov.br/56826", "https://www.weatherapi.com/",
                                                         "https://open-meteo.com/", "https://portal.inmet.gov.br/"])
        finally:
            shell.ev("(()=>{imports.gi.Gio.app_info_launch_default_for_uri=global.__launch;delete global.__launch;delete global.__urls;return 1;})()")


class PanelAlert(Case):
    """O aviso em vigor e o tempo se revezam no botão da barra."""
    inmet = [inmet(1, "Tempestade", "Perigo Potencial", *whole_day(1), STORM), inmet(2, "Vendaval", "Perigo", -2, 9),
             inmet(3, "Onda de Calor", "Grande Perigo", 20, 51)]

    def turn(self, alert):
        """Desenha o painel como se fosse a vez do aviso (ou do tempo)."""
        shell.run(f"a._turn=()=>({{alert:{json.dumps(alert)},left:60}});try{{a._render();}}finally{{delete a._turn;}}return 1;")
        return shell.panel()

    def test_turns(self):
        p = self.turn(True)
        self.assertEqual((p["temp"], p["cond"], p["icon"]), ("Vendaval", "34°C • Em vigor", "wind-orange.svg"),
                         "o mais grave dos que já valem")
        q = self.turn(False)
        self.assertEqual((q["temp"], q["cond"], q["icon"]), ("34°C", "Chuva fraca", "light-showers-day.svg"))
        for tip in (p["tip"], q["tip"]):
            self.assertRegex(tip, r"34°C • Chuva fraca\nVendaval • Perigo • Em vigor até ")
        self.assertNotIn("Onda de Calor", p["tip"], "a dica traz só o que está em vigor")

    def test_option(self):
        shell.setting("panel-alerts", False)
        self.assertEqual(self.turn(True)["temp"], "34°C")
        self.assertEqual(shell.run(f"return {shell.find('wx-alert')}.length;"), 3, "no popup eles continuam")
        shell.setting("panel-alerts", True)
        self.assertEqual(self.turn(True)["temp"], "Vendaval")

    def test_the_turn_counts_from_the_start_of_the_warning(self):
        got = shell.run("""const real=Date.now,since=1e12;const at=m=>{Date.now=()=>since+m*60000;return a._turn(since);};
 try{return [[-5,0,2.9,3,29,30,32,33].map(m=>at(m).alert),[1,3,29.5].map(m=>Math.round(at(m).left))];}finally{Date.now=real;}""")
        self.assertEqual(got, [[True, True, True, False, False, True, True, False], [120, 1620, 30]])

    def test_turns_change_by_themselves(self):
        shell.run("a._turn=()=>{const s=Date.now()/1000%4;return s<2?{alert:true,left:2-s}:{alert:false,left:4-s};};a._render();return 1;")
        try:
            seen = []
            end = time.time() + 9
            while time.time() < end:
                temp = shell.panel()["temp"]
                if not seen or seen[-1] != temp:
                    seen.append(temp)
                time.sleep(0.2)
        finally:
            shell.run("delete a._turn;a._render();return 1;")
        self.assertGreaterEqual(len(seen), 4, seen)
        self.assertEqual(set(seen), {"Vendaval", "34°C"})

    def test_shown_at_the_minute_it_comes_into_force_and_removed_when_it_ends(self):
        """Sem esperar a próxima consulta, que pode estar a horas de distância."""
        shell.run("const now=Date.now();a._extras.alerts.data=[{event:'Granizo',danger:'Perigo',level:'orange',start:now+1500,"
                  "end:now+5000,text:'',url:''}];a._render();return 1;")
        self.assertEqual(shell.panel()["temp"], "34°C")
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "Granizo", 4))
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "34°C", 6))
        self.assertNotIn("Granizo", shell.panel()["tip"])
        self.assertEqual(shell.run("return a._turnId;"), 0)

    def test_no_timer_without_a_warning_in_force(self):
        self.network(inmet=shell.ok([]))
        shell.run("a._extras.alerts.at=0;return 1;")
        self.refresh()
        self.assertEqual(shell.run("return a._turnId;"), 0)


class Failures(Case):
    def test_brief_failure_keeps_the_data_and_recovers_by_itself(self):
        self.network(DOWN, pollen=DOWN, days=DOWN, inmet=DOWN)
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["state"], p["problem"]), ("34°C", "Chuva fraca", "ready", "network"))
        self.assertIn("Sem conexão • dados de ", p["tip"])
        self.assertTrue([t for t in shell.popup() if t.startswith("Sem conexão • dados de ")])
        self.network(shell.ok(weather(temp_c=21)))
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
        self.network(shell.ok(w))
        self.refresh()
        shown = shell.popup()
        for text in shown:
            self.assertNotRegex(text, r"NaN|undefined|null|\(\)|—.")
        self.assertIn("Desconhecida", shown)
        self.assertIn("Chuva fraca", shown, "sem o texto da API, vale o do applet")
        self.open()
        self.assert_no_overflow()
        broken = weather()
        del broken["current"]["condition"]
        self.network(shell.ok(broken))
        self.refresh()
        self.assertEqual((shell.panel()["problem"], shell.panel()["temp"]), ("server", "34°C"))

    def test_long_outage_says_no_connection(self):
        self.network(DOWN)
        shell.run("a._lastOk=Date.now()-61*60000;return 1;")
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["cond"], p["icon"]), (None, "Sem conexão", "unavailable.svg"))
        self.assertIn("O applet continua tentando", p["tip"])
        self.assertIn("Tentar novamente", shell.popup())
        self.network(shell.ok(weather(temp_c=23)))
        self.open()
        self.click("wx-button")
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "23°C", 3))

    def test_delay_grows_up_to_five_minutes(self):
        self.network(DOWN)
        shell.run("a.__delays=[];a.__s=a._schedule;a._schedule=function(s){this.__delays.push(s);a.__s.call(this,s);};return 1;")
        try:
            for _ in range(7):
                self.refresh()
            delays = [d for d in shell.run("return a.__delays;") if d != 900]
        finally:
            shell.run("delete a._schedule;return 1;")
        self.assertEqual(delays, [10, 30, 60, 120, 300, 300, 300])

    def test_rejected_key_is_explained_and_never_logged(self):
        self.network(http(401, 2006))
        self.refresh()
        self.assertEqual(shell.panel()["cond"], "Sem conexão")
        self.assertIn("recusou a chave", shell.panel()["tip"])
        self.assertIn("Abrir as configurações", shell.popup())
        written = shell.log(self.mark)
        self.assertIn("HTTP 401 (https://api.weatherapi.com/v1/forecast.json)", written)
        self.assertNotIn(KEY, written)

    def test_missing_key(self):
        shell.setting("api-key", "   ")
        self.assertTrue(shell.wait(lambda: shell.panel()["problem"] == "noKey", 3))
        self.assertEqual([c for c in shell.calls() if "weatherapi" in c], [])
        self.assertIn("Informe sua chave", shell.panel()["tip"])

    def test_spent_quota_keeps_data_without_insisting(self):
        self.network(http(403, 2007))
        self.refresh()
        p = shell.panel()
        self.assertEqual((p["temp"], p["problem"], p["failures"]), ("34°C", "quota", 0))

    def test_unknown_location(self):
        self.network(http(400, 1006))
        self.refresh()
        self.assertIn("não reconhece este local", shell.panel()["tip"])

    def test_server_error_and_garbage_are_temporary(self):
        for answer in (http(500, 9999), {"status": 200, "body": "<html>portal</html>"}, {"status": 200, "body": {}}):
            self.network(answer)
            self.refresh()
            self.assertEqual((shell.panel()["problem"], shell.panel()["temp"]), ("server", "34°C"), answer)

    def test_returning_network_updates_at_once(self):
        self.network(DOWN)
        self.refresh()
        shell.run("a._schedule(600);return 1;")
        self.network(shell.ok(weather(temp_c=22)))
        shell.run("a._network.emit('network-changed',true);return 1;")
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "22°C", 4))

    def test_network_signal_is_ignored_when_data_is_fresh(self):
        shell.run("a._network.emit('network-changed',true);return 1;")
        time.sleep(2.6)
        self.assertEqual(shell.calls(), [])


class Options(Case):
    def test_language_changes_every_text_at_once(self):
        shell.network({"delay": 60000}, {"delay": 60000}, {"delay": 60000}, {"delay": 60000})   # sem resposta: só o que muda na hora
        shell.setting("language", "en")
        p, t = shell.panel(), shell.popup()
        self.assertEqual(p["cond"], "Light rain")
        for text in ("Feels like 36°C", "UV index", "Wind", "Good", "Not available in this region"):
            self.assertIn(text, t)
        portuguese = shell.ev("(()=>{const {TEXT}=imports.misc.fileUtils.LoadedModules.find(m=>m.path.endsWith('/i18n.js')).module;"
                              "return Object.keys(TEXT.pt).filter(k=>TEXT.pt[k]!==TEXT.en[k]).map(k=>TEXT.pt[k].split('%s')[0].trim())"
                              ".filter(x=>x.length>1);})()")
        self.assertGreater(len(portuguese), 35)
        tips = shell.run("return [a.flyout.refreshButton,a.flyout.configureButton].map(b=>b.tip._tooltip.get_text());")
        self.assertEqual(tips, ["Update now", "Configure..."])
        shown = " | ".join([*t, *tips, p["tip"], p["cond"]]).replace(WEATHER["current"]["condition"]["text"], "").replace("Goiás", "")
        self.assertEqual([s for s in portuguese if s in shown], [])
        menu = shell.run("return [a.context_menu_item_about,a.context_menu_item_configure,a.context_menu_item_remove].map(i=>i.label.get_text());")
        self.assertEqual(menu, ["About...", "Configure...", "Remove 'Win11 Weather'"])
        shell.setting("language", "pt")
        self.assertIn("Índice UV", shell.popup())

    def test_portuguese_wind_direction(self):
        self.network(shell.ok(weather(wind_dir="WSW")))
        self.refresh()
        self.assertIn("10 km/h (OSO)", shell.popup())

    def test_fahrenheit_brings_miles_without_a_request(self):
        shell.setting("unit", "F")
        t = shell.popup()
        self.assertEqual(shell.panel()["temp"], "93°F")
        for text in ("93", "°F", "6 mph (NNE)", "6 mi", "Máx. 95° • Mín. 70°"):
            self.assertIn(text, t)
        self.assertFalse([x for x in t if "km" in x])
        time.sleep(1)
        self.assertEqual(shell.calls(), [])

    def test_twelve_hour_clock(self):
        shell.gsettings("org.cinnamon.desktop.interface", "clock-use-24h", "false")
        self.assertTrue(shell.wait(lambda: "5:44 AM" in shell.popup()), shell.popup())
        hour = datetime.datetime.now().hour
        self.assertIn(f"{hour % 12 or 12} {'AM' if hour < 12 else 'PM'}", shell.popup())

    def test_new_location_never_shows_the_old_data(self):
        self.network({**shell.ok(weather(temp_c=11)), "delay": 700})
        shell.setting("location", LISBON)
        self.assertEqual((shell.panel()["temp"], shell.panel()["cond"]), (None, "Atualizando…"))
        self.assertTrue(shell.wait(lambda: shell.panel()["temp"] == "11°C"))
        self.assertTrue(shell.panel()["tip"].startswith("Lisboa, Portugal"))

    def test_late_answer_of_a_replaced_request_is_dropped(self):
        self.network({**shell.ok(weather(temp_c=1)), "delay": 900})
        shell.run("a._refresh();return 1;")
        self.network(shell.ok(weather(temp_c=2)))
        shell.run("a._refresh();return 1;")
        time.sleep(1.3)
        self.assertEqual(shell.panel()["temp"], "2°C")

    def test_several_changes_make_one_request(self):
        for v in (20, 25, 30):
            shell.setting("update-interval", v)
        time.sleep(1.2)
        self.assertEqual(len(shell.calls()), 1, shell.calls())


class WorldAlerts(Case):
    """Fora do Brasil os avisos vêm da WeatherAPI.com."""
    location = LISBON

    def show(self, *alerts):
        w = weather()
        w["location"]["country"] = "Portugal"
        w["alerts"] = {"alert": list(alerts)}
        self.network(shell.ok(w))
        self.refresh()
        return shell.run("return " + shell.find("wx-alert") + """.map(b=>{const o=[],i=[];
 const walk=n=>{if(n instanceof imports.gi.St.Label)o.push(n.get_text());else if(n.gicon)i.push(n.gicon.get_file().get_basename());
 n.get_children().forEach(walk);};walk(b);return {level:b.get_style_class_name().match(/alert-(\\w+)/)[1],icon:i[0],texts:o,click:b.reactive};});""")

    def alert(self, event, severity, hours=24, desc="Texto do aviso."):
        return {"event": event, "severity": severity, "expires": iso(hours), "desc": desc, "headline": "h"}

    def test_all_of_them_worst_first_in_the_official_colours(self):
        got = self.show(self.alert("Chuvas Intensas", "Moderate"), self.alert("Tempestade", "Severe"), self.alert("Onda de Calor", "Extreme"))
        self.assertEqual([(g["level"], g["icon"]) for g in got],
                         [("red", "heat-red.svg"), ("orange", "thunderstorm-orange.svg"), ("yellow", "rainstorm-yellow.svg")])
        self.assertEqual(got[0]["texts"][0], "Onda de Calor")
        self.assertTrue(got[0]["texts"][1].startswith("Em vigor até "), got)
        self.assertEqual(got[0]["texts"][2:], ["Texto do aviso."])

    def test_repeated_and_expired_are_left_out(self):
        twice = self.alert("Tempestade", "Severe")
        self.assertEqual(len(self.show(twice, dict(twice), self.alert("Geada", "Moderate", hours=-1))), 1)

    def test_incomplete_alert_survives_and_many_are_counted(self):
        got = self.show({"event": "", "severity": None})
        self.assertEqual((got[0]["texts"], got[0]["click"]), (["Alerta meteorológico", "Em vigor"], False))
        got = self.show(*[self.alert(f"Aviso {i}", "Severe") for i in range(7)])
        self.assertEqual(len(got), 4)
        self.assertIn("Mais 3 avisos", shell.popup())


class Popup(Case):
    HARD = [inmet(1, "Onda de Calor", "Grande Perigo", -60, 51, "Risco à saúde. " * 9),
            inmet(2, "Aviso de tempestade severa com nome comprido o bastante para quebrar a linha do título", "Perigo", -1, 30, "Curto."),
            *[inmet(3 + i, "Geada", "Perigo Potencial", *whole_day(i), "") for i in (1, 3, 5)]]

    def test_stays_open_and_attached_when_the_content_changes(self):
        self.open()
        before = shell.box("a.menu.actor")
        self.network(shell.ok(weather(temp_c=17)), inmet=shell.ok(self.HARD))
        shell.run("a._extras.alerts.at=0;return 1;")
        self.refresh()
        time.sleep(0.4)
        after = shell.box("a.menu.actor")
        self.assertTrue(shell.run("return a.menu.isOpen;"))
        self.assertIn("17", shell.popup())
        self.assertGreater(after[3], before[3])
        self.assertEqual(after[1] + after[3], before[1] + before[3], "o popup deve continuar colado à barra")
        shell.run("a.menu.close(false);return 1;")
        self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)

    def test_redraw_does_not_close_it_when_a_link_has_the_focus(self):
        self.network(inmet=shell.ok(self.HARD))
        shell.run("a._extras.alerts.at=0;return 1;")
        self.refresh()
        self.open()
        shell.run(f"{shell.find('wx-alert')}[0].grab_key_focus();return 1;")
        self.network(shell.ok(weather(temp_c=16)))
        self.refresh()
        self.assertIn("16", shell.popup())
        self.assertTrue(shell.run("return a.menu.isOpen;"))
        self.assertTrue(shell.run("return a.menu.actor.contains(global.stage.key_focus);"))

    def test_nothing_is_redrawn_when_nothing_changed(self):
        self.open()
        first = f"global.__first={shell.find('wx-now')}[0]"
        shell.run(f"{first};return 1;")
        shell.run("a._render();a._render();return 1;")
        self.assertTrue(shell.run(f"return global.__first==={shell.find('wx-now')}[0];"))
        shell.run("delete global.__first;return 1;")

    def test_every_text_stays_inside_its_box(self):
        answers = (shell.ok(weather()), http(401, 2006), http(400, 1006))
        for answer in answers:
            for language in ("pt", "en"):
                self.network(answer, inmet=shell.ok(self.HARD))
                shell.run("a._extras.alerts={query:0};return 1;")
                shell.setting("language", language)
                self.refresh()
                shell.run("a.flyout._expanded=new Set(a._snapshot().alerts.map(x=>x.key));a.flyout._drawn=null;a._render();return 1;")
                self.open()
                with self.subTest(status=answer["status"], language=language):
                    self.assertEqual(shell.run(f"return {shell.find('wx-alert')}.length;"), 3)
                    self.assert_no_overflow()
                    self.assert_no_blank_space()
                shell.run("a.menu.close(false);return 1;")

    def test_no_blank_space_and_steady_width(self):
        """O texto do tempo muda de tamanho o dia todo: o popup não pode mudar de largura nem sobrar embaixo."""
        widths = set()
        for text in ("Sol", "Chuva irregular nas proximidades", "Chuva irregular nas proximidades e vento",
                     "Possibilidade de chuva torrencial com trovoada em algumas regiões próximas"):
            for alerts in ([], self.HARD):
                w = weather()
                w["current"]["condition"]["text"] = text
                self.network(shell.ok(w), inmet=shell.ok(alerts))
                shell.run("a._extras.alerts.at=0;return 1;")
                self.refresh()
                self.open(0.4)
                with self.subTest(text=text, alerts=len(alerts)):
                    self.assert_no_blank_space()
                    self.assert_no_overflow()
                widths.add(shell.box("a.menu.actor")[2])
                shell.run("a.menu.close(false);return 1;")
        for change in ("a._extras.alerts={query:'5208707',at:0,data:null,failed:true};a._extras.days={query:a._locationQuery(),at:0,data:null,failed:true};",
                       "a._problem='badKey';", "a._problem='network';a._lastOk=0;", "a._problem=null;a._lastWeather=null;"):
            shell.run(change + "a.flyout._drawn=null;a._render();return 1;")
            self.open(0.4)
            with self.subTest(change=change):
                self.assert_no_overflow()
                self.assert_no_blank_space()
            widths.add(shell.box("a.menu.actor")[2])
            shell.run("a.menu.close(false);return 1;")
        self.assertEqual(len(widths), 1, widths)

    def test_extreme_values_fit(self):
        for temp, unit in ((-40.2, "C"), (104, "F"), (-12, "C")):
            w = weather(temp_c=temp, temp_f=temp, feelslike_c=temp, feelslike_f=temp, wind_kph=123, wind_mph=123, vis_km=9.5, vis_miles=9.5)
            w["current"]["air_quality"]["us-epa-index"] = 3
            for day in w["forecast"]["forecastday"]:
                day["day"].update(maxtemp_c=temp, maxtemp_f=temp, mintemp_c=temp, mintemp_f=temp, daily_chance_of_rain=100)
                for hour in day["hour"]:
                    hour.update(temp_c=temp, temp_f=temp, chance_of_rain=100)
            for language in ("pt", "en"):
                self.network(shell.ok(w), pollen=shell.ok({"current": {"grass_pollen": 1234}}))
                shell.setting("unit", unit)
                shell.setting("language", language)
                shell.run("delete a._extras.pollen;return 1;")
                self.refresh()
                shell.gsettings("org.cinnamon.desktop.interface", "clock-use-24h", "false")
                self.open()
                with self.subTest(temp=temp, unit=unit, language=language):
                    self.assert_no_overflow()
                    self.assertEqual(shell.box("a.menu.actor")[2], 394)
                shell.run("a.menu.close(false);return 1;")

    def test_long_place_name_wraps(self):
        shell.setting("location", {**GOIANIA, "label": "São José do Vale do Rio Preto, Rio de Janeiro, República Federativa do Brasil"})
        self.open()
        self.assertEqual(shell.box("a.menu.actor")[2], 394)
        self.assert_no_overflow()

    def test_sits_in_the_corner_of_the_button(self):
        """Como no Windows: 12px acima da barra e encostado no canto da tela em que está o botão."""
        entry = shell.ev("global.settings.get_strv('enabled-applets')[0]")
        try:
            for zone in ("left", "center", "right"):
                shell.ev(f"(()=>{{global.settings.set_strv('enabled-applets',[{json.dumps(entry.replace(':left:', f':{zone}:'))}]);return 1;}})()")
                time.sleep(0.8)
                if zone != "center":        # outros applets entre o botão e o canto
                    shell.run(f"const s=global.__spacer=new imports.gi.St.Widget({{width:300}}),b=a.panel._{zone}Box;"
                              f"b.insert_child_at_index(s,{0 if zone == 'left' else 'b.get_n_children()'});return 1;")
                    time.sleep(0.3)
                self.open()
                x, y, w, h = shell.box("a.flyout.actor")
                button = shell.box("a.actor")
                with self.subTest(zone=zone):
                    self.assertEqual(y + h, 1080 - 48 - 12)
                    middle = button[0] + button[2] / 2 - w / 2
                    wanted = {"left": 12, "center": middle, "right": 1920 - 12 - w}[zone]
                    self.assertAlmostEqual(x, wanted, delta=1.5)
                    self.assertTrue(zone == "center" or abs(middle - wanted) > 100, "o botão precisa estar longe do canto")
                shell.run("a.menu.close(false);if(global.__spacer){global.__spacer.destroy();delete global.__spacer;}return 1;")
        finally:
            shell.ev(f"(()=>{{global.settings.set_strv('enabled-applets',[{json.dumps(entry)}]);return 1;}})()")
            time.sleep(0.8)

    def test_slides_from_behind_the_bar(self):
        track = """const G=imports.gi.GLib;global.__t=[];const t0=G.get_monotonic_time();
 global.__tid=G.timeout_add(G.PRIORITY_HIGH,10,()=>{const m=a.menu.actor;global.__t.push([Math.round((G.get_monotonic_time()-t0)/1000),
 Math.round(m.translation_y),m.visible,m.has_clip]);return true;});"""
        stop = "imports.gi.GLib.source_remove(global.__tid);const t=global.__t;delete global.__t;delete global.__tid;return t;"
        slow = "(()=>{imports.gi.St.Settings.get().slow_down_factor=%s;return 1;})()"
        shell.ev(slow % 6)          # o Cinnamon isolado desenha por software, a poucos quadros por segundo
        self.addCleanup(shell.ev, slow % 1)
        shell.run(track + "a.menu.open(true);return 1;")
        time.sleep(2.2)
        t = shell.run(stop)
        self.assertGreater(max(p[1] for p in t), 200, "começa atrás da barra")
        self.assertEqual(t[-1][1:], [0, True, False], "termina no lugar, sem recorte")
        self.assertTrue([p for p in t if 0 < p[1] < 200], "passa pelo meio do caminho")
        shell.run(track + "a.menu.close(true);return 1;")
        self.assertTrue(shell.run("return a.menu.isOpen;"), "só fecha quando termina de descer")
        time.sleep(1.8)
        t = shell.run(stop)
        self.assertGreater(max(p[1] for p in t), 200)
        self.assertEqual((shell.run("return a.menu.isOpen;"), t[-1][1:]), (False, [0, False, False]))
        self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)

    def test_impatient_clicks(self):
        for steps in ("a.menu.open(true);a.menu.close(true);a.menu.open(true);", "a.menu.open(true);a.menu.close(true);a.menu.close(true);",
                      "a.menu.open(true);a.menu.close(true);a.menu.close(false);", "a.menu.toggle();a.menu.toggle();a.menu.toggle();"):
            shell.run(steps + "return 1;")
            time.sleep(0.7)
            with self.subTest(steps=steps):
                is_open = steps.endswith(("open(true);", "toggle();a.menu.toggle();a.menu.toggle();"))
                got = shell.run("const m=a.menu.actor;return [a.menu.isOpen,m.visible,m.translation_y,m.has_clip,!!a.menu._closing];")
                self.assertEqual(got, [is_open, is_open, 0, False, False])
            shell.run("a.menu.close(false);return 1;")
            self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)

    def test_respects_menus_without_effects(self):
        shell.gsettings("org.cinnamon", "desktop-effects-on-menus", "false")
        try:
            time.sleep(0.3)
            shell.run("a.menu.open(true);return 1;")
            self.assertEqual(shell.run("return [a.menu.actor.translation_y,a.menu.actor.has_clip];"), [0, False])
            shell.run("a.menu.close(true);return 1;")
            self.assertFalse(shell.run("return a.menu.isOpen;"))
        finally:
            shell.gsettings("org.cinnamon", "desktop-effects-on-menus", "true")


class Lifecycle(Case):
    inmet = [inmet(2, "Vendaval", "Perigo", -2, 9)]

    def test_removed_while_the_popup_slides_out(self):
        enabled = shell.ev("global.settings.get_strv('enabled-applets')")
        try:
            shell.run("a.menu.open(false);a.menu.close(true);return 1;")
            shell.ev("(()=>{global.settings.set_strv('enabled-applets',[]);return 1;})()")
            time.sleep(1)
            self.assertEqual(shell.ev("imports.ui.main.modalCount"), 0)
        finally:
            shell.ev(f"(()=>{{global.settings.set_strv('enabled-applets',{json.dumps(enabled)});return 1;}})()")
            self.assertTrue(shell.wait(lambda: shell.ev(f"{shell.INSTANCES}.length") == 1))
            time.sleep(0.5)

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
        self.network({**shell.ok(weather(temp_c=5)), "delay": 800})
        shell.run("global.__gone=a;a.__render=0;const r=a._render;a._render=function(){this.__render++;r.call(this);};"
                  "a._refresh();a._onQueryChanged();a.menu.open(false);return 1;")
        enabled = shell.ev("global.settings.get_strv('enabled-applets')")
        try:
            shell.ev("(()=>{global.__gone.__render=0;global.settings.set_strv('enabled-applets',[]);return 1;})()")
            time.sleep(2)
            left = shell.ev("(()=>{const g=global.__gone;return {render:g.__render,calls:g.__calls.length,"
                            "timers:[g._updateId,g._settleId,g._reopenId,g._turnId],probe:g._menuProbe.is_finalized()};})()")
            self.assertEqual(left, {"render": 0, "calls": 1, "timers": [0, 0, 0, 0], "probe": True})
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
            shell.network(shell.ok(weather()), shell.ok(NO_POLLEN))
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

    def contrast(self, label, surface, color=None):
        """Contraste WCAG entre a cor do texto (ou a do ator `color`) e o que está atrás dele: os fundos, com
        transparência, de `surface` até o texto."""
        fg, layers = shell.run(f"const rgba=c=>[c.red,c.green,c.blue,c.alpha/255];const l={label},top={surface};const out=[];"
                               "for(let n=l.get_parent();n;n=n.get_parent()){if(n.get_theme_node)out.unshift(rgba(n.get_theme_node().get_background_color()));"
                               f"if(n===top)break;}}return [rgba(({color or label}).get_theme_node().get_foreground_color()),out];")

        def over(top, under):
            return [t * top[3] + u * (1 - top[3]) for t, u in zip(top, under)]

        def lum(c):
            c = [v / 255 for v in c]
            c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
        back = layers[0][:3]
        for layer in layers[1:]:
            back = over(layer, back)
        a, b = sorted((lum(over(fg, back)), lum(back)), reverse=True)
        return (a + 0.05) / (b + 0.05)

    def assert_panel_readable(self, what=""):
        """Nas duas linhas do botão. Se o próprio tema realça o botão com uma cor em que o texto dele se lê mal
        (o verde do Mint-L), basta não ficar pior que os outros applets."""
        for label in ("a._tempLabel", "a._condLabel"):
            theme = self.contrast(label, "a.panel.actor", "a.actor")
            self.assertGreaterEqual(self.contrast(label, "a.panel.actor") + 0.01, min(4.5, theme), f"{label} {what}")

    def test_readable_in_dark_and_light_themes(self):
        alerts = [inmet(1, "Onda de Calor", "Grande Perigo", -60, 51), inmet(2, "Vendaval", "Perigo", -2, 9),
                  inmet(3, "Tempestade", "Perigo Potencial", -1, 5)]
        for theme in ("Mint-Y-Dark-Aqua", "Mint-Y", "Mint-L"):
            if not os.path.isdir(f"/usr/share/themes/{theme}/cinnamon"):
                continue
            shell.gsettings("org.cinnamon.theme", "name", theme)
            time.sleep(1.5)
            self.network(inmet=shell.ok(alerts))
            shell.run("a._extras.alerts={query:0};a._problem=null;return 1;")
            self.refresh()
            shell.run("a.flyout._expanded=new Set(a._snapshot().alerts.map(x=>x.key));a.flyout._drawn=null;a._problem='network';a._render();return 1;")
            self.open(0.6)
            with self.subTest(theme=theme):
                self.assert_panel_readable()
                texts = shell.run("""const St=imports.gi.St;global.__labels=[];const walk=n=>{if(n instanceof St.Label)global.__labels.push(n);
 else n.get_children().forEach(walk);};walk(a.flyout.actor);return global.__labels.map(l=>l.get_text());""")
                self.assertGreater(len(texts), 80)
                for i, text in enumerate(texts):
                    self.assertGreater(self.contrast(f"global.__labels[{i}]", "a.flyout.actor"), 4.5, text)
                light = theme != "Mint-Y-Dark-Aqua"
                self.assertEqual(shell.run("return a.flyout.actor.has_style_class_name('wx-light');"), light)
                for level in ("Grande Perigo", "Perigo", "Perigo Potencial"):
                    self.network(inmet=shell.ok([inmet(1, "Vendaval", level, -2, 9)]))
                    shell.run("a._extras.alerts={query:0};a._turn=()=>({alert:true,left:60});return 1;")
                    self.refresh()
                    self.assertEqual(shell.panel()["temp"], "Vendaval")
                    self.assert_panel_readable(level)
                    shell.run("delete a._turn;return 1;")
            shell.run("delete global.__labels;a.menu.close(false);return 1;")

    def test_theme_change_with_the_popup_closed(self):
        shell.gsettings("org.cinnamon.theme", "name", "Mint-Y")
        self.assertTrue(shell.wait(lambda: shell.run("return a.flyout.actor.has_style_class_name('wx-light');"), 4))
        shell.gsettings("org.cinnamon.theme", "name", "Mint-Y-Dark-Aqua")
        self.assertTrue(shell.wait(lambda: not shell.run("return a.flyout.actor.has_style_class_name('wx-light');"), 4))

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
        self.open()
        self.assert_no_overflow()
        self.assert_no_blank_space()

    def test_narrow_side_panels(self):
        shell.gsettings("org.cinnamon", "panels-enabled", "['1:0:left']")
        for width in (28, 32, 36, 40):
            shell.gsettings("org.cinnamon", "panels-height", f"['1:{width}']")
            time.sleep(1)
            for unit, celsius, fahrenheit in (("C", -12, 10.4), ("F", 40, 104)):
                self.network(shell.ok(weather(temp_c=celsius, temp_f=fahrenheit)))
                shell.setting("unit", unit)
                self.refresh()
                with self.subTest(width=width, unit=unit):
                    self.fits(f"barra lateral de {width}")

    def test_warning_fits_every_panel(self):
        self.network(inmet=shell.ok([inmet(1, "Declínio de Temperatura", "Perigo Potencial", -2, 9)]))
        shell.run("a._extras.alerts={query:0};a._turn=()=>({alert:true,left:60});return 1;")
        self.refresh()
        try:
            for side, size in (("bottom", 28), ("bottom", 48), ("left", 32), ("left", 48)):
                shell.gsettings("org.cinnamon", "panels-enabled", f"['1:0:{side}']")
                shell.gsettings("org.cinnamon", "panels-height", f"['1:{size}']")
                time.sleep(1.2)
                shell.run("a._render();return 1;")
                with self.subTest(side=side, size=size):
                    self.fits(f"aviso, {side} {size}")
                    p = shell.panel()
                    self.assertEqual(p["icon"], "cold-yellow.svg")
                    self.assertEqual(p["temp"], "34°" if side == "left" else "Declínio de Temperatura")
        finally:
            shell.run("delete a._turn;return 1;")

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
                self.open()
                x, y, w, h = shell.box("a.flyout.actor")
                bar = shell.box("a.panel.actor")
                self.assertTrue(x >= 0 and y >= 0 and x + w <= 1920 and y + h <= 1080, (x, y, w, h))
                gap = {"left": x - bar[2], "right": bar[0] - (x + w), "top": y - bar[3]}[side]
                self.assertEqual(gap, 12, "distância da barra")
                shell.run("a.menu.close(false);a.menu.open(true);return 1;")
                time.sleep(0.7)
                self.assertEqual(shell.box("a.flyout.actor"), [x, y, w, h], "deslizar termina no mesmo lugar")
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
        alerts = [inmet(i, f"Aviso {i} de tempestade severa com granizo e ventos intensos", "Perigo", -1, 30 + i,
                        "Risco de corte de energia e queda de árvores. " * 9) for i in range(5)]
        self.network(inmet=shell.ok(alerts))
        shell.run("a._extras.alerts={query:0};return 1;")
        self.refresh()
        shell.run("a.flyout._expanded=new Set(a._snapshot().alerts.map(x=>x.key));a.flyout._drawn=null;a._render();return 1;")
        self.open(0.6)
        x, y, width, height = shell.box("a.flyout.actor")
        top = shell.box("a.panel.actor")[1]
        self.assertTrue(y >= 0 and y + height == top - 12, f"popup {[x, y, width, height]}, barra em {top}")
        _, ry, _, rh = shell.box("a.flyout.refreshButton")
        self.assertTrue(0 <= ry and ry + rh <= top, "o botão de atualizar deve ficar visível")
        self.assertEqual(shell.run(SCROLL), {"overflow": True, "bar": True})
        # rolar e redesenhar tudo têm de dar a mesma imagem: nenhum resto do desenho anterior
        area = [0, 0, width + 24, top]
        shell.run("const d=a.flyout.scroll.get_vscroll_bar().get_adjustment();d.value=d.upper;return 1;")
        time.sleep(0.6)
        scrolled = shell.read_bytes(shell.shot(f"{shell.RUN}/a.png", area))
        shell.ev("(()=>{global.stage.queue_redraw();return 1;})()")
        time.sleep(0.6)
        self.assertEqual(scrolled, shell.read_bytes(shell.shot(f"{shell.RUN}/b.png", area)), "restos ao rolar")
        self.assertEqual(shell.box("a.flyout.content")[2] + 2, width, "a barra não pode reservar espaço")
        shell.run("a.menu.close(false);return 1;")
        self.network()
        shell.run("a._extras.alerts={query:0};return 1;")
        self.refresh()
        self.open(0.6)
        self.assertEqual(shell.run(SCROLL), {"overflow": False, "bar": False}, "sem avisos cabe inteiro, sem barra")


if __name__ == "__main__":
    unittest.main()
