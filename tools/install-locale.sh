#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
# Compila po/*.po e instala em ~/.local/share/locale (onde o Cinnamon procura as traduções do applet).
set -e
cd "$(dirname "$0")/.."
UUID="win11-weather@cinnamon"
for po in po/*.po; do
    lang=$(basename "$po" .po)
    dest="$HOME/.local/share/locale/$lang/LC_MESSAGES"
    mkdir -p "$dest"
    msgfmt -o "$dest/$UUID.mo" "$po"
    echo "instalado: $dest/$UUID.mo"
    case "$lang" in pt_BR)   # pt genérico reaproveita pt_BR
        mkdir -p "$HOME/.local/share/locale/pt/LC_MESSAGES"
        cp "$dest/$UUID.mo" "$HOME/.local/share/locale/pt/LC_MESSAGES/$UUID.mo" ;;
    esac
done
