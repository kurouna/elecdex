English | [日本語](panes-world.ja.md) | [简体中文](panes-world.zh-CN.md)

# World panes: Orbit, Sky, Markets, Weather, RSS, Quakes and alerts — elecdex

elecdex is a science-fiction terminal emulator and system monitor, a rewrite of eDEX-UI on Electron, Svelte and TypeScript. This page covers the panes that show the world outside the computer: **Orbit** (the ISS, Tiangong and Starlink over a world map, computed on your computer from CelesTrak's orbital elements), **Sky** (a star chart of the sky over one place, drawn from a bundled catalogue with the positions computed on your computer), **Markets** (Yahoo Finance quotes and charts), **Weather** (JMA in Japan, the US National Weather Service, MET Norway elsewhere), **RSS** (headlines from the feeds you list), **Quakes** (recent earthquakes from JMA or the USGS) and **Earthquake and tsunami alerts**. For each it states the data source with its terms and attribution, when and how often it is fetched, and what is never sent. elecdex runs on Windows, macOS and Linux; it is developed and used on Windows, and macOS and Linux have only been built and run by the automated tests, so they are not sufficiently verified.

On this page:

- [How these panes use the network](#how-these-panes-use-the-network)
- [The earth preset](#the-earth-preset)
- [Orbit](#orbit)
- [Sky](#sky)
- [Markets](#markets)
- [Weather](#weather)
- [RSS](#rss)
- [Quakes](#quakes)
- [Earthquake and tsunami alerts](#earthquake-and-tsunami-alerts)
- [Design documents](#design-documents)

## How these panes use the network

The same rules hold for every pane on this page:

- **Only the app's main process connects**, never the page: the page is sandboxed and its content security policy allows no network (`connect-src 'self'`). There is no telemetry.
- **Fetched only while a pane needs the data.** A pane asks while it is on screen - not behind another tab, not in a minimised window. Quakes are the one exception: the earthquake list is also kept current while alerts are on. Closing the last pane that needs a source stops its requests.
- **Batched and conditional.** Several panes showing the same thing share one request (one quotes request for every symbol, one request per feed). Requests after the first carry `If-None-Match` or `If-Modified-Since`, so an unchanged answer is a 304 with no body.
- **Back off on failure, keep the last good data.** A failed request is retried later and later; the last good data stays on screen, and the pane is marked **STALE** where it applies.
- **Identified.** Weather, orbital elements, quakes and feeds are requested with the User-Agent `elecdex/<version> (+https://github.com/kurouna/elecdex)`.
- The tests never contact these services: every address is pointed at a closed port or a local stand-in.

The full list of every connection, with its terms, is on [Network access and data sources](data-sources.md).

## The earth preset

<p align="center">
  <img src="../screenshots/elecdex-earth.jpg" alt="The earth preset in the Tron theme: an ORBIT pane, a SKY tab beside it, with the world map, time zone lines and nine cities' clocks, the ISS with its ground track, Tiangong, the Starlink satellites as faint dots and the card of one of them; beside it the world view, a quakes pane listing recent earthquakes in Japan, and the weather; a shell below the map">
  <br><sub>earth · Tron</sub>
</p>

The earth preset (Ctrl+Shift+F3) is stations overhead, the ground shaking below, and the sky: Orbit with Sky in a tab behind it and a shell below, and beside them the world view, Quakes and Weather, next to the system column. Where the other panes on this page are:

| Pane | In which presets | Picker name (Ctrl+Shift+A) | Panes per layout |
| --- | --- | --- | --- |
| Orbit | earth (Ctrl+Shift+F3) | orbit | several |
| Sky | earth (Ctrl+Shift+F3), in a tab behind Orbit | sky | several |
| Markets | standard, the default layout (Ctrl+Shift+F1) | markets | several |
| Weather | standard (Ctrl+Shift+F1), earth (Ctrl+Shift+F3) | weather | several |
| RSS | media (Ctrl+Shift+F5), in a tab behind X | rss | several |
| Quakes | earth (Ctrl+Shift+F3) | quakes | one (the picker focuses it) |

Every one of them can also be popped up over the workspace (▣ pop up in the picker) and brought forward to fill the screen (Ctrl+Shift+Z). Shortcuts are as bound by default and can be changed in *Settings → Keyboard*.

## Orbit

<p align="center">
  <img src="../screenshots/pane-orbit.jpg" alt="The Orbit pane on its own: a world map with the night side, time zone lines and the hour ruler, the ISS with its ground track and visibility ring, the GMT day-of-year clock and city clocks above, and the station's position, altitude, speed, light and next pass below">
  <br><sub>Orbit</sub>
</p>

| | |
| --- | --- |
| Where | earth preset (Ctrl+Shift+F3); picker "orbit" |
| Reads | Orbital elements from [CelesTrak](https://celestrak.org/): the stations (`GROUP=stations`, OMM JSON) and, on request, Starlink (`GROUP=starlink`, TLE). Positions are computed on your computer (SGP4); no service is asked where anything is. |
| Updates | Elements: the stations at most twice a day, Starlink at most once a day and only while a pane shows it. Drawing: moving things every second, the night side every minute. |
| Privacy | No location is asked for: the observer is a city chosen from the bundled list. |
| Settings | Per pane: the focused station (ISS or CSS), TRACK, TERMINATOR, CITIES, STARLINK, OBSERVER |
| Attribution | CelesTrak, from the 18th and 19th Space Defense Squadrons via Space-Track.org; time zones: timezone-boundary-builder, © OpenStreetMap contributors (ODbL); map: made with Natural Earth. Shown in the pane. |

What it shows - mission control's front screen:

- A world map with the night side (darkening smoothly to astronomical twilight), the thin lines where clocks differ today, and a ruler along the top that gives each fifteen-degree zone its hour, midnight and noon lit.
- Along the header, mission control's GMT day-of-year clock and nine city clocks (LAX, HOU, NYC, LON, MOW, DEL, BJS, TYO, SYD), each marked day or night.
- The ISS and Tiangong (CSS) where they are now. The focused station's track runs one orbit back and two ahead, bright in sunlight and dim in the Earth's shadow, marked every ten minutes; the ring round it is the ground that can see it.
- Below the map: where it is, how high and how fast, when it next enters or leaves the Earth's shadow, and its next pass over the observer - visible to the eye or not.
- **STARLINK** adds the roughly 10,000 Starlink satellites as dots. They are placed a portion each second, so each moves about every ten seconds.
- Rest the pointer near a station or a Starlink dot for its name, NORAD number, position, altitude and speed, sunlight or shadow, inclination and period, and the age of its elements (the focused station adds its next pass).

The observer is the pane's own, chosen with **OBSERVER** from the bundled city list (by default the largest city in your time zone, or London). It is not taken from the Weather pane, and no location is asked for.

How it follows CelesTrak's [usage policy](https://celestrak.org/usage-policy.php):

- CelesTrak updates the data every two hours and asks for at most one download per update. elecdex asks for the stations when its copy is over 12 hours old and for Starlink when its copy is over 24 hours old, and only while a pane shows the set.
- The elements are kept on disk across restarts (`orbits-stations.json`, `orbits-starlink.json` in the app's data folder).
- After any answer but a 200, nothing more is asked for a day (an hour when the network could not be reached). That pause is kept on disk too, so a restart does not cut it short.
- Sizes when designed: the stations about 9 KB; Starlink about 1.8 MB for 10,689 satellites.

## Sky

<p align="center">
  <img src="../screenshots/pane-sky.jpg" alt="The Sky pane on its own: the whole sky over Tokyo drawn as a circle, with the constellation lines and names, the Milky Way, the horizon grid and the planets marked; beside it a panel with the Sun's and Moon's times, the planets' altitudes and what is coming, and ASK below it">
  <br><sub>Sky</sub>
</p>

| | |
| --- | --- |
| Where | earth preset (Ctrl+Shift+F3), in a tab behind Orbit; picker "sky" |
| Reads | Nothing over the network. The catalogue is bundled: 8,920 stars to magnitude 6.5 ([HYG v4.4](https://codeberg.org/astronexus/hyg)), the constellation lines and names and the Milky Way outlines ([d3-celestial](https://github.com/ofrohn/d3-celestial)), and 131 deep-sky objects. The Sun, Moon and planets are computed in the page (astronomy-engine). ASK is the one exception: pressing SEND asks the AI provider you chose. |
| Updates | The chart is redrawn on the minute, on the wall clock's own boundary. Only while time is running (▶) does it move at ten frames a second. |
| Platforms | Windows, macOS, Linux. Nothing is asked of the operating system. |
| Privacy | No location is asked for and none is sent: the observer is a city or observatory you pick from the bundled list, or coordinates you type. ASK sends your sentence, the moment the chart is showing and the name of the observer you chose - the coordinates themselves, if you typed them in - and never the catalogue or the chart. |
| Settings | Per pane: ALL SKY or VIEW, LINES, NAMES, MILKY WAY, GRID, ECLIPTIC, DEEP SKY, the magnitude limit, the observer, the time offset, and REFRACTION behind the sliders icon. Night vision is not kept: it is switched on where you are and gone the next time |
| Attribution | HYG database (CC BY-SA 4.0), d3-celestial (BSD-3-Clause), astronomy-engine (MIT). Named in the pane. |

What it shows - the sky over one place, at one moment:

- **ALL SKY** draws the whole sky above the horizon as a circle, zenith at the middle, north up and east to the left, as you see it looking up. **VIEW** is a window on part of it that you turn by dragging and that the wheel narrows or widens, from 3° to 140° - a fifth of the field a notch, about whatever the pointer is on, so zooming goes toward what you are looking at. *(unreleased: it was 12°, a tenth of the field a notch, about the middle.)* At 3° the Moon is a third of the long side, drawn at its true size with its terminator a curve.
- The stars are the catalogue's, where they are tonight: proper motion, precession, nutation, annual aberration and refraction are all applied, and each is drawn at the size its magnitude asks for and the colour its B−V says (a hot star blue-white, a cold one orange).
- The Sun, Moon and planets where they stand over this place, the Moon with its phase drawn and its parallax applied; the Milky Way as filled outlines; the constellation lines and names; the deep-sky objects as their own marks; the horizon or equatorial grid, with the meridian always dashed; and the ecliptic, the galactic equator and the poles when ECLIPTIC is on.
- The sky's own colour follows the Sun: daylight, the warm band at sunrise and sunset, twilight, then night. **DAYLIGHT** or **TWILIGHT** is marked in the corner, and the chart keeps drawing in both.
- On a light theme (BLACK, BUSINESS LIGHT, PAPER) it turns into a printed star map: white paper, black stars, the Milky Way a pale grey.
- The **night vision** button turns the whole pane - chart, panel and all - to shades of red, so a chart read in the field does not undo an hour of dark adaptation. Red carries about a fifth of what the eye reads as brightness, so the quiet text is held nearer the bright text while it is on; the sky itself stays black. *(unreleased: it was dimmer, and the quiet text was not readable.)*

Reading it:

- Rest the pointer on something and a card opens with what the row cannot say: both coordinate systems (J2000 and of date), the apparent altitude, the azimuth, the hour angle, the galactic coordinates, the airmass, the next transit, the distance from the Moon - and a small graph of its altitude through the night, with the dark hours shaded and airmass 2 marked. Click to keep the card; Shift-click a second object for the angle between them, to a hundredth of a degree. A kept card stays beside the thing it is about, and when that is no longer on the chart - you turned the view away, or it set - it waits in the corner and says *not on the chart*; Escape lets go of it.
- Choosing a **planet** also draws its path against the stars for 45 days either side of the moment, dotted, with a date every fifteenth day. A station and a retrograde loop are then one picture rather than a page of explanation.
- The keys the chart answers while it has the focus: the arrows turn the view 10° (Shift 2°), `+` and `−` change the field, `/` puts the keyboard in FIND, and Escape drops what is chosen ([Keyboard](keyboard.md#keys-that-are-not-rebindable)).
- **FIND** takes a proper name, a Bayer or Flamsteed designation, a Messier, NGC or Collinder number, a Hipparcos number, or the name of a planet. It says how high the thing is - and when it is below the horizon, when it next rises (or that it never does from here).
- The strip along the bottom gives NOW, steps of ten minutes, an hour and a day, a slider over twelve hours either way, and ▶ to run time at ×60, ×600 or a day a second. The header's clock opens a box for a date and time typed in the observer's own zone. The strip also reads out the pointer's altitude, azimuth, right ascension and declination, and the local sidereal time and Julian date.
- The panel beside the chart reads the night out: the Sun's rise, set, transit and the dark window; the Moon's phase, age, rise and set; every planet's altitude, azimuth and magnitude; and what is coming - the quarters, the meteor showers with their rates, and the next lunar and solar eclipse, each saying whether it can be seen from here at all.

**ASK** is at the foot of the panel. The fields - kind, magnitude, least altitude, distance from the Moon - are the search itself, and RUN answers them from the catalogue: the six objects that get highest while the sky is dark that night, with the moment they peak, their airmass and how far the Moon is from them then. Pressing a row goes to that moment and points at it.

Words are one way of filling those fields in. With an AI provider set in *Settings → AI*, SEND asks the model to read your sentence into one of those searches - and nothing else. The model never supplies a position, an altitude or a time; every number in the answer is the pane's own. The first line of every answer says how the sentence was read, in the same words the fields use (`GALAXY · ALT ≥ 40° · MOON ≥ 60°`), and a condition the search cannot express is named rather than dropped in silence.

**On accuracy.** Positions come from an analytical ephemeris that runs on your computer (astronomy-engine), good to about an arcminute; measured against JPL Horizons this pane is within 0.2′ in position, 0.003° in altitude and under two minutes in rise and set. The largest error is the refraction model, not the positions: fixed at 10 °C and 1010 hPa, it is 0.03° at 10° altitude and more than 0.1° near the horizon, which moves rise and set times by a minute or two. REFRACTION can be switched off behind the sliders icon, and the chart says `NO REFRACTION` while it is. It is not a substitute for astrometry, and it does not carry comets, asteroids, satellites (the Orbit pane has those), Pluto or the dwarf planets. It knows nothing of light pollution, seeing or cloud: it says where things are and how bright they are, never whether you will see them. The same text is in the pane, behind the sliders icon.

## Markets

<p align="center">
  <img src="../screenshots/pane-markets.jpg" alt="The Markets pane on its own: a board of indices, currencies and Bitcoin with their changes and charts, and the range strip above">
  <br><sub>Markets</sub>
</p>

| | |
| --- | --- |
| Where | standard preset, the default layout (Ctrl+Shift+F1); picker "markets" |
| Reads | [Yahoo Finance](https://finance.yahoo.com/), through the yahoo-finance2 library |
| Updates | Only while a markets pane is on screen: one batched quotes request a minute for every symbol shown (every five minutes when every listed market is closed); each chart's bars every 5 minutes (1D), 15 minutes (5D), 30 minutes (1M) or hourly (6M and longer) |
| Settings | Per pane: the list of symbols and labels, the range, the chart style, the order |
| Terms | **Unofficial API, not endorsed by Yahoo. Quotes may be delayed and are not investment advice.** The pane says so: *Yahoo Finance via yahoo-finance2 · unofficial, may be delayed · not investment advice*. |

How to use it:

- Indices, currencies and anything Yahoo Finance quotes, as sparklines, candlesticks or bars of the change, in the list's order or sorted by the change.
- The rows share the pane: two columns when it is wide, one line each when it is short, and candles across the whole row under the name.
- Click a symbol and its chart takes the whole pane - with a price axis, the time along the bottom, the range's high, low and base, and a readout of the bar under the pointer - until the arrow takes you back to the list.
- The strip above the board picks the range:

  | Range | Shows | Bar |
  | --- | --- | --- |
  | 1D | the last trading session | 5 minutes |
  | 5D | the last five trading sessions | 30 minutes |
  | 1M | the last month | 1 hour |
  | 6M | the last six months | 1 day |
  | 1Y | the last year | 1 week |
  | 5Y | the last five years | 1 month |

- 1D and 5D count trading sessions, not calendar days. A market open around the clock (a currency, Bitcoin) has no sessions, so it shows the last 24 hours or five days. A symbol with less history than the range - one listed yesterday - shows what there is.
- The bars stand side by side at even spacing: nights, weekends and holidays take no room, and the bars there are fill the width. A faint line marks where a new trading day (1M: week; 6M and 1Y: month; 5Y: year) begins, and the opened chart puts its date under it. A session that runs past local midnight - New York's, seen from Tokyo - is one day, dated by when it began.
- Hovering over a range button says what it covers and how wide its bars are; the bar width also stands beside the buttons.
- 1D measures from the previous close; longer ranges from the close before the range began.
- The settings button edits the list, each symbol optionally followed by a label: `^N225 日経平均, JPY=X ドル円, 7203.T トヨタ`.
- The default board: `^N225`, `TPY=F`, `^GSPC`, `^DJI`, `^IXIC`, `JPY=X`, `EURJPY=X`, `BTC-USD`. Yahoo has no live TOPIX index, so it shows the CME yen TOPIX future (`TPY=F`).
- Built-in names follow the app language; `--lang=en-US` forces English.

Network details:

- The minute's quotes extend the charts' bars between chart downloads.
- A failure keeps the last data on screen, marks the pane **STALE**, and is retried after 1, 2, then 5 minutes.
- A chart no pane shows any more is kept in memory for up to an hour (at most 32 of them), so a pane back from behind a tab asks for nothing.

## Weather

<p align="center">
  <img src="../screenshots/pane-weather.jpg" alt="The Weather pane on its own: today's weather and temperature, and the week's forecast with highs, lows and precipitation">
  <br><sub>Weather</sub>
</p>

| | |
| --- | --- |
| Where | standard (Ctrl+Shift+F1) and earth (Ctrl+Shift+F3) presets; picker "weather" |
| Reads | By place: JMA in Japan, the National Weather Service in the United States (or MET Norway, by choice), MET Norway everywhere else |
| Updates | Only while a pane shows the place: JMA around its publication times, NWS about hourly, MET Norway no sooner than its `Expires` (at least 30 minutes apart) |
| Privacy | Nothing typed in the place picker is sent anywhere: the city list is bundled. MET Norway is sent coordinates rounded to four decimals. |
| Settings | Per pane, under the settings button: **place**, **source** (US places), **area** (Japan), **week** (the week forecast on or off), °C or °F |

How to use it:

- The settings button → **place** opens a picker over a bundled list of large cities and capitals and JMA's forecast offices, or takes `lat, lon`. The default is New York City.
- °C or °F per pane; without a choice, US places are in °F and the rest in °C.
- A click on the forecast opens the source's own page for the place in the browser: JMA's forecast page, the NWS point forecast or yr.no.
- A place typed as `lat, lon` uses the system's time zone for its days, since no time zone data is bundled.

Providers by region:

| Region | Provider | What it gives | When it is asked | Terms and credit |
| --- | --- | --- | --- | --- |
| Japan | [Japan Meteorological Agency](https://www.jma.go.jp/) forecast JSON (`/bosai/forecast/data/forecast/<office code>.json`) | Three days of weather text and six-hour chances of precipitation, the week ahead | Around the publication times 0, 5, 11 and 17 o'clock JST (12 minutes before, 3 and 20 minutes after), conditionally | JMA's [terms of use](https://www.jma.go.jp/jma/kishou/info/coment.html). The pane shows 「出典：気象庁ホームページ（https://www.jma.go.jp/bosai/forecast/）を加工して作成」. |
| United States | [National Weather Service](https://www.weather.gov/) (api.weather.gov) | Day and night periods for a week, the current temperature | The point lookup kept for a day; the forecast about hourly | Open data. Credited *Source: National Weather Service (NOAA)*. |
| Everywhere else (and the US by choice) | [MET Norway](https://api.met.no/) Locationforecast 2.0 | Hourly, then six-hourly, for about nine days; amounts of precipitation | Never before the last answer's `Expires`, at least 30 minutes apart, with `If-Modified-Since` and a fixed offset of up to 90 seconds so not every user asks at once | [CC BY 4.0](https://api.met.no/doc/License), credited in the pane (*Weather data: MET Norway, CC BY 4.0 (summarised by elecdex)*); requests follow the [terms of service](https://api.met.no/doc/TermsOfService). |
| City list for the picker | [GeoNames](https://www.geonames.org/): cities of 500,000 people or more, and capitals (1,323 places) | Names, countries, coordinates, time zones | Bundled; never fetched | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Notes:

- JMA's forecast JSON is the data JMA's own [forecast page](https://www.jma.go.jp/bosai/forecast/) loads, not a documented API. It is read directly, not scraped, and parsed leniently.
- Precipitation is shown as a chance (%) where the source gives one (JMA, NWS) and as an amount (mm) otherwise (MET Norway outside the Nordic area).
- A failure keeps the last forecast on screen and is retried after 5, 15, then 30 minutes - never sooner than the source allows.
- The last forecasts are kept on disk (`weather-cache.json`, `weather-cache-points.json` in the app's data folder), so a restart shows them at once and does not download a forecast that cannot have changed.

## RSS

<p align="center">
  <img src="../screenshots/pane-rss.jpg" alt="The RSS pane on its own: headlines from several feeds, newest first, each with its feed and time">
  <br><sub>RSS</sub>
</p>

| | |
| --- | --- |
| Where | media preset (Ctrl+Shift+F5), in a tab behind X; picker (Ctrl+Shift+A) "rss" |
| Reads | The RSS 2.0, RSS 1.0 or Atom feeds you add (up to 10 per pane). Added from a site's address, a feed URL, `github:owner/repo` or `youtube:@handle`, from an OPML file, or from the starter packs |
| Updates | Every 15 minutes while a pane listing the feed is shown; less often only when the feed asks (Cache-Control, Expires or `<ttl>`), and never less than hourly. A page is read to find feeds only when you press **FIND**; an article's picture is fetched only when CARD or the article view shows it |
| Privacy | Fetched by the app, never by the page; no cookies; nothing is sent to any other site. Headlines are shown as plain text. Summaries are shown as plain text too; pictures come through the app (at most 1 MB, raster types only, kept in memory); which headlines you opened is kept in `feeds-read.json` on this computer; **TRANSLATE** and **ASK AI** hand an article to another pane without the clipboard, and the AI chat sends nothing until you send it |
| Settings | Per pane, under the settings button, in four tabs: **FEEDS** (order, tag, removal), **ADD** (FIND, OPML), **PACKS**, **KEYWORDS** (highlight and mute words). In the bar: **LIST**, **CARD** or **TICKER**. All kept in the pane's state, with each feed's mark and the time of the last look |

How to use it:

- It starts with no feeds: it shows **NO FEEDS**, the ADD box and the starter packs, and fetches nothing until a feed is added.
- The newest 20 headlines across its feeds are shown, newest first, each with its feed and the time (today) or date (earlier); the list scrolls when the pane is shorter.
- The bar above them has one lamp per feed (lit when it answered, the warning colour while it fails, hollow until its first answer), **UNREAD** (among the 20, muted ones aside), **MUTED** (over every headline the feeds keep), a find box, and **LIST** / **CARD** / **TICKER**. With more than one feed, chips under the bar narrow the list to one feed's own newest 20; **ALL** shows every feed again. Switching between LIST, CARD and TICKER closes an article open. A lamp's tooltip names its feed and, while it fails, why. The bar's **UNREAD** button shows only the headlines not yet read (kept with the pane), and **MARK ALL READ** reads every headline shown at once, in every pane. In a narrow pane the find box and these two buttons step aside, but a search going on keeps its box, with **×** to clear it, UNREAD stays while it is on, and the FEEDS tab puts each feed's state and tag on lines of their own.
- Each feed has a mark: a tag of up to three characters in a box. The tag is, unless you write one, the initials of the first two Latin words of the feed's title, else its first two letters or characters. The box's colour is the theme's accent with its hue turned by a set step per feed, given in the order feeds are added; in the Black theme, which has no colour, marks differ by their tags.
- **LIST** puts the headlines under day rules (TODAY and YESTERDAY with the date, then the month and day, UNDATED last) that stay at the top while their day scrolls by. Each row has the feed's mark, two lines of title, the feed and the author, and the time or date. A dashed **LAST SEEN** line, with its time, goes before the first headline published before the previous time the pane was shown.
- A headline that arrives while the pane is open slides in at its place and is highlighted for three seconds. If the list is scrolled down, what is being read stays put and a *↑ n new* pill leads back up. In LIST.
- **CARD** shows the same headlines as cards under the same day rules: the article's picture (a plate drawn in the feed's colour while it comes or when there is none), two lines of title, a line of summary, the feed and the time.
- **TICKER** shows one headline at a time and the next every 6 seconds, on the clock's grid, only while the pane is shown and no article is open; it holds still while the pointer is on it, or the keyboard was brought to it with Tab (not the focus a click on ‹ › leaves). **‹ ›** step by hand; a row of slots and *n/N* show where in the list it is. It has no chips or find box, so switching to it clears the feed chosen and the search.
- The find box searches the headlines and summaries of everything the feeds keep, not only the 20 shown, and lights what it finds. Esc in the box empties it, before a popup or a forward pane is closed. **MARK ALL READ** is offered only while the list as shown has a headline not yet read.
- A click on a headline, in any view, opens the article over the right side of the pane (the whole pane when it is narrow): its picture, title, publication time, author, site, the feed's summary (plain text, up to 400 characters) and up to 4 categories. **OPEN** opens it in the browser (before, a click did that). **TRANSLATE** calls up the TRANSLATE pane with the headline, summary and link, and translates them. **ASK AI** calls up the AI chat with "Summarise this article in a few lines." and the headline, summary and link in its input line; nothing is sent until you send it. Either is called up as a shortcut calls up a pane: one in the layout is focused, or it pops up when there is none. **MARK READ** / **MARK UNREAD** change the mark. Esc or **ESC** closes the article, and the keyboard goes back to its row; **↑** / **↓** open the previous or next headline's article (with UNREAD on, the ones read since the article was opened too, so the place is not lost, but not those read before); in a popped-up or forward pane the first Esc closes the article and the next one the popup or the zoom. **Ctrl+Shift+=** and **Ctrl+Shift+-** make the headline and summary larger or smaller in every RSS pane (`reading.rss`, 80 to 200 %), as in the other reading panes; the facts and buttons keep their size.
- Opening an article marks it read in every RSS pane, and it stays read after a restart; a read headline is dimmed and its mark dashed.

Settings:

- **FEEDS** lists each feed with its mark, title, URL and state (**OK** with the time of its last download, **STALE** with the error, **WAIT** before its first answer), a tag field (up to 3 characters; empty for the tag from the title), **↑ ↓** to reorder and **×** to remove.
- **ADD** takes a site or feed address (`https://` may be left out), `github:owner/repo` (the project's releases feed) or `youtube:@handle` / `youtube:UC…` (a channel's uploads). **FIND** lists the feeds found; **ADD** beside one adds it. The tab, and the first look of a pane with no feeds, also has **IMPORT OPML…**, which reads another reader's export chosen in the app's own file dialog (up to 1 MB) and adds its feeds up to the 10-feed limit, saying how many were left out, and (once there are feeds) **EXPORT OPML…**, which saves the pane's feeds as OPML where you choose.
- **PACKS** offers four starter packs: *tech* (English: Hacker News, The GitHub Blog, Ars Technica, The Verge), *テック* (Japanese: Zenn, Qiita, ITmedia NEWS, Publickey, Hatena Bookmark's technology entries), *science* (NASA, Nature, Science) and *dev releases* (the GitHub releases of Electron, Svelte, xterm.js and Node.js). Each is the publisher's own public feed, fetched only once added. **+** adds one; **ADD ALL** adds a pack up to the 10-feed limit.
- **KEYWORDS** holds up to 20 highlight words, lit in headlines in every view, and up to 20 mute words: a headline holding one is hidden (an older one takes its place) and counted as MUTED. Any case; a word that starts or ends with a Latin letter or digit matches only as a whole word, a word in another script anywhere.

Network details:

- Conditional requests (`If-None-Match`, `If-Modified-Since`), so an unchanged feed is not downloaded again. At most two feeds are fetched at once, up to 2 MB each (a larger one is refused, not parsed in part), with the User-Agent named above.
- Several panes listing the same feed share one request; behind another tab or in a minimised window the pane asks for nothing, and closing the last one stops it.
- A feed that fails keeps its last headlines and marks the pane **STALE**. It is retried after 5, 15, 30, then 60 minutes, or later if the server's `Retry-After` says so (up to a day).
- The last headlines per feed are kept in `feeds-cache.json` in the app's data folder, so a restart shows them at once (a feed not checked for 30 days is forgotten; at most 50 feeds are kept), with each headline's summary, picture address, author and categories.
- **FIND** fetches the page once (10 seconds, 2 MB, no cookies, the same User-Agent). A feed is its own answer; from a web page, the RSS and Atom feeds its `<link rel="alternate">` tags name, and `rel="feed"` links, are listed (up to 8); for a page that names none, `/feed`, `/rss.xml`, `/atom.xml`, `/index.xml` and `/feed.xml` on its site are tried one after another, stopping at the first feed, or at the first that does not answer (the site is then said to have stopped answering). `github:` and `youtube:UC…` fetch nothing to find the feed; `youtube:@handle` reads the channel's page for it.
- The page cannot load pictures itself, so the app fetches one only when CARD or the article view shows it, and only one that a watched feed names (its `media:thumbnail`, an image `media:content` or enclosure, Atom's `link rel="enclosure"`, or the first image in the summary): at most 1 MB, JPEG, PNG, WebP or GIF (never SVG), no larger than 8192 px a side and 24 million pixels as its header declares, two at a time; a PNG or JPEG wider than 480 px is shrunk. A picture on this computer or the local network is fetched only for a feed on the same host. Pictures are kept in memory only (the last 60), and one refused (not a picture, too large, on the local network) is not asked for again until the app restarts; one that failed for a passing reason (no answer, a server error) is asked for again after 10 minutes.
- The read marks are kept in `feeds-read.json` in the app's data folder: at most 3000, each forgotten after 120 days.

## Quakes

<p align="center">
  <img src="../screenshots/pane-quakes.jpg" alt="The Quakes pane on its own: recent earthquakes newest first, each with its intensity or magnitude badge, place, time, magnitude and depth">
  <br><sub>Quakes</sub>
</p>

| | |
| --- | --- |
| Where | earth preset (Ctrl+Shift+F3); picker "quakes". One per layout. |
| Reads | The source chosen in *Settings → Alerts*: **Japan** (JMA's earthquake and tsunami lists) or **the world** (the USGS feed and NOAA's tsunami centres) |
| Updates | Every minute while the pane is seen (not behind another tab or in a minimised window) or alerts are on; with neither, nothing is fetched |
| Settings | The source and the alerts, in *Settings → Alerts* (the pane's settings button opens them) |
| Attribution | JMA: 「出典：気象庁ホームページ（URL）を加工して作成」 in the pane. The USGS and NOAA are named. |

**Not an earthquake early warning.** Reports come a minute or more after the shaking, and the pane and the alerts say so.

What it shows:

- Recent earthquakes, newest first. Each row has the place, time, magnitude and depth, and opens the source's page.

  | Source | Badge | Amber from | Red from |
  | --- | --- | --- | --- |
  | Japan (JMA) | Maximum seismic intensity (shindo), including distant earthquakes JMA reports | 3 | 5- |
  | The world (USGS) | Magnitude, 4.5 and up | 5 | 6 |

- A tsunami warning, watch or advisory in effect shows as a strip above the list.
- The pane shows what alerts are set to, and its settings button opens them.
- A new earthquake slides in highlighted in its colour, with the same *↑ n new* pill as the RSS pane when the list is scrolled down.
- While the list is kept current, the world view marks the day's earthquakes at their epicentres, sized by magnitude and coloured like the list; an earthquake from the last hour pulses. With alerts on, the CLUSTER pane shows a QUAKE lamp.

Sources:

| Data | Source | Notes |
| --- | --- | --- |
| Earthquakes, Japan | JMA earthquake list JSON (`/bosai/quake/data/list.json`) | The data JMA's own [earthquake page](https://www.jma.go.jp/bosai/map.html#contents=earthquake_map) loads, about a month of reports. Once a minute, as its `max-age=60` asks, with `If-None-Match`. Used under JMA's [terms of use](https://www.jma.go.jp/jma/kishou/info/coment.html). Not JMA's Earthquake Early Warning. |
| Tsunamis, Japan | JMA tsunami list JSON (`/bosai/tsunami/data/list.json`) and each report it names | Checked with the earthquake list (usually an empty list, a 304 after the first request); a new report's details are fetched once. Warnings, major warnings and advisories count; forecasts and liftings do not. Credited like the earthquakes. |
| Earthquakes, world | [USGS](https://earthquake.usgs.gov/) real-time feed `summary/4.5_day.geojson` | Public domain. Once a minute (its `max-age=60`), conditionally. |
| Tsunamis, world | [NOAA Tsunami Warning Centers](https://www.tsunami.gov/): Pacific (`PHEBAtom.xml`) and National (`PAAQAtom.xml`) Atom feeds | Public domain. Each holds the centre's latest bulletin; warnings, watches, advisories and threat messages count, information statements do not. Checked with the USGS feed, conditionally. |

- A failed earthquake list keeps the last one, marks the pane **STALE**, and is retried after 1, 2, 5, then 10 minutes. A failed tsunami check keeps the last tsunami state and is tried again on the next minute.

## Earthquake and tsunami alerts

| | |
| --- | --- |
| Where | *Settings → Alerts* (`quakes` in `settings.json`) |
| Default | **Off** |
| Reads | The same sources as the Quakes pane, checked every minute while alerts are on, with or without a Quakes pane |
| Attribution | Every banner and card names its source: *Source: JMA*, *Source: USGS* or *Source: NOAA Tsunami Warning Centers* (in Japanese, 出典：気象庁, 出典：USGS, 出典：NOAA 津波警報センター) |

Settings:

| Setting | Choices | Default |
| --- | --- | --- |
| source | automatic (Japan when the system time zone is Tokyo or the locale is ja-JP, the world otherwise), Japan · Japan Meteorological Agency, world · USGS, tsunamis from NOAA | automatic |
| alerts | on, off | off |
| earthquakes at a maximum intensity of (Japan) | 1, 2, 3, 4, 5-, 5+, 6-, 6+, 7 | 5- (5弱) |
| earthquakes of magnitude (world) | 4.5, 5, 5.5, 6, 6.5, 7, 7.5 | 6.0 |
| tsunami warnings, watches and advisories | on, off | on |
| system notification when elecdex is not in front | on, off | on |
| alert sound (with interface sounds on) | on, off | on |

What happens when they are on:

- **Earthquakes:** one at or above the chosen intensity or magnitude shows a banner at the top of the screen with the place, intensity or magnitude and depth, updated as later reports arrive. A severe one (intensity 5- or more, or magnitude 6 or more) stays until closed; a weaker one goes after a minute. Each banner says *not an earthquake early warning*.
- **Tsunamis:** a warning, watch or advisory - JMA's 大津波警報・津波警報・津波注意報 for Japan, NOAA's Pacific and National Tsunami Warning Centers for the world - shows a card with its level, the areas with expected arrival and height, and the issuer's headline. Closing it folds it into a small tab while it is in effect; when it is lifted, the card says so. A raised level is announced again. **The card tells you to follow local authorities** (in Japanese: 避難の判断は自治体・気象庁の情報に従ってください). The tsunami alerts can be turned off.
- An alert sound plays (with interface sounds on), and a system notification appears when elecdex is not in front; both can be turned off.
- Each earthquake is announced once, and only while recent (30 minutes for Japan, an hour for the world), so starting the app later does not announce old news. What was announced is kept in `quake-alerts.json` in the app's data folder, so a restart does not announce it again.

## Design documents

In Japanese:

- [architecture.md](../architecture.md): §5.10 Orbit, and §11 for the network rules
- [weather-providers.md](../weather-providers.md): the weather providers, their terms, and how each is asked
- [decisions.md](../decisions.md): decisions with reasons and measured numbers
- [Network access and data sources](data-sources.md)
