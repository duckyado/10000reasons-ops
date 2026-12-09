import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { ForbiddenError } from "@shared/_core/errors";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";

const SESSION_ISSUER = "10000-reasons-ops";

export type SessionPayload = { openId: string; name: string; v: number };

function getSessionSecret() {
  if (!ENV.cookieSecret || ENV.cookieSecret.length < 16) {
    throw new Error("JWT_SECRET must be set to a long random value (at least 16 characters).");
  }
  return new TextEncoder().encode(ENV.cookieSecret);
}

export async function createSessionToken(openId: string, name: string, sessionVersion = 0, expiresInMs = ONE_YEAR_MS) {
  const expirationSeconds = Math.floor((Date.now() + expiresInMs) / 1000);
  return new SignJWT({ openId, name, v: sessionVersion })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(SESSION_ISSUER)
    .setExpirationTime(expirationSeconds)
    .sign(getSessionSecret());
}

export async function verifySession(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSessionSecret(), {
      algorithms: ["HS256"],
      issuer: SESSION_ISSUER,
    });
    const { openId, name, v } = payload as Record<string, unknown>;
    if (typeof openId !== "string" || !openId) return null;
    return { openId, name: typeof name === "string" ? name : "", v: typeof v === "number" ? v : 0 };
  } catch {
    return null;
  }
}

export function getSessionTokenFromRequest(req: Request): string | undefined {
  const cookies = parseCookieHeader(req.headers.cookie ?? "");
  return cookies[COOKIE_NAME];
}

export async function authenticateRequest(req: Request): Promise<User> {
  const session = await verifySession(getSessionTokenFromRequest(req));
  if (!session) throw ForbiddenError("Invalid session cookie");

  const user = await db.getUserByOpenId(session.openId);
  if (!user) throw ForbiddenError("User not found");
  if (user.removedAt) throw ForbiddenError("Account removed");
  // A password reset or change signs out every older session.
  if ((user.sessionVersion ?? 0) !== session.v) throw ForbiddenError("Session ended");

  // Record activity at most once an hour to avoid a write on every request.
  const lastSeen = user.lastSignedIn ? new Date(user.lastSignedIn).getTime() : 0;
  if (Date.now() - lastSeen > 60 * 60 * 1000) {
    await db.touchUserLastSignedIn(user.id).catch(() => undefined);
  }
  return user;
}

export const sdk = { createSessionToken, verifySession, authenticateRequest };
