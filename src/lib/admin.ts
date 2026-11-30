// Data for the research dashboard (#/admin).
// Admins (ADMIN_EMAILS on the server) get every angler's data from the server.
// Everyone else, and demo mode, sees only the data on this device, so the page is safe to open.
import { db, getKV, surveyKey, type Profile, type SurveyResponse } from './db';
import { api, getSession, hasServer } from './api';
import { SURVEY } from '../data/survey';

export interface ATrip {
  id: string;
  userId: string;
  waterId: string | null;
  waterName: string;
  startedAt: string;
  endedAt: string | null;
  method: string | null;
  platform: string | null;
  satisfaction: number | null;
  loggedLive: boolean;
}
export interface ACatch {
  tripId: string;
  species: string;
  count: number;
  lengthCm: number | null;
  kept: boolean;
}
export interface ASurvey {
  userId: string;
  answers: Record<string, number | string>;
  completedAt: string | null;
}
export interface AProfile {
  userId: string;
  homeCountry: string | null;
  homePostcode: string | null;
  clubStatus: string | null;
  yearsFishing: number | null;
}
export interface AdminData {
  source: 'all' | 'own' | 'example';
  trips: ATrip[];
  catches: ACatch[];
  surveys: ASurvey[];
  profiles: AProfile[];
  loadedAt: Date;
}

export async function isAdmin(): Promise<boolean> {
  if (!hasServer || !getSession()) return false;
  // Ask the server each time: who is an admin is set on the server (ADMIN_EMAILS).
  const { user } = await api<{ user: { isAdmin: boolean } }>('GET', 'me');
  return user.isAdmin;
}

async function loadAll(): Promise<AdminData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = await api<{ trips: any[]; catches: any[]; surveys: any[]; profiles: any[] }>('GET', `admin/data?survey=${encodeURIComponent(SURVEY.id)}`);
  return {
    source: 'all',
    trips: d.trips.map((r) => ({
      id: r.id, userId: r.user_id, waterId: r.water_id, waterName: r.water_name, startedAt: r.started_at,
      endedAt: r.ended_at, method: r.method, platform: r.platform, satisfaction: r.satisfaction, loggedLive: r.logged_live
    })),
    catches: d.catches.map((r) => ({ tripId: r.trip_id, species: r.species, count: r.count, lengthCm: r.length_cm, kept: r.kept })),
    surveys: d.surveys.map((r) => ({ userId: r.user_id, answers: r.answers ?? {}, completedAt: r.completed_at })),
    profiles: d.profiles.map((r) => ({ userId: r.id, homeCountry: r.home_country, homePostcode: r.home_postcode, clubStatus: r.club_status, yearsFishing: r.years_fishing })),
    loadedAt: new Date()
  };
}

/** Full research exports from the server (incl. the anonymous archive), as CSV text. */
export async function adminExport(name: 'trips' | 'catches' | 'survey'): Promise<string> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/export/${name}.csv`, { headers: { authorization: `Bearer ${getSession()?.token}` } });
  if (!res.ok) throw new Error(`export failed (${res.status})`);
  return res.text();
}

async function loadOwn(): Promise<AdminData> {
  const me = 'me';
  const trips = (await db.trips.toArray()).filter((t) => !t.deleted);
  const ids = new Set(trips.map((t) => t.id));
  const catches = (await db.catches.toArray()).filter((c) => !c.deleted && ids.has(c.tripId));
  const survey = await getKV<SurveyResponse | null>(surveyKey(SURVEY.id), null);
  const profile = await getKV<Profile | null>('profile', null);
  return {
    source: 'own',
    trips: trips.map((t) => ({
      id: t.id, userId: me, waterId: t.waterId, waterName: t.waterOther || t.waterName, startedAt: t.startedAt,
      endedAt: t.endedAt, method: t.method, platform: t.platform, satisfaction: t.satisfaction, loggedLive: t.loggedLive
    })),
    catches: catches.map((c) => ({ tripId: c.tripId, species: c.species, count: c.count, lengthCm: c.lengthCm, kept: c.kept })),
    surveys: survey ? [{ userId: me, answers: survey.answers, completedAt: survey.completedAt }] : [],
    profiles: profile ? [{ userId: me, homeCountry: profile.homeCountry, homePostcode: profile.homePostcode, clubStatus: profile.clubStatus, yearsFishing: profile.yearsFishing }] : [],
    loadedAt: new Date()
  };
}

export async function loadAdminData(): Promise<AdminData> {
  if (await isAdmin().catch(() => false)) return loadAll();
  return loadOwn();
}
