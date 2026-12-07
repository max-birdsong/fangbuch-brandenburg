import { useEffect, useRef, useState } from 'react';
import { go, useLang } from '../app';
import { TopBar } from '../components/ui';
import { errorCode, hasSession, sendLoginCode, verifyLoginCode } from '../lib/auth';

const RESEND_AFTER_S = 60;

// Sign-in in two steps: email address, then "check your inbox". The second screen continues by
// itself once the link in the email is tapped (on this phone or anywhere else), so there is no
// "I tapped the link" button. The 6-digit code is the fallback, always visible.
export function SignIn() {
  const { t, lang } = useLang();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [demoCode, setDemoCode] = useState<string | undefined>();
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const [linkFailed] = useState(() => {
    try { const v = sessionStorage.getItem('captura-link-failed') === '1'; sessionStorage.removeItem('captura-link-failed'); return v; } catch { return false; }
  });

  const message = (e: unknown) => {
    const c = errorCode(e);
    return !navigator.onLine ? t('errorOffline')
      : c === 'wait_a_minute' ? t('errorWait')
      : c === 'wrong_code' ? t('errorWrongCode')
      : c === 'code_expired' || c === 'too_many_attempts' ? t('errorCodeExpired')
      : c === 'server_busy' || c === 'too_many_requests' ? t('errorBusy')
      : t('errorGeneric');
  };

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const dc = await sendLoginCode(email.trim(), lang);
      setDemoCode(dc);
      setCode(dc ?? '');
      setSent(true);
      setWait(RESEND_AFTER_S);
    } catch (e) {
      console.warn(e);
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await verifyLoginCode(email.trim(), value);
      go('', true);
    } catch (e) {
      console.warn(e);
      setErr(message(e));
      setBusy(false);
    }
  };

  // Resend countdown.
  useEffect(() => {
    if (!sent || wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [sent, wait]);

  // Continue by itself once the link was tapped (checks every 3 s, and when the app comes back
  // to the front, e.g. after switching to the mail app and back).
  useEffect(() => {
    if (!sent || demoCode) return;
    let stop = false;
    const check = async () => {
      if (stop || document.hidden) return;
      try {
        if (await hasSession()) { stop = true; go('', true); }
      } catch { /* expired or offline: the code still works */ }
    };
    const id = setInterval(check, 3000);
    document.addEventListener('visibilitychange', check);
    return () => { stop = true; clearInterval(id); document.removeEventListener('visibilitychange', check); };
  }, [sent, demoCode]);

  if (!sent) {
    return (
      <main className="screen signin">
        <TopBar title="" backTo="welcome" />
        <div className="content stack-lg">
          {linkFailed && <p className="notice" role="alert">{t('linkFailed')}</p>}
          <div className="stack-sm">
            <h1 className="signin-title">{t('signInTitle')}</h1>
            <p className="muted">{t('signInIntro')}</p>
          </div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label className="input-label">
              {t('email')}
              <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn primary big" disabled={busy}>{busy ? t('sending') : t('sendCode')}</button>
          </form>
          {err && <p className="error" role="alert">{err}</p>}
        </div>
      </main>
    );
  }

  return (
    <main className="screen signin">
      <TopBar title="" onBack={() => { setSent(false); setErr(null); setCode(''); }} />
      <div className="content stack-lg">
        <div className="inbox-head">
          <svg className="inbox-icon" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <rect x="6" y="14" width="52" height="38" rx="8" fill="var(--teal-pale)" stroke="var(--teal)" strokeWidth="2.5" />
            <path d="M8 18 L32 36 L56 18" fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinejoin="round" />
            <circle cx="52" cy="16" r="8" fill="var(--accent)" />
          </svg>
          <h1 className="signin-title">{demoCode ? t('demoInboxTitle') : t('inboxTitle')}</h1>
          {demoCode ? (
            <p className="demo-note">{t('demoCodeNote')}</p>
          ) : (
            <p className="muted">
              {t('inboxText1')} <strong className="ink">{email.trim()}</strong>. {t('inboxText2')}
            </p>
          )}
          {!demoCode && (
            <p className="waiting" role="status"><span className="dot-pulse" aria-hidden="true" />{t('inboxWaiting')}</p>
          )}
        </div>

        <form
          className="stack-sm code-form"
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
        >
          <label className="input-label" htmlFor="otp">{t('codeLabel')}</label>
          <input
            id="otp"
            ref={codeRef}
            className="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            placeholder="······"
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              setErr(null);
              if (v.length === 6) void verify(v);
            }}
          />
          <button className="btn primary big" disabled={busy || code.length !== 6}>{t('confirm')}</button>
        </form>

        {err && <p className="error" role="alert">{err}</p>}

        {!demoCode && (
          <div className="inbox-help stack-sm">
            <p className="muted small">{t('inboxSpam')}</p>
            <div className="row gap">
              <button type="button" className="link-btn" disabled={wait > 0 || busy} onClick={() => void send()}>
                {wait > 0 ? t('resendIn', { s: wait }) : t('resend')}
              </button>
              <span className="muted small" aria-hidden="true">·</span>
              <button type="button" className="link-btn" onClick={() => { setSent(false); setErr(null); setCode(''); }}>
                {t('otherEmail')}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
