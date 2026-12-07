// Tests for the ScienceAngler server. Run with: npm test
// Each test file starts a real server on a free port with a fresh database in a temp folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config.mjs';
import { openDb } from '../db.mjs';
import { createApp } from '../app.mjs';
import { makeBackup, restoreTest, restore, listBackups, encrypt, decrypt } from '../backup.mjs';
import { msUntil, nightly } from '../jobs.mjs';

let dir, cfg, db, app, server, base;
const outbox = [];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'captura-test-'));
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>ScienceAngler</title>' + 'x'.repeat(2000));
  writeFileSync(join(dir, 'dist', 'assets', 'app-abc123.js'), 'console.log(1)');
  cfg = loadConfig({
    DATA_DIR: join(dir, 'data'), STATIC_DIR: join(dir, 'dist'), APP_URL: 'https://captura.test',
    ADMIN_EMAILS: 'Admin@IfB.test', BACKUP_PASSPHRASE: 'test-passphrase-long-enough', EMAIL_RATE_LIMIT_PER_HOUR: '1000'
  });
  mkdirSync(cfg.dataDir, { recursive: true });
  db = openDb(cfg.dbFile);
  app = createApp({ cfg, db, sendMail: async (m) => outbox.push(m) });
  server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

// ------------------------------------------------------------------ helpers
let ipCounter = 0;
async function call(method, path, { body, token, ip } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip ?? `10.0.0.${++ipCounter % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* csv or html */ }
  return { status: res.status, json, text, headers: res.headers };
}
const lastMail = (to) => [...outbox].reverse().find((m) => m.to === to);
const codeOf = (to) => /\b(\d{6})\b/.exec(lastMail(to).text)[1];
const linkOf = (to) => /\?login=([\w-]+)/.exec(lastMail(to).text)[1];

// The server allows one code per address per minute; tests that sign in twice skip the wait.
const skipWait = (email) => db.prepare("update login_requests set created_at = '2000-01-01T00:00:00.000Z' where email = ?").run(email.toLowerCase());
async function signIn(email) {
  skipWait(email);
  const r = await call('POST', '/api/auth/code', { body: { email } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const v = await call('POST', '/api/auth/verify', { body: { email, code: codeOf(email.toLowerCase()) } });
  assert.equal(v.status, 200, JSON.stringify(v.json));
  return v.json;
}
const iso = (d) => new Date(d).toISOString();
function trip(over = {}) {
  return { id: randomUUID(), water_id: 'oder-bei-schwedt', water_name: 'Oder bei Schwedt', water_other: null, water_choice: 'gps',
    water_gps_distance_m: 120, logged_live: true, started_at: iso('2027-05-10T06:00:00Z'), ended_at: iso('2027-05-10T10:00:00Z'),
    method: 'spin', platform: 'shore', targets: ['zander'], satisfaction: 4, deleted: false, ...over };
}
const profile = { lang: 'pl', years_fishing: 12, home_country: 'PL', home_postcode: '74-100', club_status: 'active', club_name: 'PZW Gryfino',
  has_fishing_exam: true, licenses: ['pzw'], licenses_other: null, contact_optins: ['results'], consent_version: 'v1', consent_at: iso('2027-05-01') };

// ------------------------------------------------------------------ sign-in
test('sign in with the emailed code; email is case-insensitive', async () => {
  const s = await signIn('Angler.One@Example.org');
  assert.match(s.token, /^[\w-]{40,}$/);
  assert.equal(s.user.email, 'angler.one@example.org');
  assert.equal(s.user.isAdmin, false);
  const mail = lastMail('angler.one@example.org');
  assert.match(mail.subject, /ScienceAngler/);
  assert.match(mail.subject, /Anmeldelink/, 'German by default');
  assert.ok(mail.text.indexOf('?login=') < mail.text.indexOf(codeOf('angler.one@example.org')), 'link comes before the code');
  assert.ok(mail.text.includes('https://captura.test/?login='));
  const me = await call('GET', '/api/me', { token: s.token });
  assert.equal(me.json.user.email, 'angler.one@example.org');
  const again = await signIn('ANGLER.ONE@example.org');
  assert.equal(again.user.id, s.user.id, 'same account on a second phone');
});

test('wrong codes are refused, and guessing is limited', async () => {
  const email = 'guesser@example.org';
  await call('POST', '/api/auth/code', { body: { email } });
  const right = codeOf(email);
  const wrong = right === '000000' ? '111111' : '000000';
  assert.equal((await call('POST', '/api/auth/verify', { body: { email, code: wrong } })).json.error, 'wrong_code');
  for (let i = 0; i < 4; i++) await call('POST', '/api/auth/verify', { body: { email, code: wrong } });
  const locked = await call('POST', '/api/auth/verify', { body: { email, code: right } });
  assert.equal(locked.status, 400, 'after 5 wrong tries even the right code no longer works');
});

test('a second code within a minute is refused; invalid addresses too', async () => {
  const email = 'impatient@example.org';
  assert.equal((await call('POST', '/api/auth/code', { body: { email } })).status, 200);
  const r = await call('POST', '/api/auth/code', { body: { email } });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'wait_a_minute');
  assert.equal((await call('POST', '/api/auth/code', { body: { email: 'not-an-email' } })).status, 400);
});

test('sign-in link works in another browser, and the app that asked picks up its own session', async () => {
  const email = 'linker@example.org';
  const asked = await call('POST', '/api/auth/code', { body: { email } });
  const claim = asked.json.claim;
  assert.equal((await call('POST', '/api/auth/claim', { body: { claim } })).status, 409, 'not confirmed yet');
  const viaLink = await call('POST', '/api/auth/link', { body: { token: linkOf(email) } });
  assert.equal(viaLink.status, 200);
  assert.equal(viaLink.json.user.email, email);
  const claimed = await call('POST', '/api/auth/claim', { body: { claim } });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.json.user.id, viaLink.json.user.id);
  assert.notEqual(claimed.json.token, viaLink.json.token);
  assert.equal((await call('POST', '/api/auth/claim', { body: { claim } })).status, 400, 'only once');
  assert.equal((await call('POST', '/api/auth/link', { body: { token: linkOf(email) } })).status, 400, 'link only once');
});

test('signing out ends that session only', async () => {
  const a = await signIn('twophones@example.org');
  const b = await signIn('twophones@example.org');
  assert.equal((await call('POST', '/api/auth/signout', { token: a.token })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: a.token })).status, 401);
  assert.equal((await call('GET', '/api/me', { token: b.token })).status, 200);
});

// ------------------------------------------------------------------ data
test('sync uploads profile, days, catches and survey; pull returns them in the same shape', async () => {
  const { token } = await signIn('logger@example.org');
  const t = trip();
  const c = { id: randomUUID(), trip_id: t.id, species: 'zander', count: 1, length_cm: 55.5, kept: false, caught_at: iso('2027-05-10T07:00:00Z'), deleted: false };
  const s = { id: randomUUID(), survey_id: 'baseline', survey_version: 2, answers: { age: 44, cent1: 5 }, started_at: iso('2027-05-10'), completed_at: null };
  const r = await call('POST', '/api/sync', { token, body: { profile, trips: [t], catches: [c], survey: s } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const p = await call('GET', '/api/data?survey=baseline', { token });
  assert.equal(p.json.profile.club_name, 'PZW Gryfino');
  assert.deepEqual(p.json.profile.licenses, ['pzw']);
  assert.equal(p.json.profile.has_fishing_exam, true);
  assert.equal(p.json.trips.length, 1);
  assert.deepEqual(p.json.trips[0].targets, ['zander']);
  assert.equal(p.json.trips[0].logged_live, true);
  assert.equal(p.json.catches[0].length_cm, 55.5);
  assert.equal(p.json.catches[0].kept, false);
  assert.deepEqual(p.json.survey.answers, { age: 44, cent1: 5 });
  // editing and deleting
  await call('POST', '/api/sync', { token, body: { trips: [{ ...t, satisfaction: 2 }], catches: [{ ...c, deleted: true }] } });
  const p2 = await call('GET', '/api/data?survey=baseline', { token });
  assert.equal(p2.json.trips[0].satisfaction, 2);
  assert.equal(p2.json.catches.length, 0, 'deleted catches are not sent back');
});

test('anglers cannot see or change each other\'s entries', async () => {
  const a = await signIn('alice@example.org');
  const b = await signIn('bob@example.org');
  const t = trip();
  await call('POST', '/api/sync', { token: a.token, body: { trips: [t] } });
  const steal = await call('POST', '/api/sync', { token: b.token, body: { trips: [{ ...t, water_name: 'hacked' }] } });
  assert.equal(steal.status, 403);
  const sneak = await call('POST', '/api/sync', { token: b.token, body: { catches: [{ id: randomUUID(), trip_id: t.id, species: 'pike', count: 1, length_cm: null, kept: true }] } });
  assert.equal(sneak.status, 400);
  assert.equal((await call('GET', '/api/data', { token: b.token })).json.trips.length, 0);
  assert.equal((await call('GET', '/api/data', { token: a.token })).json.trips[0].water_name, 'Oder bei Schwedt');
  assert.equal((await call('GET', '/api/data')).status, 401);
  assert.equal((await call('GET', '/api/admin/data', { token: b.token })).status, 403);
});

test('bad input is refused and nothing is half-saved', async () => {
  const { token } = await signIn('sloppy@example.org');
  const good = trip();
  const r = await call('POST', '/api/sync', { token, body: { trips: [good, trip({ satisfaction: 9 })] } });
  assert.equal(r.status, 400);
  assert.equal((await call('GET', '/api/data', { token })).json.trips.length, 0, 'whole upload rolled back');
  assert.equal((await call('POST', '/api/sync', { token, body: { trips: [trip({ id: 'nope' })] } })).status, 400);
  assert.equal((await call('POST', '/api/sync', { token, body: { profile: { ...profile, home_postcode: '<script>' } } })).status, 400);
});

test('community and water numbers only appear once 5 anglers took part', async () => {
  const first = await signIn('stats0@example.org');
  await call('POST', '/api/sync', { token: first.token, body: { trips: [trip({ started_at: iso('2031-06-01T05:00:00Z'), ended_at: iso('2031-06-01T09:00:00Z') })] } });
  assert.equal((await call('GET', '/api/stats/community?season=2031', { token: first.token })).json.enough, false);
  for (let i = 1; i < 5; i++) {
    const s = await signIn(`stats${i}@example.org`);
    const t = trip({ started_at: iso(`2031-06-0${i + 1}T05:00:00Z`), ended_at: iso(`2031-06-0${i + 1}T07:00:00Z`) });
    await call('POST', '/api/sync', { token: s.token, body: { trips: [t], catches: [{ id: randomUUID(), trip_id: t.id, species: 'perch', count: 3, length_cm: null, kept: false }] } });
  }
  const c = (await call('GET', '/api/stats/community?season=2031', { token: first.token })).json;
  assert.equal(c.enough, true);
  assert.equal(c.anglers, 5);
  assert.equal(c.days, 5);
  assert.equal(c.hours, 12);
  assert.equal(c.fish, 12);
  assert.equal(c.zeroDays, 1);
  assert.equal(c.species.perch, 12);
  const w = (await call('GET', '/api/stats/waters?season=2031', { token: first.token })).json;
  const oder = w.find((r) => r.waterId === 'oder');
  const section = w.find((r) => r.waterId === 'oder-bei-schwedt');
  assert.ok(oder && section, 'section and pooled Oder row');
  assert.equal(section.month, 6);
  assert.equal(section.fish, 12);
  assert.deepEqual(section.species, { perch: 12 });
});

// ------------------------------------------------------------------ admins
test('admins (ADMIN_EMAILS) see everyone and can export; contact list only has opted-in anglers', async () => {
  const ad = await signIn('admin@ifb.test');
  assert.equal(ad.user.isAdmin, true);
  const d = (await call('GET', '/api/admin/data?survey=baseline', { token: ad.token })).json;
  assert.ok(d.trips.length >= 7);
  assert.ok(d.profiles.some((p) => p.home_postcode === '74-100'));
  assert.equal(d.surveys[0].answers.age, 44);
  const contacts = (await call('GET', '/api/admin/contacts', { token: ad.token })).json;
  assert.deepEqual(contacts.map((c) => c.email), ['logger@example.org']);
  const csv = await call('GET', '/api/admin/export/trips.csv', { token: ad.token });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.text.split('\n')[0], /^source;trip_id;person_id;/);
  assert.ok(!csv.text.includes('@'), 'no email addresses in research exports');
  assert.match((await call('GET', '/api/admin/export/survey.csv', { token: ad.token })).text, /active;.*;age;44/);
});

// ------------------------------------------------------------------ deletion
test('an angler deleting their account removes everything about them', async () => {
  const { token, user } = await signIn('leaver@example.org');
  const t = trip();
  await call('POST', '/api/sync', { token, body: { profile, trips: [t], catches: [{ id: randomUUID(), trip_id: t.id, species: 'pike', count: 1, length_cm: 70, kept: true }] } });
  assert.equal((await call('DELETE', '/api/me', { token })).status, 200);
  for (const [tbl, col] of [['users', 'id'], ['profiles', 'id'], ['trips', 'user_id'], ['catches', 'user_id'], ['sessions', 'user_id']])
    assert.equal(db.prepare(`select count(*) n from ${tbl} where ${col} = ?`).get(user.id).n, 0, tbl);
  assert.equal((await call('GET', '/api/me', { token })).status, 401);
});

test('inactive accounts are deleted after retention_years, fishing data kept anonymously', async () => {
  const { token, user } = await signIn('sleeper@example.org');
  const t = trip();
  await call('POST', '/api/sync', { token, body: { profile, trips: [t], catches: [{ id: randomUUID(), trip_id: t.id, species: 'ide', count: 2, length_cm: null, kept: false }] } });
  const old = '2020-01-01T00:00:00.000Z';
  db.prepare('update users set created_at = ?, last_sign_in_at = ?, last_seen_at = ? where id = ?').run(old, old, old, user.id);
  db.prepare('update profiles set updated_at = ? where id = ?').run(old, user.id);
  db.prepare('update trips set updated_at = ? where user_id = ?').run(old, user.id);
  const adminId = db.prepare("select id from users where email = 'admin@ifb.test'").get().id;
  db.prepare('update users set created_at = ?, last_sign_in_at = ?, last_seen_at = ? where id = ?').run(old, old, old, adminId);
  const n = app.data.purgeInactive();
  assert.equal(n, 1, 'only the angler, not the admin');
  assert.equal(db.prepare('select count(*) n from users where id = ?').get(user.id).n, 0);
  const arch = db.prepare('select * from archive_trips where id = ?').get(t.id);
  assert.ok(arch && arch.archive_id !== user.id);
  assert.equal(db.prepare('select home_country from archive_profiles where archive_id = ?').get(arch.archive_id).home_country, 'PL');
  const ad = await signIn('admin@ifb.test');
  const csv = (await call('GET', '/api/admin/export/catches.csv', { token: ad.token })).text;
  assert.match(csv, /archived;.*;ide;2/);
});

// ------------------------------------------------------------------ backups
test('backup, restore test and restore bring the data back, and phones stay signed in', async () => {
  const { token } = await signIn('backup.check@example.org');
  const t = trip();
  await call('POST', '/api/sync', { token, body: { trips: [t] } });
  const file = await makeBackup({ db, cfg, log: () => {} });
  assert.ok(listBackups(cfg.backupDir).includes(file));
  assert.match(restoreTest({ db, cfg, log: () => {} }), /trips: backup \d+, live \d+/);

  const before = db.prepare('select count(*) n from trips').get().n;
  db.exec('delete from catches; delete from trips;');
  restore({ db, cfg, file, log: () => {} });
  assert.equal(db.prepare('select count(*) n from trips').get().n, before);
  assert.equal((await call('GET', '/api/data', { token })).json.trips[0].id, t.id, 'same session still works');

  assert.throws(() => restoreTest({ db, cfg: { ...cfg, backup: { ...cfg.backup, passphrase: 'wrong-passphrase-wrong' } }, log: () => {} }), /wrong BACKUP_PASSPHRASE/);
});

test('backup encryption round-trips and detects tampering', () => {
  const data = Buffer.from('hello captura');
  const enc = encrypt(data, 'pw-pw-pw-pw-pw-pw-pw-pw');
  assert.deepEqual(decrypt(enc, 'pw-pw-pw-pw-pw-pw-pw-pw'), data);
  enc[enc.length - 20] ^= 1;
  assert.throws(() => decrypt(enc, 'pw-pw-pw-pw-pw-pw-pw-pw'));
});

test('nightly job reports success, and failure, to the monitoring URL', async () => {
  const pings = [];
  const mon = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { pings.push([req.url, b]); res.end('OK'); }); });
  await new Promise((r) => mon.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${mon.address().port}/ping/abc`;
  await nightly({ db, cfg: { ...cfg, healthcheckUrl: url }, data: app.data, auth: app.auth, log: () => {} });
  assert.equal(pings.at(-1)[0], '/ping/abc');
  assert.match(pings.at(-1)[1], /backup written/);
  await nightly({ db, cfg: { ...cfg, healthcheckUrl: url, backup: { ...cfg.backup, passphrase: '' } }, data: app.data, auth: app.auth, log: () => {} });
  assert.equal(pings.at(-1)[0], '/ping/abc/fail');
  assert.match(pings.at(-1)[1], /BACKUP_PASSPHRASE/);
  mon.close();
});

