// Paste this into script.google.com. It lets your Endriome site send email from your Gmail.
// Change the text between the quotes to a long password of your own.
const SECRET = 'CHANGE-ME';

function doPost(e) {
  let result;
  try {
    const m = JSON.parse(e.postData.contents);
    if (SECRET === 'CHANGE-ME' || m.secret !== SECRET) throw new Error('Wrong secret');
    MailApp.sendEmail({ to: m.to, subject: m.subject, body: m.text, htmlBody: m.html, name: 'Endriome' });
    result = { ok: true };
  } catch (err) {
    result = { ok: false, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

// Run this once from the editor so Google asks for permission. It emails you a test.
function test() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Endriome email script works', 'You can deploy it now.');
}
