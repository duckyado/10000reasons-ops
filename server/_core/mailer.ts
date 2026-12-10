import nodemailer, { type Transporter } from "nodemailer";
import { ENV, emailEnabled, webhookMailEnabled } from "./env";

let transporter: Transporter | null = null;

function getTransporter() {
  if (!emailEnabled()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: ENV.smtpHost,
      port: ENV.smtpPort,
      secure: ENV.smtpPort === 465,
      auth: { user: ENV.smtpUser, pass: ENV.smtpPass },
    });
  }
  return transporter;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/**
 * Sends a short plain email. Returns false (never throws) when email is not
 * set up or sending fails, so the app keeps working either way.
 */
export async function sendEmail(input: { to: string; subject: string; lines: string[]; link?: string }) {
  if (!input.to || !emailEnabled()) return false;
  const text = [...input.lines, ...(input.link ? ["", input.link] : []), "", "— 10,000 Reasons Operations"].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#2b1d14;line-height:1.5">
${input.lines.map(line => `<p style="margin:0 0 10px">${escapeHtml(line)}</p>`).join("\n")}
${input.link ? `<p style="margin:16px 0"><a href="${escapeHtml(input.link)}" style="background:#2b1d14;color:#f5e6c8;padding:10px 16px;border-radius:8px;text-decoration:none">Open the app</a></p>` : ""}
<p style="margin:20px 0 0;color:#8a7764;font-size:12px">10,000 Reasons Operations</p></div>`;
  if (webhookMailEnabled()) return sendViaWebhook({ to: input.to, subject: input.subject, text, html });
  const mail = getTransporter();
  if (!mail) return false;
  try {
    await mail.sendMail({
      // An object keeps the comma in "10,000" from splitting the sender name.
      from: ENV.mailFrom || { name: "10,000 Reasons Operations", address: ENV.smtpUser },
      to: input.to,
      subject: input.subject,
      text,
      html,
    });
    return true;
  } catch (error) {
    console.warn("[Email] Failed to send:", String(error));
    return false;
  }
}

/** Sends through the Google Apps Script web app (HTTPS — allowed on free hosting). */
async function sendViaWebhook(message: { to: string; subject: string; text: string; html: string }) {
  try {
    const response = await fetch(ENV.mailWebhookUrl, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret: ENV.mailWebhookSecret, name: "10,000 Reasons Operations", ...message }),
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.text();
    let ok = false;
    try {
      ok = JSON.parse(body).ok === true;
    } catch {
      ok = false;
    }
    if (!ok) console.warn("[Email] Mail script refused:", response.status, body.slice(0, 200));
    return ok;
  } catch (error) {
    console.warn("[Email] Mail script unreachable:", String(error));
    return false;
  }
}
