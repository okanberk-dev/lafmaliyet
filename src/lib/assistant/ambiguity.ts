/*
 * İşlem aracının göreli tarihi ve tekrarı (saf; tests/asistan-netlestirme.test.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme).
 * Asistan araca hazır tarih verir ("cuma" → 2026-12-18); yanlış haftayı seçtiyse kart da yanlış haftayla açılır. Burada
 * kullanıcının KENDİ sözüne bakılır: gün adı yalın söylenmişse ve o gün bu hafta geçmişse (ya da bugünse) iki hafta da
 * olabilir, kart açılmadan sorulur. Kullanıcının sözü verilmemişse (sesli kanal, testler) soru sorulmaz.
 *
 * Yalnız konuşmanın son kullanıcı mesajlarına bakılır, en yenisinden: tarih ya da hafta söyleyen mesaj konuyu kapatır, gün
 * adı geçmeyen mesaj ("Tuzla") bir öncekine bakdırır. Soru zaten sorulduysa ("ilki", "evet" gibi yanıt) yeniden sorulmaz.
 */

import { addDays, isCalendarDate } from "@/lib/reminders";
import { DAY_NAMES, weekDays, weekLabel, weekStart } from "@/lib/vardiya";

import type { AssistantTurn } from "./protocol";
import { QUESTION_MARK, type Question } from "./question";

/** En çok bu kadar kullanıcı mesajına bakılır (eski istek yeni isteğin günü sayılmasın) */
const USER_TURNS = 3;

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const MONTH_WORDS = MONTHS.map(fold).join("|");
/** "18 Aralık 2026" */
const dateText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** Gün adı ve ekleri ("cumaya", "salıyı", "perşembe günü"); çoğul ("cumaları") tekrar demektir, yalın gün sayılmaz */
const DAY_WORD = /^(pazartesi|sali|carsamba|persembe|cumartesi|cuma|pazar)(y[aei]|[aei]|n?in|[dt][ae](n|ki)?|ki)?$/;
const DAY_INDEX = new Map(DAY_NAMES.map((d, i) => [fold(d), i]));

/** Gün adından hemen önce gelince haftayı belirleyen sözcükler ("bu cuma", "gelecek salı", "her pazar") */
const QUALIFIER = new Set(["bu", "gelecek", "onumuzdeki", "gecen", "gecmis", "obur", "oteki", "sonraki", "onceki", "ertesi", "haftaya", "her", "bugun", "yarin", "dun"]);
/** Cümlenin herhangi bir yerinde haftayı söyleyen söz */
const WEEK_SAID = /\b(bu|gelecek|onumuzdeki|gecen|gecmis|obur|oteki|sonraki|onceki|ertesi)\s+hafta|\bhaftaya\b/;

/** Açık tarih: "18 Aralık", "18.12", "18/12/2026", "2026-12-18". "10-18" ve "10.30" saattir, tarih sayılmaz */
function saysDate(folded: string): boolean {
  if (new RegExp(`\\b\\d{1,2}\\s*(${MONTH_WORDS})`).test(folded) || /\b\d{4}-\d{2}-\d{2}\b/.test(folded) || /\bayin\s+\d{1,2}/.test(folded)) return true;
  return [...folded.matchAll(/(?<![\d.:/-])(\d{1,2})[./](\d{1,2})(?:[./](?:\d{2}|\d{4}))?(?![\d:-])/g)].some((m) => Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12);
}

/** Mesajın gün bilgisi: haftası belli ("set"), yalın gün adları ya da hiçbiri */
export function daysSaid(text: string): "set" | Set<number> {
  const folded = fold(text);
  if (WEEK_SAID.test(folded) || saysDate(folded)) return "set";
  const words = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const bare = new Set<number>();
  let qualified = false;
  words.forEach((w, i) => {
    const m = DAY_WORD.exec(w);
    if (!m) return;
    if (i > 0 && QUALIFIER.has(words[i - 1])) qualified = true;
    else bare.add(DAY_INDEX.get(m[1])!);
  });
  return bare.size ? bare : qualified ? "set" : bare;
}

