# My Rhythm

A private mood and cycle journal that installs to an iPhone Home Screen.

- Log mood check-ins, bleeding, sleep, energy, stress, symptoms, daily events and what you took.
- The Insights screen compares your own days and reports which things move with your mood.
- Entries are stored on the device only. Nothing is sent to any server. Backups are files you save yourself.

## Install on iPhone

Open the site in Safari, tap Share, then Add to Home Screen. Open it from the new icon from then on.

## Files

| File | What it does |
|---|---|
| `index.html`, `styles.css` | The page and how it looks |
| `js/app.js` | Screens and buttons |
| `js/store.js` | Saving on the device; the default lists of feelings, symptoms and so on |
| `js/insights.js` | The comparisons behind the Insights screen |
| `js/charts.js` | Chart drawing |
| `js/health.js` | Reads the health file made by a Shortcut (Apple Watch data) |
| `js/sample.js` | Invented sample data for trying Insights |
| `sw.js` | Offline support |

There is no build step. Edit a file, push, and the app picks the change up the next time it opens with a connection.

## Second copy

`second/` is a separate, frozen copy of the app served at `/second/`. Changes to the main app do not reach it. To update it, copy the main files into it again, keeping the two names at the top of `second/js/store.js` and the cache name in `second/sw.js`.
