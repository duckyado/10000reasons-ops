import { TRPCError } from "@trpc/server";
import { ENV } from "./env";
import { sendEmail } from "./mailer";

export type NotificationPayload = {
  title: string;
  content: string;
};

const TITLE_MAX_LENGTH = 1200;
const CONTENT_MAX_LENGTH = 20000;

const trimValue = (value: string): string => value.trim();
const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

const validatePayload = (input: NotificationPayload): NotificationPayload => {
  if (!isNonEmptyString(input.title)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification title is required." });
  }
  if (!isNonEmptyString(input.content)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification content is required." });
  }
  const title = trimValue(input.title);
  const content = trimValue(input.content);
  if (title.length > TITLE_MAX_LENGTH || content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification is too long." });
  }
  return { title, content };
};

/**
 * Emails the owner the gist of an owner alert. The full alert is always kept
 * on the Owner Alerts page, so a failed email loses nothing.
 * Returns true when the email was sent.
 */
export async function notifyOwner(payload: NotificationPayload, appUrl?: string): Promise<boolean> {
  const { title, content } = validatePayload(payload);
  if (!ENV.ownerEmail) return false;
  const base = appUrl || ENV.appUrl;
  return sendEmail({
    to: ENV.ownerEmail,
    subject: `Owner alert: ${title}`,
    lines: [title, content],
    link: base ? `${base}/owner-alerts` : undefined,
  });
}
