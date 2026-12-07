# CatchCounter (working name)

CatchCounter is a catch log app (Fangbuch / Dziennik połowów) for recreational anglers in Brandenburg and western Poland, built for the Institut für Binnenfischerei e.V. (IfB) Potsdam-Sacrow. Anglers get a personal logbook (fishing days, catches, own stats); IfB gets effort and catch data for research, including days without a catch.

"CatchCounter" is a working name, shown with "Fangbuch für Referenzangler:innen", "Reference Angler Logbook" or "Dziennik wędkarzy referencyjnych" underneath depending on the language: participants are reference anglers in a citizen science study. The repository and web address still say `fangbuch-brandenburg`; renaming the repository would change the app's address for everyone who installed it.

Status: **proof of concept / pilot**. Licensed to IfB, all rights reserved.

## What it does

- Installable web app (PWA): works on any phone from the browser, can be added to the home screen, **works offline** at the water and syncs later.
- Sign-up with email (sign-in link or code, no password) before the first entry; the same step restores the log on a new phone. No app stores: anglers add the website to their home screen (the app explains how).
- At sign-up anglers choose what they want to be emailed about (study results, invitations to further IfB studies). Admins download the opt-in list from the dashboard.
- One-time profile: years fishing, home postcode (no address), club membership and club name, Fischereischein, licenses.
- One form per fishing day, filled in at the water or afterwards: water body, date and from–to time, method / shore or boat / target species, the catch, satisfaction 1 to 5. No catch = leave the catch list empty. Tapping a past day opens the same form to edit it.
- Catch: each fish is entered on its own (species, length in cm or "not measured", released or kept). Many small fish of one species (bait fish, small whitefish) can be entered at once as a number, without length.
- Optional baseline survey (age, avidity, centrality/attraction, motivations, catch orientation, Oder questions), offered after the first fishing day. Answers save as you go and can be resumed.
- Water picker: nearest water via GPS (computed on the phone, coordinates are never stored), recently visited, search, by region, or free text.
- German, English and Polish (Polish texts are a draft, to be checked by a native speaker). Polish phones start in Polish. Polish anglers see the PZW permit types first, and the border rivers as Odra / Nysa Łużycka.
- Personal dashboard ("Statistik"): season numbers, personal records per species, fish per hour by month, by water and by time of day, totals for all participants (only shown from 5 anglers on) and what was caught recently.
- Realistic size limits per species (`SPECIES_MAX_CM` in `src/data/catalog.ts`): unusually large fish need a second tap, impossible sizes are refused.
- Anglers can download their own data (CSV) and delete their account with all data (everything is deleted). Accounts unused for `RETENTION_YEARS` (server setting, placeholder 3) are deleted automatically every night; their fishing data is kept only in anonymous archive tables.
- Interreg funding line on the start screen and in the profile; the official logo file goes in `public/logos/`.

## How it is built

- **The app** (`src/`): React, installable web app (PWA). Works offline: everything is saved on the phone first (IndexedDB) and uploaded in the background.
- **The server** (`server/`): one small Node.js program, no framework. It serves the app, sends sign-in codes by email, stores the data, computes the shared numbers, and makes the nightly encrypted backups. The database is a single SQLite file (built into Node.js). Its only outside package is `nodemailer` (sending email).
- **Hosting**: one container on Sliplane (Germany). See [docs/operations.md](docs/operations.md).

## Run it locally

Requires Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env
npm run build && npm run server     # app + server at http://localhost:8787
```

Without `SMTP_HOST` the sign-in emails (with the code) are printed in the server window. While changing the app, run `npm run server` in one window and `npm run dev` in another (the dev app forwards `/api` to the server).

`npm test` runs the server tests (sign-in, saving, access rules, stats, admin exports, deletion, backups and restore).

## Getting the data out

Admins (email addresses in `ADMIN_EMAILS` on the server) open the dashboard in the app: Profile > Auswertung (`#/admin`). It shows key figures and charts for all anglers and offers downloads (semicolon CSV, `read_csv2` in R):

- **Alle Angeltage**: one row per fishing day, with hours fished, number of fish, and the angler's profile.
- **Alle Fänge**: one row per catch entry.
- **Umfrage (lang)**: survey answers, one row per angler and item. Pivot to wide in R, e.g. `tidyr::pivot_wider(names_from = item, values_from = value)`.
- **Kontaktliste (Opt-ins)**: email addresses of anglers who agreed to be contacted, and what about.

