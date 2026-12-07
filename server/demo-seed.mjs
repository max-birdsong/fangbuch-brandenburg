// Made-up anglers for a demo server, so "What's biting" and "All participants" have something to
// show. Run on the demo server only: node server/cli.mjs seed-demo (and remove-demo to clear them).
// Demo accounts use @demo.invalid addresses, so they are easy to find and can never receive email.
import { randomUUID } from 'node:crypto';

const DOMAIN = '@demo.invalid';
// [water id, name, typical fish per hour]
const WATERS = [
  ['oder-bei-frankfurt-oder', 'Oder bei Frankfurt (Oder)', 0.9], ['oder-bei-schwedt', 'Oder bei Schwedt', 0.7],
  ['oder-bei-eisenhuettenstadt', 'Oder bei Eisenhüttenstadt', 0.8], ['sacrower-see', 'Sacrower See', 0.5],
  ['havel-bei-potsdam', 'Havel bei Potsdam', 0.6], ['scharmuetzelsee', 'Scharmützelsee', 0.35]
];
const SPECIES = ['zander', 'zander', 'pike', 'perch', 'perch', 'roach', 'bream', 'asp', 'ide', 'wels', 'round_goby'];

export function seedDemo(db, data, { anglers = 14, days = 60, seed = 11 } = {}) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const now = Date.now();
  const t = new Date().toISOString();
  let trips = 0;
  for (let a = 1; a <= anglers; a++) {
    const user = { id: randomUUID() };
    db.prepare('insert into users (id, email, created_at, last_sign_in_at, last_seen_at) values (?, ?, ?, ?, ?)')
      .run(user.id, `angler${a}${DOMAIN}`, t, t, t);
    // Each demo angler sticks mostly to one or two waters, like real anglers.
    const home = [pick(WATERS), pick(WATERS)];
    const body = {
      profile: { lang: a % 3 === 0 ? 'pl' : 'de', years_fishing: 2 + Math.floor(rnd() * 40), home_country: a % 3 === 0 ? 'PL' : 'DE',
        club_status: pick(['active', 'active', 'passive', 'none']), has_fishing_exam: true, consent_version: 'demo', consent_at: t },
      trips: [], catches: []
    };
    const n = 3 + Math.floor(rnd() * 7);
    for (let k = 0; k < n; k++) {
      const [waterId, waterName, rate] = rnd() < 0.8 ? pick(home) : pick(WATERS);
      // The first two days of each angler fall in the current month, so "What's biting" shows this month.
      const monthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
      const start = k < 2
        ? new Date(monthStart + Math.floor(rnd() * Math.max(1, (now - monthStart) / 86_400_000)) * 86_400_000)
        : new Date(now - Math.floor(rnd() * days) * 86_400_000);
      start.setHours(6 + Math.floor(rnd() * 10), 0, 0, 0);
      const hours = 1.5 + rnd() * 4.5;
      const trip = randomUUID();
      body.trips.push({ id: trip, water_id: waterId, water_name: waterName, water_choice: 'gps', logged_live: true,
        started_at: start.toISOString(), ended_at: new Date(start.getTime() + hours * 3_600_000).toISOString(),
        method: pick(['spin', 'bottom', 'float', 'feeder']), platform: pick(['shore', 'shore', 'boat']),
        targets: ['zander'], satisfaction: 1 + Math.floor(rnd() * 5) });
      const fish = Math.floor(rnd() * rate * hours * 1.6);
      for (let j = 0; j < fish; j++) {
        body.catches.push({ id: randomUUID(), trip_id: trip, species: pick(SPECIES), count: 1, length_cm: 20 + Math.floor(rnd() * 50),
          kept: rnd() < 0.3, caught_at: start.toISOString() });
      }
      trips++;
    }
    data.sync(user, body);
  }
  return { anglers, trips };
}

export function removeDemo(db) {
  return db.prepare(`delete from users where email like ?`).run(`%${DOMAIN}`).changes;
}
