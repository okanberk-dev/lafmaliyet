/**
 * Kasa raporlarından ay bilgisi (saf; sunucu ve tarayıcı birlikte kullanır; tests/kasa-ay-bilgisi.test.ts). Personelin
 * her akşam girdiği Z raporlarından ayın açık günü, POS cirosu, indirimi, ödenmezi ve kartlı satış oranı çıkar.
 *
 * Hiçbir şey months tablosuna yazılmaz: değerler model yüklenirken hesaplanır (src/server/data/dataset.ts), yeni rapor,
 * düzeltme ya da silme sayıyı kendiliğinden değiştirir. Elle yazılan her zaman geçerlidir; boşaltılan alan kasaya döner.
 * Kasa raporları ay ortasında başladıysa (partialFrom) toplamlar ayın yalnız bir kısmını kapsar ve uygulanmaz; oran
 * yine geçerlidir. Sonradan açılan şubenin açılış ayı bu sayılmaz (tillOpenedOn). Ayrıntı: docs/KASA-RAPORU.md › Ay
 * bilgisine aktarım.
 *
 * Şubeler (docs/SUBE.md): satırlar şubelidir. "Tümü"de açık gün günde bir kez sayılır, kaynak önceliği (gün, şube) için
 * uygulanır; elle yazılanlar şube şube çözülüp toplanır (resolveBranchMonths).
 *
 * Raporu olmayan gün yedek satırla gelebilir: AsilPOS'un gün sonu (geçiş gününden sonra, G6) ya da ayar açıkken kapanmış
 * ModPOS kasa föyü (geçiş gününden önce; docs/arsiv/MODPOS-API.md › Ay rakamına yedek). Yedek satır ayın rakamına girer, gün
 * yine "rapor yok" sayılır; raporlar başlamadan önceki föy günleri eksik aranmaz.
 */

import { DEFAULT_BRANCH_ID } from "./branches";
import type { FieldSource, Month, MonthField, TillMonth } from "./calc/types";
import { dayRevenue } from "./cash-revenue";
import { MONTH_NAMES } from "./constants";
import { tarihEN } from "./dil/tarih";
import { eksikGunMetin } from "./eksik-gun-metin";
import type { ParaBicimi } from "./format";
import { posFromOf, type PosFroms } from "./pos/tills";
import { addDays, dayAblativeTR, dayLocativeTR, monthEnd } from "./reminders";
import { kurus, sumKurus, toKurus } from "./money";
import type { Dil } from "./dil";
import { kasaAyMetin } from "./kasa-ay-metin";

/** Ay bilgisine giden alanlar (kasa raporundan bunlar okunur) */
export interface TillRow {
  date: string;
  zTotal: number;
  card: number;
  mealCard: number;
  discounts: number | null;
  offRevenue: number | null;
  /**
   * Ciroya dahil ödeme türlerinin toplamı (nakit + kart + yemek kartı + online + diğer). Ayın cirosu bununla Z
   * toplamının ödenmez / ikramı içerip içermediğini anlar ve içeriyorsa düşer (src/lib/cash-revenue.ts dayRevenue).
   * Verilmezse (eski kayıt, test) düşülmez: Z toplamı olduğu gibi ciro sayılır
   */
  payments?: number | null;
  /**
   * Yedek satırın kaynağı; yoksa kasa raporu (isReportRow). Yedek satırın rakamları aya girer, gün yine "rapor yok"
   * sayılır; aynı günde rapor > AsilPOS > ModPOS (tillMonths; yükleyici zaten tek satır verir):
   * - "asilpos": kasa raporu girilmemiş AsilPOS gününün yedek satırı, AsilPOS'un Z'sinden (docs/ASILPOS.md › Kasa raporu,
   *   G6; yalnız geçiş gününden sonra, src/server/data/cash-reports.ts tillRows).
   * - "modpos": kasa raporu (ve AsilPOS gün sonu) olmayan günün kapanmış ModPOS kasa föyü (docs/arsiv/MODPOS-API.md › Ay
   *   rakamına yedek; yalnız Ayarlar'daki anahtar açıkken ve AsilPOS'a geçiş gününden önce, modposTillRows). Föyde indirim
   *   olmadığı için `discounts` null.
   */
  source?: "asilpos" | "modpos";
  /**
   * Satırın şubesi (docs/SUBE.md). Aynı günün öncelik ayıklaması (rapor > AsilPOS > ModPOS) şube içindedir: "Tümü"de
   * Tuzla'nın raporu Marina'nın aynı günkü föyünü düşürmez (docs/arsiv/MODPOS-API.md › Şubeler). Verilmezse (eski kayıt,
   * test) bütün satırlar tek şubeden sayılır.
   */
  branchId?: string;
  /** Yedek satırda fiş (adisyon) sayısı: satışsız gün sonu kapalı işaretini bozmaz (asilposSold ile aynı kural) */
  receipts?: number | null;
  /**
   * Günün KDV dökümü (oran, matrah, KDV; TL): AsilPOS gününde AsilPOS'un z.vat'ı (Faz 2, 23 Kasım 2026; yükleyici kasa
   * raporunun satırına da koyar). Gün KDV'si bundan (tillMonths dayVat; engine.ts posNet), yoksa günün oranıyla
   */
  vat?: readonly { rate: number; base: number; vat: number }[] | null;
  /**
   * Günün önceki gün iadeleri (PN05; mağaza kasası, gövdenin `iadeler`'i; src/server/data/cash-reports.ts asilposTillRows):
   * belge sayısı, toplam (KDV dahil) ve oran başına döküm. Satır alanlarının (zTotal, card…) hiçbirine girmez: Z satışın
   * cirosudur. Ayın iadesi bundan (ayIadesiOf); yalnız iadesi olan günde var
   */
  iade?: { count: number; total: number; vat: readonly { rate: number; base: number; vat: number }[] } | null;
}

/**
 * AsilPOS'un şubesinin günlerinin KDV'si gün gün (hesap sözleşmesi; engine.ts posNet): AsilPOS'un dökümü günün cirosunu
 * tutuyorsa (±0,01) o (`known`), tutmuyorsa ya da döküm yoksa (ModPOS günü, eski AsilPOS) günün cirosu (`days`; motor her
 * birini günün oranıyla ayrı ayrı yuvarlar, ay günlerin toplamıdır)
 */
