import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleDashed, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, type Me, type Named } from "../api.ts";
import { Button, Card, Field, Problem, useMe, Wait } from "../ui.tsx";
import { dayClock, useWords } from "../words.tsx";
import { AppCode } from "./People.tsx";

interface Data {
  shelters: (Named & { id: string; capacity: number | null })[]; contacts: (Named & { id: string; phone: string })[];
  staff: { id: string; name: string; email: string; phone: string | null; role: "admin" | "officer" }[]; log: { id: string; at: string; action: string; staff: string | null }[];
}
type FieldSpec = { key: string; label: string; type?: string; optional?: boolean; number?: boolean; choices?: [string, string][] };

export function Settings() {
  const { t, name } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Data>("/settings") });
  const again = () => client.invalidateQueries();
  const remove = useMutation({ mutationFn: (path: string) => api.remove(path), onSuccess: again });
  if (!data || !me.data) return <Wait />;
  const admin = me.data.me.role === "admin";
  const ne = { key: "name_ne", label: t("नाम (नेपाली)", "Name (Nepali)") }, en = { key: "name_en", label: t("नाम (English)", "Name (English)") };
  const spot: FieldSpec[] = [{ key: "lat", label: t("अक्षांश", "Latitude"), number: true, optional: true }, { key: "lng", label: t("देशान्तर", "Longitude"), number: true, optional: true }];
  const bin = (path: string, what: string) => admin && <button type="button" aria-label={`${t("हटाउनुहोस्", "Remove")}: ${what}`} onClick={() => remove.mutate(path)} className="grid size-10 place-items-center rounded-full text-soft hover:bg-press hover:text-danger"><Trash2 size={17} /></button>;
  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("सेटिङ", "Settings")}</h1>
      <Channels me={me.data} admin={admin} />
      <AppCode />
      <Problem error={remove.error} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {admin && <Ward me={me.data} onDone={again} />}
        <Card title={t("टोल", "Toles")}><ul className="divide-y divide-line">{me.data.areas.map((a) => <li key={a.id} className="flex items-center justify-between py-1.5"><span>{name(a)} <span className="text-sm text-soft">{{ low: t("कम जोखिम", "low risk"), medium: t("मध्यम जोखिम", "medium risk"), high: t("बढी जोखिम", "high risk") }[a.flood_risk]}</span></span>{bin(`/areas/${a.id}`, name(a))}</li>)}</ul>
          {admin && <Add path="/areas" onDone={again} fields={[ne, en, { key: "flood_risk", label: t("बाढीको जोखिम", "Flood risk"), choices: [["high", t("बढी", "High")], ["medium", t("मध्यम", "Medium")], ["low", t("कम", "Low")]] }, ...spot]} />}</Card>
        <Card title={t("आश्रयस्थल", "Shelters")}><ul className="divide-y divide-line">{data.shelters.map((s) => <li key={s.id} className="flex items-center justify-between py-1.5"><span>{name(s)}{s.capacity && <span className="text-sm text-soft"> {t(`${s.capacity} जना अट्छ`, `room for ${s.capacity}`)}</span>}</span>{bin(`/shelters/${s.id}`, name(s))}</li>)}</ul>
          {admin && <Add path="/shelters" onDone={again} fields={[ne, { ...en, optional: true }, { key: "capacity", label: t("कति जना अट्छ", "Room for"), number: true, optional: true }, ...spot]} />}</Card>
        <Card title={t("आपतकालीन नम्बर", "Emergency numbers")}><ul className="divide-y divide-line">{data.contacts.map((c) => <li key={c.id} className="flex items-center justify-between py-1.5"><span>{name(c)} <b className="tabular-nums">{c.phone}</b></span>{bin(`/contacts/${c.id}`, name(c))}</li>)}</ul>
          {admin && <Add path="/contacts" onDone={again} fields={[ne, { ...en, optional: true }, { key: "phone", label: t("नम्बर", "Number"), type: "tel" }]} />}</Card>
        <Card title={t("वडाका कर्मचारी", "Ward staff")}><ul className="divide-y divide-line">{data.staff.map((s) => <li key={s.id} className="flex items-center justify-between py-1.5"><span><b>{s.name}</b> <span className="text-sm text-soft">{s.role === "admin" ? t("एडमिन", "Admin") : t("कर्मचारी", "Officer")}</span><span className="block text-sm text-soft">{s.email}{s.phone && `, ${s.phone}`}</span></span>{s.id !== me.data.me.id && bin(`/staff/${s.id}`, s.name)}</li>)}</ul>
          {admin && <Add path="/staff" onDone={again} fields={[{ key: "name", label: t("नाम", "Name") }, { key: "email", label: t("इमेल", "Email"), type: "email" }, { key: "phone", label: t("मोबाइल (जोखिम बढ्दा SMS जान्छ)", "Mobile (gets an SMS when risk rises)"), type: "tel", optional: true }, { key: "password", label: t("पासवर्ड, कम्तीमा 10 अक्षर", "Password, 10 letters or more"), type: "password" }, { key: "role", label: t("काम", "Role"), choices: [["officer", t("कर्मचारी", "Officer")], ["admin", t("एडमिन", "Admin")]] }]} />}</Card>
        <Password />
        <Card title={t("कसले के गर्‍यो", "Who did what")}><ul className="max-h-72 space-y-1 overflow-y-auto text-sm">{data.log.map((l) => <li key={l.id}><span className="text-soft tabular-nums">{dayClock(l.at)}</span> {l.staff ?? "–"}: {l.action.replaceAll("_", " ")}</li>)}</ul></Card>
        {admin && <Card title={t("नमुना मानिस", "Sample people")}><p className="mb-3">{t("सुरुमा देखाउन राखिएका काल्पनिक घर। यिनीहरूलाई कहिल्यै SMS वा फोन जाँदैन।", "Made-up homes to show how it looks. They never get an SMS or a call.")}</p><Button look="plain" disabled={remove.isPending} onClick={() => remove.mutate("/sample-people")}>{t("सबै नमुना हटाउनुहोस्", "Remove all sample people")}</Button></Card>}
      </div>
    </div>
  );
}

