#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
# Compila po/*.po em locale/. O applet copia o catálogo para ~/.local/share/locale ao carregar, que é
# onde a página de configurações do Cinnamon procura as traduções.
set -e
cd "$(dirname "$0")/.."
UUID="win11-weather@cinnamon"
for po in po/*.po; do
    dest="locale/$(basename "$po" .po)/LC_MESSAGES"
    mkdir -p "$dest"
    msgfmt --check -o "$dest/$UUID.mo" "$po"
    echo "$dest/$UUID.mo"
done
