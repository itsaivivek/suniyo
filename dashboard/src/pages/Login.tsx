import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { Button, Field, Problem } from "../ui.tsx";
import { useWords } from "../words.tsx";

export function Login() {
  const { t, lang, setLang } = useWords();
  const client = useQueryClient();
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await api.post("/login", { email, password }); await client.resetQueries({ queryKey: ["me"] }); } catch (x) { setError(x); setBusy(false); }
  }
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form onSubmit={submit} className="glass w-full max-w-sm space-y-4 rounded-[2rem] p-7">
        <div className="flex items-center gap-3"><img src="/icon.svg" alt="" className="size-14" /><div><h1 className="text-2xl">सुनियो</h1><p className="text-soft">{t("वडाको ड्यासबोर्ड", "Ward dashboard")}</p></div></div>
        <Field label={t("इमेल", "Email")}><input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label={t("पासवर्ड", "Password")}><input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Problem error={error} />
        <Button type="submit" disabled={busy} className="w-full">{t("भित्र जानुहोस्", "Sign in")}</Button>
        <button type="button" onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="block w-full py-1 text-center font-medium text-accent">{lang === "ne" ? "English" : "नेपाली"}</button>
      </form>
    </main>
  );
}