export function dayVatOf(rows: readonly TillRow[]): NonNullable<TillMonth["dayVat"]> {
  const known = { days: 0, revenue: 0, base: 0, vat: 0 };
  const days: number[] = [];
  for (const r of rows) {
    const rev = dayRevenue({ zTotal: r.zTotal, offRevenue: r.offRevenue ?? null, payments: r.payments ?? null }).revenue;
    const v = r.vat?.length ? r.vat : null;
    if (v && Math.abs(v.reduce((a, x) => a + x.base + x.vat, 0) - rev) < 0.01) {
      known.days++;
      known.revenue += rev;
      known.base += v.reduce((a, x) => a + x.base, 0);
      known.vat += v.reduce((a, x) => a + x.vat, 0);
    } else days.push(rev);
  }
  return { known: { days: known.days, revenue: kurus(known.revenue), base: kurus(known.base), vat: kurus(known.vat) }, days };
}

/**
 * Ayın önceki gün iadeleri (PN05; hesap sözleşmesi §5: net ciro = Z − iade): satırların `iade`'sinin toplamı. Kural günün
 * KDV dökümüyle (dayVatOf) aynı: iadenin dökümü (oran başına matrah ve KDV) iadenin toplamını ±0,01 (1 kuruş) tutuyorsa matrah ve KDV
 * oradan (`known`), tutmuyorsa ya da döküm boşsa iadenin toplamı `days`'e (motor her günü günün oranıyla ayrı böler).
 * Sayısı ya da toplamı sıfır olan blok sayılmaz (src/lib/asilpos/iadeler.ts iadeVar ile aynı koşul). İadesi olan satır
 * yoksa null: ay bilgisine alan eklenmez, iadesiz ay bugünkü gibi
 */
export function ayIadesiOf(rows: readonly TillRow[]): NonNullable<TillMonth["iade"]> | null {
  let count = 0;
  const totals: number[] = [];
  const known = { total: 0, base: 0, vat: 0 };
  const days: number[] = [];
  for (const r of rows) {
    const b = r.iade;
    if (!b || !(b.count > 0) || !(b.total > 0)) continue;
    count += b.count;
    totals.push(b.total);
    // Döküm toplamı iadeyi ±0,01 tutuyor mu: tamsayı kuruşta (|fark| ≤ 1 kuruş; kayan nokta artığı sınırı kaydırmaz).
    // dayVatOf'un ±0,01'iyle aynı eşik (orada kayan noktayla yazılı, Türkiye'nin günleri değişmesin diye dokunulmadı)
    if (b.vat.length && Math.abs(toKurus(sumKurus(b.vat.flatMap((x) => [x.base, x.vat]))) - toKurus(b.total)) <= 1) {
      known.total += b.total;
      known.base += b.vat.reduce((a, x) => a + x.base, 0);
      known.vat += b.vat.reduce((a, x) => a + x.vat, 0);
    } else days.push(b.total);
  }
  if (!count) return null;
  return { count, total: sumKurus(totals), known: { total: kurus(known.total), base: kurus(known.base), vat: kurus(known.vat) }, days };
}

/**
 * Satır kasa raporu mu (kaynağı yok). Yedek satırlar (AsilPOS gün sonu, ModPOS föyü) rapor sayılmaz: günü "girildi"
 * yapmaz, raporlu gün sayısına, son rapor gününe ve AsilPOS satışlarının sınırlarına girmez (docs/arsiv/MODPOS-API.md › Ay
 * rakamına yedek; G6). Raporu ayırmanın tek yolu budur: `source !== "asilpos"` gibi bir sınama üçüncü kaynağı (ModPOS)
 * rapor sanırdı
 */
export function isReportRow(r: Pick<TillRow, "source">): boolean {
  return !r.source;
}

/**
 * Föyün sayılmaya başladığı gün: ilk rapordan (ya da hiç rapor yoksa en yeni föy gününden sonraki günden) geriye,
 * föyü olan günler kesintisiz sürdükçe (satışsız kapalı gün de föydür: cash-reports.ts modposTillRow). Bundan önceki föy
 * satırları sayılmaz; föy yoksa null
 */
export function modposRunStart(modposDays: Iterable<string>, firstReport: string | null): string | null {
  const days = new Set(modposDays);
  if (!days.size) return null;
  let start = firstReport ?? addDays([...days].sort().at(-1)!, 1);
  while (days.has(addDays(start, -1))) start = addDays(start, -1);
  return start;
}

/** Satırlardan: ModPOS olmayan ilk satır ilk rapordur */
function modposRunStartOf(rows: readonly TillRow[]): string | null {
  const modpos = rows.filter((r) => r.source === "modpos").map((r) => r.date);
  return modpos.length ? modposRunStart(modpos, earliest(rows.filter((r) => r.source !== "modpos"))) : null;
}

/** Aynı günün aynı şubedeki satırları (öncelik ayıklamasının anahtarı) */
export const tillKey = (r: Pick<TillRow, "date" | "branchId">) => `${r.branchId ?? ""}|${r.date}`;

/**
 * Föy satırlarının kesintisiz kısmı, şube şube (modposRunStart her şubenin kendi föyleri ve ilk raporuyla). `branchOf`:
 * satırın şubesi (şubesiz satır varsa hepsi tek şube; tillMonths)
 */
function keepModposRuns(rows: TillRow[], branchOf: (r: TillRow) => string): TillRow[] {
  const byBranch = new Map<string, TillRow[]>();
  for (const r of rows) (byBranch.get(branchOf(r)) ?? byBranch.set(branchOf(r), []).get(branchOf(r))!).push(r);
  const from = new Map([...byBranch].map(([b, rs]) => [b, modposRunStartOf(rs)]));
  return rows.filter((r) => {
    const start = from.get(branchOf(r)) ?? null;
    return r.source !== "modpos" || start === null || r.date >= start;
  });
}

/** Aynı günün önceliği: kasa raporu (0) > AsilPOS gün sonu (1) > ModPOS föyü (2) */
const rankOf = (r: TillRow) => (isReportRow(r) ? 0 : r.source === "asilpos" ? 1 : 2);

/** Satırların en eski günü (boşsa null) */
const earliest = (rows: readonly TillRow[]): string | null => rows.reduce<string | null>((a, r) => (a === null || r.date < a ? r.date : a), null);

/** months tablosunun satırı: elle yazılanlar, boş = yazılmamış */
export interface MonthEntry {
  month: string;
  openDays: number | null;
  posRevenue: number | null;
  discounts: number | null;
  offRevenue: number | null;
  cardShare: number | null;
  note: string | null;
}

