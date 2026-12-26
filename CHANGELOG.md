# Changelog

## 1.1.0

### Fixed

- One failed request (a DNS hiccup, Wi-Fi changing networks, resume from suspend) no longer turns the applet to
  "No connection" until the next cycle. The last data stays on screen, marked with its time, while the applet retries
  after 10 s, 30 s, 1, 2 and 5 minutes, and at once when the network comes back.
- The reason for a problem is now shown: missing or rejected API key, spent monthly quota, unknown location, no network.
- The API key is no longer written to the session log when a request fails.
- Outside Europe the popup said "Pollen: Low (0 grains/m³)" when there was no data at all. It now says it is not
  available in the region.
- Alert colours follow the official scale (Moderate yellow, Severe orange, Extreme red); they were one level too high.
  The three worst alerts in force are listed, with their end time and a summary; only the first one received used to
  appear. The popup scrolls when it does not fit the screen.
- The language chosen in the settings applies to every text: popup, tooltip, notifications, right-click menu and the
  settings page, which used to follow the system language.
- Popup and panel texts are readable in light themes; they were white on white.
- Low panels put temperature and condition side by side, and side panels stack icon and temperature. Texts were cut off.
- A value missing from the answer appears as "—", not as "undefined".
- With °F, wind is in mph and visibility in miles. Sunrise and sunset follow the clock format set in Cinnamon.
- A slow pollen answer no longer delays the weather, and an answer for a location you already changed is dropped.
- Bahia, Mato Grosso do Sul and Rio de Janeiro were listed as "Estado de…" in Portuguese.

### Changed

- Drawing never waits for the disk, and popup icons are read ahead, so the applet can live on a slow hard drive.
- The settings translation ships compiled and installs itself. `tools/install-locale.sh` gave way to
  `tools/build-locale.sh`.
- Updating the JavaScript files needs only a reload of the applet, not of Cinnamon.
- English is the default language for new instances.
- Tests that run the applet inside an isolated Cinnamon (`tests/shell/`).

## 1.0.0

- First version: panel button, popup, original icons, offline world location database, native settings page.
