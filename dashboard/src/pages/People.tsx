import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, KeyRound, MessageSquare, Phone, RotateCw, ShieldCheck, Smartphone, Trash2, Upload, UserPlus, XCircle } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, type Area, type Person, type Special, type VerificationStatus } from "../api.ts";
import { Button, Card, Empty, Field, Problem, Segments, Sheet, useMe, Wait } from "../ui.tsx";
import { ID_TYPE, SPECIAL, useWords, VERIFICATION } from "../words.tsx";

const VERIFY_BADGE: Record<VerificationStatus, string> = {
  verified: "bg-fill-safe text-white",
  pending: "bg-fill-warning text-white",
  rejected: "bg-fill-danger text-white",
  unverified: "bg-press text-soft",
};

export function People() {
  const { t, name, area } = useWords();
  const me = useMe();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const app = (params.get("app") as "yes" | "no" | null) ?? "all";
  const verification = (params.get("verification") as VerificationStatus | null) ?? "all";
  const [q, setQ] = useState(""), [where, setWhere] = useState("");
  const [adding, setAdding] = useState<"one" | "list" | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [reviewing, setReviewing] = useState<Person | null>(null);
  const [smsTarget, setSmsTarget] = useState<Person | null>(null);

  const query = new URLSearchParams({
    q,
    ...(where ? { area: where } : {}),
    ...(app !== "all" ? { app } : {}),
    ...(verification !== "all" ? { verification } : {}),
  }).toString();
  const { data } = useQuery({ queryKey: ["people", query], queryFn: () => api.get<{ people: Person[] }>(`/people?${query}`), placeholderData: (old) => old });
  const remove = useMutation({
    mutationFn: (id: string) => api.remove(`/people/${id}`),
    onSuccess: async () => { setRemoving(null); await client.invalidateQueries({ queryKey: ["people"] }); await client.invalidateQueries({ queryKey: ["overview"] }); },
  });

  if (!data || !me.data) return <Wait />;
  const admin = me.data.me.role === "admin";
  const updateParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === "all" || !v) next.delete(k);
      else next.set(k, v);
    }
    setParams(next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className="text-2xl">{t("मानिस र प्रमाणीकरण", "People & verification")}</h1>
        <div className="flex flex-wrap gap-2">
          <Link to="/campaigns" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-field px-4 text-sm font-semibold hover:bg-press">
            <MessageSquare size={16} />{t("एप अभियान", "Campaign")}
          </Link>
          <Button look="plain" onClick={() => setAdding("list")}><Upload size={17} />{t("सूची हाल्नुहोस्", "Add a list")}</Button>
          <Button onClick={() => setAdding("one")}><UserPlus size={17} />{t("घर थप्नुहोस्", "Add a home")}</Button>
        </div>
      </div>

      <AppCode />

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input className="field max-w-64" type="search" placeholder={t("नाम, नम्बर वा नागरिकता/NID", "Name, number or ID no.")} aria-label={t("खोज्नुहोस्", "Search")} value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="field max-w-48" aria-label={t("टोल", "Tole")} value={where} onChange={(e) => setWhere(e.target.value)}>
            <option value="">{t("सबै टोल", "All toles")}</option>
            {me.data.areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </select>
          <Segments
            label={t("एप", "App")}
            value={app}
            onChange={(v) => updateParams({ app: v })}
            options={[
              { value: "all", text: t("सबै", "All") },
              { value: "yes", text: t("एप भएका", "With app") },
              { value: "no", text: t("एप नभएका", "Without app") },
            ]}
          />
          <Segments
            label={t("प्रमाणीकरण", "Verification")}
            value={verification}
            onChange={(v) => updateParams({ verification: v })}
            options={[
              { value: "all", text: t("सबै स्थिति", "All status") },
              { value: "pending", text: t("जाँच बाँकी", "Pending ID") },
              { value: "verified", text: t("प्रमाणित", "Verified") },
              { value: "unverified", text: t("अप्रमाणित", "Unverified") },
              { value: "rejected", text: t("अस्वीकृत", "Rejected") },
            ]}
          />
        </div>

        {data.people.length ? (
          <ul className="divide-y divide-line">
            {data.people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-52 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{p.name}</b>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${VERIFY_BADGE[p.verification_status]}`}>
                      {p.verification_status === "verified" && <ShieldCheck size={12} />}
                      {t(...VERIFICATION[p.verification_status])}
                    </span>
                    {p.sample && <span className="rounded-full border border-line px-2 text-xs">{t("नमुना", "Sample")}</span>}
                  </div>
                  <p className="text-sm text-soft">
                    {area(p)}, {t(`${p.members} जना`, `${p.members} people`)}
                    {p.id_type && <> · {t(...ID_TYPE[p.id_type])}{p.id_number ? `: ${p.id_number}` : ""}</>}
                    {p.special.length > 0 && `. ${p.special.map((s) => t(...SPECIAL[s])).join(", ")}`}
                  </p>
                  {p.verification_note && p.verification_status === "rejected" && <p className="text-xs text-danger">{p.verification_note}</p>}
                </div>

                <span className="tabular-nums text-sm">
                  {p.phone}
                  {!p.phone_verified && p.with_app && <span className="block text-xs text-warning">{t("नम्बर प्रमाणित छैन", "Number not verified")}</span>}
                </span>

                <span className={`inline-flex w-28 items-center gap-1.5 text-sm font-medium ${p.with_app ? "text-safe" : "text-soft"}`}>
                  {p.with_app ? <><Smartphone size={16} />{t("एप छ", "Has app")}</> : t("SMS / फोन", "SMS / call")}
                </span>

                <div className="flex items-center gap-1.5">
                  <Button look={p.verification_status === "pending" ? "main" : "plain"} className="min-h-9 px-3 text-sm" onClick={() => setReviewing(p)}>
                    {p.verification_status === "pending" ? t("जाँच्नुहोस्", "Review ID") : t("विवरण", "Verify")}
                  </Button>
                  {!p.sample && (
                    <>
                      <a href={`tel:${p.phone}`} aria-label={`${t("कल", "Call")}: ${p.name}`} className="grid size-9 place-items-center rounded-full border border-line text-accent hover:bg-press">
                        <Phone size={16} />
                      </a>
                      <button type="button" aria-label={`SMS: ${p.name}`} onClick={() => setSmsTarget(p)} className="grid size-9 place-items-center rounded-full border border-line text-accent hover:bg-press">
                        <MessageSquare size={16} />
                      </button>
                    </>
                  )}
                  {admin && (
                    <button type="button" aria-label={`${t("हटाउनुहोस्", "Remove")}: ${p.name}`} onClick={() => setRemoving(p)} className="grid size-9 place-items-center rounded-full text-soft hover:bg-press hover:text-danger">
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>{t("कोही भेटिएन।", "Nobody found.")}</Empty>}
      </Card>

      {adding === "one" && <AddOne areas={me.data.areas} onClose={() => setAdding(null)} />}
      {adding === "list" && <AddList areas={me.data.areas} onClose={() => setAdding(null)} />}
      {reviewing && <VerifySheet person={reviewing} areas={me.data.areas} onClose={() => setReviewing(null)} />}
      {smsTarget && <DirectSmsSheet person={smsTarget} connected={me.data.connected.sms} installUrl={`${me.data.public_url}/get`} onClose={() => setSmsTarget(null)} />}
      {removing && (
        <Sheet title={t(`${removing.name} लाई हटाउने?`, `Remove ${removing.name}?`)} onClose={() => setRemoving(null)}>
          <p>{t("यो घरको विवरण, कागजात र मद्दत मागहरू सधैँका लागि मेटिन्छन्।", "This home's details, ID documents and help requests are deleted for good.")}</p>
          <Problem error={remove.error} />
          <div className="mt-5 flex justify-end gap-3">
            <Button look="plain" onClick={() => setRemoving(null)}>{t("नहटाउनुहोस्", "Keep")}</Button>
            <Button look="danger" disabled={remove.isPending} onClick={() => remove.mutate(removing.id)}>{t("हटाउनुहोस्", "Remove")}</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function DocPreview({ personId, side, label }: { personId: string; side: "front" | "back"; label: string }) {
  const { t } = useWords();
  const [url, setUrl] = useState<string | null>(null);
  const [mime, setMime] = useState<string>("");
  const [rotation, setRotation] = useState(0);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let active = true;
    let made = "";
    fetch(`/api/ward/people/${personId}/documents/${side}`)
      .then((res) => {
        if (!res.ok) throw new Error("fail");
        setMime(res.headers.get("content-type") ?? "");
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => { if (active) setErr(true); });
    return () => {
      active = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [personId, side]);

  return (
    <div className="rounded-2xl border border-line bg-field p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm">
        <b>{label}</b>
        <div className="flex items-center gap-1">
          {url && !mime.includes("pdf") && (
            <button type="button" onClick={() => setRotation((r) => (r + 90) % 360)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs hover:bg-press">
              <RotateCw size={13} />{t("घुमाउनुहोस्", "Rotate")}
            </button>
          )}
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="rounded-full px-2 py-1 text-xs font-semibold text-accent hover:bg-press">
              {t("ठूलो हेर्नुहोस्", "Open")}
            </a>
          )}
        </div>
      </div>
      {err ? <p className="py-6 text-center text-sm text-soft">{t("कागजात लोड भएन।", "Could not load document.")}</p>
        : !url ? <p className="py-6 text-center text-sm text-soft">{t("खुल्दैछ…", "Loading…")}</p>
        : mime.includes("pdf") ? (
          <a href={url} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-press py-8 font-semibold text-accent">
            <FileText size={22} />{t("PDF कागजात खोल्नुहोस्", "Open PDF document")}
          </a>
        ) : (
          <div className="overflow-hidden rounded-xl bg-press">
            <img src={url} alt={label} className="max-h-72 w-full object-contain transition-transform" style={{ transform: `rotate(${rotation}deg)` }} />
          </div>
        )}
    </div>
  );
}

function VerifySheet({ person, areas, onClose }: { person: Person; areas: Area[]; onClose: () => void }) {
  const { t, name } = useWords();
  const client = useQueryClient();
  const [note, setNote] = useState(person.verification_note ?? "");
  const [areaId, setAreaId] = useState(person.area_id ?? "");
  const [deleteDocs, setDeleteDocs] = useState(false);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  const reasons = [
    t("यो वडाको बासिन्दा होइन", "Not a resident of this ward"),
    t("फोटो धमिलो छ, फेरि अपलोड गर्नुहोस्", "Photo is blurry, please re-upload"),
    t("कागजात नम्बर मिलेन", "Document number does not match"),
    t("अधुरो कागजात", "Incomplete document"),
  ];

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ["people"] });
    await client.invalidateQueries({ queryKey: ["overview"] });
    await client.invalidateQueries({ queryKey: ["campaigns"] });
  };
  const decide = useMutation({
    mutationFn: (action: "verify" | "reject") =>
      api.post(`/people/${person.id}/verify`, {
        action, note, area_id: areaId || null, delete_documents: deleteDocs,
      }),
    onSuccess: async () => { await refresh(); onClose(); },
  });
  const purge = useMutation({
    mutationFn: () => api.remove(`/people/${person.id}/documents`),
    onSuccess: async () => { await refresh(); onClose(); },
  });
  const issueCode = useMutation({
    mutationFn: () => api.post<{ link_code: string }>(`/people/${person.id}/link-code`),
    onSuccess: (r) => setIssuedCode(r.link_code),
  });

  return (
    <Sheet wide title={t(`${person.name} — वडा प्रमाणीकरण`, `${person.name} — Resident verification`)} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {person.has_photo && <img src={`/api/ward/people/${person.id}/photo`} alt="" className="size-16 rounded-full object-cover" />}
          <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${VERIFY_BADGE[person.verification_status]}`}>{t(...VERIFICATION[person.verification_status])}</span>
          <span className="text-sm text-soft">{person.with_app ? t("एप इन्स्टल छ", "App installed") : t("एप छैन", "No app yet")}</span>
          <span className="text-sm text-soft tabular-nums">{person.phone}</span>
        </div>

        <dl className="grid gap-3 rounded-2xl border border-line bg-field p-3.5 text-sm sm:grid-cols-2">
          <div><dt className="text-soft">{t("कागजात", "Document")}</dt><dd className="font-semibold">{person.id_type ? `${t(...ID_TYPE[person.id_type])} (${person.id_number ?? "–"})` : t("अपलोड गरिएको छैन", "Not uploaded")}</dd></div>
          {person.email && <div><dt className="text-soft">{t("इमेल", "Email")}</dt><dd className="font-semibold">{person.email}</dd></div>}
          <div className="sm:col-span-2"><dt className="text-soft">{t("घरमा", "At home")}</dt><dd className="font-semibold">{t(`${person.members} जना`, `${person.members} people`)}{person.household.length > 0 && `: ${person.household.map((h) => [h.name, h.age !== null && t(`${h.age} वर्ष`, `${h.age} years`), ...h.special.map((x) => t(...SPECIAL[x]))].filter(Boolean).join(", ")).join("; ")}`}</dd></div>
          <div><dt className="text-soft">{t("ठेगाना / चिनारी", "Address / Landmark")}</dt><dd className="font-semibold">{[person.tole, person.address_note].filter(Boolean).join(", ") || "–"}</dd></div>
        </dl>

        {(person.has_front_doc || person.has_back_doc) ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {person.has_front_doc && <DocPreview personId={person.id} side="front" label={t("अगाडिको भाग (Front)", "Front side")} />}
            {person.has_back_doc && <DocPreview personId={person.id} side="back" label={t("पछाडिको भाग (Back)", "Back side")} />}
          </div>
        ) : (
          <p className="rounded-2xl bg-press px-4 py-3 text-sm text-soft">{t("नागरिकता वा NID को प्रतिलिपि यहाँ छैन।", "No Citizenship or NID copy is stored.")}</p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("टोल मिलाउनुहोस्", "Assign tole")}>
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">{t("— टोल छैन —", "— No tole —")}</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
            </select>
          </Field>
          <div className="flex flex-col justify-end gap-1">
            {(
              <Button look="plain" className="min-h-10" disabled={issueCode.isPending} onClick={() => issueCode.mutate()}>
                <KeyRound size={16} />{t("एपको कोड दिनुहोस् (पासवर्ड बिर्से)", "Give an app code (forgotten password)")}
              </Button>
            )}
            {issuedCode && <span className="text-sm font-semibold text-accent tabular-nums">{t("कोड", "Code")}: {issuedCode}</span>}
          </div>
        </div>

        <Field label={t("टिप्पणी (अस्वीकृत गर्दा कारण)", "Note (reason if rejecting)")}>
          <textarea className="field" rows={2} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {reasons.map((r) => (
            <button key={r} type="button" onClick={() => setNote(r)} className="rounded-full border border-line bg-field px-2.5 py-1 text-xs hover:bg-press">
              {r}
            </button>
          ))}
        </div>

        {(person.has_front_doc || person.has_back_doc) && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-soft">
            <input type="checkbox" className="size-4 accent-[#0a62ab]" checked={deleteDocs} onChange={(e) => setDeleteDocs(e.target.checked)} />
            {t("निर्णय पछि कागजातको फोटो मेटाउनुहोस् (गोपनीयता सुरक्षा)", "Delete ID image copy after decision (privacy)")}
          </label>
        )}

        <Problem error={decide.error ?? purge.error ?? issueCode.error} />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {(person.has_front_doc || person.has_back_doc) && (
            <Button look="quiet" className="mr-auto text-danger" disabled={purge.isPending} onClick={() => purge.mutate()}>
              <Trash2 size={15} />{t("फोटो मात्र मेटाउनुहोस्", "Delete ID copy")}
            </Button>
          )}
          <Button look="danger" disabled={decide.isPending} onClick={() => decide.mutate("reject")}>
            <XCircle size={17} />{t("अस्वीकृत (वडा बाहिर)", "Reject")}
          </Button>
          <Button look="safe" disabled={decide.isPending} onClick={() => decide.mutate("verify")}>
            <CheckCircle2 size={17} />{t("प्रमाणित (यसै वडाको)", "Verify resident")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function DirectSmsSheet({ person, connected, installUrl, onClose }: { person: Person; connected: boolean; installUrl: string; onClose: () => void }) {
  const { t } = useWords();
  const [text, setText] = useState(t(`बाढीको तुरुन्त सूचना पाउन सुनियो एप राख्नुहोस्: ${installUrl}`, `Install the Suniyo flood alert app: ${installUrl}`));
  const send = useMutation({ mutationFn: () => api.post(`/people/${person.id}/sms`, { text }) });
  return (
    <Sheet title={`SMS: ${person.name}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-soft tabular-nums">{person.phone}</p>
        <Field label={t("सन्देश", "Message")}>
          <textarea className="field" rows={3} maxLength={460} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {!connected && <p className="text-sm text-warning">{t("सर्भर SMS जोडिएको छैन। तलको बटनबाट आफ्नै फोनमा SMS खोल्नुहोस्।", "Server SMS is not connected. Open SMS on your phone below.")}</p>}
        <Problem error={send.error} />
        {send.isSuccess && <p role="status" className="font-semibold text-safe">{t("पठाइयो।", "Sent.")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <a href={`sms:${person.phone}?body=${encodeURIComponent(text)}`} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-field px-4 font-semibold text-accent hover:bg-press">
            <MessageSquare size={16} />{t("फोनको SMS खोल्नुहोस्", "Open phone SMS")}
          </a>
          <Button disabled={!connected || text.trim().length < 3 || send.isPending} onClick={() => send.mutate()}>
            {t("सर्भरबाट पठाउनुहोस्", "Send via server")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function AppCode() {
  const { t } = useWords();
  const me = useMe();
  if (!me.data) return null;
  const link = `${me.data.public_url}/get`;
  return (
    <Card>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-wrap items-center gap-4">
          <QRCodeSVG value={link} size={108} marginSize={2} className="rounded-2xl" title={t("एप डाउनलोड कोड", "App download code")} />
          <div className="min-w-44 flex-1">
            <h2 className="text-base font-bold">{t("एप डाउनलोड QR", "App download QR")}</h2>
            <p className="text-sm text-soft">{t("Android फोनमा एप इन्स्टल गर्न स्क्यान गर्नुहोस्।", "Scan to install the Android app.")}</p>
            <a className="break-all text-sm text-accent" href={link} target="_blank" rel="noreferrer">{link}</a>
            {!me.data.app_ready && <p className="text-xs font-medium text-warning">{t("एपको फाइल अझै राखिएको छैन।", "The app file is not there yet.")}</p>}
          </div>
        </div>
        <p className="self-center md:border-l md:border-line md:pl-5">{t("नागरिकले एपमै खाता खोल्छन् र नागरिकता वा NID को फोटो पठाउँछन्। यहाँ जाँचेर प्रमाणित गर्नुहोस्।", "Residents create their account and send a photo of their citizenship or NID in the app. Check it here.")}</p>
      </div>
    </Card>
  );
}

function AddOne({ areas, onClose }: { areas: Area[]; onClose: () => void }) {
  const { t, name } = useWords();
  const [f, setF] = useState({ name: "", phone: "", area_id: areas[0]?.id ?? "", members: "4" }), [special, setSpecial] = useState<Special[]>([]);
  const [verified, setVerified] = useState(true);
  const save = useMutation({
    mutationFn: () => api.post<{ added: number }>("/people", {
      people: [{ ...f, area_id: f.area_id || null, members: Number(f.members), special, verification_status: verified ? "verified" : "unverified" }],
    }),
    onSuccess: (r) => { if (r.added) onClose(); },
  });
  return (
    <Sheet title={t("घर थप्नुहोस्", "Add a home")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-soft">{t("स्मार्टफोन नभएका घरलाई SMS वा फोनबाट खबर जान्छ।", "Homes without a smartphone are reached by SMS or a call.")}</p>
        <Field label={t("घरमूलीको नाम", "Name")}><input className="field" required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t("मोबाइल नम्बर", "Mobile number")}><input className="field" type="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("टोल", "Tole")}><select className="field" value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}>{areas.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}</select></Field>
          <Field label={t("परिवार संख्या", "Family members")}><input className="field" type="number" min={1} max={50} required value={f.members} onChange={(e) => setF({ ...f, members: e.target.value })} /></Field>
        </div>
        <fieldset><legend className="mb-1 text-sm font-semibold">{t("घरमा को छन्?", "Who is at home?")}</legend><div className="flex flex-wrap gap-2">{(Object.keys(SPECIAL) as Special[]).map((s) => <label key={s} className="flex min-h-10 cursor-pointer items-center rounded-full border border-line bg-field px-3.5 has-checked:bg-fill-accent has-checked:text-white"><input type="checkbox" className="sr-only" checked={special.includes(s)} onChange={(e) => setSpecial(e.target.checked ? [...special, s] : special.filter((x) => x !== s))} />{t(...SPECIAL[s])}</label>)}</div></fieldset>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[#0a62ab]" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          {t("यसै वडाको बासिन्दाको रूपमा प्रमाणित मान्नुहोस्", "Mark as verified ward resident")}
        </label>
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
