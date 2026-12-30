import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Building2, HandHeart, House, LogOut, Megaphone, Send, Settings, Users, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { adminApi, api, ApiError, type AdminOverview, type Station } from "./api.ts";
import { Login } from "./pages/Login.tsx";
import type { OverviewData } from "./pages/Overview.tsx";
import { useMe, Wait } from "./ui.tsx";
import { useWords, wardLabel } from "./words.tsx";

// The server tells every open dashboard what changed, so nobody presses refresh.
function useLive(on: boolean) {
  const client = useQueryClient();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (!on) return;
    let ws: WebSocket, again: ReturnType<typeof setTimeout>, closed = false, wait = 1000;
    const open = () => {
      ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/ward/live`);
      ws.onopen = () => { wait = 1000; setOnline(true); void client.invalidateQueries(); }; // catch up on what was missed
      ws.onmessage = (m) => {
        const msg = JSON.parse(m.data) as { type?: string; what?: string };
        if (msg.type === "admin_changed") {
          for (const key of ["admin-overview", "admin-wards", "admin-ward", "admin-log"]) void client.invalidateQueries({ queryKey: [key] });
          return;
        }
        const keys: Record<string, string[]> = {
          alerts: ["alerts", "alert", "overview", "admin-overview"],
          help: ["help", "overview", "admin-overview"],
          people: ["people", "overview", "preview", "campaigns", "campaign-preview", "admin-overview", "admin-wards"],
          campaigns: ["campaigns", "campaign"],
          risk: ["rivers", "overview"],
        };
        for (const key of keys[msg.what ?? ""] ?? []) void client.invalidateQueries({ queryKey: [key] });
      };
      ws.onclose = () => { if (closed) return; setOnline(false); again = setTimeout(open, wait); wait = Math.min(wait * 2, 15_000); };
    };
    open();
    return () => { closed = true; clearTimeout(again); ws.close(); };
  }, [on, client]);
  return online;
}

const Wave = () => (
  <svg viewBox="0 0 2400 46" preserveAspectRatio="none" aria-hidden><path fill="var(--water)" d="M0 46V24C150 4 300 4 450 20s300 20 450 4 200-14 300 0 300 0 450-20 300 0 450 16 200 14 300 4V46z" /></svg>
);
export function River({ stations }: { stations: Station[] }) {
  const fullness = stations.filter((s) => s.kind === "river" && !s.old && s.value !== null && (s.danger_level ?? s.warning_level)).map((s) => s.value! / (s.danger_level ?? s.warning_level!));
  const height = 8 + 62 * Math.min(1, Math.max(0, ...fullness)); // 8% when dry, 70% at the danger level
  return <div className="river" style={{ height: `${height}vh` }} aria-hidden><Wave /><Wave /><div /></div>;
}

export function Shell() {
  const { t, lang, setLang } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const writing = useLocation().pathname === "/alerts/new";
  const signedOut = me.error instanceof ApiError && me.error.code === "SIGN_IN";
  const isSuper = me.data?.me.role === "super_admin";
  const online = useLive(!!me.data && !signedOut);
  const overview = useQuery({ queryKey: ["overview"], queryFn: () => api.get<OverviewData>("/overview"), enabled: !!me.data && !isSuper });
  const adminOverview = useQuery({ queryKey: ["admin-overview"], queryFn: () => adminApi.get<AdminOverview>("/overview"), enabled: !!me.data && isSuper });

  if (signedOut) return <><River stations={[]} /><Login /></>;
  if (!me.data) return <Wait />;

  const signOut = async () => { await api.post("/logout"); client.clear(); location.assign("/"); };

  if (isSuper) {
    const pendingWards = adminOverview.data?.wards.pending ?? 0;
    const links = [
      { to: "/", icon: House, text: t("मुख्य", "Overview") },
      { to: "/wards", icon: Building2, text: t("वडाहरू", "Wards"), count: pendingWards },
      { to: "/settings", icon: Settings, text: t("सेटिङ", "Settings") },
    ];
    return (
      <>
        <River stations={[]} />
        <div className="mx-auto flex max-w-[88rem] gap-5 p-3 pb-24 lg:p-5">
          <aside className="glass sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-60 shrink-0 flex-col rounded-3xl p-3 lg:flex">
            <Link to="/" className="flex items-center gap-3 px-2 py-2">
              <img src="/icon.svg" alt="" className="size-10" />
              <span className="min-w-0 leading-tight">
                <b className="block text-lg">सुनियो</b>
                <span className="block truncate text-sm text-soft">{me.data.municipality}</span>
              </span>
            </Link>
            <nav className="mt-3 flex flex-1 flex-col gap-1" aria-label={t("मेनु", "Menu")}>{links.map((l) => <Item key={l.to} {...l} />)}</nav>
            <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-xl px-3 text-left font-medium text-accent hover:bg-press" lang={lang === "ne" ? "en" : "ne"}>{lang === "ne" ? "English" : "नेपाली"}</button>
            <button type="button" onClick={signOut} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-left text-soft hover:bg-press"><LogOut size={18} />{t("बाहिर निस्कनुहोस्", "Sign out")}</button>
          </aside>
          <main className="min-w-0 flex-1">
            {!online && <p role="status" className="glass-strong mb-4 rounded-2xl px-4 py-2 font-medium text-warning">{t("सर्भरसँग सम्पर्क टुट्यो। फेरि जोडिँदैछ…", "Lost the connection to the server. Connecting again…")}</p>}
            <Outlet />
          </main>
        </div>
        <nav className="glass-strong fixed inset-x-3 bottom-3 z-20 flex justify-around rounded-3xl p-1.5 lg:hidden" aria-label={t("मेनु", "Menu")}>
          {links.map((l) => <Item key={l.to} {...l} small />)}
        </nav>
      </>
    );
  }

  const news = overview.data?.help.new ?? 0;
  const pendingIds = overview.data?.people.pending_verification ?? 0;
  const links = [
    { to: "/", icon: House, text: t("मुख्य", "Overview") },
    { to: "/alerts", icon: BellRing, text: t("सूचना", "Alerts") },
    { to: "/rivers", icon: Waves, text: t("नदी र वर्षा", "Rivers") },
    { to: "/help", icon: HandHeart, text: t("मद्दत", "Help"), count: news },
    { to: "/people", icon: Users, text: t("मानिस", "People"), count: pendingIds },
    { to: "/campaigns", icon: Megaphone, text: t("अभियान", "Campaign") },
    { to: "/settings", icon: Settings, text: t("सेटिङ", "Settings") },
  ];

  return (
    <>
      <River stations={overview.data?.stations ?? []} />
      <div className="mx-auto flex max-w-[88rem] gap-5 p-3 pb-24 lg:p-5">
        <aside className="glass sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-60 shrink-0 flex-col rounded-3xl p-3 lg:flex">
          <Link to="/" className="flex items-center gap-3 px-2 py-2">
            <img src="/icon.svg" alt="" className="size-10" />
            <span className="min-w-0 leading-tight">
              <b className="block text-lg">सुनियो</b>
              <span className="block truncate text-sm text-soft">{me.data.ward ? wardLabel(me.data.ward, lang) : ""}</span>
            </span>
          </Link>
          <Link to="/alerts/new" className="my-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-fill-danger font-semibold text-white shadow-md hover:brightness-110"><Send size={18} />{t("सूचना पठाउनुहोस्", "Send an alert")}</Link>
          <nav className="flex flex-1 flex-col gap-1" aria-label={t("मेनु", "Menu")}>{links.map((l) => <Item key={l.to} {...l} />)}</nav>
          <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-xl px-3 text-left font-medium text-accent hover:bg-press" lang={lang === "ne" ? "en" : "ne"}>{lang === "ne" ? "English" : "नेपाली"}</button>
          <button type="button" onClick={signOut} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-left text-soft hover:bg-press"><LogOut size={18} />{t("बाहिर निस्कनुहोस्", "Sign out")}</button>
        </aside>
        <main className="min-w-0 flex-1">
          {!online && <p role="status" className="glass-strong mb-4 rounded-2xl px-4 py-2 font-medium text-warning">{t("सर्भरसँग सम्पर्क टुट्यो। फेरि जोडिँदैछ…", "Lost the connection to the server. Connecting again…")}</p>}
          <Outlet />
        </main>
      </div>
      <nav className="glass-strong fixed inset-x-3 bottom-3 z-20 flex justify-around rounded-3xl p-1.5 lg:hidden" aria-label={t("मेनु", "Menu")}>
        {links.map((l) => <Item key={l.to} {...l} small />)}
      </nav>
      {!writing && <Link to="/alerts/new" aria-label={t("सूचना पठाउनुहोस्", "Send an alert")} className="fixed right-4 bottom-24 z-20 grid size-14 place-items-center rounded-full bg-fill-danger text-white shadow-lg lg:hidden"><Send size={22} /></Link>}
    </>
  );
}
function Item({ to, icon: Icon, text, count, small }: { to: string; icon: typeof House; text: string; count?: number; small?: boolean }) {
  return (
    <NavLink to={to} end={to === "/"} className={({ isActive }) => `relative flex items-center rounded-2xl font-medium transition ${small ? "min-w-10 flex-col px-1 py-1 text-[10px]" : "min-h-11 gap-3 px-3"} ${isActive ? "bg-accent/15 font-semibold text-accent" : "hover:bg-press"}`}>
      <Icon size={20} aria-hidden /><span className={small ? "max-w-12 truncate" : ""}>{text}</span>
      {!!count && <span className={`${small ? "absolute top-0 right-0" : "ml-auto"} grid min-w-6 place-items-center rounded-full bg-fill-danger px-1.5 text-xs font-semibold text-white tabular-nums`}>{count}</span>}
    </NavLink>
  );
}
