/*
 * İşlem aracının göreli tarihi ve tekrarı (saf; tests/asistan-netlestirme.test.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme).
 * Asistan araca hazır tarih verir ("cuma" → 2026-12-18). Kart tarihi zaten gösterir ve onay ister; bu yüzden şüphede
 * SORULMAZ, kart açılır. Soru yalnız kullanıcının KENDİ sözü iki güne de uyuyorsa: gün adı yalın söylenmiş ve o gün bu hafta
 * geçmişse (ya da bugünse). Kullanıcının sözü verilmemişse (sesli kanal, testler) hiç sorulmaz.
 *
 * Kurallar:
 * 1. Günü söyleyen en yeni mesaj belirler. Kesin söz ("bugün", "yarın", "18 Aralık", "gelecek hafta", "bu salı") konuyu kapatır.
 * 2. "Bu / gelecek / önümüzdeki" ardından gelen bütün gün adlarına uygulanır ("gelecek pazartesi, salı ve çarşamba").
 * 3. Gün yalınsa ve hafta aynı konuşmada önceden söylendiyse, asistanın günleri o haftadaysa sorulmaz.
 * 4. Bir konuda bir kez sorulur: sorudan sonraki mesaj ne yazarsa yazsın yanıttır. Konu isteği söyleyen mesajla başlar;
 *    asistanın sorusuna verilen yanıt ve düzeltme ("12-20 olsun", "cuma dedim") aynı konudur, yeni istek yeni konudur.
 */

import { addDays, isCalendarDate } from "@/lib/reminders";
import { DAY_NAMES, weekDays, weekLabel, weekStart } from "@/lib/vardiya";

import type { AssistantTurn } from "./protocol";
import { QUESTION_MARK, type Question } from "./question";

/** Günü söyleyen mesaj en çok bu kadar kullanıcı mesajında aranır (eski istek yeni isteğin günü sayılmasın) */
const USER_TURNS = 3;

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

// ---------------------------------------------------------------- Konuşma

/** Kullanıcının bir mesajı ve ardından gelen asistan yanıtı (son mesajda boş) */
interface Said {
  text: string;
  reply: string;
}

function talkOf(turns: readonly AssistantTurn[]): Said[] {
  const out: Said[] = [];
  for (const t of turns) {
    if (t.role === "user") out.push({ text: fold(t.text), reply: "" });
    else if (out.length) out[out.length - 1].reply += `${t.text}\n`;
  }
  return out;
}

/** Yanıtta onay kartı açılmış (protocol.ts replyText'in satırı) */
const hasCard = (reply: string) => reply.includes("[Onay kartı:");
/** Yanıttaki soru cümleleri; "18.12.2026 mı" bölünmez */
const questionsIn = (reply: string) =>
  reply
    .split(/(?<=[.!?…])\s+|\n+/)
    .map(fold)
    .filter((x) => /\?|\b(secin|seciniz|belirtin|soyleyin|yazin)\b/.test(x));
const isQuestionReply = (reply: string) => !hasCard(reply) && (reply.includes(QUESTION_MARK) || questionsIn(reply).length > 0);

/**
 * Yanıt bu soruyu sormuş mu: seçenekli sorunun satırından. Satırı göndermeyen eski sekmede asistanın kendi cümlesinden
 * (`spoken`); yoksa aynı soru her yanıtta yeniden gelirdi
 */
function asks(reply: string, mark: RegExp, spoken: (sentence: string) => boolean): boolean {
  if (hasCard(reply)) return false;
  const at = reply.indexOf(QUESTION_MARK);
  return at >= 0 ? mark.test(reply.slice(at + QUESTION_MARK.length).trimStart()) : questionsIn(reply).some(spoken);
}

/** Önceki isteği düzelten mesaj ("cuma 12-20 olsun", "kirayı 13.000 yap", "cuma dedim"); "…'yi de ekle" yeni istektir */
const amends = (text: string) =>
  /\b(yap|yapalim|yapin|degistir\w*|duzelt\w*|guncelle\w*|olsun|olacak|dedim|demistim|diyorum|degil)\b/.test(text) && !/\b(ekle|yaz|hatirlat|kaydet)\b|\s(de|da)\b/.test(text);

/** Konunun başladığı mesaj: asistanın sorusuna verilen yanıttan ve düzeltmeden geriye, isteği söyleyen mesaja (`opens`) */
function topicStart(talk: readonly Said[], at: number, opens: (text: string) => boolean): number {
  let i = at;
  while (i > 0) {
    if (isQuestionReply(talk[i - 1].reply)) i--;
    else if (amends(talk[i].text)) {
      do i--;
      while (i > 0 && !opens(talk[i].text) && !isQuestionReply(talk[i - 1].reply));
    } else break;
  }
  return i;
}

// ---------------------------------------------------------------- Hafta

