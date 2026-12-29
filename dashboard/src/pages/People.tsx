import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Smartphone, Trash2, Upload, UserPlus } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { api, type Area, type Person, type Special } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, Sheet, useMe, Wait } from "../ui.tsx";
import { SPECIAL, useWords } from "../words.tsx";

export function People() {
  const { t, name, area } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const app = (params.get("app") as "yes" | "no" | null) ?? "all";
  const [q, setQ] = useState(""), [where, setWhere] = useState(""), [adding, setAdding] = useState<"one" | "list" | null>(null), [removing, setRemoving] = useState<Person | null>(null);
  const query = new URLSearchParams({ q, ...(where ? { area: where } : {}), ...(app !== "all" ? { app } : {}) }).toString();
  const { data } = useQuery({ queryKey: ["people", query], queryFn: () => api.get<{ people: Person[] }>(`/people?${query}`), placeholderData: (old) => old });
  const remove = useMutation({ mutationFn: (id: string) => api.remove(`/people/${id}`), onSuccess: async () => { setRemoving(null); await client.invalidateQueries({ queryKey: ["people"] }); } });
  if (!data || !me.data) return <Wait />;
  const admin = me.data.me.role === "admin";
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1"><h1 className="text-2xl">{t("मानिस", "People")}</h1>
        <div className="flex flex-wrap gap-2"><Button look="plain" onClick={() => setAdding("list")}><Upload size={17} />{t("सूची हाल्नुहोस्", "Add a list")}</Button><Button onClick={() => setAdding("one")}><UserPlus size={17} />{t("घर थप्नुहोस्", "Add a home")}</Button></div></div>
      <AppCode />
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input className="field max-w-64" type="search" placeholder={t("नाम वा नम्बर", "Name or number")} aria-label={t("खोज्नुहोस्", "Search")} value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="field max-w-48" aria-label={t("टोल", "Tole")} value={where} onChange={(e) => setWhere(e.target.value)}><option value="">{t("सबै टोल", "All toles")}</option>{me.data.areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}</select>
          <Segments label={t("एप", "App")} value={app} onChange={(v) => setParams(v === "all" ? {} : { app: v })} options={[{ value: "all", text: t("सबै", "All") }, { value: "yes", text: t("एप भएका", "With the app") }, { value: "no", text: t("एप नभएका", "Without") }]} />
        </div>
        {data.people.length ? <ul className="divide-y divide-line">{data.people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <div className="min-w-48 flex-1"><b>{p.name}</b>{p.sample && <span className="ml-2 rounded-full border border-line px-2 text-sm">{t("नमुना", "Sample")}</span>}<p className="text-sm text-soft">{area(p)}, {t(`${p.members} जना`, `${p.members} people`)}{p.special.length > 0 && `. ${p.special.map((s) => t(...SPECIAL[s])).join(", ")}`}</p></div>
            <span className="tabular-nums">{p.phone}{!p.phone_verified && p.with_app && <span className="block text-sm text-warning">{t("नम्बर प्रमाणित छैन", "Number not verified")}</span>}</span>
            <span className={`inline-flex w-28 items-center gap-1.5 text-sm font-medium ${p.with_app ? "text-safe" : "text-soft"}`}>{p.with_app ? <><Smartphone size={16} />{t("एप छ", "Has the app")}</> : t("SMS वा फोन", "SMS or call")}</span>
            {admin && <button type="button" aria-label={`${t("हटाउनुहोस्", "Remove")}: ${p.name}`} onClick={() => setRemoving(p)} className="grid size-10 place-items-center rounded-full text-soft hover:bg-press hover:text-danger"><Trash2 size={18} /></button>}
          </li>))}</ul> : <Empty>{t("कोही भेटिएन।", "Nobody found.")}</Empty>}
      </Card>
      {adding === "one" && <AddOne areas={me.data.areas} onClose={() => setAdding(null)} />}
      {adding === "list" && <AddList areas={me.data.areas} onClose={() => setAdding(null)} />}
      {removing && <Sheet title={t(`${removing.name} लाई हटाउने?`, `Remove ${removing.name}?`)} onClose={() => setRemoving(null)}><p>{t("यो घरको विवरण र मद्दत मागहरू सधैँका लागि मेटिन्छन्।", "This home's details and help requests are deleted for good.")}</p><Problem error={remove.error} />
        <div className="mt-5 flex justify-end gap-3"><Button look="plain" onClick={() => setRemoving(null)}>{t("नहटाउनुहोस्", "Keep")}</Button><Button look="danger" disabled={remove.isPending} onClick={() => remove.mutate(removing.id)}>{t("हटाउनुहोस्", "Remove")}</Button></div></Sheet>}
    </div>
  );
}

