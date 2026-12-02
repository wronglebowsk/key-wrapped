# Key Wrapped

Turn a **SEPTA Key** trip history into a Spotify-Wrapped-style year in review: total rides,
the route you leaned on, the stop you call home, late-night taps, a calendar heatmap, a
transit persona, and a downloadable poster.

Live: <https://wronglebowsk.github.io/key-wrapped/>

It is a **static site**. No backend, no accounts, no analytics, no uploads. You paste your own
trip history; the browser does the rest.

> Unofficial project. Not affiliated with SEPTA. “SEPTA” and “SEPTA Key” are SEPTA trademarks.

## Why there is no login form

SEPTA Key’s trip history lives behind the rider’s own login at <https://www.septakey.org>. Asking
strangers to type their SEPTA username and password into an unofficial site is a bad idea, and
storing those credentials even for one request is worse. So Key Wrapped never sees them.

The flow instead:

1. You sign in at septakey.org yourself and open **Trip History**.
2. You copy the list (or click the bookmarklet on that page, which copies the page text).
3. You paste it into Key Wrapped.
4. Everything is parsed and rendered locally. The parsed trips stay in this browser’s
   `localStorage` until you hit **Clear**.

## Run it

No dependencies. Node 20+ for the unit tests; Node 22+ for the headless-Chrome smoke/poster
tools; any static file server for the app.

```bash
cd septa-wrapped
npm test          # parser + stats unit tests
npm run serve     # python3 -m http.server 8099
# open http://localhost:8099
```

Try the demo without any data: <http://localhost:8099/?demo=1>.

Deploy anywhere that serves files — GitHub Pages, Cloudflare Pages, Netlify, or your own box:

```bash
tailscale serve --bg 8099        # private to your tailnet
```

For a public release, build a clean folder and a userscript pointing at your site:

```bash
APP_URL=https://your-site.example/ npm run build
# deploy dist/
```

See [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md) for hosting, userscript install, extension
options, and the privacy/legal checklist.

## What it parses

| Input | Notes |
|---|---|
| Pasted text | The common case. Handles tab-separated rows **and** the one-field-per-line stream you get when copying the div-based trip grid. |
| HTML | Saved page or copied page source. Tables are read as rows; otherwise the body text goes through the text parser. |
| JSON | An array of trips, or `{trips: [...]}`. Several key spellings accepted (`entryDate`, `entry_date`, `timestamp`, `amount`, `routeVehicle`, …). |

Dates: `MM/DD/YYYY hh:mm AM`, `M/D/YY`, ISO, `Nov 22, 2026 12:47 PM`, and `Today 6:55 AM` /
`Yesterday 6:12 PM`. Relative labels are anchored to the day you import, so import the copy the same
day for exact dates. Fares: `$2.90`, `$0.00`, `2.9`. Rows that appear twice (collapsed + expanded)
are deduped. Unknown lines are ignored, so surrounding page chrome is fine.

`Route/Vehicle #` values are split into route and vehicle: `L1/-` becomes **Market-Frankford Line**,
`B1/-` becomes **Broad Street Line**, and `T2/9045` becomes **Baltimore Avenue Line** (the 2025 SEPTA
Metro names). Bus route numbers stay as numbers; Regional Rail line names like `Paoli/Thorndale` are
left alone.

The parser has a regression fixture modeled on the live 12-row shape
(`test/fixtures/trip-history-2026.tsv`, station names synthetic) covering `Today`, `Yesterday`,
`Nov 22, 2026`, $0.00 transfers, and L1/B1/T# route codes.

Rows missing a date are skipped; exact duplicates
(same date, time, stop, route, mode, fare) are collapsed so expanded/collapsed copies don’t
double-count. Importing again **merges** into what is already loaded, deduping overlaps — handy
for month-at-a-time exports. “Try sample data” replaces instead; **Clear** wipes the local copy.

The parser is deliberately forgiving because SEPTA’s grid markup has changed over the years.
`js/parse.js` holds all the heuristics; if a real page defeats it, that file is the only place
to touch.

## Data model

See [`data/schema.md`](data/schema.md). In short:

```js
{
  date: "2026-03-14",      // local date, ISO
  time: "23:41",            // local time, 24h, or null if the page omits it
  stop: "15th St Station",  // boarding stop
  fare: 2.5,                // USD
  mode: "Subway",           // Bus | Subway | Trolley | Regional Rail | NHSL | Other
  fareType: "Travel Wallet",
  route: "MFL",
  exitStop: null,           // populated for Regional Rail when present
  exitDate: null,
  exitTime: null
}
```

## What the wrapped shows

- total rides, days ridden, spend, average fare, transfer count
- top routes and top boarding stops
- mode mix
- latest tap, earliest tap, night-owl share, busiest weekday/hour
- longest streak of consecutive riding days
- a 365-cell calendar heatmap
- a persona chosen from the rider’s actual patterns
- a 1080×1920 poster PNG, drawn on a canvas in the browser

Only derived facts are shown. There is no mileage claim: for bus, subway, and trolley the Key
history records the tap-in, not the destination, so distance would be a guess. Regional Rail
tap-out data is captured in the model and is the basis for a future distance card.

## Layout

```
index.html            app shell: import screen + story
css/app.css
js/app.js             UI, story cards, heatmap, poster
js/parse.js           text / HTML / JSON → normalized trips
js/stats.js           aggregates and persona
js/sample.js          deterministic demo data
test/                 node:test suites
data/schema.md
```

## Roadmap

1. **Full-year live capture.** The row shape is now pinned to a real 12-row slice; next is a
   full-year capture to confirm how the Filters range, pagination, and any virtualized rows behave
   when the whole year is loaded.
2. **Distance + map.** Use GTFS stop coordinates and route shapes. Regional Rail has tap-out,
   so it can be exact; other modes can stay labelled as estimates or be left out.
3. **Route bingo.** “Lines you haven’t ridden yet,” built from the GTFS route list.
4. **Multi-export merge.** SEPTA keeps roughly 12 months; merge month-by-month exports without
   duplicate rows (already deduped on date/time/stop/route/fare).
5. **Share variants.** 1:1 and 9:16 posters, plus an Open Graph preview for a public deployment.
6. **iOS capture.** A Shortcut that grabs the Trip History page text and opens the app with it.

## Known limits

- SEPTA Key’s Trip History currently exposes roughly the last three months (its date filter offers
  All, Today, Yesterday, Last 7 days, Last 30 days, Last 3 months). Import quarterly and merge, or
  accept the shorter window. The app shows the actual covered date range.
- `Today` / `Yesterday` are resolved at import time. If you import a copy made on a different day,
  those two rows land on the import date.
- Most modes record only the tap-in, not the destination, so Key Wrapped does not claim mileage.
  Regional Rail tap-out data is captured when present.
- The `T1`–`T5` route codes are mapped to the 2025 SEPTA Metro trolley line names; bus and rail
  route strings are left as printed.

## Privacy notes

- No network requests at runtime; fonts are system fonts.
- `localStorage` key: `keywrapped.trips.v1`. The Clear button removes it.
- The bookmarklet runs on septakey.org in your own session and only reads `document.body.innerText`.
  It never transmits anything; it puts the text on your clipboard.
