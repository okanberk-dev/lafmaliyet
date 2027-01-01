/*
 * İşlem aracının göreli tarihi ve tekrarı (saf; tests/asistan-netlestirme.test.ts; docs/ASISTAN-ISLEMLER.md › Netleştirme).
 * Asistan araca hazır tarih verir ("cuma" → 2026-12-18). Kart tarihi ve tekrarı gösterir, onay ister; bu yüzden soru yalnız
 * TANINAN SADE İSTEKTE çıkar, gerisinde kart açılır. Hafta ve ay için aynı üç koşul, hepsi gerekli:
 *
 * 1. İstek sadedir: HER sözcüğü aşağıdaki listededir ya da işlemin adıdır (kişi, şube, başlık). Listede olmayan tek sözcük
 *    ("dahaki", "çalıştı", "depozito") = kart; onlar için ayrı kural yazılmaz.
 * 2. Konuşmanın öncesinde zaman konuşulmamıştır (asistanın yanıtı, sorusu ve kartı da sayılır).
 * 3. Gün gerçekten iki haftaya uyuyor / ödeme aylık (çağıran: paidMonthly).
 *
 * `dil` kişinin panel dilidir: soru ve seçenekler o dilde yazılır. İngilizcede sade istek İngilizce de tanınır (Türkçe
 * yazılan istek orada da tanınır); Türkçe paneldekinin tanıdığı sözler ve soruları hiç değişmez. İngilizce sözler: EN.
 */

import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { addDays, isCalendarDate } from "@/lib/reminders";
import { DAY_NAMES, gunAdlari, weekDays, weekLabel, weekStart } from "@/lib/vardiya";

import { kartSatiriVar } from "./kart-satiri";
import { onizlemeMetin } from "./onizleme-metin";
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

// dil-sabit: söz tanıma
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const MONTH = `(?:${MONTHS.map(fold).join("|")})`;

// ---------------------------------------------------------------- Sade istek

/** Sade isteğin sözlüğü: olduğu gibi geçen sözler, sonra ek alan adlar. Yeni söz eklemek yeni soru demektir */
const WORDS = new Set(
  // dil-sabit: söz tanıma
  ("ve ile de da icin bana lutfen merhaba selam gunu gunun gunune gununun izinli yaz yazin yazalim ekle ekleyin ekleyelim koy koyalim yap yapalim yapsin " +
    // dil-sabit: söz tanıma
    "olsun gelsin calissin baslasin acsin kapatsin bosalt sil kaldir kur hatirlat hatirlatsin").split(" "),
);
const NOUNS =
  // dil-sabit: söz tanıma
  ("vardiya saat acilis kapanis hatirlatici hatirlatma fatura odeme tutar vergi elektrik su dogalgaz internet telefon kasa sayim randevu toplanti " +
    // dil-sabit: söz tanıma
    "kira maas sgk prim aidat abonelik abonelig depo dukkan magaza ofis site personel yazilim adobe google microsoft spotify netflix canva").split(" ");
const SUFFIX = /^(?:[ys]?[iuae]|s?[iu]n(?:[iuae]|d[ae]|in)?|n[iu]n|[dt][ae]n?|y?l[ae]|l[ae]r(?:[iu](?:n[iuae])?)?)?$/;
const isForm = (word: string, stems: readonly string[]) => stems.some((s) => word.startsWith(s) && SUFFIX.test(word.slice(s.length)));

// dil-sabit: söz tanıma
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

