import { useMutation, useQuery } from "@tanstack/react-query";
import { Ambulance, CupSoda, Eye, HeartPulse, MapPin, MessageCircle, Pill, Tent, Utensils, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { api, ApiError, type HelpRequest, type Kind, type Organisation } from "../api.ts";
import { Button, Card, Empty, Field, Map, Problem, Segments, Sheet, useMe, Wait } from "../ui.tsx";
import { clock, dayClock, HELP, KIND, SPECIAL, useWords } from "../words.tsx";

const ICON: Record<Kind, LucideIcon> = { rescue: Ambulance, medical: HeartPulse, food: Utensils, water: CupSoda, shelter: Tent, medicine: Pill };
const ITEMS: Kind[] = ["food", "water", "shelter", "medicine"];
const urgent = (k: Kind) => k === "rescue" || k === "medical";

export function Help() {
  const { t } = useWords();
  const me = useMe();
  const { data } = useQuery({ queryKey: ["help"], queryFn: () => api.get<{ requests: HelpRequest[]; organisations: Organisation[] }>("/help") });
  const [tab, setTab] = useState<"new" | "moving" | "done" | "stock">("new");
  const [open, setOpen] = useState<HelpRequest | null>(null);
  const [talk, setTalk] = useState<string | null>(null);
  const seen = useMutation({ mutationFn: (id: string) => api.post(`/help/${id}/acknowledge`) });
  const change = useMutation({ mutationFn: ({ id, status }: { id: string; status: "delivered" | "cancelled" }) => api.patch(`/help/${id}`, { status }) });
  if (!data || !me.data) return <Wait />;
  const of = { new: data.requests.filter((h) => h.status === "new"), moving: data.requests.filter((h) => h.status === "on_the_way" || h.status === "delivered"), done: data.requests.filter((h) => h.status === "received" || h.status === "cancelled") };
  const marks = [...of.new, ...of.moving].filter((h) => h.lat !== null).map((h) => ({ id: h.id, lat: h.lat!, lng: h.lng!, text: `${h.name}: ${t(...KIND[h.kind])}`, color: urgent(h.kind) ? "#b91c1c" : h.status === "new" ? "#a84300" : "#0a62ab" }));
  const list = tab === "stock" ? [] : of[tab], talking = data.requests.find((h) => h.id === talk);
  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("मद्दत र राहत", "Help and relief")}</h1>
      <Segments label={t("देखाउनुहोस्", "Show")} value={tab} onChange={setTab} options={[{ value: "new", text: `${t("नयाँ", "New")} ${of.new.length}` }, { value: "moving", text: `${t("बाटोमा", "On the way")} ${of.moving.length}` }, { value: "done", text: `${t("सकियो", "Finished")} ${of.done.length}` }, { value: "stock", text: t("भण्डार", "Stock") }]} />
      <Problem error={change.error ?? seen.error} />
      {tab === "stock" ? <Stock organisations={data.organisations} admin={me.data.me.role === "admin"} /> : (
        <div className={`grid items-start gap-5 ${marks.length ? "xl:grid-cols-[3fr_2fr]" : ""}`}>
          <Card>
            {list.length ? <ul className="divide-y divide-line">{list.map((h) => <Row key={h.id} h={h} onSeen={() => seen.mutate(h.id)} onWrite={() => setTalk(h.id)} onSend={() => setOpen(h)} onChange={(status) => change.mutate({ id: h.id, status })} />)}</ul>
              : <Empty>{{ new: t("नयाँ माग छैन। एपबाट आएपछि यहाँ देखिन्छ।", "No new requests. They appear here when someone asks in the app."), moving: t("अहिले बाटोमा केही छैन।", "Nothing is on the way."), done: t("अहिलेसम्म केही सकिएको छैन।", "Nothing is finished yet.") }[tab]}</Empty>}
          </Card>
          {marks.length > 0 && me.data.ward && <Card title={t("कहाँ कहाँ?", "Where?")} className="xl:sticky xl:top-5"><Map center={[me.data.ward.lat, me.data.ward.lng]} marks={marks} className="h-96" /></Card>}
        </div>
      )}
      {talking && <Talk h={talking} onClose={() => setTalk(null)} />}
      {open && <SendHelp h={open} organisations={data.organisations} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Row({ h, onSeen, onWrite, onSend, onChange }: { h: HelpRequest; onSeen: () => void; onWrite: () => void; onSend: () => void; onChange: (s: "delivered" | "cancelled") => void }) {
  const { t, area } = useWords();
  const Icon = ICON[h.kind], last = h.messages.at(-1);
  return (
    <li className="flex flex-wrap items-center gap-4 py-4 first:pt-0 last:pb-0">
      <span className={`grid size-12 shrink-0 place-items-center rounded-2xl text-white ${urgent(h.kind) ? "bg-fill-danger" : "bg-fill-accent"}`}><Icon size={24} aria-hidden /></span>
      <div className="min-w-52 flex-1">
        <p className="text-lg leading-snug"><b>{t(...KIND[h.kind])}</b>, {t(`${h.people_count} जना`, `${h.people_count} people`)} <span className="text-sm text-soft tabular-nums">{dayClock(h.created_at)}</span></p>
        <p>{h.name}, <a className="text-accent" href={`tel:${h.phone}`}>{h.phone}</a></p>
        <Place h={h} />
        <p className="text-sm text-soft">{t("दर्ता गरेको टोल", "Registered tole")}: {area(h)}</p>
        {h.note && <p className="font-medium">“{h.note}”</p>}
        {h.special.length > 0 && <p className="text-sm">{h.special.map((s) => t(...SPECIAL[s])).join(", ")}</p>}
        {h.status === "new" && h.acknowledged_at && <p className="text-sm font-semibold text-safe">{t("परिवारलाई भनियो: वडाले हेर्‍यो", "The family was told: the ward has read it")}</p>}
        <button type="button" onClick={onWrite} className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-full text-left text-sm font-semibold text-accent hover:underline"><MessageCircle size={16} aria-hidden />{last ? `${last.from_ward ? t("वडा", "Ward") : h.name}: ${last.body}` : t("सन्देश पठाउनुहोस्", "Write a message")}</button>
        {h.not_received > 0 && h.status === "new" && <p className="font-semibold text-danger">{t("परिवारले पाएन भन्यो", "The family said it did not arrive")}</p>}
        {h.status !== "new" && <p className={`font-semibold ${h.status === "received" ? "text-safe" : h.status === "delivered" ? "text-warning" : ""}`}>{t(...HELP[h.status])}{h.organisation && `: ${h.organisation}, ${h.qty}`}{h.handled_by && `: ${h.handled_by}`} <span className="font-normal text-soft">{clock(h.updated_at)}</span></p>}
      </div>
      {h.status === "new" && <div className="flex flex-wrap gap-2">{!h.acknowledged_at && <Button look="plain" onClick={onSeen}><Eye size={17} />{t("हेर्‍यौँ भन्नुहोस्", "Say we saw it")}</Button>}<Button look={urgent(h.kind) ? "danger" : "main"} onClick={onSend}>{urgent(h.kind) ? t("टोली पठाउनुहोस्", "Send a team") : t("सामान पठाउनुहोस्", "Send relief")}</Button><Button look="quiet" onClick={() => onChange("cancelled")}>{t("रद्द", "Cancel")}</Button></div>}
      {h.status === "on_the_way" && <div className="flex gap-2"><Button look="plain" onClick={() => onChange("delivered")}>{t("पुर्‍याइयो", "Delivered")}</Button><Button look="quiet" onClick={() => onChange("cancelled")}>{t("रद्द", "Cancel")}</Button></div>}
    </li>
  );
}

/** The ward and the family write to each other. The family's phone rings for each message. */
function Talk({ h, onClose }: { h: HelpRequest; onClose: () => void }) {
  const { t } = useWords();
  const [body, setBody] = useState("");
  const send = useMutation({ mutationFn: () => api.post(`/help/${h.id}/messages`, { body }), onSuccess: () => setBody("") });
  return (
    <Sheet title={`${h.name}: ${t(...KIND[h.kind])}`} onClose={onClose}>
      <ul className="mb-4 max-h-80 space-y-2 overflow-y-auto">{h.messages.map((m, i) => <li key={i} className={`w-fit max-w-[85%] rounded-2xl px-3.5 py-2 ${m.from_ward ? "ml-auto bg-fill-accent text-white" : "border border-line bg-field"}`}>{m.body}<span className="block text-xs opacity-75 tabular-nums">{dayClock(m.at)}</span></li>)}{!h.messages.length && <Empty>{t("अहिलेसम्म सन्देश छैन।", "No messages yet.")}</Empty>}</ul>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><input className="field" required maxLength={500} autoFocus aria-label={t("सन्देश", "Message")} placeholder={t("जस्तै: छतमा बस्नुहोस्, डुङ्गा आउँदैछ", "For example: stay on the roof, the boat is coming")} value={body} onChange={(e) => setBody(e.target.value)} /><Button type="submit" disabled={send.isPending}>{t("पठाउनुहोस्", "Send")}</Button></form>
      <Problem error={send.error} />
    </Sheet>
  );
}

/** Where the family was when it asked. The registered tole is only where they live. */
function Place({ h }: { h: HelpRequest }) {
  const { t } = useWords();
  if (h.lat === null || h.lng === null) return <p className="flex items-center gap-1 text-sm font-semibold text-warning"><MapPin size={16} aria-hidden />{t("अहिलेको ठाउँ आएको छैन। फोन गरेर सोध्नुहोस्।", "Current location not sent. Call and ask.")}</p>;
  const m = h.accuracy === null ? null : Math.max(1, Math.round(h.accuracy)), far = m !== null && m >= 1000;
  const about = m === null ? "" : far ? t(`करिब ${(m / 1000).toFixed(1)} किमि भित्र`, `within about ${(m / 1000).toFixed(1)} km`) : t(`करिब ${m} मिटर भित्र`, `within about ${m} m`);
  return (
    <p className="flex flex-wrap items-center gap-x-2">
      <a className="inline-flex min-h-9 items-center gap-1 font-semibold text-accent underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${h.lat}&mlon=${h.lng}#map=${far ? 14 : 18}/${h.lat}/${h.lng}`}><MapPin size={18} aria-hidden />{t("माग्दा भएको ठाउँ", "Where they asked from")}: {h.lat.toFixed(5)}, {h.lng.toFixed(5)}</a>
      <span className="text-sm tabular-nums">{[about, h.place_at && dayClock(h.place_at)].filter(Boolean).join(", ")}</span>
    </p>
  );
}

function SendHelp({ h, organisations, onClose }: { h: HelpRequest; organisations: Organisation[]; onClose: () => void }) {
  const { t } = useWords();
  const team = urgent(h.kind);
  const [org, setOrg] = useState<string | null>(null), [qty, setQty] = useState(String(h.kind === "shelter" || h.kind === "medicine" ? 1 : Math.max(1, Math.ceil(h.people_count / 5)))), [who, setWho] = useState("");
  const send = useMutation({ mutationFn: (give_again: boolean) => api.patch(`/help/${h.id}`, { status: "on_the_way", give_again, handled_by: who.trim() || null, ...(team ? {} : { organisation_id: org, qty: Number(qty) }) }), onSuccess: onClose });
  const given = send.error instanceof ApiError && send.error.code === "GIVEN_RECENTLY" ? (send.error.body.given as { organisation: string; qty: number; at: string }) : null;
  const n = Number(qty);
  if (given) return (
    <Sheet title={t("यो घरले यही सामान पाइसकेको छ", "This home already has this")} onClose={onClose}>
      <p className="text-lg">{t(`${given.organisation} ले ${dayClock(given.at)} मा ${KIND[h.kind][0]} ${given.qty} पठाएको छ।`, `${given.organisation} sent ${given.qty} × ${KIND[h.kind][1].toLowerCase()} at ${dayClock(given.at)}.`)}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-3"><Button look="plain" disabled={send.isPending} onClick={() => send.mutate(true)}>{t("तैपनि पठाउनुहोस्", "Send anyway")}</Button><Button onClick={onClose}>{t("अर्को घर हेर्नुहोस्", "Look at another home")}</Button></div>
    </Sheet>
  );
  return (
    <Sheet title={`${h.name}: ${t(...KIND[h.kind])}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(false); }}>
        {team ? <Field label={t("को जाँदैछ?", "Who is going?")} hint={t("टोली वा व्यक्तिको नाम। परिवारले एपमा देख्छ।", "Name of the team or person. The family sees it in the app.")}><input className="field" required maxLength={120} value={who} onChange={(e) => setWho(e.target.value)} /></Field> : <>
          <Field label={t("कति?", "How many?")}><input className="field max-w-28" type="number" min={1} max={1000} required value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <fieldset><legend className="mb-1 text-sm font-semibold">{t("कुन संस्थाबाट?", "From which organisation?")}</legend>
            <div className="space-y-2">{organisations.map((o) => { const left = o.stock[h.kind] ?? 0, enough = left >= n && n > 0; return (
              <label key={o.id} className={`flex min-h-12 items-center gap-3 rounded-2xl border border-line bg-field px-3 ${enough ? "cursor-pointer has-checked:outline-2 has-checked:outline-accent" : "opacity-50"}`}><input type="radio" name="org" className="size-5 accent-(--accent)" disabled={!enough} checked={org === o.id && enough} onChange={() => setOrg(o.id)} /><span className="flex-1">{o.name}</span><span className="text-sm tabular-nums">{t(`${left} बाँकी`, `${left} left`)}</span></label>); })}</div></fieldset>
        </>}
        <Problem error={send.error} />
        <div className="flex justify-end"><Button type="submit" look={team ? "danger" : "main"} disabled={send.isPending || (team ? who.trim().length < 2 : !organisations.some((o) => o.id === org && (o.stock[h.kind] ?? 0) >= n && n > 0))}>{t("बाटोमा पठाउनुहोस्", "Send on the way")}</Button></div>
      </form>
    </Sheet>
  );
}

function Stock({ organisations, admin }: { organisations: Organisation[]; admin: boolean }) {
  const { t } = useWords();
  const [name, setName] = useState("");
  const save = useMutation({ mutationFn: (x: { id: string; item: Kind; qty: number }) => api.put(`/organisations/${x.id}/stock`, { item: x.item, qty: x.qty }) });
  const add = useMutation({ mutationFn: () => api.post("/organisations", { name }), onSuccess: () => { setName(""); location.reload(); } });
  return (
    <Card>
      <div className="overflow-x-auto"><table className="w-full min-w-[36rem] text-left">
        <thead><tr className="border-b border-line text-sm text-soft"><th className="py-2 font-semibold">{t("संस्था", "Organisation")}</th>{ITEMS.map((i) => <th key={i} className="px-2 font-semibold">{t(...KIND[i])}</th>)}</tr></thead>
        <tbody>{organisations.map((o) => <tr key={o.id} className="border-b border-line last:border-0"><th scope="row" className="py-2 pr-3 font-medium">{o.name}</th>
          {ITEMS.map((i) => <td key={i} className="px-2 py-2"><input key={o.stock[i]} className="field w-24 tabular-nums" type="number" min={0} defaultValue={o.stock[i] ?? 0} aria-label={`${o.name}, ${t(...KIND[i])}`} onBlur={(e) => { const qty = Number(e.target.value); if (Number.isInteger(qty) && qty >= 0 && qty !== (o.stock[i] ?? 0)) save.mutate({ id: o.id, item: i, qty }); }} /></td>)}</tr>)}</tbody>
      </table></div>
      <Problem error={save.error ?? add.error} />
      {admin && <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}><input className="field max-w-xs" required maxLength={120} placeholder={t("नयाँ संस्थाको नाम", "Name of a new organisation")} aria-label={t("नयाँ संस्थाको नाम", "Name of a new organisation")} value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" look="plain" disabled={add.isPending}>{t("थप्नुहोस्", "Add")}</Button></form>}
    </Card>
  );
}