/** Gün adı ve ekleri ("cumaya", "salıyı", "perşembe günü"); çoğul ("cumaları") tekrar demektir, yalın gün sayılmaz */
const DAY_WORD = /^(pazartesi|sali|carsamba|persembe|cumartesi|cuma|pazar)(y[aei]|[aei]|n?in|[dt][ae](n|ki)?|ki)?$/;
/** Kısa gün adları; "Sal", "Per" ve "Paz" başka sözle karışabildiği için yok (o günlerde sorulmaz, kart açılır) */
const SHORT_DAY: Record<string, string> = { pzt: "pazartesi", car: "carsamba", cum: "cuma", cmt: "cumartesi" };
const DAY_INDEX = new Map(DAY_NAMES.map((d, i) => [fold(d), i]));
const dayOf = (word: string): number | undefined => DAY_INDEX.get(DAY_WORD.exec(word)?.[1] ?? SHORT_DAY[word] ?? "");

/** Gün adından hemen önce gelince haftayı belirleyen sözcükler ("bu cuma", "gelecek salı", "her pazar", "ilk cuma") */
const QUALIFIER = new Set(["bu", "o", "gelecek", "gelen", "onumuzdeki", "gecen", "gecmis", "obur", "oteki", "sonraki", "onceki", "evvelki", "ertesi", "haftaya", "her", "ilk", "ikinci", "son", "diger", "ayni"]);
const PAST = new Set(["gecen", "gecmis", "onceki", "evvelki"]);

/** Cümlenin neresinde geçerse geçsin günü ya da haftayı kesin söyleyen söz */
const DAY_SAID = [
  /\bbugun/,
  /\bdun(ku\w*|[eu]|den|un)?\b/,
  /\byarin(ki\w*|[ai]|dan|in)?\b/,
  /\b(bu|her|obur|obursu|oteki|diger|ertesi|onceki|evvelki|evvelsi)\s+gun([eu]|un|den|ku)?\b/,
  /\b(\d{1,2}|bir|iki|uc|dort|bes|alti|yedi|on)\s+(gun|hafta)\s+sonra/,
  /\b(bu|gelecek|onumuzdeki|obur|oteki|sonraki|ertesi)\s+hafta|\bhaftaya\b|\bhafta\s*(sonu|ici)/,
];

