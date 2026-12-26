// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Grekto-dev
// Popup no desenho do cartão "Clima" do Windows 11 (medidas em docs/REFERENCE.md). Aqui só se desenha:
// os textos e ícones chegam prontos de content.js.
const Applet = imports.ui.applet;
const Main = imports.ui.main;
const Tooltips = imports.ui.tooltips;
const { St, Clutter, Pango, Cinnamon } = imports.gi;

const Anim = require("./anim");

const EDGE = 1 / 3;         // botão no primeiro ou no último terço da barra: popup encostado naquele canto

// ---------------------------------------------------------------- janela

class WeatherMenu extends Applet.AppletPopupMenu {
    constructor(applet, orientation) {
        super(applet, orientation);
        this.box.set_style_class_name("wx-menu-content");
    }

    // Fundo, borda e sombra são os de .wx-flyout, não os do tema.
    _updateStyleClassName() {
        this.actor.set_style_class_name("wx-menu");
    }

    // Clicar enquanto o popup ainda desce abre de novo.
    toggle() {
        if (this.isOpen && !this._closing) this.close(true);
        else this.open(true);
    }

    _animates() {
        return Main.wm.desktop_effects_menus && this.launcher.panel && this.launcher.actor.get_stage() !== null;
    }

    _slide(out, onDone) {
        Anim.slide(this.actor, this.launcher.panel.actor, this._orientation, out, onDone);
    }

    open(animate) {
        if (this._closing) this._finishClose();
        if (this.isOpen) return;
        this.launcher.beforeOpen();
        super.open(false);
        if (animate && this._animates()) this._slide(false);
    }

    close(animate) {
        if (!this.isOpen) return;
        if (animate && this._animates()) {
            if (this._closing) return;
            this._closing = true;
            this._slide(true, () => this._finishClose());
        } else this._finishClose();
    }

    _finishClose() {
        this._closing = false;
        Anim.clearTransform(this.actor);
        super.close(false);
    }

    // No Windows o painel encosta no canto da tela onde está o botão.
    _calculatePosition() {
        const [x, y] = super._calculatePosition();
        if (this._orientation !== St.Side.TOP && this._orientation !== St.Side.BOTTOM) return [x, y];
        const monitor = Main.layoutManager.findMonitorForActor(this.sourceActor);
        const source = Cinnamon.util_get_transformed_allocation(this.sourceActor);
        const middle = ((source.x1 + source.x2) / 2 - monitor.x) / monitor.width;
        if (middle > EDGE && middle < 1 - EDGE) return [x, y];
        // As beiradas já descontam painéis laterais: é a posição de um popup que não coubesse ao lado.
        const width = this.actor.get_preferred_size()[2];
        let [left, right] = [monitor.x, monitor.x + monitor.width];
        for (const panel of Main.panelManager.getPanelsInMonitor(monitor.index)) {
            if (!panel.getIsVisible()) continue;
            const [px] = panel.actor.get_transformed_position();
            const [pw, ph] = panel.actor.get_transformed_size();
            if (pw > ph) continue;
            if (px <= monitor.x) left += pw;
            else right -= pw;
        }
        return [Math.round(middle <= EDGE ? left : right - width), y];
    }
}

// ---------------------------------------------------------------- desenhos de traço fino

// Símbolos de 16 px no estilo dos do sistema, desenhados à mão na cor do texto (CSS "color").
const GLYPHS = {
    refresh(cr) {
        cr.arc(8, 8, 5.5, 0.1, Math.PI * 2 - 0.45);     // a volta termina no vértice da seta
        cr.stroke();
        cr.moveTo(13, 2.3);
        cr.lineTo(13, 5.6);
        cr.lineTo(9.7, 5.6);
        cr.stroke();
    },
    gear(cr) {
        for (let i = 0; i <= 120; i++) {
            const t = i / 120 * Math.PI * 2;
            const r = 5.6 + 1.5 * Math.cos(6 * t);
            cr.lineTo(8 + r * Math.cos(t), 8 + r * Math.sin(t));
        }
        cr.closePath();
        cr.stroke();
        cr.arc(8, 8, 1.9, 0, Math.PI * 2);
        cr.stroke();
    },
    chevron(cr) {
        cr.moveTo(3, 5.5);
        cr.lineTo(8, 10.5);
        cr.lineTo(13, 5.5);
        cr.stroke();
    },
};

