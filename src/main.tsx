import { StrictMode, useEffect, useState } from 'react';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';
import { ConfirmProvider, LangProvider, useLang, useRoute } from './app';
import { signInWithLink, useSession } from './lib/auth';
import { useProfile } from './lib/hooks';
import { adoptSession, startAutoSync } from './lib/sync';
import { loadWaters } from './lib/waters';
import { checkDemoServer, getSession, hasServer, isDemo, isDemoServer, isTryMode } from './lib/api';
import { exitDemo } from './lib/demo';
import { seedDemo } from './lib/demoSeed';
import { Welcome } from './screens/Welcome';
import { SignIn } from './screens/SignIn';
import { ProfileForm } from './screens/ProfileForm';
import { Home } from './screens/Home';
import { Catches } from './screens/Catches';
import { Profile } from './screens/Profile';
import { Privacy } from './screens/Privacy';
import { Survey, SurveyThanks } from './screens/Survey';
import { Admin } from './screens/Admin';
import { TripForm } from './screens/TripForm';
import { Saved } from './screens/Saved';

function DemoBar() {
  const { t } = useLang();
  if (!isTryMode) return null;
  return (
    <div className="demo-bar" role="status">
      <span>{t('demoBar')}</span>
      <button type="button" onClick={() => void exitDemo()}>{t('demoExit')}</button>
    </div>
  );
}

function DemoServerBar() {
  const { t } = useLang();
  const [on, setOn] = useState(isDemoServer());
  useEffect(() => { void checkDemoServer().then(setOn); }, []);
  if (!on) return null;
  return <div className="demo-bar" role="status"><span>{t('demoServerBar')}</span></div>;
}

function Router() {
  const r = useRoute();
  const profile = useProfile();
  const { session, ready } = useSession();

  useEffect(() => {
    if (session?.user.id) void adoptSession(session.user.id);
  }, [session?.user.id]);

  if (profile === undefined || !ready) return null; // loading local DB and session (a few ms)

  // Pages reachable without a profile.
  if (r[0] === 'privacy') return <Privacy />;
  if (r[0] === 'signin') return <SignIn />;
  // No profile yet: sign up with email first, then the one-time profile. (The demo build has no
  // server, so it goes straight to the profile.)
  if (!profile) {
    if (session || (isDemo && r[0] === 'onboarding')) return <ProfileForm mode="onboarding" />;
    return <Welcome />;
  }

  switch (r[0]) {
    case 'new':
      return <TripForm key="new" />;
    case 'trip':
      return <TripForm key={r[1]} id={r[1]} />;
    case 'saved':
      return <Saved tripId={r[1]} />;
    case 'catches':
      return <Catches />;
    case 'profile':
      return r[1] === 'edit' ? <ProfileForm mode="edit" /> : <Profile />;
    case 'admin':
      return <Admin />;
    case 'survey':
      return r[1] === 'thanks' ? <SurveyThanks /> : <Survey />;
    default:
      return <Home />;
  }
}

// Opened from the sign-in link in the email (?login=...): sign in, then go to the start screen.
// If the link is old or used, the angler simply lands on the start screen and can ask for a code.
const loginToken = new URLSearchParams(location.search).get('login');
if (loginToken) {
  history.replaceState(null, '', `${location.pathname}#/`);
  if (hasServer) void signInWithLink(loginToken)
    .catch((e) => {
      console.warn('Sign-in link not valid', e);
      // Not signed in by an old or used link: say so on the sign-in screen instead of silently
      // showing the start screen.
      try { sessionStorage.setItem('captura-link-failed', '1'); } catch { /* ignore */ }
      if (!getSession()) history.replaceState(null, '', `${location.pathname}#/signin`);
    })
    .finally(() => dispatchEvent(new HashChangeEvent('hashchange')));
}

registerSW({ immediate: true });
if (isTryMode) void seedDemo();
startAutoSync();
// Fetch the water list right away (not only when a day is opened), so it is on the phone even if the
// signal drops before the first fishing day is entered.
setTimeout(() => void loadWaters().catch(() => {}), 1500);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <ConfirmProvider>
        <DemoBar />
        <DemoServerBar />
        <Router />
      </ConfirmProvider>
    </LangProvider>
  </StrictMode>
);
