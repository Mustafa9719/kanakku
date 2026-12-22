# Kanakku

A money tracker that works offline and syncs between devices. "Kanakku" is Tamil for accounts.

- Installable web app (PWA) for Android, laptop and mobile browsers
- Offline first: every change is saved on the device, then synced
- PostgreSQL on Supabase, with row level security for two people
- Imports Money Manager backups (.mmbak, a SQLite file) in the browser
- Looks 12 months ahead: planned costs, and "Can I afford it?"
- No build step: plain JavaScript modules

## How it fits together

| Part | File |
| --- | --- |
| Calculations | `js/logic.js` |
| Device database (IndexedDB) | `js/store.js` |
| Sync: send, fetch, newest edit wins | `js/sync.js` |
| Import pipeline: extract, transform, plan | `js/importer.js` |
| Screens and forms | `js/screens.js`, `js/forms.js`, `js/ui.js` |
| Offline copy of the app | `sw.js` |
| Database tables, privacy rules, report views | `supabase/schema.sql` |

## Change the app

1. `npm install`, then `npm start`, and open http://localhost:4173
2. After any change, raise `VERSION` in `sw.js` by one, or devices keep the old copy.
3. `npx playwright install chromium` once, then `npm test`.

Setup: see `SETUP.md`. Never commit real entries, backups or a personal setup file.

Libraries in `vendor/`: Preact, htm, Dexie, supabase-js, sql.js. Icons: Lucide. Font: Anek Latin (Ek Type, OFL).