/** Açık tarih: "18 Aralık", "18.12", "18/12/2026", "2026-12-18", "ayın 25'i", "25'inde". "10-18" ve "10.30" saattir, tarih sayılmaz */
function saysDate(folded: string): boolean {
  if (new RegExp(`\\b\\d{1,2}\\s*(${MONTH_WORDS})`).test(folded) || /\b\d{4}-\d{2}-\d{2}\b|\bayin\s+\d{1,2}|\b\d{1,2}['’]?s?[iu](n\w*)?\b/.test(folded)) return true;
  return [...folded.matchAll(/(?<![\d.:/-])(\d{1,2})[./](\d{1,2})(?:[./](?:\d{2}|\d{4}))?(?![\d:-])/g)].some((m) => Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12);
}

/** Mesajın gün bilgisi: günü ya da haftası belli ("set"), yalın gün adları ya da hiçbiri (boş küme) */
export function daysSaid(text: string): "set" | Set<number> {
  const folded = fold(text);
  if (DAY_SAID.some((r) => r.test(folded)) || saysDate(folded)) return "set";
  const words = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const pastWeek = (i: number) => i > 0 && words[i].startsWith("hafta") && PAST.has(words[i - 1]);
  const bare = new Set<number>();
  // Niteleyici ardından gelen bütün gün adlarını kapsar ("gelecek pazartesi 10-18, salı 12-20")
  let week = false;
  words.forEach((w, i) => {
    const day = dayOf(w);
    if (day === undefined) return;
    if (i > 0 && (QUALIFIER.has(words[i - 1]) || pastWeek(i - 1))) week = true;
    if (!week) bare.add(day);
  });
  // "Cuma Ayşe'yi geçen haftaki saatlerle yaz": geçen hafta saatleri anlatıyor, günü değil
  return bare.size ? bare : week || words.some((_, i) => pastWeek(i)) ? "set" : bare;
}

/** Mesajda söylenen hafta: 0 bu hafta, 1 gelecek hafta */
const weeksSaid = (folded: string): number[] => [...(/\bbu\s+hafta/.test(folded) ? [0] : []), ...(/\b(gelecek|onumuzdeki|sonraki|ertesi)\s+hafta|\bhaftaya\b/.test(folded) ? [1] : [])];

const hasDay = (text: string) => {
  const said = daysSaid(text);
  return said === "set" || said.size > 0;
};
const WEEK_TEXT = "Hangi hafta?";
const asksDay = (reply: string) => asks(reply, /^(“[^”]+” hangi gün|Hangi hafta)\?/, (x) => /\bhafta/.test(x) || hasDay(x));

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
  const oldest = Math.max(0, talk.length - USER_TURNS);
  let at = talk.length - 1;
  while (at >= oldest && !hasDay(talk[at].text)) at--;
  if (at < oldest) return null;
  const said = daysSaid(talk[at].text);
  if (said === "set") return null;

  const monday = weekStart(o.today);
  const nextMonday = addDays(monday, 7);
  const weeks = [weekDays(monday), weekDays(nextMonday)];
  const given = o.dates.flatMap((d) => weeks.flatMap((days, week) => (days.includes(d) ? [{ day: days.indexOf(d), week }] : [])));
  const open = [...said].filter((i) => given.some((g) => g.day === i) && (o.past ? weeks[0][i] <= o.today : weeks[0][i] === o.today)).sort((a, b) => a - b);
  if (!open.length) return null;

  const start = topicStart(talk, at, hasDay);
  if (talk.slice(start).some((t) => asksDay(t.reply)) || talk.slice(at).some((t) => hasCard(t.reply))) return null;
  const earlier = talk.slice(Math.min(start, oldest), at).findLast((t) => weeksSaid(t.text).length);
  if (earlier && given.every((g) => !open.includes(g.day) || weeksSaid(earlier.text).includes(g.week))) return null;

  const option = (label: string) => ({ label, value: label });
  const dayOption = (date: string, i: number, week: string) => option(`${date === o.today ? "Bugün" : week} ${DAY_NAMES[i]} (${dateText(date)})`);
  const [i] = open;
  return open.length === 1
    ? { field: "gun", text: `“${DAY_NAMES[i]}” hangi gün?`, options: [dayOption(weeks[0][i], i, "Bu hafta"), dayOption(weeks[1][i], i, "Gelecek hafta")] }
    : { field: "gun", text: WEEK_TEXT, options: [option(`Bu hafta (${weekLabel(monday)})`), option(`Gelecek hafta (${weekLabel(nextMonday)})`)] };
}

// ---------------------------------------------------------------- Ay

/** Doğası gereği her ay ödenen iş; "kiracı", "kiralık" ve "kiraz" değil */
const PAYMENT = /\bkira((s|y|n|d|m|lar)\w*)?\b|\b(maas|sgk|aidat|aboneli[kg])/;

/** Hatırlatıcı aylık ödeme mi: kira ve maaş türü, ödeme türlerinde adında kira, maaş, SGK, aidat ya da abonelik geçen */
export const paidMonthly = (tur: string, baslik: string): boolean => tur === "kira" || tur === "maas" || (tur !== "diger" && PAYMENT.test(fold(baslik)));

/** Kullanıcı tekrarı ya da tek dönemi kendisi söylemiş: sorulmaz */
const REPEAT_SAID = new RegExp(
  [
    String.raw`\bher\s+(ay(in|ki)?\b|hafta|yil|sene|donem|gun|uc|3|iki|2)`,
    String.raw`\bayda\b|\baylik|\bhaftalik|\byillik|\b(yilda|senede)\b`,
    String.raw`\b(tek|bir|bu|1)\s*(sefer|kez|kere|defa)`,
    String.raw`\b(tekrar|yinele|duzenli|surekli|yalniz|sadece)`,
    String.raw`\b(itibaren|baslayarak)\b`,
    String.raw`\b(bu|gelecek|onumuzdeki|sonraki)\s+(ay([ai]|in|ki|dan|da|lik)?|donem\w*)\b`,
  ].join("|"),
);
const MONTH_TEXT = "Her ay mı, yalnız bir kez mi?";
const asksMonth = (reply: string) => asks(reply, /^Her ay mı[?,]/, (x) => REPEAT_SAID.test(x));

/**
 * Ay bazlı değişiklik: şu aydan itibaren mi, yalnız bu ay mı. Bugünkü işlemlerde tek karşılığı aylık ödemenin
 * hatırlatıcısıdır (paidMonthly); ay bazlı ayar ve ücret işlemleri gelince aynı soruyu kullanır. `month`: ilk dönem
 * (YYYY-AA). Ödemeyi söyleyen en yeni mesajdan başlanır: başka konudaki "bu ay" sayılmaz; ödeme konuşmada geçmiyorsa, kullanıcı
 * tekrarı söylediyse ya da bu konuda soru sorulduysa null
 */
export function monthAmbiguity(o: { turns: readonly AssistantTurn[] | undefined; month: string }): Question | null {
  if (!o.turns?.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) return null;
  const talk = talkOf(o.turns);
  const pays = (text: string) => PAYMENT.test(text);
  const at = talk.findLastIndex((t) => pays(t.text));
  if (at < 0) return null;
  const topic = talk.slice(topicStart(talk, at, pays));
  if (topic.some((t) => REPEAT_SAID.test(t.text) || asksMonth(t.reply)) || talk.slice(at).some((t) => hasCard(t.reply))) return null;
  const label = `${MONTHS[Number(o.month.slice(5)) - 1]} ${o.month.slice(0, 4)}`;
  return { field: "tekrar", text: MONTH_TEXT, options: [`${label} ve sonraki her ay`, `Yalnız ${label}`].map((x) => ({ label: x, value: x })) };
}
