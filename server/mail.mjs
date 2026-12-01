// Sign-in emails. Texts in German, Polish and English in one email (the server does not know
// the angler's language before sign-in). Polish text: draft, to be checked by a native speaker.
import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function signInEmail({ code, link }) {
  const subject = `CatchCounter: ${code} ist dein Code / Twój kod / Your code`;
  const text = [
    `Dein Code für CatchCounter: ${code}`,
    `Gib ihn in der App ein oder öffne diesen Link: ${link}`,
    '',
    `Twój kod do CatchCounter: ${code}`,
    `Wpisz go w aplikacji lub otwórz link: ${link}`,
    '',
    `Your CatchCounter code: ${code}`,
    `Enter it in the app or open this link: ${link}`,
    '',
    'Du hast das nicht angefordert? Dann ignoriere diese E-Mail. / Nie prosiłeś o to? Zignoruj tę wiadomość. / Didn\'t ask for this? Just ignore it.',
    'Der Code gilt 1 Stunde. / Kod jest ważny 1 godzinę. / The code is valid for 1 hour.',
    'Institut für Binnenfischerei e.V. Potsdam-Sacrow'
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;color:#0E3B45">
<p style="font-size:18px;font-weight:bold">CatchCounter · Fangbuch für Referenzangler:innen</p>
<p>Dein Code für CatchCounter:</p>
<p style="font-size:30px;letter-spacing:5px;font-weight:bold">${esc(code)}</p>
<p>Gib ihn in der App ein, oder tippe hier: <a href="${esc(link)}">In CatchCounter anmelden</a></p>
<hr style="border:none;border-top:1px solid #ccd">
<p>Twój kod do CatchCounter: <b>${esc(code)}</b><br>Wpisz go w aplikacji lub kliknij: <a href="${esc(link)}">Zaloguj się do CatchCounter</a></p>
<p>Your CatchCounter code: <b>${esc(code)}</b><br>Enter it in the app, or tap: <a href="${esc(link)}">Sign in to CatchCounter</a></p>
<hr style="border:none;border-top:1px solid #ccd">
<p style="font-size:12px;color:#567">Du hast das nicht angefordert? Dann ignoriere diese E-Mail. / Nie prosiłeś o to? Zignoruj tę wiadomość. / Didn't ask for this? Just ignore it.<br>
Der Code gilt 1 Stunde. / Kod jest ważny 1 godzinę. / The code is valid for 1 hour.<br>
Institut für Binnenfischerei e.V. Potsdam-Sacrow</p></div>`;
  return { subject, text, html };
}

/** Returns send({to, subject, text, html}). Without SMTP_HOST (local testing) emails are printed. */
export function createMailer(smtp, log = console.log) {
  if (!smtp.host) {
    return async (msg) => log(`\n--- email to ${msg.to} (SMTP_HOST not set, not sent) ---\n${msg.subject}\n${msg.text}\n---`);
  }
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined
  });
  return async (msg) => {
    await transport.sendMail({ from: { name: smtp.fromName, address: smtp.from }, ...msg });
  };
}
