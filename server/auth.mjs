// Sign-in without passwords: the angler enters an email address and gets a 6-digit code and a
// link. Either one signs them in. A signed-in phone holds a random session token.
//
// If the link is opened in a different browser than the app (common with email apps), that
// browser is signed in, and the app that asked can pick up its own session afterwards with the
// "claim" token it got when it asked for the code.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { now, tx } from './db.mjs';
import { signInEmail } from './mail.mjs';

const CODE_TTL_MIN = 60;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const PER_IP_PER_HOUR = 20;
const SESSION_IDLE_DAYS = 400;

export const hash = (s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const normEmail = (e) => String(e ?? '').trim().toLowerCase();

export function createAuth({ db, cfg, sendMail }) {
  const ipHits = new Map(); // ip -> timestamps of code requests in the last hour (memory only)

  function rateLimit(email, ip) {
    const hourAgo = Date.now() - 3600_000;
    const hits = (ipHits.get(ip) || []).filter((t) => t > hourAgo);
    if (hits.length >= PER_IP_PER_HOUR) throw new HttpError(429, 'too_many_requests');
    const last = db.prepare('select created_at from login_requests where email = ? order by created_at desc limit 1').get(email);
    if (last && Date.now() - Date.parse(last.created_at) < RESEND_SECONDS * 1000) throw new HttpError(429, 'wait_a_minute');
    const total = db.prepare('select count(*) n from login_requests where created_at > ?').get(new Date(hourAgo).toISOString()).n;
    if (total >= cfg.emailsPerHour) throw new HttpError(429, 'server_busy');
    hits.push(Date.now());
    ipHits.set(ip, hits);
  }

  async function requestCode(rawEmail, ip, lang) {
    const email = normEmail(rawEmail);
    if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email');
    rateLimit(email, ip);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const link = token();
    const claim = token();
    const created = now();
    db.prepare(`insert into login_requests (id, email, code_hash, link_hash, claim_hash, created_at, expires_at)
                values (?, ?, ?, ?, ?, ?, ?)`)
      .run(randomUUID(), email, hash(code), hash(link), hash(claim), created, new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString());
    // Demo server: the code is shown in the app, nothing is emailed.
    if (cfg.demo) return { claim, demoCode: code };
    await sendMail({ to: email, ...signInEmail({ code, link: `${cfg.appUrl}/?login=${link}`, lang }) });
    return { claim };
  }

  function startSession(email) {
    return tx(db, () => {
      let user = db.prepare('select id, email from users where email = ?').get(email);
      const t = now();
      if (!user) {
        user = { id: randomUUID(), email };
        db.prepare('insert into users (id, email, created_at, last_sign_in_at, last_seen_at) values (?, ?, ?, ?, ?)').run(user.id, email, t, t, t);
      } else {
        db.prepare('update users set last_sign_in_at = ?, last_seen_at = ? where id = ?').run(t, t, user.id);
      }
      const tok = token();
      db.prepare('insert into sessions (token_hash, user_id, created_at, last_used_at) values (?, ?, ?, ?)').run(hash(tok), user.id, t, t);
      return { token: tok, user: publicUser(user) };
    });
  }

  function verifyCode(rawEmail, rawCode) {
    const email = normEmail(rawEmail);
    const code = String(rawCode ?? '').replace(/\D/g, '');
    // At most 10 wrong guesses per address and hour, however many codes were requested.
    const tries = db.prepare('select coalesce(sum(attempts), 0) n from login_requests where email = ? and created_at > ?')
      .get(email, new Date(Date.now() - 3600_000).toISOString()).n;
    if (tries >= 10) throw new HttpError(429, 'too_many_attempts');
    const req = db.prepare(`select * from login_requests where email = ? and confirmed_at is null and expires_at > ?
                            order by created_at desc limit 1`).get(email, now());
    if (!req || req.attempts >= MAX_ATTEMPTS) throw new HttpError(400, 'code_expired');
    db.prepare('update login_requests set attempts = attempts + 1 where id = ?').run(req.id);
    if (!sameHash(hash(code), req.code_hash)) throw new HttpError(400, 'wrong_code');
    db.prepare('update login_requests set confirmed_at = ?, claimed_at = ? where id = ?').run(now(), now(), req.id);
    return startSession(email);
  }

  function useLink(rawToken) {
    const req = db.prepare('select * from login_requests where link_hash = ? and confirmed_at is null and expires_at > ?')
      .get(hash(String(rawToken ?? '')), now());
    if (!req) throw new HttpError(400, 'link_expired');
    db.prepare('update login_requests set confirmed_at = ? where id = ?').run(now(), req.id);
    return startSession(req.email);
  }

  /** The phone that asked for the code picks up a session once the link was used (anywhere). */
  function claim(rawToken) {
    const req = db.prepare('select * from login_requests where claim_hash = ? and expires_at > ?').get(hash(String(rawToken ?? '')), now());
    if (!req) throw new HttpError(400, 'link_expired');
    if (!req.confirmed_at) throw new HttpError(409, 'not_confirmed_yet');
    if (req.claimed_at) throw new HttpError(400, 'link_expired');
    db.prepare('update login_requests set claimed_at = ? where id = ?').run(now(), req.id);
    return startSession(req.email);
  }

  /** The signed-in user for a request, or null. Also records that the account is still in use. */
  function userFromRequest(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const th = hash(m[1]);
    const row = db.prepare(`select s.token_hash, s.last_used_at, u.id, u.email from sessions s join users u on u.id = s.user_id
                            where s.token_hash = ?`).get(th);
    if (!row) return null;
    const age = Date.now() - Date.parse(row.last_used_at);
    if (age > SESSION_IDLE_DAYS * 86400_000) {
      db.prepare('delete from sessions where token_hash = ?').run(th);
      return null;
    }
    if (age > 86400_000) {
      const t = now();
      db.prepare('update sessions set last_used_at = ? where token_hash = ?').run(t, th);
      db.prepare('update users set last_seen_at = ? where id = ?').run(t, row.id);
    }
    return { id: row.id, email: row.email, tokenHash: th };
  }

  const isAdmin = (user) => !!user && cfg.adminEmails.includes(user.email);
  const publicUser = (u) => ({ id: u.id, email: u.email, isAdmin: isAdmin(u) });

  function signOut(user) {
    db.prepare('delete from sessions where token_hash = ?').run(user.tokenHash);
  }

  /** The angler deletes their account: everything goes, nothing is archived (GDPR Art. 17). */
  function deleteAccount(user) {
    db.prepare('delete from users where id = ?').run(user.id); // cascades to all their rows
  }

  function cleanup() {
    db.prepare('delete from login_requests where created_at < ?').run(new Date(Date.now() - 2 * 86400_000).toISOString());
  }

  return { requestCode, verifyCode, useLink, claim, userFromRequest, isAdmin, publicUser, signOut, deleteAccount, cleanup };
}
