import assert from "node:assert/strict";
import { test } from "node:test";
import { normalPhone } from "../src/phone.ts";
import { assess, rise, type StationNow } from "../src/risk.ts";

const now = Date.parse("2026-08-10T06:00:00Z");
const ago = (hours: number) => new Date(now - hours * 3600_000);
const river = (levels: number[], more: Partial<StationNow> = {}): StationNow => ({ // one reading every 30 minutes, newest last
  id: "r", kind: "river", name: "River", warning_level: 5, danger_level: 6, value: levels.at(-1)!, official_status: null, measured_at: ago(0),
  readings: levels.map((value, i) => ({ at: ago((levels.length - 1 - i) / 2), value })), ...more,
});

test("a calm river is normal", () => assert.equal(assess([river([2, 2, 2, 2])], null, 100, now).level, "normal"));
test("above the official levels", () => {
  assert.equal(assess([river([5.1, 5.1, 5.1])], null, 100, now).level, "warning");
  assert.equal(assess([river([6, 6, 6])], null, 100, now).level, "danger");
});
test("a fast rise warns before the level is reached", () => {
  const r = assess([river([3, 3.4, 3.8, 4.2])], null, 100, now); // 0.8 m per hour, 0.8 m left: 1 hour
  assert.equal(r.level, "warning");
  assert.deepEqual(r.reasons[0], { code: "rising_to_warning", station: "River", value: 4.2, limit: 5, hours: 1 });
});
test("one wrong reading does not make a trend, and falling is not rising", () => {
  assert.ok(rise(river([4, 3.6, 3.2, 2.8]).readings, now)! < 0);
  assert.equal(rise(river([2, 2.1]).readings, now), null);
});
test("a station that stopped months ago is ignored even if it says danger", () =>
  assert.equal(assess([river([9, 9, 9], { measured_at: ago(24 * 90) })], null, 100, now).level, "normal"));
test("rain and river forecast give an early watch", () => {
  const rain = Array.from({ length: 24 }, (_, i) => ({ time: new Date(now + i * 3600_000).toISOString(), mm: 5 }));
  const flow = [10, 10, 11, 12, 40].map((f, i) => ({ day: new Date(now + (i - 3) * 86400_000).toISOString().slice(0, 10), flow: f }));
  const r = assess([], { rain, river: flow, river_station: "River" }, 100, now);
  assert.equal(r.level, "watch");
  assert.deepEqual(r.reasons.map((x) => x.code), ["rain_forecast", "river_forecast"]);
});
test("phone numbers", () => {
  const made = "98" + "0".repeat(8);
  for (const p of [made, `+977${made}`, `977-${made}`, `00977 ${made}`]) assert.equal(normalPhone(p), `+977${made}`);
  for (const p of ["12345", "+97700000000" + "01", "014" + "0".repeat(6), ""]) assert.equal(normalPhone(p), null);
});
