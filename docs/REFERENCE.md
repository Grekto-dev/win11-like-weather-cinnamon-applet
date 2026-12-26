# The Windows 11 weather widget: measured reference

Source: Windows 11 Pro 26H2, build 26300.9711 (Web Experience Pack 526.28801.60.0), pt-BR, in a local KVM virtual
machine at 1440 × 900, 100 % scale, dark mode, on 2026-12-26. Screenshots came from the hypervisor
(`virsh screenshot`) and were measured with pixel scans. They are not part of this repository, and neither is any icon
or text of the original.

All numbers are CSS pixels at 100 % scale. Windows panels are translucent over the wallpaper; the applet uses solid
colours close to the blended ones.

## Weather card of the widgets board (large size)

| Item | Measured | In the applet |
|---|---|---|
| Card | 300 × 462, 16 px margins | 370 wide: seven columns instead of five |
| Header | 16 px condition icon and the city, 14 px text | same, with state and country |
| Now | condition icon 55 px wide; temperature with 28 px digits, unit in small raised text; warning at the right, cut to three lines | same icon and digits; at the right the condition, feels-like, high and low. Warnings have their own rows, in full |
| Hours | inner card, white at 5 %; five columns 54–55 px apart; hour, temperature, drop and chance of rain; starts at the current hour | seven columns of 48 px |
| Days | five columns: weekday, icon, high (semibold), low, chance of rain; starts tomorrow | seven columns |
| Link | "full forecast", centred, `#4cc2ff` | footer with the time of the data and the sources, in the same blue |

UV, wind, humidity, visibility, sun, air quality and pollen are not on the card; the applet lists them in a second
inner card.

## Colours and text

Theme resources of WinUI 3 ([`Common_themeresources_any.xaml`](https://github.com/microsoft/microsoft-ui-xaml/blob/main/controls/dev/CommonStyles/Common_themeresources_any.xaml),
MIT License) and the Windows widget design guidance. Only the values were used.

| Use | Dark | Light |
|---|---|---|
| Inner card | white 5 % | white 70 % |
| Primary text | `#ffffff` | `#1b1b1b` |
| Critical text / background | `#ff99a4` / `#442726` | `#9f1d15` (darker than the original `#c42b1c`, to be readable on a highlighted button) / `#fde7e9` |
| Caution text / background | `#fce100` / `#433519` | `#7a4a00` / `#fff4ce` |
| Accent text | `#4cc2ff` | `#005a9e` |

Text sizes: 12 px (caption), 14 px (body), 28 px (title), as 9 pt, 10.5 pt and 21 pt so that they follow the text size
chosen in Cinnamon. Orange, which Windows does not have, sits between the two: it is the second of the three danger
levels of INMET.

Every text of the popup has a contrast of at least 4.5:1 in both themes, and so has the panel button, unless the theme
itself highlights buttons with a vivid colour. `tests/shell/test_applet.py` measures it.

## Taskbar button

| Item | Measured |
|---|---|
| Weather | icon, then the temperature in white and the condition in `rgb(212, 203, 202)`, 12 px text |
| Warning in force | red triangle icon 24 × 22; title in `rgb(255, 153, 164)`, "In force" below |
| Other announcements | e.g. "Hot days ahead", with the temperature below |

Observed sequence: warning until 15:08:36 (at least 3 min 52 s), another announcement for exactly 3 minutes, then the
temperature for at least 30 minutes, when the observation ended. The rule behind it is unknown. The applet shows the
warning for 3 minutes every 30, counted from the moment it comes into force, and keeps the temperature in the second
line meanwhile.

## Window

Position (12 px from the bar and from the screen edge, in the corner where the button is), corner radius (8 px),
background, shadow, and the slide from behind the bar (250 ms in, 150 ms out) come from the measurements of the Windows
11 volume flyout made for [Win11-Like Sound](https://github.com/Grekto-dev/win11-like-sound), by the same author. On
Windows the card is inside a full-height board; the applet has only the card.
