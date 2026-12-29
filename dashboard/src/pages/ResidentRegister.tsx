import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Camera, CircleCheck, FileText, ShieldCheck, Smartphone, Trash2, Upload } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError, publicApi, type IdType, type PublicConfig, type Special } from "../api.ts";
import { prepareDocument, type PreparedDoc } from "../image.ts";
import { Button, Card, Field, Problem, Segments, Wait } from "../ui.tsx";
import { ID_TYPE, SPECIAL, useWords, wardLabel } from "../words.tsx";

function DocUploadBox({
  label,
  required,
  doc,
  onChange,
  onError,
}: {
  label: string;
  required?: boolean;
  doc: PreparedDoc | null;
  onChange: (d: PreparedDoc | null) => void;
  onError: (e: unknown) => void;
}) {
  const { t } = useWords();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (doc?.previewUrl) URL.revokeObjectURL(doc.previewUrl);
    };
  }, [doc?.previewUrl]);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await prepareDocument(file);
      onChange(prepared);
    } catch (err) {
      const code = err instanceof Error ? err.message : "BAD_DOCUMENT";
      onError(new ApiError(code, {}));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-field p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">{label}{required && <span className="text-danger"> *</span>}</span>
        {doc && (
          <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-danger hover:bg-press">
            <Trash2 size={14} />{t("हटाउनुहोस्", "Remove")}
          </button>
        )}
      </div>
      {doc ? (
        <div className="space-y-2">
          {doc.previewUrl ? (
            <img src={doc.previewUrl} alt={label} className="max-h-48 w-full rounded-xl object-contain bg-press" />
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-press p-3 text-sm">
              <FileText size={20} className="text-accent" />
              <span className="truncate">{doc.name}</span>
            </div>
          )}
          <p className="text-xs text-soft tabular-nums">{Math.max(1, Math.round(doc.sizeBytes / 1024))} KB</p>
        </div>
      ) : (
        <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-press/40 p-4 text-center hover:bg-press">
          <div className="flex items-center gap-2 text-accent"><Camera size={20} /><Upload size={18} /></div>
          <span className="text-sm font-medium">{busy ? t("तयार हुँदैछ…", "Preparing…") : t("फोटो खिच्नुहोस् वा फाइल छान्नुहोस्", "Take photo or choose file")}</span>
          <span className="text-xs text-soft">JPG, PNG, WebP, PDF · {t("अधिकतम 5 MB", "Max 5 MB")}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="sr-only" onChange={pick} />
        </label>
      )}
    </div>
  );
}

