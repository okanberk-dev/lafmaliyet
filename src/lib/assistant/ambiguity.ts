/*
 * İşlem aracının göreli tarihi ve tekrarı (saf; tests/asistan-netlestirme.test.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme).
 * Asistan araca hazır tarih verir ("cuma" → 2026-12-18). Kart tarihi gösterir ve onay ister; bu yüzden şüphede SORULMAZ,
 * kart açılır. Hafta ve ay sorusu aynı kuralla, yalnız kullanıcının sözünden (söz yoksa, ör. sesli kanalda, sorulmaz):
 *
 * 1. Kaynak: son 3 kullanıcı mesajından günü (ayda ödemeyi) söyleyen en yenisi; arada kart açıldıysa ötesine bakılmaz.
 * 2. Kaynakta ya da sonrasında kesin söz (gün, hafta, tarih; ayda tekrar) varsa sorulmaz. Kesin gün sözü kaynaktan önceki
 *    2 mesajda da sayılır. Daha eskisi yalnız aynı günü, haftayı ya da ödemeyi söylüyorsa.
 * 3. Aynı gün ya da aynı ödeme konuşmada bir kez sorulur.
 * 4. İşaret satırı yoksa (eski sekme) ya da başka sorununsa, asistanın cümlesi ancak iki seçeneği ayırıyorsa soru sayılır.
 */

import { addDays, isCalendarDate } from "@/lib/reminders";
import { DAY_NAMES, weekDays, weekLabel, weekStart } from "@/lib/vardiya";

import type { AssistantTurn } from "./protocol";
import { QUESTION_MARK, type Question } from "./question";

/** Kaynak son bu kadar kullanıcı mesajında aranır */
const USER_TURNS = 3;
/** Kaynaktan önce kesin gün sözüne bakılan mesaj sayısı */
const TURNS_BEFORE = 2;

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const MONTH_WORDS = MONTHS.map(fold).join("|");
/** "18 Aralık 2026" */
const dateText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

// ---------------------------------------------------------------- Ortak kural

/** Kullanıcının bir mesajı (sadeleştirilmiş) ve ardından gelen asistan yanıtı (son mesajda boş) */
interface Said {
  text: string;
  reply: string;
}

/** Kuralın haftaya ve aya göre değişen parçaları. Konu: gün (0–6) ya da ödeme (PAYMENTS sırası) */
interface Rule {
  /** Mesajda adı geçen konular */
  named: (text: string) => number[];
  /** Kaynaktan `distance` mesaj önceki söz konuyu kesinleştiriyor mu */
  settles: (text: string, distance: number) => boolean;
  /** İşaret satırındaki soru bu konunun seçeneklerini mi soruyor */
  marked: (line: string, topic: number) => boolean;
  /** Asistanın kendi sorusu iki seçeneği ayırıyor mu */
  spoken: (sentence: string) => boolean;
}

function talkOf(turns: readonly AssistantTurn[]): Said[] {
  const out: Said[] = [];
  for (const t of turns) {
    if (t.role === "user") out.push({ text: fold(t.text), reply: "" });
    else if (out.length) out[out.length - 1].reply += `${t.text}\n`;
  }
  return out;
}

/** Kaynağın sırası (kural 1); yoksa -1 */
function sourceOf(talk: readonly Said[], says: (text: string) => boolean): number {
  for (let i = talk.length - 1; i >= Math.max(0, talk.length - USER_TURNS); i--) {
    if (talk[i].reply.includes("[Onay kartı:")) return -1;
    if (says(talk[i].text)) return i;
  }
  return -1;
}

/** Kaynağın konuları daha önce söylenmiş (kural 2) ya da sorulmuş mu (kural 3 ve 4) */
function closed(talk: readonly Said[], at: number, topics: readonly number[], rule: Rule): boolean {
  if (talk.slice(0, at).some((t, i) => rule.settles(t.text, at - i))) return true;
  // Her yanıtın sorduğu konular: yanıttan önce konuyu söyleyen en yeni mesajınkiler
  const asked = talk.flatMap(({ reply }, i) => {
    const about = talk.slice(0, i + 1).map((t) => rule.named(t.text)).findLast((x) => x.length) ?? [];
    const [prose, ...lines] = reply.split(QUESTION_MARK);
    const questions = prose.split(/(?<=[.!?…])\s+|\n+/).map(fold).filter((x) => /\?|\bsecin/.test(x));
    return rule.spoken(questions.join(" ")) ? about : about.filter((x) => lines.some((line) => rule.marked(line.trimStart(), x)));
  });
  return topics.every((x) => asked.includes(x));
}

