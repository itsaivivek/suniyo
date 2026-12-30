import "./setup.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

const { buildApp } = await import("../src/app.ts");
const { migrate, sql } = await import("../src/db.ts");
const { firstStart } = await import("../src/sample.ts");

let app: Awaited<ReturnType<typeof buildApp>>, base = "";

before(async () => {
  await migrate();
  await firstStart();
  app = await buildApp();
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});

after(async () => {
  await app.close();
  await sql.end();
});

test("normal dashboard reads work generously and emit rate-limit headers, while /health is exempt", async () => {
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("x-ratelimit-limit"), null);

  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${base}/api/public/config`);
    assert.equal(r.status, 200);
    assert.ok(Number(r.headers.get("x-ratelimit-limit")) >= 300);
  }
});

test("spoofing random Authorization/Cookie headers cannot bypass IP rate limiting on login", async () => {
  let lastStatus = 0;
  let retryAfter: string | null = null;
  let body: { code?: string; retry_after?: number } | null = null;

  for (let i = 0; i < 16; i++) {
    const r = await fetch(`${base}/api/ward/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer spoofed-${i}`,
        cookie: `fake=spoofed-${i}`,
      },
      body: JSON.stringify({ email: "nobody@test.np", password: "wrong-password" }),
    });
    lastStatus = r.status;
    if (lastStatus === 429) {
      retryAfter = r.headers.get("retry-after");
      body = (await r.json()) as { code?: string; retry_after?: number };
      break;
    }
    assert.equal(lastStatus, 401);
  }

  assert.equal(lastStatus, 429);
  assert.equal(body?.code, "TOO_MANY");
  assert.ok(body?.retry_after && body.retry_after > 0);
  assert.ok(retryAfter && Number(retryAfter) > 0);
});
