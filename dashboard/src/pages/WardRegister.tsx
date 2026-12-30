import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CircleCheck, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, publicApi, type Province, type PublicConfig } from "../api.ts";
import { Button, Field, LookButtons, Map, Problem, Wait } from "../ui.tsx";
import { useWords } from "../words.tsx";

const EMPTY = { name_ne: "", name_en: "", office_address: "", phone: "", chairperson: "", secretary: "", population: "", households: "", river: "", shelter: "", volunteers: "", risk_note: "", admin_name: "", email: "", admin_phone: "", password: "", again: "" };
type Tole = { name_ne: string; flood_risk: "low" | "medium" | "high" };

/** Only wards register here. Residents make their account in the app. */
export function WardRegister() {
  const { t, name } = useWords();
  const places = useQuery({ queryKey: ["places"], queryFn: () => publicApi.get<Province[]>("/places"), staleTime: Infinity, refetchInterval: false });
  const cfg = useQuery({ queryKey: ["public-config"], queryFn: () => publicApi.get<PublicConfig>("/config") });
  const [f, setF] = useState(EMPTY), [province, setProvince] = useState(0), [district, setDistrict] = useState(0), [municipality, setMunicipality] = useState(0), [ward, setWard] = useState(0);
  const [at, setAt] = useState<[number, number] | null>(null), [toles, setToles] = useState<Tole[]>([{ name_ne: "", flood_risk: "medium" }]), [wrong, setWrong] = useState<string | null>(null);
  const home = cfg.data?.municipality_id;
  useEffect(() => { // start at this server's own municipality
    if (!home || !places.data || municipality) return;
    for (const p of places.data) for (const d of p.districts) if (d.municipalities.some((m) => m.id === home)) { setProvince(p.id); setDistrict(d.id); setMunicipality(home); }
  }, [home, places.data, municipality]);
  const p = places.data?.find((x) => x.id === province), d = p?.districts.find((x) => x.id === district), m = d?.municipalities.find((x) => x.id === municipality);
  const number = (v: string) => (v ? Number(v) : null);
  const submit = useMutation({ mutationFn: () => api.post("/register", {
    municipality_id: municipality, ward_number: ward, name_ne: f.name_ne, name_en: f.name_en, office_address: f.office_address, phone: f.phone, lat: at?.[0], lng: at?.[1], toles: toles.filter((x) => x.name_ne.trim()),
    profile: { chairperson: f.chairperson, secretary: f.secretary, population: number(f.population), households: number(f.households), river: f.river, shelter: f.shelter, volunteers: number(f.volunteers), risk_note: f.risk_note },
    admin_name: f.admin_name, email: f.email, admin_phone: f.admin_phone.trim() || undefined, password: f.password,
  }) });
  const text = (key: keyof typeof EMPTY, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => <Field label={label} hint={hint}><input className="field" maxLength={120} {...more} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></Field>;
  const pick = (label: string, value: number, list: { id: number; text: string }[], set: (n: number) => void) => <Field label={label}><select className="field" required disabled={!list.length} value={value || ""} onChange={(e) => set(Number(e.target.value))}><option value="" disabled>{t("छान्नुहोस्", "Choose")}</option>{list.map((x) => <option key={x.id} value={x.id}>{x.text}</option>)}</select></Field>;
  const named = (list?: { id: number; name_ne: string; name_en: string }[]) => (list ?? []).map((x) => ({ id: x.id, text: name(x) }));

  if (submit.isSuccess) return (
    <main className="mx-auto grid min-h-dvh max-w-xl place-items-center p-4"><section className="glass space-y-4 rounded-[2rem] p-8 text-center">
      <CircleCheck size={52} className="mx-auto text-safe" /><h1 className="text-2xl">{t("वडा दर्ता पठाइयो", "Ward registration sent")}</h1>
      <p>{t("नगरपालिकाले जाँच गरेर स्वीकृत गरेपछि यही इमेल र पासवर्डले भित्र जान सकिन्छ।", "After the municipality has checked and approved it, sign in with this email and password.")}</p>
      <Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-full bg-fill-accent px-6 font-semibold text-white">{t("लगइन पानामा जानुहोस्", "Go to sign in")}</Link></section></main>
  );
  if (!places.data) return places.error ? <main className="mx-auto max-w-xl p-6"><Problem error={places.error} /></main> : <Wait />;
  return (
    <main className="mx-auto min-h-dvh max-w-3xl p-4 py-6">
      <div className="mb-4 flex items-center gap-2"><Link to="/" className="glass-strong inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold hover:text-accent"><ArrowLeft size={18} />{t("लगइन", "Sign in")}</Link><span className="flex-1" /><LookButtons /></div>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const no = f.password !== f.again ? t("दुईवटै पासवर्ड एउटै हुनुपर्छ।", "Both passwords must match.") : null; setWrong(no); if (!no) submit.mutate(); }}>
        <section className="glass space-y-4 rounded-[2rem] p-6">
          <div className="flex items-center gap-3"><div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-fill-accent text-white"><Building2 size={24} /></div><div><h1 className="text-2xl">{t("वडा दर्ता", "Ward registration")}</h1><p className="text-sm text-soft">{t("नगरपालिकाले जाँच गरेपछि वडाको ड्यासबोर्ड खुल्छ।", "The ward's dashboard opens after the municipality has checked it.")}</p></div></div>
          <h2 className="text-lg">{t("1. कुन वडा?", "1. Which ward?")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {pick(t("प्रदेश", "Province"), province, named(places.data), (n) => { setProvince(n); setDistrict(0); setMunicipality(0); setWard(0); })}
            {pick(t("जिल्ला", "District"), district, named(p?.districts), (n) => { setDistrict(n); setMunicipality(0); setWard(0); })}
            {pick(t("नगरपालिका / गाउँपालिका", "Municipality"), municipality, named(d?.municipalities), (n) => { setMunicipality(n); setWard(0); setAt(null); })}
            {pick(t("वडा नम्बर", "Ward number"), ward, (m?.wards ?? []).map((n) => ({ id: n, text: t(`वडा ${n}`, `Ward ${n}`) })), setWard)}
            {text("name_ne", t("वडाको नाम (नेपाली, ऐच्छिक)", "Ward name in Nepali (optional)"), { placeholder: m && ward ? `${m.name_ne} वडा ${ward}` : "" })}
            {text("name_en", t("वडाको नाम (English, ऐच्छिक)", "Ward name in English (optional)"), { placeholder: m && ward ? `${m.name_en} Ward ${ward}` : "" })}
            {text("office_address", t("कार्यालयको ठेगाना", "Office address"), { maxLength: 200, required: true })}
            {text("phone", t("कार्यालयको फोन", "Office phone"), { type: "tel", maxLength: 20, minLength: 3, required: true })}
          </div>
          {m && <div><p className="mb-1 text-sm font-semibold">{t("वडा कार्यालय कहाँ छ? नक्सामा थिच्नुहोस्।", "Where is the ward office? Press on the map.")}</p><Map className="h-64" center={at ?? m.at} marks={at ? [{ id: "office", lat: at[0], lng: at[1], text: t("वडा कार्यालय", "Ward office"), color: "#0a62ab" }] : []} onPick={(lat, lng) => setAt([lat, lng])} /><p className="mt-1 text-sm text-soft">{at ? `${at[0].toFixed(4)}, ${at[1].toFixed(4)}` : t("नछाने वडाको बीच भाग लिइन्छ।", "If you skip this, the middle of the ward is used.")}</p></div>}
        </section>
        <section className="glass space-y-4 rounded-[2rem] p-6">
          <h2 className="text-lg">{t("2. वडाको विवरण", "2. About the ward")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("chairperson", t("वडा अध्यक्षको नाम", "Ward chairperson"), { required: true })}{text("secretary", t("वडा सचिवको नाम", "Ward secretary"))}
            {text("population", t("जनसङ्ख्या", "Population"), { type: "number", min: 0, max: 500000 })}{text("households", t("घर सङ्ख्या", "Number of homes"), { type: "number", min: 0, max: 100000 })}
            {text("river", t("नजिकको नदी वा खोला", "Nearest river or stream"))}{text("volunteers", t("उद्धार गर्न सक्ने स्वयंसेवक", "Volunteers who can help"), { type: "number", min: 0, max: 10000 })}
            {text("shelter", t("बाढीमा बस्ने सुरक्षित ठाउँ", "Safe place in a flood"), {}, t("विद्यालय, सामुदायिक भवन", "School, community hall"))}
          </div>
          <Field label={t("बाढीले पहिला कहाँ असर गर्छ?", "Where does a flood hit first?")}><textarea className="field" rows={2} maxLength={500} value={f.risk_note} onChange={(e) => setF({ ...f, risk_note: e.target.value })} /></Field>
          <fieldset><legend className="mb-1 text-sm font-semibold">{t("टोलहरू र बाढीको जोखिम", "Toles and their flood risk")}</legend>
            <div className="space-y-2">{toles.map((x, i) => <div key={i} className="flex gap-2">
              <input className="field" maxLength={120} placeholder={t("टोलको नाम", "Name of the tole")} aria-label={`${t("टोल", "Tole")} ${i + 1}`} value={x.name_ne} onChange={(e) => setToles(toles.map((y, j) => (j === i ? { ...y, name_ne: e.target.value } : y)))} />
              <select className="field max-w-36" aria-label={t("जोखिम", "Risk")} value={x.flood_risk} onChange={(e) => setToles(toles.map((y, j) => (j === i ? { ...y, flood_risk: e.target.value as Tole["flood_risk"] } : y)))}><option value="low">{t("कम", "Low")}</option><option value="medium">{t("मध्यम", "Medium")}</option><option value="high">{t("धेरै", "High")}</option></select>
              <button type="button" aria-label={t("हटाउनुहोस्", "Remove")} onClick={() => setToles(toles.filter((_, j) => j !== i))} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-press"><X size={18} /></button></div>)}</div>
            <Button look="quiet" className="mt-2" disabled={toles.length >= 60} onClick={() => setToles([...toles, { name_ne: "", flood_risk: "medium" }])}><Plus size={17} />{t("टोल थप्नुहोस्", "Add a tole")}</Button></fieldset>
        </section>
        <section className="glass space-y-4 rounded-[2rem] p-6">
          <h2 className="text-lg">{t("3. वडाको खाता", "3. Account of the ward")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("admin_name", t("जिम्मेवार व्यक्तिको नाम", "Responsible person"), { required: true, minLength: 2 })}{text("admin_phone", t("मोबाइल (ऐच्छिक)", "Mobile (optional)"), { type: "tel", placeholder: "98XXXXXXXX", maxLength: 20 }, t("जोखिम बढ्दा SMS आउँछ", "Gets an SMS when the risk rises"))}
            {text("email", t("इमेल", "Email"), { type: "email", required: true, autoComplete: "email", maxLength: 200 })}<span className="hidden sm:block" />
            {text("password", t("पासवर्ड (कम्तीमा 10 अक्षर)", "Password (10 or more letters)"), { type: "password", required: true, minLength: 10, maxLength: 200, autoComplete: "new-password" })}{text("again", t("पासवर्ड फेरि लेख्नुहोस्", "Password again"), { type: "password", required: true, minLength: 10, maxLength: 200, autoComplete: "new-password" })}
          </div>
          {wrong && <p role="alert" className="rounded-2xl bg-press px-3 py-2 font-medium text-danger">{wrong}</p>}<Problem error={submit.error} />
          <div className="flex justify-end"><Button type="submit" disabled={submit.isPending} className="min-h-12 px-6">{submit.isPending ? t("पठाउँदै…", "Sending…") : t("दर्ता पठाउनुहोस्", "Send the registration")}</Button></div>
        </section>
      </form>
    </main>
  );
}