function glyph(name, size) {
    const area = new St.DrawingArea({
        style: `width: ${size}px; height: ${size}px;`,
        x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
    });
    area.set_pivot_point(0.5, 0.5);
    area.connect("repaint", () => {
        const cr = area.get_context();
        const c = area.get_theme_node().get_foreground_color();
        cr.setSourceRGBA(c.red / 255, c.green / 255, c.blue / 255, c.alpha / 255);
        cr.scale(area.get_surface_size()[0] / 16, area.get_surface_size()[0] / 16);
        cr.setLineWidth(1.1);
        cr.setLineCap(1);       // pontas e cantos redondos
        cr.setLineJoin(1);
        GLYPHS[name](cr);
        cr.$dispose();
    });
    return area;
}

// ---------------------------------------------------------------- peças

function box(styleClass, vertical = false) {
    return new St.BoxLayout({ style_class: styleClass, vertical });
}

function label(text, styleClass) {
    return new St.Label({ text: String(text), style_class: styleClass });
}

function centered(actor) {
    actor.x_align = Clutter.ActorAlign.CENTER;
    return actor;
}

// Texto que quebra de linha. Vai sempre dentro de uma coluna de largura fixa (CSS): a altura calculada pela
// área de rolagem supõe a barra visível, e com largura variável sobraria uma linha em branco.
function wrapped(text, styleClass) {
    const l = label(text, styleClass);
    l.clutter_text.line_wrap = true;
    l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
}

// Alinhar o botão no pai é com set_x_align/set_y_align: num St.Button, a propriedade x_align é a do filho.
function button(styleClass, child, onClick) {
    const b = new St.Button({ style_class: styleClass, reactive: true, can_focus: true, track_hover: true, x_fill: true, y_fill: true });
    b.set_child(child);
    b.connect("clicked", onClick);
    return b;
}

// actions: {svg(caminho, tamanho), refresh(), configure(), open(url)}
class Flyout {
    constructor(menu, actions) {
        this._menu = menu;
        this._do = actions;
        this._drawn = null;
        this._expanded = new Set();     // avisos que o usuário abriu

        this.actor = box("wx-flyout", true);
        this.content = box("wx-content", true);

        // Rola só quando não cabe na tela: o Cinnamon limita a altura do popup, mas isso só funciona se
        // houver dentro dele uma parte que possa encolher.
        this.scroll = new St.ScrollView({ x_fill: true, y_fill: true, overlay_scrollbars: true });
        this.scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        this.scroll.set_clip_to_allocation(true);
        // O item rolável não pode ter padding: o St redesenharia só parte dele ao rolar.
        const viewport = box("", true);
        viewport.add_child(this.content);
        this.scroll.add_actor(viewport);
        const bar = this.scroll.get_vscroll_bar();
        bar.connect("scroll-start", () => { menu.passEvents = true; });
        bar.connect("scroll-stop", () => { menu.passEvents = false; });
        this.actor.add_child(this.scroll);
        this._buildFooter();
        menu.box.add_child(this.actor);
    }

    _buildFooter() {
        const footer = box("wx-footer");
        const texts = box("wx-footer-text", true);
        texts.x_expand = true;
        texts.y_align = Clutter.ActorAlign.CENTER;
        this.status = label("", "wx-caption");
        this.sources = box("wx-sources", true);
        texts.add_child(this.status);
        texts.add_child(this.sources);
        footer.add_child(texts);

        const iconButton = (name, onClick) => {
            const b = button("wx-icon-button", glyph(name, 16), onClick);
            b.set_y_align(Clutter.ActorAlign.CENTER);
            b.tip = new Tooltips.Tooltip(b, "");
            footer.add_child(b);
            return b;
        };
        this.refreshButton = iconButton("refresh", () => this._do.refresh());
        this.configureButton = iconButton("gear", () => this._do.configure());
        this.actor.add_child(footer);
    }

    relabel(refresh, configure) {
        for (const [b, text] of [[this.refreshButton, refresh], [this.configureButton, configure]]) {
            b.tip.set_text(text);
            b.accessible_name = text;
        }
    }

