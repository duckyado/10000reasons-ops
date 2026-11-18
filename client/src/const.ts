export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Starts "Sign in with Google". The server sets a one-time anti-forgery cookie
// and sends the browser to Google, which returns to /api/auth/google/callback.
export const startGoogleLogin = () => {
  window.location.href = "/api/auth/google";
};
