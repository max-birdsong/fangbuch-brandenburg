// Sign-in emails, in the angler's language (German, English or Polish).
// Polish text: draft, to be checked by a native speaker.
import nodemailer from 'nodemailer';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// One language per email: the app sends the angler's language with the request.
const T = {
  de: {
    subject: 'Dein Anmeldelink für ScienceAngler',
    sub: 'Fangbuch für Referenzangler:innen',
    title: 'Bei ScienceAngler anmelden',
    intro: 'Tippe auf den Knopf, um dich anzumelden. Der Link funktioniert einmal und gilt 1 Stunde.',
    button: 'Jetzt anmelden',
    or: 'Oder gib diesen Code in der App ein:',
    why: 'Du bekommst diese E-Mail, weil diese Adresse in ScienceAngler eingegeben wurde. Warst du das nicht? Dann ignoriere die E-Mail einfach, es passiert nichts.',
    org: 'ScienceAngler ist ein Forschungsprojekt des Instituts für Binnenfischerei e.V. Potsdam-Sacrow.'
  },
  en: {
    subject: 'Your ScienceAngler sign-in link',
    sub: 'Reference Angler Logbook',
    title: 'Sign in to ScienceAngler',
    intro: 'Tap the button to sign in. The link works once and is valid for 1 hour.',
    button: 'Sign in',
    or: 'Or enter this code in the app:',
    why: 'You are receiving this email because this address was entered in ScienceAngler. If that wasn\'t you, just ignore it and nothing will happen.',
    org: 'ScienceAngler is a research project of the Institute of Inland Fisheries e.V. Potsdam-Sacrow.'
  },
  pl: {
    subject: 'Twój link do logowania w ScienceAngler',
    sub: 'Dziennik wędkarzy referencyjnych',
    title: 'Zaloguj się do ScienceAngler',
    intro: 'Kliknij przycisk, aby się zalogować. Link działa jeden raz i jest ważny przez 1 godzinę.',
    button: 'Zaloguj się',
    or: 'Albo wpisz ten kod w aplikacji:',
    why: 'Otrzymujesz tę wiadomość, ponieważ ten adres został wpisany w ScienceAngler. Jeśli to nie Ty, po prostu ją zignoruj, nic się nie stanie.',
    org: 'ScienceAngler to projekt badawczy Instytutu Rybactwa Śródlądowego (Institut für Binnenfischerei e.V.) w Poczdamie.'
  }
};

export function signInEmail({ code, link, lang }) {
  const L = T[lang] ?? T.de;
  const text = [
    L.title,
    '',
    L.intro,
    link,
    '',
    `${L.or} ${code}`,
    '',
    '--',
    L.why,
    L.org,
    'https://www.ifb-potsdam.de'
  ].join('\n');
  const html = `<!doctype html><html lang="${lang in T ? lang : 'de'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(L.subject)}</title></head>
<body style="margin:0;padding:0;background:#F3F6F6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(L.or)} ${esc(code)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F6F6"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;font-family:Helvetica,Arial,sans-serif;color:#0E2A33">
<tr><td style="background:#0E3B45;border-radius:14px 14px 0 0;padding:20px 28px">
  <div style="font-size:20px;font-weight:bold;color:#ffffff">ScienceAngler</div>
  <div style="font-size:13px;color:#9CCBD3;margin-top:2px">${esc(L.sub)}</div>
</td></tr>
<tr><td style="background:#ffffff;padding:28px 28px 8px">
  <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0E2A33">${esc(L.title)}</h1>
  <p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:#4A6A72">${esc(L.intro)}</p>
  <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#0E3B45">
    <a href="${esc(link)}" style="display:inline-block;padding:14px 32px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px">${esc(L.button)}</a>
  </td></tr></table>
</td></tr>
<tr><td style="background:#ffffff;padding:24px 28px 28px">
  <p style="margin:0 0 8px;font-size:14px;color:#4A6A72">${esc(L.or)}</p>
  <div style="display:inline-block;padding:10px 18px;border-radius:10px;background:#F3F6F6;border:1px solid #D5E0E2;font-family:'Courier New',monospace;font-size:26px;font-weight:bold;letter-spacing:6px;color:#0E2A33">${esc(code)}</div>
</td></tr>
<tr><td style="background:#ffffff;border-top:1px solid #D5E0E2;border-radius:0 0 14px 14px;padding:18px 28px 22px">
  <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#7A9095">${esc(L.why)}</p>
  <p style="margin:0;font-size:12px;line-height:1.5;color:#7A9095">${esc(L.org)} <a href="https://www.ifb-potsdam.de" style="color:#1F7A8C">ifb-potsdam.de</a></p>
</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: L.subject, text, html };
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
