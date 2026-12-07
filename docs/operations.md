# Running ScienceAngler: operations guide

For whoever looks after the ScienceAngler server, now or later. No prior knowledge of the project is
assumed. If you only have five minutes, read **"If something is wrong"** and **"Restore a backup"**.

## What runs where

Everything is **one container on one Sliplane server** (German company, data centre in Germany),
built from this repository's `Dockerfile`:

- the app anglers open (a website they add to their home screen, no app stores),
- sign-in with a code or link by email,
- the database: **one file**, `/data/captura.db`, on a Sliplane volume,
- a job every night at 02:30 that deletes long-inactive accounts and makes an encrypted backup,
  and every Sunday checks that the backup can be restored.

There is nothing else: no separate database server, no third-party sign-in service. The code is
plain Node.js in `server/` (about 1,200 lines, commented), with one outside package (`nodemailer`).

## Accounts IfB must own

Register everything to an **IfB email address that more than one person can read** (a shared
team inbox), never a personal address. Keep the logins in IfB's password manager.

| Account | Used for | Notes |
|---|---|---|
| GitHub organisation (IfB) | The code | Move the repository from the personal account before launch |
| Sliplane | The server | Sign the data processing agreement in the dashboard; file it with the data protection officer |
| Email sender (SMTP) | Sign-in codes | IfB mail server, or a provider with an EU data processing agreement |
| Off-site storage (S3) | Second copy of the backups | In Germany; Sliplane Object Storage is the simplest |
| healthchecks.io | Email if the nightly backup fails | Free plan |
| Domain | The web address | Open question, see `docs/hosting.md` |

## Settings and secrets

All settings are environment variables of the Sliplane service. `deploy/.env.example` lists every
one with an explanation. The secrets are:

- `BACKUP_PASSPHRASE`: encrypts the backups. **Without it the backups cannot be opened.** Keep it in
  the password manager, and a second copy somewhere else (e.g. sealed envelope with IT).
- `SMTP_PASS`, `OFFSITE_S3_SECRET_KEY`: logins for the email sender and the backup storage. Can be
  reset at the provider if lost.

The server refuses to start in production if a required setting is missing, and says which one in
the log.

## First-time setup on Sliplane

About one hour.

1. **Server:** create a server in **Germany**. **Base** (2 vCPU, 2 GB) is plenty; Starter (1 GB)
   also works for the pilot.
2. **Service:** new service from this GitHub repository (Sliplane needs access to it), Dockerfile
   `Dockerfile`, **public**, port **8080**, health check path `/healthz`.
