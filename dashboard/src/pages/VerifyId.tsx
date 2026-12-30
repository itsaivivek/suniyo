// Opened by the older app (1.2.0) to send a photo of the ID. The new app does this itself.
import { useMutation, useQuery } from "@tanstack/react-query";
import { Camera, CircleCheck, FileText, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ApiError, publicApi, type IdType } from "../api.ts";
import { prepareDocument, type PreparedDoc } from "../image.ts";
import { Button, Card, Field, Problem, Segments, Wait } from "../ui.tsx";
import { ID_TYPE, useWords, wardLabel } from "../words.tsx";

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
