import { useMutation, useQuery } from "@tanstack/react-query";
import { CloudRain, RefreshCw, Send, TentTree, Users } from "lucide-react";
import { useState } from "react";
import { adminApi, type Readiness as Data, type ReadyWard } from "../api.ts";
import { Button, Card, Empty, Field, Map, Problem, Sheet, Tag, Wait } from "../ui.tsx";
import { CHECK, dayClock, RISK, useReason, useWords, wardLabel } from "../words.tsx";
import { RiverLine } from "./Overview.tsx";

const COLOR = { normal: "#17713a", watch: "#7a5200", warning: "#a84300", danger: "#b91c1c" };

/** Before the flood: every ward's risk, the rivers, the weather, and the list of things to have ready. */
export function Readiness() {
  const { t, lang } = useWords();
  const { data } = useQuery({ queryKey: ["readiness"], queryFn: () => adminApi.get<Data>("/readiness") });
  const refresh = useMutation({ mutationFn: () => adminApi.post("/rivers/refresh") });
  const [writing, setWriting] = useState<ReadyWard | "all" | null>(null);
  if (!data) return <Wait />;
  const rivers = data.stations.filter((s) => s.kind === "river"), ready = data.checks.filter((c) => c.done).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1"><h1 className="text-2xl">{t("बाढीको पूर्वतयारी", "Flood readiness")}</h1>
        <div className="flex flex-wrap gap-2"><Button look="plain" onClick={() => refresh.mutate()} disabled={refresh.isPending || refresh.isSuccess}><RefreshCw size={17} />{refresh.isSuccess ? t("मागियो, केही सेकेन्डमा आउँछ", "Asked, takes a few seconds") : t("अहिले हेर्नुहोस्", "Check now")}</Button><Button onClick={() => setWriting("all")}><Send size={17} />{t("सबै वडालाई सन्देश", "Message all wards")}</Button></div></div>
      <Problem error={refresh.error} />
      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <Card title={t("वडाको जोखिम र मौसम", "Risk and weather by ward")}>
          {data.wards.length ? <ul className="divide-y divide-line">{data.wards.map((w) => <WardLine key={w.id} w={w} onWrite={() => setWriting(w)} />)}</ul> : <Empty>{t("अझै कुनै वडा जोडिएको छैन।", "No ward has joined yet.")}</Empty>}
        </Card>
        {data.wards.length > 0 && <Card title={t("नक्सा", "Map")}><Map className="h-80" center={[data.wards[0].lat, data.wards[0].lng]} marks={data.wards.map((w) => ({ id: w.id, lat: w.lat, lng: w.lng, text: `${wardLabel(w, lang)}: ${t(...RISK[w.risk_level])}`, color: COLOR[w.risk_level] }))} /></Card>}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title={t("नदीको सतह", "River levels")}>{rivers.length ? rivers.map((s) => <RiverLine key={s.id} s={s} />) : <Empty>{t("नदीको तथ्याङ्क आउँदैछ…", "Getting river data…")}</Empty>}</Card>
        <Card title={t("तयारीको सूची", "Ready before the rain")} action={<b className="tabular-nums">{ready}/{data.checks.length}</b>}><ul className="divide-y divide-line">{data.checks.map((c) => <Check key={c.key} c={c} />)}</ul></Card>
      </div>
      <p className="px-1 text-sm">{t("स्रोत", "Sources")}: BIPAD Portal (hydrology.gov.np), Open-Meteo (CC BY 4.0). {t("पूर्वानुमान गलत हुन सक्छ।", "Forecasts can be wrong.")}</p>
      {writing && <Message to={writing} onClose={() => setWriting(null)} />}
    </div>
  );
}