export const MONTH_FIELDS: readonly MonthField[] = ["openDays", "posRevenue", "discounts", "offRevenue", "cardShare"];


/**
 * Kasanın açılışı (tillMonths / partialStart `openedOn`): şubenin açılış günü (YYYY-MM-DD); `true` açılış günü
 * yazılmamış, sonradan açılan şube: ilk satırı açılışıdır; null açılış bilinmiyor ("başından beri", "Tümü")
 */
export type TillOpening = string | true | null;

/**
 * Ay ortasında başlayan ilk ay (partialFrom): satırların ilk günü ayın 1'inden sonraysa o ay raporların başladığı aydır
 * ve toplamları ayın yalnız bir kısmıdır. Kural kasa özelliğinin, kafe zaten açıkken ay ortasında başlaması içindir
 * (Tuzla, Ekim 2026). Şubenin açılışı verilirse (tillOpenedOn) ilk gün açılış gününde ya da öncesindeyse ay yarım
 * sayılmaz: şube o gün açıldı, raporlar açık olduğu her günü kapsar. İlk gün açılıştan sonraysa (şube açıldı, raporlar
 * birkaç gün sonra başladı) ay yine yarımdır. `true` (açılış günü yazılmamış, sonradan açılan şube): hiç yarım değil.
 */
export function partialStart(month: string, first: string | null, openedOn?: TillOpening): string | null {
  if (first === null || first.slice(0, 7) !== month || first <= `${month}-01`) return null;
  if (openedOn === true) return null;
  return openedOn != null && first <= openedOn ? null : first;
}

/**
 * Şube görünümünde ay ortasında başlama kuralının açılışı (tillMonths / partialStart `openedOn`; docs/SUBE.md › Kütük):
 * şubenin kütükteki açılış günü; boşsa varsayılan şube (Tuzla) için null ("başından beri": kasa raporları ay ortasında
 * başladıysa o ay elle girilir), sonradan açılan şube için `true` (şube kasa raporlarından sonra açıldı, ilk satırı
 * açılışıdır). "Tümü"de (şube yok) null: işletmenin ilk raporu, bugünkü kural. Denetim 21 Kasım #21: Marina'nın açılış
 * ayı "kasa raporları ay ortasında başladı" sayılıp şube görünümünde cirosu ve açık günü düşüyordu.
 */
export function tillOpenedOn(branch: { id: string; openedOn: string | null } | null | undefined): TillOpening {
  if (!branch) return null;
  if (branch.openedOn) return branch.openedOn;
  return branch.id === DEFAULT_BRANCH_ID ? null : true;
}

/**
 * Raporları aylara toplar. `through`: eksik günler bu güne kadar aranır (süren ayda dün: bugünün raporu akşam girilir;
 * girildiyse o da sayılır). `firstEver`: ilk satırın günü, kaynağı ne olursa olsun (verilmezse satırların en eskisi);
 * yalnız bir ayın satırları verilince ay ortasında başlayan ilk ay (partialFrom) buna göre tanınır.
 *
 * `firstReport`: eksik (ve kapalı işaretli) günlerin arandığı ilk gün, yani ilk kasa raporu ya da AsilPOS gün sonu
 * (docs/arsiv/MODPOS-API.md › Ay rakamına yedek): ModPOS föyleri raporlar başlamadan önceye uzanınca o günler "eksik rapor"
 * sayılmaz; null: hiç rapor yok, eksik gün aranmaz. Verilmezse `firstEver`, o da yoksa satırların ModPOS olmayan en
 * eskisi; ModPOS satırı yokken bu ilk satırla aynıdır, sonuç bugünküyle birebir aynı kalır. Yalnız bir ayın satırlarını
 * ModPOS'la birlikte veren çağıran bunu da vermelidir.
 *
 * `modposFrom`: raporlar başlamadan önceki föy satırları yalnız ilk rapora **kesintisiz** uzanan kısımla sayılır
 * (modposRunStart): arada föyü olmayan gün varsa ondan öncesi sayılmaz, ay ortasında başlayan ilk ay (partialFrom)
 * kesintisiz kısmın ilk günüdür. Tek tek elle çekilmiş eski bir gün ya da alınamayan bir gün ayı yanlış "tam" yapmasın;
 * eksik gün gelince öncesi kendiliğinden sayılır. Verilmezse satırlardan bulunur; yalnız bir ayın satırlarını veren
 * çağıran (Kasa'nın ay satırı) bunu bütün föylerden bulup verir (cash-reports.ts firstModposTillDay).
 *
 * `openedOn`: tek şubenin satırları verilince şubenin açılışı (tillOpenedOn): ilk satır açılış gününde ya da
 * öncesindeyse (ya da açılış günü yazılmamış sonradan açılan şubede) ilk ay yarım sayılmaz (partialStart). Verilmezse
 * ("Tümü", Tuzla) bugünkü kural.
 *
 * `pos` (çok şube): AsilPOS kasaları (`tills`: şubeleri; günleri KDV'de gün gün) ve kasa başına AsilPOS satışlarının
 * sayıldığı ilk gün (`froms`, Dataset.asilposSales.froms; yoksa null). `froms` verilirse ayın `asilposDiscounts`'u her
 * kasanın kendi ilk gününden itibarenki satırlarının indirimidir: AsilPOS'un satırları indirimden sonradır, bu indirim satış
 * listesinden bir daha düşülmez (listDiscountOf; hesap sözleşmesi §11).
 *
 * `baslangic`: raporun beklendiği ilk gün (src/lib/kasa-gunden-gune.ts raporBaslangici; tek şubenin satırları verilince).
 * Ondan önceki gün yalnız yedek satırı ya da onay bekleyen geç raporu varsa eksiktir (Kasa raporu'nun listesiyle aynı kural),
 * kapalı diye de sayılmaz. Rakamlara dokunmaz. Verilmezse ya da null ise sınır yok
 */
