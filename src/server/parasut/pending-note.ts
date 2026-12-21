/**
 * Kapalı ayda bekleyen Paraşüt değişikliğinin kayıt notundaki sözü (docs/DONEM-KAPANISI.md §2): yazılması, yenisiyle
 * değiştirilmesi, sonuçlanması. Saf metin işi, veritabanı yok; eşitleme (sync.ts) kullanır, tests/parasut-bekleyen-soz.test.ts
 * sınar.
 */
import { MONTH_NAMES } from "@/lib/closed-period";

/** Kapalı ayda bekleyen Paraşüt değişikliğinin notundaki sabit söz (changeWaitsNote); kayıt hâlâ bekliyor mu buna bakılır */
export const CHANGE_WAITS = "Paraşüt'teki değişiklik bekliyor";
/**
 * Bekleyen değişikliğin notunun sonu (ne yapılacağı). Değişiklik sonuçlanınca nottan çıkarılır (settleNote); yeni bir
 * bekleyen değişiklik geldiğinde öncekinin yerini bulmak için de buna bakılır (putChange)
 */
export const CHANGE_TAIL =
  ", kayıt ve ayın rakamı değişmedi; yazılması için ayı Ayarlar › Dönem kapanışı'ndan açın, sonraki eşitleme yazar (eski faturada Paraşüt › Tarihten eşitle)";
/** Bekleyen değişiklik ay açılınca yazıldığında nota eklenen söz */
export const CHANGE_APPLIED = "Paraşüt'te bekleyen değişiklik yazıldı";
/** Bekleyen değişiklik yazılmadan ortadan kalktığında (Paraşüt'te geri alındı) nota eklenen söz */
export const CHANGE_SETTLED = "kayıt Paraşüt'teki ile aynı, bekleyen değişiklik kalmadı";
/**
 * Bekleyen değişikliğin nereden geldiği (notun başı): gider faturası yolu (applyDraft), e-fatura yolu (applyEInvoice) ve
 * e-fatura belgesinden kalem okuması (lines.ts › readEInvoiceLines)
 */
export const CHANGE_LEADS = {
  changed: "Paraşüt'te değişti",
  relinked: "Paraşüt'te yeniden içeri alınan faturası kayıttan farklı",
  linked: "Paraşüt'teki faturasına bağlandı, kayıttan farklı",
  eInvoice: "Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı",
  eInvoiceChanged: "Paraşüt'te e-faturası değişti",
  vatFill: "Tevkifatlı e-faturasındaki KDV kayda yazılacak",
  eInvoiceLines: "E-fatura belgesindeki kalemler kayıttan farklı",
} as const;

/** Kapalı dönem sözü: "Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor" (birden çok ay "… ve … dönemleri") */
export const pendingPeriod = (titles: readonly string[]): string =>
  `${titles.length > 1 ? `${titles.join(" ve ")} dönemleri` : `${titles[0]} dönemi`} kapalı olduğu için ${CHANGE_WAITS}`;

/** Notta sonuçlanmamış (son "yazıldı" ya da "kalmadı"dan sonra gelen) bekleyen Paraşüt değişikliği var mı */
export const changeWaits = (note: string | null): boolean =>
  Boolean(note) && note!.lastIndexOf(CHANGE_WAITS) > Math.max(note!.lastIndexOf(CHANGE_APPLIED), note!.lastIndexOf(CHANGE_SETTLED));

/**
 * Notun en son bekleyen değişikliği tam bu mu (`core`: değişenler, değerleriyle). Öyleyse aynı değişiklik yeniden yazılmaz;
 * arada yazılmış, geri alınmış ya da Paraşüt'te başka bir değere geçmişse yeni değişiklik sayılır, yeniden not düşülür
 */
export function sameChangeWaits(note: string | null, core: string): boolean {
  if (!note || !changeWaits(note)) return false;
  const at = note.lastIndexOf(core);
  return at >= 0 && at + core.length === note.lastIndexOf(CHANGE_WAITS) + CHANGE_WAITS.length;
}

