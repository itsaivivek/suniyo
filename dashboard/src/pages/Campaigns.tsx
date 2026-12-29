import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Megaphone, MessageSquare, Phone, Send, ShieldCheck, Smartphone, Users } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api, type Audience, type Campaign, type CampaignRecipient, type CampaignStats } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, useMe, Wait } from "../ui.tsx";
import { AUDIENCE, csvCell, dayClock, MESSAGE, useWords, VERIFICATION } from "../words.tsx";
import { Voice } from "./NewAlert.tsx";

export function Campaigns() {
  const { t, area, name } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => api.get<{ stats: CampaignStats; campaigns: Campaign[] }>("/campaigns"),
  });
  const [audience, setAudience] = useState<Audience>("without_app");
  const [areas, setAreas] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [messageNe, setMessageNe] = useState("");
  const [messageEn, setMessageEn] = useState("");
  const [sms, setSms] = useState(true);
  const [call, setCall] = useState(false);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [showTargets, setShowTargets] = useState(false);

  const area_ids = areas.length ? areas : null;
  const preview = useQuery({
    queryKey: ["campaign-preview", audience, area_ids],
    queryFn: () => api.post<{ people: number; sample: number; real: number }>("/campaigns/preview", { audience, area_ids }),
  });
  const targets = useQuery({
    queryKey: ["campaign-targets", audience],
    enabled: showTargets,
    queryFn: () => api.get<{ targets: CampaignRecipient[] }>(`/campaigns/targets?audience=${audience}`),
  });

  const send = useMutation({
    mutationFn: async () => {
      const voice_id = voice ? (await api.post<{ id: string }>("/voice", voice)).id : null;
      return api.post<{ id: string; people: number }>("/campaigns", {
        title: title.trim(),
        message_ne: messageNe.trim(),
        message_en: messageEn.trim(),
        audience,
        area_ids,
        voice_id,
        sms,
        call,
      });
    },
    onSuccess: async () => {
      setTitle(""); setMessageNe(""); setMessageEn(""); setVoice(null);
      await client.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });

  if (!data || !me.data) return <Wait />;
  const { stats, campaigns } = data;
  const { connected, public_url } = me.data;
  const installUrl = `${public_url}/get`;
  const registerUrl = `${public_url}/register`;
  const pct = stats.verified ? Math.round((100 * stats.verified_with_app) / stats.verified) : 0;

  const templates = [
    {
      label: t("एप इन्स्टल गर्नुहोस्", "Install the app"),
      title: t("सुनियो एप इन्स्टल अभियान", "Install Suniyo app"),
      ne: `बाढीको तुरुन्त सूचना र मद्दतको लागि सुनियो एप राख्नुहोस्: ${installUrl}`,
      en: `Install the Suniyo flood alert app for instant warnings and help: ${installUrl}`,
      audience: "without_app" as Audience,
    },
    {
      label: t("नागरिकता/NID प्रमाणित", "Verify Citizenship/NID"),
      title: t("बासिन्दा प्रमाणीकरण अभियान", "Resident verification drive"),
      ne: `कृपया आफ्नो नागरिकता वा NID अपलोड गरी वडामा दर्ता प्रमाणित गर्नुहोस्: ${registerUrl}`,
      en: `Please upload your Citizenship or NID to verify your ward residence: ${registerUrl}`,
      audience: "unverified" as Audience,
    },
    {
      label: t("प्रमाणित तर एप नभएका", "Verified without app"),
      title: t("प्रमाणित बासिन्दाको लागि एप निमन्त्रणा", "App invite for verified residents"),
      ne: `तपाईंको वडा दर्ता प्रमाणित छ। साइरन सूचना सिधै मोबाइलमा पाउन एप राख्नुहोस्: ${installUrl}`,
      en: `Your ward profile is verified. Install the Suniyo app for siren alerts: ${installUrl}`,
      audience: "verified_without_app" as Audience,
    },
  ];

  async function downloadCsv() {
    const res = await api.get<{ targets: CampaignRecipient[] }>(`/campaigns/targets?audience=${audience}`);
    const header = ["Name", "Phone", "Tole", "Members", "Verification", "Has App", "Sample"].map(csvCell).join(",");
    const lines = res.targets.map((p) =>
      [p.name, p.phone, p.area_en ?? p.area_ne ?? "", p.members, p.verification_status, p.with_app ? "yes" : "no", p.sample ? "yes" : "no"].map(csvCell).join(","),
    );
    const blob = new Blob([`${header}\n${lines.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `suniyo-campaign-${audience}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const ready = title.trim().length >= 3 && messageNe.trim().length >= 3 && (sms || call) && (preview.data?.people ?? 0) > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h1 className="text-2xl">{t("एप प्रचार अभियान", "App install campaign")}</h1>
          <p className="text-sm text-soft">{t("एप नभएका र अप्रमाणित बासिन्दालाई SMS वा फोन कलबाट जोड्न अभियान चलाउनुहोस्।", "Reach residents without the app or not yet verified via SMS and phone calls.")}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass rounded-3xl p-5">
          <span className="flex items-center gap-2 text-sm text-soft"><ShieldCheck size={18} className="text-safe" />{t("प्रमाणित एप प्रयोगकर्ता", "Verified app users")}</span>
          <b className="block text-4xl tracking-tight tabular-nums text-safe">{stats.verified_with_app}</b>
          <span className="text-sm text-soft">{t(`${stats.verified} प्रमाणित घरमध्ये ${pct}%`, `${pct}% of ${stats.verified} verified homes`)}</span>
        </div>
        <div className="glass rounded-3xl p-5">
          <span className="flex items-center gap-2 text-sm text-soft"><Smartphone size={18} className="text-warning" />{t("प्रमाणित · एप छैन", "Verified, no app")}</span>
          <b className="block text-4xl tracking-tight tabular-nums text-warning">{stats.verified_without_app}</b>
          <span className="text-sm text-soft">{t("अभियानको प्राथमिकता", "Priority campaign target")}</span>
        </div>
        <div className="glass rounded-3xl p-5">
          <span className="flex items-center gap-2 text-sm text-soft"><Users size={18} />{t("कागजात नबुझाएका", "Unverified homes")}</span>
          <b className="block text-4xl tracking-tight tabular-nums">{stats.unverified}</b>
          <span className="text-sm text-soft">{t(`${stats.pending_verification} जाँच बाँकी`, `${stats.pending_verification} pending check`)}</span>
        </div>
        <div className="glass rounded-3xl p-5">
          <span className="flex items-center gap-2 text-sm text-soft"><Megaphone size={18} className="text-accent" />{t("एप नभएका कुल", "Total without app")}</span>
          <b className="block text-4xl tracking-tight tabular-nums">{stats.without_app}</b>
          <span className="text-sm text-soft">{t(`${stats.total} दर्ता घरमध्ये`, `of ${stats.total} registered homes`)}</span>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-semibold">{t("प्रमाणित बासिन्दामा एप पहुँच", "App adoption among verified residents")}</span>
          <span className="tabular-nums font-bold text-safe">{stats.verified_with_app} / {stats.verified} ({pct}%)</span>
        </div>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-press">
          <div className="h-full rounded-full bg-fill-safe transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <Card title={t("नयाँ SMS / फोन कल अभियान", "New SMS / phone call campaign")}>
          <div className="mb-4 flex flex-wrap gap-2">
            {templates.map((tpl) => (
              <Button key={tpl.label} look="plain" onClick={() => { setTitle(tpl.title); setMessageNe(tpl.ne); setMessageEn(tpl.en); setAudience(tpl.audience); }}>
                {tpl.label}
              </Button>
            ))}
          </div>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) send.mutate(); }}>
            <Field label={t("अभियानको नाम", "Campaign title")}>
              <input className="field" required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("उदा: असार एप इन्स्टल अभियान", "e.g. Monsoon app install drive")} />
            </Field>
            <Field label={t("कसलाई पठाउने?", "Target audience")}>
              <select className="field" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
                {(Object.keys(AUDIENCE) as Audience[]).map((a) => <option key={a} value={a}>{t(...AUDIENCE[a])}</option>)}
              </select>
            </Field>
            {me.data.areas.length > 0 && (
              <div>
                <p className="mb-1.5 text-sm font-semibold">{t("टोल छान्नुहोस्", "Toles")}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setAreas([])} className={`min-h-9 rounded-full px-3.5 text-sm font-medium ${!areas.length ? "bg-fill-accent text-white" : "border border-line bg-field hover:bg-press"}`}>{t("पूरै वडा", "Whole ward")}</button>
                  {me.data.areas.map((a) => (
                    <button key={a.id} type="button" onClick={() => setAreas(areas.includes(a.id) ? areas.filter((x) => x !== a.id) : [...areas, a.id])}
                      className={`min-h-9 rounded-full px-3.5 text-sm font-medium ${areas.includes(a.id) ? "bg-fill-accent text-white" : "border border-line bg-field hover:bg-press"}`}>{name(a)}</button>
                  ))}
                </div>
              </div>
            )}
            <Field label={t("सन्देश (नेपाली · SMS)", "Message (Nepali · SMS)")} hint={`${messageNe.length}/460`}>
              <textarea className="field" rows={3} required minLength={3} maxLength={460} value={messageNe} onChange={(e) => setMessageNe(e.target.value)} />
            </Field>
            <Field label={t("सन्देश (English · फोन कल पढाइको लागि)", "Message (English · for automated voice call)")}>
              <textarea className="field" rows={2} maxLength={460} value={messageEn} onChange={(e) => setMessageEn(e.target.value)} />
            </Field>
            <Voice voice={voice} onChange={setVoice} />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-field p-3">
                <input type="checkbox" className="size-4 accent-[#0a62ab]" checked={sms} onChange={(e) => setSms(e.target.checked)} />
                <span className="text-sm">
                  <b className="flex items-center gap-1.5"><MessageSquare size={16} />SMS</b>
                  {!connected.sms && <span className="text-xs text-warning">{t("जोडिएको छैन (पालो मात्र राखिन्छ)", "Not connected yet")}</span>}
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-field p-3">
                <input type="checkbox" className="size-4 accent-[#0a62ab]" checked={call} onChange={(e) => setCall(e.target.checked)} />
                <span className="text-sm">
                  <b className="flex items-center gap-1.5"><Phone size={16} />{t("फोन कल", "Phone call")}</b>
                  {!connected.call && <span className="text-xs text-warning">{t("जोडिएको छैन (पालो मात्र राखिन्छ)", "Not connected yet")}</span>}
                </span>
              </label>
            </div>

            <div className="rounded-2xl bg-press px-4 py-3 text-sm">
              <b>{t(`${preview.data?.people ?? 0} घर लक्षित`, `${preview.data?.people ?? 0} homes matched`)}</b>
              {preview.data && preview.data.sample > 0 && <span className="ml-2 text-soft">({t(`${preview.data.sample} नमुना, पठाइँदैन`, `${preview.data.sample} sample, skipped`)})</span>}
            </div>

            <Problem error={send.error} />
            {send.data && (
              <p role="status" className="rounded-2xl bg-press px-3 py-2 text-sm font-semibold text-safe">
                {t(`अभियान सुरु भयो (${send.data.people} घर)।`, `Campaign created (${send.data.people} homes).`)}
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <Button look="plain" onClick={() => setShowTargets((v) => !v)}>
                  <Phone size={16} />{showTargets ? t("सूची लुकाउनुहोस्", "Hide call list") : t("म्यानुअल कल/SMS सूची", "Manual call/SMS list")}
                </Button>
                <Button look="plain" onClick={downloadCsv}>
                  <Download size={16} />CSV
                </Button>
              </div>
              <Button type="submit" disabled={!ready || send.isPending}>
                <Send size={16} />{send.isPending ? t("पठाउँदै…", "Sending…") : t("अभियान चलाउनुहोस्", "Launch campaign")}
              </Button>
            </div>
          </form>
        </Card>

        <Card title={t("पहिलेका अभियानहरू", "Campaign history")}>
          {campaigns.length ? (
            <ul className="divide-y divide-line">
              {campaigns.map((c) => (
                <li key={c.id} className="py-3">
                  <Link to={`/campaigns/${c.id}`} className="-mx-2 block rounded-2xl px-2 py-1.5 hover:bg-press">
                    <div className="flex items-baseline justify-between gap-2">
                      <b>{c.title}</b>
                      <span className="text-xs text-soft tabular-nums">{dayClock(c.created_at)}</span>
                    </div>
                    <p className="text-sm text-soft">{t(...AUDIENCE[c.audience])} · {t(`${c.people} घर`, `${c.people} homes`)} · {[c.sms && "SMS", c.call && t("फोन", "Call")].filter(Boolean).join(" + ")}</p>
                    {c.messages && (
                      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-soft tabular-nums">
                        {Object.entries(c.messages).map(([k, n]) => {
                          const [ch, ...rest] = k.split("_");
                          const st = rest.join("_");
                          return <span key={k}>{ch.toUpperCase()} {MESSAGE[st] ? t(...MESSAGE[st]) : st}: <b>{n}</b></span>;
                        })}
                      </p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty>{t("अहिलेसम्म कुनै अभियान चलाइएको छैन।", "No campaigns yet.")}</Empty>}
        </Card>
      </div>

      {showTargets && (
        <Card title={t(`म्यानुअल फोन कल / SMS सूची (${t(...AUDIENCE[audience])})`, `Manual phone call / SMS list (${t(...AUDIENCE[audience])})`)}>
          <p className="mb-3 text-sm text-soft">{t("SMS वा Twilio नजोडिएको भए पनि वडाको फोनबाट सिधै कल वा SMS गर्न सक्नुहुन्छ।", "Even before Sparrow/Twilio is connected, staff can call or message directly from the office phone.")}</p>
          {targets.data?.targets.length ? (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {targets.data.targets.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div>
                    <b>{p.name}</b>{p.sample && <span className="ml-2 rounded-full border border-line px-2 text-xs">{t("नमुना", "Sample")}</span>}
                    <p className="text-sm text-soft">{area(p)} · {t(...VERIFICATION[p.verification_status])} · <span className="tabular-nums">{p.phone}</span></p>
                  </div>
                  {!p.sample && (
                    <div className="flex gap-2">
                      <a href={`tel:${p.phone}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-field px-3 text-sm font-semibold text-accent hover:bg-press">
                        <Phone size={15} />{t("कल", "Call")}
                      </a>
                      <a href={`sms:${p.phone}?body=${encodeURIComponent(messageNe || `Suniyo app: ${installUrl}`)}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-field px-3 text-sm font-semibold text-accent hover:bg-press">
                        <MessageSquare size={15} />SMS
                      </a>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>{t("यो समूहमा कोही छैन।", "Nobody in this group.")}</Empty>}
        </Card>
      )}
    </div>
  );
}

export function CampaignDetail() {
  const { t, area } = useWords();
  const { id } = useParams();
  const { data, error } = useQuery({
    queryKey: ["campaign", id],
    queryFn: () => api.get<{ campaign: Campaign; recipients: CampaignRecipient[] }>(`/campaigns/${id}`),
  });
  if (error) return <Card><Problem error={error} /></Card>;
  if (!data) return <Wait />;
  const { campaign: c, recipients } = data;
  return (
    <div className="space-y-5">
      <Link to="/campaigns" className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-accent hover:underline"><ArrowLeft size={16} />{t("अभियानहरूमा फर्कनुहोस्", "Back to campaigns")}</Link>
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl">{c.title}</h1>
          <span className="text-sm text-soft tabular-nums">{dayClock(c.created_at)}{c.sent_by && ` · ${c.sent_by}`}</span>
        </div>
        <p className="mt-2">{c.message_ne}</p>
        {c.message_en && <p className="mt-1 text-sm text-soft">{c.message_en}</p>}
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <Segments label={t("लक्ष्य", "Audience")} value={c.audience} options={[{ value: c.audience, text: t(...AUDIENCE[c.audience]) }]} onChange={() => {}} />
        </div>
      </Card>
      <Card title={t(`सम्पर्क सूची (${recipients.length})`, `Recipients (${recipients.length})`)}>
        {recipients.length ? (
          <ul className="divide-y divide-line">
            {recipients.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div>
                  <b>{p.name}</b>{p.sample && <span className="ml-2 rounded-full border border-line px-2 text-xs">{t("नमुना", "Sample")}</span>}
                  <p className="text-sm text-soft">{area(p)} · <span className="tabular-nums">{p.phone}</span> · {t(...VERIFICATION[p.verification_status])}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {p.messages?.sms && <span className="text-soft">SMS: <b>{t(...(MESSAGE[p.messages.sms] ?? [p.messages.sms, p.messages.sms]))}</b></span>}
                  {p.messages?.call && <span className="text-soft">{t("फोन", "Call")}: <b>{t(...(MESSAGE[p.messages.call] ?? [p.messages.call, p.messages.call]))}</b></span>}
                  {!p.sample && <a href={`tel:${p.phone}`} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-line px-2.5 text-accent hover:bg-press"><Phone size={14} />{t("कल", "Call")}</a>}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>{t("कोही छैन।", "Nobody.")}</Empty>}
      </Card>
    </div>
  );
}