export function tillMonths(
  rows: TillRow[],
  through: string,
  firstEver?: string | null,
  pendingLate?: Iterable<string>,
  closedDays?: Iterable<string>,
  firstReport?: string | null,
  modposFrom?: string | null,
  openedOn?: TillOpening,
  pos?: { froms: PosFroms | null; tills: readonly string[] },
  baslangic?: string | null,
): TillMonth[] {
  const froms = pos?.froms && Object.keys(pos.froms).length ? pos.froms : null;
  const tillSet = new Set(pos?.tills ?? []);
  const waiting = pendingLate ? new Set(pendingLate) : null;
  // Kapalı işaretli günler eksik sayılmaz, ayrı yazılır (raporu olan gün zaten eksik değil)
  const shut = closedDays ? new Set(closedDays) : null;
  if (!rows.length) return [];
  // Şube: satırların hepsi şubeliyse kaynak önceliği, föyün başı ve gün sayımı şube şube; şubesiz satır varsa (eski
  // çağıran, test) hepsi tek şubenin
  const branched = rows.every((r) => r.branchId !== undefined);
  const branchOf = (r: TillRow) => (branched ? r.branchId! : "");
  const slot = (r: TillRow) => (branched ? tillKey(r) : r.date);
  // Yedek satırlar (AsilPOS G6, ModPOS föyü) yalnız daha öncelikli kaynağı olmayan günde sayılır: rapor > AsilPOS > ModPOS
  // (yükleyici zaten böyle verir). Aynı kaynağın aynı günkü satırları olduğu gibi kalır. Ayıklama şube içinde (tillKey):
  // başka şubenin raporu bu şubenin föyünü düşürmez (denetim 13 Kasım HM-03)
  const best = new Map<string, number>();
  for (const r of rows) best.set(slot(r), Math.min(best.get(slot(r)) ?? 2, rankOf(r)));
  rows = rows.filter((r) => rankOf(r) === best.get(slot(r)));
  // Raporlar başlamadan önceki föyler: yalnız ilk rapora kesintisiz uzanan kısım (modposRunStart), şube şube. Satırlardan
  // yalnız bütün satırlar verilince bulunur; yalnız bir ayın satırlarını veren çağıran (firstReport'u veren) başını
  // kendisi verir
  if (modposFrom !== undefined) {
    const runFrom = modposFrom;
    if (runFrom !== null) rows = rows.filter((r) => r.source !== "modpos" || r.date >= runFrom);
  } else if (firstReport === undefined) rows = keepModposRuns(rows, branchOf);
  if (!rows.length) return [];
  const first = firstEver ?? earliest(rows)!;
  // Eksik gün araması ilk kasa raporundan (ya da AsilPOS gün sonundan); hiçbiri yoksa (yalnız ModPOS föyü) aranmaz
  const searchFrom = firstReport !== undefined ? firstReport : (firstEver ?? earliest(rows.filter((r) => r.source !== "modpos")));
  const byMonth = new Map<string, TillRow[]>();
  for (const r of rows) {
    const key = r.date.slice(0, 7);
    const list = byMonth.get(key) ?? [];
    list.push(r);
    byMonth.set(key, list);
  }
  return [...byMonth.keys()].sort().map((month) => {
    const list = byMonth.get(month)!.sort((a, b) => a.date.localeCompare(b.date));
    const start = `${month}-01`;
    const end = monthEnd(start);
    const reports = list.filter(isReportRow);
    const lastDate = list[list.length - 1].date;
    const from = first > start ? first : start;
    const upto = through > lastDate ? through : lastDate;
    const to = upto < end ? upto : end;
    // Gün yalnız kasa raporuyla "girildi" sayılır; yedek satırı olan gün eksik kalır (yanına "AsilPOS'tan" ya da "ModPOS
    // föyünden"). Gün sayıları işletmenin günüdür: "Tümü"de birden çok şubenin satırları gelince aynı günün iki şubesi bir
    // gün sayılır (açık gün: herhangi bir kasa açıktı; girildi: herhangi bir kasa raporladı; eksik: hiçbir kasa
    // raporlamadı). Şube şube eksik gün aranmaz; tek şubede satırlar bugünkü gibi sayılır (altın dosya)
    const have = new Set(reports.map((r) => r.date));
    const multi = new Set(list.map(branchOf)).size > 1;
    const dayCount = (xs: readonly TillRow[]) => (multi ? new Set(xs.map((r) => r.date)).size : xs.length);
    const datesOf = (xs: readonly TillRow[]) => (multi ? [...new Set(xs.map((r) => r.date))] : xs.map((r) => r.date));
    const fromAsilpos = datesOf(list.filter((r) => r.source === "asilpos"));
    const fromModpos = datesOf(list.filter((r) => r.source === "modpos"));
    // Kapalı işaretli günü yalnız satışlı yedek satır açar (src/lib/closed-days.ts asilposSold ile aynı kural; AsilPOS gün
    // sonu da ModPOS föyü de): satışsız Z kafenin açık olduğunu göstermez, gün kapalı sayılmaya devam eder
    const sold = new Set(list.filter((r) => !isReportRow(r) && (r.zTotal > 0 || (r.receipts ?? 0) > 0)).map((r) => r.date));
    const missing: string[] = [];
    const closed: string[] = [];
    const missFrom = searchFrom === null ? null : searchFrom > from ? searchFrom : from;
    const kayitli = new Set([...fromAsilpos, ...fromModpos]);
    const beklenir = (d: string) => baslangic == null || d >= baslangic || kayitli.has(d) || waiting?.has(d) === true;
    if (missFrom !== null) for (let d = missFrom; d <= to; d = addDays(d, 1)) if (!have.has(d) && beklenir(d)) (shut?.has(d) && !sold.has(d) ? closed : missing).push(d);
    const sum = (xs: TillRow[], f: (r: TillRow) => number) => kurus(xs.reduce((a, r) => a + f(r), 0));
    // Ciro = Z toplamı − Z toplamının içindeki ödenmez / ikram (src/lib/cash-revenue.ts; ödenmez ciroya girmez:
    // docs/KASA-RAPORU.md › Ciro ve ödenmez). Ödeme dökümü kanıtlamayan günde Z toplamı olduğu gibi kalır
    const revenues = list.map((r) => dayRevenue({ zTotal: r.zTotal, offRevenue: r.offRevenue ?? null, payments: r.payments ?? null }));
    const zTotalSum = sum(list, (r) => r.zTotal);
    const offInPos = kurus(revenues.reduce((a, d) => a + d.offInZTotal, 0));
    const posRevenue = kurus(zTotalSum - offInPos);
    const disc = list.filter((r) => r.discounts != null);
    // AsilPOS'un satırlarında zaten düşülmüş indirim: AsilPOS'un şubesinin satış sayılan günleri (rapor ya da gün sonu)
    const asilposDisc = froms
      ? disc.filter((r) => {
          const from = posFromOf(froms, r.branchId);
          return from !== null && r.date >= from;
        })
      : [];
    const off = list.filter((r) => r.offRevenue != null);
    // Kart + yemek kartı (kartlı satış oranı: satış raporunun tahmini komisyonu); online ve diğer komisyonsuz. Banka POS
    // komisyonu yalnız banka kartından (yemek kartının komisyonu kendi faturasıyla; denetim E-43). Yanlış yazılmış bir
    // ödeme türü oranı %100'ün üstüne taşımasın
    const card = sum(list, (r) => r.card + r.mealCard);
    const bank = sum(list, (r) => r.card);
    // Banka kartı şube şube (banka POS komisyonu her şubenin kendi oranıyla; engine posCommission)
    const bankByBranch = branched ? Object.fromEntries([...new Set(list.map(branchOf))].map((b) => [b, sum(list.filter((r) => branchOf(r) === b), (r) => r.card)])) : null;
    const share = (v: number) => (posRevenue > 0 ? Math.min(1, Math.round((v / posRevenue) * 10_000) / 10_000) : null);
    // AsilPOS'un şubesinin günleri: KDV gün gün (dayVatOf); öteki şubelerin satırları ay toplamıyla
    const asilposRows = branched ? list.filter((r) => tillSet.has(r.branchId!)) : [];
    // Önceki gün iadeleri (PN05): Z'si bu aya giren günlerin (rapor ya da yedek satır; öncelik ayıklamasından sonra) iadesi
    const iade = ayIadesiOf(list);
    return {
      month,
      from,
      to,
      reported: dayCount(reports),
      openDays: dayCount(list.filter((r) => r.zTotal > 0)),
      posRevenue,
      zTotalSum,
      offInPos,
      discounts: disc.length ? sum(disc, (r) => r.discounts!) : null,
      discountDays: dayCount(disc),
      ...(froms ? { asilposDiscounts: sum(asilposDisc, (r) => r.discounts!) } : {}),
      offRevenue: off.length ? sum(off, (r) => r.offRevenue!) : null,
      offDays: dayCount(off),
      cardShare: share(card),
      bankShare: share(bank),
      card: bank,
      mealCard: sum(list, (r) => r.mealCard),
      ...(bankByBranch ? { cardByBranch: bankByBranch } : {}),
      ...(asilposRows.length ? { dayVat: dayVatOf(asilposRows) } : {}),
      missing,
      ...(waiting ? { pending: missing.filter((d) => waiting.has(d)) } : {}),
      ...(shut ? { closed } : {}),
      partialFrom: partialStart(month, first, openedOn),
      lastDate,
      ...(fromAsilpos.length ? { asilpos: fromAsilpos } : {}),
      ...(fromModpos.length ? { modpos: fromModpos } : {}),
      ...(iade ? { iade } : {}),
    };
  });
}

