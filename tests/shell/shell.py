# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""Acesso ao applet dentro do Cinnamon isolado (nested-cinnamon.sh), pelo D-Bus privado dele.

Tudo passa pelo org.Cinnamon.Eval do Cinnamon isolado; a sessão do usuário nunca é usada.
Precisa do python do sistema (PyGObject)."""
import json
import os
import re
import subprocess
import time

from gi.repository import Gio, GLib

HERE = os.path.dirname(os.path.abspath(__file__))
NUM = os.environ.get("NESTED_DISPLAY", "77")
RUN = f"/dev/shm/win11-weather-nested-{NUM}"
UUID = "win11-weather@cinnamon"
INSTANCES = f"imports.ui.appletManager.getRunningInstancesForUuid('{UUID}')"
_bus = {}


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def read_bytes(path):
    with open(path, "rb") as f:
        return f.read()


def start(applet=None, **env):
    cmd = [os.path.join(HERE, "nested-cinnamon.sh"), "start"] + ([applet] if applet else [])
    # saída em arquivo: os processos em segundo plano herdariam um pipe e a leitura nunca terminaria
    log = f"/dev/shm/win11-weather-start-{NUM}.log"
    with open(log, "w") as out:
        code = subprocess.run(cmd, stdout=out, stderr=out, env={**os.environ, **env}, timeout=180).returncode
    if code:
        raise RuntimeError(read(log))
    os.unlink(log)
    if not wait(lambda: ev(f"{INSTANCES}.length") > 0, 30):
        raise RuntimeError("o applet não carregou:\n" + "\n".join(errors()))
    time.sleep(0.4)


def stop():
    subprocess.run([os.path.join(HERE, "nested-cinnamon.sh"), "stop"], stdout=subprocess.DEVNULL)


def env():
    e = {k: v for k, v in os.environ.items() if k not in ("WAYLAND_DISPLAY", "XAUTHORITY", "SESSION_MANAGER", "LANGUAGE")}
    e.update(line.split("=", 1) for line in read(f"{RUN}/env").splitlines())
    assert e["DISPLAY"] == f":{NUM}" and e["HOME"].startswith("/dev/shm/"), "ambiente isolado inválido"
    return e


def ev(expr):
    """Avalia uma expressão JS no Cinnamon isolado. (O cliente gdbus não serve: ele interpreta as
    barras invertidas do código.)"""
    addr = env()["DBUS_SESSION_BUS_ADDRESS"]
    if addr not in _bus:
        flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
        _bus.clear()
        _bus[addr] = Gio.DBusConnection.new_for_address_sync(addr, flags, None, None)
        _bus[addr].set_exit_on_close(False)
    ok, payload = _bus[addr].call_sync(
        "org.Cinnamon", "/org/Cinnamon", "org.Cinnamon", "Eval",
        GLib.Variant("(s)", (f"JSON.stringify({expr})",)), None, Gio.DBusCallFlags.NONE, 60000, None).unpack()
    if not ok:
        raise RuntimeError(f"Eval falhou: {payload[:400]}")
    value = json.loads(payload) if payload else None
    return json.loads(value) if isinstance(value, str) else value


def run(body, instance=0):
    """Executa o corpo de uma função JS com `a` = instância do applet."""
    r = ev("(()=>{try{const a=" + INSTANCES + f"[{instance}];return {{v:(()=>{{{body}}})()}};"
           "}catch(e){return {err:String(e)+' | '+(e.stack||'')};}})()")
    if "err" in r:
        raise RuntimeError(r["err"][:800])
    return r.get("v")


def wait(check, timeout=5.0, step=0.1):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if check():
                return True
        except (RuntimeError, GLib.Error):
            pass
        time.sleep(step)
    return False


# ---------------------------------------------------------------- rede simulada

def ok(body):
    return {"status": 200, "body": body}


def network(weather=None, pollen=None, days=None, inmet=None, instance=0, hosts=None):
    """Troca a sessão HTTP do applet. Resposta: {status, body, error, delay (ms)}. hosts: {trecho do
    endereço: resposta}, para as demais fontes."""
    def norm(r, empty=None):
        r = dict(r or ok(empty or {}))
        if not isinstance(r.get("body", ""), str):
            r["body"] = json.dumps(r["body"], ensure_ascii=False)
        return r
    spec = json.dumps({"weather": norm(weather), "pollen": norm(pollen), "days": norm(days, {"daily": {"time": []}}),
                       "inmet": norm(inmet or ok([])), "hosts": {k: norm(v) for k, v in (hosts or {}).items()}},
                      ensure_ascii=False)
    run(f"a.__spec={spec};" + """if(!a.__calls){a.__calls=[];a.__agent=a._httpSession.user_agent;a._httpSession={
  send_and_read_async(msg,prio,cancellable,cb){const url=msg.get_uri().to_string();a.__calls.push(url);
    const host=Object.keys(a.__spec.hosts).find(k=>url.includes(k));
    const r=host?a.__spec.hosts[host]:a.__spec[url.includes('weatherapi.com')?'weather':url.includes('inmet.gov.br')?'inmet':
      url.includes('air-quality')?'pollen':'days'];msg.get_status=()=>r.status||0;
    imports.gi.GLib.timeout_add(0,r.delay||5,()=>{cb(this,r);return false;});},
  send_and_read_finish(r){if(r.error)throw new Error(r.error);
    return {get_data:()=>imports.byteArray.fromString(r.body||'')};}};}return 1;""", instance)


def calls(instance=0):
    return run("return a.__calls||[];", instance)


# ---------------------------------------------------------------- configurações

def setting(key, value, instance=0):
    """Grava uma opção como a página de configurações faz: no arquivo, avisando o Cinnamon depois."""
    path = f"{RUN}/home/.config/cinnamon/spices/{UUID}/{run('return a.instance_id;', instance)}.json"
    data = json.loads(read(path))
    data[key]["value"] = value
    with open(path + ".tmp", "w") as f:
        json.dump(data, f, indent=4, ensure_ascii=False)
    os.replace(path + ".tmp", path)
    run("a.settings.remoteUpdate(null,null);return 1;", instance)


def gsettings(schema, key, value):
    subprocess.run(["gsettings", "set", schema, key, value], check=True, env=env())


# ---------------------------------------------------------------- leitura da tela

def panel(instance=0):
    return run("""const v=a._view();return {temp:a._tempLabel.visible&&a._textBox.visible?a._tempLabel.get_text():null,
 cond:a._condLabel.visible&&a._textBox.visible?a._condLabel.get_text():null,
 icon:a._icon.visible&&a._icon.gicon?a._icon.gicon.get_file().get_basename():null,tip:a._applet_tooltip_text,
 state:v.data.now?'ready':v.pending.now?'loading':'offline',
 problem:(v.failures.find(f=>f.kind==='now')||{}).problem||null,failures:a._failures,timer:!!a._updateId};""", instance)


def popup(instance=0):
    """Textos visíveis do popup, em ordem."""
    return run("""const out=[];const St=imports.gi.St;const walk=(n)=>{if(!n.visible)return;
 if(n instanceof St.Label)out.push(n.get_text());else n.get_children().forEach(walk);};walk(a.flyout.actor);return out;""", instance)


def find(style, instance=0):
    """JS: todos os atores do popup com a classe CSS dada, em ordem (para usar dentro de run)."""
    return ("(()=>{const out=[];const walk=n=>{if(n.has_style_class_name&&n.has_style_class_name('" + style + "'))out.push(n);"
            "n.get_children().forEach(walk);};walk(a.flyout.actor);return out;})()")


def box(actor, instance=0):
    """[x, y, largura, altura] na tela do ator dado por uma expressão JS que usa `a`."""
    return run(f"const t={actor};const p=t.get_transformed_position(),s=t.get_transformed_size();"
               "return [p[0],p[1],s[0],s[1]].map(Math.round);", instance)


def shot(path, area=None):
    code = ("import gi,sys;gi.require_version('Gdk','3.0');from gi.repository import Gdk;r=Gdk.get_default_root_window();"
            "b=[int(v) for v in sys.argv[2:]] or [0,0,r.get_width(),r.get_height()];"
            "Gdk.pixbuf_get_from_window(r,*b).savev(sys.argv[1],'png',[],[])")
    subprocess.run(["/usr/bin/python3", "-c", code, path] + [str(int(v)) for v in (area or [])], check=True, env=env())
    return path


# ---------------------------------------------------------------- log

def log_size():
    return os.path.getsize(f"{RUN}/cinnamon.log")


def log(since=0):
    with open(f"{RUN}/cinnamon.log", "rb") as f:
        f.seek(since)
        return f.read().decode("utf-8", "replace")


def errors(since=0):
    """Linhas de erro do log, sem as que o próprio Cinnamon emite num servidor X virtual."""
    bad = re.compile(r"JS ERROR|CRITICAL|LookingGlass/error|disposed|Exception", re.I)
    noise = re.compile(r"_st_create_texture_pipeline|Polkit")
    return [line for line in log(since).splitlines() if bad.search(line) and not noise.search(line)]