export function ResidentRegister() {
  const { t, lang, setLang, name } = useWords();
  const cfg = useQuery({ queryKey: ["public-config"], queryFn: () => publicApi.get<PublicConfig>("/config") });
  const [wardId, setWardId] = useState("");
  const [areaId, setAreaId] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [members, setMembers] = useState("4");
  const [special, setSpecial] = useState<Special[]>([]);
  const [addressNote, setAddressNote] = useState("");
  const [idType, setIdType] = useState<IdType>("citizenship");
  const [idNumber, setIdNumber] = useState("");
  const [front, setFront] = useState<PreparedDoc | null>(null);
  const [back, setBack] = useState<PreparedDoc | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const sendCode = useMutation({
    mutationFn: () => publicApi.post("/register/code", { phone }),
    onSuccess: () => { setCodeSent(true); setError(null); },
    onError: setError,
  });

  const submit = useMutation({
    mutationFn: () =>
      publicApi.post<{
        ok: true;
        person_id: string;
        link_code: string | null;
        app_url: string;
        ward: { ward_number: number | null; name_ne: string; name_en: string };
      }>("/register", {
        name: fullName,
        phone,
        code: codeSent ? code.trim() : undefined,
        ward_id: wardId,
        area_id: areaId || null,
        members: Number(members),
        special,
        language: lang,
        address_note: addressNote,
        id_type: idType,
        id_number: idNumber,
        consent: true,
        front: { mime: front!.mime, data: front!.data },
        back: back ? { mime: back.mime, data: back.data } : null,
      }),
    onError: setError,
  });

  if (cfg.isLoading) return <Wait />;
  const wards = cfg.data?.wards ?? [];
  const selectedWard = wards.find((w) => w.id === wardId);
  const needOtp = !!cfg.data?.verify_phone;
  const ready = wardId && fullName.trim().length >= 2 && phone.trim().length >= 10 && idNumber.trim().length >= 3 && !!front && consent && (!needOtp || (codeSent && code.trim().length === 6));

  return (
    <main className="mx-auto min-h-dvh max-w-2xl p-4 py-8">
      <div className="mb-4 flex items-center justify-between">
        <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 font-semibold text-accent hover:bg-press">
          <ArrowLeft size={18} />{t("फर्कनुहोस्", "Back")}
        </Link>
        <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-full px-3 font-medium text-accent hover:bg-press">
          {lang === "ne" ? "English" : "नेपाली"}
        </button>
      </div>

      {submit.data ? (
        <section className="glass space-y-5 rounded-[2rem] p-7 text-center">
          <CircleCheck size={54} className="mx-auto text-safe" />
          <h1 className="text-2xl">{t("दर्ता प्राप्त भयो — वडा जाँच बाँकी छ", "Registration received — pending ward verification")}</h1>
          <p className="text-soft">
            {t(
              `तपाईंको नागरिकता/NID विवरण ${wardLabel(submit.data.ward, lang)} मा पठाइएको छ। वडा कार्यालयले तपाईं यसै वडाको बासिन्दा हुनुहुन्छ कि हुनुहुन्न भनेर प्रमाणित गर्नेछ।`,
              `Your ID details have been sent to ${wardLabel(submit.data.ward, lang)}. The ward office will verify whether you reside in this ward.`,
            )}
          </p>

          {submit.data.link_code && (
            <div className="rounded-2xl border border-line bg-field p-4">
              <p className="text-sm font-semibold">{t("एप जोड्ने कोड (सुरक्षित राख्नुहोस्)", "App link code (save this code)")}</p>
              <p className="mt-1 text-3xl font-bold tracking-[0.2em] text-accent tabular-nums">{submit.data.link_code}</p>
              <p className="mt-1 text-xs text-soft">{t("मोबाइल एपमा दर्ता गर्दा यो कोड प्रयोग गरी आफ्नो प्रमाणित खाता जोड्न सक्नुहुन्छ।", "Use this code when registering in the mobile app to link your verified profile.")}</p>
            </div>
          )}

          <Card className="text-left">
            <div className="flex flex-wrap items-center gap-5">
              <QRCodeSVG value={submit.data.app_url} size={116} marginSize={2} className="rounded-2xl" />
              <div className="min-w-48 flex-1 space-y-2">
                <h2 className="flex items-center gap-2 text-lg"><Smartphone size={20} className="text-accent" />{t("अब सुनियो एप राख्नुहोस्", "Install the Suniyo app now")}</h2>
                <p className="text-sm text-soft">{t("बाढीको साइरन, सूचना र मद्दत माग सिधै मोबाइलमा पाउन एप इन्स्टल गर्नुहोस्।", "Install the app to receive instant flood sirens, alerts, and help requests on your phone.")}</p>
                <a href={submit.data.app_url} className="inline-flex min-h-10 items-center justify-center rounded-full bg-fill-accent px-5 font-semibold text-white">
                  {t("एप डाउनलोड गर्नुहोस्", "Download app")}
                </a>
              </div>
            </div>
          </Card>
        </section>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            setError(null);
            submit.mutate();
          }}
          className="glass space-y-5 rounded-[2rem] p-6 sm:p-8"
        >
          <div className="flex items-center gap-3">
            <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-fill-safe text-white">
              <ShieldCheck size={25} />
            </div>
            <div>
              <h1 className="text-2xl">{t("नागरिक दर्ता र वडा प्रमाणीकरण", "Citizen registration & verification")}</h1>
              <p className="text-sm text-soft">{t("नागरिकता वा राष्ट्रिय परिचयपत्र अपलोड गरी आफ्नो वडामा प्रमाणित हुनुहोस्।", "Upload your Citizenship or National ID (NID) so your ward can verify you.")}</p>
            </div>
          </div>

          {!wards.length ? (
            <p className="rounded-2xl bg-press p-4 text-warning">{t("अहिले कुनै स्वीकृत वडा उपलब्ध छैन।", "No approved wards are available yet.")}</p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("आफ्नो वडा छान्नुहोस्", "Choose your ward")}>
                  <select className="field" required value={wardId} onChange={(e) => { setWardId(e.target.value); setAreaId(""); }}>
                    <option value="">{t("— वडा छान्नुहोस् —", "— Select ward —")}</option>
                    {wards.map((w) => <option key={w.id} value={w.id}>{wardLabel(w, lang)}</option>)}
                  </select>
                </Field>
                <Field label={t("टोल / बस्ती", "Tole / Settlement")}>
                  <select className="field" value={areaId} disabled={!selectedWard?.areas.length} onChange={(e) => setAreaId(e.target.value)}>
                    <option value="">{selectedWard?.areas.length ? t("— टोल छान्नुहोस् —", "— Select tole —") : t("वडाले टोल मिलाउँछ", "Ward will assign")}</option>
                    {selectedWard?.areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
                  </select>
                </Field>
                <Field label={t("पूरा नाम", "Full name")}>
                  <input className="field" required minLength={2} maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </Field>
                <Field label={t("मोबाइल नम्बर", "Mobile number")}>
                  <div className="flex gap-2">
                    <input className="field" type="tel" required placeholder="98XXXXXXXX" disabled={codeSent} value={phone} onChange={(e) => setPhone(e.target.value)} />
                    {needOtp && !codeSent && (
                      <Button look="plain" disabled={sendCode.isPending || phone.replace(/\D/g, "").length < 10} onClick={() => sendCode.mutate()}>
                        {t("कोड", "Code")}
                      </Button>
                    )}
                  </div>
                </Field>
                {needOtp && codeSent && (
                  <Field label={t("SMS मा आएको 6 अंकको कोड", "6-digit SMS code")}>
                    <input className="field" inputMode="numeric" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} />
                  </Field>
                )}
                <Field label={t("परिवार संख्या", "Family members")}>
                  <input className="field" type="number" min={1} max={50} required value={members} onChange={(e) => setMembers(e.target.value)} />
                </Field>
                <Field label={t("ठेगाना / नजिकको चिनारी", "Address / Landmark")}>
                  <input className="field" maxLength={200} value={addressNote} onChange={(e) => setAddressNote(e.target.value)} />
                </Field>
              </div>

              <fieldset>
                <legend className="mb-1.5 text-sm font-semibold">{t("घरमा को छन्?", "Anyone needing extra help?")}</legend>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(SPECIAL) as Special[]).map((s) => (
                    <label key={s} className="flex min-h-10 cursor-pointer items-center rounded-full border border-line bg-field px-3.5 text-sm has-checked:bg-fill-accent has-checked:text-white">
                      <input type="checkbox" className="sr-only" checked={special.includes(s)} onChange={(e) => setSpecial(e.target.checked ? [...special, s] : special.filter((x) => x !== s))} />
                      {t(...SPECIAL[s])}
                    </label>
                  ))}
                </div>
              </fieldset>

              <hr className="border-line" />
              <div className="space-y-4">
                <h2 className="text-lg">{t("पहिचान कागजात", "Identity document")}</h2>
                <div>
                  <Segments
                    label={t("कागजातको प्रकार", "Document type")}
                    value={idType}
                    onChange={setIdType}
                    options={[
                      { value: "citizenship", text: t(...ID_TYPE.citizenship) },
                      { value: "nid", text: t(...ID_TYPE.nid) },
                    ]}
                  />
                </div>
                <Field label={idType === "citizenship" ? t("नागरिकता नम्बर", "Citizenship number") : t("राष्ट्रिय परिचयपत्र (NID) नम्बर", "NID number")}>
                  <input className="field" required minLength={3} maxLength={50} value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <DocUploadBox label={t("अगाडिको भाग (Front)", "Front side")} required doc={front} onChange={setFront} onError={setError} />
                  <DocUploadBox
                    label={idType === "citizenship" ? t("पछाडिको भाग (Back · सिफारिस)", "Back side (recommended)") : t("पछाडिको भाग (Back · ऐच्छिक)", "Back side (optional)")}
                    doc={back}
                    onChange={setBack}
                    onError={setError}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-field p-3.5 text-sm">
                <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[#0a62ab]" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                <span>
                  {t(
                    "मेरो नागरिकता/NID को प्रतिलिपि मैले छानेको वडा कार्यालयले बाढी सूचना र मद्दत सेवाको लागि बासिन्दा प्रमाणीकरण गर्न मात्र हेर्नेछ भन्ने कुरामा म सहमत छु।",
                    "I agree that my selected ward office may view this document copy solely to verify my residence for flood alerts and relief services.",
                  )}
                </span>
              </label>

              <Problem error={error} />
              <div className="flex justify-end">
                <Button type="submit" disabled={!ready || submit.isPending} className="min-h-12 px-6">
                  {submit.isPending ? t("पठाउँदै…", "Submitting…") : t("प्रमाणीकरणको लागि पठाउनुहोस्", "Submit for verification")}
                </Button>
              </div>
            </>
          )}
        </form>
      )}
    </main>
  );
}