/**
 * Kasadan uygulanacak değerler (uygulanmayan null). Toplamlar (açık gün, ciro, indirim, ödenmez) ay ortasında başlayan
 * ayda ya da hiç satış yokken uygulanmaz; indirim ve ödenmez hiçbir günde girilmediyse uygulanmaz. Oran her zaman.
 */
export function kasaValues(t: TillMonth): Record<MonthField, number | null> {
  const sums = t.partialFrom === null && t.openDays > 0;
  return {
    openDays: sums ? t.openDays : null,
    posRevenue: sums ? t.posRevenue : null,
    discounts: sums ? t.discounts : null,
    offRevenue: sums ? t.offRevenue : null,
    cardShare: t.cardShare,
  };
}

/**
 * Ayın etkin bilgisi. Alan alan: elle yazılan (boş değil) → o; yoksa kasa raporlarından (uygulanıyorsa); yoksa
 * varsayılan (açık gün, ciro ve oran boş; indirim ve ödenmez 0). Kaynaklar ve kasanın değerleri ekranlar için taşınır.
 */
export function resolveMonth(month: string, entry: MonthEntry | undefined, till: TillMonth | undefined): Month {
  const values = till ? kasaValues(till) : null;
  const sources = {} as Record<MonthField, FieldSource>;
  const pick = (f: MonthField): number | null => {
    const typed = entry?.[f] ?? null;
    if (typed !== null) {
      sources[f] = "manual";
      return typed;
    }
    const fromTill = values?.[f] ?? null;
    sources[f] = fromTill !== null ? "kasa" : "none";
    return fromTill;
  };
  return {
    month,
    openDays: pick("openDays"),
    posRevenue: pick("posRevenue"),
    discounts: pick("discounts") ?? 0,
    offRevenue: pick("offRevenue") ?? 0,
    cardShare: pick("cardShare"),
    note: entry?.note ?? null,
    sources,
    kasa: till && values ? { values, till } : null,
  };
}

/**
 * Aynı ayın iki satırını birleştirir: her alanda İLK DOLU değer kazanır.
 *
 * Ay satırının anahtarı (ay, şube) olduğu için aynı ay şubesiz okumada birden çok satırla gelebilir: silme engellerinin
 * okuması (data-months.ts dataMonths) yalnız "hangi ayın verisi var" diye bakar. Şube başına açılan BOŞ ay satırı (stock.ts,
 * sales.ts ensureMonth) ötekinin elle girilmiş cirosunu, açık gününü ya da notunu ezmemeli. "Tümü"nün rakamı buradan
 * değil, şube şube çözülüp toplanarak gelir (resolveBranchMonths; denetim 13 Kasım HM-02).
 */
function mergeMonthEntries(a: MonthEntry, b: MonthEntry): MonthEntry {
  const note = a.note?.trim() ? a.note : b.note;
  return {
    month: a.month,
    // 0 gerçek bir elle girilmiş değerdir ("bu ay ödenmez yok"), bu yüzden `??` ile yalnız null atlanır
    openDays: a.openDays ?? b.openDays,
    posRevenue: a.posRevenue ?? b.posRevenue,
    discounts: a.discounts ?? b.discounts,
    offRevenue: a.offRevenue ?? b.offRevenue,
    cardShare: a.cardShare ?? b.cardShare,
    note,
  };
}