3. **Volume:** attach a volume at **`/data`**. This is where the database and the local backups live.
4. **Environment variables:** everything from `deploy/.env.example`, with real values. At least
   `APP_URL` (https://...), the `SMTP_` lines, `BACKUP_PASSPHRASE`, `ADMIN_EMAILS`.
5. **Domain:** add the domain to the service and set the DNS record Sliplane asks for. HTTPS is
   automatic.
6. **Check:** open the app, sign up with your IfB email, log a test fishing day, then open
   Profil > Auswertung and see it there (you are an admin if your email is in `ADMIN_EMAILS`).
7. **Backups:** in the service's console run `node server/cli.mjs backup`, then
   `node server/cli.mjs restore-test`. Check the file arrived in the off-site storage.
8. **Monitoring:** create a check at healthchecks.io (period 1 day, grace 2 hours), alerts to the
   shared IfB inbox, and put its ping URL in `HEALTHCHECK_URL`.
9. **Storage clean-up:** on the off-site bucket, add a lifecycle rule that deletes files older than
   30 days.

## Day to day

Nothing. Sliplane restarts the service if it crashes, renews HTTPS and keeps the server patched.
Every night the server deletes accounts unused for `RETENTION_YEARS` (keeping their fishing data
anonymously), makes a backup, copies it off-site, and reports to healthchecks.io.

**Once a month (5 minutes):** healthchecks.io all green? Sliplane: disk on the volume not near full?

## Changing the app

Merge to `main` and Sliplane rebuilds and redeploys. GitHub runs the tests and builds the
container on every pull request first; the container build itself also runs the tests, so a
change that breaks them never goes live.

**Database changes:** add a new entry at the end of `MIGRATIONS` in `server/db.mjs`. It runs once,
automatically, on the next start. Never change an entry that has already run on the server.
Take a backup (`node server/cli.mjs backup`) before deploying a database change.

## Maintenance commands

In Sliplane, open the service > Console, then:

```
node server/cli.mjs counts          # how many accounts, fishing days, catches
node server/cli.mjs backup          # backup now
node server/cli.mjs list            # backups on the server
node server/cli.mjs restore-test    # check the newest backup opens
node server/cli.mjs restore latest  # put the newest backup back (see below)
```

## Backups

- **What:** the whole database (accounts, emails, all entries), compressed and encrypted
  (AES-256) with `BACKUP_PASSPHRASE`.
- **Where:** 14 days on the volume (`/data/backups`), and a copy in the off-site storage.
- **Checked:** every Sunday the newest backup is opened and compared with the live data. A failure
  sends an email via healthchecks.io.

### Restore a backup

Only if data was lost or damaged. This **replaces** all live data with the backup.

1. Sliplane > the service > Console.
2. `node server/cli.mjs list` to see the backups (newest last).
3. `node server/cli.mjs restore latest` (or `restore captura-2027-05-03_0230.capbak`), type `RESTORE`.
   A file name that is not on the server is fetched from the off-site storage.
4. Open the app and check. Phones stay signed in.

Entries that reached the server after the backup was made are missing afterwards. They are still on
the anglers' phones, but the app does not send them again by itself. At most one day is lost.

**If the server or volume is gone:** set up a new one ("First-time setup") with the same settings
from the password manager, then `node server/cli.mjs restore <file name of the newest off-site copy>`.

**Opening a backup on your own computer** (e.g. to look at the data in R or DB Browser for SQLite):
with this repository and Node.js installed, run
`BACKUP_PASSPHRASE=... node -e "import('./server/backup.mjs').then(b => b.unpack(process.argv[1], process.env.BACKUP_PASSPHRASE, 'captura.db'))" captura-....capbak`.
The result is a normal SQLite file. It contains email addresses: treat it as personal data.

## Updating Node.js

The container uses Node.js 24 (`Dockerfile`, two `FROM` lines). When a new long-term version comes
out (every October), change both lines, run `npm test` locally, merge.

## Test on your own computer

```bash
npm install && cp .env.example .env
npm run build && npm run server        # http://localhost:8787, sign-in codes appear in the window
npm test                               # all server tests
```

To test the container itself (needs Docker): `cp deploy/.env.example deploy/.env`, then
`docker compose -f deploy/docker-compose.yml up --build`.

## If something is wrong

| Symptom | Look at | Usual cause |
|---|---|---|
| App does not load | Sliplane: deploy log, service log | A deploy failed: see the build log, fix, push again |
| Service keeps restarting | Service log, first lines | A setting is missing ("ScienceAngler cannot start: ...") |
| No sign-in email arrives | Service log | SMTP settings wrong, or the email landed in spam |
| "Please wait a minute" when signing in | | Normal if someone asks twice within a minute |
| "Lots of people are signing up" | | Raise `EMAIL_RATE_LIMIT_PER_HOUR` (and check the email provider's limit) |
| Entries not syncing ("not backed up yet") | Service log | Server down, or volume full |
| healthchecks.io alert | Service log around 02:30 | Off-site storage login, volume full, or passphrase changed |
| Researcher sees only own data | `ADMIN_EMAILS` | Their email is missing there, or spelled differently from the one they signed up with |

## Handing over

Before leaving the project, go through this with the next person:

- [ ] They can log in to GitHub (IfB organisation), Sliplane, the email sender, off-site storage
      and healthchecks.io with IfB accounts
- [ ] They know where `BACKUP_PASSPHRASE` and the other secrets are kept
- [ ] They have run the app and `npm test` on their own computer once
- [ ] Together, run `backup` and `restore-test` on the live server
- [ ] healthchecks.io alerts go to an inbox they read
