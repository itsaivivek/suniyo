import { useMutation, useQuery } from "@tanstack/react-query";
import { Mic, Send, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api, type Level, type Reach } from "../api.ts";
import { MAX_SECONDS, startRecording } from "../record.ts";
import { Button, Card, Field, Problem, RISK_LOOK, Segments, Sheet, useMe, Wait } from "../ui.tsx";
import { LEVEL, useWords } from "../words.tsx";

interface Draft { title_ne: string; title_en: string; body_ne: string; body_en: string }
const READY: Record<Level, { label: readonly [string, string]; text: Draft }[]> = {
  info: [
    { label: ["खतरा टर्‍यो", "Danger has passed"], text: { title_ne: "खतरा टर्‍यो", title_en: "The danger has passed", body_ne: "नदीको सतह घटेको छ। वडाले भनेपछि मात्र घर फर्कनुहोस्। बिजुलीका तार र बिग्रेको पानीबाट सावधान रहनुहोस्।", body_en: "The river has gone down. Go home only when the ward says so. Be careful of electric wires and dirty water." } },
    { label: ["भारी वर्षा हुन सक्छ", "Heavy rain possible"], text: { title_ne: "भारी वर्षा हुन सक्छ", title_en: "Heavy rain is possible", body_ne: "आगामी 24 घण्टामा भारी वर्षा हुन सक्छ। खोला किनार नजानुहोस्। मोबाइल चार्ज गरेर राख्नुहोस्।", body_en: "Heavy rain is possible in the next 24 hours. Stay away from the river bank. Keep your mobile charged." } },
  ],
  watch: [{ label: ["नदी बढ्दैछ", "River is rising"], text: { title_ne: "नदीको सतह बढ्दैछ", title_en: "The river is rising", body_ne: "जरुरी कागजात, औषधि, पानी र खाना एउटा झोलामा राख्नुहोस्। छिमेकीलाई पनि भन्नुहोस्। अर्को सूचना पर्खनुहोस्।", body_en: "Put important papers, medicine, water and food in one bag. Tell your neighbours. Wait for the next message." } }],
  warning: [{ label: ["बाढीको चेतावनी", "Flood warning"], text: { title_ne: "बाढीको चेतावनी", title_en: "Flood warning", body_ne: "नदी सतर्कता तह नजिक पुगेको छ। बालबालिका, ज्येष्ठ नागरिक, बिरामी र गाईवस्तुलाई अहिले नै अग्लो ठाउँमा सार्नुहोस्।", body_en: "The river is close to its warning level. Move children, elderly and ill people and animals to high ground now." } }],
  danger: [{ label: ["तुरुन्त भाग्नुहोस्", "Leave now"], text: { title_ne: "अहिले नै अग्लो ठाउँमा जानुहोस्", title_en: "Go to high ground now", body_ne: "बाढी आउँदैछ। सामान छोडेर तुरुन्त अग्लो ठाउँ वा नजिकको आश्रयस्थलमा जानुहोस्। खोला र पुल नतर्नुहोस्।", body_en: "A flood is coming. Leave your things and go to high ground or the nearest shelter now. Do not cross rivers or bridges." } }],
};
// Sensible for each level. The officer can change everything below.
const USUAL: Record<Level, { sms: Reach; call: Reach; escalate: string; hours: string }> = {
  info: { sms: "none", call: "none", escalate: "", hours: "24" }, watch: { sms: "without_app", call: "none", escalate: "", hours: "12" },
  warning: { sms: "without_app", call: "none", escalate: "5", hours: "12" }, danger: { sms: "everyone", call: "without_app", escalate: "3", hours: "6" },
};