/** Ay satırları ve kasa ayları birleşir: yalnız kasa raporu olan ay da (satırı yoksa) ay seçicilerde görünür */
export function resolveMonths(entries: MonthEntry[], tills: TillMonth[]): Month[] {
  const byEntry = new Map<string, MonthEntry>();
  for (const e of entries) {
    const prev = byEntry.get(e.month);
    byEntry.set(e.month, prev ? mergeMonthEntries(prev, e) : e);
  }
  const byTill = new Map(tills.map((t) => [t.month, t]));
  return [...new Set([...byEntry.keys(), ...byTill.keys()])].sort().map((m) => resolveMonth(m, byEntry.get(m), byTill.get(m)));
}

/** Bir şubenin ay satırları (elle yazılanlar) ve kasa ayları (yalnız o şubenin satırlarıyla tillMonths) */
export interface BranchMonthInput {
  branchId: string;
  entries: MonthEntry[];
  tills: TillMonth[];
}

/**
 * "Tümü"nün ay bilgisi: her şube kendi elle yazılanı ve kasasıyla ayrı çözülür (resolveMonths), sonra toplanır. Bir
 * şubenin elle yazdığı öteki şubenin kasa cirosunu ezmez (denetim 13 Kasım HM-02); Tümü şubelerin toplamıdır.
 *
 * - Ciro, indirim ve ödenmez: şubelerin toplamı.
 * - Açık gün: günde bir kez. Açık günü kasadan gelen şubelerin günleri birleşir (`unionOf`: yalnız o şubelerin
 *   satırlarıyla tillMonths; verilmezse `combined`); elle yazan şubenin hangi günler açık olduğu bilinmediği için en
 *   büyüğü alınır. Elle daha az gün yazan şubenin kasa günleri birleşime girmez.
 * - Kartlı oran: ciro ağırlıklı.
 * - Kaynak: şubelerden biri elle yazdıysa "manual", değilse biri kasadansa "kasa". Kasa bilgisi (`kasa`) `combined`'dan
 *   (bütün şubelerin satırlarıyla tillMonths).
 *
 * Şube şube sonuç `byBranch`'te: "Tümü"de yazan ekran (Satışlar'ın ay formu) yazdığı şubenin ay satırını gösterir,
 * motor şubeye bağlı personeli ve sabit gideri şubenin günüyle oranlar (engine.ts pnlMonth).
 */
export function resolveBranchMonths(
  branches: readonly BranchMonthInput[],
  combined: TillMonth[],
  unionOf?: (branchIds: readonly string[]) => TillMonth[],
): Month[] {
  const tillOf = new Map(combined.map((t) => [t.month, t]));
  const perBranch = branches.map((b) => ({
    id: b.branchId,
    months: new Map(resolveMonths(b.entries, b.tills).map((m) => [m.month, m])),
    tillMonths: new Set(b.tills.map((t) => t.month)),
  }));
  // Şube altkümesinin kasa ayları (aynı altküme bir kez hesaplanır)
  const unions = new Map<string, Map<string, TillMonth>>();
  const unionTill = (month: string, ids: readonly string[]): TillMonth | undefined => {
    // Ayın kasa satırı olan bütün şubeler: birleşim `combined`'ın kendisi
    const withTill = perBranch.filter((b) => b.tillMonths.has(month)).map((b) => b.id);
    if (!unionOf || withTill.every((id) => ids.includes(id))) return tillOf.get(month);
    const key = [...ids].sort().join("|");
    let byMonth = unions.get(key);
    if (!byMonth) {
      byMonth = new Map(unionOf(ids).map((t) => [t.month, t]));
      unions.set(key, byMonth);
    }
    return byMonth.get(month);
  };
  const keys = new Set([...tillOf.keys(), ...perBranch.flatMap((b) => [...b.months.keys()])]);
  return [...keys].sort().map((month) => {
    const parts = perBranch.flatMap((b): [string, Month][] => {
      const m = b.months.get(month);
      return m ? [[b.id, m]] : [];
    });
    if (!parts.length) return resolveMonth(month, undefined, tillOf.get(month));
    const kasaIds = parts.filter(([, m]) => m.openDays !== null && m.sources?.openDays === "kasa").map(([id]) => id);
    return combineMonths(month, parts, tillOf.get(month), kasaIds.length ? unionTill(month, kasaIds) : undefined);
  });
}

/**
 * Şubelerin aynı ayı tek ay bilgisi (resolveBranchMonths). `till`: bütün şubelerin kasa ayı; `kasaDays`: açık günü
 * kasadan gelen şubelerin kasa ayı (günlerinin birleşimi)
 */
function combineMonths(month: string, parts: readonly [string, Month][], till: TillMonth | undefined, kasaDays: TillMonth | undefined): Month {
  const ms = parts.map(([, m]) => m);
  // Tek şubede değer olduğu gibi kalır; toplamda kuruşa yuvarlanır
  const total = (xs: number[]) => (xs.length === 1 ? xs[0] : kurus(xs.reduce((a, v) => a + v, 0)));
  const sources = {} as Record<MonthField, FieldSource>;
  for (const f of MONTH_FIELDS) {
    const of = ms.map((m) => m.sources?.[f] ?? "none");
    sources[f] = of.includes("manual") ? "manual" : of.includes("kasa") ? "kasa" : "none";
  }
  const revenues = ms.flatMap((m) => (m.posRevenue === null ? [] : [m.posRevenue]));
  // Kasadan gelen açık gün, açık günü kasadan gelen şubelerin günlerinin birleşimi (her birinin gününden az olmaz)
  const days = ms.flatMap((m) =>
    m.openDays === null ? [] : [m.sources?.openDays === "kasa" && kasaDays ? Math.max(m.openDays, kasaDays.openDays) : m.openDays],
  );
  const weighted = ms.filter((m) => m.cardShare != null && (m.posRevenue ?? 0) > 0);
  const weight = weighted.reduce((a, m) => a + m.posRevenue!, 0);
  const cardShare =
    weighted.length > 1 && weight > 0
      ? Math.round((weighted.reduce((a, m) => a + m.cardShare! * m.posRevenue!, 0) / weight) * 10_000) / 10_000
      : (weighted[0]?.cardShare ?? ms.find((m) => m.cardShare != null)?.cardShare ?? null);
  const values = till ? kasaValues(till) : null;
  return {
    month,
    openDays: days.length ? Math.max(...days) : null,
    posRevenue: revenues.length ? total(revenues) : null,
    discounts: total(ms.map((m) => m.discounts)),
    offRevenue: total(ms.map((m) => m.offRevenue)),
    cardShare,
    note: ms.find((m) => m.note?.trim())?.note ?? null,
    sources,
    kasa: till && values ? { values, till } : null,
    byBranch: Object.fromEntries(parts),
  };
}

