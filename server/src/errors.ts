import type { FastifyRequest } from "fastify";
import { config } from "./config.ts";

// An expected problem: the client gets this status and code, and can say it in plain words.
export class AppError extends Error {
  status: number;
  code: string;
  extra?: object;
  constructor(status: number, code: string, extra?: object) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
/** The visitor's address, for limits on signing in and registering. */
export const addressOf = (req: FastifyRequest): string => (config.cloudflare && (req.headers["cf-connecting-ip"] as string)) || req.ip;
export const notFound = () => new AppError(404, "NOT_FOUND");