export function NewAlert() {
  const { t, name } = useWords();
  const me = useMe();
  const go = useNavigate();
  const asked = useSearchParams()[0].get("level") as Level | null;
  const [level, setLevel] = useState<Level | null>(asked && asked in READY ? asked : null);
  const [words, setWords] = useState<Draft>(level ? READY[level][0].text : { title_ne: "", title_en: "", body_ne: "", body_en: "" });
  const [plan, setPlan] = useState(USUAL[level ?? "info"]);
  const [practice, setPractice] = useState<"yes" | "no" | null>(null); // no default: a real alert must be a choice
  const [areas, setAreas] = useState<string[]>([]);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [confirm, setConfirm] = useState(false);
  const area_ids = areas.length ? areas : null;
  const reach = useQuery({ queryKey: ["preview", area_ids], queryFn: () => api.post<{ people: number; with_app: number }>("/alerts/preview", { area_ids }) });
  const send = useMutation({
    mutationFn: async () => {
      const voice_id = voice ? (await api.post<{ id: string }>("/voice", voice)).id : null;
      return api.post<{ id: string }>("/alerts", { level, practice: practice === "yes", ...words, area_ids, voice_id, sms: plan.sms, call: connected?.call ? plan.call : "none", escalate_minutes: plan.escalate ? Number(plan.escalate) : null, hours: Number(plan.hours) });
    },
    onSuccess: ({ id }) => go(`/alerts/${id}`),
    onError: () => setConfirm(false),
  });
  if (!me.data) return <Wait />;
  const { connected, sms_settings } = me.data;
  const pick = (l: Level) => { setLevel(l); setWords(READY[l][0].text); setPlan(USUAL[l]); };
  const counts = reach.data ?? { people: 0, with_app: 0 };
  const via = (r: Reach) => (r === "everyone" ? counts.people : r === "without_app" ? counts.people - counts.with_app : 0);
  const ready = level && practice && words.title_ne.trim().length > 2 && words.body_ne.trim().length > 2 && counts.people > 0;
  const reachOptions = [{ value: "none" as const, text: t("नपठाउने", "Do not send") }, { value: "without_app" as const, text: t("एप नभएकालाई", "People without the app") }, { value: "everyone" as const, text: t("सबैलाई", "Everyone") }];
  const off = sms_settings.configured && !sms_settings.enabled
    ? t("SMS फर्वार्डिङ बन्द गरिएको छ, अहिले जाँदैन", "SMS forwarding is OFF, will not be sent now")
    : t("जोडिएको छैन, अहिले जाँदैन", "Not connected, will not be sent now");

  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("सूचना पठाउनुहोस्", "Send an alert")}</h1>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" role="radiogroup" aria-label={t("कति गम्भीर?", "How serious?")}>
        {(Object.keys(LEVEL) as Level[]).map((l) => {
          const { icon: Icon, text, fill } = RISK_LOOK[l], on = level === l;
          return (
            <button key={l} type="button" role="radio" aria-checked={on} onClick={() => pick(l)} className={`rounded-3xl p-4 text-left transition ${on ? `${fill} text-white shadow-lg` : "glass hover:-translate-y-0.5"}`}>
              <Icon size={26} className={on ? "" : text} aria-hidden /><b className="mt-2 block text-lg">{t(...LEVEL[l])}</b>
              <span className={`text-sm ${on ? "" : "text-soft"}`}>{{ info: t("हल्का आवाज", "A soft sound"), watch: t("साधारण घण्टी", "A normal sound"), warning: t("ठूलो घण्टी र कम्पन", "Loud sound and vibration"), danger: t("साइरन, लक भएको फोनमा पनि", "Siren, even on a locked phone") }[l]}</span>
            </button>
          );
        })}
      </div>
      {level && (
        <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="space-y-5">
            <Card title={t("के भन्ने?", "What to say?")}>
              {READY[level].length > 1 && <div className="mb-3 flex flex-wrap gap-2">{READY[level].map((r) => <Button key={r.label[1]} look="plain" onClick={() => setWords(r.text)}>{t(...r.label)}</Button>)}</div>}
              <div className="space-y-3">
                <Field label={t("शीर्षक", "Title (Nepali)")}><input className="field text-lg font-semibold" maxLength={120} value={words.title_ne} onChange={(e) => setWords({ ...words, title_ne: e.target.value })} /></Field>
                <Field label={t("सन्देश", "Message (Nepali)")}><textarea className="field" rows={4} maxLength={1000} value={words.body_ne} onChange={(e) => setWords({ ...words, body_ne: e.target.value })} /></Field>
                <details><summary className="py-1 font-semibold text-accent">{t("अङ्ग्रेजीमा पनि", "English version")}</summary>
                  <div className="mt-2 space-y-3"><Field label={t("शीर्षक (English)", "Title (English)")}><input className="field" maxLength={120} value={words.title_en} onChange={(e) => setWords({ ...words, title_en: e.target.value })} /></Field>
                    <Field label={t("सन्देश (English)", "Message (English)")}><textarea className="field" rows={3} maxLength={1000} value={words.body_en} onChange={(e) => setWords({ ...words, body_en: e.target.value })} /></Field></div></details>
                <Voice voice={voice} onChange={setVoice} />
              </div>
            </Card>
            <Card title={t("कसलाई?", "Who?")}>
              <div className="flex flex-wrap gap-2">
                <Chip on={!areas.length} onClick={() => setAreas([])}>{t("पूरै वडा", "Whole ward")}</Chip>
                {me.data.areas.map((a) => <Chip key={a.id} on={areas.includes(a.id)} onClick={() => setAreas(areas.includes(a.id) ? areas.filter((x) => x !== a.id) : [...areas, a.id])}>{name(a)}{a.flood_risk === "high" && <span className="text-sm opacity-80"> · {t("बढी जोखिम", "high risk")}</span>}</Chip>)}
              </div>
            </Card>
          </div>
          <Card title={t("कसरी पुग्छ?", "How will it reach them?")} className="xl:sticky xl:top-5">
            <dl className="space-y-4">
              <div><dt className="font-semibold">{t("एप", "App")}: <span className="tabular-nums">{t(`${counts.with_app} फोन, तुरुन्तै`, `${counts.with_app} phones, at once`)}</span></dt></div>
              <div><dt className="mb-1 font-semibold">SMS: <span className="tabular-nums">{via(plan.sms)}</span>{!connected.sms && <span className="block text-sm font-medium text-warning">{off}</span>}</dt><dd><Segments label="SMS" value={plan.sms} options={reachOptions} onChange={(sms) => setPlan({ ...plan, sms })} /></dd></div>
              {connected.call && <div><dt className="mb-1 font-semibold">{t("फोन कल", "Phone call")}: <span className="tabular-nums">{via(plan.call)}</span></dt><dd><Segments label={t("फोन कल", "Phone call")} value={plan.call} options={reachOptions} onChange={(call) => setPlan({ ...plan, call })} /></dd></div>}
              <div className="grid grid-cols-2 gap-3">
                <Field label={connected.call ? t("नहेरे SMS, अनि फोन", "Not seen: SMS, then call") : t("नहेरे SMS", "Not seen: SMS")}><select className="field" value={plan.escalate} onChange={(e) => setPlan({ ...plan, escalate: e.target.value })}><option value="">{t("नगर्ने", "Never")}</option>{[3, 5, 10, 30].map((m) => <option key={m} value={m}>{t(`${m} मिनेटपछि`, `after ${m} minutes`)}</option>)}</select></Field>
                <Field label={t("कति समय लागू?", "Valid for")}><select className="field" value={plan.hours} onChange={(e) => setPlan({ ...plan, hours: e.target.value })}>{[6, 12, 24, 48].map((h) => <option key={h} value={h}>{t(`${h} घण्टा`, `${h} hours`)}</option>)}</select></Field>
              </div>
              <div><dt className="mb-1 font-semibold">{t("यो अभ्यास हो कि साँचो?", "Practice or real?")}</dt><dd><Segments label={t("यो अभ्यास हो कि साँचो?", "Practice or real?")} value={practice} options={[{ value: "yes", text: t("अभ्यास", "Practice") }, { value: "no", text: t("साँचो", "Real") }]} onChange={setPractice} /></dd></div>
            </dl>
            <div className="mt-5 space-y-3"><Problem error={send.error} />
              <Button look={level === "danger" ? "danger" : "main"} disabled={!ready} onClick={() => setConfirm(true)} className="min-h-12 w-full text-base"><Send size={18} />{t(`${counts.people} घरलाई पठाउनुहोस्`, `Send to ${counts.people} homes`)}</Button></div>
          </Card>
        </div>
      )}
      {confirm && level && (
        <Sheet title={practice === "yes" ? t("अभ्यास सूचना पठाउने?", "Send this practice alert?") : t("साँचो सूचना पठाउने?", "Send this real alert?")} onClose={() => setConfirm(false)}>
          <p className="text-lg font-semibold">{words.title_ne}</p><p className="mt-1">{words.body_ne}</p>
          <p className="mt-3 font-medium">{areas.length ? me.data.areas.filter((a) => areas.includes(a.id)).map(name).join(", ") : t("पूरै वडा", "Whole ward")}: {t(`${counts.people} घर`, `${counts.people} homes`)}</p>
          <div className="mt-5 flex justify-end gap-3"><Button look="plain" onClick={() => setConfirm(false)}>{t("फर्कनुहोस्", "Go back")}</Button>
            <Button look={level === "danger" ? "danger" : "main"} disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? t("पठाउँदै…", "Sending…") : t("अहिले पठाउनुहोस्", "Send now")}</Button></div>
        </Sheet>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={`min-h-10 rounded-full px-4 font-medium transition ${on ? "bg-fill-accent text-white" : "border border-line bg-field hover:bg-press"}`}>{children}</button>;
}

