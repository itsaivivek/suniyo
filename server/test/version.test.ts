import "./setup.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "suniyo-")), apk = join(dir, "suniyo.apk"), about = join(dir, "suniyo.json");
writeFileSync(apk, "12345");
process.env.APK_PATH = apk; process.env.APK_URL = "";
const { buildApp } = await import("../src/app.ts");
const { sql } = await import("../src/db.ts");
const { localVersion, remoteVersion } = await import("../src/version.ts");

const info = (more: object = {}) => ({ code: 2, version: "1.1.0", notes_ne: "नयाँ", notes_en: "New", size: 5, ...more });
const write = (more?: object) => writeFileSync(about, JSON.stringify(info(more)));

// Stands in for GitHub Releases.
let apkThere = true, json: string | null = JSON.stringify(info()), broken = false, asked = 0;
const github = createServer((req, res) => {
  asked++;
  if (broken) return res.writeHead(503).end();
  if (req.url!.endsWith(".apk")) return apkThere ? res.writeHead(200, { "content-length": 5 }).end(req.method === "HEAD" ? undefined : "12345") : res.writeHead(404).end();
  return json === null ? res.writeHead(404).end() : res.writeHead(200).end(json);
});
let base = "", app: Awaited<ReturnType<typeof buildApp>>;
before(async () => {
  await new Promise<void>((ok) => github.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(github.address() as AddressInfo).port}`;
  app = await buildApp();
});
after(async () => { github.close(); await app.close(); await sql.end(); rmSync(dir, { recursive: true }); });

test("anyone may ask for the newest app version, and the file is really there", async () => {
  write();
  const answer = await app.inject("/api/app/version");
  assert.equal(answer.statusCode, 200);
  assert.deepEqual(answer.json(), { latest: info() });
  assert.equal((await app.inject("/get/suniyo.apk")).body, "12345");
});
test("no notice for an app that has no description, or the description of another file", async () => {
  write({ size: 6 });
  assert.deepEqual((await app.inject("/api/app/version")).json(), { latest: null });
  writeFileSync(about, "not json");
  assert.equal(localVersion(apk), null);
  assert.equal(localVersion(join(dir, "missing.apk")), null);
});
test("a release is offered only when both files are there and belong together", async () => {
  assert.deepEqual(await remoteVersion(`${base}/a/suniyo.apk`), info());
  apkThere = false;
  assert.equal(await remoteVersion(`${base}/b/suniyo.apk`), null);
  apkThere = true; json = null;
  assert.equal(await remoteVersion(`${base}/c/suniyo.apk`), null);
  json = JSON.stringify(info({ size: 4 }));
  assert.equal(await remoteVersion(`${base}/d/suniyo.apk`), null);
  json = JSON.stringify(info());
});
test("GitHub is asked once in 10 minutes, and its problems do not reach the phones", async () => {
  const url = `${base}/e/suniyo.apk`, now = Date.now();
  asked = 0;
  await Promise.all(Array.from({ length: 50 }, () => remoteVersion(url, now)));
  assert.equal(asked, 2); // the description and the file
  broken = true;
  assert.deepEqual(await remoteVersion(url, now + 11 * 60_000), info()); // the last answer stays
  assert.equal(await remoteVersion(`${base}/f/suniyo.apk`), null);
  broken = false; json = JSON.stringify(info({ code: 3, version: "1.2.0" }));
  assert.equal((await remoteVersion(url, now + 22 * 60_000))?.code, 3);
});