    // Redesenha apenas se algum texto mudou: sem isso, cada resposta que chega com o popup aberto tiraria o
    // realce e a rolagem de onde o usuário está.
    draw(popup) {
        // O tema entra na conta: os logotipos têm versão para fundo claro e escuro.
        const wanted = JSON.stringify([popup, this.actor.has_style_class_name("wx-light")]);
        if (wanted === this._drawn) return;
        this._drawn = wanted;
        // Destruir quem tem o foco do teclado faria o Cinnamon fechar o popup.
        const focus = global.stage.key_focus;
        if (focus && this._menu.isOpen && this.actor.contains(focus)) this._menu.actor.grab_key_focus();

        const c = this.content;
        c.destroy_all_children();
        if (popup.notice) c.add_child(this._notice(popup.notice));
        else {
            c.add_child(this._header(popup));
            c.add_child(this._now(popup.now));
        }
        if (popup.alerts.length) c.add_child(this._alerts(popup));
        for (const note of popup.notes) c.add_child(this._note(note));
        if (popup.hours.length) c.add_child(this._hours(popup.hours));
        if (popup.days.length || popup.daysNote) c.add_child(this._days(popup));
        if (popup.details.length) c.add_child(this._details(popup.details));

        this.status.set_text(popup.updated || "");
        this.status.visible = Boolean(popup.updated);
        this.status.style_class = popup.stale ? "wx-caption wx-warning" : "wx-caption";
        this._credits(popup.sources);
    }

    // Quem tem logotipo ou licença a citar ganha uma linha própria; os outros vão de três em três (o St não
    // quebra a linha).
    _credits(sources) {
        this.sources.destroy_all_children();
        const light = this.actor.has_style_class_name("wx-light");
        let row = null;
        let count = 0;
        const add = (name, url) => {
            if (!row || count === 3) {
                row = box("wx-sources-row");
                count = 0;
                this.sources.add_child(row);
            }
            if (count) row.add_child(label("•", "wx-caption"));
            row.add_child(this._link(name, url));
            count++;
        };
        for (const source of sources) {
            const logo = source.logo;
            const file = logo && (light ? logo.light : logo.dark || logo.light);
            const alone = Boolean(file) || source.links.length > 0;
            if (alone) row = null;
            if (file) {
                const line = box("wx-sources-row");
                line.add_child(this._logo(source, file, !light && logo.plate));
                this.sources.add_child(line);
            }
            add(source.name, source.url);
            for (const link of source.links) add(link.name, link.url);
            if (alone) row = null;
        }
        for (const source of sources) if (source.legal) this.sources.add_child(wrapped(source.legal, "wx-caption"));
    }

    // plate: o logotipo tem letras escuras e não há versão para fundo escuro: vai sobre uma placa clara.
    _logo(source, file, plate) {
        const image = new St.Widget({
            style: `background-image: url("${file}"); background-size: contain; width: ${source.logo.width}px; ` +
                `height: ${source.logo.height}px;`,
        });
        const b = button(plate ? "wx-link wx-logo-plate" : "wx-link", image, () => this._do.open(source.url));
        b.accessible_name = source.name;
        b.set_y_align(Clutter.ActorAlign.CENTER);
        return b;
    }

    _link(text, url) {
        const b = button("wx-link", label(text, "wx-link-label"), () => this._do.open(url));
        b.set_x_align(Clutter.ActorAlign.START);
        return b;
    }

    _notice(notice) {
        const row = box("wx-notice");
        if (notice.icon) row.add_child(this._do.svg(notice.icon, 40));
        const text = box("wx-notice-text", true);
        text.add_child(wrapped(notice.title, "wx-body wx-strong"));
        if (notice.text) text.add_child(wrapped(notice.text, "wx-caption"));
        if (notice.action) {
            const action = button("wx-button", label(notice.actionLabel, "wx-body"), () => this._do[notice.action]());
            action.set_x_align(Clutter.ActorAlign.START);
            text.add_child(action);
        }
        row.add_child(text);
        return row;
    }

    _header(popup) {
        const row = box("wx-header");
        row.add_child(this._do.svg(popup.now.icon, 16));
        const text = box("wx-header-text", true);
        text.add_child(wrapped(popup.title, "wx-body"));
        row.add_child(text);
        return row;
    }

