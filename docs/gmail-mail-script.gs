/**
 * 10,000 Reasons Operations — sends the app's emails from your Gmail.
 * Paste this into script.google.com, put your secret below, then
 * Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 */
const SECRET = "PASTE_THE_SAME_SECRET_AS_MAIL_WEBHOOK_SECRET_HERE";

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET.indexOf("PASTE_") === 0 || data.secret !== SECRET) {
      return reply({ ok: false, error: "wrong secret" });
    }
    MailApp.sendEmail({
      to: data.to,
      subject: data.subject,
      body: data.text,
      htmlBody: data.html,
      name: data.name || "10,000 Reasons Operations",
    });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

/** Run this once from the editor to allow sending (Google asks for permission). */
function testSend() {
  MailApp.sendEmail(Session.getActiveUser().getEmail(), "10,000 Reasons test", "Email sending works.");
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
