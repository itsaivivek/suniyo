import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleDashed, Power, ShieldAlert, Smartphone } from "lucide-react";
import { useState } from "react";
import { api, type Me, type SmsGateway, type SmsSettings } from "../api.ts";
import { Button, Card, Field, Problem, Sheet } from "../ui.tsx";
import { dayClock, useWords } from "../words.tsx";

/** How news reaches people: the app itself, SMS forwarding kill-switch, and Firebase if somebody wants it. */
export function Channels({ me }: { me: Me }) {
  const { t } = useWords();
  const client = useQueryClient();
  const [phone, setPhone] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const smsState = useQuery({
    queryKey: ["sms-settings"],
    queryFn: () => api.get<SmsSettings & { smsEnabled: boolean }>("/sms-settings"),
    initialData: { smsEnabled: me.sms_settings.enabled, ...me.sms_settings },
  });
  const sms = smsState.data;
  const canToggle = me.me.role !== "officer";
  const toggle = useMutation({
    mutationFn: (payload: { enabled: boolean; confirm?: string }) =>
      api.put<SmsSettings & { ok: true; smsEnabled: boolean }>("/sms-settings", payload),
    onSuccess: () => {
      setConfirmOpen(false);
      setConfirmText("");
      void client.invalidateQueries({ queryKey: ["sms-settings"] });
      void client.invalidateQueries({ queryKey: ["me"] });
      void client.invalidateQueries({ queryKey: ["sms-gateway"] });
    },
  });
  const test = useMutation({ mutationFn: () => api.post<{ ok: true; result: "sent" | "handed" }>("/test-sms", { phone }) });

  const handleSwitchClick = () => {
    if (!canToggle || toggle.isPending) return;
    if (sms.enabled) {
      // One-click immediate shutoff to stop mobile balance drain right away.
      toggle.mutate({ enabled: false });
    } else {
      setConfirmText("");
      toggle.reset();
      setConfirmOpen(true);
    }
  };

  const rows = [
    { on: true, name: t("एप सूचना", "App alerts"), text: t("चलिरहेको छ। फोनले यो सर्भरसँग आफैँ सम्पर्क राख्छ।", "Working. Phones keep their own connection to this server.") },
    {
      on: sms.active,
      name: "SMS",
      text: sms.active
        ? t("सक्रिय छ र फर्वार्डिङ खुला छ।", "Connected and forwarding is ON.")
        : sms.configured && !sms.enabled
          ? t("ब्यालेन्स जोगाउन बन्द गरिएको छ।", "Paused by kill-switch to protect mobile balance.")
          : t("जोडिएको छैन। फोनमा textbee एप राखेर यसको key सर्भरको TEXTBEE_API_KEY मा हाल्नुहोस्।", "Not connected. Put the textbee app on a phone and its key into TEXTBEE_API_KEY on the server."),
    },
    ...(me.connected.call ? [{ on: true, name: t("फोन कल", "Phone calls"), text: t("जोडिएको छ", "Connected") }] : []),
    { on: me.connected.push, name: "Firebase", text: me.connected.push ? t("जोडिएको छ", "Connected") : t("नभए पनि हुन्छ। जोडे ब्याट्री बचत भएको फोनमा छिटो पुग्छ।", "Not needed. With it, alerts reach phones in battery saving faster.") },
  ];

  const yesMatches = confirmText.trim().toUpperCase() === "YES";

  return (
    <Card title={t("खबर पुर्‍याउने बाटो", "Ways to reach people")}>
      {/* SMS Forwarding Kill-Switch */}
      <div className={`mb-5 rounded-2xl border p-4 transition ${sms.enabled ? "border-safe/35 bg-fill-safe/10" : "border-warning/40 bg-fill-warning/10"}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-56 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Power size={18} className={sms.enabled ? "text-safe" : "text-warning"} aria-hidden />
              <b className="text-base">{t("SMS फर्वार्डिङ नियन्त्रण (Kill-Switch)", "SMS Forwarding Kill-Switch")}</b>
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide text-white ${sms.enabled ? "bg-fill-safe" : "bg-fill-warning"}`}>
                {sms.enabled ? t("खुला · ON", "ON") : t("बन्द · OFF", "OFF")}
              </span>
            </div>
            <p className="mt-1 text-sm text-soft">
              {sms.enabled
                ? t("SMS मोबाइल SIM को ब्यालेन्सबाट जान्छ। तुरुन्त रोक्न एकै क्लिकमा बन्द गर्नुहोस्।", "SMS messages consume mobile SIM balance/recharge. Click once to stop immediately.")
                : t("अहिले कुनै पनि SMS फर्वार्ड हुँदैन। फेरि खोल्न पुष्टि बक्समा YES लेख्नुपर्छ।", "No SMS will be forwarded by any route. Turning it back ON requires typing YES.")}
            </p>
            {!sms.configured && (
              <p className="mt-1 text-xs font-medium text-warning">
                {t("गेटवे जोडिएको छैन (TEXTBEE_API_KEY खाली छ) — तर यो स्विच डाटाबेसमा सुरक्षित रहन्छ।", "SMS gateway not configured (TEXTBEE_API_KEY unset) — this setting is persisted and enforced immediately once connected.")}
              </p>
            )}
            {sms.updated_at && (
              <p className="mt-1 text-xs text-soft tabular-nums">
                {t("अन्तिम परिवर्तन", "Last updated")}: {dayClock(sms.updated_at)}{sms.updated_by ? ` · ${sms.updated_by}` : ""}
              </p>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={sms.enabled}
              aria-label={t("SMS फर्वार्डिङ", "SMS Forwarding")}
              disabled={!canToggle || toggle.isPending}
              onClick={handleSwitchClick}
              className={`relative inline-flex h-9 w-16 shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${sms.enabled ? "border-safe bg-fill-safe" : "border-line bg-press"}`}
            >
              <span className={`inline-block size-7 transform rounded-full bg-white shadow transition ${sms.enabled ? "translate-x-8" : "translate-x-1"}`} />
            </button>
            {canToggle && (
              <Button
                look={sms.enabled ? "danger" : "safe"}
                disabled={toggle.isPending}
                onClick={handleSwitchClick}
              >
                {toggle.isPending
                  ? t("बदलिँदै…", "Saving…")
                  : sms.enabled
                    ? t("SMS बन्द गर्नुहोस्", "Turn OFF SMS")
                    : t("SMS खोल्नुहोस्", "Turn ON SMS")}
              </Button>
            )}
          </div>
        </div>
        {!canToggle && <p className="mt-2 text-xs text-soft">{t("एडमिन वा नगरपालिकाले मात्र यो स्विच बदल्न सक्छन्।", "Only Ward Admins or Municipality Super Admin can change this switch.")}</p>}
        <div className="mt-2"><Problem error={toggle.error} /></div>
      </div>

      <ul className="grid gap-3 md:grid-cols-2">{rows.map((r) => <li key={r.name} className="flex gap-3">{r.on ? <CircleCheck className="mt-0.5 shrink-0 text-safe" /> : <CircleDashed className="mt-0.5 shrink-0 text-soft" />}<span><b>{r.name}</b><span className="block text-sm text-soft">{r.text}</span></span></li>)}</ul>
      {sms.configured && <Gateway />}
      {sms.active && canToggle && <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate(); }}>
        <input className="field max-w-56" type="tel" required aria-label={t("मोबाइल नम्बर", "Mobile number")} placeholder={t("मोबाइल नम्बर", "Mobile number")} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button type="submit" look="plain" disabled={test.isPending}>{test.isPending ? t("फोनको जवाफ पर्खिँदै…", "Waiting for the phone…") : t("परीक्षण SMS", "Send a test SMS")}</Button>
        {test.data && <span role="status" className={`font-medium ${test.data.result === "sent" ? "text-safe" : "text-warning"}`}>{test.data.result === "sent" ? t("फोनले पठायो", "The phone has sent it") : t("फोनको पालोमा छ। फोन खुला र इन्टरनेटमा छ कि हेर्नुहोस्।", "Waiting for the phone. Check that it is on and has internet.")}</span>}</form>}
      <div className="mt-2"><Problem error={test.error} /></div>

      {confirmOpen && (
        <Sheet title={t("SMS फर्वार्डिङ फेरि खोल्ने?", "Enable SMS Forwarding?")} onClose={() => setConfirmOpen(false)}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (yesMatches) toggle.mutate({ enabled: true, confirm: confirmText }); }}>
            <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-fill-warning/10 p-3 text-sm">
              <ShieldAlert size={20} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              <p>{t("SMS खोलेपछि सूचना, अभियान र प्रमाणीकरण SMS मोबाइल SIM को ब्यालेन्सबाट पठाइनेछन्। पक्का हुनुहुन्छ भने तल YES लेख्नुहोस्।", "Enabling SMS forwarding allows alerts, campaigns, and verification codes to send using your connected mobile device's SIM balance/recharge. Type YES below to confirm.")}</p>
            </div>
            <Field label={t("पुष्टि गर्न YES लेख्नुहोस्", "Type YES to confirm")}>
              <input
                className="field font-semibold tracking-wider uppercase"
                autoFocus
                autoComplete="off"
                placeholder={t("YES लेख्नुहोस् (case-insensitive)", "Type YES to confirm")}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
              />
            </Field>
            <Problem error={toggle.error} />
            <div className="flex justify-end gap-2">
              <Button look="plain" onClick={() => setConfirmOpen(false)}>{t("रद्द", "Cancel")}</Button>
              <Button type="submit" look="safe" disabled={!yesMatches || toggle.isPending}>
                {toggle.isPending ? t("खोलिँदै…", "Enabling…") : t("SMS खोल्नुहोस्", "Enable SMS")}
              </Button>
            </div>
          </form>
        </Sheet>
      )}
    </Card>
  );
}