// ---------------------------------------------------------------- Hafta

const DAYS = DAY_NAMES.map(fold);
const DAY = `(?:${[...DAYS].sort((a, b) => b.length - a.length).join("|")})`;
/** Gün adı ve ekleri ("cumaya", "salıyı") */
const DAY_WORD = new RegExp(`^(${DAY})(y[aei]|[aei]|n?in|[dt][ae](n|ki)?|ki)?$`);
/** Kısa gün adları; "Sal", "Per" ve "Paz" başka sözle karışabildiği için yok (o günlerde sorulmaz, kart açılır) */
const SHORT_DAY: Record<string, string> = { pzt: "pazartesi", car: "carsamba", cum: "cuma", cmt: "cumartesi" };

/** "18 Aralık", "18.12", "18/12/2026", "18-12-2026", "2026-12-18". "10-18" ve "10.30" saattir */
const DATE = new RegExp(`\\b\\d{1,2}\\s*(${MONTH_WORDS})|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}-\\d{1,2}-\\d{4}\\b|(?<![\\d.:/-])(0?[1-9]|[12]\\d|3[01])[./](0?[1-9]|1[0-2])([./](\\d{4}|\\d{2}))?(?![\\d:-])`);

/** Günü ya da haftayı kesin söyleyen söz; mesajın neresinde geçerse geçsin */
const DAY_SAID = [
  DATE,
  /\bayin\s+\d{1,2}|\b\d{1,2}['’]?s?[iu](n\w*)?\b/,
  /\bbugun|\bbu\s+(sabah|ogle|aksam|gece)|\b(simdi|aksama|geceye)\b|\b(dun(ku\w*|[eu]|den|un)?|yarin(ki\w*|[ai]|dan|in)?)\b/,
  /\b(bu|her|obur|obursu|oteki|diger|ertesi|onceki|evvelki|evvelsi)\s+gun([eu]|un|den|ku)?\b/,
  /\b(\d{1,2}|bir|iki|uc|dort|bes|alti|yedi|on)\s+(gun|hafta)\s+sonra/,
  /\b(bu|her|gelecek|onumuzdeki|obur|oteki|sonraki|ertesi)\s+hafta|\b(haftaya|haftada)\b|\bhafta\s*(sonu|ici)/,
  // "bu cuma", "gelecek salı ve çarşamba", "her pazar", "ilk cuma"; "cumaları", "cuma günleri"
  new RegExp(`\\b(bu|o|gelecek|gelen|onumuzdeki|gecen|gecmis|obur|oteki|sonraki|onceki|evvelki|ertesi|haftaya|her|ilk|ikinci|son|diger|ayni)\\s+${DAY}`),
  new RegExp(`\\b${DAY}(l[ae]r|\\s+gunleri)`),
];

/** Mesajdaki gün adları ve günün kesin söylenip söylenmediği */
export function daysSaid(text: string): { days: number[]; settled: boolean } {
  const folded = fold(text);
  const words = folded.split(/[^\p{L}\p{N}]+/u);
  return { days: [...new Set(words.map((w) => DAYS.indexOf(DAY_WORD.exec(w)?.[1] ?? SHORT_DAY[w])).filter((i) => i >= 0))], settled: DAY_SAID.some((r) => r.test(folded)) };
}

/** Mesajda söylenen hafta: bu hafta, gelecek hafta */
const WEEK_SAID = [/\bbu\s+hafta/, /\b(gelecek|onumuzdeki|sonraki|ertesi)\s+hafta|\bhaftaya\b/];
/** "hangi hafta", "hangi cuma", "“Cuma” hangi gün"; "bugün mü … gelecek hafta mı"; açık tarih. Yalnız gün adı yetmez (saat, şube ya da kişi sorusu) */
const asksWeek = (q: string) =>
  new RegExp(`\\bhangi\\s+(hafta|${DAY})|\\b${DAY}\\W+hangi\\s+gun|\\bhaftayi\\s+sec`).test(q) ||
  (/\bbu(gun\w*)?(\s+\w+)?\s+m[iu]\b/.test(q) && /\b(gelecek|onumuzdeki|sonraki|oteki)(\s+\w+){1,2}\s+m[iu]\b|\bhaftaya(\s+\w+)?\s+m[iu]\b/.test(q)) ||
  DATE.test(q);

export interface WeekAmbiguityInput {
  /** Konuşma (soru ve yanıtlar sırayla; sonuncusu yeni soru) */
  turns: readonly AssistantTurn[] | undefined;
  /** Asistanın araca verdiği günler */
  dates: readonly string[];
  /** Bugünün iş günü (asistanın bildiği "bugün") */
  today: string;
  /** Geçmiş gün de yazılabilir mi: vardiyada evet (geçen güne düzeltme); hatırlatıcıda hayır, yalnız bugünün adı belirsizdir */
  past: boolean;
}

/**
 * Gün adı hafta sınırında mı: yalın söylenen gün bu hafta geçtiyse ya da bugünse ve asistanın verdiği tarih bu haftanın ya da
 * gelecek haftanın o günüyse soru. Tek gün belirsizse seçenekler gün, birden çoksa hafta
 */
export function weekAmbiguity(o: WeekAmbiguityInput): Question | null {
  if (!o.turns?.length || !isCalendarDate(o.today)) return null;
  const talk = talkOf(o.turns);
  const at = sourceOf(talk, (text) => daysSaid(text).settled || daysSaid(text).days.length > 0);
  if (at < 0) return null;
  const said = daysSaid(talk[at].text);
  if (said.settled) return null;

  const mondays = [weekStart(o.today), addDays(weekStart(o.today), 7)];
  const weeks = mondays.map(weekDays);
  const given = o.dates.flatMap((d) => weeks.flatMap((days, week) => (said.days.includes(days.indexOf(d)) ? [{ day: days.indexOf(d), week }] : [])));
  const open = said.days.filter((i) => given.some((g) => g.day === i) && (o.past ? weeks[0][i] <= o.today : weeks[0][i] === o.today)).sort((a, b) => a - b);
  if (!open.length) return null;
  const settles = (text: string, distance: number) => {
    const { days, settled } = daysSaid(text);
    return settled && (distance <= TURNS_BEFORE || (days.length ? open.every((i) => days.includes(i)) : given.every((g) => WEEK_SAID[g.week].test(text))));
  };
  // Seçenekler gün ya da hafta olabilir: ikisinde de iki tarih aynıysa aynı sorudur
  const marked = (line: string, i: number) => [weeks.map((days) => dateText(days[i])), mondays.map(weekLabel)].some((pair) => pair.every((x) => line.includes(`(${x})`)));
  if (closed(talk, at, open, { named: (text) => daysSaid(text).days, settles, marked, spoken: asksWeek })) return null;

  const option = (label: string) => ({ label, value: label });
  const dayOption = (date: string, i: number, week: string) => option(`${date === o.today ? "Bugün" : week} ${DAY_NAMES[i]} (${dateText(date)})`);
  const [i] = open;
  return open.length === 1
    ? { field: "gun", text: `“${DAY_NAMES[i]}” hangi gün?`, options: [dayOption(weeks[0][i], i, "Bu hafta"), dayOption(weeks[1][i], i, "Gelecek hafta")] }
    : { field: "gun", text: "Hangi hafta?", options: [option(`Bu hafta (${weekLabel(mondays[0])})`), option(`Gelecek hafta (${weekLabel(mondays[1])})`)] };
}

// ---------------------------------------------------------------- Ay

/** Doğası gereği her ay ödenen iş; "kiracı", "kiralık" ve "kiraz" değil */
const PAYMENTS = [/\bkira((s|y|n|d|m|lar)\w*)?\b/, /\bmaas/, /\bsgk/, /\baidat/, /\baboneli[kg]/];
const paymentsIn = (folded: string) => PAYMENTS.flatMap((r, i) => (r.test(folded) ? [i] : []));

/** Hatırlatıcı aylık ödeme mi: kira ve maaş türü, ödeme türlerinde adında kira, maaş, SGK, aidat ya da abonelik geçen */
export const paidMonthly = (tur: string, baslik: string): boolean => tur === "kira" || tur === "maas" || (tur !== "diger" && paymentsIn(fold(baslik)).length > 0);

/** Kullanıcı tekrarı ya da tek dönemi kendisi söylemiş */
const REPEAT_SAID = new RegExp(
  [
    String.raw`\bher\s+(ay(in|ki)?\b|hafta|yil|sene|donem|gun|uc|iki|\d)`,
    String.raw`\bayda\b|\baydan\s+aya\b|\baylik|\bhaftalik|\byillik|\b(yilda|senede)\b`,
    String.raw`\b(tek|bir|bu|1)\s*(sefer|kez|kere|defa)|\btek\s+odeme`,
    String.raw`\b(tekrar|yinele|duzenli|surekli|devamli|periyodik|yalniz|sadece)`,
    String.raw`\b(itibaren|baslayarak|boyunca|bundan\s+sonra)\b`,
    String.raw`\b(bu|gelecek|onumuzdeki|sonraki)\s+(ay([ai]|in|ki|dan|da|lik|lar\w*)?|donem\w*)\b`,
    // "Ocak ayının kirası", "Ocak kirası", "Ocak için", "Ocak ve Şubat"; "5 Ocak kira 12.000" gündür
    String.raw`(?<!\b\d{1,2}\s*)\b(${MONTH_WORDS})(\s+(ayi|icin|kira|maas|sgk|aidat|abonelik)|(\s*,|\s+ve)\s+(${MONTH_WORDS}))`,
  ].join("|"),
);
/** "her ay mı", "bir kez mi", "tek sefer mi" */
const asksMonth = (q: string) => /\bher\s+ay(\s+(tekrar|hatirlat|yinele|olsun|etsin)\w*){0,2}\s+mi\b|\b(tek|bir)\s*(sefer|kez|kere|defa)\w*\s+mi\b/.test(q);

/**
 * Ay bazlı değişiklik: şu aydan itibaren mi, yalnız bu ay mı. Bugünkü işlemlerde tek karşılığı aylık ödemenin
 * hatırlatıcısıdır (paidMonthly); ay bazlı ayar ve ücret işlemleri gelince aynı soruyu kullanır. `month`: ilk dönem (YYYY-AA).
 * Kaynaktan önceki tekrar sözü yalnız aynı ödemenin ya da (hemen öncesinde) hatırlatıcının ise sayılır: "bu ay ciro" değil
 */
export function monthAmbiguity(o: { turns: readonly AssistantTurn[] | undefined; month: string }): Question | null {
  if (!o.turns?.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) return null;
  const talk = talkOf(o.turns);
  const at = sourceOf(talk, (text) => paymentsIn(text).length > 0);
  if (at < 0 || talk.slice(at).some((t) => REPEAT_SAID.test(t.text))) return null;
  const topics = paymentsIn(talk[at].text);
  const settles = (text: string, distance: number) => {
    const named = paymentsIn(text);
    return REPEAT_SAID.test(text) && (named.length ? topics.every((x) => named.includes(x)) : distance <= TURNS_BEFORE && /\bhatirlat/.test(text));
  };
  if (closed(talk, at, topics, { named: paymentsIn, settles, marked: (line) => /^Her ay mı[?,]/.test(line), spoken: asksMonth })) return null;
  const label = `${MONTHS[Number(o.month.slice(5)) - 1]} ${o.month.slice(0, 4)}`;
  return { field: "tekrar", text: "Her ay mı, yalnız bir kez mi?", options: [`${label} ve sonraki her ay`, `Yalnız ${label}`].map((x) => ({ label: x, value: x })) };
}
