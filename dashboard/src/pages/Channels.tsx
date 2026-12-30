import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, CircleDashed, Smartphone } from "lucide-react";
import { useState } from "react";
import { api, type Me, type SmsGateway } from "../api.ts";
import { Button, Card, Problem } from "../ui.tsx";
import { dayClock, useWords } from "../words.tsx";

/** How news reaches people: the app itself, SMS from a phone of the office, and Firebase if somebody wants it. */
export function Channels({ me }: { me: Me }) {
  const { t } = useWords();
  const [phone, setPhone] = useState("");
  const test = useMutation({ mutationFn: () => api.post<{ ok: true; result: "sent" | "handed" }>("/test-sms", { phone }) });
  const rows = [
    { on: true, name: t("एप सूचना", "App alerts"), text: t("चलिरहेको छ। फोनले यो सर्भरसँग आफैँ सम्पर्क राख्छ।", "Working. Phones keep their own connection to this server.") },
    { on: me.connected.sms, name: "SMS", text: me.connected.sms ? t("जोडिएको छ", "Connected") : t("जोडिएको छैन। फोनमा textbee एप राखेर यसको key सर्भरको TEXTBEE_API_KEY मा हाल्नुहोस्।", "Not connected. Put the textbee app on a phone and its key into TEXTBEE_API_KEY on the server.") },
    ...(me.connected.call ? [{ on: true, name: t("फोन कल", "Phone calls"), text: t("जोडिएको छ", "Connected") }] : []),
    { on: me.connected.push, name: "Firebase", text: me.connected.push ? t("जोडिएको छ", "Connected") : t("नभए पनि हुन्छ। जोडे ब्याट्री बचत भएको फोनमा छिटो पुग्छ।", "Not needed. With it, alerts reach phones in battery saving faster.") },
  ];
  return (
    <Card title={t("खबर पुर्‍याउने बाटो", "Ways to reach people")}>
      <ul className="grid gap-3 md:grid-cols-2">{rows.map((r) => <li key={r.name} className="flex gap-3">{r.on ? <CircleCheck className="mt-0.5 shrink-0 text-safe" /> : <CircleDashed className="mt-0.5 shrink-0 text-soft" />}<span><b>{r.name}</b><span className="block text-sm text-soft">{r.text}</span></span></li>)}</ul>
      {me.connected.sms && <Gateway />}
      {me.connected.sms && me.me.role !== "officer" && <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate(); }}>
        <input className="field max-w-56" type="tel" required aria-label={t("मोबाइल नम्बर", "Mobile number")} placeholder={t("मोबाइल नम्बर", "Mobile number")} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button type="submit" look="plain" disabled={test.isPending}>{test.isPending ? t("फोनको जवाफ पर्खिँदै…", "Waiting for the phone…") : t("परीक्षण SMS", "Send a test SMS")}</Button>
        {test.data && <span role="status" className={`font-medium ${test.data.result === "sent" ? "text-safe" : "text-warning"}`}>{test.data.result === "sent" ? t("फोनले पठायो", "The phone has sent it") : t("फोनको पालोमा छ। फोन खुला र इन्टरनेटमा छ कि हेर्नुहोस्।", "Waiting for the phone. Check that it is on and has internet.")}</span>}</form>}
      <Problem error={test.error} />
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
