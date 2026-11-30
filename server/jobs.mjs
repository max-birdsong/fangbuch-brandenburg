// The nightly jobs, run at BACKUP_AT (server time zone, TZ):
//   1. delete accounts inactive for longer than retention_years (fishing data kept anonymously)
//   2. tidy up old sign-in requests
//   3. encrypted backup, copied off-site
//   4. on Sundays: restore test of that backup
// Each result is reported to HEALTHCHECK_URL (if set), which emails IfB when a night is missed
// or a job fails.
import { makeBackup, restoreTest } from './backup.mjs';

export async function ping(cfg, suffix = '', text = '') {
  if (!cfg.healthcheckUrl) return;
  try {
    await fetch(cfg.healthcheckUrl + suffix, { method: 'POST', body: text.slice(0, 10000), signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    console.warn('could not reach HEALTHCHECK_URL:', e.message);
  }
}

export async function nightly({ db, cfg, data, auth, log = console.log }) {
  const report = [];
  const say = (s) => { log(s); report.push(s); };
  try {
    say(`accounts deleted for inactivity: ${data.purgeInactive()}`);
    auth.cleanup();
    await makeBackup({ db, cfg, log: say });
    if (new Date().getDay() === 0) restoreTest({ db, cfg, log: say });
    await ping(cfg, '', report.join('\n'));
  } catch (e) {
    say(`NIGHTLY JOB FAILED: ${e.message}`);
    await ping(cfg, '/fail', report.join('\n'));
  }
}

/** Milliseconds until the next HH:MM in the server's local time. */
export function msUntil(hhmm, from = new Date()) {
  const [h, m] = hhmm.split(':').map(Number);
  const next = new Date(from);
  next.setHours(h, m, 0, 0);
  if (next <= from) next.setDate(next.getDate() + 1);
  return next - from;
}

export function scheduleNightly(ctx) {
  const loop = () => {
    const ms = msUntil(ctx.cfg.backup.at);
    ctx.log?.(`next backup in ${Math.round(ms / 60000)} minutes (${ctx.cfg.backup.at})`);
    setTimeout(async () => { await nightly(ctx); loop(); }, ms).unref();
  };
  loop();
}
