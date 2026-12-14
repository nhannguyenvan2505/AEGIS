// Google Apps Script web app that sends the OTP mail for a Backend whose host blocks SMTP.
// Deploy: script.google.com > Project Settings > Script properties: MAIL_SECRET = a long random text,
// then Deploy > New deployment > Web app, "Execute as: Me", "Who has access: Anyone".
// The URL goes to AEGIS_MAIL_WEBHOOK_URL, the same text to AEGIS_MAIL_WEBHOOK_SECRET.
function doPost(e) {
  var secret = PropertiesService.getScriptProperties().getProperty('MAIL_SECRET');
  var data = JSON.parse(e.postData.contents);
  // "Anyone" can call the URL, so nothing is sent without the shared secret.
  if (!secret || data.secret !== secret) return reply({ ok: false, error: 'unauthorized' });
  try {
    MailApp.sendEmail({ to: data.to, subject: data.subject, body: data.body, name: 'AEGIS' });
  } catch (error) {
    return reply({ ok: false, error: String(error) });
  }
  return reply({ ok: true });
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
