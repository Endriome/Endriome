// Sends email over normal HTTPS. Render's free plan blocks the classic email ports (25, 465, 587), so SMTP is not used.
const E = process.env;
const provider = E.EMAIL_SCRIPT_URL ? 'gmail' : E.BREVO_API_KEY ? 'brevo' : E.RESEND_API_KEY ? 'resend' : null;
const wrap = (title, inner) => `<div style="background:#f1eaff;padding:32px 12px;font-family:Arial,Helvetica,sans-serif;color:#1d0d3a"><div style="max-width:460px;margin:auto;background:#fff;border-radius:16px;overflow:hidden"><div style="background:#7a3cff;color:#fff;font-size:24px;font-weight:bold;padding:20px 28px">Endriome</div><div style="padding:28px"><h1 style="font-size:20px;margin:0 0 12px">${title}</h1>${inner}<p style="font-size:13px;color:#6b5c8f;margin:24px 0 0">If you did not ask for this, you can ignore this email.</p></div></div></div>`;
const post = async (url, headers, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
  return { ok: r.ok, status: r.status, text: await r.text() };
};
async function send(to, subject, title, inner, plain) {
  const html = wrap(title, inner);
  if (!provider) { console.log(`[Email is not set up, so this was not sent] To: ${to} | ${subject} | ${plain}`); return false; }
  let r;
  if (provider === 'gmail') {
    r = await post(E.EMAIL_SCRIPT_URL, {}, { secret: E.EMAIL_SCRIPT_SECRET, to, subject, html, text: plain });
    if (!/"ok":\s*true/.test(r.text)) r.ok = false;
  } else if (provider === 'brevo') r = await post('https://api.brevo.com/v3/smtp/email', { 'api-key': E.BREVO_API_KEY }, { sender: { name: 'Endriome', email: E.MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html, textContent: plain });
  else r = await post('https://api.resend.com/emails', { Authorization: 'Bearer ' + E.RESEND_API_KEY }, { from: E.MAIL_FROM, to, subject, html, text: plain });
  if (!r.ok) { console.error('Email failed:', r.status, r.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)); throw Object.assign(new Error('The email could not be sent. Try again in a minute.'), { status: 502 }); }
  return true;
}
const button = (href, label) => `<a href="${href}" style="display:inline-block;background:#7a3cff;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">${label}</a>`;
const code = c => `<div style="font-size:32px;font-weight:bold;letter-spacing:8px;background:#f1eaff;border-radius:10px;padding:14px;text-align:center">${c}</div>`;
module.exports = { send, button, code, provider };
