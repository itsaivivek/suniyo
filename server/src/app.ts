import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { config } from "./config.ts";
import { AppError } from "./errors.ts";
import { adminRoutes } from "./routes/admin.ts";
import { appRoutes } from "./routes/app.ts";
import { municipalityRoutes } from "./routes/municipality.ts";
import { publicRoutes } from "./routes/public.ts";
import { wardRoutes } from "./routes/ward.ts";
import { GLOBAL_RATE_LIMIT } from "./rateLimit.ts";

export async function buildApp() {
  const app = Fastify({ trustProxy: (_address: string, hop: number) => hop < 1, bodyLimit: 2 * 1024 * 1024 });
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) return reply.status(error.status).send({ code: error.code, ...error.extra });
    if (error instanceof ZodError) return reply.status(400).send({ code: "CHECK_INPUT", fields: error.issues.map((i) => i.path.join(".")) });
    const err = error as { statusCode?: number; retry_after?: number };
    const status = err.statusCode ?? 500;
    if (status < 500) {
      return reply.status(status).send(
        status === 429
          ? { code: "TOO_MANY", ...(err.retry_after ? { retry_after: err.retry_after } : {}) }
          : { code: "BAD_REQUEST" },
      );
    }
    console.error(`${req.method} ${req.routeOptions.url}:`, error); // the route, not the address: ids stay out of the log
    return reply.status(500).send({ code: "SERVER_ERROR" });
  });

  await app.register(helmet, {
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], mediaSrc: ["'self'", "blob:"],
      imgSrc: ["'self'", "data:", "blob:", "https://tile.openstreetmap.org"],
      frameSrc: ["'self'", "blob:"],
      connectSrc: ["'self'", config.publicUrl.replace(/^http/, "ws")],
      upgradeInsecureRequests: config.publicUrl.startsWith("https://") ? [] : null,
    } },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" }, // the map tiles ask for it
  });
  await app.register(cookie);
  // Balanced anti-crash rate limiting keyed strictly by verified IP (not untrusted headers).
  await app.register(rateLimit, GLOBAL_RATE_LIMIT);
  await app.register(websocket, { options: { maxPayload: 4096 } });
  app.addHook("onSend", async (req, reply) => { if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store"); });
  await app.register(appRoutes, { prefix: "/api/app" });
  await app.register(wardRoutes, { prefix: "/api/ward" });
  await app.register(adminRoutes, { prefix: "/api/admin" });
  await app.register(municipalityRoutes, { prefix: "/api/admin" });
  await app.register(publicRoutes);

  const site = fileURLToPath(new URL("../../dashboard/dist", import.meta.url));
  const built = existsSync(site);
  if (built) await app.register(fastifyStatic, { root: site });
  app.setNotFoundHandler((req, reply) => {
    const page = req.method === "GET" && !req.url.startsWith("/api/") && !req.url.startsWith("/hooks/") && !req.url.includes(".");
    return built && page ? reply.sendFile("index.html") : reply.status(404).send({ code: "NOT_FOUND" });
  });
  return app;
}
