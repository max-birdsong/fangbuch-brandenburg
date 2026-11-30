// Maintenance commands. On Sliplane: open the service's console and run, for example,
//   node server/cli.mjs backup
//
//   backup                     make a backup now (and copy it off-site)
//   restore-test               check that the newest backup can be opened
//   list                       show the backups on this server
//   restore latest             replace ALL live data with the newest backup (asks first)
//   restore <file>             ... with a specific backup (file in the backups folder, or off-site name)
//   purge                      delete inactive accounts now (normally runs every night)
//   counts                     how many accounts, fishing days, catches
import { createInterface } from 'node:readline/promises';
import { existsSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { loadConfig } from './config.mjs';
import { openDb } from './db.mjs';
import { listBackups, makeBackup, restore, restoreTest, s3Get } from './backup.mjs';
import { createData } from './data.mjs';

const [cmd, arg] = process.argv.slice(2);
const cfg = loadConfig();
const db = openDb(cfg.dbFile);

async function confirm(question) {
  if (process.env.RESTORE_YES === '1') return true;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(question);
  rl.close();
  return a.trim() === 'RESTORE';
}

try {
  switch (cmd) {
    case 'backup':
      await makeBackup({ db, cfg });
      break;
    case 'restore-test':
      restoreTest({ db, cfg });
      break;
    case 'list':
      for (const f of listBackups(cfg.backupDir)) console.log(basename(f));
      break;
    case 'restore': {
      if (!arg) throw new Error('say which backup: restore latest, or restore <file name>');
      let file = arg === 'latest' ? listBackups(cfg.backupDir).at(-1) : [arg, join(cfg.backupDir, arg)].find((f) => existsSync(f));
      if (!file && arg !== 'latest' && cfg.backup.s3) {
        console.log(`fetching ${arg} from off-site storage`);
        file = join(cfg.backupDir, basename(arg));
        writeFileSync(file, await s3Get(cfg.backup.s3, cfg.backup.s3.prefix + basename(arg)));
      }
      if (!file) throw new Error(`backup not found: ${arg}`);
      console.log(`This replaces ALL accounts and catch data on the server with ${basename(file)}.`);
      if (!(await confirm('Type RESTORE to continue: '))) { console.log('Cancelled.'); break; }
      restore({ db, cfg, file });
      break;
    }
    case 'purge':
      console.log(`accounts deleted: ${createData({ db, cfg }).purgeInactive()}`);
      break;
    case 'counts':
      for (const t of ['users', 'profiles', 'trips', 'catches', 'survey_responses', 'archive_trips'])
        console.log(`${t}: ${db.prepare(`select count(*) n from ${t}`).get().n}`);
      break;
    default:
      console.log((await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 12).join('\n'));
  }
} catch (e) {
  console.error('Error:', e.message);
  process.exitCode = 1;
} finally {
  db.close();
}
