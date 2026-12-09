import { COOKIE_NAME, GOOGLE_STATE_COOKIE, ONE_YEAR_MS } from "@shared/const";
import { parse as parseCookieHeader } from "cookie";
import type { Express, Request, Response } from "express";
import { randomBytes } from "node:crypto";
import * as db from "../db";
import { getPublicBaseUrl, getSessionCookieOptions } from "./cookies";
import { ENV, googleLoginEnabled } from "./env";
import { createSessionToken } from "./sdk";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

function redirectUri(req: Request) {
  return `${getPublicBaseUrl(req, ENV.appUrl)}/api/auth/google/callback`;
}

function backToLogin(res: Response, reason: string) {
  res.redirect(302, `/?login_error=${encodeURIComponent(reason)}`);
}

/** Reads the claims of the ID token Google just returned to us over HTTPS. */
function decodeIdToken(idToken: string): Record<string, unknown> {
  const payload = idToken.split(".")[1];
  if (!payload) throw new Error("Malformed ID token");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

export function registerGoogleAuthRoutes(app: Express) {
  app.get("/api/auth/google", (req, res) => {
    if (!googleLoginEnabled()) {
      backToLogin(res, "Google sign-in is not set up yet.");
      return;
    }
    const state = randomBytes(24).toString("base64url");
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      ...getSessionCookieOptions(req),
      maxAge: 10 * 60 * 1000,
    });
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", ENV.googleClientId);
    url.searchParams.set("redirect_uri", redirectUri(req));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    res.redirect(302, url.toString());
  });

  app.get("/api/auth/google/callback", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const expectedState = parseCookieHeader(req.headers.cookie ?? "")[GOOGLE_STATE_COOKIE];
    res.clearCookie(GOOGLE_STATE_COOKIE, { ...getSessionCookieOptions(req) });

    if (req.query.error) {
      backToLogin(res, "Google sign-in was cancelled.");
      return;
    }
    if (!code || !state || !expectedState || state !== expectedState) {
      backToLogin(res, "That sign-in link expired. Please try again.");
      return;
    }

    try {
      const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: ENV.googleClientId,
          client_secret: ENV.googleClientSecret,
          redirect_uri: redirectUri(req),
          grant_type: "authorization_code",
        }),
      });
      if (!tokenResponse.ok) {
        console.error("[Google] Token exchange failed", tokenResponse.status, await tokenResponse.text().catch(() => ""));
        backToLogin(res, "Google sign-in failed. Please try again.");
        return;
      }
      const tokens = (await tokenResponse.json()) as { id_token?: string };
      const claims = decodeIdToken(tokens.id_token ?? "");
      const issuerOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
      const email = typeof claims.email === "string" ? claims.email.toLowerCase() : "";
      const googleId = typeof claims.sub === "string" ? claims.sub : "";
      if (!issuerOk || claims.aud !== ENV.googleClientId || !googleId || !email || claims.email_verified !== true) {
        backToLogin(res, "Google did not confirm that email address.");
        return;
      }

      const user = await db.findOrCreateGoogleUser({
        googleId,
        email,
        name: typeof claims.name === "string" ? claims.name : null,
        isOwner: Boolean(ENV.ownerEmail) && email === ENV.ownerEmail,
      });
      if (user.removedAt) {
        backToLogin(res, "This account was removed. Please ask your manager.");
        return;
      }
      const token = await createSessionToken(user.openId, user.name ?? "", user.sessionVersion ?? 0);
      res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS });
      res.redirect(302, "/dashboard");
    } catch (error) {
      console.error("[Google] Sign-in failed", error);
      backToLogin(res, "Google sign-in failed. Please try again.");
    }
  });
}
