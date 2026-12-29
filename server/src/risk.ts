// How worried should a ward be right now? Simple rules, no black box: an officer must be able to explain it.

export type Risk = "normal" | "watch" | "warning" | "danger";
const ORDER: Risk[] = ["normal", "watch", "warning", "danger"];
export const higher = (a: Risk, b: Risk) => ORDER.indexOf(a) > ORDER.indexOf(b);

export interface StationNow {
  id: string; kind: "river" | "rain"; name: string;
  warning_level: number | null; danger_level: number | null;
  value: number | null; official_status: string | null; measured_at: Date | null;
  readings: { at: Date; value: number }[]; // last hours, oldest first
}
export interface Forecast {
  rain: { time: string; mm: number }[];          // hourly, from now on
  river: { day: string; flow: number }[];        // m3/s, some days back to some days ahead
  river_station: string | null;
}
export type Reason =
  | { code: "above_danger" | "above_warning"; station: string; value: number; limit: number }
  | { code: "rising_to_warning"; station: string; value: number; limit: number; hours: number }
  | { code: "near_warning"; station: string; value: number; limit: number }
  | { code: "heavy_rain_now"; station: string; value: number }
  | { code: "rain_forecast"; mm: number; limit: number }
  | { code: "river_forecast"; times: number; day: string };

export const FRESH_MS = 3 * 3600_000; // some stations stopped months ago while "above warning"
const HOUR = 3600_000;

// Metres per hour over the last 3 hours, by least squares, so one bad reading does not decide.
export function rise(readings: { at: Date; value: number }[], now: number): number | null {
  const recent = readings.filter((r) => now - r.at.getTime() <= 3 * HOUR);
  if (recent.length < 3) return null;
  const x = recent.map((r) => r.at.getTime() / HOUR), y = recent.map((r) => r.value);
  if (x[x.length - 1] - x[0] < 0.4) return null;
  const mx = x.reduce((a, b) => a + b) / x.length, my = y.reduce((a, b) => a + b) / y.length;
  const above = x.reduce((sum, xi, i) => sum + (xi - mx) * (y[i] - my), 0);
  return above / x.reduce((sum, xi) => sum + (xi - mx) ** 2, 0);
}

export function assess(stations: StationNow[], forecast: Forecast | null, rainLimit: number, now = Date.now()): { level: Risk; reasons: Reason[] } {
  const found: { level: Risk; reason: Reason }[] = [];
  for (const s of stations) {
    if (s.value === null || !s.measured_at || now - s.measured_at.getTime() > FRESH_MS) continue;
    if (s.kind === "rain") {
      if (s.official_status && s.official_status !== "BELOW WARNING LEVEL") {
        found.push({ level: "warning", reason: { code: "heavy_rain_now", station: s.name, value: s.value } });
      }
      continue;
    }
    const speed = rise(s.readings, now);
    if (s.danger_level !== null && s.value >= s.danger_level) {
      found.push({ level: "danger", reason: { code: "above_danger", station: s.name, value: s.value, limit: s.danger_level } });
    } else if (s.warning_level !== null && s.value >= s.warning_level) {
      found.push({ level: "warning", reason: { code: "above_warning", station: s.name, value: s.value, limit: s.warning_level } });
    } else if (s.warning_level !== null) {
      const hours = speed && speed > 0.05 ? (s.warning_level - s.value) / speed : Infinity;
      if (hours <= 6) {
        found.push({ level: hours <= 2 ? "warning" : "watch", reason: {
          code: "rising_to_warning", station: s.name, value: s.value, limit: s.warning_level, hours: Math.max(0.5, Math.round(hours * 2) / 2),
        } });
      } else if (s.value >= s.warning_level * 0.85) {
        found.push({ level: "watch", reason: { code: "near_warning", station: s.name, value: s.value, limit: s.warning_level } });
      }
    }
  }
  if (forecast) {
    const mm = forecast.rain.filter((h) => Date.parse(h.time) >= now - HOUR && Date.parse(h.time) < now + 24 * HOUR).reduce((a, h) => a + h.mm, 0);
    if (mm >= rainLimit) found.push({ level: "watch", reason: { code: "rain_forecast", mm: Math.round(mm), limit: rainLimit } });
    const today = new Date(now).toISOString().slice(0, 10);
    const past = forecast.river.filter((d) => d.day <= today).map((d) => d.flow).sort((a, b) => a - b);
    const usual = past[Math.floor(past.length / 2)];
    const peak = forecast.river.filter((d) => d.day > today).sort((a, b) => b.flow - a.flow)[0];
    if (usual >= 5 && peak && peak.flow >= usual * 3) {
      found.push({ level: "watch", reason: { code: "river_forecast", times: Math.round((peak.flow / usual) * 10) / 10, day: peak.day } });
    }
  }
  found.sort((a, b) => ORDER.indexOf(b.level) - ORDER.indexOf(a.level));
  return { level: found[0]?.level ?? "normal", reasons: found.map((f) => f.reason) };
}
