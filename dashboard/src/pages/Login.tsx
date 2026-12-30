import { useQueryClient } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { Button, Field, LookButtons, Problem } from "../ui.tsx";
import { useWords } from "../words.tsx";

export function Login() {
  const { t } = useWords();
  const client = useQueryClient();
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post("/login", { email, password });
      await client.resetQueries({ queryKey: ["me"] });
    } catch (x) {
      setError(x); setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex justify-end gap-2"><LookButtons /></div>
        <form onSubmit={submit} className="glass space-y-4 rounded-[2rem] p-7">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="" className="size-14" />
            <div>
              <h1 className="text-2xl">सुनियो</h1>
              <p className="text-soft">{t("वडा र नगरपालिका ड्यासबोर्ड", "Ward & Municipality dashboard")}</p>
            </div>
          </div>
          <Field label={t("इमेल", "Email")}><input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={t("पासवर्ड", "Password")}><input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Problem error={error} />
          <Button type="submit" disabled={busy} className="w-full">{t("भित्र जानुहोस्", "Sign in")}</Button>
        </form>

        <div className="glass space-y-2 rounded-3xl p-4 text-sm">
          <Link to="/register-ward" className="flex min-h-11 items-center gap-3 rounded-2xl px-3 font-semibold hover:bg-press">
            <Building2 size={19} className="shrink-0 text-accent" />
            <span>{t("नयाँ वडा दर्ता गर्नुहोस्", "Register your ward")}</span>
          </Link>
          <p className="px-3 pb-1 text-soft">{t("नागरिकले सुनियो एपबाट खाता खोल्नुहोस्:", "Residents create their account in the Suniyo app:")} <a className="font-semibold text-accent" href="/get">{t("एप लिनुहोस्", "get the app")}</a></p>
        </div>
      </div>
    </main>
  );
}
