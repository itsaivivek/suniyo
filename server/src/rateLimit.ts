import type { RateLimitOptions } from "@fastify/rate-limit";
import { addressOf } from "./errors.ts";

/**
 * Balanced anti-crash rate limiting.
 *
 * Keyed strictly by verified client IP (addressOf) rather than untrusted
 * Authorization/Cookie headers, so an attacker cannot bypass limits by
 * sending random header values. Limits stay generous for normal Ward and
 * Municipality dashboards (including live demos and shared NAT routers),
 * while tightening sensitive, expensive, or balance-consuming routes.
 */
export const GLOBAL_RATE_LIMIT: RateLimitOptions = {
  max: 300, // ~5 req/sec sustained per IP; generous for page loads, polling, and shared demo Wi-Fi
  timeWindow: "1 minute",
  cache: 10_000, // bounded LRU map so random IP floods cannot exhaust memory
  keyGenerator: addressOf,
  allowList: (req) => req.url === "/health",
  errorResponseBuilder: (_req, context) => {
    const retry_after = Math.max(1, Math.ceil(context.ttl / 1000));
    const err = new Error("TOO_MANY") as Error & { statusCode: number; code: string; retry_after: number };
    err.statusCode = 429;
    err.code = "TOO_MANY";
    err.retry_after = retry_after;
    return err;
  },
};

const ipLimit = (max: number, timeWindow: string) => ({
  config: { rateLimit: { max, timeWindow, keyGenerator: addressOf } },
});

export const LIMITS = {
  // Authentication & registration
  staffLogin: ipLimit(15, "10 minutes"),
  wardRegister: ipLimit(10, "30 minutes"),
  appLogin: ipLimit(20, "10 minutes"),
  appSignup: ipLimit(30, "10 minutes"),
  appRegister: ipLimit(60, "10 minutes"),
  passwordReset: ipLimit(20, "10 minutes"),
  passwordChange: ipLimit(10, "10 minutes"),

  // SMS / OTP / broadcast triggers (protects SIM balance & upstream quotas)
  otp: ipLimit(15, "10 minutes"),
  testSms: ipLimit(5, "10 minutes"),
  directSms: ipLimit(15, "10 minutes"),
  alertSend: ipLimit(20, "10 minutes"),
  campaignSend: ipLimit(10, "10 minutes"),
  adminBroadcast: ipLimit(20, "10 minutes"),

  // External feeds & heavy uploads
  riverRefresh: ipLimit(6, "10 minutes"),
  upload: ipLimit(15, "10 minutes"),
  voiceUpload: ipLimit(20, "10 minutes"),
  verifyLink: ipLimit(10, "10 minutes"),
  publicVerifyUpload: ipLimit(20, "10 minutes"),
  nearestLookup: ipLimit(60, "10 minutes"),

  // Normal write mutations & emergency actions (very generous)
  help: ipLimit(30, "10 minutes"),
  mutation: ipLimit(60, "10 minutes"),
  smsSwitch: ipLimit(60, "10 minutes"), // never lock out an admin shutting SMS off
} as const;
