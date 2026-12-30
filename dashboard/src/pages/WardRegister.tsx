import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, publicApi, type PublicConfig } from "../api.ts";
import { Button, Field, Problem } from "../ui.tsx";
import { useWords } from "../words.tsx";

export function WardRegister() {
  const { t, lang, setLang } = useWords();
  const cfg = useQuery({ queryKey: ["public-config"], queryFn: () => publicApi.get<PublicConfig>("/config") });
  const [f, setF] = useState({
    ward_number: "",
    municipality: "",
    name_ne: "",
    name_en: "",
    office_address: "",
    phone: "",
    lat: "28.545",
    lng: "81.100",
    admin_name: "",
    email: "",
    admin_phone: "",
    password: "",
    confirm_password: "",
  });
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (cfg.data?.municipality && !f.municipality) {
      setF((old) => ({ ...old, municipality: cfg.data.municipality }));
    }
  }, [cfg.data?.municipality, f.municipality]);

  const submit = useMutation({
    mutationFn: () =>
      api.post<{ ok: true; status: string }>("/register", {
        ward_number: Number(f.ward_number),
        municipality: f.municipality.trim() || cfg.data?.municipality || "Municipality",
        name_ne: f.name_ne,
        name_en: f.name_en,
        office_address: f.office_address,
        phone: f.phone,
        lat: Number(f.lat),
        lng: Number(f.lng),
        admin_name: f.admin_name,
        email: f.email,
        admin_phone: f.admin_phone.trim() || undefined,
        password: f.password,
      }),
  });

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (f.password !== f.confirm_password) {
      setLocalError(t("दुईवटै पासवर्ड एउटै हुनुपर्छ।", "Both passwords must match."));
      return;
    }
    submit.mutate();
  }

  return (
    <main className="mx-auto min-h-dvh max-w-2xl p-4 py-8">
      <div className="mb-4 flex items-center justify-between">
        <Link to="/" className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 font-semibold text-accent hover:bg-press">
          <ArrowLeft size={18} />{t("लगइनमा फर्कनुहोस्", "Back to sign in")}
        </Link>
        <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-full px-3 font-medium text-accent hover:bg-press">
          {lang === "ne" ? "English" : "नेपाली"}
        </button>
      </div>

      {submit.isSuccess ? (
        <section className="glass space-y-4 rounded-[2rem] p-8 text-center">
          <CircleCheck size={52} className="mx-auto text-safe" />
          <h1 className="text-2xl">{t("वडा दर्ता अनुरोध पठाइयो", "Ward registration submitted")}</h1>
          <p className="text-soft">
            {t(
              "तपाईंको वडाको दर्ता नगरपालिकाको सुपर एडमिनबाट प्रमाणीकरणको लागि पठाइएको छ। स्वीकृत भएपछि तपाईंले यही इमेल र पासवर्डबाट ड्यासबोर्डमा लगइन गर्न सक्नुहुनेछ।",
              "Your ward registration has been sent to the municipality super admin for verification. Once approved, you can sign in using this email and password.",
            )}
          </p>
          <Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-full bg-fill-accent px-6 font-semibold text-white">
            {t("लगइन पानामा जानुहोस्", "Go to sign in")}
          </Link>
        </section>
      ) : (
        <form onSubmit={onSubmit} className="glass space-y-5 rounded-[2rem] p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-fill-accent text-white">
              <Building2 size={24} />
            </div>
            <div>
              <h1 className="text-2xl">{t("वडा कार्यालय दर्ता", "Ward office registration")}</h1>
              <p className="text-sm text-soft">{t("नगरपालिकाले जाँच गरेर स्वीकृत गरेपछि वडा ड्यासबोर्ड खुल्छ।", "Your ward dashboard activates after the municipality reviews and approves your request.")}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("वडा नम्बर", "Ward number")}>
              <input className="field" type="number" min={1} max={99} required value={f.ward_number} onChange={(e) => setF({ ...f, ward_number: e.target.value })} />
            </Field>
            <Field label={t("नगरपालिका / गाउँपालिका", "Municipality")}>
              <input className="field" required minLength={2} maxLength={120} value={f.municipality} onChange={(e) => setF({ ...f, municipality: e.target.value })} />
            </Field>
            <Field label={t("वडाको नाम (नेपाली)", "Ward name (Nepali)")}>
              <input className="field" required maxLength={120} placeholder="वडा नं. २, रामपुर" value={f.name_ne} onChange={(e) => setF({ ...f, name_ne: e.target.value })} />
            </Field>
            <Field label={t("वडाको नाम (English)", "Ward name (English)")}>
              <input className="field" required maxLength={120} placeholder="Ward No. 2, Rampur" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} />
            </Field>
            <Field label={t("कार्यालयको ठेगाना", "Office address")}>
              <input className="field" maxLength={200} value={f.office_address} onChange={(e) => setF({ ...f, office_address: e.target.value })} />
            </Field>
            <Field label={t("वडा कार्यालयको फोन", "Ward office phone")}>
              <input className="field" type="tel" required maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
            <Field label={t("अक्षांश (Latitude)", "Latitude")} hint="26–31">
              <input className="field" inputMode="decimal" required value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} />
            </Field>
            <Field label={t("देशान्तर (Longitude)", "Longitude")} hint="80–89">
              <input className="field" inputMode="decimal" required value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} />
            </Field>
          </div>

          <hr className="border-line" />
          <h2 className="text-lg">{t("वडा एडमिन खाता", "Ward admin account")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("जिम्मेवार व्यक्तिको नाम", "Admin / Chairperson name")}>
              <input className="field" required minLength={2} maxLength={120} value={f.admin_name} onChange={(e) => setF({ ...f, admin_name: e.target.value })} />
            </Field>
            <Field label={t("मोबाइल नम्बर (ऐच्छिक)", "Mobile number (optional)")}>
              <input className="field" type="tel" placeholder="98XXXXXXXX" value={f.admin_phone} onChange={(e) => setF({ ...f, admin_phone: e.target.value })} />
            </Field>
            <Field label={t("इमेल", "Email")}>
              <input className="field" type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            </Field>
            <div className="hidden sm:block" />
            <Field label={t("पासवर्ड (कम्तीमा 10 अक्षर)", "Password (10+ characters)")}>
              <input className="field" type="password" required minLength={10} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            </Field>
            <Field label={t("पासवर्ड फेरि लेख्नुहोस्", "Confirm password")}>
              <input className="field" type="password" required minLength={10} autoComplete="new-password" value={f.confirm_password} onChange={(e) => setF({ ...f, confirm_password: e.target.value })} />
            </Field>
          </div>

          {localError && <p role="alert" className="rounded-2xl bg-press px-3 py-2 font-medium text-danger">{localError}</p>}
          <Problem error={submit.error} />
          <div className="flex justify-end">
            <Button type="submit" disabled={submit.isPending} className="min-h-12 px-6">
              {submit.isPending ? t("पठाउँदै…", "Submitting…") : t("दर्ता अनुरोध पठाउनुहोस्", "Submit registration")}
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}
