// Backups: every night a copy of the database is compressed, encrypted with BACKUP_PASSPHRASE
// and saved in DATA_DIR/backups (kept BACKUP_KEEP_DAYS days) and, if configured, in off-site
// S3-compatible storage. Every Sunday the newest backup is restored into a scratch file and
// checked, so we know the backups can actually be opened.
//
// File format (.capbak): "CAPBAK1\n" | salt (16) | iv (12) | AES-256-GCM ciphertext | tag (16).
// The plaintext is a gzip-compressed SQLite file. Key = scrypt(passphrase, salt).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash, createHmac } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { DATA_TABLES, migrate, tx } from './db.mjs';

const MAGIC = Buffer.from('CAPBAK1\n');

export function encrypt(plain, passphrase) {
  if (!passphrase) throw new Error('BACKUP_PASSPHRASE is not set');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', scryptSync(passphrase, salt, 32), iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, body, c.getAuthTag()]);
}

export function decrypt(file, passphrase) {
  if (!passphrase) throw new Error('BACKUP_PASSPHRASE is not set');
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('not a ScienceAngler backup file');
  const salt = file.subarray(8, 24);
  const iv = file.subarray(24, 36);
  const d = createDecipheriv('aes-256-gcm', scryptSync(passphrase, salt, 32), iv);
  d.setAuthTag(file.subarray(file.length - 16));
  try {
    return Buffer.concat([d.update(file.subarray(36, file.length - 16)), d.final()]);
  } catch {
    throw new Error('could not decrypt: wrong BACKUP_PASSPHRASE or damaged file');
  }
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

export function listBackups(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^captura-.*\.capbak$/.test(f)).sort().map((f) => join(dir, f));
}

/** Writes a consistent copy of the live database to `out` (works while the app is running). */
function snapshot(db, out) {
  rmSync(out, { force: true });
  db.exec(`vacuum into '${out.replace(/'/g, "''")}'`);
}

export async function makeBackup({ db, cfg, log = console.log }) {
  mkdirSync(cfg.backupDir, { recursive: true });
  const tmp = join(cfg.backupDir, '.snapshot.db');
  snapshot(db, tmp);
  const enc = encrypt(gzipSync(readFileSync(tmp)), cfg.backup.passphrase);
  rmSync(tmp, { force: true });
  const name = `captura-${stamp()}.capbak`;
  const file = join(cfg.backupDir, name);
  writeFileSync(`${file}.part`, enc);
  renameSync(`${file}.part`, file);
  log(`backup written: ${name} (${Math.round(enc.length / 1024)} KB)`);

  if (cfg.backup.s3) {
    await s3Put(cfg.backup.s3, cfg.backup.s3.prefix + name, enc);
    log(`backup copied off-site: s3://${cfg.backup.s3.bucket}/${cfg.backup.s3.prefix}${name}`);
  }

  const cutoff = Date.now() - cfg.backup.keepDays * 86400_000;
  for (const f of listBackups(cfg.backupDir)) if (statSync(f).mtimeMs < cutoff) rmSync(f);
  return file;
}

/** Decrypts a backup into a plain SQLite file at `out`. */
export function unpack(file, passphrase, out) {
  writeFileSync(out, gunzipSync(decrypt(readFileSync(file), passphrase)));
}

/** Opens the newest backup in a scratch file and checks it. Throws if anything is wrong. */
export function restoreTest({ db, cfg, log = console.log }) {
  const file = listBackups(cfg.backupDir).at(-1);
  if (!file) throw new Error(`no backup found in ${cfg.backupDir}`);
  const tmp = join(cfg.backupDir, '.restore-test.db');
  try {
    unpack(file, cfg.backup.passphrase, tmp);
    const copy = new DatabaseSync(tmp, { readOnly: true });
    const ok = copy.prepare('pragma integrity_check').get().integrity_check;
    if (ok !== 'ok') throw new Error(`backup database is damaged: ${ok}`);
    const lines = [];
    for (const t of DATA_TABLES) {
      const n = copy.prepare(`select count(*) n from ${t}`).get().n;
      const live = db.prepare(`select count(*) n from ${t}`).get().n;
      lines.push(`${t}: backup ${n}, live ${live}`);
    }
    copy.close();
    log(`restore test passed with ${basename(file)}\n  ${lines.join('\n  ')}`);
    return lines.join('\n');
  } finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * Replaces all accounts and data in the live database with the contents of a backup.
 * Works while the app is running; phones that were signed in at the time of the backup stay
 * signed in. Entries uploaded after the backup was made are gone from the server.
 */
export function restore({ db, cfg, file, log = console.log }) {
  const tmp = join(cfg.backupDir, '.restore.db');
  unpack(file, cfg.backup.passphrase, tmp);
  try {
    // Bring the backup up to the current structure first (it may be from an older app version).
    const copy = new DatabaseSync(tmp);
    migrate(copy);
    copy.close();
    db.exec(`attach database '${tmp.replace(/'/g, "''")}' as bak`);
    try {
      tx(db, () => {
        for (const t of [...DATA_TABLES].reverse()) db.exec(`delete from main.${t}`);
        for (const t of DATA_TABLES) {
          const cols = db.prepare(`select name from pragma_table_info('${t}')`).all().map((c) => c.name);
          const have = new Set(db.prepare(`select name from bak.pragma_table_info('${t}')`).all().map((c) => c.name));
          const use = cols.filter((c) => have.has(c)).join(', ');
          db.exec(`insert into main.${t} (${use}) select ${use} from bak.${t}`);
        }
      });
    } finally {
      db.exec('detach database bak');
    }
    const n = (t) => db.prepare(`select count(*) n from ${t}`).get().n;
    log(`restored ${basename(file)}: ${n('users')} accounts, ${n('trips')} fishing days, ${n('catches')} catch entries`);
  } finally {
    rmSync(tmp, { force: true });
  }
}

// ------------------------------------------------------------------ off-site copy (S3)
// Minimal AWS Signature V4 for one PUT or GET. Works with any S3-compatible storage
// (path-style addressing). Delete old copies with a lifecycle rule on the bucket.
async function s3Fetch(s3, method, key, body = Buffer.alloc(0)) {
  const url = new URL(`${s3.endpoint}/${s3.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`);
  const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const payloadHash = createHash('sha256').update(body).digest('hex');
  const headers = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const signed = Object.keys(headers).sort();
  const canonical = [method, url.pathname, '', ...signed.map((h) => `${h}:${headers[h]}`), '', signed.join(';'), payloadHash].join('\n');
  const scope = `${day}/${s3.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const hmac = (k, d) => createHmac('sha256', k).update(d).digest();
  const kSign = hmac(hmac(hmac(hmac(`AWS4${s3.secretKey}`, day), s3.region), 's3'), 'aws4_request');
  const sig = createHmac('sha256', kSign).update(toSign).digest('hex');
  const auth = `AWS4-HMAC-SHA256 Credential=${s3.accessKey}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${sig}`;
  const res = await fetch(url, { method, body: method === 'PUT' ? body : undefined, headers: { ...headers, authorization: auth } });
  if (!res.ok) throw new Error(`off-site ${method} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

export const s3Put = (s3, key, body) => s3Fetch(s3, 'PUT', key, body);
/** Downloads a backup from off-site storage (for a restore on a fresh server). */
export const s3Get = (s3, key) => s3Fetch(s3, 'GET', key);
