import { useQuery } from "@tanstack/react-query";
import L from "leaflet";
import { CircleAlert, CircleCheck, Eye, Info, Moon, Siren, Sun, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { api, type Level, type Me, type Risk } from "./api.ts";
import { setTheme, useDark } from "./theme.ts";
import { useProblem, useWords } from "./words.tsx";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/me"), staleTime: 60_000, retry: false });

export const RISK_LOOK: Record<Risk | "info", { icon: LucideIcon; text: string; fill: string }> = {
  normal: { icon: CircleCheck, text: "text-safe", fill: "bg-fill-safe" }, info: { icon: Info, text: "text-accent", fill: "bg-fill-accent" },
  watch: { icon: Eye, text: "text-watch", fill: "bg-fill-watch" }, warning: { icon: TriangleAlert, text: "text-warning", fill: "bg-fill-warning" },
  danger: { icon: Siren, text: "text-danger", fill: "bg-fill-danger" },
};

/** Language, and light or night. The same two as in the app. */
export function LookButtons() {
  const { t, lang, setLang } = useWords();
  const dark = useDark();
  return (
    <>
      <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} lang={lang === "ne" ? "en" : "ne"} className="glass-strong min-h-11 rounded-full px-4 font-semibold hover:text-accent">{lang === "ne" ? "English" : "नेपाली"}</button>
      <button type="button" onClick={() => setTheme(dark ? "light" : "dark")} aria-label={dark ? t("उज्यालो", "Light mode") : t("रात", "Night mode")} className="glass-strong grid size-11 place-items-center rounded-full hover:text-accent">{dark ? <Sun size={20} /> : <Moon size={20} />}</button>
    </>
  );
}

export function Card({ title, action, className = "", children }: { title?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={`glass rounded-3xl p-5 ${className}`}>
      {(title || action) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">{title && <h2 className="text-lg">{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}

const LOOK = {
  main: "bg-fill-accent text-white shadow-sm hover:brightness-110", danger: "bg-fill-danger text-white shadow-sm hover:brightness-110",
  safe: "bg-fill-safe text-white shadow-sm hover:brightness-110", plain: "bg-field text-ink border border-line hover:bg-press", quiet: "text-accent hover:bg-press",
};
export function Button({ look = "main", className = "", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOK }) {
  return <button type="button" {...rest} className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 py-1.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${LOOK[look]} ${className}`} />;
}

// Like the segmented control on a Mac.
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: { value: T; text: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded-2xl bg-press p-1">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-xl px-3.5 text-sm font-semibold transition ${value === o.value ? "glass-strong" : "text-soft hover:text-ink"}`}>{o.text}</button>
      ))}
    </div>
  );
}

export function Sheet({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useWords();
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={`glass-strong m-auto max-h-[90dvh] ${wide ? "w-[min(46rem,calc(100vw-1.5rem))]" : "w-[min(30rem,calc(100vw-1.5rem))]"} overflow-y-auto rounded-3xl p-6 text-ink`}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 className="text-xl">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t("बन्द गर्नुहोस्", "Close")} className="-m-1 grid size-9 shrink-0 place-items-center rounded-full hover:bg-press"><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-sm font-semibold">{label}</span>{children}{hint && <span className="mt-1 block text-sm text-soft">{hint}</span>}</label>;
}
export function Problem({ error }: { error: unknown }) {
  const problem = useProblem();
  return error ? <p role="alert" className="flex items-start gap-2 rounded-2xl bg-press px-3 py-2 font-medium text-danger"><CircleAlert size={20} className="mt-0.5 shrink-0" />{problem(error)}</p> : null;
}
export function Tag({ level, children }: { level: Level | Risk; children: React.ReactNode }) {
  const { icon: Icon, fill } = RISK_LOOK[level];
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-white ${fill}`}><Icon size={15} aria-hidden />{children}</span>;
}
export function Empty({ children }: { children: React.ReactNode }) { return <p className="py-6 text-center text-soft">{children}</p>; }
export function Wait() { const { t } = useWords(); return <p role="status" className="py-10 text-center text-soft">{t("खुल्दैछ…", "Loading…")}</p>; }

// A bar that shows how far an alert got: reached the phone, seen, answered.
export function Reach({ people, delivered, seen, answered }: { people: number; delivered: number; seen: number; answered: number }) {
  const { t } = useWords();
  const part = (n: number) => `${people ? (100 * n) / people : 0}%`;
  return (
    <div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-press" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent/35 transition-all duration-500" style={{ width: part(delivered) }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent/70 transition-all duration-500" style={{ width: part(seen) }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-safe transition-all duration-500" style={{ width: part(answered) }} />
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-4 text-sm tabular-nums">
        <span>{t("फोनमा पुग्यो", "Reached the phone")} <b>{delivered}/{people}</b></span><span>{t("हेर्‍यो", "Seen")} <b>{seen}</b></span><span className="text-safe">{t("जवाफ दियो", "Answered")} <b>{answered}</b></span>
      </p>
    </div>
  );
}

export interface Mark { id: string; lat: number; lng: number; text: string; color: string }
export function Map({ center, marks, className = "h-72", onPick }: { center: [number, number]; marks: Mark[]; className?: string; onPick?: (lat: number, lng: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: L.Map; layer: L.LayerGroup } | null>(null);
  const start = useRef(center), pick = useRef(onPick);
  pick.current = onPick;
  const [lat, lng] = center;
  useEffect(() => { if (pick.current) map.current?.map.setView([lat, lng], Math.max(12, map.current.map.getZoom())); }, [lat, lng]);
  useEffect(() => {
    const m = L.map(box.current!, { scrollWheelZoom: false }).setView(start.current, 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
    m.on("click", (e) => pick.current?.(e.latlng.lat, e.latlng.lng));
    map.current = { map: m, layer: L.layerGroup().addTo(m) };
    return () => { m.remove(); map.current = null; };
  }, []);
  const key = JSON.stringify(marks);
  useEffect(() => {
    const now = map.current, list = JSON.parse(key) as Mark[];
    if (!now) return;
    now.layer.clearLayers();
    for (const m of list) {
      const text = document.createElement("span");
      text.textContent = m.text;
      L.circleMarker([m.lat, m.lng], { radius: 10, color: "#fff", weight: 2.5, fillColor: m.color, fillOpacity: 1 }).bindTooltip(text, { direction: "top" }).addTo(now.layer);
    }
    if (list.length > 1) now.map.fitBounds(L.latLngBounds(list.map((m) => [m.lat, m.lng])), { padding: [40, 40], maxZoom: 14 });
  }, [key]);
  return <div ref={box} className={`isolate w-full ${className}`} />;
}
