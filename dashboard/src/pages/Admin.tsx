import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, CircleCheck, CircleDashed, Clock, Megaphone, Send, ShieldCheck, Smartphone, Trash2, Users, XCircle } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { adminApi, api, type AdminOverview, type HelpStatus, type Kind, type Special, type VerificationStatus, type WardStatus, type WardSummary } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, Sheet, Tag, useMe, Wait } from "../ui.tsx";
import { dayClock, HELP, KIND, RISK, SPECIAL, useWords, VERIFICATION, WARD_STATUS, wardLabel } from "../words.tsx";
import { Message } from "./Readiness.tsx";

const STATUS_BADGE: Record<WardStatus, string> = {
  open: "bg-press text-soft",
  pending: "bg-fill-warning text-white",
  approved: "bg-fill-safe text-white",
  rejected: "bg-fill-danger text-white",
  suspended: "bg-press text-danger border border-danger",
};

export function AdminOverviewPage() {
  const { t, lang } = useWords();
  const { data } = useQuery({ queryKey: ["admin-overview"], queryFn: () => adminApi.get<AdminOverview>("/overview") });
  const [selected, setSelected] = useState<WardSummary | null>(null);
  if (!data) return <Wait />;
  const { wards, people, activity, list } = data;
  const pending = list.filter((w) => w.status === "pending");
  const kpis = [
    { to: "/wards?status=pending", icon: Clock, n: wards.pending, label: t("समीक्षा बाँकी वडा", "Pending wards"), sub: t(`${wards.approved} स्वीकृत, कुल ${wards.total}`, `${wards.approved} approved of ${wards.total}`), hot: wards.pending > 0 },
    { to: "/wards?status=approved", icon: ShieldCheck, n: people.verified_with_app, label: t("प्रमाणित एप प्रयोगकर्ता", "Verified app users"), sub: t(`${people.verified} प्रमाणित घरमध्ये`, `of ${people.verified} verified homes`) },
    { to: "/wards", icon: Users, n: people.total, label: t("दर्ता भएका घर", "Total homes"), sub: t(`${people.pending_verification} जाँच बाँकी`, `${people.pending_verification} pending check`) },
    { to: "/wards", icon: Megaphone, n: people.without_app, label: t("अभियान लक्ष्य (एप छैन)", "No app (campaign)"), sub: t(`${people.with_app} एप चलाउँछन्`, `${people.with_app} have the app`) },
  ];

  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{data.municipality}</h1>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ to, icon: Icon, n, label, sub, hot }) => (
          <Link key={label} to={to} className="glass rounded-3xl p-5 transition hover:-translate-y-0.5">
            <span className="flex items-center gap-2 text-sm text-soft"><Icon size={18} />{label}</span>
            <span className={`block text-4xl font-bold tracking-tight tabular-nums ${hot ? "text-warning" : ""}`}>{n}</span>
            <span className="text-sm text-soft">{sub}</span>
          </Link>
        ))}
      </div>

      {pending.length > 0 && (
        <Card title={t(`समीक्षा बाँकी वडाहरू (${pending.length})`, `Wards awaiting approval (${pending.length})`)} className="ring-2 ring-warning/60">
          <ul className="divide-y divide-line">
            {pending.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <b className="text-base">{wardLabel(w, lang)}</b>
                  <p className="text-sm text-soft">{w.contact_name} · {w.contact_email} · {w.phone}</p>
                  <p className="text-xs text-soft">{dayClock(w.created_at)}</p>
                </div>
                <Button onClick={() => setSelected(w)}>{t("जाँच / निर्णय", "Review")}</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={t("सबै वडाहरूको स्थिति", "All wards overview")} action={<Link to="/wards" className="font-semibold text-accent">{t("व्यवस्थापन", "Manage")}</Link>}>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-line text-soft">
                <tr>
                  <th className="py-2 pr-3">{t("वडा", "Ward")}</th>
                  <th className="py-2 pr-3">{t("स्थिति", "Status")}</th>
                  <th className="py-2 pr-3">{t("जोखिम", "Risk")}</th>
                  <th className="py-2 pr-3 text-right">{t("घर", "Homes")}</th>
                  <th className="py-2 pr-3 text-right">{t("प्रमाणित", "Verified")}</th>
                  <th className="py-2 pr-3 text-right">{t("प्रमाणित एप", "Verified App")}</th>
                  <th className="py-2 pr-3 text-right">{t("जाँच बाँकी", "Pending ID")}</th>
                  <th className="py-2 text-right">{t("कारबाही", "Action")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2.5 pr-3"><b>{wardLabel(w, lang)}</b><span className="block text-xs text-soft">{w.municipality}</span></td>
                    <td className="py-2.5 pr-3"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[w.status]}`}>{t(...WARD_STATUS[w.status])}</span></td>
                    <td className="py-2.5 pr-3">{w.status === "approved" ? <Tag level={w.risk_level}>{t(...RISK[w.risk_level])}</Tag> : "–"}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{w.people_count}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums font-medium">{w.verified_count}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums font-semibold text-safe"><Smartphone size={14} className="mr-1 inline" />{w.verified_app_users_count}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{w.pending_people_count > 0 ? <b className="text-warning">{w.pending_people_count}</b> : 0}</td>
                    <td className="py-2.5 text-right"><Button look="quiet" onClick={() => setSelected(w)}>{t("हेर्नुहोस्", "Inspect")}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{t("अहिलेसम्म कुनै वडा दर्ता भएको छैन।", "No wards have registered yet.")}</Empty>}
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><span className="text-sm text-soft">{t("सक्रिय सूचना", "Active alerts")}</span><b className="block text-3xl tabular-nums">{activity.active_alerts}</b></Card>
        <Card><span className="text-sm text-soft">{t("नयाँ मद्दत माग", "Open help requests")}</span><b className={`block text-3xl tabular-nums ${activity.urgent_help ? "text-danger" : ""}`}>{activity.open_help}</b><span className="text-xs text-soft">{t(`${activity.urgent_help} उद्धार/उपचार`, `${activity.urgent_help} urgent`)}</span></Card>
        <Card><span className="text-sm text-soft">{t("सञ्चालित अभियान", "Outreach campaigns")}</span><b className="block text-3xl tabular-nums">{activity.campaigns}</b></Card>
      </div>

      {selected && <WardReviewSheet ward={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

export function AdminWardsPage() {
  const { t, lang } = useWords();
  const [params, setParams] = useSearchParams();
  const status = (params.get("status") as "all" | WardStatus | null) ?? "all";
  const setStatus = (s: "all" | WardStatus) => setParams(s === "all" ? {} : { status: s });
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<WardSummary | null>(null);
  const query = new URLSearchParams({ status, q }).toString();
  const { data } = useQuery({ queryKey: ["admin-wards", query], queryFn: () => adminApi.get<{ wards: WardSummary[] }>(`/wards?${query}`), placeholderData: (old) => old });
  if (!data) return <Wait />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className="text-2xl">{t("वडा दर्ता र स्वीकृति", "Ward registrations & approval")}</h1>
        <Link to="/register-ward" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-field px-4 text-sm font-semibold hover:bg-press">
          <Building2 size={16} />{t("वडा दर्ता फारम", "Registration form")}
        </Link>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input className="field max-w-64" type="search" placeholder={t("वडा नं., नाम वा इमेल", "Ward no., name or email")} value={q} onChange={(e) => setQ(e.target.value)} />
          <Segments
            label={t("स्थिति", "Status")}
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", text: t("सबै", "All") },
              { value: "pending", text: t("बाँकी", "Pending") },
              { value: "approved", text: t("स्वीकृत", "Approved") },
              { value: "suspended", text: t("निलम्बित", "Suspended") },
              { value: "rejected", text: t("अस्वीकृत", "Rejected") },
              { value: "open", text: t("नजोडिएका", "Not joined") },
            ]}
          />
        </div>

        {data.wards.length ? (
          <ul className="divide-y divide-line">
            {data.wards.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5">
                <div className="min-w-56 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-base">{wardLabel(w, lang)}</b>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[w.status]}`}>{t(...WARD_STATUS[w.status])}</span>
                  </div>
                  <p className="text-sm text-soft">{w.municipality}{w.office_address && ` · ${w.office_address}`}</p>
                  <p className="text-sm text-soft">{w.contact_name ?? "–"} · {w.contact_email ?? "–"} · {w.phone ?? "–"}</p>
                  {w.review_note && <p className="mt-1 text-xs text-warning">{t("टिप्पणी", "Note")}: {w.review_note}</p>}
                </div>
                <div className="text-right text-sm tabular-nums text-soft">
                  <div><b className="text-ink">{w.verified_app_users_count}</b> {t("प्रमाणित एप", "verified app")}</div>
                  <div>{w.verified_count}/{w.people_count} {t("प्रमाणित", "verified")}</div>
                </div>
                <Button look={w.status === "pending" ? "main" : "plain"} onClick={() => setSelected(w)}>
                  {w.status === "pending" ? t("जाँच / निर्णय", "Review") : t("विवरण", "Details")}
                </Button>
              </li>
            ))}
          </ul>
        ) : <Empty>{t("कुनै वडा भेटिएन।", "No wards found.")}</Empty>}
      </Card>

      {selected && <WardReviewSheet ward={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function WardReviewSheet({ ward, onClose }: { ward: WardSummary; onClose: () => void }) {
  const { t, lang } = useWords();
  const client = useQueryClient();
  const [note, setNote] = useState(ward.review_note ?? ""), [writing, setWriting] = useState(false);
  const detail = useQuery({
    queryKey: ["admin-ward", ward.id],
    queryFn: () => adminApi.get<{
      ward: WardSummary;
      staff: { id: string; name: string; email: string; phone: string | null; role: string }[];
      areas: { id: string; name_ne: string; name_en: string; flood_risk: string }[];
      people: WardPerson[];
      help: { kind: Kind; status: HelpStatus; n: number }[];
    }>(`/wards/${ward.id}`),
  });
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ["admin-overview"] });
    await client.invalidateQueries({ queryKey: ["admin-wards"] });
    onClose();
  };
  const review = useMutation({
    mutationFn: (action: "approve" | "reject" | "suspend") => adminApi.post(`/wards/${ward.id}/review`, { action, note }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => adminApi.remove(`/wards/${ward.id}`),
    onSuccess: refresh,
  });

  return (
    <Sheet wide title={wardLabel(ward, lang)} onClose={onClose}>
      {writing && <Message to={ward} onClose={() => setWriting(false)} />}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${STATUS_BADGE[ward.status]}`}>{t(...WARD_STATUS[ward.status])}</span>
          <span className="text-sm text-soft">{ward.municipality} · {dayClock(ward.created_at)}</span>
        </div>

        <dl className="grid gap-3 rounded-2xl border border-line bg-field p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-soft">{t("वडा कार्यालय फोन", "Office phone")}</dt><dd className="font-semibold">{ward.phone ?? "–"}</dd></div>
          <div><dt className="text-soft">{t("ठेगाना", "Office address")}</dt><dd className="font-semibold">{ward.office_address || "–"}</dd></div>
          <div><dt className="text-soft">{t("सम्पर्क व्यक्ति", "Contact person")}</dt><dd className="font-semibold">{ward.contact_name ?? "–"} ({ward.contact_email ?? "–"})</dd></div>
          <div><dt className="text-soft">{t("निर्देशाङ्क", "Coordinates")}</dt><dd className="font-semibold tabular-nums">{ward.lat.toFixed(4)}, {ward.lng.toFixed(4)}</dd></div>
          <div><dt className="text-soft">{t("घर / प्रमाणित / प्रमाणित एप", "Homes / Verified / Verified App")}</dt><dd className="font-semibold tabular-nums">{ward.people_count} / {ward.verified_count} / {ward.verified_app_users_count}</dd></div>
          {ward.profile.chairperson && <div><dt className="text-soft">{t("वडा अध्यक्ष / सचिव", "Chairperson / secretary")}</dt><dd className="font-semibold">{ward.profile.chairperson}{ward.profile.secretary && ` / ${ward.profile.secretary}`}</dd></div>}
          {(ward.profile.population || ward.profile.households) && <div><dt className="text-soft">{t("जनसङ्ख्या / घर", "Population / homes")}</dt><dd className="font-semibold tabular-nums">{ward.profile.population ?? "–"} / {ward.profile.households ?? "–"}</dd></div>}
          {(ward.profile.river || ward.profile.shelter) && <div><dt className="text-soft">{t("नदी / सुरक्षित ठाउँ", "River / safe place")}</dt><dd className="font-semibold">{ward.profile.river || "–"} / {ward.profile.shelter || "–"}</dd></div>}
          {ward.profile.risk_note && <div className="sm:col-span-2"><dt className="text-soft">{t("बाढीले पहिला असर गर्ने ठाउँ", "Where a flood hits first")}</dt><dd className="font-semibold">{ward.profile.risk_note}</dd></div>}
          <div><dt className="text-soft">{t("टोल / कर्मचारी", "Toles / Staff")}</dt><dd className="font-semibold tabular-nums">{ward.areas_count} / {ward.staff_count}</dd></div>
        </dl>

        {detail.data && detail.data.staff.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("वडाका खाताहरू", "Ward accounts")}</h3>
            <ul className="divide-y divide-line rounded-2xl border border-line px-3 text-sm">
              {detail.data.staff.map((s) => (
                <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span><b>{s.name}</b> <span className="text-soft">({s.role})</span></span>
                  <span className="text-soft">{s.email}{s.phone && ` · ${s.phone}`}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {detail.data && detail.data.areas.length > 0 && <p className="text-sm"><b>{t("टोलहरू", "Toles")}:</b> {detail.data.areas.map((a) => t(a.name_ne, a.name_en)).join(", ")}</p>}
        {detail.data && detail.data.help.length > 0 && <p className="text-sm"><b>{t("मद्दत माग", "Help requests")}:</b> {detail.data.help.map((h) => `${t(...KIND[h.kind])}: ${t(...HELP[h.status])} ${h.n}`).join(", ")}</p>}
        {detail.data && detail.data.people.length > 0 && <WardPeople people={detail.data.people} />}

        {ward.status !== "open" && <Field label={t("समीक्षा टिप्पणी (अस्वीकार/निलम्बनको कारण)", "Review note (reason for reject/suspend)")}>
          <textarea className="field" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>}

        <Problem error={review.error ?? remove.error} />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          {ward.status === "rejected" && (
            <Button look="plain" className="mr-auto text-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              <Trash2 size={16} />{t("अस्वीकृत दर्ता मेटाउनुहोस्", "Delete rejected")}
            </Button>
          )}
          {ward.status === "approved" && <Button look="plain" className="mr-auto" onClick={() => setWriting(true)}><Send size={16} />{t("सन्देश पठाउनुहोस्", "Send a message")}</Button>}
          {ward.status === "approved" && (
            <Button look="danger" disabled={review.isPending} onClick={() => review.mutate("suspend")}>
              <XCircle size={17} />{t("निलम्बन गर्नुहोस्", "Suspend")}
            </Button>
          )}
          {(ward.status === "pending" || ward.status === "suspended") && (
            <Button look="danger" disabled={review.isPending} onClick={() => review.mutate("reject")}>
              <XCircle size={17} />{t("अस्वीकृत गर्नुहोस्", "Reject")}
            </Button>
          )}
          {ward.status !== "approved" && ward.status !== "open" && (
            <Button look="safe" disabled={review.isPending} onClick={() => review.mutate("approve")}>
              <CheckCircle2 size={17} />{t("स्वीकृत गर्नुहोस्", "Approve ward")}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

interface WardPerson { id: string; name: string; phone: string; members: number; special: Special[]; verification_status: VerificationStatus; sample: boolean; tole: string; area_ne: string | null; area_en: string | null; with_app: boolean }
function WardPeople({ people }: { people: WardPerson[] }) {
  const { t, area } = useWords();
  const [q, setQ] = useState("");
  const found = people.filter((p) => `${p.name} ${p.phone} ${p.tole} ${p.area_ne} ${p.area_en}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <details className="rounded-2xl border border-line px-3 py-2" open={people.length <= 20}>
      <summary className="font-semibold">{t(`वडाका मानिस (${people.length} घर)`, `People of the ward (${people.length} homes)`)}</summary>
      {people.length > 8 && <input className="field my-2" type="search" placeholder={t("नाम, नम्बर वा टोल", "Name, number or tole")} aria-label={t("खोज्नुहोस्", "Search")} value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">{found.map((p) => (
        <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2"><span><b>{p.name}</b>, {area(p)}, {t(`${p.members} जना`, `${p.members} people`)}{p.special.length > 0 && <span className="text-soft">. {p.special.map((s) => t(...SPECIAL[s])).join(", ")}</span>}</span>
          <span className="flex gap-3"><span className={p.with_app ? "text-safe" : "text-soft"}>{p.with_app ? t("एप छ", "Has app") : t("एप छैन", "No app")}</span><span className={p.verification_status === "verified" ? "font-semibold text-safe" : p.verification_status === "pending" ? "font-semibold text-warning" : "text-soft"}>{t(...VERIFICATION[p.verification_status])}</span></span></li>))}</ul>
    </details>
  );
}

