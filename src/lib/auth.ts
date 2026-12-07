// Accounts: anglers sign up with their email address (code or link by email, no password) before
// they start. The same step signs them in again on a new phone.
import { useEffect, useState } from 'react';
import { api, ApiError, getSession, hasServer, onSession, setSession, type Session } from './api';
import { adoptSession, pullAll, syncNow } from './sync';
import { wipeLocal } from './db';

export function useSession() {
  const [session, set] = useState<Session | null>(getSession());
  useEffect(() => onSession(set), []);
  return { session, ready: true };
}

// The "claim" token from the last code request: lets this phone pick up its session after the
// link in the email was opened in another browser.
const CLAIM = 'captura-claim';

async function started(s: Session) {
  setSession(s);
  await adoptSession(s.user.id);
}

/** Sends the sign-in email. On a demo server nothing is emailed and the code comes back here. */
export async function sendLoginCode(email: string, lang?: string): Promise<string | undefined> {
  const { claim, demoCode } = await api<{ claim: string; demoCode?: string }>('POST', 'auth/code', { email, lang });
  try { sessionStorage.setItem(CLAIM, claim); } catch { /* ignore */ }
  return demoCode;
}

export async function verifyLoginCode(email: string, code: string) {
  await started(await api<Session>('POST', 'auth/verify', { email, code }));
}

/** Called on start when the app was opened from the link in the email (?login=...). */
export async function signInWithLink(token: string) {
  await started(await api<Session>('POST', 'auth/link', { token }));
}

/** After "I tapped the link": signed in already (same browser), or pick up the session now. */
export async function hasSession(): Promise<boolean> {
  const s = getSession();
  if (s) {
    await adoptSession(s.user.id);
    return true;
  }
  let claim: string | null = null;
  try { claim = sessionStorage.getItem(CLAIM); } catch { /* ignore */ }
  if (!claim) return false;
  try {
    await started(await api<Session>('POST', 'auth/claim', { claim }));
    try { sessionStorage.removeItem(CLAIM); } catch { /* ignore */ }
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return false; // link not opened yet
    throw e;
  }
}

/** Error code from the server, for a friendlier message. */
export const errorCode = (e: unknown) => (e instanceof ApiError ? e.code : null);

export async function signOut() {
  await syncNow();
  if (hasServer && getSession()) await api('POST', 'auth/signout').catch(() => {});
  setSession(null);
  await wipeLocal();
}

export async function deleteAccount() {
  // Signed out: the account on the server can't be reached, so don't pretend it was deleted.
  if (hasServer && !getSession()) throw new ApiError(401, 'not_signed_in');
  if (hasServer) await api('DELETE', 'me');
  setSession(null);
  await wipeLocal();
}

export { pullAll };
