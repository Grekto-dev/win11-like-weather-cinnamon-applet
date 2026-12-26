# Changelog

## 1.3.0

### Added

- **APIs tab** in the settings: choose the source of each item (current weather, next hours, next days, air quality,
  pollen, warnings), enter the keys, open each provider's sign-up and terms pages, and test a source.
- New sources besides WeatherAPI.com, Open-Meteo and INMET: MET Norway, OpenWeather, Visual Crossing, Pirate Weather,
  Tomorrow.io, Meteosource, AccuWeather and Apple WeatherKit.
- When a chosen source fails, Open-Meteo takes its place and the popup says which source failed and why.
- Credits, links, logos and trademark notices in the popup, as each provider's terms require. Official logos are
  downloaded from the provider when its source is in use; AccuWeather blocks that, so you pick the file yourself.
- Rules from the providers' terms: AccuWeather data is never mixed with other weather data; MET Norway is asked every
  3 hours (30 minutes in the Nordics), honouring `Expires` and `If-Modified-Since`; minimum intervals where needed.

### Changed

- The *API keys* section became the APIs tab; keys already entered are kept.
- Both panels (one applet per monitor) share the answers, so a second monitor costs no extra requests.
- After a plan, quota or key error a source is left alone for a while, unless you press update.
- Wind speed and visibility in miles are now computed from the metric values.

### Not included

- **Google Maps Platform Weather API**: its terms (section 22.2) forbid using it in an app whose primary purpose is
  to show weather.

## 1.2.0

### Added

- New popup, in the design of the Windows 11 weather card measured on the original (`docs/REFERENCE.md`), with the next
  7 hours and the next 7 days. WeatherAPI.com's free plan stops at three days; Open-Meteo supplies the others.
- Official warnings in Brazil, straight from INMET, for the chosen municipality: danger level, period, description and
  a link to the original. The same warning issued for several days is listed once. They show up even when
  WeatherAPI.com fails, and if INMET does not answer the popup says so.
- The panel button also shows the worst warning in force, for three minutes every half hour, starting the moment it
  comes into force. *Show weather warnings on the panel* turns it off.
- The popup slides out from behind the panel, in the corner where the button is, unless effects on menus are off in
  Cinnamon. It has its own light and dark colours.
- Links to the sources, and buttons to update and to open the settings.

### Changed

- Pollen and the extra days are asked once an hour, and warnings every 10 minutes at most, however short the update
  interval is. The update button asks for everything again.
- A failure of Open-Meteo or INMET keeps their last answer for the same place.
- Requests identify the applet and its version (`User-Agent`).
- The modules are read together when the applet loads: on a busy hard drive, Cinnamon used to stop for up to 1.8 s.

### Fixed

- The popup is redrawn only when something in it changed, so an update no longer takes away the highlight and the
  scroll position while you read it.
- Tornado, storm surge, cold spell, low humidity and other events got the generic warning icon.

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
