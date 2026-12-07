// The web server: serves the app (the built files in dist/) and the small API it talks to.
// Plain Node.js, no framework. Every API route is listed in `routes` below.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createAuth, HttpError } from './auth.mjs';
import { createData } from './data.mjs';

const MAX_BODY = 2 * 1024 * 1024;

export function createApp({ cfg, db, sendMail }) {
  const auth = createAuth({ db, cfg, sendMail });
  const data = createData({ db, cfg });

  const needUser = (req) => {
    const u = auth.userFromRequest(req);
    if (!u) throw new HttpError(401, 'not_signed_in');
    return u;
  };
  const needAdmin = (req) => {
    const u = needUser(req);
    if (!auth.isAdmin(u)) throw new HttpError(403, 'not_admin');
    return u;
  };

  // [method, path, handler(req, body, query) -> JSON-able value | {csv, filename}]
  const routes = [
    ['GET', '/api/info', () => ({ demo: cfg.demo })],
    ['POST', '/api/auth/code', (req, b) => auth.requestCode(b.email, clientIp(req), b.lang)],
    ['POST', '/api/auth/verify', (req, b) => auth.verifyCode(b.email, b.code)],
    ['POST', '/api/auth/link', (req, b) => auth.useLink(b.token)],
    ['POST', '/api/auth/claim', (req, b) => auth.claim(b.claim)],
    ['POST', '/api/auth/signout', (req) => { auth.signOut(needUser(req)); return { ok: true }; }],
    ['GET', '/api/me', (req) => ({ user: auth.publicUser(needUser(req)) })],
    ['DELETE', '/api/me', (req) => { auth.deleteAccount(needUser(req)); return { ok: true }; }],
    ['POST', '/api/sync', (req, b) => data.sync(needUser(req), b)],
    ['GET', '/api/data', (req, b, q) => data.pull(needUser(req), q.get('survey'))],
    ['GET', '/api/stats/community', (req, b, q) => { needUser(req); return data.communityStats(q.get('season')); }],
    ['GET', '/api/stats/waters', (req, b, q) => { needUser(req); return data.waterStats(q.get('season')); }],
    ['GET', '/api/admin/data', (req, b, q) => { needAdmin(req); return data.adminData(q.get('survey')); }],
    ['GET', '/api/admin/contacts', (req) => { needAdmin(req); return data.adminContacts(); }],
    ...['trips', 'catches', 'survey'].map((n) => ['GET', `/api/admin/export/${n}.csv`, (req) => {
      needAdmin(req);
      return { csv: data.exportCsv(n), filename: `captura-${n}-${new Date().toISOString().slice(0, 10)}.csv` };
    }])
  ];

  const statics = loadStatic(cfg.staticDir);

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');
      if (url.pathname.startsWith('/api/')) {
        const route = routes.find(([m, p]) => m === req.method && p === url.pathname);
        if (!route) throw new HttpError(404, 'not_found');
        const body = req.method === 'POST' ? await readJson(req) : {};
        const out = await route[2](req, body, url.searchParams);
        if (out && typeof out.csv === 'string') {
          res.setHeader('content-disposition', `attachment; filename="${out.filename}"`);
          return send(res, 200, out.csv, 'text/csv; charset=utf-8');
        }
        res.setHeader('cache-control', 'no-store');
        return send(res, 200, JSON.stringify(out ?? {}), 'application/json');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
      return serveStatic(req, res, url.pathname, statics);
    } catch (e) {
      if (e instanceof HttpError) {
        res.setHeader('cache-control', 'no-store');
        return send(res, e.status, JSON.stringify({ error: e.code, message: e.message }), 'application/json');
      }
      console.error(new Date().toISOString(), req.method, url.pathname, e);
      return send(res, 500, JSON.stringify({ error: 'server_error' }), 'application/json');
    }
  }

  return { handle, auth, data };
}

function send(res, status, body, type) {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(body);
}

/** The visitor's address, for rate limits. Behind Sliplane's proxy it is in X-Forwarded-For. */
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new HttpError(400, 'invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

// ------------------------------------------------------------------ the app's files
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8'
};
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt']);
const FRESH = new Set(['/index.html', '/sw.js', '/registerSW.js', '/manifest.webmanifest']);

/** Reads dist/ into memory once at start (a few MB), with gzip versions of text files. */
function loadStatic(dir) {
  const files = new Map();
  if (!existsSync(dir)) return files;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const ext = extname(p);
      const body = readFileSync(p);
      files.set('/' + relative(dir, p).split('\\').join('/'), {
        body, gz: COMPRESS.has(ext) && body.length > 1024 ? gzipSync(body) : null, type: TYPES[ext] || 'application/octet-stream'
      });
    }
  };
  walk(dir);
  return files;
}

function serveStatic(req, res, path, files) {
  let key = path === '/' ? '/index.html' : decodeURIComponent(path);
  let f = files.get(key);
  if (!f) {
    if (extname(key)) return send(res, 404, 'not found', 'text/plain');
    key = '/index.html'; // app routes live in the #hash, but be forgiving
    f = files.get(key);
    if (!f) return send(res, 503, 'App files missing: run npm run build', 'text/plain');
  }
  res.setHeader('cache-control', key.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : FRESH.has(key) ? 'no-cache' : 'public, max-age=3600');
  res.setHeader('strict-transport-security', 'max-age=31536000');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('permissions-policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader('vary', 'accept-encoding');
  const gz = f.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  if (gz) res.setHeader('content-encoding', 'gzip');
  res.statusCode = 200;
  res.setHeader('content-type', f.type);
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(req.method === 'HEAD' ? undefined : gz ? f.gz : f.body);
}
