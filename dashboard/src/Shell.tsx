import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Building2, HandHeart, House, Inbox, Landmark, LogOut, Megaphone, Package, Send, Settings, Users, Waves } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { adminApi, api, ApiError, type AdminOverview, type StaffNotice } from "./api.ts";
import { Login } from "./pages/Login.tsx";
import type { OverviewData } from "./pages/Overview.tsx";
import { River } from "./Scene.tsx";
import { Button, Empty, LookButtons, Sheet, useMe, Wait } from "./ui.tsx";
import { dayClock, useWords, wardLabel } from "./words.tsx";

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
        if (msg.type === "bell") { void client.invalidateQueries({ queryKey: ["bell"] }); return; }
        if (msg.type === "settings") {
          for (const key of ["me", "sms-settings", "sms-gateway"]) void client.invalidateQueries({ queryKey: [key] });
          return;
        }
        if (msg.type === "admin_changed") {
          for (const key of ["admin-overview", "admin-wards", "admin-ward", "admin-log"]) void client.invalidateQueries({ queryKey: [key] });
          return;
        }
        const keys: Record<string, string[]> = {
          alerts: ["alerts", "alert", "overview", "admin-overview"],
          help: ["help", "collections", "overview", "admin-overview"],
          people: ["people", "overview", "preview", "campaigns", "campaign-preview", "admin-overview", "admin-wards"],
          campaigns: ["campaigns", "campaign"],
          risk: ["rivers", "overview"],
          municipality: ["services", "collections", "admin-services", "supplies", "readiness", "admin-overview", "overview"],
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

export function Shell() {
  const { t, lang } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const writing = useLocation().pathname === "/alerts/new";
  const signedOut = me.error instanceof ApiError && me.error.code === "SIGN_IN";
  const isSuper = me.data?.me.role === "super_admin";
  const online = useLive(!!me.data && !signedOut);
  const bell = useQuery({ queryKey: ["bell"], queryFn: () => api.get<{ notices: StaffNotice[] }>("/bell"), enabled: !!me.data });
  const [bellOpen, setBellOpen] = useState(false), [fresh, setFresh] = useState<StaffNotice | null>(null);
  const newest = bell.data?.notices[0], last = useRef<string | null>(null);
  useEffect(() => { // something new came while the page is open: show it, and on the computer when another page is in front
    if (!bell.data) return;
    if (newest && last.current !== null && Number(newest.id) > Number(last.current) && !newest.read_at) {
      setFresh(newest);
      if (document.hidden && "Notification" in window && Notification.permission === "granted") new Notification(t(newest.title_ne, newest.title_en), { body: newest.body, icon: "/icon.svg" });
    }
    last.current = newest?.id ?? "0";
  }, [bell.data, newest, t]);
  const overview = useQuery({ queryKey: ["overview"], queryFn: () => api.get<OverviewData>("/overview"), enabled: !!me.data && !isSuper });
  const adminOverview = useQuery({ queryKey: ["admin-overview"], queryFn: () => adminApi.get<AdminOverview>("/overview"), enabled: !!me.data && isSuper });

  if (signedOut) return <><River stations={[]} /><Login /></>;
  if (!me.data) return <Wait />;

  const signOut = async () => { await api.post("/logout"); client.clear(); location.assign("/"); };

  const bellCount = bell.data?.notices.filter((n) => !n.read_at).length ?? 0;
  const links = isSuper ? [
    { to: "/", icon: House, text: t("मुख्य", "Overview") },
    { to: "/readiness", icon: Waves, text: t("पूर्वतयारी", "Readiness") },
    { to: "/requests", icon: Inbox, text: t("वडाका माग", "Requests"), count: adminOverview.data?.activity.new_services },
    { to: "/supplies", icon: Package, text: t("सामान", "Supplies") },
    { to: "/wards", icon: Building2, text: t("वडाहरू", "Wards"), count: adminOverview.data?.wards.pending },
    { to: "/settings", icon: Settings, text: t("सेटिङ", "Settings") },
  ] : [
    { to: "/", icon: House, text: t("मुख्य", "Overview") },
    { to: "/alerts", icon: BellRing, text: t("सूचना", "Alerts") },
    { to: "/rivers", icon: Waves, text: t("नदी र वर्षा", "Rivers") },
    { to: "/help", icon: HandHeart, text: t("मद्दत", "Help"), count: overview.data?.help.new },
    { to: "/people", icon: Users, text: t("मानिस", "People"), count: overview.data?.people.pending_verification },
    { to: "/services", icon: Landmark, text: t("नगरपालिका", "Municipality"), count: overview.data?.collections?.pending },
    { to: "/campaigns", icon: Megaphone, text: t("अभियान", "Campaign") },
    { to: "/settings", icon: Settings, text: t("सेटिङ", "Settings") },
  ];
  const ward = me.data.ward;

  return (
    <>
      <River stations={overview.data?.stations ?? []} />
      <div className="mx-auto flex max-w-[88rem] gap-5 p-3 pb-24 lg:p-5">
        <aside className="glass sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-60 shrink-0 flex-col rounded-3xl p-3 lg:flex">
          <Link to="/" className="flex items-center gap-3 px-2 py-2">
            <img src="/icon.svg" alt="" className="size-10" />
            <span className="min-w-0 leading-tight"><b className="block text-lg">सुनियो</b><span className="block truncate text-sm text-soft">{isSuper ? me.data.municipality : ward ? wardLabel(ward, lang) : ""}</span></span>
          </Link>
          {!isSuper && <Link to="/alerts/new" className="my-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-fill-danger font-semibold text-white shadow-md hover:brightness-110"><Send size={18} />{t("सूचना पठाउनुहोस्", "Send an alert")}</Link>}
          <nav className="mt-2 flex flex-1 flex-col gap-1 overflow-y-auto" aria-label={t("मेनु", "Menu")}>{links.map((l) => <Item key={l.to} {...l} />)}</nav>
          <button type="button" onClick={signOut} className="flex min-h-10 items-center gap-2 rounded-xl px-3 text-left text-soft hover:bg-press"><LogOut size={18} />{t("बाहिर निस्कनुहोस्", "Sign out")}</button>
        </aside>
        <main className="min-w-0 flex-1">
          <div className="mb-4 flex items-center gap-2">
            <Link to="/" className="flex min-w-0 items-center gap-2 lg:hidden"><img src="/icon.svg" alt="" className="size-9" /><b className="truncate">{isSuper ? me.data.municipality : ward ? wardLabel(ward, lang) : ""}</b></Link>
            <span className="flex-1" />
            <LookButtons />
            <button type="button" onClick={() => setBellOpen(true)} aria-label={t(`सूचना, ${bellCount} नयाँ`, `Notifications, ${bellCount} new`)} className="glass-strong relative grid size-11 place-items-center rounded-full hover:text-accent">
              <Bell size={20} />{bellCount > 0 && <span className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-fill-danger px-1 text-xs font-bold text-white tabular-nums">{bellCount}</span>}
            </button>
          </div>
          {!online && <p role="status" className="glass-strong mb-4 rounded-2xl px-4 py-2 font-medium text-warning">{t("सर्भरसँग सम्पर्क टुट्यो। फेरि जोडिँदैछ…", "Lost the connection to the server. Connecting again…")}</p>}
          <Outlet />
        </main>
      </div>
      <nav className="glass-strong fixed inset-x-3 bottom-3 z-20 flex justify-around rounded-3xl p-1.5 lg:hidden" aria-label={t("मेनु", "Menu")}>{links.map((l) => <Item key={l.to} {...l} small />)}</nav>
      {!isSuper && !writing && <Link to="/alerts/new" aria-label={t("सूचना पठाउनुहोस्", "Send an alert")} className="fixed right-4 bottom-24 z-20 grid size-14 place-items-center rounded-full bg-fill-danger text-white shadow-lg lg:hidden"><Send size={22} /></Link>}
      {bellOpen && <BellSheet notices={bell.data?.notices ?? []} onClose={() => { setBellOpen(false); if (bellCount) void api.post("/bell/read").then(() => client.invalidateQueries({ queryKey: ["bell"] })); }} />}
      <Toast notice={fresh} onClose={() => setFresh(null)} />
    </>
  );
}

function BellSheet({ notices, onClose }: { notices: StaffNotice[]; onClose: () => void }) {
  const { t } = useWords();
  const [may, setMay] = useState(() => ("Notification" in window ? Notification.permission : "denied"));
  return (
    <Sheet title={t("सूचनाहरू", "Notifications")} onClose={onClose}>
      {may === "default" && <Button look="plain" className="mb-3 w-full" onClick={() => void Notification.requestPermission().then(setMay)}><Bell size={17} />{t("अर्को पाना खोलेको बेला पनि देखाउनुहोस्", "Show them also when another page is open")}</Button>}
      {notices.length ? <ul className="-mx-2 space-y-1">{notices.map((n) => (
        <li key={n.id}><Link to={n.link} onClick={onClose} className={`block rounded-2xl px-3 py-2.5 hover:bg-press ${n.read_at ? "" : "bg-accent/10"}`}>
          <span className="flex items-baseline justify-between gap-3"><b className={n.level === "danger" ? "text-danger" : n.level === "warning" ? "text-warning" : ""}>{t(n.title_ne, n.title_en)}</b><span className="shrink-0 text-xs text-soft tabular-nums">{dayClock(n.created_at)}</span></span>
          {n.body && <span className="block">{n.body}</span>}</Link></li>))}</ul>
        : <Empty>{t("अहिलेसम्म केही छैन।", "Nothing yet.")}</Empty>}
    </Sheet>
  );
}
function Toast({ notice, onClose }: { notice: StaffNotice | null; onClose: () => void }) {
  const { t } = useWords();
  useEffect(() => { if (!notice) return; const id = setTimeout(onClose, 9000); return () => clearTimeout(id); }, [notice, onClose]);
  if (!notice) return null;
  return (
    <Link role="alert" to={notice.link} onClick={onClose} className="glass-strong fixed top-4 right-4 z-40 block w-[min(22rem,calc(100vw-2rem))] rounded-3xl p-4">
      <b className={`flex items-center gap-2 ${notice.level === "danger" ? "text-danger" : notice.level === "warning" ? "text-warning" : "text-accent"}`}><Bell size={18} />{t(notice.title_ne, notice.title_en)}</b>
      {notice.body && <span className="mt-0.5 block">{notice.body}</span>}
    </Link>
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
