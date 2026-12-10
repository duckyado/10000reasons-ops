const trimmed = (value: string | undefined) => (value ?? "").trim();

export const ENV = {
  cookieSecret: trimmed(process.env.JWT_SECRET),
  databaseUrl: trimmed(process.env.DATABASE_URL),
  isProduction: process.env.NODE_ENV === "production",

  // Public address of the site, e.g. https://10000reasons-ops.onrender.com
  // Optional: when empty it is worked out from each request.
  appUrl: trimmed(process.env.APP_URL).replace(/\/+$/, ""),

  // The owner's email. Signing in with Google using this address always
  // gives Manager access, and owner alerts are emailed here.
  ownerEmail: trimmed(process.env.OWNER_EMAIL).toLowerCase(),

  // "Sign in with Google" (optional — the button hides when these are empty)
  googleClientId: trimmed(process.env.GOOGLE_CLIENT_ID),
  googleClientSecret: trimmed(process.env.GOOGLE_CLIENT_SECRET),

  // Outgoing email (optional — Gmail with an App Password works)
  smtpHost: trimmed(process.env.SMTP_HOST) || "smtp.gmail.com",
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpUser: trimmed(process.env.SMTP_USER),
  smtpPass: trimmed(process.env.SMTP_PASS).replace(/\s+/g, ""),
  mailFrom: trimmed(process.env.MAIL_FROM),

  // Free Render plans block email ports, so mail can also go through a small
  // Google Apps Script "web app" that sends from your Gmail over HTTPS.
  mailWebhookUrl: trimmed(process.env.MAIL_WEBHOOK_URL),
  mailWebhookSecret: trimmed(process.env.MAIL_WEBHOOK_SECRET),
};

export const googleLoginEnabled = () => Boolean(ENV.googleClientId && ENV.googleClientSecret);
export const webhookMailEnabled = () => Boolean(ENV.mailWebhookUrl && ENV.mailWebhookSecret);
export const emailEnabled = () => webhookMailEnabled() || Boolean(ENV.smtpUser && ENV.smtpPass);
