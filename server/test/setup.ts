import postgres from "postgres";

// Tests use their own database and empty it first. Never point this at real data.
const url = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/suniyo_test";
if (!new URL(url).pathname.endsWith("_test")) throw new Error("The test database name must end with _test");
const clean = postgres(url, { max: 1, onnotice: () => {} });
await clean`drop schema if exists pgboss cascade`;
await clean`drop schema public cascade`;
await clean`create schema public`;
await clean.end();
Object.assign(process.env, {
  DATABASE_URL: url,
  SUPER_ADMIN_EMAIL: "super@test.np",
  SUPER_ADMIN_PASSWORD: "super-password-1",
  SAMPLE_WARD_ADMIN_EMAIL: "a@test.np",
  SAMPLE_WARD_ADMIN_PASSWORD: "test-password-1",
  MUNICIPALITY_NAME: "Test Municipality",
  SAMPLE_DATA: "true",
  PUBLIC_URL: "http://localhost:4999",
  SMS_PROVIDER: "",
  ROLE: "all",
});
