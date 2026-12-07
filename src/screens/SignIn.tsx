import { useState } from 'react';
import { go, useLang } from '../app';
import { TopBar } from '../components/ui';
import { errorCode, hasSession, sendLoginCode, verifyLoginCode } from '../lib/auth';

export function SignIn() {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [demoCode, setDemoCode] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      console.warn(e);
      const code = errorCode(e);
      setErr(
        !navigator.onLine ? t('errorOffline')
          : code === 'wait_a_minute' ? t('errorWait')
          : code === 'wrong_code' ? t('errorWrongCode')
          : code === 'code_expired' || code === 'too_many_attempts' ? t('errorCodeExpired')
          : code === 'server_busy' || code === 'too_many_requests' ? t('errorBusy')
          : t('errorGeneric')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="screen">
      <TopBar title={t('signInTitle')} backTo="welcome" />
      <div className="content stack">
        {!sent ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const dc = await sendLoginCode(email.trim());
                if (dc) { setDemoCode(dc); setCode(dc); }
                setSent(true);
              });
            }}
          >
            <p>{t('signInIntro')}</p>
            <label className="input-label">
              {t('email')}
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn primary big" disabled={busy}>{t('sendCode')}</button>
          </form>
        ) : (
          <div className="stack">
            {demoCode ? <p className="demo-note">{t('demoCodeNote')}</p> : <p>{t('codeSent', { email })}</p>}
            {!demoCode && <button
              className="btn primary big"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (await hasSession()) go('', true);
                  else setErr(t('notYetConfirmed'));
                })
              }
            >
              {t('linkDone')}
            </button>}
            <details className="stack-sm" open={!!demoCode}>
              <summary className="link-btn">{t('orCode')}</summary>
              <form
                className="stack-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await verifyLoginCode(email.trim(), code.trim());
                    go('', true);
                  });
                }}
              >
                <label className="input-label">
                  {t('code')}
                  <input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
                </label>
                <button className="btn secondary" disabled={busy}>{t('confirm')}</button>
              </form>
            </details>
          </div>
        )}
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    </main>
  );
}
