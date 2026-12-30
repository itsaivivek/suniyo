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
import { addressOf, AppError } from "./errors.ts";
import { adminRoutes } from "./routes/admin.ts";
import { appRoutes } from "./routes/app.ts";
import { municipalityRoutes } from "./routes/municipality.ts";
import { publicRoutes } from "./routes/public.ts";
import { wardRoutes } from "./routes/ward.ts";

export async function buildApp() {
  const app = Fastify({ trustProxy: (_address: string, hop: number) => hop < 1, bodyLimit: 2 * 1024 * 1024 });
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) return reply.status(error.status).send({ code: error.code, ...error.extra });
    if (error instanceof ZodError) return reply.status(400).send({ code: "CHECK_INPUT", fields: error.issues.map((i) => i.path.join(".")) });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.status(status).send({ code: status === 429 ? "TOO_MANY" : "BAD_REQUEST" });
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
  // Counted per phone or browser, not per address: a whole village on mobile data can share one address,
  // and during an alert everyone asks at once. Sign-in and registration are counted per address below.
  await app.register(rateLimit, { max: 600, timeWindow: "1 minute", keyGenerator: (req) => req.headers.authorization ?? req.headers.cookie ?? addressOf(req) });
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
