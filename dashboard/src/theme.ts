import { useSyncExternalStore } from "react";

// Light, night, or as the computer. Written on <html>, so the style sheet needs one rule for the night.
export type Theme = "light" | "dark" | "system";
const night = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
const saved = (): Theme => { const v = localStorage.getItem("theme"); return v === "light" || v === "dark" ? v : "system"; };
const apply = () => { document.documentElement.dataset.theme = saved() === "system" ? (night.matches ? "dark" : "light") : saved(); listeners.forEach((l) => l()); };
night.addEventListener("change", apply);
apply();

export const useDark = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => document.documentElement.dataset.theme === "dark");
export const setTheme = (t: Theme) => { localStorage.setItem("theme", t); apply(); };