/** İngilizce istek sözleri; Türkçedekiyle aynı ölçüler. Karışan kısa adlar ("sat", "sun") ve çoğul gün ("fridays") yok */
const MONTH_EN = "(?:january|february|march|april|may|june|july|august|september|october|november|december)";
const DAYS_EN = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const SHORT_DAYS_EN: Record<string, number> = { mon: 0, tue: 1, tues: 1, wed: 2, thu: 3, thur: 3, thurs: 3, fri: 4 };
const CLOCK_EN = String.raw`(?:[01]?\d|2[0-4])(?:[:.][0-5]\d)?(?:\s?[ap]m)?`;
const THIS_MONTH_EN = String.raw`(?:this\s+month|${MONTH_EN}(?:\s+\d{4})?)`;
const EN = {
  words: new Set(
    ("and with for to on at in from until the a an my me please hi hello put add write set schedule enter make let work works working start starts " +
      "open opens close closes clear remove delete create remind off day leave plan is has").split(" "),
  ),
  nouns:
    ("shift hour opening closing reminder invoice bill payment amount tax electricity water gas internet phone till count appointment meeting " +
      // dil-sabit: söz tanıma
      "rent salary wage sgk premium fee subscription membership storage warehouse shop store office website staff software adobe google microsoft spotify netflix canva").split(" "),
  dayOf: (word: string) => (DAYS_EN.includes(word) ? DAYS_EN.indexOf(word) : (SHORT_DAYS_EN[word] ?? -1)),
  hours: new RegExp(String.raw`(?<![\d./:-])${CLOCK_EN}(?:\s?[-–]\s?|\s(?:to|until|till)\s)${CLOCK_EN}(?![\p{L}\d/:-])`, "gu"),
  amount: /(?<![\d./:-])(?:₺\s?)?(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{5,6}|\d+(?:\.\d{1,2})?\s?(?:k|thousand|tl|lira|₺))(?:\s?(?:tl|lira|₺))?(?![\p{L}\d/-]|[.,]\d)/gu,
  payDay: new RegExp(String.raw`(?<![\d./:-])(?:\d{1,2}(?:st|nd|rd|th)?\s(?:of\s)?(?:${MONTH_EN}|(?:the|each)\smonth)|${MONTH_EN}\s\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th))(?!\p{L})`, "gu"),
  dayTalk: new RegExp(String.raw`\b(?:(?:${DAYS_EN.join("|")})s?|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun|today|tonight|tomorrow|yesterday|mornings?|afternoons?|evenings?|nights?|noon|days?|weeks?|weekend\w*|months?|years?|now|${MONTH_EN})\b`),
  repeatTalk: new RegExp(String.raw`\b(?:every|each|always|once|one-?off|times?|repeat\w*|recur\w*|regular\w*|period\w*|weeks?|weekly|months?|monthly|years?|yearly|annual\w*|${MONTH_EN})\b`),
  payment: /\brent\b|\bsalar(?:y|ies)\b|\bwages?\b|\bsgk\b|\bsubscriptions?\b|\bmembership/,
  payChange: /\bsalar(?:y|ies)\b|\bwages?\b|\bpay\b|\bpaid\b|\bpayroll\b|\braise\b|\bpay\s?rise\b|\bdaily\s+rate\b/,
  /** Kapsamı açıkça söyleyen sözler; çıplak "this month" ve ay adı (hangi ay), "from 40000 to 45000" kapsam söylemez */
  scopeTalk: new RegExp(
    String.raw`\b(?:from\s+(?:now\s+on|then\s+on|next\s+month|${THIS_MONTH_EN})|(?:starting|beginning|effective)\s+(?:(?:from|in|with)\s+)?(?:now|next\s+month|${THIS_MONTH_EN})|as\s+of|onwards?|` +
      String.raw`going\s+forward|permanent\w*|(?:every|each)\s+(?:later\s+|following\s+)?month|(?:all\s+)?(?:later|following|subsequent|future)\s+months|` +
      String.raw`(?:only|just)\s+(?:for\s+|in\s+)?${THIS_MONTH_EN}|${THIS_MONTH_EN}\s+only|one-?\s?(?:off|time)|(?:just\s+)?this\s+once)\b`,
  ),
} as const;
const ikisi = (dil: Dil, tr: RegExp, en: RegExp) => ({ test: (metin: string) => tr.test(metin) || (dil === "en" && en.test(metin)) });

/**
 * Kullanıcının isteği, sadeleştirilmiş (koşul 1 ve 2); sade değilse ya da zaman konuşulmuşsa null. İstek son mesajdır; önceki
 * mesaj ancak kendisi de sadeyse ve araya kart ya da soru girmediyse eklenir ("Deniz'i cuma yaz" > "12-20")
 */
