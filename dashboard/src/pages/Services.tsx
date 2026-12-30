import { useMutation, useQuery } from "@tanstack/react-query";
import { Ambulance, Check, Droplets, HardHat, HeartPulse, Layers, MoreHorizontal, Package, Pill, Sailboat, Send, ShieldPlus, Tent, TrafficCone, Utensils, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { adminApi, api, type Service, type ServiceRequest, type ServiceStatus, type Supplies, type WardServiceRequest } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, Sheet, Wait } from "../ui.tsx";
import { dayClock, SERVICE, SERVICE_STATUS, useWords, wardLabel } from "../words.tsx";

const ICON: Record<Service, LucideIcon> = { rescue_team: ShieldPlus, medical_team: Ambulance, boat: Sailboat, food: Utensils, water: Droplets, shelter: Tent, medicine: Pill, blanket: Layers, equipment: HardHat, road: TrafficCone, other: MoreHorizontal };
const GOODS: Service[] = ["boat", "food", "water", "shelter", "medicine", "blanket"]; // things the municipality keeps in its store
const TONE: Record<ServiceStatus, string> = { new: "text-warning", accepted: "text-accent", sent: "text-accent", done: "text-safe", declined: "text-soft" };

function Line({ r, title, children }: { r: ServiceRequest; title?: string; children?: React.ReactNode }) {
  const { t } = useWords();
  const Icon = ICON[r.kind];
  return (
    <li className="flex flex-wrap items-center gap-4 py-4 first:pt-0 last:pb-0">
      <span className={`grid size-12 shrink-0 place-items-center rounded-2xl text-white ${r.urgent && r.status === "new" ? "bg-fill-danger" : "bg-fill-accent"}`}><Icon size={24} aria-hidden /></span>
      <div className="min-w-52 flex-1">
        {title && <p className="font-semibold text-accent">{title}</p>}
        <p className="text-lg leading-snug"><b>{t(...SERVICE[r.kind])}</b>{r.qty && `, ${r.qty}`} {r.urgent && <span className="text-sm font-semibold text-danger">{t("तुरुन्त", "Urgent")}</span>} <span className="text-sm text-soft tabular-nums">{dayClock(r.created_at)}</span></p>
        {r.note && <p>“{r.note}”</p>}
        <p className={`font-semibold ${TONE[r.status]}`}>{t(...SERVICE_STATUS[r.status])}{r.answer && <span className="font-normal text-ink">: {r.answer}</span>}</p>
        {r.asked_by && <p className="text-sm text-soft">{r.asked_by}</p>}
      </div>
      {children}
    </li>
  );
}