function Channels({ me, admin }: { me: Me; admin: boolean }) {
  const { t } = useWords();
  const [phone, setPhone] = useState("");
  const test = useMutation({ mutationFn: () => api.post("/test-sms", { phone }) });
  const rows = [
    { on: true, name: t("एप सूचना", "App alerts"), yes: t("चलिरहेको छ। फोनले यो सर्भरसँग आफैँ सम्पर्क राख्छ।", "Working. Phones keep their own connection to this server.") },
    { on: me.connected.push, name: "Firebase", yes: t("जोडिएको छ", "Connected"), no: t("जोडिएको छैन। जोडेपछि ब्याट्री बचत भएको फोनमा पनि छिटो पुग्छ।", "Not connected. It makes alerts reach phones in battery saving faster.") },
    { on: me.connected.sms, name: "SMS", yes: t("जोडिएको छ", "Connected"), no: t("जोडिएको छैन। server/.env मा Sparrow SMS वा Twilio को विवरण चाहिन्छ।", "Not connected. Needs Sparrow SMS or Twilio details in server/.env.") },
    { on: me.connected.call, name: t("फोन कल", "Phone calls"), yes: t("जोडिएको छ", "Connected"), no: t("जोडिएको छैन। server/.env मा Twilio को विवरण र https ठेगाना चाहिन्छ।", "Not connected. Needs Twilio details and an https address in server/.env.") },
  ];
  return (
    <Card title={t("खबर पुर्‍याउने बाटो", "Ways to reach people")}>
      <ul className="grid gap-3 md:grid-cols-2">{rows.map((r) => <li key={r.name} className="flex gap-3">{r.on ? <CircleCheck className="mt-0.5 shrink-0 text-safe" /> : <CircleDashed className="mt-0.5 shrink-0 text-warning" />}<span><b>{r.name}</b><span className="block text-sm text-soft">{r.on ? r.yes : r.no}</span></span></li>)}</ul>
      {admin && me.connected.sms && <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate(); }}><input className="field max-w-56" type="tel" required aria-label={t("मोबाइल नम्बर", "Mobile number")} placeholder={t("मोबाइल नम्बर", "Mobile number")} value={phone} onChange={(e) => setPhone(e.target.value)} /><Button type="submit" look="plain" disabled={test.isPending}>{t("परीक्षण SMS", "Send a test SMS")}</Button>{test.isSuccess && <span role="status" className="self-center font-medium text-safe">{t("पठाइयो", "Sent")}</span>}</form>}
      <Problem error={test.error} />
    </Card>
  );
}
function Ward({ me, onDone }: { me: Me; onDone: () => void }) {
  const { t } = useWords();
  const w = me.ward!;
  const [f, setF] = useState({ name_ne: w.name_ne, name_en: w.name_en, office_address: w.office_address ?? "", phone: w.phone ?? "", lat: String(w.lat), lng: String(w.lng), rain_watch_mm: String(w.rain_watch_mm) });
  const save = useMutation({ mutationFn: () => api.patch("/ward", { ...f, phone: f.phone || null, lat: Number(f.lat), lng: Number(f.lng), rain_watch_mm: Number(f.rain_watch_mm) }), onSuccess: onDone });
  const input = (key: keyof typeof f, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input className="field" required value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...more} /></Field>;
  return (
    <Card title={w.ward_number ? t(`वडा ${w.ward_number}`, `Ward ${w.ward_number}`) : t("वडा", "Ward")}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {input("name_ne", t("नाम (नेपाली)", "Name (Nepali)"))}{input("name_en", t("नाम (English)", "Name (English)"))}{input("office_address", t("कार्यालयको ठेगाना", "Office address"), { required: false })}{input("phone", t("वडा कार्यालयको फोन", "Ward office phone"), { required: false, type: "tel" })}
      <div className="grid grid-cols-2 gap-3">{input("lat", t("अक्षांश", "Latitude"), { inputMode: "decimal" })}{input("lng", t("देशान्तर", "Longitude"), { inputMode: "decimal" })}</div>{input("rain_watch_mm", t("24 घण्टामा कति मिमि वर्षा भए ध्यान दिने?", "Watch when the 24 hour rain forecast is above (mm)"), { type: "number", min: 10, max: 500 })}
      <Problem error={save.error} /><div className="flex items-center justify-end gap-3">{save.isSuccess && <span role="status" className="font-medium text-safe">{t("राखियो", "Saved")}</span>}<Button type="submit" disabled={save.isPending}>{t("राख्नुहोस्", "Save")}</Button></div></form></Card>
  );
}
function Add({ path, fields, onDone }: { path: string; fields: FieldSpec[]; onDone: () => void }) {
  const { t } = useWords();
  const empty = Object.fromEntries(fields.map((f) => [f.key, f.choices?.[0][0] ?? ""]));
  const [v, setV] = useState<Record<string, string>>(empty), [open, setOpen] = useState(false);
  const save = useMutation({ mutationFn: () => api.post(path, Object.fromEntries(fields.flatMap((f) => (v[f.key] === "" ? [] : [[f.key, f.number ? Number(v[f.key]) : v[f.key]]])))), onSuccess: () => { setV(empty); setOpen(false); onDone(); } });
  if (!open) return <Button look="quiet" className="mt-2 -ml-3" onClick={() => setOpen(true)}>{t("थप्नुहोस्", "Add")}</Button>;
  return (
    <form className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {fields.map((f) => <Field key={f.key} label={f.label}>{f.choices ? <select className="field" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>{f.choices.map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select>
        : <input className="field" type={f.type ?? "text"} inputMode={f.number ? "decimal" : undefined} autoComplete="off" required={!f.optional} value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}</Field>)}
      <div className="flex items-end gap-2 sm:col-span-2"><Button type="submit" disabled={save.isPending}>{t("राख्नुहोस्", "Save")}</Button><Button look="quiet" onClick={() => setOpen(false)}>{t("छोड्नुहोस्", "Cancel")}</Button></div><div className="sm:col-span-2"><Problem error={save.error} /></div>
    </form>
  );
}
function Password() {
  const { t } = useWords();
  const [old, setOld] = useState(""), [next, setNext] = useState("");
  const save = useMutation({ mutationFn: () => api.post("/password", { old, new: next }), onSuccess: () => { setOld(""); setNext(""); } });
  return (
    <Card title={t("मेरो पासवर्ड", "My password")}><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label={t("अहिलेको पासवर्ड", "Current password")}><input className="field" type="password" autoComplete="current-password" required value={old} onChange={(e) => setOld(e.target.value)} /></Field>
      <Field label={t("नयाँ पासवर्ड, कम्तीमा 10 अक्षर", "New password, 10 letters or more")}><input className="field" type="password" autoComplete="new-password" minLength={10} required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <Problem error={save.error} /><div className="flex items-center justify-end gap-3">{save.isSuccess && <span role="status" className="font-medium text-safe">{t("बदलियो", "Changed")}</span>}<Button type="submit" disabled={save.isPending}>{t("बदल्नुहोस्", "Change")}</Button></div></form></Card>
  );
}
