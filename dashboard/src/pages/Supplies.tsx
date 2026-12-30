import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, UserPlus } from "lucide-react";
import { useState } from "react";
import { adminApi, type AdminOverview, type PartnerKind, type Supplies as Data, type SupplyItem } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, Sheet, Wait } from "../ui.tsx";
import { dayClock, ITEM, PARTNER, useWords, wardLabel } from "../words.tsx";

const ITEMS = Object.keys(ITEM) as SupplyItem[];

/** What the municipality has, who gave it, and where it went. The store is always the sum of the list below. */
export function Supplies() {
  const { t, lang } = useWords();
  const { data } = useQuery({ queryKey: ["supplies"], queryFn: () => adminApi.get<Data>("/supplies") });
  const [open, setOpen] = useState<"in" | "out" | "partner" | null>(null);
  if (!data) return <Wait />;
  const left = (i: SupplyItem) => data.store.find((s) => s.item === i);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1"><h1 className="text-2xl">{t("राहत सामान", "Relief supplies")}</h1>
        <div className="flex flex-wrap gap-2"><Button look="plain" onClick={() => setOpen("partner")}><UserPlus size={17} />{t("संस्था थप्नुहोस्", "Add an organisation")}</Button><Button look="safe" disabled={!data.partners.length} onClick={() => setOpen("in")}><ArrowDownToLine size={17} />{t("सामान आयो", "Goods came in")}</Button><Button onClick={() => setOpen("out")}><ArrowUpFromLine size={17} />{t("सामान गयो", "Goods went out")}</Button></div></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">{ITEMS.map((i) => { const s = left(i); return (
        <div key={i} className="glass rounded-3xl p-4"><span className="text-sm text-soft">{t(...ITEM[i])}</span><b className={`block text-3xl tabular-nums ${s?.left ? "" : "text-warning"}`}>{s?.left ?? 0}</b><span className="text-xs text-soft tabular-nums">{t(`आयो ${s?.came ?? 0}, गयो ${s?.went ?? 0}`, `${s?.came ?? 0} in, ${s?.went ?? 0} out`)}</span></div>); })}</div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title={t("सहयोगी संस्था", "Partner organisations")}>
          {data.partners.length ? <ul className="divide-y divide-line">{data.partners.map((p) => { const sum = (d: string) => Object.entries(p.totals).filter(([k]) => k.startsWith(`${d}_`)).map(([k, n]) => `${t(...ITEM[k.slice(d.length + 1) as SupplyItem])} ${n}`).join(", "); return (
            <li key={p.id} className="py-3 first:pt-0"><p className="flex flex-wrap items-baseline justify-between gap-2"><b>{p.name}</b><span className="text-sm text-soft">{t(...PARTNER[p.kind])}</span></p>
              {(p.contact || p.phone) && <p className="text-sm">{p.contact} {p.phone && <a className="text-accent" href={`tel:${p.phone}`}>{p.phone}</a>}</p>}
              <p className="text-sm text-soft">{[sum("in") && `${t("दियो", "Gave")}: ${sum("in")}`, sum("out") && `${t("लियो", "Took")}: ${sum("out")}`].filter(Boolean).join(". ") || t("अहिलेसम्म लेनदेन छैन", "Nothing exchanged yet")}</p></li>); })}</ul>
            : <Empty>{t("रेडक्रस, स्काउट, सेना जस्ता संस्था यहाँ थप्नुहोस्।", "Add the Red Cross, the scouts, the army and others here.")}</Empty>}
        </Card>
        <Card title={t("लेनदेन", "What came and went")}>
          {data.moves.length ? <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto pr-1">{data.moves.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2.5">{m.direction === "in" ? <ArrowDownToLine size={20} className="shrink-0 text-safe" /> : <ArrowUpFromLine size={20} className="shrink-0 text-accent" />}
              <span className="flex-1">{(() => { const who = <b>{m.partner ?? wardLabel({ ward_number: m.ward_number, name_ne: m.ward_ne ?? "", name_en: m.ward_en ?? "" }, lang)}</b>, what = <><b className="tabular-nums">{m.qty}</b> {t(...ITEM[m.item])}</>;
                return lang === "ne" ? <>{who} {m.direction === "in" ? "बाट" : "लाई"} {what}</> : <>{what} {m.direction === "in" ? "from" : "to"} {who}</>; })()}{m.note && <span className="block text-sm">{m.note}</span>}{m.direction === "out" && !m.partner && <span className={`block text-xs font-medium ${m.received_at ? "text-safe" : "text-warning"}`}>{m.received_at ? t(`वडाले पायो (${dayClock(m.received_at)})`, `Confirmed received by ward (${dayClock(m.received_at)})`) : t("वडाको पुष्टि बाँकी", "Pending ward confirmation")}</span>}</span>
              <span className="text-right text-sm text-soft tabular-nums">{dayClock(m.at)}</span></li>))}</ul>
            : <Empty>{t("अहिलेसम्म कुनै सामान आएको वा गएको छैन।", "Nothing has come in or gone out yet.")}</Empty>}
        </Card>
      </div>
      {open === "partner" && <NewPartner onClose={() => setOpen(null)} />}
      {(open === "in" || open === "out") && <Move way={open} data={data} onClose={() => setOpen(null)} />}
    </div>
  );
}