export function AppCode() {
  const { t } = useWords();
  const me = useMe();
  if (!me.data) return null;
  const link = `${me.data.public_url}/get`;
  return (
    <Card><div className="flex flex-wrap items-center gap-5"><QRCodeSVG value={link} size={132} marginSize={2} className="rounded-2xl" title={t("एप डाउनलोड कोड", "App download code")} />
      <div className="min-w-56 flex-1"><h2 className="text-lg">{t("मोबाइलमा एप राख्न यो स्क्यान गर्नुहोस्", "Scan to put the app on a phone")}</h2><p className="text-soft">{t("Android फोनको क्यामेराले स्क्यान गर्नुहोस्, डाउनलोड र इन्स्टल गर्नुहोस्।", "Scan with an Android camera, then download and install.")}</p>
        <a className="break-all text-accent" href={link} target="_blank" rel="noreferrer">{link}</a>{!me.data.app_ready && <p className="font-medium text-warning">{t("एपको फाइल अझै राखिएको छैन।", "The app file is not there yet.")}</p>}</div></div></Card>
  );
}

function AddOne({ areas, onClose }: { areas: Area[]; onClose: () => void }) {
  const { t, name } = useWords();
  const [f, setF] = useState({ name: "", phone: "", area_id: areas[0]?.id ?? "", members: "4" }), [special, setSpecial] = useState<Special[]>([]);
  const save = useMutation({ mutationFn: () => api.post<{ added: number }>("/people", { people: [{ ...f, area_id: f.area_id || null, members: Number(f.members), special }] }), onSuccess: (r) => { if (r.added) onClose(); } });
  return (
    <Sheet title={t("घर थप्नुहोस्", "Add a home")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-soft">{t("स्मार्टफोन नभएका घरलाई SMS वा फोनबाट खबर जान्छ।", "Homes without a smartphone are reached by SMS or a call.")}</p>
        <Field label={t("घरमूलीको नाम", "Name")}><input className="field" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("मोबाइल नम्बर", "Mobile number")}><input className="field" type="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label={t("टोल", "Tole")}><select className="field" value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}>{areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}</select></Field>
          <Field label={t("परिवार संख्या", "Family members")}><input className="field" type="number" min={1} max={50} required value={f.members} onChange={(e) => setF({ ...f, members: e.target.value })} /></Field></div>
        <fieldset><legend className="mb-1 text-sm font-semibold">{t("घरमा को छन्?", "Who is at home?")}</legend><div className="flex flex-wrap gap-2">{(Object.keys(SPECIAL) as Special[]).map((s) => <label key={s} className="flex min-h-10 cursor-pointer items-center rounded-full border border-line bg-field px-3.5 has-checked:bg-fill-accent has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-accent"><input type="checkbox" className="sr-only" checked={special.includes(s)} onChange={(e) => setSpecial(e.target.checked ? [...special, s] : special.filter((x) => x !== s))} />{t(...SPECIAL[s])}</label>)}</div></fieldset>
        {save.data?.added === 0 && <p role="alert" className="font-medium text-warning">{t("यो नम्बर पहिल्यै दर्ता छ।", "This number is already registered.")}</p>}<Problem error={save.error} />
        <div className="flex justify-end"><Button type="submit" disabled={save.isPending}>{t("थप्नुहोस्", "Add")}</Button></div>
      </form>
    </Sheet>
  );
}

// Lines copied from Excel or a CSV file: name, number, tole, family members.
function AddList({ areas, onClose }: { areas: Area[]; onClose: () => void }) {
  const { t } = useWords();
  const [text, setText] = useState("");
  const rows = text.split("\n").map((l) => l.split(/[,\t]/).map((c) => c.trim())).filter((c) => c.length >= 2 && /\d{10}/.test(c[1].replace(/\D/g, "")));
  const people = rows.map(([name, phone, tole = "", members = ""]) => ({ name, phone, area_id: areas.find((a) => a.name_ne === tole || a.name_en.toLowerCase() === tole.toLowerCase())?.id ?? null, members: Number(members) >= 1 ? Math.min(50, Math.round(Number(members))) : 1 }));
  const lost = people.filter((p) => !p.area_id).length;
  const save = useMutation({ mutationFn: () => api.post<{ added: number; already: number }>("/people", { people }) });
  return (
    <Sheet wide title={t("सूची हाल्नुहोस्", "Add a list")} onClose={onClose}>
      <p className="mb-3">{t("Excel बाट कपी गरेर यहाँ टाँस्नुहोस्। हरेक लाइनमा: नाम, मोबाइल, टोल, परिवार संख्या", "Copy from Excel and paste here. On each line: name, mobile, tole, family members")}</p>
      <textarea className="field font-mono text-sm" rows={9} aria-label={t("सूची", "List")} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="mt-2 font-medium">{t(`${people.length} घर बुझियो`, `${people.length} homes understood`)}{lost > 0 && <span className="text-warning">, {t(`${lost} को टोल मिलेन`, `${lost} with an unknown tole`)}</span>}</p>
      {save.data && <p role="status" className="font-semibold text-safe">{t(`${save.data.added} थपियो, ${save.data.already} पहिल्यै थिए।`, `${save.data.added} added, ${save.data.already} were already there.`)}</p>}<Problem error={save.error} />
      <div className="mt-4 flex justify-end"><Button disabled={!people.length || save.isPending} onClick={() => save.mutate()}>{t("थप्नुहोस्", "Add")}</Button></div>
    </Sheet>
  );
}
