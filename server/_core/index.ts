import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { getPool } from "../db";
import { registerBackupRoute } from "./backup";
import { createContext } from "./context";
import { ENV } from "./env";
import { registerGoogleAuthRoutes } from "./googleAuth";
import { applyOwnerLoginReset, registerSetupRoutes } from "./setup";
import { upgradeSchema } from "./schemaUpgrade";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  if (!ENV.cookieSecret || ENV.cookieSecret.length < 16) {
    throw new Error("JWT_SECRET is missing or too short. Set it to a long random value.");
  }

  const pool = getPool();
  if (!pool) {
    console.warn("[Database] DATABASE_URL is not set — the app will not be able to load data.");
  } else {
    try {
      await upgradeSchema(pool);
      await applyOwnerLoginReset();
    } catch (error) {
      console.error("[Schema] Upgrade check failed:", error);
    }
  }

  const app = express();
  // Render (and most hosts) sit behind a proxy that terminates HTTPS.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  const server = createServer(app);
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Lightweight check for uptime monitors (keeps the free server awake).
  app.get("/healthz", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true });
  });

  registerSetupRoutes(app);
  registerGoogleAuthRoutes(app);
  registerBackupRoute(app);
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = parseInt(process.env.PORT || "3000", 10);
  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
