import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageSquare, OctagonX, Phone } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api, type Alert, type Reached } from "../api.ts";
import { Button, Card, Empty, Problem, Reach, Sheet, Tag, useMe, Wait } from "../ui.tsx";
import { clock, dayClock, LEVEL, MESSAGE, SPECIAL, useWords } from "../words.tsx";
import { AlertRow } from "./Overview.tsx";

export function Alerts() {
  const { t } = useWords();
  const { data } = useQuery({ queryKey: ["alerts"], queryFn: () => api.get<{ alerts: Alert[] }>("/alerts") });
  if (!data) return <Wait />;
  return (
    <div className="space-y-5">
      <h1 className="px-1 text-2xl">{t("पठाइएका सूचना", "Alerts sent")}</h1>
      <Card>{data.alerts.length ? <ul className="space-y-4">{data.alerts.map((a) => <AlertRow key={a.id} a={a} />)}</ul>
        : <Empty>{t("अहिलेसम्म कुनै सूचना पठाइएको छैन।", "No alert has been sent yet.")} <Link to="/alerts/new" className="font-semibold text-accent">{t("पहिलो पठाउनुहोस्", "Send the first one")}</Link></Empty>}</Card>
    </div>
  );
}

export function AlertPage() {
  const { t, area } = useWords();
  const { id } = useParams();
  const me = useMe();
  const { data, error } = useQuery({ queryKey: ["alert", id], queryFn: () => api.get<{ alert: Alert; people: Reached[] }>(`/alerts/${id}`) });
  const [stopping, setStopping] = useState(false);
  const remind = useMutation({ mutationFn: (channel: "sms" | "call") => api.post<{ people: number }>(`/alerts/${id}/remind`, { channel }) });
  const stop = useMutation({ mutationFn: () => api.post(`/alerts/${id}/cancel`), onSuccess: () => setStopping(false) });
  if (error) return <Card><Problem error={error} /></Card>;
  if (!data || !me.data) return <Wait />;
  const { alert: a, people } = data;
  const active = !a.cancelled_at && new Date(a.expires_at) > new Date();
  const silent = people.filter((p) => !p.seen_at && !p.reply).length;
  const groups = [
    { key: "need", title: t("मद्दत चाहियो", "Need help"), list: people.filter((p) => p.reply === "need_help"), tone: "text-danger" },
    { key: "silent", title: t("जवाफ आएको छैन", "No answer yet"), list: people.filter((p) => !p.reply), tone: "text-warning" },
    { key: "safe", title: t("सुरक्षित", "Safe"), list: people.filter((p) => p.reply === "safe"), tone: "text-safe" },
  ];
  return (
    <div className="space-y-5">
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2"><Tag level={a.level}>{t(...LEVEL[a.level])}</Tag>{a.practice && <span className="rounded-full border border-line px-2.5 text-sm font-medium">{t("अभ्यास", "Practice")}</span>}
          <span className="text-sm text-soft tabular-nums">{dayClock(a.created_at)}{a.sent_by && `, ${a.sent_by}`}</span>
          {!active && <b className="text-sm text-soft">{a.cancelled_at ? t("रोकियो", "Stopped") : t("समय सकियो", "Expired")}</b>}</div>
        <h1 className="text-2xl">{t(a.title_ne, a.title_en || a.title_ne)}</h1><p className="mt-1 max-w-3xl">{t(a.body_ne, a.body_en || a.body_ne)}</p>
        <div className="mt-5"><Reach people={a.people} delivered={a.delivered} seen={a.seen} answered={a.safe + a.need_help} /></div>
        {active && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button look="plain" disabled={!silent || !me.data.connected.sms || remind.isPending} onClick={() => remind.mutate("sms")}><MessageSquare size={17} />{t(`नहेरेका ${silent} लाई SMS`, `SMS the ${silent} who have not seen it`)}</Button>
            {me.data.connected.call && <Button look="plain" disabled={!silent || remind.isPending} onClick={() => remind.mutate("call")}><Phone size={17} />{t(`नहेरेका ${silent} लाई फोन`, `Call the ${silent} who have not seen it`)}</Button>}
            <Button look="quiet" className="text-danger" onClick={() => setStopping(true)}><OctagonX size={17} />{t("सूचना रोक्नुहोस्", "Stop this alert")}</Button>
            {remind.data && <span role="status" className="font-medium">{t(`${remind.data.people} जनालाई पालोमा राखियो।`, `${remind.data.people} added to the line.`)}</span>}
          </div>
        )}
        <Problem error={remind.error} />
      </Card>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        {groups.map((g) => (
          <Card key={g.key} title={`${g.title} (${g.list.length})`} className={g.key === "need" && g.list.length ? "ring-2 ring-danger" : ""}>
            {g.list.length ? <ul className="max-h-[34rem] divide-y divide-line overflow-y-auto">
              {g.list.map((p) => (
                <li key={p.id} className="py-2.5"><div className="flex items-baseline justify-between gap-2"><b>{p.name}</b><span className={`text-sm font-medium whitespace-nowrap ${g.tone}`}>{p.reply_at ? clock(p.reply_at) : p.seen_at ? t("हेर्‍यो", "Seen") : p.delivered_at ? t("फोनमा पुग्यो", "Reached the phone") : p.with_app ? t("फोन अफलाइन", "Phone offline") : t("एप छैन", "No app")}</span></div>
                  <p className="text-sm text-soft">{area(p)}, {t(`${p.members} जना`, `${p.members} people`)}{!p.sample && <>, <a className="text-accent" href={`tel:${p.phone}`}>{p.phone}</a></>}</p>
                  {p.special.length > 0 && <p className="text-sm">{p.special.map((s) => t(...SPECIAL[s])).join(", ")}</p>}
                  {p.messages && <p className="text-sm text-soft">{p.messages.sms && `SMS: ${t(...MESSAGE[p.messages.sms])}`}{p.messages.sms && p.messages.call && ". "}{p.messages.call && `${t("फोन", "Call")}: ${t(...MESSAGE[p.messages.call])}`}</p>}</li>
              ))}</ul> : <Empty>{t("कोही छैन", "Nobody")}</Empty>}
          </Card>
        ))}
      </div>
      {stopping && <Sheet title={t("यो सूचना रोक्ने?", "Stop this alert?")} onClose={() => setStopping(false)}>
        <p>{t("फोनको साइरन बन्द हुन्छ र बाँकी SMS वा फोन जाँदैन। खतरा टरेको हो भने “खतरा टर्‍यो” सूचना पनि पठाउनुहोस्।", "Sirens stop and waiting SMS and calls are not sent. If the danger has passed, also send the “danger has passed” message.")}</p>
        <Problem error={stop.error} />
        <div className="mt-5 flex justify-end gap-3"><Button look="plain" onClick={() => setStopping(false)}>{t("नरोक्नुहोस्", "Keep it")}</Button><Button look="danger" disabled={stop.isPending} onClick={() => stop.mutate()}>{t("रोक्नुहोस्", "Stop")}</Button></div>
      </Sheet>}
    </div>
  );
}
