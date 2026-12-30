import { useQuery } from "@tanstack/react-query";
import { ArrowRight, HandHeart, Megaphone, ShieldCheck, UserCheck } from "lucide-react";
import { Link } from "react-router";
import { api, type Alert, type Station, type WardRisk } from "../api.ts";
import { Card, Empty, Reach, RISK_LOOK, Tag, useMe, Wait } from "../ui.tsx";
import { clock, dayClock, LEVEL, RISK, useReason, useWords } from "../words.tsx";

export interface OverviewData {
  ward: WardRisk; stations: Station[]; alerts: Alert[];
  people: {
    people: number; members: number; sample: number; with_app: number;
    verified: number; pending_verification: number; rejected: number;
    verified_with_app: number; verified_without_app: number; without_app: number;
  };
  help: { new: number; urgent: number; moving: number; received: number };
  collections?: { pending: number; total: number };
}

export function RiskCard({ ward }: { ward: WardRisk }) {
  const { t } = useWords();
  const reason = useReason();
  const { icon: Icon, text } = RISK_LOOK[ward.risk_level];
  const reasons = ward.risk.reasons ?? [];
  return (
    <section className="glass rounded-3xl p-6">
      <p className="text-soft">{t("अहिले बाढीको जोखिम", "Flood risk now")}</p>
      <p className={`mt-1 flex items-center gap-3 text-4xl font-bold tracking-tight ${text}`}><Icon size={38} aria-hidden />{t(...RISK[ward.risk_level])}</p>
      {reasons.length ? <ul className="mt-3 space-y-1 font-medium">{reasons.map((r, i) => <li key={i}>{reason(r)}</li>)}</ul>
        : <p className="mt-3">{ward.risk_at ? t("नदीको सतह र वर्षा अहिले सामान्य छ।", "River levels and rain are normal now.") : t("नदीको तथ्याङ्क आउँदैछ…", "Getting river data…")}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        {ward.risk_level !== "normal" && <Link to={`/alerts/new?level=${ward.risk_level}`} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-fill-danger px-4 font-semibold text-white">{t("सूचना तयार गर्नुहोस्", "Prepare an alert")}<ArrowRight size={18} /></Link>}
        {ward.risk_at && <span className="text-sm text-soft">{t("जाँचेको समय", "Checked at")} {clock(ward.risk_at)}. {t("सूचना पठाउने निर्णय मान्छेले गर्छ।", "A person decides whether to alert.")}</span>}
      </div>
    </section>
  );
}

export function Overview() {
  const { t } = useWords();
  const me = useMe();
  const { data } = useQuery({ queryKey: ["overview"], queryFn: () => api.get<OverviewData>("/overview") });
  if (!data || !me.data) return <Wait />;
  const { people, help } = data;
  const missing = !me.data.connected.sms;
  const paused = !me.data.sms_settings.enabled;
  const numbers = [
    { to: "/people?verification=verified&app=yes", icon: ShieldCheck, n: people.verified_with_app, text: t("प्रमाणित एप प्रयोगकर्ता", "Verified app users"), more: t(`${people.verified} प्रमाणित घरमध्ये (${people.with_app} कुल एप)`, `of ${people.verified} verified (${people.with_app} total app)`) },
    { to: "/people?verification=pending", icon: UserCheck, n: people.pending_verification, text: t("जाँच बाँकी नागरिकता/NID", "Pending ID checks"), more: t(`${people.people} दर्ता, ${people.members} जना`, `${people.people} homes, ${people.members} people`), warn: people.pending_verification > 0 },
    { to: "/campaigns", icon: Megaphone, n: people.without_app, text: t("अभियान लक्ष्य (एप छैन)", "No app (campaign)"), more: t(`${people.verified_without_app} प्रमाणित, SMS/फोन आवश्यक`, `${people.verified_without_app} verified need SMS/call`) },
    { to: "/help", icon: HandHeart, n: help.new, text: t("नयाँ मद्दत माग", "New help requests"), more: help.urgent ? t(`${help.urgent} उद्धार वा उपचार`, `${help.urgent} rescue or medical`) : t(`${help.moving} बाटोमा`, `${help.moving} on the way`), hot: help.urgent > 0 },
  ];
  return (
    <div className="space-y-5">
      <h1 className="sr-only">{t("मुख्य", "Overview")}</h1>
      <RiskCard ward={data.ward} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {numbers.map(({ to, icon: Icon, n, text, more, hot, warn }) => (
          <Link key={to} to={to} className="glass rounded-3xl p-5 transition hover:-translate-y-0.5">
            <span className="flex items-center gap-2 text-sm text-soft"><Icon size={18} />{text}</span>
            <span className={`block text-4xl font-bold tracking-tight tabular-nums ${hot ? "text-danger" : warn ? "text-warning" : ""}`}>{n}</span>
            <span className={`text-sm ${hot ? "font-semibold text-danger" : "text-soft"}`}>{more}</span>
          </Link>
        ))}
      </div>
      {missing && (
        <Link to="/settings" className="glass block rounded-2xl px-4 py-3 font-medium text-warning">
          {paused
            ? t("SMS फर्वार्डिङ बन्द गरिएको छ (ब्यालेन्स बचत मोड)। सेटिङमा गएर खोल्न सकिन्छ।", "SMS forwarding is turned OFF (balance-saving mode). You can re-enable it in Settings.")
            : t("SMS अझै जोडिएको छैन। अहिले एप भएकालाई मात्र खबर पुग्छ।", "SMS is not connected yet. Only people with the app are reached now.")}
        </Link>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={t("भर्खरका सूचना", "Latest alerts")} action={<Link to="/alerts" className="font-semibold text-accent">{t("सबै", "All")}</Link>}>
          {data.alerts.length ? <ul className="space-y-4">{data.alerts.slice(0, 3).map((a) => <AlertRow key={a.id} a={a} />)}</ul> : <Empty>{t("अहिलेसम्म कुनै सूचना पठाइएको छैन।", "No alert has been sent yet.")}</Empty>}
        </Card>
        <Card title={t("नजिकका नदी", "Nearby rivers")} action={<Link to="/rivers" className="font-semibold text-accent">{t("विस्तृत", "Details")}</Link>}>
          {data.stations.filter((s) => s.kind === "river").map((s) => <RiverLine key={s.id} s={s} />)}
          {!data.stations.length && <Empty>{t("नदीको तथ्याङ्क आउँदैछ…", "Getting river data…")}</Empty>}
        </Card>
      </div>
    </div>
  );
}

export function AlertRow({ a }: { a: Alert }) {
  const { t } = useWords();
  return (
    <li>
      <Link to={`/alerts/${a.id}`} className="-mx-2 block rounded-2xl px-2 py-2 hover:bg-press">
        <div className="mb-2 flex flex-wrap items-center gap-2"><Tag level={a.level}>{t(...LEVEL[a.level])}</Tag>{a.practice && <span className="rounded-full border border-line px-2 text-sm font-medium">{t("अभ्यास", "Practice")}</span>}
          {a.cancelled_at && <span className="text-sm font-medium text-soft">{t("रोकियो", "Stopped")}</span>}<span className="ml-auto text-sm text-soft tabular-nums">{dayClock(a.created_at)}</span></div>
        <p className="mb-2 font-semibold">{t(a.title_ne, a.title_en || a.title_ne)}</p>
        <Reach people={a.people} delivered={a.delivered} seen={a.seen} answered={a.safe + a.need_help} />
      </Link>
    </li>
  );
}

export function RiverLine({ s }: { s: Station }) {
  const { t } = useWords();
  const top = s.danger_level ?? s.warning_level;
  const at = (v: number) => `${Math.min(100, (100 * v) / (top! * 1.1))}%`;
  return (
    <div className="border-t border-line py-3 first:border-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3"><span className="font-medium">{s.name}</span><b className="text-xl whitespace-nowrap tabular-nums">{s.value === null ? "–" : `${s.value.toFixed(2)} m`}</b></div>
      {top && s.value !== null && (
        <div className="relative mt-1.5 h-2.5 rounded-full bg-press" aria-hidden>
          <div className={`absolute inset-y-0 left-0 rounded-full ${s.danger_level && s.value >= s.danger_level ? "bg-danger" : s.warning_level && s.value >= s.warning_level ? "bg-warning" : "bg-accent"}`} style={{ width: at(s.value) }} />
          {s.warning_level && <i className="absolute -inset-y-1 w-0.5 bg-warning" style={{ left: at(s.warning_level) }} />}{s.danger_level && <i className="absolute -inset-y-1 w-0.5 bg-danger" style={{ left: at(s.danger_level) }} />}
        </div>
      )}
      <p className="mt-1 text-sm text-soft tabular-nums">{s.warning_level && `${t("सतर्कता", "Warning")} ${s.warning_level} m`}{s.danger_level && `, ${t("खतरा", "danger")} ${s.danger_level} m`}. {s.measured_at && dayClock(s.measured_at)} {s.old && <b className="text-warning">{t("पुरानो मापन", "Old reading")}</b>}</p>
    </div>
  );
}
