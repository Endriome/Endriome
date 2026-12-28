// Paste all of this into script.google.com as it is. It lets your Endriome site send email from your Gmail.
// Your secret does not go in this code. Add it in Project Settings (the gear) > Script Properties, with the name SECRET.
function doPost(e) {
  let result;
  try {
    const m = JSON.parse(e.postData.contents);
    const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || m.secret !== secret) throw new Error('Wrong secret');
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
