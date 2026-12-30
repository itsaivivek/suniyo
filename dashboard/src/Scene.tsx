import { useMemo } from "react";
import type { Station } from "./api.ts";

// Himal, hills and a river behind the glass: the same land as in the app (app/lib/scene.dart).
// The river stands as high as the real one at the nearest station.
function rough(seed: number, keep: number) {
  let s = seed, swing = 0.5;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const y = new Array<number>(129).fill(0);
  for (let step = 128; step > 1; step /= 2) {
    for (let i = step / 2; i < 128; i += step) y[i] = (y[i - step / 2] + y[i + step / 2]) / 2 + next() * swing;
    swing *= keep;
  }
  return y;
}
const himal = [[0.03, 0.5, 2.6, 2.2], [0.2, 0.74, 3, 2.4], [0.33, 0.56, 2.6, 3], [0.52, 1, 2.9, 3.4], [0.66, 0.7, 3, 2.2], [0.83, 0.86, 2.8, 2.7], [0.99, 0.6, 2.4, 2.4]];
const hill = (seed: number, turn: number) => rough(seed, 0.55).map((n, i) => 0.5 + 0.32 * Math.sin((i / 128) * 5.2 + turn) + 0.18 * Math.sin((i / 128) * 11 + turn * 2) + n * 0.22);

const W = 1600, H = 900;
function land() {
  const line = (y: number[], low: number, high: number) => y.map((v, i) => [(W * i) / 128, H * (low + (high - low) * v)]);
  const path = (p: number[][]) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
  const shape = rough(4211, 0.62).map((n, i) => Math.max(...himal.map(([x, up, l, r]) => { const d = i / 128 - x; return up - (d < 0 ? -d * l : d * r); })) + n * 0.15);
  const top = line(shape, 0.58, 0.14), melt = rough(77, 0.75), deep = H * 0.56;
  const snow = path([...top, ...top.map(([x, y], i) => [x, Math.max(y, H * (0.36 + melt[i] * 0.18))]).reverse()]) + "Z";
  const shade = himal.map(([x]) => {
    let from = Math.round(x * 128);
    for (let i = Math.max(0, from - 5); i <= Math.min(128, from + 5); i++) if (top[i][1] < top[from][1]) from = i;
    let to = from;
    while (to < 128 && himal.every((p) => p[0] <= x || to / 128 < p[0] - Math.min(1, Math.max(0, p[1] - shape[to])) / p[2])) to++;
    const [ux, uy] = top[from], over = top[to][0] - ux, tall = deep - uy;
    return path([...top.slice(from, to + 1), [ux + over * 0.72, uy + tall * 0.8], [ux + over * 0.5, deep], [ux + over * 0.16, uy + tall * 0.78], [ux + over * 0.3, uy + tall * 0.52], [ux - over * 0.06, uy + tall * 0.27]]) + "Z";
  });
  const down = (p: number[][]) => `${path(p)}L${W} ${H}L0 ${H}Z`;
  let s = 7;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const stars = Array.from({ length: 110 }, () => ({ x: next() * W, y: next() * H * 0.4, r: 0.7 + next() * 1.1, o: 0.2 + next() * 0.6 }));
  return { himal: down(top), snow, shade, hills: down(line(hill(907, 0.8), 0.68, 0.5)), near: down(line(hill(3331, 3.4), 0.88, 0.72)), stars };
}

const Wave = () => (
  <svg viewBox="0 0 2400 46" preserveAspectRatio="none" aria-hidden><path fill="var(--water)" d="M0 46V24C150 4 300 4 450 20s300 20 450 4 200-14 300 0 300 0 450-20 300 0 450 16 200 14 300 4V46z" /></svg>
);
export function River({ stations }: { stations: Pick<Station, "kind" | "old" | "value" | "danger_level" | "warning_level">[] }) {
  const l = useMemo(land, []);
  const fullness = stations.filter((s) => s.kind === "river" && !s.old && s.value !== null && (s.danger_level ?? s.warning_level)).map((s) => s.value! / (s.danger_level ?? s.warning_level!));
  const height = 9 + 55 * Math.min(1, Math.max(0, ...fullness)); // 9% when dry, 64% at the danger level
  return (
    <div className="scene" aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--far-1)" /><stop offset=".55" stopColor="var(--far-2)" /></linearGradient>
          <linearGradient id="hills" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--hills-1)" /><stop offset="1" stopColor="var(--hills-2)" /></linearGradient>
          <linearGradient id="near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--near-1)" /><stop offset="1" stopColor="var(--near-2)" /></linearGradient>
          <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--shade)" /><stop offset="1" stopColor="var(--shade)" stopOpacity="0" /></linearGradient>
          <radialGradient id="glow"><stop offset="0" stopColor="#e9e4cf" stopOpacity=".22" /><stop offset="1" stopColor="#e9e4cf" stopOpacity="0" /></radialGradient>
        </defs>
        <g className="night">
          {l.stars.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#dce9f0" opacity={s.o} />)}
          <circle cx="1290" cy="120" r="150" fill="url(#glow)" /><circle cx="1290" cy="120" r="36" fill="#e9e4cf" />
          <g fill="#d3cdb4"><circle cx="1279" cy="113" r="8" /><circle cx="1299" cy="131" r="6" /><circle cx="1301" cy="107" r="4.5" /></g>
        </g>
        <path d={l.himal} fill="url(#far)" /><path d={l.snow} fill="var(--snow)" />
        {l.shade.map((d) => <path key={d} d={d} fill="url(#shade)" />)}
        <path d={l.hills} fill="url(#hills)" /><path d={l.near} fill="url(#near)" />
      </svg>
      <div className="river" style={{ height: `${height}vh` }}><Wave /><Wave /><div /></div>
    </div>
  );
}