    _now(now) {
        const row = box("wx-now");
        row.add_child(this._do.svg(now.icon, 56));
        const temp = box("wx-now-temp");
        const number = label(now.temp, "wx-title");
        number.y_align = Clutter.ActorAlign.CENTER;
        temp.add_child(number);
        temp.add_child(label(now.unit, "wx-now-unit"));
        row.add_child(temp);
        const text = box("wx-now-text", true);
        text.add_child(wrapped(now.sky, "wx-body wx-strong"));
        for (const line of now.lines) text.add_child(wrapped(line, "wx-caption"));
        row.add_child(text);
        return row;
    }

    _alerts(popup) {
        const list = box("wx-alerts", true);
        for (const alert of popup.alerts) list.add_child(this._alert(alert));
        if (popup.alertsMore) list.add_child(this._note(popup.alertsMore));
        return list;
    }

    _note(text) {
        const column = box("wx-note", true);
        column.add_child(wrapped(text, "wx-caption"));
        return column;
    }

    // Título e período sempre à vista; a descrição e o endereço abrem com um clique.
    _alert(alert) {
        const all = box("", true);
        const row = box("wx-alert-row");
        row.add_child(this._do.svg(alert.icon, 24));
        const text = box("wx-alert-text", true);
        text.add_child(wrapped(alert.title, "wx-body wx-strong"));
        text.add_child(wrapped(alert.status, "wx-caption"));
        row.add_child(text);
        const chevron = glyph("chevron", 12);
        chevron.x_expand = true;
        chevron.x_align = Clutter.ActorAlign.END;
        row.add_child(chevron);
        all.add_child(row);

        const detail = box("wx-alert-detail", true);
        if (alert.text) detail.add_child(wrapped(alert.text, "wx-caption"));
        if (alert.url) detail.add_child(this._link(alert.linkLabel, alert.url));
        all.add_child(detail);
        const expandable = detail.get_n_children() > 0;
        chevron.opacity = expandable ? 255 : 0;

        const show = () => {
            detail.visible = expandable && this._expanded.has(alert.key);
            chevron.rotation_angle_z = detail.visible ? 180 : 0;
        };
        const b = button(`wx-alert wx-alert-${alert.level}`, all, () => {
            if (!this._expanded.delete(alert.key)) this._expanded.add(alert.key);
            show();
        });
        b.reactive = b.can_focus = expandable;
        show();
        return b;
    }

    // Coluna das horas e dos dias; `parts` são os atores, de cima para baixo.
    _column(parts, rain) {
        const column = box("wx-column", true);
        for (const part of parts) column.add_child(centered(part));
        const drop = box("wx-rain");
        drop.add_child(this._do.svg("insights/drop.svg", 10));
        drop.add_child(label(rain, "wx-caption"));
        column.add_child(centered(drop));
        return column;
    }

    _hours(hours) {
        const row = box("wx-card wx-hours");
        for (const h of hours)
            row.add_child(this._column([label(h.label, "wx-caption-strong"), label(h.temp, "wx-body wx-strong")], h.rain));
        return row;
    }

    _days(popup) {
        const all = box("wx-days", true);
        const row = box("");
        for (const d of popup.days) {
            const range = box("wx-day-range", true);
            range.add_child(centered(label(d.max, "wx-body wx-strong")));
            range.add_child(centered(label(d.min, "wx-body")));
            row.add_child(this._column([label(d.label, "wx-caption-strong"), this._do.svg(d.icon, 32), range], d.rain));
        }
        all.add_child(row);
        if (popup.daysNote) all.add_child(this._note(popup.daysNote));
        return all;
    }

    _details(details) {
        const card = box("wx-card wx-details", true);
        for (let i = 0; i < details.length; i += 2) {
            const row = box("wx-details-row");
            for (const d of details.slice(i, i + 2)) {
                const cell = box("wx-cell");
                cell.add_child(this._do.svg(d.icon, 20));
                const text = box("wx-cell-text", true);
                text.add_child(label(d.label, "wx-caption"));
                text.add_child(wrapped(d.value, "wx-body"));
                cell.add_child(text);
                row.add_child(cell);
            }
            card.add_child(row);
        }
        return card;
    }
}

module.exports = { WeatherMenu, Flyout };
