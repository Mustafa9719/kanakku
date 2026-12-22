# Kanakku

A money tracker that works offline and syncs between devices. "Kanakku" is Tamil for accounts.

- Installable web app (PWA) for Android, laptop and mobile browsers
- Offline first: every change is saved on the device, then synced
- PostgreSQL on Supabase, with row level security for two people
- Imports Money Manager backups (.mmbak, a SQLite file) in the browser
- Works out balances and monthly totals twice, in JavaScript and in SQL views, and tests that both agree
- Looks 12 months ahead: planned costs, and "Can I afford it?"
- No build step: plain JavaScript modules

## How it fits together

| Part | File |
| --- | --- |
| Calculations: balances, months, bills, forecast | `js/logic.js` |
| Analysis: usual spending, findings, 2,000 possible years drawn from your own days | `js/analysis.js` |
| Investing: a plan replayed through every past period | `js/invest.js`, with prices in `js/history.js` |
| Price history pipeline (Python: extract, check, transform, load) | `tools/history/build.py` |
| Answers shared by the screens, worked out once and kept | `js/data.js` |
| Device database (IndexedDB) | `js/store.js` |
| Sync: send, fetch, newest edit wins | `js/sync.js` |
| Import pipeline: extract, transform, plan | `js/importer.js` |
| Screens and forms | `js/screens.js`, `js/insights.js`, `js/charts.js`, `js/forms.js`, `js/ui.js` |
| Offline copy of the app | `sw.js` |
| Database tables, privacy rules, report views | `supabase/schema.sql` |

## Why two people on many devices is safe

- Every row belongs to one person. Row level security lets the other member read it only while it is marked shared, and never change it.
- Ids are made on the device, so two devices never create the same row, and sending something twice changes nothing.
- When the same row is edited in two places, the newest edit wins. The database decides (trigger `keep_newest`), so the order of arrival does not matter. The losing version is kept in `entry_history`.
- Downloads continue after the last row seen (keyset paging), so rows that change meanwhile are never skipped.
- A row the database refuses is set aside and shown in More > Sync. It never blocks the others.
- Open devices ask one small question (`sync_state()`) every 15 seconds and download only when something changed.

`tests/app.spec.js` proves this with random storms: four devices, two people, lost replies, dropped connections and wrong clocks, against the real `schema.sql`. At the end every device must equal the database.

`node tests/calc.test.mjs` checks the calculations behind the Future and Invest pages.

The Future page keeps two kinds of money apart: free money, and a reserve (deposits you can break, and an emergency fund). It also marks its own work: for each past month it guesses the spending from what was known before, and shows whether it was right.

## Change the app

1. `npm install`, then `npm start`, and open http://localhost:4173
2. After any change, raise `VERSION` in `sw.js` by one, or devices keep the old copy.
3. `npx playwright install chromium` once, then `npm test`.

Setup: see `SETUP.md`. Never commit real entries, backups or a personal setup file.

Libraries in `vendor/`: Preact, htm, Dexie, supabase-js, sql.js. Icons: Lucide. Font: Anek Latin (Ek Type, OFL).