/** Nota ekler (appendNote'tan farkı: aynı söz notta daha önce geçse de ekler; bekleyen değişiklik yeniden gelebilir) */
export const joinNote = (note: string | null, add: string) => (note ? `${note} · ${add}` : add);

/**
 * Notun son bekleyen değişikliğinin yeri. `tailAt`–`end`: "ne yapılacağı" kısmı (CHANGE_TAIL). `start`–`leadEnd`:
 * değişikliğin nereden geldiği (CHANGE_LEADS); `periodAt`: kapalı dönem sözünün başı (değişenlerden sonra, "); " ile
 * ayrılır; bulunamazsa −1). Baş yalnız son sonuçlanmış değişikliğin ("yazıldı" / "kalmadı") ve önceki bekleyen sözün
 * sonrasında aranır: sahip bekleyenin başını nottan silmişse eski bir sözün başı alınmaz (aradaki metin sahibinindir),
 * `start` null olur. O zaman `cut`: başı silinmiş sözden notta kalan parçanın başı (truncatedPending), parça panelin
 * yazdığından başka bir şey taşıyorsa null. Bekleyen yoksa ya da sonu elle değiştirilmişse null
 */
export function pendingSpan(
  note: string | null,
): { start: number | null; cut: number | null; leadEnd: number; periodAt: number; tailAt: number; end: number } | null {
  if (!note || !changeWaits(note)) return null;
  const waitsAt = note.lastIndexOf(CHANGE_WAITS);
  const tailAt = waitsAt + CHANGE_WAITS.length;
  if (!note.startsWith(CHANGE_TAIL, tailAt)) return null;
  const end = tailAt + CHANGE_TAIL.length;
  const endOf = (word: string, at: number) => (at < 0 ? 0 : at + word.length);
  const previous = waitsAt > 0 ? note.lastIndexOf(CHANGE_WAITS, waitsAt - 1) : -1;
  const floor = Math.max(endOf(CHANGE_APPLIED, note.lastIndexOf(CHANGE_APPLIED)), endOf(CHANGE_SETTLED, note.lastIndexOf(CHANGE_SETTLED)), endOf(CHANGE_WAITS, previous));
  let start: number | null = null;
  let leadEnd = -1;
  for (const lead of Object.values(CHANGE_LEADS)) {
    const at = note.lastIndexOf(lead, waitsAt);
    if (at >= floor && (start === null || at > start)) [start, leadEnd] = [at, at + lead.length];
  }
  const sep = note.lastIndexOf("); ", waitsAt);
  const periodAt = start !== null && note.startsWith(" (", leadEnd) && sep > leadEnd ? sep + 3 : -1;
  return { start, cut: start === null ? truncatedPending(note, waitsAt, floor) : null, leadEnd, periodAt, tailAt, end };
}

const MONTH = `(?:${MONTH_NAMES.join("|")}) \\d{4}`;
/** Kapalı dönem sözünün ay adları, tam: "Ekim 2026", "Ekim 2026 ve Kasım 2026" */
const TITLES = new RegExp(`^${MONTH}(?: ve ${MONTH})*$`);
/** İlk ay adından sonrakiler (boş olabilir): " ve Kasım 2026" */
const MORE_TITLES = new RegExp(`^(?: ve ${MONTH})*$`);
/**
 * Bekleyen sözün parantezli değişenlerinin ilk sözcüğü: tarih ve tutarlar (closed-change.ts amountChanges: tarih, tutar,
 * KDV, KDV hariç, iskonto), kategori (lines.ts: kalemlerden seçilen kategori) ya da kalemler (closed-change.ts lineChange)
 */
