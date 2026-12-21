/*
 * İşlem aracının göreli tarihi ve tekrarı (saf; tests/asistan-netlestirme.test.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme).
 * Asistan araca hazır tarih verir ("cuma" → 2026-12-18). Kart tarihi ve tekrarı gösterir, onay ister; bu yüzden soru yalnız
 * TANINAN SADE İSTEKTE çıkar, gerisinde kart açılır. Hafta ve ay için aynı üç koşul, hepsi gerekli:
 *
 * 1. İstek sadedir: HER sözcüğü aşağıdaki listededir ya da işlemin adıdır (kişi, şube, başlık). Listede olmayan tek sözcük
 *    ("dahaki", "çalıştı", "depozito") = kart; onlar için ayrı kural yazılmaz.
 * 2. Konuşmanın öncesinde zaman konuşulmamıştır (asistanın yanıtı, sorusu ve kartı da sayılır).
 * 3. Gün gerçekten iki haftaya uyuyor / ödeme aylık (çağıran: paidMonthly).
 */

import { addDays, isCalendarDate } from "@/lib/reminders";
import { DAY_NAMES, weekDays, weekLabel, weekStart } from "@/lib/vardiya";

import type { AssistantTurn } from "./protocol";
import { QUESTION_MARK, type Question } from "./question";

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    // "cuma'ya", "Deniz'i", "Ocak'ta"; sayının eki ("5'inde") ayrı kalır
    .replace(/(\p{L})['’](?=\p{L})/gu, "$1");

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const MONTH = `(?:${MONTHS.map(fold).join("|")})`;
/** "18 Aralık 2026" */
const dateText = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

// ---------------------------------------------------------------- Sade istek

/** Sade isteğin sözlüğü: olduğu gibi geçen sözler, sonra ek alan adlar. Yeni söz eklemek yeni soru demektir */
const WORDS = new Set(
  ("ve ile de da icin bana lutfen merhaba selam gunu gunun gunune gununun izinli yaz yazin yazalim ekle ekleyin ekleyelim koy koyalim yap yapalim yapsin " +
    "olsun gelsin calissin baslasin acsin kapatsin bosalt sil kaldir kur hatirlat hatirlatsin").split(" "),
);
const NOUNS =
  ("vardiya saat acilis kapanis hatirlatici hatirlatma fatura odeme tutar vergi elektrik su dogalgaz internet telefon kasa sayim randevu toplanti " +
    "kira maas sgk prim aidat abonelik abonelig depo dukkan magaza ofis site personel yazilim adobe google microsoft spotify netflix canva").split(" ");
const SUFFIX = /^(?:[ys]?[iuae]|s?[iu]n(?:[iuae]|d[ae]|in)?|n[iu]n|[dt][ae]n?|y?l[ae]|l[ae]r(?:[iu](?:n[iuae])?)?)?$/;
const isForm = (word: string, stems: readonly string[]) => stems.some((s) => word.startsWith(s) && SUFFIX.test(word.slice(s.length)));

const DAYS = DAY_NAMES.map(fold);
/** Kısa gün adları; "Sal", "Per" ve "Paz" başka sözle karışır (onlarda kart açılır) */
const SHORT_DAYS: Record<string, string> = { pzt: "pazartesi", car: "carsamba", cum: "cuma", cmt: "cumartesi" };
const DAY_WORD = new RegExp(`^(${[...DAYS].sort((a, b) => b.length - a.length).join("|")})(?:y?[aei]|n?in|d[ae])?$`);
/** Yalın gün adının sırası ("cumaya" → 4); çoğulu ve iyeliklisi ("cumaları", "ayın son cuması") yalın değildir */
const dayOf = (word: string) => DAYS.indexOf(DAY_WORD.exec(word)?.[1] ?? SHORT_DAYS[word]);

const HOUR = String.raw`(?:[01]?\d|2[0-4])(?::[0-5]\d|\.(?:00|15|30|45))?`;
/** Vardiyanın saati: "10-18", "12.00 - 20.00", "10'dan 18'e" */
const HOURS = new RegExp(String.raw`(?<![\d./:-])${HOUR}(?:\s?[-–]\s?|['’]?[dt][ae]n\s)${HOUR}(?:['’]?y?[ae])?(?![\p{L}\d/:'’-]|\.\d)`, "gu");
/** Tutar: "12.000", "30000", "12 bin", "400 TL"; yalnız sayı ("22", "2027") değil */
const AMOUNT = /(?<![\d./:-])(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?(?:\s?(?:tl|lira|₺))?|\d{5,6}|\d+(?:,\d{1,2})?\s?(?:bin|tl|lira|₺)(?:\s?(?:tl|lira))?)(?![\p{L}\d/'’-]|[.,]\d)/gu;
/** Ödemenin tek günü: "5 Ocak'ta", "ayın 5'inde" */
const PAY_DAY = new RegExp(String.raw`(?<![\d./:-])(?:\d{1,2}\s${MONTH}(?:[dty]?[ae])?|ayin\s\d{1,2}['’]?s?[iu](?:nd?[ae])?)(?!\p{L})`, "u");

/** Konuşulmuş zaman: gün, hafta, tarih (hafta sorusu); tekrar ve dönem (ay sorusu). Fazla tanımak zararsızdır: kart açılır */
const CASE = String.raw`(?:[yn]?[aeiu]n?|n[iu]n|d[ae]n?|k[iu]\w*|l[ae]r\w*|l[iu]k\w*)?`;
const DAY_TALK = new RegExp(
  String.raw`\b(?:(?:${DAYS.join("|")}|gun|bugun|dun|yarin|aksam|sabah|gece|ay|yil)${CASE}|(?:${DAYS.join("|")})s[iu]\w*|pzt|sal|car|per|cum|cmt|paz|hafta\w*|ogle\w*|simdi|yilbasi\w*|${MONTH}\w*)\b` +
    String.raw`|\b\d{1,2}[./](?:0?[1-9]|1[0-2])(?!\d)|\b\d{1,2}-\d{1,2}-\d{4}\b|\b\d{4}-\d{2}-\d{2}\b`,
);
const REPEAT_TALK = new RegExp(String.raw`\b(?:her|hep|(?:ay|yil)${CASE}|tekrar\w*|yinele\w*|sefer\w*|kez|kere\w*|defa\w*|donem\w*|sene\w*|hafta\w*|duzenli|surekli|devamli|periyodik|${MONTH}\w*)\b`);

/**
 * Kullanıcının isteği, sadeleştirilmiş (koşul 1 ve 2); sade değilse ya da zaman konuşulmuşsa null. İstek son mesajdır; önceki
 * mesaj ancak kendisi de sadeyse ve araya kart ya da soru girmediyse eklenir ("Deniz'i cuma yaz" > "12-20")
 */
function plainRequest(turns: readonly AssistantTurn[] | undefined, names: readonly string[], numbers: readonly RegExp[], talk: RegExp, isDay: (word: string) => boolean): string | null {
  // Zaman söyleyen ad (başlık "Her cuma kasa sayımı") isteği sade yapmaz
  const own = names.map(fold).filter((n) => !talk.test(n)).flatMap((n) => n.split(/[^\p{L}]+/u)).filter((n) => n.length > 1);
  const plain = (text: string) =>
    numbers
      .reduce((t, r) => t.replace(r, " "), text)
      .split(/[\s,.;:!()–-]+/)
      .every((w) => !w || WORDS.has(w) || isDay(w) || isForm(w, NOUNS) || isForm(w, own));
  const request: string[] = [];
  let open = true;
  for (const { role, text } of [...(turns ?? [])].reverse()) {
    const said = fold(text);
    if (role === "user" ? !plain(said) : text.includes("[Onay kartı:") || text.includes(QUESTION_MARK)) open = false;
    if (open && role === "user") request.unshift(said);
    else if (!request.length || talk.test(said)) return null;
  }
  return request.join(" ");
}

// ---------------------------------------------------------------- Hafta

export interface WeekAmbiguityInput {
  /** Konuşma (soru ve yanıtlar sırayla; sonuncusu yeni soru). Verilmezse (sesli kanal) sorulmaz */
  turns: readonly AssistantTurn[] | undefined;
  /** Asistanın araca verdiği günler */
  dates: readonly string[];
  /** Bugünün iş günü (asistanın bildiği "bugün") */
  today: string;
  /** Geçmiş gün de yazılabilir mi: vardiyada evet (geçen güne düzeltme); hatırlatıcıda hayır, yalnız bugünün adı belirsizdir */
  past: boolean;
  /** İşlemin adları: araca verilen kişi ve başlık, şubeler */
  names: readonly string[];
}

/**
 * Gün adı hafta sınırında mı: sade istekteki gün bu hafta geçtiyse ya da bugünse ve asistanın verdiği tarihler bu haftanın ya da
 * gelecek haftanın içindeyse soru. Tek gün belirsizse seçenekler gün, birden çoksa hafta
 */
export function weekAmbiguity(o: WeekAmbiguityInput): Question | null {
  const request = isCalendarDate(o.today) ? plainRequest(o.turns, o.names, [HOURS, AMOUNT], DAY_TALK, (w) => dayOf(w) >= 0) : null;
  if (!request) return null;
  const said = new Set(request.split(/[^\p{L}]+/u).map(dayOf));
  const mondays = [weekStart(o.today), addDays(weekStart(o.today), 7)];
  const weeks = mondays.map(weekDays);
  // İki haftaya yayılan günlerin ("cumartesi, pazar, pazartesi") haftasını sıraları söyler
  const chosen = weeks.find((days) => o.dates.every((d) => days.includes(d)));
  const open = DAYS.flatMap((_, i) => (said.has(i) && chosen && o.dates.includes(chosen[i]) && (o.past ? weeks[0][i] <= o.today : weeks[0][i] === o.today) ? [i] : []));
  if (!open.length) return null;

  const option = (label: string) => ({ label, value: label });
  const dayOption = (date: string, i: number, week: string) => option(`${date === o.today ? "Bugün" : week} ${DAY_NAMES[i]} (${dateText(date)})`);
  const [i] = open;
  return open.length === 1
    ? { field: "gun", text: `“${DAY_NAMES[i]}” hangi gün?`, options: [dayOption(weeks[0][i], i, "Bu hafta"), dayOption(weeks[1][i], i, "Gelecek hafta")] }
    : { field: "gun", text: "Hangi hafta?", options: [option(`Bu hafta (${weekLabel(mondays[0])})`), option(`Gelecek hafta (${weekLabel(mondays[1])})`)] };
}

// ---------------------------------------------------------------- Ay

/** Doğası gereği her ay ödenen iş; "kiracı", "kiralık" ve "kiraz" değil */
const PAYMENT = /\bkira((s|y|n|d|m|lar)\w*)?\b|\bmaas|\bsgk|\baidat|\baboneli[kg]/;

/** Hatırlatıcı aylık ödeme mi: kira ve maaş türü, ödeme türlerinde adında kira, maaş, SGK, aidat ya da abonelik geçen */
export const paidMonthly = (tur: string, baslik: string): boolean => tur === "kira" || tur === "maas" || (tur !== "diger" && PAYMENT.test(fold(baslik)));

/** Ücret değişikliği (AS1-5): maaş, ücret, yevmiye ya da zam söylenmiş */
export const PAY_CHANGE = /\bmaas|\bucret|\byevmiye|\bzam(?:[imdlt]\w*)?\b/;
/** Ücret isteğinin sade sözleri (yalnız ücret kartı; hatırlatıcının sözlüğü değişmez): "Ahmet'in net maaşı 40 bin olsun" */
export const PAY_WORDS: readonly string[] = ["maas", "ucret", "yevmiye", "zam", "net", "gunluk", "ek", "yeni", "artir", "yukselt", "dusur", "indir", "guncelle", "degistir", "olarak"];

/** "bu ay", "bu aya", "bu ayki", "bu aylık"; "bu ayar" değil */
const THIS_MONTH = String.raw`bu\s+ay(?:a|da|ki|in|lik|ligina|ligine)?\b`;
/**
 * Kapsamı AÇIKÇA söyleyen sözler (ücret ve ay bazlı ayar; plan § 4.4). Süreklilik: "itibaren", "itibarıyla", "başlayarak",
 * "her ay", "sonraki (her) aylar", "ve sonrası", "bundan sonra", "bundan böyle", "artık", "kalıcı". Tekillik: "yalnız",
 * "yalnızca", "sadece" ya da "sırf"ın hemen ardından "bu ay" ya da ay adı, "bu aya / Ocak'a özel", "bir / tek / bu seferlik".
 * Çıplak "bu ay" ve ay adı (hangi ay, kapsam değil), "ayda" ve "aylık" (ayarın ya da ücretin adı: "yemek kartı ayda gün"),
 * tek başına "her" ("her zamanki gibi") ve "sadece" ("sadece KDV'yi") kapsam söylemez: soru gelir
 */
const SCOPE_TALK = new RegExp(
  String.raw`\b(?:itibar(?:en|iyla|i\s+ile)|baslayarak|bundan\s+(?:sonra|boyle)|artik|kalici\w*|her\s+ay(?:in|da|a)?|ve\s+sonrasi|` +
    String.raw`(?:sonraki|gelecek|onumuzdeki|ileriki)\s+(?:her\s+ay|aylar\w*)|(?:yalniz|yalnizca|sadece|sirf)\s+(?:${THIS_MONTH}|${MONTH}\w*)|` +
    String.raw`(?:${THIS_MONTH}|${MONTH}\w*)\s+ozel|(?:bir|tek|bu)\s+(?:sefer|kere|defa)lik\w*)\b`,
);

/**
 * Ücretin kapsamı (AS1-5; docs/planlar/asistan-2.md § 4.4: ay bazlı değişiklikte ZORUNLU soru). Yüksek riskli işte sade istek
 * şartı yoktur: son onay kartından sonraki kullanıcı sözlerinde ücret konuşulmuş ama kapsam açıkça (SCOPE_TALK) söylenmemişse
 * soru gelir; modelin seçtiği kapsamla kart açılmaz. Önceki kartın kapsamı yeni isteğe taşınmaz. Konuşmayı vermeyen kanalda
 * (sesli; ücret kartı orada yok) sorulmaz
 */
function payScopeAmbiguity(turns: readonly AssistantTurn[] | undefined, month: string, topic: RegExp, text = "Yeni ücret hangi aylarda geçerli?"): Question | null {
  if (!turns) return null;
  const users: string[] = [];
  for (const { role, text } of [...turns].reverse()) {
    if (role === "user") users.push(fold(text));
    else if (text.includes("[Onay kartı:")) break;
  }
  const said = users.join(" ");
  if (!topic.test(said) || SCOPE_TALK.test(said)) return null;
  const label = `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  const options = [`${label} ve sonraki her ay`, `Yalnız ${label}`].map((x) => ({ label: x, value: x }));
  return { field: "kapsam", text, options };
}

/**
 * Ay bazlı ayarın konusu (AS1-6, aylik_ayar_degistir): kartın kendisi her zaman bir ayarı değiştirir, bu yüzden kullanıcının
 * son karttan sonraki herhangi bir sözü konudur; kapsam açıkça (SCOPE_TALK) söylenmediyse soru gelir
 */
export const SETTING_CHANGE = /\S/;
/** Ay bazlı ayarın kapsam sorusunun metni (seçenekler ücretinkiyle aynı) */
export const SETTING_SCOPE_QUESTION = "Yeni değer hangi aylarda geçerli?";

/**
 * Ay bazlı değişiklik: şu aydan itibaren mi, yalnız bu ay mı. Aylık ödemenin hatırlatıcısı (paidMonthly) ve ücret
 * değişikliği (AS1-5, personel_ucret_degistir) kullanır. `month`: ilk dönem (YYYY-AA). Hatırlatıcıda `names` yalnız
 * şubelerdir: başlığı asistan kullanıcının sözünden yazar, "kira depozitosu" ve "gecikmiş kira" sade görünürdü. Ücrette
 * kişinin kayıttaki adı ve PAY_WORDS da verilir; `topic` ücretin sözü (PAY_CHANGE). Verilmezse hatırlatıcının kuralı (PAYMENT).
 * Ay bazlı ayar (AS1-6, aylik_ayar_degistir) ücretin yolunu `topic` SETTING_CHANGE ve kendi soru metniyle (`question`) kullanır
 */
export function monthAmbiguity(o: { turns: readonly AssistantTurn[] | undefined; month: string; names: readonly string[]; topic?: RegExp; question?: string }): Question | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) return null;
  if (o.topic) return payScopeAmbiguity(o.turns, o.month, o.topic, o.question);
  const request = plainRequest(o.turns, o.names, [PAY_DAY, AMOUNT], REPEAT_TALK, () => false);
  if (!request || !(o.topic ?? PAYMENT).test(request)) return null;
  const label = `${MONTHS[Number(o.month.slice(5)) - 1]} ${o.month.slice(0, 4)}`;
  const options = [`${label} ve sonraki her ay`, `Yalnız ${label}`].map((x) => ({ label: x, value: x }));
  // Ücrette soru kapsamı sorar (seçenekler aynı); hatırlatıcınınki değişmez
  return o.topic ? { field: "kapsam", text: "Yeni ücret hangi aylarda geçerli?", options } : { field: "tekrar", text: "Her ay mı, yalnız bir kez mi?", options };
}