export function AdminSettingsPage() {
  const { t, lang } = useWords();
  const me = useMe();
  const { data } = useQuery({
    queryKey: ["admin-log"],
    queryFn: () => adminApi.get<{ log: { id: string; at: string; action: string; staff: string | null; ward_en: string | null; ward_ne: string | null; ward_number: number | null }[] }>("/log"),
  });
  const [old, setOld] = useState(""), [next, setNext] = useState("");
  const changePw = useMutation({ mutationFn: () => api.post("/password", { old, new: next }), onSuccess: () => { setOld(""); setNext(""); } });
  if (!me.data) return <Wait />;

  const channels = [
    { on: me.data.connected.sms, name: "SMS", note: t("Sparrow वा Twilio (.env)", "Sparrow or Twilio (.env)") },
    { on: me.data.connected.call, name: t("फोन कल", "Phone calls"), note: t("Twilio + HTTPS ठेगाना (.env)", "Twilio + HTTPS address (.env)") },
    { on: me.data.connected.push, name: "Firebase push", note: t("Optional (.env)", "Optional (.env)") },
  ];

  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("नगरपालिका सेटिङ", "Municipality settings")}</h1>
      <Card title={t("खबर पुर्‍याउने बाटो", "Connected channels")}>
        <ul className="grid gap-3 sm:grid-cols-3">
          {channels.map((c) => (
            <li key={c.name} className="flex gap-2.5">
              {c.on ? <CircleCheck className="mt-0.5 shrink-0 text-safe" /> : <CircleDashed className="mt-0.5 shrink-0 text-warning" />}
              <span><b>{c.name}</b><span className="block text-sm text-soft">{c.on ? t("जोडिएको छ", "Connected") : c.note}</span></span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title={t("मेरो पासवर्ड बदल्नुहोस्", "Change my password")}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); changePw.mutate(); }}>
            <Field label={t("अहिलेको पासवर्ड", "Current password")}><input className="field" type="password" required value={old} onChange={(e) => setOld(e.target.value)} /></Field>
            <Field label={t("नयाँ पासवर्ड (कम्तीमा 10 अक्षर)", "New password (10+ characters)")}><input className="field" type="password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} /></Field>
            <Problem error={changePw.error} />
            <div className="flex items-center justify-end gap-3">
              {changePw.isSuccess && <span role="status" className="font-medium text-safe">{t("बदलियो", "Changed")}</span>}
              <Button type="submit" disabled={changePw.isPending}>{t("बदल्नुहोस्", "Change")}</Button>
            </div>
          </form>
        </Card>

        <Card title={t("नगरपालिका गतिविधि", "Municipality activity log")}>
          {data?.log.length ? (
            <ul className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
              {data.log.map((l) => (
                <li key={l.id}>
                  <span className="text-soft tabular-nums">{dayClock(l.at)}</span>{" "}
                  <b>{l.staff ?? "System"}</b>{" "}
                  {l.ward_en && <span className="text-soft">({wardLabel({ ward_number: l.ward_number, name_ne: l.ward_ne ?? "", name_en: l.ward_en }, lang)})</span>}:{" "}
                  {l.action.replaceAll("_", " ")}
                </li>
              ))}
            </ul>
          ) : <Empty>{t("अहिलेसम्म कुनै गतिविधि छैन।", "No activity yet.")}</Empty>}
        </Card>
      </div>
    </div>
  );
}
