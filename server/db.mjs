// The database: one SQLite file (DATA_DIR/captura.db), using the SQLite built into Node.js.
//
// Changing the structure: never edit a migration that has already run on the server. Add a new
// entry at the END of MIGRATIONS; it runs once, automatically, on the next start. The number of
// migrations already applied is stored in the file itself (PRAGMA user_version).
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = [
  // 1: first version
  `
  create table users (
    id              text primary key,             -- random UUID, the pseudonymous id in all exports
    email           text not null unique,         -- always stored in lower case
    created_at      text not null,
    last_sign_in_at text,
    last_seen_at    text                          -- updated at most once a day while the app is used
  );

  -- Sign-in requests: one row per "send me a code". Codes and link tokens are stored hashed.
  create table login_requests (
    id            text primary key,
    email         text not null,
    code_hash     text not null,
    link_hash     text not null,
    claim_hash    text not null,                  -- lets the phone that asked pick up the session after the link was used elsewhere
    created_at    text not null,
    expires_at    text not null,
    attempts      integer not null default 0,
    confirmed_at  text,                           -- code entered or link tapped: request is used up
    claimed_at    text                            -- session picked up by the phone that asked
  );
  create index login_requests_email_idx on login_requests (email, created_at);

  -- Signed-in devices. The token itself only lives on the phone; here only its hash.
  create table sessions (
    token_hash    text primary key,
    user_id       text not null references users (id) on delete cascade,
    created_at    text not null,
    last_used_at  text not null
  );
  create index sessions_user_idx on sessions (user_id);

  create table profiles (
    id                text primary key references users (id) on delete cascade,
    created_at        text not null,
    updated_at        text not null,
    lang              text not null default 'de' check (lang in ('de', 'en', 'pl')),
    years_fishing     integer check (years_fishing between 0 and 90),
    home_country      text check (home_country in ('DE', 'PL', 'other')),
    home_postcode     text check (length(home_postcode) between 2 and 10),
    club_status       text check (club_status in ('active', 'passive', 'none')),
    club_name         text check (length(club_name) <= 200),
    has_fishing_exam  integer check (has_fishing_exam in (0, 1)),
    licenses          text not null default '[]',   -- JSON array of codes (src/data/catalog.ts)
    licenses_other    text check (length(licenses_other) <= 200),
    contact_optins    text not null default '[]',   -- JSON array: what the angler agreed to be emailed about
    consent_version   text not null,
    consent_at        text not null
  );

  -- One row per fishing day, including days without a catch (effort data).
  -- No GPS coordinates are stored: only the chosen water and how it was chosen.
  create table trips (
    id                   text primary key,         -- made on the phone (works offline)
    user_id              text not null references users (id) on delete cascade,
    water_id             text,                     -- id from public/waters.json
    water_name           text not null,
    water_other          text check (length(water_other) <= 200),
    water_choice         text check (water_choice in ('gps', 'recent', 'search', 'manual', 'other')),
    water_gps_distance_m integer,
    logged_live          integer not null default 1 check (logged_live in (0, 1)),
    started_at           text not null,
    ended_at             text,
    method               text,
    platform             text check (platform in ('shore', 'boat', 'wading')),
    targets              text not null default '[]',
    satisfaction         integer check (satisfaction between 1 and 5),
    deleted              integer not null default 0 check (deleted in (0, 1)),
    created_at           text not null,
    updated_at           text not null
  );
  create index trips_user_idx on trips (user_id);
  create index trips_started_idx on trips (started_at);

  create table catches (
    id          text primary key,
    trip_id     text not null references trips (id) on delete cascade,
    user_id     text not null references users (id) on delete cascade,
    species     text not null,
    count       integer not null default 1 check (count between 1 and 999),
    length_cm   real check (length_cm > 0 and length_cm < 400),   -- null = not measured
    kept        integer not null check (kept in (0, 1)),
    caught_at   text,
    deleted     integer not null default 0 check (deleted in (0, 1)),
    created_at  text not null,
    updated_at  text not null
  );
  create index catches_trip_idx on catches (trip_id);
  create index catches_user_idx on catches (user_id);

  -- Optional baseline survey, one row per angler and survey. Answers: JSON {item_id: value}.
  create table survey_responses (
    id              text primary key,
    user_id         text not null references users (id) on delete cascade,
    survey_id       text not null,
    survey_version  integer not null,
    answers         text not null default '{}',
    started_at      text not null,
    completed_at    text,
    created_at      text not null,
    updated_at      text not null,
    unique (user_id, survey_id)
  );

  -- Anonymous archive: fishing data of accounts deleted for inactivity, without any link to the
  -- person (new random archive_id, no email, postcode or club name). When anglers delete their
  -- account themselves, everything is deleted and nothing is archived.
  create table archive_profiles (
    archive_id text primary key, archived_at text not null, lang text, years_fishing integer,
    home_country text, club_status text, has_fishing_exam integer, licenses text
  );
  create table archive_trips (
    id text primary key, archive_id text not null, water_id text, water_name text not null, water_choice text,
    logged_live integer, started_at text not null, ended_at text, method text, platform text,
    targets text, satisfaction integer
  );
  create table archive_catches (
    id text primary key, trip_id text not null, archive_id text not null, species text not null,
    count integer not null, length_cm real, kept integer not null
  );
  create table archive_survey_responses (
    id text primary key, archive_id text not null, survey_id text not null, survey_version integer not null,
    answers text not null, started_at text, completed_at text
  );
  `
];

/** Tables with research data or accounts, in an order that respects foreign keys. Used by restore. */
export const DATA_TABLES = [
  'users', 'sessions', 'profiles', 'trips', 'catches', 'survey_responses',
  'archive_profiles', 'archive_trips', 'archive_catches', 'archive_survey_responses'
];

export function migrate(db) {
  const current = db.prepare('pragma user_version').get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(`Database is newer (version ${current}) than this app (${MIGRATIONS.length}). Deploy the newer app version.`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`pragma user_version = ${v + 1}`);
    });
  }
  return MIGRATIONS.length;
}

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    pragma journal_mode = wal;     -- readers never block the writer
    pragma synchronous = normal;
    pragma foreign_keys = on;
    pragma busy_timeout = 5000;
  `);
  migrate(db);
  return db;
}

/** Runs fn inside a transaction; rolls back if it throws. */
export function tx(db, fn) {
  db.exec('begin immediate');
  try {
    const out = fn();
    db.exec('commit');
    return out;
  } catch (e) {
    db.exec('rollback');
    throw e;
  }
}

export const now = () => new Date().toISOString();
