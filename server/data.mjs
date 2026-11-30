// Anglers' data: upload from the phone (sync), download to a new phone (pull), the shared
// numbers every angler sees (community and water stats), and what admins can read and export.
import { randomUUID } from 'node:crypto';
import { now, tx } from './db.mjs';
import { HttpError } from './auth.mjs';

// ------------------------------------------------------------------ input checks
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (field) => { throw new HttpError(400, 'invalid', `invalid ${field}`); };
const id = (v, f) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : bad(f));
const str = (v, f, max = 200, required = false) => {
  if (v === null || v === undefined || v === '') return required ? bad(f) : null;
  return typeof v === 'string' && v.length <= max ? v : bad(f);
};
const int = (v, f, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : bad(f);
};
const num = (v, f, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > min && n < max ? Math.round(n * 10) / 10 : bad(f);
};
const bool = (v, f, nullable = false) => {
  if ((v === null || v === undefined) && nullable) return null;
  return typeof v === 'boolean' ? (v ? 1 : 0) : bad(f);
};
const date = (v, f, required = false) => {
  if (v === null || v === undefined) return required ? bad(f) : null;
  return typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : bad(f);
};
const oneOf = (v, f, allowed) => (v === null || v === undefined ? null : allowed.includes(v) ? v : bad(f));
const codes = (v, f) => {
  if (v === null || v === undefined) return '[]';
  if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === 'string' && x.length <= 60)) bad(f);
  return JSON.stringify(v);
};
const answers = (v) => {
  if (v === null || v === undefined) return '{}';
  if (typeof v !== 'object' || Array.isArray(v)) bad('answers');
  const s = JSON.stringify(v);
  return s.length <= 20000 ? s : bad('answers');
};

// ------------------------------------------------------------------ rows as the app expects them
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const b = (v) => (v === null || v === undefined ? null : v === 1);
const tripOut = (r) => ({ ...r, logged_live: b(r.logged_live), deleted: b(r.deleted), targets: parse(r.targets, []) });
const catchOut = (r) => ({ ...r, kept: b(r.kept), deleted: b(r.deleted) });
const profileOut = (r) => r && ({ ...r, has_fishing_exam: b(r.has_fishing_exam), licenses: parse(r.licenses, []), contact_optins: parse(r.contact_optins, []) });
const surveyOut = (r) => r && ({ ...r, answers: parse(r.answers, {}) });