test('nightly job time: next HH:MM, today or tomorrow', () => {
  assert.equal(msUntil('02:30', new Date(2027, 0, 1, 1, 30)), 3600_000);
  assert.equal(msUntil('02:30', new Date(2027, 0, 1, 3, 30)), 23 * 3600_000);
});

// ------------------------------------------------------------------ app files
test('serves the app with the right caching, and the health check', async () => {
  assert.equal((await call('GET', '/healthz')).text, 'ok');
  const home = await fetch(base + '/', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  assert.match(await home.text(), /ScienceAngler/);
  const asset = await fetch(base + '/assets/app-abc123.js');
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(base + '/missing.png')).status, 404);
  assert.equal((await call('GET', '/api/nope')).status, 404);
});

test('opening the database again does not re-run migrations', () => {
  const again = openDb(cfg.dbFile);
  assert.equal(again.prepare('pragma user_version').get().user_version, 1);
  again.close();
});

test('demo server: code comes back in the app, no email; real server never returns it', async () => {
  // The normal server (this file's) does not reveal codes and says it is not a demo.
  assert.equal((await call('GET', '/api/info')).json.demo, false);
  const real = await call('POST', '/api/auth/code', { body: { email: 'real@ifb.test' } });
  assert.equal(real.status, 200);
  assert.equal(real.json.demoCode, undefined);

  // A separate demo server with its own database.
  const ddir = mkdtempSync(join(tmpdir(), 'captura-demo-'));
  const dcfg = loadConfig({ DATA_DIR: ddir, STATIC_DIR: join(dir, 'dist'), APP_URL: 'https://demo.test', DEMO_SERVER: '1', NODE_ENV: 'production', BACKUP_PASSPHRASE: 'test-passphrase-long-enough' });
  const { configProblems } = await import('../config.mjs');
  assert.deepEqual(configProblems(dcfg), [], 'a demo server needs no email server');
  const ddb = openDb(join(ddir, 'captura.db'));
  const sent = [];
  const dapp = createApp({ cfg: dcfg, db: ddb, sendMail: async (m) => sent.push(m) });
  const dserver = createServer(dapp.handle);
  await new Promise((r) => dserver.listen(0, '127.0.0.1', r));
  const dbase = `http://127.0.0.1:${dserver.address().port}`;
  try {
    const info = await (await fetch(dbase + '/api/info')).json();
    assert.equal(info.demo, true);
    const r = await (await fetch(dbase + '/api/auth/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'tester@ifb.test' }) })).json();
    assert.match(r.demoCode, /^\d{6}$/);
    assert.equal(sent.length, 0);
    const v = await fetch(dbase + '/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'tester@ifb.test', code: r.demoCode }) });
    assert.equal(v.status, 200);
    assert.ok((await v.json()).token);
  } finally {
    dserver.close();
    ddb.close();
    rmSync(ddir, { recursive: true, force: true });
  }
});

test('sign-in email comes in the angler\'s language', async () => {
  await call('POST', '/api/auth/code', { body: { email: 'pl@example.org', lang: 'pl' } });
  assert.match(lastMail('pl@example.org').subject, /logowania/);
  assert.match(lastMail('pl@example.org').html, /Zaloguj się/);
  await call('POST', '/api/auth/code', { body: { email: 'en@example.org', lang: 'en' } });
  assert.match(lastMail('en@example.org').subject, /sign-in link/);
  await call('POST', '/api/auth/code', { body: { email: 'xx@example.org', lang: '<b>' } });
  assert.match(lastMail('xx@example.org').subject, /Anmeldelink/, 'unknown language falls back to German');
});

test('demo seed: made-up anglers fill the shared numbers and can be removed again', async () => {
  const { seedDemo, removeDemo } = await import('../demo-seed.mjs');
  const { createData } = await import('../data.mjs');
  const ddir = mkdtempSync(join(tmpdir(), 'captura-seed-'));
  const ddb = openDb(join(ddir, 'captura.db'));
  try {
    const data = createData({ db: ddb, cfg: loadConfig({ DATA_DIR: ddir, APP_URL: 'https://x.test' }) });
    const r = seedDemo(ddb, data);
    assert.equal(r.anglers, 14);
    const year = new Date().getFullYear();
    const c = data.communityStats(year);
    // Seeded days fall in the last 60 days, so in January some may be in last year.
    if (c.enough) assert.ok(c.anglers >= 5);
    assert.ok(ddb.prepare("select count(*) n from users where email like '%@demo.invalid'").get().n === 14);
    assert.equal(removeDemo(ddb), 14);
    assert.equal(ddb.prepare('select count(*) n from trips').get().n, 0, 'their fishing days go too');
  } finally {
    ddb.close();
    rmSync(ddir, { recursive: true, force: true });
  }
});