function plainRequest(turns: readonly AssistantTurn[] | undefined, names: readonly string[], numbers: readonly RegExp[], talk: Pick<RegExp, "test">, isDay: (word: string) => boolean, dil: Dil): string | null {
  // Zaman söyleyen ad (başlık "Her cuma kasa sayımı") isteği sade yapmaz
  const own = names.map(fold).filter((n) => !talk.test(n)).flatMap((n) => n.split(/[^\p{L}]+/u)).filter((n) => n.length > 1);
  const plain = (text: string) =>
    numbers
      .reduce((t, r) => t.replace(r, " "), text)
      .split(/[\s,.;:!()–-]+/)
      .every((w) => !w || WORDS.has(w) || isDay(w) || isForm(w, NOUNS) || isForm(w, own) || (dil === "en" && (EN.words.has(w) || [...EN.nouns, ...own].some((ad) => w === ad || w === `${ad}s`))));
  const request: string[] = [];
  let open = true;
  for (const { role, text } of [...(turns ?? [])].reverse()) {
    const said = fold(text);
    // dil-sabit: geçmiş satırı, iki dilde aynı
    if (role === "user" ? !plain(said) : kartSatiriVar(text) || text.includes(QUESTION_MARK)) open = false;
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
  /** Kişinin panel dili; verilmezse Türkçe */
  dil?: Dil;
}

/**
 * Gün adı hafta sınırında mı: sade istekteki gün bu hafta geçtiyse ya da bugünse ve asistanın verdiği tarihler bu haftanın ya da
 * gelecek haftanın içindeyse soru. Tek gün belirsizse seçenekler gün, birden çoksa hafta
 */
export function weekAmbiguity(o: WeekAmbiguityInput): Question | null {
  const dil = o.dil ?? "tr";
  const gunSirasi = (w: string) => (dayOf(w) >= 0 || dil === "tr" ? dayOf(w) : EN.dayOf(w));
  const request = isCalendarDate(o.today)
    ? plainRequest(o.turns, o.names, dil === "en" ? [EN.hours, EN.amount, HOURS, AMOUNT] : [HOURS, AMOUNT], ikisi(dil, DAY_TALK, EN.dayTalk), (w) => gunSirasi(w) >= 0, dil)
    : null;
  if (!request) return null;
  const said = new Set(request.split(/[^\p{L}]+/u).map(gunSirasi));
  const mondays = [weekStart(o.today), addDays(weekStart(o.today), 7)];
  const weeks = mondays.map(weekDays);
  // İki haftaya yayılan günlerin ("cumartesi, pazar, pazartesi") haftasını sıraları söyler
  const chosen = weeks.find((days) => o.dates.every((d) => days.includes(d)));
  const open = DAYS.flatMap((_, i) => (said.has(i) && chosen && o.dates.includes(chosen[i]) && (o.past ? weeks[0][i] <= o.today : weeks[0][i] === o.today) ? [i] : []));
  if (!open.length) return null;

  const option = (label: string) => ({ label, value: label });
  const m = onizlemeMetin(dil).netlestirme;
  const gun = gunAdlari(dil);
  const { uzunTarih } = ortakBicim(dil);
  const dayOption = (date: string, i: number, week: (gun: string, tarih: string) => string) => option((date === o.today ? m.bugun : week)(gun[i], uzunTarih(date)));
  const [i] = open;
  return open.length === 1
    ? { field: "gun", text: m.hangiGun(gun[i]), options: [dayOption(weeks[0][i], i, m.buHaftaGun), dayOption(weeks[1][i], i, m.gelecekHaftaGun)] }
    : { field: "gun", text: m.hangiHafta, options: [option(m.buHafta(weekLabel(mondays[0], dil))), option(m.gelecekHafta(weekLabel(mondays[1], dil)))] };
}

// ---------------------------------------------------------------- Ay

/** Doğası gereği her ay ödenen iş; "kiracı", "kiralık" ve "kiraz" değil */
const PAYMENT = /\bkira((s|y|n|d|m|lar)\w*)?\b|\bmaas|\bsgk|\baidat|\baboneli[kg]/;

/** Hatırlatıcı aylık ödeme mi: kira ve maaş türü, ödeme türlerinde adında kira, maaş, SGK, aidat ya da abonelik geçen */
export const paidMonthly = (tur: string, baslik: string, dil: Dil = "tr"): boolean => tur === "kira" || tur === "maas" || (tur !== "diger" && ikisi(dil, PAYMENT, EN.payment).test(fold(baslik)));

/** Başlıkta geçen sözün hatırlatıcı türleri; sözü geçmeyen başlık her ödeme türünde olabilir */
// dil-sabit: söz tanıma
const TUR_SOZU: readonly (readonly [RegExp, readonly string[]])[] = [
  [/\bkira((s|y|n|d|m|lar)\w*)?\b|\brent\b/, ["kira"]],
  [/\bmaas|\bsalar(?:y|ies)\b|\bwages?\b/, ["maas"]],
  [/\bucret/, ["maas", "odeme"]],
  [/\bkdv|\bvergi|\bstopaj|\bmuhtasar|\bbeyanname|\bvat\b|\btax/, ["vergi"]],
  [/\bsgk|\bbagkur/, ["vergi", "odeme"]],
  [/\bfatura|\b(?:invoice|bill)s?\b/, ["fatura", "odeme"]],
];

/** Hatırlatıcının türü başlığıyla çelişmiyor mu: türü kişi söylemez, model yazar ("KDV" maaş olamaz, "Baca temizliği" kira olamaz) */
export function turuTutuyor(tur: string, baslik: string): boolean {
  const ad = fold(baslik);
  const olur = TUR_SOZU.filter(([r]) => r.test(ad)).flatMap(([, t]) => t);
  return olur.length ? olur.includes(tur) : !["kira", "maas", "vergi"].includes(tur);
}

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

/** "Kasım 2026 ve sonraki her ay", "Yalnız Kasım 2026" */
function aySecenekleri(month: string, dil: Dil): Question["options"] {
  const m = onizlemeMetin(dil).netlestirme;
  const label = ortakBicim(dil).monthLabel(month);
  return [m.sonrakiHerAy(label), m.yalniz(label)].map((x) => ({ label: x, value: x }));
}

/**
 * Ücretin kapsamı (AS1-5; docs/planlar/asistan-2.md § 4.4: ay bazlı değişiklikte ZORUNLU soru). Yüksek riskli işte sade istek
 * şartı yoktur: son onay kartından sonraki kullanıcı sözlerinde ücret konuşulmuş ama kapsam açıkça (SCOPE_TALK) söylenmemişse
 * soru gelir; modelin seçtiği kapsamla kart açılmaz. Önceki kartın kapsamı yeni isteğe taşınmaz. Konuşmayı vermeyen kanalda
 * (sesli; ücret kartı orada yok) sorulmaz
 */
function payScopeAmbiguity(turns: readonly AssistantTurn[] | undefined, month: string, topic: RegExp, text: string | undefined, dil: Dil): Question | null {
  if (!turns) return null;
  const users: string[] = [];
  for (const { role, text } of [...turns].reverse()) {
    if (role === "user") users.push(fold(text));
    else if (kartSatiriVar(text)) break;
  }
  const said = users.join(" ");
  if (!ikisi(dil, topic, EN.payChange).test(said) || ikisi(dil, SCOPE_TALK, EN.scopeTalk).test(said)) return null;
  return { field: "kapsam", text: text ?? onizlemeMetin(dil).netlestirme.ucretKapsami, options: aySecenekleri(month, dil) };
}

/**
 * Ay bazlı ayarın konusu (AS1-6, aylik_ayar_degistir): kartın kendisi her zaman bir ayarı değiştirir, bu yüzden kullanıcının
 * son karttan sonraki herhangi bir sözü konudur; kapsam açıkça (SCOPE_TALK) söylenmediyse soru gelir
 */
export const SETTING_CHANGE = /\S/;
/** Ay bazlı ayarın kapsam sorusunun metni (seçenekler ücretinkiyle aynı) */
export const settingScopeQuestion = (dil: Dil = "tr"): string => onizlemeMetin(dil).netlestirme.ayarKapsami;

/**
 * Ay bazlı değişiklik: şu aydan itibaren mi, yalnız bu ay mı. Aylık ödemenin hatırlatıcısı (paidMonthly) ve ücret
 * değişikliği (AS1-5, personel_ucret_degistir) kullanır. `month`: ilk dönem (YYYY-AA). Hatırlatıcıda `names` yalnız
 * şubelerdir: başlığı asistan kullanıcının sözünden yazar, "kira depozitosu" ve "gecikmiş kira" sade görünürdü. Ücrette
 * kişinin kayıttaki adı ve PAY_WORDS da verilir; `topic` ücretin sözü (PAY_CHANGE). Verilmezse hatırlatıcının kuralı (PAYMENT).
 * Ay bazlı ayar (AS1-6, aylik_ayar_degistir) ücretin yolunu `topic` SETTING_CHANGE ve kendi soru metniyle (`question`) kullanır
 */
export function monthAmbiguity(o: { turns: readonly AssistantTurn[] | undefined; month: string; names: readonly string[]; topic?: RegExp; question?: string; dil?: Dil }): Question | null {
  const dil = o.dil ?? "tr";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month)) return null;
  if (o.topic) return payScopeAmbiguity(o.turns, o.month, o.topic, o.question, dil);
  const request = plainRequest(o.turns, o.names, dil === "en" ? [EN.payDay, EN.amount, PAY_DAY, AMOUNT] : [PAY_DAY, AMOUNT], ikisi(dil, REPEAT_TALK, EN.repeatTalk), () => false, dil);
  if (!request || !ikisi(dil, PAYMENT, EN.payment).test(request)) return null;
  return { field: "tekrar", text: onizlemeMetin(dil).netlestirme.tekrar, options: aySecenekleri(o.month, dil) };
}