export function createData({ db, cfg }) {
  // ---------------------------------------------------------------- upload from the phone
  function sync(user, body) {
    const t = now();
    const uid = user.id;
    return tx(db, () => {
      const p = body.profile;
      if (p) {
        db.prepare(`insert into profiles (id, created_at, updated_at, lang, years_fishing, home_country, home_postcode, club_status,
                      club_name, has_fishing_exam, licenses, licenses_other, contact_optins, consent_version, consent_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    on conflict (id) do update set updated_at = excluded.updated_at, lang = excluded.lang,
                      years_fishing = excluded.years_fishing, home_country = excluded.home_country, home_postcode = excluded.home_postcode,
                      club_status = excluded.club_status, club_name = excluded.club_name, has_fishing_exam = excluded.has_fishing_exam,
                      licenses = excluded.licenses, licenses_other = excluded.licenses_other, contact_optins = excluded.contact_optins,
                      consent_version = excluded.consent_version, consent_at = excluded.consent_at`)
          .run(uid, t, t, oneOf(p.lang ?? 'de', 'lang', ['de', 'en', 'pl']), int(p.years_fishing, 'years_fishing', 0, 90),
            oneOf(p.home_country, 'home_country', ['DE', 'PL', 'other']),
            p.home_postcode ? (/^[0-9A-Za-z -]{2,10}$/.test(p.home_postcode) ? p.home_postcode : bad('home_postcode')) : null,
            oneOf(p.club_status, 'club_status', ['active', 'passive', 'none']), str(p.club_name, 'club_name'),
            bool(p.has_fishing_exam, 'has_fishing_exam', true), codes(p.licenses, 'licenses'), str(p.licenses_other, 'licenses_other'),
            codes(p.contact_optins, 'contact_optins'), str(p.consent_version, 'consent_version', 100, true), date(p.consent_at, 'consent_at', true));
      }

      const upTrip = db.prepare(`insert into trips (id, user_id, water_id, water_name, water_other, water_choice, water_gps_distance_m,
          logged_live, started_at, ended_at, method, platform, targets, satisfaction, deleted, created_at, updated_at)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set water_id = excluded.water_id, water_name = excluded.water_name, water_other = excluded.water_other,
          water_choice = excluded.water_choice, water_gps_distance_m = excluded.water_gps_distance_m, logged_live = excluded.logged_live,
          started_at = excluded.started_at, ended_at = excluded.ended_at, method = excluded.method, platform = excluded.platform,
          targets = excluded.targets, satisfaction = excluded.satisfaction, deleted = excluded.deleted, updated_at = excluded.updated_at
        where trips.user_id = excluded.user_id`);
      for (const r of body.trips ?? []) {
        const res = upTrip.run(id(r.id, 'trip id'), uid, str(r.water_id, 'water_id', 120), str(r.water_name, 'water_name', 300, true),
          str(r.water_other, 'water_other'), oneOf(r.water_choice, 'water_choice', ['gps', 'recent', 'search', 'manual', 'other']),
          int(r.water_gps_distance_m, 'water_gps_distance_m', 0, 1e7), bool(r.logged_live ?? true, 'logged_live'),
          date(r.started_at, 'started_at', true), date(r.ended_at, 'ended_at'), str(r.method, 'method', 60),
          oneOf(r.platform, 'platform', ['shore', 'boat', 'wading']), codes(r.targets, 'targets'),
          int(r.satisfaction, 'satisfaction', 1, 5), bool(r.deleted ?? false, 'deleted'), t, t);
        if (res.changes === 0) throw new HttpError(403, 'not_yours');
      }

      const tripOwner = db.prepare('select user_id from trips where id = ?');
      const upCatch = db.prepare(`insert into catches (id, trip_id, user_id, species, count, length_cm, kept, caught_at, deleted, created_at, updated_at)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict (id) do update set trip_id = excluded.trip_id, species = excluded.species, count = excluded.count,
          length_cm = excluded.length_cm, kept = excluded.kept, caught_at = excluded.caught_at, deleted = excluded.deleted,
          updated_at = excluded.updated_at
        where catches.user_id = excluded.user_id`);
      for (const r of body.catches ?? []) {
        const trip = id(r.trip_id, 'trip_id');
        if (tripOwner.get(trip)?.user_id !== uid) throw new HttpError(400, 'unknown_trip');
        const res = upCatch.run(id(r.id, 'catch id'), trip, uid, str(r.species, 'species', 60, true), int(r.count ?? 1, 'count', 1, 999),
          num(r.length_cm, 'length_cm', 0, 400), bool(r.kept, 'kept'), date(r.caught_at, 'caught_at'), bool(r.deleted ?? false, 'deleted'), t, t);
        if (res.changes === 0) throw new HttpError(403, 'not_yours');
      }

      const s = body.survey;
      if (s) {
        db.prepare(`insert into survey_responses (id, user_id, survey_id, survey_version, answers, started_at, completed_at, created_at, updated_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    on conflict (user_id, survey_id) do update set survey_version = excluded.survey_version, answers = excluded.answers,
                      started_at = excluded.started_at, completed_at = excluded.completed_at, updated_at = excluded.updated_at`)
          .run(id(s.id, 'survey id'), uid, str(s.survey_id, 'survey_id', 60, true), int(s.survey_version, 'survey_version', 0, 1e6) ?? bad('survey_version'),
            answers(s.answers), date(s.started_at, 'started_at', true), date(s.completed_at, 'completed_at'), t, t);
      }
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------- download to a new phone
  function pull(user, surveyId) {
    return {
      profile: profileOut(db.prepare('select * from profiles where id = ?').get(user.id)) ?? null,
      trips: db.prepare('select * from trips where user_id = ? and deleted = 0').all(user.id).map(tripOut),
      catches: db.prepare('select * from catches where user_id = ? and deleted = 0').all(user.id).map(catchOut),
      survey: surveyOut(db.prepare('select * from survey_responses where user_id = ? and survey_id = ?').get(user.id, String(surveyId ?? ''))) ?? null
    };
  }

  // ---------------------------------------------------------------- numbers for all anglers
  // Only aggregates, and nothing but the number of anglers while fewer than 5 took part.
  function communityStats(season) {
    const y = String(int(season, 'season', 2000, 2100) ?? bad('season'));
    const n = db.prepare(`select count(distinct user_id) n from trips where deleted = 0 and substr(started_at, 1, 4) = ?`).get(y).n;
    if (n < 5) return { enough: false, anglers: n };
    const T = `select * from trips where deleted = 0 and substr(started_at, 1, 4) = '${y}'`;
    const C = `select c.* from catches c join (${T}) t on t.id = c.trip_id where c.deleted = 0`;
    const one = (sql) => Object.values(db.prepare(sql).get())[0];
    const top = (sql) => Object.fromEntries(db.prepare(sql).all().map((r) => [r.species, r.k]));
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    return {
      enough: true,
      anglers: n,
      days: one(`select count(*) from (${T})`),
      hours: Math.round((one(`select coalesce(sum((julianday(ended_at) - julianday(started_at)) * 24), 0) from (${T}) where ended_at is not null`)) * 10) / 10,
      fish: one(`select coalesce(sum(count), 0) from (${C})`),
      zeroDays: one(`select count(*) from (select t.id, coalesce(sum(c.count), 0) fish from (${T}) t left join (${C}) c on c.trip_id = t.id group by t.id) where fish = 0`),
      species: top(`select species, sum(count) k from (${C}) group by species order by k desc limit 8`),
      recentSpecies: top(`select c.species, sum(c.count) k from (${C}) c join (${T}) t on t.id = c.trip_id where t.started_at > '${since}' group by c.species order by k desc limit 6`)
    };
  }

  // Catch rates per water and month ("what's biting"). A water-month is only shown when at least
  // 5 different anglers fished it. All Oder sections are also pooled into one "Oder" row.
  function waterStats(season) {
    const y = String(int(season, 'season', 2000, 2100) ?? bad('season'));
    const rows = db.prepare(`
      with base as (
        select id, user_id, water_id, water_name, cast(substr(started_at, 6, 2) as integer) m,
               (julianday(ended_at) - julianday(started_at)) * 24 h
        from trips where deleted = 0 and ended_at is not null and water_id is not null and substr(started_at, 1, 4) = ?
      ), t as (
        select id, user_id, water_id wid, water_name wname, m, h from base
        union all
        select id, user_id, 'oder', 'Oder', m, h from base where water_id like 'oder-bei-%'
      ), g as (
        select wid, m, min(wname) wname, count(distinct user_id) anglers, count(*) days, sum(h) hours
        from t group by wid, m having count(distinct user_id) >= 5
      )
      select g.*, (select coalesce(sum(c.count), 0) from t join catches c on c.trip_id = t.id and c.deleted = 0
                   where t.wid = g.wid and t.m = g.m) fish
      from g`).all(y);
    const spec = db.prepare(`
      with base as (
        select id, water_id, cast(substr(started_at, 6, 2) as integer) m from trips
        where deleted = 0 and ended_at is not null and water_id is not null and substr(started_at, 1, 4) = ?
      ), t as (select id, water_id wid, m from base union all select id, 'oder', m from base where water_id like 'oder-bei-%')
      select c.species, sum(c.count) n from t join catches c on c.trip_id = t.id and c.deleted = 0
      where t.wid = ? and t.m = ? group by c.species order by n desc limit 5`);
    return rows.map((r) => ({
      waterId: r.wid, water: r.wname, month: r.m, anglers: r.anglers, days: r.days,
      hours: Math.round(r.hours * 10) / 10, fish: r.fish,
      species: Object.fromEntries(spec.all(y, r.wid, r.m).map((s) => [s.species, s.n]))
    }));
  }

  // ---------------------------------------------------------------- admins
  function adminData(surveyId) {
    return {
      trips: db.prepare(`select id, user_id, water_id, water_name, started_at, ended_at, method, platform, satisfaction, logged_live
                         from trips where deleted = 0`).all().map((r) => ({ ...r, logged_live: b(r.logged_live) })),
      catches: db.prepare('select trip_id, species, count, length_cm, kept from catches where deleted = 0').all().map((r) => ({ ...r, kept: b(r.kept) })),
      surveys: db.prepare('select user_id, answers, completed_at from survey_responses where survey_id = ?').all(String(surveyId ?? '')).map(surveyOut),
      profiles: db.prepare('select id, home_country, home_postcode, club_status, years_fishing from profiles').all()
    };
  }

  function adminContacts() {
    return db.prepare(`select u.email, p.lang, p.contact_optins from profiles p join users u on u.id = p.id
                       where p.contact_optins != '[]' order by u.email`).all().map((r) => ({ ...r, contact_optins: parse(r.contact_optins, []) }));
  }

  // Research exports, including the anonymous archive. person_id is pseudonymous; never emails.
  const EXPORTS = {
    trips: `
      select 'active' source, t.id trip_id, t.user_id person_id, t.water_id, t.water_name, t.water_other, t.water_choice, t.water_gps_distance_m,
             t.logged_live, t.started_at, t.ended_at, round((julianday(t.ended_at) - julianday(t.started_at)) * 24, 2) hours_fished,
             t.method, t.platform, t.targets, t.satisfaction,
             coalesce((select sum(count) from catches c where c.trip_id = t.id and c.deleted = 0), 0) n_fish,
             coalesce((select sum(count) from catches c where c.trip_id = t.id and c.deleted = 0 and c.kept = 1), 0) n_kept,
             p.years_fishing, p.home_country, p.home_postcode, p.club_status, p.club_name, p.has_fishing_exam, p.licenses
      from trips t left join profiles p on p.id = t.user_id where t.deleted = 0
      union all
      select 'archived', t.id, t.archive_id, t.water_id, t.water_name, null, t.water_choice, null, t.logged_live, t.started_at, t.ended_at,
             round((julianday(t.ended_at) - julianday(t.started_at)) * 24, 2), t.method, t.platform, t.targets, t.satisfaction,
             coalesce((select sum(count) from archive_catches c where c.trip_id = t.id), 0),
             coalesce((select sum(count) from archive_catches c where c.trip_id = t.id and c.kept = 1), 0),
             p.years_fishing, p.home_country, null, p.club_status, null, p.has_fishing_exam, p.licenses
      from archive_trips t left join archive_profiles p on p.archive_id = t.archive_id
      order by started_at`,
    catches: `
      select 'active' source, c.id catch_id, c.trip_id, c.user_id person_id, c.species, c.count, c.length_cm, c.kept, c.caught_at,
             t.water_id, t.water_name, t.started_at trip_started_at, t.method, t.platform
      from catches c join trips t on t.id = c.trip_id where c.deleted = 0 and t.deleted = 0
      union all
      select 'archived', c.id, c.trip_id, c.archive_id, c.species, c.count, c.length_cm, c.kept, null,
             t.water_id, t.water_name, t.started_at, t.method, t.platform
      from archive_catches c join archive_trips t on t.id = c.trip_id
      order by trip_started_at`,
    survey: `
      select 'active' source, r.user_id person_id, r.survey_id, r.survey_version, r.started_at, r.completed_at, j.key item, j.value value
      from survey_responses r, json_each(r.answers) j
      union all
      select 'archived', r.archive_id, r.survey_id, r.survey_version, r.started_at, r.completed_at, j.key, j.value
      from archive_survey_responses r, json_each(r.answers) j`
  };

  function exportCsv(name) {
    const sql = EXPORTS[name];
    if (!sql) throw new HttpError(404, 'not_found');
    const stmt = db.prepare(sql);
    const rows = stmt.all();
    const cols = stmt.columns().map((c) => c.name);
    const cell = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    // Semicolon-separated like the app's other downloads (opens directly in German Excel; R: read_csv2).
    return [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c])).join(';'))].join('\n') + '\n';
  }

  // ---------------------------------------------------------------- automatic deletion
  // Accounts unused for RETENTION_YEARS are deleted; their fishing data is kept anonymously in the
  // archive tables. Admin accounts are skipped. Runs every night.
  function purgeInactive() {
    const years = cfg.retentionYears;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - years);
    const old = db.prepare(`
      select u.id, u.email from users u left join profiles p on p.id = u.id
      where max(u.created_at, coalesce(u.last_sign_in_at, ''), coalesce(u.last_seen_at, ''), coalesce(p.updated_at, ''),
                coalesce((select max(t.updated_at) from trips t where t.user_id = u.id), '')) < ?`).all(cutoff.toISOString());
    let n = 0;
    for (const u of old) {
      if (cfg.adminEmails.includes(u.email)) continue;
      anonymise(u.id);
      n++;
    }
    return n;
  }

  function anonymise(uid) {
    tx(db, () => {
      const aid = randomUUID();
      const t = now();
      db.prepare(`insert into archive_profiles select ?, ?, lang, years_fishing, home_country, club_status, has_fishing_exam, licenses
                  from profiles where id = ?`).run(aid, t, uid);
      db.prepare(`insert into archive_trips select id, ?, water_id, water_name, water_choice, logged_live, started_at, ended_at, method,
                  platform, targets, satisfaction from trips where user_id = ? and deleted = 0`).run(aid, uid);
      db.prepare(`insert into archive_catches select c.id, c.trip_id, ?, c.species, c.count, c.length_cm, c.kept
                  from catches c join trips t on t.id = c.trip_id where c.user_id = ? and c.deleted = 0 and t.deleted = 0`).run(aid, uid);
      db.prepare(`insert into archive_survey_responses select id, ?, survey_id, survey_version, answers, started_at, completed_at
                  from survey_responses where user_id = ?`).run(aid, uid);
      db.prepare('delete from users where id = ?').run(uid);
    });
  }

  return { sync, pull, communityStats, waterStats, adminData, adminContacts, exportCsv, purgeInactive, anonymise };
}