The research files include the anonymously archived data of accounts deleted for inactivity (`source` = `archived`). Anglers appear only as a pseudonymous `person_id`; email addresses are never in them.

Everyone else who opens the dashboard sees only their own data on that phone, so the page is safe to open.

## Survey

Questions live in `src/data/survey.ts`, one plain file with DE/EN wording, scale definitions and literature references. Edit wording there; give an item a new `id` and bump `version` if you change what it measures.

The item wordings are reconstructed from the cited scales and the German versions are drafts. **Check them against the original publications before fielding.**

Export: "Umfrage (lang)" in the dashboard (one row per angler and item).

Scale answers are stored 1 to 5 as answered; items marked `reverse` in the survey file still need reverse-coding in analysis.

## Water bodies

`public/waters.json` is built from OpenStreetMap by the "Import waters from OpenStreetMap" GitHub Action (or locally with `npm run import:waters`). It covers:

- **Brandenburg:** lakes >= 5 ha with shorelines, rivers and canals in ~10 km sections named after the nearest town, grouped by Landkreis. Border rivers (Oder, Neiße) are clipped to the Brandenburg side.
- **Poland, Lubuskie and Zachodniopomorskie:** the same, grouped by powiat ("Powiat gryfiński (PL)"). Polish waters keep their Polish name; a German name from OSM goes into `alt` and is searchable. Ids start with `pl-`, and `cc` is `PL`. The Oder and Neiße are added only where they run entirely through Poland.

```bash
npm run import:waters                          # lakes >= 5 ha
npm run import:waters -- --min-ha=2 --section-km=8
npm run import:waters -- --no-pl               # Brandenburg only
```

This calls the public Overpass API and takes a few minutes. Review the result before release. IfB's own spatial units (e.g. Oder sections by river km or lease areas) can replace the automatic sectioning later; the app only needs `id`, `name`, `type`, `region`, `lat`, `lon` and optionally `geom` per water.

## Deploy

**The real app:** one container on Sliplane, see [docs/operations.md](docs/operations.md). Merging to `main` redeploys it.

**Demo on Sliplane (free for 48 hours, sign-in without email):** see [docs/demo-on-sliplane.md](docs/demo-on-sliplane.md).

**Public demo (no server, no real data):** `.github/workflows/deploy.yml` publishes a build with `VITE_DEMO=1` to GitHub Pages on every push to `main`. Data stays in the visitor's browser.

The app must be served over HTTPS for GPS and offline mode.

## Project layout

```
src/
  main.tsx            routes and app start (also handles the sign-in link)
  i18n.ts             all texts (DE/EN/PL), privacy draft
  data/catalog.ts     species, methods, licenses (codes stored in the database)
  lib/db.ts           local offline database on the phone (IndexedDB)
  lib/api.ts          talking to the server, session on the phone
  lib/sync.ts         background upload / download
  lib/auth.ts         sign-in with email code or link
  lib/waters.ts       water list, nearest-water matching, search
  screens/            one file per screen
server/
  index.mjs           starts the server and the nightly jobs
  app.mjs             web server and the list of API routes
  auth.mjs            sign-in codes, links, sessions, rate limits
  data.mjs            saving, stats for anglers, admin data and exports, automatic deletion
  db.mjs              database structure (migrations)
  backup.mjs          encrypted backups, restore, restore test, off-site copy
  jobs.mjs            nightly jobs and monitoring
  mail.mjs            sign-in email (DE/PL/EN)
  cli.mjs             maintenance commands (backup, restore, ...)
  test/               tests (npm test)
Dockerfile            the container that runs on Sliplane
deploy/               settings template and a compose file for testing the container locally
docs/                 hosting plan, operations guide
scripts/              water import (OSM), starter list, icon generation
```

## Open questions for IfB

- Review species list, methods and license types (`src/data/catalog.ts`).
- Check survey item wording against the original scales (`src/data/survey.ts`).
- Minimum age and consent for under-16s (DSB).
- Spatial units for the Oder and other large rivers.
- Hosting: one container on Sliplane (Germany), see [docs/hosting.md](docs/hosting.md) (plan and timeline to the 1 May launch) and [docs/operations.md](docs/operations.md) (setup, backups, restore, handover).
- Retention period for automatic deletion (data protection officer).
