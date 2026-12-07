// All settings come from environment variables. deploy/.env.example lists and explains them.
import { join } from 'node:path';

const list = (s) => (s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const int = (s, d) => (s === undefined || s === '' ? d : Number.parseInt(s, 10));

export function loadConfig(env = process.env) {
  const dataDir = env.DATA_DIR || './data';
  const cfg = {
    port: int(env.PORT, 8080),
    appUrl: (env.APP_URL || 'http://localhost:8080').replace(/\/$/, ''),
    production: env.NODE_ENV === 'production',
    // Demo server: sign-in codes are shown in the app instead of emailed, and every screen says
    // "demo". Only for trying the app with made-up entries (e.g. Sliplane's free 48-hour server).
    // Never on the real server: anyone could sign in with any email address.
    demo: env.DEMO_SERVER === '1',
    dataDir,
    dbFile: join(dataDir, 'captura.db'),
    backupDir: join(dataDir, 'backups'),
    staticDir: env.STATIC_DIR || './dist',
    adminEmails: list(env.ADMIN_EMAILS),
    // Years without using the app after which an account is deleted (fishing data kept anonymously).
    // Must match RETENTION_YEARS in src/config.ts, which the privacy text shows.
    retentionYears: int(env.RETENTION_YEARS, 3),
    smtp: {
      host: env.SMTP_HOST || '',
      port: int(env.SMTP_PORT, 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM || 'captura@example.org',
      fromName: env.SMTP_SENDER_NAME || 'ScienceAngler (IfB)'
    },
    emailsPerHour: int(env.EMAIL_RATE_LIMIT_PER_HOUR, 300),
    backup: {
      at: env.BACKUP_AT || '02:30',
      keepDays: int(env.BACKUP_KEEP_DAYS, 14),
      passphrase: env.BACKUP_PASSPHRASE || '',
      s3: env.OFFSITE_S3_BUCKET
        ? {
            endpoint: (env.OFFSITE_S3_ENDPOINT || '').replace(/\/$/, ''),
            region: env.OFFSITE_S3_REGION || 'eu-central-1',
            bucket: env.OFFSITE_S3_BUCKET,
            prefix: env.OFFSITE_S3_PREFIX || 'captura/',
            accessKey: env.OFFSITE_S3_ACCESS_KEY || '',
            secretKey: env.OFFSITE_S3_SECRET_KEY || ''
          }
        : null
    },
    healthcheckUrl: env.HEALTHCHECK_URL || ''
  };
  return cfg;
}

/** Problems that should stop a production server from starting. */
export function configProblems(cfg) {
  const p = [];
  if (!cfg.production) return p;
  if (!/^https:\/\//.test(cfg.appUrl)) p.push('APP_URL must start with https://');
  if (!cfg.smtp.host && !cfg.demo) p.push('SMTP_HOST is not set (nobody could sign in)');
  if (cfg.backup.passphrase.length < 20) p.push('BACKUP_PASSPHRASE must be at least 20 characters');
  if (!(cfg.retentionYears >= 1)) p.push('RETENTION_YEARS must be a whole number of years (1 or more)');
  return p;
}
