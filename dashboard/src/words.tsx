import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, type HelpStatus, type Kind, type Level, type Named, type Reason, type Risk, type Special } from "./api.ts";

type Lang = "ne" | "en";
interface Words { lang: Lang; setLang: (l: Lang) => void; t: (ne: string, en: string) => string; name: (x: Named) => string; area: (x: { area_ne: string | null; area_en: string | null }) => string }
const Context = createContext<Words | null>(null);

export function WordsProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("lang") === "en" ? "en" : "ne"));
  useEffect(() => { localStorage.setItem("lang", lang); document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Words>(() => {
    const t = (ne: string, en: string) => (lang === "ne" ? ne : en);
    return { lang, setLang, t, name: (x) => t(x.name_ne, x.name_en || x.name_ne), area: (x) => t(x.area_ne ?? "टोल छैन", x.area_en ?? "No tole") };
  }, [lang]);
  return <Context value={value}>{children}</Context>;
}
export const useWords = () => useContext(Context)!;

type Pair = readonly [ne: string, en: string];
export const RISK: Record<Risk, Pair> = { normal: ["सामान्य", "Normal"], watch: ["ध्यान दिनुहोस्", "Watch"], warning: ["सतर्क", "Warning"], danger: ["खतरा", "Danger"] };
export const LEVEL: Record<Level, Pair> = { info: ["जानकारी", "Information"], watch: ["तयार रहनुहोस्", "Get ready"], warning: ["चेतावनी", "Warning"], danger: ["तुरुन्त भाग्नुहोस्", "Leave now"] };
export const KIND: Record<Kind, Pair> = { rescue: ["उद्धार", "Rescue"], medical: ["उपचार", "Medical"], food: ["खाना", "Food"], water: ["पिउने पानी", "Drinking water"], shelter: ["त्रिपाल", "Tarpaulin"], medicine: ["औषधि", "Medicine"] };
export const SPECIAL: Record<Special, Pair> = { child: ["5 वर्षमुनिको बच्चा", "Child under 5"], elderly: ["ज्येष्ठ नागरिक", "Elderly"], pregnant: ["गर्भवती", "Pregnant"], disability: ["अपाङ्गता", "Disability"], illness: ["दीर्घरोग", "Long-term illness"] };
export const HELP: Record<HelpStatus, Pair> = { new: ["नयाँ", "New"], on_the_way: ["बाटोमा", "On the way"], delivered: ["पुर्‍याइयो, जवाफ बाँकी", "Delivered, not confirmed"], received: ["परिवारले पायो", "Family received it"], cancelled: ["रद्द", "Cancelled"] };
export const MESSAGE: Record<string, Pair> = {
  queued: ["पालोमा", "Waiting"], sending: ["पठाउँदै", "Sending"], sent: ["पठाइयो", "Sent"], answered: ["उठायो", "Answered"], no_answer: ["उठाएन", "No answer"], failed: ["गएन", "Failed"],
  not_connected: ["जोडिएको छैन", "Not connected"], sample: ["नमुना, पठाइएन", "Sample, not sent"], cancelled: ["रद्द", "Cancelled"],
};

export function useReason() {
  const { t } = useWords();
  return (r: Reason) => {
    const v = r.value?.toFixed(1), l = r.limit;
    switch (r.code) {
      case "above_danger": return t(`${r.station}: ${v} मि, खतरा तह ${l} मि भन्दा माथि`, `${r.station}: ${v} m, above the danger level of ${l} m`);
      case "above_warning": return t(`${r.station}: ${v} मि, सतर्कता तह ${l} मि भन्दा माथि`, `${r.station}: ${v} m, above the warning level of ${l} m`);
      case "rising_to_warning": return t(`${r.station}: छिटो बढ्दैछ, यही गतिमा करिब ${r.hours} घण्टामा सतर्कता तह पुग्छ`, `${r.station}: rising fast, reaches the warning level in about ${r.hours} h at this speed`);
      case "near_warning": return t(`${r.station}: ${v} मि, सतर्कता तह ${l} मि नजिक`, `${r.station}: ${v} m, close to the warning level of ${l} m`);
      case "heavy_rain_now": return t(`${r.station}: भारी वर्षा, 24 घण्टामा ${v} मिमि`, `${r.station}: heavy rain, ${v} mm in 24 hours`);
      case "rain_forecast": return t(`आगामी 24 घण्टामा ${r.mm} मिमि वर्षाको पूर्वानुमान`, `${r.mm} mm of rain forecast in the next 24 hours`);
      case "river_forecast": return t(`${r.day} मा नदी सामान्यभन्दा ${r.times} गुणा हुने पूर्वानुमान`, `River forecast to reach ${r.times} times its usual flow on ${r.day}`);
      default: return r.code;
    }
  };
}

const ERRORS: Record<string, Pair> = {
  WRONG_LOGIN: ["इमेल वा पासवर्ड मिलेन।", "The email or password is not right."],
  TOO_MANY: ["धेरै पटक प्रयास भयो। केही मिनेटपछि फेरि गर्नुहोस्।", "Too many tries. Wait a few minutes."],
  NOBODY_HERE: ["यो ठाउँमा कोही दर्ता छैन।", "Nobody is registered in this place."],
  NOT_ENOUGH_STOCK: ["यो संस्थासँग यति सामान छैन।", "This organisation does not have this many."],
  CHOOSE_ORGANISATION: ["संस्था र संख्या छान्नुहोस्।", "Choose the organisation and the amount."],
  WHO_GOES: ["को जाँदैछ लेख्नुहोस्।", "Write who is going."],
  ALREADY_CHANGED: ["यो अरूले मिलाइसक्यो।", "Someone already changed this."],
  CHECK_INPUT: ["भरेको कुरा फेरि हेर्नुहोस्।", "Check what you filled in."],
  SMS_NOT_CONNECTED: ["SMS अझै जोडिएको छैन।", "SMS is not connected yet."],
  EMAIL_TAKEN: ["यो इमेल पहिल्यै छ।", "This email is already used."],
  NAME_TAKEN: ["यो नाम पहिल्यै छ।", "This name is already used."],
  ADMIN_ONLY: ["यो काम वडा एडमिनले मात्र गर्न सक्छ।", "Only the ward admin can do this."],
  BAD_RECORDING: ["आवाज राम्ररी आएन। फेरि रेकर्ड गर्नुहोस्।", "The recording did not work. Record it again."],
};
export function useProblem() {
  const { t } = useWords();
  return (e: unknown) => {
    const pair = e instanceof ApiError ? ERRORS[e.code] : undefined;
    return pair ? t(...pair) : t("भएन। इन्टरनेट हेरेर फेरि गर्नुहोस्।", "That did not work. Check the internet and try again.");
  };
}

const place = { timeZone: "Asia/Kathmandu" } as const;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { ...place, hour: "2-digit", minute: "2-digit" });
export const dayClock = (iso: string) => new Date(iso).toLocaleString("en-GB", { ...place, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