/**
 * Ayın indiriminin AsilPOS satırlarında zaten düşülmüş kısmı (listDiscount): `whole` ayın bütün satış günleri AsilPOS'tan
 * (ayın 1'i AsilPOS satışlarının sayıldığı ilk günden önce değil), `inLines` kasa satırlarından bilinen AsilPOS günü
 * indirimi (TillMonth.asilposDiscounts). Geçiş günü yoksa (ModPOS şubesi) null
 */
export interface AsilposListPart {
  whole: boolean;
  inLines: number;
}

/** Ayın AsilPOS payı (listDiscountOf); `asilposFrom` AsilPOS satışlarının sayıldığı ilk gün, yoksa null */
export function asilposListPart(m: Pick<Month, "month" | "kasa">, asilposFrom: string | null): AsilposListPart | null {
  if (!asilposFrom) return null;
  return { whole: `${m.month}-01` >= asilposFrom, inLines: m.kasa?.till.asilposDiscounts ?? 0 };
}

/**
 * Satış listesinden düşülecek indirim (hesap sözleşmesi §11): ModPOS'un ürün listesi indirimden öncedir, AsilPOS'un
 * satırları indirimden sonra. Ayın tamamı AsilPOS'sa 0; geçiş ayında ayın indiriminden AsilPOS günlerininki düşülür (elle
 * yazılan ay toplamında da: kasanın bildiği AsilPOS günü indirimi); AsilPOS yoksa ayın indirimi
 */
export function listDiscount(discount: number, asilpos: AsilposListPart | null): number {
  if (!asilpos) return discount;
  if (asilpos.whole) return 0;
  return Math.max(0, kurus(discount - asilpos.inLines));
}

/**
 * Ayın satış listesinden düşülecek indirimi (Tutarlılık, uyarılar, Genel bakış'ın reçeteye göre kârı; −90 ₺ hatası,
 * 23 Kasım 2026). "Tümü"de şube şube: her kasanın AsilPOS günleri kendi ilk gününden (`froms`, Dataset.asilposSales.froms;
 * çok şube) satırlarda indirimli. Şube ayrımı olmayan ayda (tek şubenin satırları) görünümün kasasının ilk günü (birden
 * çok kasa varsa en erkeni)
 */
export function listDiscountOf(info: Month | undefined, froms: PosFroms | null): number {
  if (!info) return 0;
  if (info.byBranch) {
    const parts = Object.entries(info.byBranch).map(([id, m]) => listDiscount(m.discounts, asilposListPart(m, posFromOf(froms, id))));
    return kurus(parts.reduce((a, v) => a + v, 0));
  }
  const only = Object.values(froms ?? {}).reduce<string | null>((a, d) => (a === null || d < a ? d : a), null);
  return listDiscount(info.discounts, asilposListPart(info, only));
}

/**
 * Elle yazılan değer (kasadan gelen ya da boş alan null). Kaynak bilinmiyorsa (testler, ilk aktarımın verisi): açık gün, ciro ve
 * oran boş değilse, indirim ve ödenmez 0 değilse elle yazılmış sayılır.
 */
export function manualOf(info: Month | undefined, f: MonthField): number | null {
  if (!info) return null;
  const v = f === "cardShare" ? (info.cardShare ?? null) : info[f];
  if (info.sources) return info.sources[f] === "manual" ? v : null;
  if (f === "discounts" || f === "offRevenue") return v ? v : null;
  return v;
}

/**
 * Ay satırında elle yazılmış bir şey kalmadı mı (boş satır silinir; ay seçicide deneme ayı kalmasın). İndirim ve
 * ödenmezin 0'ı, ayın kasa raporu yoksa boş sayılır (eski satırların varsayılan sıfırı; etkin değer zaten 0); kasa
 * raporu varsa elle yazılmış 0 kasanın toplamının yerine geçer ve satırla birlikte kaybolmamalıdır.
 */
export function monthRowEmpty(row: Omit<MonthEntry, "month">, hasTill: boolean): boolean {
  const zeroIsEmpty = (v: number | null) => v === null || (v === 0 && !hasTill);
  return row.openDays === null && row.posRevenue === null && row.cardShare === null && !row.note && zeroIsEmpty(row.discounts) && zeroIsEmpty(row.offRevenue);
}

/**
 * Onay bekleyen geç kasa raporlarının günleri, şubesine göre (şube ayrımı, 27 Kasım 2026): `branchId` verilince yalnız o
 * şubenin (isteğin şubesi `requestBranches`'tan; geç rapor isteği açanın kasası), null'da hepsi ("Tümü"nün birleşik
 * satırları). Önceden Marina'nın ay bilgisi Tuzla'nın bekleyen geç raporunun gününü de "onay bekliyor" yazıyordu.
 * Sıralı, tekrarsız
 */
export function pendingLateDays(rows: readonly { day: string | null; branchId: string | null }[], branchId: string | null): string[] {
  // yönetici-kapsamı: sube satırlar çağıranın kapsamıyla okundu
  const days = rows.flatMap((r) => (r.day && (branchId === null || r.branchId === branchId) ? [r.day] : []));
  return [...new Set(days)].sort();
}

/**
 * Eksik günler: "5, 12, 20 Kasım"; fazlası "… ve 2 gün daha" (ay değişirse her gün kendi ayıyla). `pending`: geç raporu
 * onay bekleyen günler, "12 (onay bekliyor)"
 */
export function missingText(days: string[], max = 5, pending: readonly string[] = [], dil: Dil = "tr"): string {
  if (!days.length) return "";
  const m = eksikGunMetin(dil);
  const shown = days.slice(0, max);
  const sameMonth = shown.every((d) => d.slice(0, 7) === shown[0].slice(0, 7));
  const name = (d: string) => (dil === "tr" ? MONTH_NAMES[Number(d.slice(5, 7)) - 1] : tarihEN.ay(d));
  const mark = (d: string) => (pending.includes(d) ? m.onayBekliyor : "");
  const list = sameMonth
    ? `${shown.map((d) => `${Number(d.slice(8, 10))}${mark(d)}`).join(", ")} ${name(shown[0])}`
    : shown.map((d) => `${Number(d.slice(8, 10))} ${name(d)}${mark(d)}`).join(", ");
  return days.length > max ? m.gunDaha(list, days.length - max) : list;
}