/** Son kullanıcı mesajları, en yenisi önce; her biriyle birlikte ondan SONRA gelen asistan yanıtları */
function recentUserTurns(turns: readonly AssistantTurn[]): { text: string; repliesAfter: string[] }[] {
  const out: { text: string; repliesAfter: string[] }[] = [];
  const replies: string[] = [];
  for (let i = turns.length - 1; i >= 0 && out.length < USER_TURNS; i--) {
    if (turns[i].role === "assistant") replies.push(turns[i].text);
    else out.push({ text: turns[i].text, repliesAfter: [...replies] });
  }
  return out;
}

const asked = (replies: readonly string[], option: string) => replies.some((r) => r.includes(QUESTION_MARK) && r.includes(option));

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
  const monday = weekStart(o.today);
  const nextMonday = addDays(monday, 7);
  const thisWeek = weekDays(monday);
  const nextWeek = weekDays(nextMonday);
  const given = new Set(o.dates.flatMap((d) => [thisWeek.indexOf(d), nextWeek.indexOf(d)]).filter((i) => i >= 0));
  for (const turn of recentUserTurns(o.turns)) {
    const said = daysSaid(turn.text);
    if (said === "set") return null;
    if (!said.size) continue;
    const open = [...said].filter((i) => given.has(i) && (o.past ? thisWeek[i] <= o.today : thisWeek[i] === o.today)).sort((a, b) => a - b);
    if (!open.length) return null;
    const option = (label: string) => ({ label, value: label });
    const dayOption = (date: string, i: number, week: string) => option(`${date === o.today ? "Bugün" : week} ${DAY_NAMES[i]} (${dateText(date)})`);
    const question: Question =
      open.length === 1
        ? { field: "gun", text: `“${DAY_NAMES[open[0]]}” hangi gün?`, options: [dayOption(thisWeek[open[0]], open[0], "Bu hafta"), dayOption(nextWeek[open[0]], open[0], "Gelecek hafta")] }
        : { field: "gun", text: "Hangi hafta?", options: [option(`Bu hafta (${weekLabel(monday)})`), option(`Gelecek hafta (${weekLabel(nextMonday)})`)] };
    return asked(turn.repliesAfter, question.options[0].value) ? null : question;
  }
  return null;
}

/** Kullanıcı tekrarı ya da tek dönemi kendisi söylemiş: sorulmaz */
const REPEAT_SAID =
  /\bher\s+(ay|hafta|yil|donem|gun|uc|3)|\bayda\b|\baylik|\bhaftalik|\byillik|\byilda\b|\btek\s+sefer|\bbir\s+(kez|kere|defa|seferlik)|\bbir\s*kereye|\btekrar|\bitibaren\b|\bbaslayarak\b|\bduzenli|\bsurekli|\byalniz|\bsadece|\bbu\s+ay|\bbu\s+donem|\bgelecek\s+ay(in|ki)?\b/;

/**
 * Ay bazlı değişiklik: şu aydan itibaren mi, yalnız bu ay mı. Bugünkü işlemlerde tek karşılığı aylık ödemenin
 * hatırlatıcısıdır (kira, maaş, SGK, aidat, abonelik); ay bazlı ayar ve ücret işlemleri gelince aynı soruyu kullanır.
 * `month`: ilk dönem (YYYY-AA). Kullanıcı tekrarı kendisi söylediyse ya da soru sorulduysa null
 */
export function monthAmbiguity(o: { turns: readonly AssistantTurn[] | undefined; month: string }): Question | null {
  const recent = o.turns ? recentUserTurns(o.turns) : [];
  if (!recent.length || !/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) return null;
  const label = `${MONTHS[Number(o.month.slice(5)) - 1]} ${o.month.slice(0, 4)}`;
  const options = [`${label} ve sonraki her ay`, `Yalnız ${label}`].map((x) => ({ label: x, value: x }));
  if (recent.some((t) => REPEAT_SAID.test(fold(t.text))) || asked(recent[recent.length - 1].repliesAfter, options[1].value)) return null;
  return { field: "tekrar", text: "Her ay mı, yalnız bir kez mi?", options };
}
