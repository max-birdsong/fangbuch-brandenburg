# Hosting plan for the pilot (launch 1 May)

Decision: **one container on Sliplane** (Berlin company, servers in Germany). The container holds
everything: the app, sign-in by email code, the database (one SQLite file) and the nightly
encrypted backups. No Supabase or other backend service: the testing-phase setup on the free
Supabase tier was replaced, so nothing from it carries over. No app stores: the app is a website
that anglers add to their home screen.

Why this set-up: as few moving parts as possible, so it does not depend on one person who knows
servers. Sliplane keeps the server patched and restarts the service by itself. Everything is
described in this repository (`Dockerfile`, `server/`), so the app can move to any host that runs
a container with a disk.

How to set it up, back it up and restore it: **[operations.md](operations.md)**.

## What to rent

| Item | Example | Cost (check current prices) |
|---|---|---|
| Sliplane server in Germany, Base (2 vCPU, 2 GB) | sliplane.io | €17.80 per month plus VAT (Starter, 1 GB: €9) |
| Volume for the database | Sliplane, included disk | 20 GB included with the server |
| Off-site copy of the nightly backups | Sliplane Object Storage (Germany), or other S3 storage in Germany | a few euros per month |
| Web address (**open question**) | own domain (e.g. `captura-oder.de` or `.eu`, check availability), a subdomain of the IfB site, or of a project website | own domain about €10 to €20 per year; subdomains free |
| Email sending (sign-in codes) | IfB mail server, or Brevo free plan (300 emails/day) | free |
| Backup alerts | healthchecks.io | free |

Sign Sliplane's data processing agreement (in the dashboard) and add it to IfB's records for the
data protection officer, same for the email sender and backup storage if not IfB's own. Renting
from Sliplane goes through IfB's procurement request.

## For the data protection officer

- Data is stored on Sliplane servers in Germany; backups are encrypted (AES-256) before they leave
  the server; the off-site copy is also in Germany.
- No GPS coordinates are stored. Email addresses are only used for sign-in and, if the angler
  opted in, study information. Research exports contain pseudonymous ids only.
- Anglers can delete their account in the app (everything is deleted at once). Accounts unused for
  `RETENTION_YEARS` are deleted automatically every night; their fishing data is kept anonymously.
- The privacy text in the app (`src/i18n.ts`, marked as draft) does not yet name the hosting
  provider; add Sliplane once confirmed.

## Still to decide

- Retention period (data protection officer): `RETENTION_YEARS` on the server and in `src/config.ts`.
- Web address.
- Who besides Max gets access to the accounts (see "Accounts IfB must own" in operations.md).

## Timeline to 1 May

| When | What | Who |
|---|---|---|
| December | Pick the name and the web address (own domain, IfB or project site); order the server; ask Julia for the Interreg logo files | Team, Hendrik, Julia |
| December | Privacy text and retention period to the data protection officer (Erik) | Max |
| January | Sliplane set up (operations.md), mail sender working, backups and restore test passing, app running at the new address | Max, Hendrik |
| January | Polish texts checked by a native speaker (Ania); species list and size limits checked by a fish biologist | Ania, Thilo |
| February | Internal test with IfB staff and 5 to 10 friendly anglers on both sides of the Oder | Team |
| March | Fixes from the test; recruitment material (flyer with QR code) in German and Polish; Polish partners (UPWr, PZW) lined up | Team, Julia, Krzysztof |
| April | Final check, backups tested, recruitment starts | Team |
| 1 May | Launch | |
