// Sign-in emails. Texts in German, Polish and English in one email (the server does not know
// the angler's language before sign-in). Polish text: draft, to be checked by a native speaker.
import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function signInEmail({ code, link }) {
  // The link comes first: most anglers just tap it. The code is the fallback for when the email
  // opens in another app or on a computer.
  const subject = `CatchCounter: Anmelden / Zaloguj się / Sign in (Code ${code})`;
  const text = [
    `Tippe auf diesen Link, um dich bei CatchCounter anzumelden: ${link}`,
    `Oder gib diesen Code in der App ein: ${code}`,
    '',
    `Kliknij ten link, aby zalogować się do CatchCounter: ${link}`,
    `Albo wpisz ten kod w aplikacji: ${code}`,
    '',
    `Tap this link to sign in to CatchCounter: ${link}`,
    `Or enter this code in the app: ${code}`,
    '',
    'Du hast das nicht angefordert? Dann ignoriere diese E-Mail. / Nie prosiłeś o to? Zignoruj tę wiadomość. / Didn\'t ask for this? Just ignore it.',
    'Link und Code gelten 1 Stunde. / Link i kod są ważne 1 godzinę. / The link and code are valid for 1 hour.',
    'Institut für Binnenfischerei e.V. Potsdam-Sacrow'
  ].join('\n');
  const button = (label) => `<a href="${esc(link)}" style="display:inline-block;background:#E9A23B;color:#1B1405;font-weight:bold;font-size:17px;text-decoration:none;padding:12px 22px;border-radius:10px">${label}</a>`;
  const block = (intro, label, codeLine) => `<p style="margin:18px 0 10px">${intro}</p>
<p style="margin:0 0 10px">${button(label)}</p>
<p style="margin:0;font-size:14px;color:#567">${codeLine} <b style="letter-spacing:2px;color:#0E3B45">${esc(code)}</b></p>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;color:#0E3B45">
<p style="font-size:18px;font-weight:bold">CatchCounter · Fangbuch für Referenzangler:innen</p>
${block('Tippe auf den Knopf, um dich anzumelden:', 'In CatchCounter anmelden', 'Oder gib diesen Code in der App ein:')}
<hr style="border:none;border-top:1px solid #ccd;margin:20px 0 0">
${block('Kliknij przycisk, aby się zalogować:', 'Zaloguj się do CatchCounter', 'Albo wpisz ten kod w aplikacji:')}
<hr style="border:none;border-top:1px solid #ccd;margin:20px 0 0">
${block('Tap the button to sign in:', 'Sign in to CatchCounter', 'Or enter this code in the app:')}
<hr style="border:none;border-top:1px solid #ccd;margin:20px 0 12px">
<p style="font-size:12px;color:#567">Du hast das nicht angefordert? Dann ignoriere diese E-Mail. / Nie prosiłeś o to? Zignoruj tę wiadomość. / Didn't ask for this? Just ignore it.<br>
Link und Code gelten 1 Stunde. / Link i kod są ważne 1 godzinę. / The link and code are valid for 1 hour.<br>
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