/**
 * "3 gün rapor yok: 5, 12, 20 Kasım. O günler açıksanız ciro ve açık gün eksik kalır." Kapalı işaretli günler ayrı
 * cümle: "2 gün kapalı işaretli: 3, 4 Kasım." (eksik gün yoksa yalnız o). Eksik günlerin yedekten sayılanları
 * söylenir: "… AsilPOS'un gün sonundan sayıldı", "… ModPOS föyünden sayıldı" (docs/arsiv/MODPOS-API.md › Ay rakamına yedek)
 */
export function missingSentence(t: Pick<TillMonth, "missing" | "pending" | "closed" | "asilpos" | "modpos">, dil: Dil = "tr"): string {
  const soz = kasaAyMetin(dil);
  const parts: string[] = [];
  const asilpos = t.asilpos ?? [];
  const modpos = t.modpos ?? [];
  // Yalnız eksik günlerin yedekten sayılanları (kapalı işaretli satışsız yedek gün burada sayılmaz)
  const fromAsilpos = t.missing.filter((d) => asilpos.includes(d)).length;
  const fromModpos = t.missing.filter((d) => modpos.includes(d)).length;
  const covered = fromAsilpos + fromModpos;
  if (t.missing.length) {
    const src = fromAsilpos && fromModpos ? soz.cashMonth.asilposGunSonundanVe : fromModpos ? soz.cashMonth.eskiKasaKaydindan : soz.cashMonth.asilposGunSonundan;
    const counted =
      fromAsilpos && fromModpos ? soz.cashMonth.gununCirosuAsilposGun(fromAsilpos, fromModpos) : soz.cashMonth.gununCirosu(covered, src);
    const tail =
      covered === t.missing.length
        ? soz.cashMonth.ciroVeAcikGun(src)
        : covered
          ? soz.cashMonth.sayildiOtekilerAciksanizCiro(counted)
          : soz.cashMonth.oGunlerAciksanizCiro;
    parts.push(soz.cashMonth.gunRaporYok(t.missing.length, missingText(t.missing, 5, t.pending, dil), tail));
  }
  if (t.closed?.length) parts.push(closedSentence(t.closed, dil));
  return parts.join(" ");
}

/** "2 gün kapalı işaretli: 3, 4 Kasım." */
export function closedSentence(days: readonly string[], dil: Dil = "tr"): string {
  const soz = kasaAyMetin(dil);
  return soz.cashMonth.gunKapaliIsaretli(days.length, missingText([...days], undefined, undefined, dil));
}

/**
 * "Kasa raporları 20 Ekim'de başladı; bu ayın ciro, açık gün, indirim ve ödenmezi elle girilir. Kartlı oran kasadan."
 * İlk satır ModPOS föyüyse (ay rakamına yedek; föyler dünden geriye doğru tamamlanırken, docs/arsiv/MODPOS-API.md › Kota ve
 * çekme sırası): "ModPOS föyleri 12 Eylül'den itibaren var; …"
 */
export function partialSentence(t: Pick<TillMonth, "partialFrom" | "modpos">, dil: Dil = "tr"): string {
  const soz = kasaAyMetin(dil);
  return soz.cashMonth.buAyinCiroAcik(partialHead(t, dil));
}

/** Ay ortasında başlayan ilk ayın başı: kasa raporları ya da (ilk satır föyse) ModPOS föyleri */
function partialHead(t: Pick<TillMonth, "partialFrom" | "modpos">, dil: Dil = "tr"): string {
  const soz = kasaAyMetin(dil);
  const p = t.partialFrom!;
  return t.modpos?.includes(p) ? soz.cashMonth.eskiKasaKayitlariItibaren(dayAblativeTR(p, dil)) : soz.cashMonth.kasaRaporlariBasladi(dayLocativeTR(p, dil));
}

/**
 * Kasa sayfasındaki tek satır: ayın açık günü ve cirosu nereden geliyor (Satışlar'a bağlantının metni). Ayın kasa
 * raporu yoksa null. Ayda ModPOS föyünden sayılan gün varsa söylenir: "… kasa raporlarından (15 gün ModPOS föyünden
 * sayıldı)"; ayın bütün satırları föyse "… ModPOS föyünden" (docs/arsiv/MODPOS-API.md › Ay rakamına yedek).
 */
export function kasaMonthLine(info: Month | undefined, para: ParaBicimi, dil: Dil = "tr"): string | null {
  const soz = kasaAyMetin(dil);
  const t = info?.kasa?.till;
  if (!info || !t) return null;
  if (t.partialFrom) return soz.cashMonth.buAyinAcikGun(partialHead(t, dil));
  const foy = t.modpos?.length ?? 0;
  const onlyFoy = foy > 0 && !t.reported && !t.asilpos?.length;
  const fromTill = onlyFoy ? soz.cashMonth.eskiKasaKaydindan : foy ? soz.cashMonth.kasaRaporlarindanGunEski(foy) : soz.cashMonth.kasaRaporlarindan;
  const inTill = onlyFoy ? soz.cashMonth.eskiKasaKaydinda : soz.cashMonth.kasaRaporlarinda;
  const days = info.sources?.openDays;
  const pos = info.sources?.posRevenue;
  // Ciro kasadan geliyorsa ve Z toplamlarının içinden ödenmez düştüyse söylenir (docs/KASA-RAPORU.md › Ciro ve ödenmez)
  const off = pos === "kasa" && t.offInPos ? soz.cashMonth.odenmezIkramDusuldu(para.money(t.offInPos)) : "";
  if (days === "kasa" && pos === "kasa") return soz.cashMonth.buAyinAcikGun2(fromTill, off);
  const k = info.kasa!.values;
  if (days === "manual" && pos === "manual") {
    return k.openDays !== null && k.posRevenue !== null
      ? soz.cashMonth.buAyinAcikGun3(inTill, k.openDays, para.money(k.posRevenue), foy && !onlyFoy ? soz.cashMonth.gunuEskiKasaKaydindan(foy) : "")
      : soz.cashMonth.buAyinAcikGun4;
  }
  if (days === "kasa") return soz.cashMonth.buAyinAcikGunu(fromTill);
  if (pos === "kasa") return soz.cashMonth.buAyinCirosuAcik(fromTill, off);
  return soz.cashMonth.buAySatisYok(inTill);
}