const CHANGE_ITEMS = ["tarih ", "tutar ", "KDV ", "iskonto ", "kategori ", "kalemler: "];
/** Kapalı dönem sözünün ay adlarından sonrası (pendingPeriod) */
const PERIOD_ENDS = [" dönemi", " dönemleri"].map((w) => `${w} kapalı olduğu için ${CHANGE_WAITS}`);

/** `text` panelin yazdığı bir ay adının, önündeki "); " ya da " ve " ile, sonu mu: "art 2026", " 2026", "26", "); Mart 2026" */
function monthTitleTail(text: string): boolean {
  const year = /\d{1,4}$/.exec(text)?.[0];
  if (!year) return false;
  const head = text.slice(0, -year.length);
  if (!head) return true;
  return year.length === 4 && MONTH_NAMES.some((name) => `); ${name} `.endsWith(head) || ` ve ${name} `.endsWith(head));
}

/**
 * `piece` panelin bekleyen sözünün değişenlerden sonraki kısmının bir sonu mu: "); Ekim 2026 dönemi kapalı olduğu için
 * Paraşüt'teki değişiklik bekliyor"un herhangi bir harften kesilmiş sonu ("Ekim 2026 dönemi …", "026 dönemi …", "kapalı
 * olduğu için …", yalnız "Paraşüt'teki değişiklik bekliyor")
 */
function periodTail(piece: string): boolean {
  for (const ends of PERIOD_ENDS) {
    if (ends.endsWith(piece)) return true;
    if (!piece.endsWith(ends)) continue;
    const titles = piece.slice(0, -ends.length);
    if (TITLES.test(titles)) return true;
    for (let i = 1; i <= titles.length; i++) if (monthTitleTail(titles.slice(0, i)) && MORE_TITLES.test(titles.slice(i))) return true;
  }
  return false;
}

/**
 * `piece` panelin bekleyen sözünün başı nereden geldiği sözünün (CHANGE_LEADS) içinden ya da hemen sonundan kesilmiş hâli
 * mi: "değişti (tutar …); Ekim 2026 dönemi kapalı olduğu için …" ya da "(tutar …); Ekim 2026 dönemi …". Parantezin
 * önünde kalan bir CHANGE_LEADS sözünün sonu olmalı, parantez panelin değişenlerinden biriyle (CHANGE_ITEMS) açılmalı;
 * sahibin yazdığı ("Muhasebeci bakacak (tutar …", "(önemli) (tutar …") tutmaz
 */