function Gateway() {
  const { t } = useWords();
  const { data, error } = useQuery({ queryKey: ["sms-gateway"], queryFn: () => api.get<{ gateway: SmsGateway | null }>("/sms-gateway"), refetchInterval: 30_000 });
  const g = data?.gateway;
  if (error) return <div className="mt-4"><Problem error={error} /></div>;
  if (!g) return null;
  const left = (n: number | null) => (n === null ? "?" : n < 0 ? t("जति पनि", "no limit") : n);
  return (
    <div className="mt-4 flex items-center gap-4 rounded-2xl border border-line bg-field p-4">
      <Smartphone size={30} className={g.online ? "text-safe" : "text-warning"} aria-hidden />
      <div className="tabular-nums"><p className="font-semibold">{g.phone ? `${t("SMS पठाउने फोन", "The phone that sends SMS")}: ${g.phone}` : t("textbee मा कुनै फोन जोडिएको छैन", "No phone is connected in textbee")}</p>
        {g.phone && <p className={g.online ? "text-safe" : "font-semibold text-warning"}>{g.online ? t("चलिरहेको छ", "Working") : t("धेरै बेरदेखि सम्पर्क छैन", "Not heard from for a while")}{g.last_seen && `, ${dayClock(g.last_seen)}`}{g.battery !== null && `, ${t("ब्याट्री", "battery")} ${g.battery}%`}</p>}
        <p className="text-sm text-soft">{t(`बाँकी SMS: आज ${left(g.left_today)}, यो महिना ${left(g.left_month)}`, `SMS left: ${left(g.left_today)} today, ${left(g.left_month)} this month`)}</p></div>
    </div>
  );
}
