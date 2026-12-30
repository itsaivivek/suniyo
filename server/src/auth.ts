import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "./config.ts";
import { sql } from "./db.ts";
import { AppError } from "./errors.ts";

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: object) => Promise<Buffer>;
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export const sha = (value: string) => createHash("sha256").update(value).digest();
export const newToken = () => randomBytes(32).toString("base64url");
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt, 32, COST)).toString("base64")}`;
}
// Takes the same time for an unknown email, so nobody can find out which emails exist.
const NOBODY = `${Buffer.alloc(16).toString("base64")}.${Buffer.alloc(32).toString("base64")}`;
export async function checkPassword(password: string, stored: string = NOBODY) {
  const [salt, hash] = stored.split(".").map((p) => Buffer.from(p, "base64"));
  return timingSafeEqual(hash, await derive(password, salt, 32, COST)) && stored !== NOBODY;
}

// ---------- ward & municipality dashboard: a session cookie ----------
export type StaffRole = "super_admin" | "admin" | "officer";
export interface Staff { id: string; ward_id: string | null; name: string; email: string; role: StaffRole }
export interface WardStaff extends Staff { ward_id: string; role: "admin" | "officer" }
const COOKIE = "suniyo_ward";
const DAYS = 14;

export async function startSession(reply: FastifyReply, staff_id: string) {
  const token = newToken();
  await sql`insert into staff_sessions (token_hash, staff_id, expires_at) values (${sha(token)}, ${staff_id}, now() + ${`${DAYS} days`}::interval)`;
  reply.setCookie(COOKIE, token, {
    path: "/", httpOnly: true, sameSite: "strict", secure: config.publicUrl.startsWith("https://"), maxAge: DAYS * 86400,
  });
}
export async function endSession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[COOKIE];
  if (token) await sql`delete from staff_sessions where token_hash = ${sha(token)}`;
  reply.clearCookie(COOKIE, { path: "/" });
}
export async function staffOf(req: FastifyRequest): Promise<Staff> {
  const token = req.cookies[COOKIE];
  const [staff] = token ? await sql<(Staff & { ward_status: string | null })[]>`
    select s.id, s.ward_id, s.name, s.email, s.role, w.status as ward_status
      from staff_sessions x
      join staff s on s.id = x.staff_id
      left join wards w on w.id = s.ward_id
     where x.token_hash = ${sha(token)} and x.expires_at > now()` : [];
  if (!staff) throw new AppError(401, "SIGN_IN");
  if (staff.role !== "super_admin" && staff.ward_status !== "approved") throw new AppError(401, "SIGN_IN");
  const { ward_status: _s, ...clean } = staff;
  return clean;
}
export async function wardStaffOf(req: FastifyRequest): Promise<WardStaff> {
  const staff = await staffOf(req);
  if (staff.role === "super_admin" || !staff.ward_id) throw new AppError(403, "WARD_ONLY");
  return staff as WardStaff;
}
export async function superAdminOf(req: FastifyRequest): Promise<Staff> {
  const staff = await staffOf(req);
  if (staff.role !== "super_admin") throw new AppError(403, "SUPER_ADMIN_ONLY");
  return staff;
}

// ---------- the app: a token kept on the phone ----------
export interface Device { id: string; person_id: string; ward_id: string; area_id: string | null; since: Date; verified: boolean }
/** A 6-digit code from the ward office. Five wrong tries and it is worth nothing, so it cannot be guessed. */
export async function useLinkCode(person: { id: string; phone: string }, code: string): Promise<boolean> {
  const [row] = await sql<{ right: boolean }[]>`
    update people set link_code_tries = link_code_tries + 1 where id = ${person.id} and link_code_hash is not null and link_code_tries < 5
    returning link_code_hash = ${sha(person.phone + code.trim())} as right`;
  if (row?.right) await sql`update people set link_code_hash = null, link_code_tries = 0 where id = ${person.id}`;
  return !!row?.right;
}
export async function useSmsCode(phone: string, code: string): Promise<boolean> {
  const [row] = await sql<{ right: boolean }[]>`
    update phone_codes set tries = tries + 1 where phone = ${phone} and expires_at > now() and tries < 5
    returning code_hash = ${sha(phone + code.trim())} as right`;
  if (row?.right) await sql`delete from phone_codes where phone = ${phone}`;
  return !!row?.right;
}
export async function deviceOf(req: FastifyRequest): Promise<Device> {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
  const [device] = token ? await sql<Device[]>`
    update devices d set last_seen_at = now() from people p
     where d.token_hash = ${sha(token)} and p.id = d.person_id
    returning d.id, d.person_id, p.ward_id, p.area_id, coalesce(d.since, d.created_at) as since, p.phone_verified as verified` : [];
  if (!device) throw new AppError(401, "REGISTER");
  return device;
}