export function Voice({ voice, onChange }: { voice: Blob | null; onChange: (b: Blob | null) => void }) {
  const { t } = useWords();
  const [seconds, setSeconds] = useState<number | null>(null), [failed, setFailed] = useState(false), [opening, setOpening] = useState(false), [url, setUrl] = useState<string | null>(null);
  const recording = useRef<Awaited<ReturnType<typeof startRecording>> | null>(null);
  useEffect(() => { if (!voice) return setUrl(null); const u = URL.createObjectURL(voice); setUrl(u); return () => URL.revokeObjectURL(u); }, [voice]);
  useEffect(() => () => recording.current?.cancel(), []);
  const stop = async () => { const r = recording.current; recording.current = null; setSeconds(null); try { if (r) onChange(await r.stop()); } catch { setFailed(true); } };
  useEffect(() => { if (seconds === null) return; const x = setTimeout(() => (seconds + 1 >= MAX_SECONDS ? void stop() : setSeconds(seconds + 1)), 1000); return () => clearTimeout(x); });
  const start = async () => { setFailed(false); setOpening(true); try { recording.current = await startRecording(); setSeconds(0); } catch { setFailed(true); } setOpening(false); };
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="font-semibold">{t("आफ्नो आवाजमा भन्नुहोस्", "Say it in your own voice")}</p>
      <p className="mb-2 text-sm text-soft">{t("पढ्न नजान्नेले पनि बुझ्छन्। एप र फोन कल दुवैमा यही आवाज बज्छ।", "People who cannot read understand it too. The app and phone calls play this recording.")}</p>
      <div className="flex flex-wrap items-center gap-3">
        {seconds !== null ? <Button look="danger" onClick={stop}><Square size={16} />{t("रोक्नुहोस्", "Stop")} <span className="tabular-nums">{seconds}s</span></Button>
          : <Button look="plain" onClick={start} disabled={opening}><Mic size={18} />{opening ? t("माइक खुल्दैछ, पर्खनुहोस्…", "Opening the microphone, wait…") : voice ? t("फेरि रेकर्ड", "Record again") : t("रेकर्ड गर्नुहोस्", "Record")}</Button>}
        {url && seconds === null && <><audio controls src={url} className="h-10 max-w-full" /><Button look="quiet" onClick={() => onChange(null)} aria-label={t("आवाज हटाउनुहोस्", "Remove the recording")}><Trash2 size={18} /></Button></>}
      </div>
      {failed && <p role="alert" className="mt-2 text-sm font-medium text-danger">{t("माइक चलेन। ब्राउजरमा माइकको अनुमति दिनुहोस्।", "The microphone did not work. Allow it in the browser.")}</p>}
    </div>
  );
}