/** The ward asks its municipality. */
export function Services() {
  const { t } = useWords();
  const { data } = useQuery({ queryKey: ["services"], queryFn: () => api.get<{ requests: ServiceRequest[] }>("/services") });
  const [kind, setKind] = useState<Service | null>(null), [qty, setQty] = useState(""), [urgent, setUrgent] = useState(false), [note, setNote] = useState("");
  const ask = useMutation({ mutationFn: () => api.post("/services", { kind, qty: qty ? Number(qty) : null, urgent, note }), onSuccess: () => { setKind(null); setQty(""); setUrgent(false); setNote(""); } });
  const done = useMutation({ mutationFn: (id: string) => api.post(`/services/${id}/done`) });
  if (!data) return <Wait />;
  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("नगरपालिकासँग सेवा माग", "Ask the municipality")}</h1>
      <Card title={t("वडालाई के चाहियो?", "What does the ward need?")}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-6">
          {(Object.keys(ICON) as Service[]).map((k) => { const Icon = ICON[k]; return (
            <button key={k} type="button" onClick={() => setKind(k)} className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl border border-line bg-field p-2 text-center font-semibold hover:bg-press"><Icon size={26} className="text-accent" aria-hidden />{t(...SERVICE[k])}</button>); })}
        </div>
      </Card>
      <Card title={t("वडाका माग", "Requests of the ward")}>
        <Problem error={done.error} />
        {data.requests.length ? <ul className="divide-y divide-line">{data.requests.map((r) => <Line key={r.id} r={r}>{(r.status === "accepted" || r.status === "sent") && <Button look="safe" disabled={done.isPending} onClick={() => done.mutate(r.id)}><Check size={17} />{t("पायौँ", "We received it")}</Button>}</Line>)}</ul>
          : <Empty>{t("अहिलेसम्म केही मागिएको छैन।", "Nothing has been asked yet.")}</Empty>}
      </Card>
      {kind && <Sheet title={t(...SERVICE[kind])} onClose={() => setKind(null)}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
          <Field label={t("कति? (थाहा नभए खाली छोड्नुहोस्)", "How many? (leave empty if unknown)")}><input className="field max-w-36" type="number" min={1} max={100000} value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label={t("किन र कहाँ?", "Why and where?")}><textarea className="field" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="size-5 accent-(--accent)" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />{t("तुरुन्त चाहियो", "Needed right now")}</label>
          <Problem error={ask.error} />
          <div className="flex justify-end"><Button type="submit" look={urgent ? "danger" : "main"} disabled={ask.isPending}><Send size={17} />{t("नगरपालिकालाई पठाउनुहोस्", "Send to the municipality")}</Button></div>
        </form></Sheet>}
    </div>
  );
}

/** The municipality answers. */
export function Requests() {
  const { t, lang } = useWords();
  const { data } = useQuery({ queryKey: ["admin-services"], queryFn: () => adminApi.get<{ requests: WardServiceRequest[] }>("/services") });
  const [show, setShow] = useState<"open" | "all">("open"), [open, setOpen] = useState<WardServiceRequest | null>(null);
  if (!data) return <Wait />;
  const list = data.requests.filter((r) => show === "all" || r.status === "new" || r.status === "accepted" || r.status === "sent");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1"><h1 className="text-2xl">{t("वडाका सेवा माग", "What the wards ask for")}</h1>
        <Segments label={t("देखाउनुहोस्", "Show")} value={show} onChange={setShow} options={[{ value: "open", text: t("बाँकी", "Open") }, { value: "all", text: t("सबै", "All") }]} /></div>
      <Card>{list.length ? <ul className="divide-y divide-line">{list.map((r) => <Line key={r.id} r={r} title={wardLabel(r, lang)}>{(r.status === "new" || r.status === "accepted") && <Button look={r.urgent ? "danger" : "main"} onClick={() => setOpen(r)}>{t("जवाफ दिनुहोस्", "Answer")}</Button>}</Line>)}</ul>
        : <Empty>{t("वडाबाट कुनै माग बाँकी छैन।", "No ward is waiting for an answer.")}</Empty>}</Card>
      {open && <Answer r={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
function Answer({ r, onClose }: { r: WardServiceRequest; onClose: () => void }) {
  const { t, lang } = useWords();
  const goods = GOODS.includes(r.kind);
  const store = useQuery({ queryKey: ["supplies"], queryFn: () => adminApi.get<Supplies>("/supplies"), enabled: goods });
  const left = store.data?.store.find((s) => s.item === r.kind)?.left ?? 0;
  const [answer, setAnswer] = useState(r.answer), [take, setTake] = useState(r.qty ? String(r.qty) : "");
  const save = useMutation({ mutationFn: (status: "accepted" | "sent" | "declined") => adminApi.post(`/services/${r.id}`, { status, answer, from_store: status === "sent" && goods && Number(take) > 0 ? Number(take) : null }), onSuccess: onClose });
  return (
    <Sheet title={`${wardLabel(r, lang)}: ${t(...SERVICE[r.kind])}${r.qty ? `, ${r.qty}` : ""}`} onClose={onClose}>
      <div className="space-y-4">
        {r.note && <p className="text-lg">“{r.note}”</p>}
        {r.phone && <p>{t("वडा कार्यालय", "Ward office")}: <a className="font-semibold text-accent" href={`tel:${r.phone}`}>{r.phone}</a></p>}
        {goods && <Field label={t("भण्डारबाट कति पठाउने?", "How many from the store?")} hint={t(`भण्डारमा ${left} छ। खाली छोडे भण्डार घट्दैन।`, `${left} in the store. Leave empty to not take any.`)}><input className="field max-w-36" type="number" min={0} max={left} value={take} onChange={(e) => setTake(e.target.value)} /></Field>}
        <Field label={t("वडालाई जवाफ", "Answer to the ward")} hint={t("को, कहिले आउँछ?", "Who comes, and when?")}><textarea className="field" rows={2} maxLength={300} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
        <Problem error={save.error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button look="quiet" className="mr-auto text-danger" disabled={save.isPending} onClick={() => save.mutate("declined")}>{t("मिलाउन सकिँदैन", "Cannot do it")}</Button>
          {r.status === "new" && <Button look="plain" disabled={save.isPending} onClick={() => save.mutate("accepted")}><HeartPulse size={17} />{t("स्वीकार, व्यवस्था गर्दै", "Accept, arranging")}</Button>}
          <Button disabled={save.isPending || (goods && Number(take) > left)} onClick={() => save.mutate("sent")}><Package size={17} />{t("पठाइयो", "Sent")}</Button>
        </div>
      </div>
    </Sheet>
  );
}
