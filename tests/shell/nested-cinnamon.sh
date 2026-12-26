#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
# Cinnamon isolado e invisível (Xvfb) para testar o applet sem tocar na sessão do usuário.
#   nested-cinnamon.sh start [pasta-do-applet]   stop   status
# Precisa do Xvfb (pacote xvfb, ou XVFB=/caminho/Xvfb sem instalar nada no sistema).
# HOME, dconf, D-Bus e log próprios, em RAM ($RUN): nada é gravado no HOME do usuário.
set -u
UUID="win11-weather@cinnamon"
HERE="$(cd "$(dirname "$0")" && pwd)"
NUM="${NESTED_DISPLAY:-77}"
RUN="/dev/shm/win11-weather-nested-$NUM"
XVFB="${XVFB:-$(command -v Xvfb)}"

stop() {
    for f in "$RUN/cinnamon.pid" "$RUN/bus.pid" "$RUN/xvfb.pid"; do
        [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null
    done
    sleep 1
    [ -f "$RUN/cinnamon.pid" ] && kill -9 "$(cat "$RUN/cinnamon.pid")" 2>/dev/null
    rm -rf "$RUN"
}

case "${1:-status}" in
stop) stop; echo "parado"; exit 0 ;;
status)
    if [ -f "$RUN/cinnamon.pid" ] && kill -0 "$(cat "$RUN/cinnamon.pid")" 2>/dev/null; then echo "rodando em :$NUM"; else echo "parado"; fi
    exit 0 ;;
start) ;;
*) sed -n 4,7p "$0"; exit 2 ;;
esac

[ -x "$XVFB" ] || { echo "Xvfb não encontrado: instale o pacote xvfb ou defina XVFB=/caminho/Xvfb" >&2; exit 1; }
APPLET="$(readlink -f "${2:-$HERE/../..}")"
stop >/dev/null 2>&1
mkdir -p "$RUN/home/.local/share/cinnamon/applets" "$RUN/home/.config" "$RUN/home/.cache" "$RUN/xdg"
chmod 700 "$RUN/xdg"
ln -s "$APPLET" "$RUN/home/.local/share/cinnamon/applets/$UUID"

"$XVFB" ":$NUM" -screen 0 "${NESTED_SIZE:-1920x1080}x24" +extension GLX +extension RANDR +extension Composite \
    -nolisten tcp -ac >"$RUN/xvfb.log" 2>&1 &
echo $! >"$RUN/xvfb.pid"
for _ in $(seq 60); do DISPLAY=":$NUM" xdpyinfo >/dev/null 2>&1 && break; sleep 0.25; done

unset WAYLAND_DISPLAY SESSION_MANAGER XAUTHORITY LC_ALL LANGUAGE DBUS_SESSION_BUS_ADDRESS DESKTOP_STARTUP_ID
export HOME="$RUN/home" XDG_CONFIG_HOME="$RUN/home/.config" XDG_DATA_HOME="$RUN/home/.local/share" \
    XDG_CACHE_HOME="$RUN/home/.cache" XDG_RUNTIME_DIR="$RUN/xdg" DISPLAY=":$NUM" \
    LANG="${NESTED_LANG:-pt_BR.UTF-8}" LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11 XDG_SESSION_TYPE=x11 \
    XDG_CURRENT_DESKTOP=X-Cinnamon NO_AT_BRIDGE=1 GTK_USE_PORTAL=0

dbus-daemon --session --fork --print-address=3 --print-pid=4 3>"$RUN/bus.addr" 4>"$RUN/bus.pid"
export DBUS_SESSION_BUS_ADDRESS="$(head -1 "$RUN/bus.addr")"
for v in HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_RUNTIME_DIR DISPLAY DBUS_SESSION_BUS_ADDRESS LANG \
    GTK_USE_PORTAL NO_AT_BRIDGE; do printf '%s=%s\n' "$v" "${!v}"; done >"$RUN/env"

gsettings set org.cinnamon panels-enabled "['1:0:bottom']"
gsettings set org.cinnamon panels-height "['1:48']"
gsettings set org.cinnamon enabled-applets "['panel1:left:0:$UUID:1']"
gsettings set org.cinnamon next-applet-id 10
gsettings set org.cinnamon.theme name "${NESTED_THEME:-Mint-Y-Dark-Aqua}"
gsettings set org.cinnamon.desktop.interface clock-use-24h true
gsettings set org.cinnamon.desktop.background picture-options "'none'"
gsettings set org.cinnamon.desktop.background primary-color "'#3a5a78'"

setsid cinnamon >"$RUN/cinnamon.log" 2>&1 &
echo $! >"$RUN/cinnamon.pid"
for _ in $(seq 120); do
    gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon --method org.Cinnamon.Eval '1+1' >/dev/null 2>&1 && break
    kill -0 "$(cat "$RUN/cinnamon.pid")" 2>/dev/null || { echo "o Cinnamon isolado caiu:" >&2; tail -20 "$RUN/cinnamon.log" >&2; exit 1; }
    sleep 0.5
done
echo "pronto em :$NUM (log: $RUN/cinnamon.log)"
