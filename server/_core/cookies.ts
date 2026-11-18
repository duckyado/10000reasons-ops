import type { CookieOptions, Request } from "express";

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;
  const protoList = Array.isArray(forwardedProto) ? forwardedProto : forwardedProto.split(",");
  return protoList.some(proto => proto.trim().toLowerCase() === "https");
}

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "httpOnly" | "path" | "sameSite" | "secure"> {
  // The app and its API share one address, so "lax" is enough. It also lets the
  // cookie arrive when Google sends the browser back after sign-in.
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: isSecureRequest(req),
  };
}

export function getPublicBaseUrl(req: Request, configured: string) {
  if (configured) return configured;
  const proto = isSecureRequest(req) ? "https" : "http";
  return `${proto}://${req.get("host")}`;
}
