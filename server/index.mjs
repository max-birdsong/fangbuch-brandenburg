// Starts ScienceAngler: `node server/index.mjs` (or `npm start`). Settings: environment variables,
// see deploy/.env.example.
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { loadConfig, configProblems } from './config.mjs';
import { openDb } from './db.mjs';
import { createMailer } from './mail.mjs';
import { createApp } from './app.mjs';
import { scheduleNightly } from './jobs.mjs';

const cfg = loadConfig();
const problems = configProblems(cfg);
if (problems.length) {
  console.error('ScienceAngler cannot start:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
if (cfg.demo) console.warn('WARNING: DEMO_SERVER=1. Sign-in codes are shown in the app, not emailed. Test data only, never the real server.');
if (!cfg.backup.s3) console.warn('WARNING: OFFSITE_S3_BUCKET is not set, backups stay on this server only');
if (!cfg.healthcheckUrl) console.warn('WARNING: HEALTHCHECK_URL is not set, nobody is told if backups stop');

mkdirSync(cfg.dataDir, { recursive: true });
const db = openDb(cfg.dbFile);
const app = createApp({ cfg, db, sendMail: createMailer(cfg.smtp) });

const server = createServer(app.handle);
server.listen(cfg.port, () => {
  console.log(`ScienceAngler running on port ${cfg.port} for ${cfg.appUrl} (database ${cfg.dbFile}, ${cfg.adminEmails.length} admins)`);
});
scheduleNightly({ db, cfg, data: app.data, auth: app.auth, log: console.log });

const stop = () => {
  console.log('stopping');
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