// Opened from the Flutter app via a short-lived single-person token so residents can use the phone camera natively.
export function VerifyIdPage() {
  const { t, lang, setLang } = useWords();
  const token = useSearchParams()[0].get("token") ?? "";
  const info = useQuery({
    queryKey: ["verify-link", token],
    enabled: !!token,
    retry: false,
    queryFn: () =>
      publicApi.get<{
        name: string; phone: string; address_note: string; id_type: IdType | null;
        ward_number: number | null; ward_ne: string; ward_en: string;
        area_ne: string | null; area_en: string | null;
      }>(`/verify-id/${encodeURIComponent(token)}`),
  });
  const [idType, setIdType] = useState<IdType>("citizenship");
  const [idNumber, setIdNumber] = useState("");
  const [addressNote, setAddressNote] = useState("");
  const [front, setFront] = useState<PreparedDoc | null>(null);
  const [back, setBack] = useState<PreparedDoc | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (info.data?.id_type) setIdType(info.data.id_type);
    if (info.data?.address_note) setAddressNote(info.data.address_note);
  }, [info.data?.id_type, info.data?.address_note]);

  const submit = useMutation({
    mutationFn: () =>
      publicApi.post(`/verify-id/${encodeURIComponent(token)}`, {
        id_type: idType,
        id_number: idNumber,
        address_note: addressNote,
        consent: true,
        front: { mime: front!.mime, data: front!.data },
        back: back ? { mime: back.mime, data: back.data } : null,
      }),
    onError: setError,
  });

  if (!token || info.error) {
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <Card className="max-w-sm text-center">
          <Problem error={info.error ?? new ApiError("LINK_EXPIRED", {})} />
          <p className="mt-3 text-sm text-soft">{t("कृपया सुनियो एपबाट फेरि “परिचय प्रमाणित गर्नुहोस्” थिच्नुहोस्।", "Please open the Suniyo app and tap “Verify identity” again.")}</p>
        </Card>
      </main>
    );
  }
  if (!info.data) return <Wait />;
  const ready = idNumber.trim().length >= 3 && !!front && consent;

  return (
    <main className="mx-auto min-h-dvh max-w-lg p-4 py-8">
      <div className="mb-3 flex justify-end">
        <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-full px-3 font-medium text-accent hover:bg-press">
          {lang === "ne" ? "English" : "नेपाली"}
        </button>
      </div>
      {submit.isSuccess ? (
        <section className="glass space-y-4 rounded-[2rem] p-8 text-center">
          <CircleCheck size={52} className="mx-auto text-safe" />
          <h1 className="text-2xl">{t("कागजात पठाइयो", "Documents submitted")}</h1>
          <p className="text-soft">{t("तपाईंको वडाले जाँच गरेपछि एपमा प्रमाणित चिन्ह देखिनेछ। अब तपाईं एपमा फर्कन सक्नुहुन्छ।", "Once your ward reviews it, your verified badge will appear in the app. You can return to the app now.")}</p>
        </section>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (ready) { setError(null); submit.mutate(); } }} className="glass space-y-4 rounded-[2rem] p-6">
          <h1 className="text-xl">{t("नागरिकता / NID अपलोड", "Upload Citizenship / NID")}</h1>
          <p className="text-sm text-soft">
            <b>{info.data.name}</b> ({info.data.phone}) · {wardLabel({ ward_number: info.data.ward_number, name_ne: info.data.ward_ne, name_en: info.data.ward_en }, lang)}
          </p>
          <Segments
            label={t("कागजातको प्रकार", "Document type")}
            value={idType}
            onChange={setIdType}
            options={[{ value: "citizenship", text: t(...ID_TYPE.citizenship) }, { value: "nid", text: t(...ID_TYPE.nid) }]}
          />
          <Field label={idType === "citizenship" ? t("नागरिकता नम्बर", "Citizenship number") : t("NID नम्बर", "NID number")}>
            <input className="field" required minLength={3} maxLength={50} value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
          </Field>
          <Field label={t("ठेगाना / घरको चिनारी", "Address / Landmark")}>
            <input className="field" maxLength={200} value={addressNote} onChange={(e) => setAddressNote(e.target.value)} />
          </Field>
          <DocUploadBox label={t("अगाडिको भाग (Front)", "Front side")} required doc={front} onChange={setFront} onError={setError} />
          <DocUploadBox label={t("पछाडिको भाग (Back)", "Back side")} doc={back} onChange={setBack} onError={setError} />
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-field p-3 text-sm">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[#0a62ab]" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
            <span>{t("वडा कार्यालयले बासिन्दा प्रमाणीकरणको लागि मात्र यो कागजात हेर्नेछ भन्ने कुरामा सहमत छु।", "I agree my ward office may review this solely to verify residence.")}</span>
          </label>
          <Problem error={error} />
          <Button type="submit" disabled={!ready || submit.isPending} className="min-h-12 w-full">
            {submit.isPending ? t("अपलोड हुँदैछ…", "Uploading…") : t("पठाउनुहोस्", "Submit")}
          </Button>
        </form>
      )}
    </main>
  );
}