function WardLine({ w, onWrite }: { w: ReadyWard; onWrite: () => void }) {
  const { t, lang } = useWords();
  const reason = useReason(), reasons = w.risk.reasons ?? [], most = Math.max(0, ...(w.flow ?? []).map((f) => f.flow)), today = w.flow?.[0]?.flow ?? 0;
  return (
    <li className="py-3.5 first:pt-0">
      <div className="flex flex-wrap items-center gap-2"><b className="flex-1">{wardLabel(w, lang)}</b><Tag level={w.risk_level}>{t(...RISK[w.risk_level])}</Tag><Button look="quiet" onClick={onWrite} aria-label={`${t("सन्देश", "Message")}: ${wardLabel(w, lang)}`}><Send size={16} />{t("सन्देश", "Message")}</Button></div>
      {reasons.map((r, i) => <p key={i} className="font-medium">{reason(r)}</p>)}
      <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
        <span className="inline-flex items-center gap-1.5"><CloudRain size={16} className="text-accent" />{t(`वर्षा 24 घण्टा ${Math.round(w.rain_24h)} मिमि, 3 दिन ${Math.round(w.rain_72h)} मिमि`, `Rain ${Math.round(w.rain_24h)} mm in 24 h, ${Math.round(w.rain_72h)} mm in 3 days`)}</span>
        {most > 0 && <span>{t(`नदीको बहाव आज ${today}, 7 दिनमा सबैभन्दा धेरै ${most} m³/s`, `River flow today ${today}, highest in 7 days ${most} m³/s`)}</span>}
        <span className="inline-flex items-center gap-1.5"><Users size={16} className="text-accent" />{t(`${w.members} जना, ${w.special_homes} घरलाई पहिला मद्दत`, `${w.members} people, ${w.special_homes} homes need help first`)}</span>
        <span className={`inline-flex items-center gap-1.5 ${w.shelter_room < w.members ? "font-semibold text-warning" : ""}`}><TentTree size={16} />{t(`सुरक्षित ठाउँमा ${w.shelter_room} जना अट्छ`, `Safe places hold ${w.shelter_room}`)}</span>
      </p>
    </li>
  );
}
function Check({ c }: { c: Data["checks"][number] }) {
  const { t } = useWords();
  const [note, setNote] = useState(c.note);
  const save = useMutation({ mutationFn: (done: boolean) => adminApi.put("/readiness", { key: c.key, done, note }) });
  return (
    <li className="py-2.5"><label className="flex cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-(--accent)" checked={c.done} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} /><span className={`flex-1 font-medium ${c.done ? "text-safe" : ""}`}>{t(...(CHECK[c.key] ?? [c.key, c.key]))}</span>{c.updated_at && <span className="text-xs text-soft tabular-nums">{dayClock(c.updated_at)}</span>}</label>
      <input className="field mt-1.5 text-sm" maxLength={300} placeholder={t("कति, कहाँ, को जिम्मेवार?", "How many, where, who is responsible?")} aria-label={t("टिप्पणी", "Note")} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== c.note) save.mutate(c.done); }} /></li>
  );
}
export function Message({ to, onClose }: { to: { id: string; ward_number: number | null; name_ne: string; name_en: string } | "all"; onClose: () => void }) {
  const { t, lang } = useWords();
  const [body, setBody] = useState(""), [urgent, setUrgent] = useState(false);
  const send = useMutation({ mutationFn: () => adminApi.post("/messages", { ward_id: to === "all" ? null : to.id, urgent, body }), onSuccess: onClose });
  return (
    <Sheet title={to === "all" ? t("सबै वडालाई सन्देश", "Message all wards") : wardLabel(to, lang)} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <Field label={t("सन्देश", "Message")} hint={t("वडाको ड्यासबोर्डमा तुरुन्त देखिन्छ।", "It shows on the ward's dashboard at once.")}><textarea className="field" rows={4} required minLength={3} maxLength={500} autoFocus value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="size-5 accent-(--accent)" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />{t("तुरुन्त", "Urgent")}</label>
      <Problem error={send.error} /><div className="flex justify-end"><Button type="submit" disabled={send.isPending}><Send size={17} />{t("पठाउनुहोस्", "Send")}</Button></div>
    </form></Sheet>
  );
}