function NewPartner({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  const [f, setF] = useState({ name: "", kind: "red_cross" as PartnerKind, contact: "", phone: "" });
  const save = useMutation({ mutationFn: () => adminApi.post("/partners", f), onSuccess: onClose });
  return (
    <Sheet title={t("संस्था थप्नुहोस्", "Add an organisation")} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label={t("संस्थाको नाम", "Name")}><input className="field" required minLength={2} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label={t("कस्तो संस्था?", "What kind?")}><select className="field" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as PartnerKind })}>{(Object.keys(PARTNER) as PartnerKind[]).map((k) => <option key={k} value={k}>{t(...PARTNER[k])}</option>)}</select></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label={t("सम्पर्क व्यक्ति", "Contact person")}><input className="field" maxLength={120} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field><Field label={t("फोन", "Phone")}><input className="field" type="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field></div>
      <Problem error={save.error} /><div className="flex justify-end"><Button type="submit" disabled={save.isPending}>{t("राख्नुहोस्", "Save")}</Button></div>
    </form></Sheet>
  );
}
function Move({ way, data, onClose }: { way: "in" | "out"; data: Data; onClose: () => void }) {
  const { t, lang } = useWords();
  const wards = useQuery({ queryKey: ["admin-overview"], queryFn: () => adminApi.get<AdminOverview>("/overview"), enabled: way === "out" }).data?.list.filter((w) => w.status === "approved") ?? [];
  const [item, setItem] = useState<SupplyItem>("food"), [qty, setQty] = useState(""), [note, setNote] = useState(""), [to, setTo] = useState<"ward" | "partner">("ward"), [who, setWho] = useState("");
  const list = way === "in" || to === "partner" ? data.partners.map((p) => ({ id: p.id, text: p.name })) : wards.map((w) => ({ id: w.id, text: wardLabel(w, lang) }));
  const chosen = list.some((x) => x.id === who) ? who : list[0]?.id ?? "";
  const left = data.store.find((s) => s.item === item)?.left ?? 0;
  const save = useMutation({ mutationFn: () => adminApi.post("/supplies", { direction: way, item, qty: Number(qty), note, partner_id: way === "in" || to === "partner" ? chosen : null, ward_id: way === "out" && to === "ward" ? chosen : null }), onSuccess: onClose });
  return (
    <Sheet title={way === "in" ? t("सामान आयो", "Goods came in") : t("सामान गयो", "Goods went out")} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {way === "out" && <Segments label={t("कसलाई?", "To whom?")} value={to} onChange={setTo} options={[{ value: "ward", text: t("वडालाई", "To a ward") }, { value: "partner", text: t("संस्थालाई", "To an organisation") }]} />}
      <Field label={way === "in" ? t("कसबाट?", "From whom?") : t("कसलाई?", "To whom?")}><select className="field" required value={chosen} onChange={(e) => setWho(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}</select></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label={t("के?", "What?")} hint={way === "out" ? t(`भण्डारमा ${left}`, `${left} in the store`) : undefined}><select className="field" value={item} onChange={(e) => setItem(e.target.value as SupplyItem)}>{ITEMS.map((i) => <option key={i} value={i}>{t(...ITEM[i])}</option>)}</select></Field>
        <Field label={t("कति?", "How many?")}><input className="field" type="number" required min={1} max={way === "out" ? left : 1000000} value={qty} onChange={(e) => setQty(e.target.value)} /></Field></div>
      <Field label={t("टिप्पणी", "Note")}><input className="field" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Problem error={save.error} /><div className="flex justify-end"><Button type="submit" disabled={save.isPending || !chosen}>{t("राख्नुहोस्", "Save")}</Button></div>
    </form></Sheet>
  );
}
