// Talking to the ScienceAngler server (server/ in this repository), which lives at the same address
// as the app. The session token from signing in is kept on the phone (localStorage).
import { trySession } from './demo';

/** Demo build (GitHub Pages, VITE_DEMO=1) or "try without an account": no server, data stays on the phone. */
export const isDemo = import.meta.env.VITE_DEMO === '1' || trySession;
export const isTryMode = trySession;
export const hasServer = !isDemo;

export interface User { id: string; email: string; isAdmin: boolean }
export interface Session { token: string; user: User }

const KEY = 'captura-session';
const load = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
};
let session: Session | null = hasServer ? load() : null;
const listeners = new Set<(s: Session | null) => void>();

export const getSession = () => session;
export function setSession(s: Session | null) {
  session = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch { /* private mode: session lasts until the page closes */ }
  listeners.forEach((l) => l(s));
}
export function onSession(l: (s: Session | null) => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
// Another tab signed in or out (e.g. the sign-in link opened in a new tab).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { session = load(); listeners.forEach((l) => l(session)); }
  });
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

/** Calls the server. Throws ApiError for refused requests; signs out if the session is no longer valid. */
export async function api<T = unknown>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  if (!hasServer) throw new ApiError(0, 'demo');
  const res = await fetch(`${import.meta.env.BASE_URL}api/${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(session ? { authorization: `Bearer ${session.token}` } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && session) setSession(null);
    throw new ApiError(res.status, (data as { error?: string }).error ?? 'error');
  }
  return data as T;
}

// Demo server (DEMO_SERVER=1 on the server): sign-in codes come back in the app and every screen
// says "demo". Remembered for the session so the bar shows at once after the first check.
const DEMO_KEY = 'captura-demo-server';
let demoServer = (() => { try { return sessionStorage.getItem(DEMO_KEY) === '1'; } catch { return false; } })();
export const isDemoServer = () => demoServer;
export async function checkDemoServer(): Promise<boolean> {
  if (!hasServer) return false;
  try {
    demoServer = !!(await api<{ demo?: boolean }>('GET', 'info')).demo;
    try { sessionStorage.setItem(DEMO_KEY, demoServer ? '1' : '0'); } catch { /* ignore */ }
  } catch { /* offline: keep the last answer */ }
  return demoServer;
}