function leadTail(piece: string): boolean {
  const sep = piece.lastIndexOf("); ");
  if (sep < 0) return false;
  const period = piece.slice(sep + 3);
  if (!PERIOD_ENDS.some((ends) => period.endsWith(ends) && TITLES.test(period.slice(0, -ends.length)))) return false;
  const values = piece.slice(0, sep);
  const head = /^ *(?:([^(]*) )?\(/.exec(values);
  if (!head || !CHANGE_ITEMS.some((item) => values.startsWith(item, head[0].length))) return false;
  return head[1] === undefined || Object.values(CHANGE_LEADS).some((lead) => lead.endsWith(head[1]));
}

/**
 * Başı elle silinmiş bekleyen sözden notta kalan parçanın başı (`waitsAt`: parçanın sonundaki CHANGE_WAITS); parça
 * panelin yazdığından başka bir şey taşıyorsa null. Parça, notun " · " ile ayrılmış son kısmıdır (son sonuçlanmış ya da
 * önceki bekleyen sözden, `floor`, sonra başlar) ve panelin yazdığının harfi harfine bir sonu olmalıdır: ya nereden
 * geldiği sözünün sonu ve parantezli değişenler (leadTail) ya da değişenlerden sonrası (periodTail). Kural dar tutulur,
 * sahibin yazdığı silinmesin: parçada satır sonu, sahibin önüne yazdığı bir söz ya da başka bir ayraç varsa tutmaz.
 * Değişenlerin (parantezin) içinden kesilmiş parça da tutmaz: değerler (tutarlar, kalem adları) serbest metin, sahibin
 * yazdığından ayrılamaz; o parça bugünkü gibi notta kalır (yalnız "ne yapılacağı" çıkar)
 */
function truncatedPending(note: string, waitsAt: number, floor: number): number | null {
  const sep = note.lastIndexOf(" · ", waitsAt);
  const from = sep < 0 ? 0 : sep + 3;
  if (from < floor) return null;
  const piece = note.slice(from, waitsAt + CHANGE_WAITS.length);
  return !piece.includes("\n") && (leadTail(piece) || periodTail(piece)) ? from : null;
}

/** Notun son, sonuçlanmamış bekleyen değişikliğinin nereden geldiği (CHANGE_LEADS); yoksa ya da başı elle silinmişse null */
export function pendingLead(note: string | null): string | null {
  const span = pendingSpan(note);
  return note && span && span.start !== null ? note.slice(span.start, span.leadEnd) : null;
}

/**
 * Yeni bekleyen değişikliği nota yazar: önceki bekleyen değişiklik (sonuçlanmamışsa) yerinden çıkar, not büyümez (fatura
 * penceresinin not sınırı 1000 karakter); önceki değerler işlem geçmişinde durur. Öncekinin başı elle silinmişse notta
 * kalan parçası panelin yazdığının harfi harfine bir sonuysa (pendingSpan `cut`) o da çıkar; değilse yalnız "ne
 * yapılacağı" kısmı çıkar, sahibin yazdığına dokunulmaz
 */
export function putChange(note: string | null, add: string): string {
  const span = pendingSpan(note);
  if (!note || !span) return joinNote(note, add);
  const before = note.slice(0, span.start ?? span.cut ?? span.tailAt).replace(/ · $/, "");
  const after = note.slice(span.end).replace(/^ · /, "");
  return joinNote([before, after].filter(Boolean).join(" · ") || null, add);
}

/** `text`'te " · " ile ayrılmış tam bir parça olarak geçen `part`'ın sonuncusunu (ayıracıyla) çıkarır */
function dropPart(text: string, part: string): string {
  for (let at = text.lastIndexOf(part); at >= 0; at = at > 0 ? text.lastIndexOf(part, at - 1) : -1) {
    const end = at + part.length;
    if ((at === 0 || text.startsWith(" · ", at - 3)) && (end === text.length || text.startsWith(" · ", end))) {
      return at === 0 ? text.slice(end).replace(/^ · /, "") : text.slice(0, at - 3) + text.slice(end);
    }
  }
  return text;
}

/**
 * Bekleyen değişikliği sonuçlandırır: notun sonuna `word` ("yazıldı" / "kalmadı") eklenir. Bekleyen söz kısalır: değişenler
 * (değerleri işlem geçmişinde) ve "ne yapılacağı" çıkar; nereden geldiği ve kapalı dönem kalır. Aynı kısa söz aynı
 * sonuçla notta zaten varsa eskisi çıkar: ay her açılıp kapandığında not büyümez (fatura penceresinin not sınırı 1000
 * karakter). Bekleyenin başı elle silinmişse (ya da değişenlerin sonu bulunamazsa) yalnız "ne yapılacağı" çıkar
 */
export function settleNote(note: string | null, word: string): string {
  const span = pendingSpan(note);
  if (!note || !span) return joinNote(note, word);
  const rest = note.slice(span.end);
  if (span.start === null || span.periodAt < 0) return joinNote(note.slice(0, span.tailAt) + rest, word);
  const short = `${note.slice(span.start, span.leadEnd)}; ${note.slice(span.periodAt, span.tailAt)}`;
  const before = rest ? note.slice(0, span.start) : dropPart(note.slice(0, span.start).replace(/ · $/, ""), joinNote(short, word));
  return joinNote(rest ? before + short + rest : joinNote(before || null, short), word);
}
