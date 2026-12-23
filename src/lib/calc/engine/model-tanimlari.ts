import { money, monthLabel, num, pct, tl } from "../../format";
import { dayRangeTR } from "../../asilpos/sales";
import type { Dil } from "../../dil";
import { ayDegeriMetin } from "../../month-settings-metin";
import type { OptionKind, SiteRevenue } from "../../site-sales/calc";
import type { SiteSalesLine } from "../../site-sales/schema";
import type { StockLayer } from "../fifo";
import type {
  Category,
  ExpenseCategory,
  FixedExpense,
  FixedPeriod,
  FixedSection,
  Ingredient,
  Month,
  Product,
  RecipeItem,
  SalesLine,
  Settings,
  Staff,
} from "../types";
import { sum } from "./yardimcilar";
import type { ProductEconomics } from "./urun-ekonomisi";
import type { FixedHistoryEntry, RangeStatus, StaffHistoryEntry } from "./surumler";
import type { PersonnelSummary, StaffCost } from "./personel";

// ============================================================================
// Model
// ============================================================================

export interface RecipeLineCalc {
  item: RecipeItem;
  ingredient: Ingredient | undefined;
  qty: number;
  qtyError: string | null;
  unitCost: number;
  vatRate: number;
  total: number;
  totalVatIncl: number;
  isPackaging: boolean;
}

export interface ProductCalc extends ProductEconomics {
  product: Product;
  category: Category | undefined;
  key: string;
  lines: RecipeLineCalc[];
}

export interface SalesLineCalc {
  line: SalesLine;
  product: ProductCalc | undefined;
  /** Satır bir menü ürününe bağlı (HİZMET değil); reçetesi boş olsa da (bkz. noRecipe) */
  matched: boolean;
  /**
   * Bağlı ürünün reçetesi boş ya da malzemeleri fiyatsız (maliyeti 0, durumu "Reçete yok"): maliyeti eşleşmeyen satır
   * gibi net × ayın ortalama maliyet oranıyla tahmin edilir ve ortalama orana girmez (denetim E-47). Ürün kâr
   * sıralamalarında olduğu gibi burada da sıfır maliyet sayılmaz: yoksa satırın bütün cirosu kâr görünürdü
   */
  noRecipe: boolean;
  /**
   * Satır "eski ürün" olarak bırakılmış (SalesLine.legacy): ürünü yok, HİZMET değil; eşleşmeyen sayısına girmez, maliyeti
   * eşleşmeyen satır gibi net ciro × ortalama maliyet oranıyla tahmini kalır
   */
  legacy: boolean;
  /**
   * Mağaza ürünü (PN07): satırın bütün günleri perakende kimlikli (SalesLine.perakendeKimlikli, karışık değil); ürünü yok,
   * HİZMET ve eski ürün değil. Panelin ürününe bağlanamaz, eşleşmeyen sayısına girmez; maliyeti eşleşmeyen satır gibi net
   * ciro × ortalama maliyet oranıyla tahmini kalır (sınıflandırma; ay toplamı ve kâr aynı). Yalnız doğruyken yazılır
   */
  perakende?: true;
  /** Reçeteye göre birim maliyet; eşleşmeyen, HİZMET ve reçetesi boş satırda null (maliyet tahmini ya da yok) */
  unitCost: number | null;
  net: number;
  cost: number;
  commission: number;
  grossProfit: number;
  margin: number;
}

export interface MonthSales {
  month: string;
  info: Month | undefined;
  lines: SalesLineCalc[];
  qty: number;
  revenue: number;
  net: number;
  cost: number;
  commission: number;
  grossProfit: number;
  margin: number;
  /** Reçeteli (maliyeti > 0) ürüne bağlı satırların net cirosu ve reçete maliyeti: ortalama maliyet oranının dayanağı */
  matchedNet: number;
  matchedCost: number;
  /** matchedCost ÷ matchedNet: eşleşmeyen, reçetesi boş ve online tahmini satırlara uygulanır */
  avgCostRatio: number;
  /**
   * Maliyet eksik (EX1 PR 13): ayda reçeteli ürüne bağlı satış yok (`matchedNet` 0) ama maliyeti ortalama oranla tahmin
   * edilen satır var (eşleşmeyen, eski ürün, reçetesi boş): oran 0 olduğu için o satırların maliyeti 0 sayıldı. Rakam
   * değişmez (başka aydan oran tahmini yapılmaz); Satışlar, Genel bakış uyarısı ve dışa aktarım bunu söyler
   */
  costIncomplete: boolean;
  /** Ürüne ve HİZMET'e bağlı olmayan satırlar; "eski ürün" bırakılanlar (legacy) ve mağaza ürünleri (perakende) burada yok */
  unmatched: SalesLineCalc[];
  /**
   * Mağaza ürünleri (SalesLineCalc.perakende; PN07): bütün günleri perakende kimlikli satırlar. Eşleşmeyen sayısına girmez,
   * maliyetleri ortalama oranla tahmini. Kafede hep boş
   */
  perakende: SalesLineCalc[];
  /** "Eski ürün" bırakılan satırlar (SalesLineCalc.legacy); eşleşmeyen sayısına girmez, maliyetleri ortalama oranla tahmini */
  legacy: SalesLineCalc[];
  /** Ürüne bağlı ama ürünün reçetesi boş satırlar (SalesLineCalc.noRecipe); maliyetleri ortalama oranla tahmini */
  noRecipe: SalesLineCalc[];
  services: SalesLineCalc[];
  /** HİZMET işaretli satırların cirosu (KDV dahil): net'i hizmet KDV oranıyla ayrılır */
  serviceRevenue: number;
  soldByProduct: Map<number, number>;
}

export type PnlRowKind = "auto" | "manual" | "total" | "ratio" | "info";

export interface PnlCell {
  value: number | null;
  computed: number | null;
  overridden: boolean;
  /** Elle girilen hücrenin notu (pnl_entries.note) */
  note?: string | null;
  /**
   * Sabit gider ve stopaj satırında: kalem bu ayda geçerlilik aralığının dışında (başlamadı ya da bitti) ya da silinmiş.
   * Elle girilmiş tutar varsa yine de sayılır (overridden = true); yoksa Gelir-gider'de hücre salt okunur
   */
  outOfRange?: boolean;
  /** Bu ayın hesabı nasıl yapıldı (hücrenin ipucuna eklenir), ör. POS komisyonunun kart payı */
  info?: string;
  /** Bu ayda dikkat edilecek bir durum (hücrede görünür), ör. POS komisyonu bir faturayla çift sayılabilir */
  warn?: string;
  /** Değerin altında küçük yazı: hesabın yöntemi, ör. mal maliyetinde "sayım" ya da "reçeteye göre tahmini" */
  tag?: string;
}

/**
 * Gelir-gider'in personel satırı `personnel:employer`: Personel'deki maliyet − net maaş. Yalnız işveren SGK'sı değil,
 * çalışanların kendi SGK + işsizlik kesintisi ve yemek / yol / prim ekleri de içindedir (denetim E-44): bordrodaki
 * işveren payı yazılırsa ödenen kesintiler ve ekler giderden düşerdi. Genel bakış da aynı adı kullanır (insights.ts)
 */
export const PERSONNEL_EXTRA_LABEL = "PERSONEL SGK, KESİNTİLER + EK ÖDEMELER (maliyet − net)";
export const PERSONNEL_EXTRA_HINT =
  "Personel sayfasındaki maliyet − net maaş: çalışanların SGK + işsizlik kesintisi, işveren SGK + işsizlik payı ve yemek / yol / prim ekleri; × (açık gün ÷ ayın gün sayısı), maaş satırı gibi. Yemek kartı kendi satırındadır (PERSONEL YEMEK KARTI). Elle yazacaksanız bordrodaki toplam işveren maliyeti − net maaşlar − yemek kartı (yemek / yol / prim dahil); yalnız işveren payını yazmayın.";

/** Gelir-gider'in işletme geneli payı satırı (Faz 5, sahibin kararı 4; yalnız şube seçiliyken, bilgi) */
export const SHARED_KEY = "shared:total";
export const SHARED_ROW_LABEL = "İŞLETME GENELİ PAYI (bilgi)";
export const SHARED_ROW_HINT =
  "Şubenin kârına girmez; Tümü'de bir kez sayılır. İşletme geneli giderlerin dönemdeki tamamı (bölüştürme değil): şubesi seçilmemiş sabit giderler ve stopajı, şubesi boş harcamalar ve harcamaya bağlı faturalar, Gelir-gider'e elle yazılan tutarlar (su, doğalgaz, harici…), komisyon faturaları. Tümü'nün günüyle oranlanır. Yazmak ya da düzeltmek için soldan Tümü'nü seçin.";

/** İşletme geneli payının bileşimi: en büyük kalemler ("Instagram reklamı 30.000 ₺, SU GİDERİ 2.000 ₺ …") */
export function sharedInfoText(parts: readonly { label: string; amount: number }[]): string {
  if (!parts.length) return "Bu ay işletme geneli gider yok.";
  const top = [...parts].sort((a, b) => b.amount - a.amount);
  const head = top.slice(0, 5).map((x) => `${x.label} ${tl(x.amount)}`);
  return `İşletme geneli: ${head.join(", ")}${top.length > 5 ? ` ve ${top.length - 5} kalem daha` : ""}. Şubenin kârına girmez; Tümü'de bir kez sayılır.`;
}

/** Gelir-gider'in personel yemek kartı satırı (Faz 5; işaretli kişilerin günlük tutar × günü) */
export const MEAL_CARD_KEY = "personnel:meal";
/** Gelir-gider'in part-time satırı (Faz 5; günlük ücret × çağrıldığı gün + ek ödeme) */
export const PART_TIME_KEY = "personnel:parttime";
export const PART_TIME_ROW_LABEL = "PART-TIME (GÜNLÜK ÜCRET)";
export const PART_TIME_HINT =
  "Maaşlar'da part-time kişiler: günlük ücret × Vardiya'da o şubede çağrıldığı gün + ek ödeme (yemek kartı kendi satırında). Günlük ücret işletmenin gün başına maliyetidir, SGK brütleştirmesi yok. Gün oranı uygulanmaz; süren ayda bugüne kadarki vardiyalar (kasa raporlarının son günü, rapor yoksa elle girilen açık gün; ay bilgisi yoksa 0, maaş satırı gibi). Vardiya kişisi bağlı değilse tutar tahmin edilmez, hücre uyarır.";
/** Net maaş dışındaki personel hücreleri (vergi köprüsü bunları maliyet − net ile birlikte sayar) */
export const PERSONNEL_SUB_KEYS: readonly string[] = ["personnel:employer", MEAL_CARD_KEY, PART_TIME_KEY];

/** Part-time hücresinin bileşimi: "Ayşe: 10 gün × 1.500 ₺ + ek 2.000 ₺" */
export function partTimeText(rows: readonly Pick<StaffCost, "staff" | "calledDays" | "dailyWages">[]): string {
  const parts = rows
    .filter((r) => r.calledDays !== null)
    .map((r) => `${r.staff.name}: ${r.calledDays} gün × ${tl(r.staff.dailyWage ?? 0)}${r.staff.extras ? ` + ek ${tl(r.staff.extras)}` : ""}`);
  return parts.length ? `${parts.join(" · ")}. Vardiya'daki çalışma günleri; brütleştirilmez.` : "Vardiya'ya bağlı part-time kişi yok.";
}

/**
 * Part-time hücresinin kişisiz bileşimi (maaşı görmeyen okuma): yalnız kişi sayısı. Ad, gün,
 * günlük ücret ve ek ödeme yok (tek kişide gün ya da ücret, toplamla birlikte öbürünü verirdi)
 */
export function partTimeCountText(rows: readonly Pick<StaffCost, "calledDays">[]): string {
  const linked = rows.filter((r) => r.calledDays !== null).length;
  return linked
    ? `${linked} part-time kişi: günlük ücret × Vardiya'daki çalışma günü + ek ödeme; brütleştirilmez. Kişi kişi döküm yöneticide.`
    : "Vardiya'ya bağlı part-time kişi yok.";
}

/** Bağlantısız part-time uyarısı (hücre ve Maaşlar) */
export function partTimeUnlinkedText(people: readonly Pick<Staff, "name">[], dil: Dil = "tr"): string {
  return ayDegeriMetin(dil).partTimeBaglantisiz(people.map((p) => p.name).join(", "));
}

/** Bağlantısız part-time uyarısının kişisiz hâli (maaşı görmeyen rol): kişi sayısı, ad yok; Maaşlar yöneticinin */
export function partTimeUnlinkedCountText(count: number): string {
  return `${count} part-time kişinin Vardiya kişisi bağlı değil, çağrıldığı gün bilinmiyor; günlük ücreti sayılmadı (tahmin yok). Bağlantıyı yönetici Maaşlar'da seçer.`;
}
export const MEAL_CARD_ROW_LABEL = "PERSONEL YEMEK KARTI";
export const MEAL_CARD_HINT =
  "Maaşlar'da yemek kartı işaretli kişiler: günlük tutar × ayda gün (Ayarlar › Personel yemek kartı, 330 ₺ × 26); brütleştirilmez, SGK'ya girmez. × (açık gün ÷ ayın gün sayısı), maaş satırı gibi; biten ayın her AsilPOS günü çalışanlarıyla geldiyse gün AsilPOS'ta çalıştığı gündür, oranlanmaz. İşletme geneli \"Personel yemeği\" sabit gideri de varsa aynı yemek iki kez sayılabilir (Genel bakış uyarır).";

/**
 * Yemek kartı hücresinin bu ayki bileşimi: "2 kişi × 330 ₺ × 26 gün = 17.160 ₺" (gün oranıyla). AsilPOS'ta çalıştığı
 * günle sayılan kişiler (LM-4b) adıyla ve günüyle yazılır; onların payı oranlanmaz (`ratio` yalnız ötekilere).
 * `names: false` (maaşı görmeyen rol; ModelOptions.personal): AsilPOS'lular da yalnız sayıyla ("2 kişi = 13.200 ₺")
 */
export function mealCardText(
  rows: readonly (Pick<StaffCost, "mealCard" | "mealDays"> & Partial<Pick<StaffCost, "asilposDays">> & { staff?: Pick<Staff, "name" | "kind"> })[],
  st: Pick<Settings, "mealCardDaily">,
  ratio: number,
  days: number,
  dim: number,
  opts: { names?: boolean } = {},
): string {
  const flagged = rows.filter((r) => r.mealCard > 0);
  const isAsilpos = (r: (typeof flagged)[number]) => r.asilposDays != null && r.staff?.kind !== "part_time";
  // Oran yalnız varsayılan günle sayılanlara: baş onların toplamı, AsilPOS'lular ayrı (hücre değeri = baş × oran + AsilPOS)
  const rest = flagged.filter((r) => !isAsilpos(r));
  const fromAsilpos = flagged.filter(isAsilpos);
  const parts: string[] = [];
  if (rest.length || !fromAsilpos.length) {
    const total = sum(rest.map((r) => r.mealCard));
    const dayCounts = [...new Set(rest.map((r) => r.mealDays))];
    const head =
      dayCounts.length === 1
        ? `${rest.length} kişi × ${tl(st.mealCardDaily)} × ${dayCounts[0]} gün = ${tl(total)}`
        : `${rest.length} kişi, günlük ${tl(st.mealCardDaily)}: ${tl(total)}`;
    parts.push(`${head}${Math.abs(ratio - 1) > 1e-9 ? ` × ${days} / ${dim} gün` : ""}`);
  }
  if (fromAsilpos.length) {
    const who = opts.names === false ? `${fromAsilpos.length} kişi` : fromAsilpos.map((r) => `${r.staff?.name ?? "kişi"} ${r.asilposDays} gün`).join(", ");
    parts.push(`AsilPOS'ta çalıştığı günle (oranlanmaz): ${who} = ${tl(sum(fromAsilpos.map((r) => r.mealCard)))}`);
  }
  return `Yemek kartı ${parts.join("; ")}; brütleştirilmez.`;
}

/** `personnel:employer` hücresinin bu ayki bileşimi (gün oranıyla; parçaların toplamı hücrenin hesaplanan değeri) */
export function personnelExtraText(
  p: Pick<PersonnelSummary, "deductions" | "employerSgk" | "employerUnemployment" | "extras">,
  ratio: number,
  days: number,
  dim: number,
  legal = false,
): string {
  const parts = [
    `${legal ? "çalışanların SGK, işsizlik, gelir ve damga vergisi kesintisi" : "çalışanların SGK + işsizlik kesintisi"} ${tl(p.deductions * ratio)}`,
    `işveren SGK + işsizlik ${tl((p.employerSgk + p.employerUnemployment) * ratio)}`,
    `yemek / yol / prim ${tl(p.extras * ratio)}`,
  ];
  return `Bu ay${Math.abs(ratio - 1) > 1e-9 ? ` (${days} / ${dim} gün)` : ""}: ${parts.join(", ")}.${legal ? ` ${PERSONNEL_LEGAL_NOTE}` : ""}`;
}

/** Hesap kuralı sürümü 3 ayında personel hücresinin notu (EX1 PR 10) */
export const PERSONNEL_LEGAL_NOTE =
  "Hesap kuralı sürümü 3: tam zamanlı kişilerin brütü ve işveren payı yasal bordrodan (gelir vergisi yıl içi kümülatif matrahla, asgari ücret istisnası, damga vergisi, yılın SGK oranları); Maaşlar'daki SGK oranları bu ayda kullanılmaz.";

/**
 * Sürüm 3 ayında işe başlama ayı boş kişilerin uyarısı: yıl içi matrah varsayımla (şubesinin ilk satış ayından). Yalnız
 * varsayım ayın rakamını etkilediğinde gösterilir (engine legalStartAssumed). İşe başlama ayını girmek kapanmış sürüm 3
 * aylarının kümülatifini de değiştirebilir; Maaşlar o kaydı reddeder (EX1 PR 10-b, src/server/staff-legal-lock.ts): metin
 * önce dönemin açılmasını söyler
 */
export function legalStartAssumedText(people: readonly Pick<Staff, "name">[], names = true): string {
  const who = names ? `${people.map((p) => p.name).join(", ")}: işe başlama ayı boş` : `${people.length} kişinin işe başlama ayı boş`;
  return `${who}; yasal bordronun yıl içi matrahı şubesinin ilk satış ayından sayıldı (varsayım). Maaşlar'da işe başlama ayını girin; aynı yılın kapanmış bir hesap kuralı sürümü 3 ayının personel rakamını değiştirecekse önce dönemi açın (Ayarlar › Dönem kapanışı).`;
}

/** Sürüm 3 ayında yılın bordro değerleri tabloda yok ya da açıklanmamış: son bilinen yılın değerleriyle (tahmin) */
export function legalEstimatedText(month: string): string {
  return `${month.slice(0, 4)} bordro değerleri henüz açıklanmadı: yasal bordro son bilinen yılın değerleriyle hesaplandı (tahmin).`;
}

/**
 * Banka POS komisyonunun bir şubesi (posCommission), şubenin kendi görünümündeki tutarla: kasa kartı varsa kart × şubenin
 * oranı (kuruşa yuvarlanır); yoksa kartsız ay formülü (`kartsizAyPosOf`): ciro × Ayarlar'daki oran × şubenin banka kartı payı
 * (sürüm 1 aylarda yuvarlanmaz; hesap kuralı sürümü 2'de kuruşa yuvarlanır)
 */
export interface PosCommissionPart {
  branchId: string | null;
  /** Kasa raporlarındaki banka kartı (KDV dahil, yemek kartı hariç); kasa kartı uygulanmıyorsa null */
  card: number | null;
  /** Kasa kartı olan şubede şubenin POS oranı; olmayanda Ayarlar'daki eski genel oran */
  rate: number;
  amount: number;
}

/** Ayın banka POS komisyonu (Gelir-gider ve Satışlar aynı tutar) ve şube şube kırılımı */
export interface PosCommission {
  amount: number;
  parts: PosCommissionPart[];
}

/** Oran: %2, %1,5 */
const ratePct = (r: number) => `%${num(r * 100, 2)}`;

/** Satışlar'ın ve Genel bakış'ın komisyon satırı açıklaması (kasa kartı olan ay, liste kasa raporlarına yetişmiş) */
export const POS_COMMISSION_SAME_NOTE =
  "Banka POS komisyonu Gelir-gider'deki tutarın aynısıdır: şube şube kasa raporlarındaki banka kartı (yemek kartı hariç) × şubenin POS oranı (Şubeler), satırlara ciro payıyla dağıtılır. Yemek kartlarının komisyonu kendi faturalarıyla sayılır.";

/**
 * Satışlar'ın banka POS komisyonu (model.salesPosCommission): aynı kural (şube şube kart × oran), satış listesinin
 * dönemiyle. Ay bitince ya da liste kasa raporlarına yetişince Gelir-gider'in tutarıdır (`period` null); süren ayda liste
 * kasa raporlarından kısaysa (listPeriod) listenin günlerinin kartıyla: satırlar o günlerin satışıdır, Genel bakış'ın
 * reçeteye göre kârı da o dönemle hesaplanır
 */
export interface SalesPosCommission {
  /** Satışlar'ın tutarı (satırlara ciro payıyla) */
  amount: number;
  /** Gelir-gider'in tutarı (posCommission: ayın bugüne kadarki kasa raporları) */
  month: PosCommission;
  /** Tutar yalnız listenin günleri içinse o dönem; null: ayın tamamı, Gelir-gider'le aynı */
  period: { from: string; through: string } | null;
}

/** Satışlar'ın ve Genel bakış'ın komisyon satırı açıklaması: listenin dönemiyle sayıldıysa neden Gelir-gider'den farklı */
export function posCommissionNote(spc: SalesPosCommission): string {
  if (!spc.period) return POS_COMMISSION_SAME_NOTE;
  return `Banka POS komisyonu satış listesinin günleri (${dayRangeTR(spc.period.from, spc.period.through)}) için: o günlerin kasa raporlarındaki banka kartı (yemek kartı hariç) × şubenin POS oranı, satırlara ciro payıyla dağıtılır. Gelir-gider ayın bugüne kadarki bütün kasa raporlarıyla sayar (${money(spc.month.amount)}); liste kasa raporlarına yetişince iki tutar aynı olur. Yemek kartlarının komisyonu kendi faturalarıyla sayılır.`;
}

/** Banka POS komisyonunun kısa açıklaması: "Marina kart 24.774,25 ₺ × %2 = 495,49 ₺" */
export function posCommissionText(pc: PosCommission, nameOf: (id: string | null) => string | null = (id) => id): string {
  const parts = pc.parts.map((p) => {
    const name = nameOf(p.branchId);
    const who = name ? `${name} ` : "";
    return p.card !== null
      ? `${who}kart ${money(p.card)} × ${ratePct(p.rate)} = ${money(p.amount)}`
      : `${who}ciro × ${ratePct(p.rate)} × banka kartı payı = ${money(p.amount)} (kasa kartı yok)`;
  });
  return `Banka POS komisyonu, yemek kartı hariç: ${parts.join("; ")}.`;
}

/** POS komisyonu hücresinin bu ayki kart payı: nereden ve yemek kartı hariç mi (bankShareOf) */
export function bankShareText(b: { rate: number; source: "manual" | "kasa" | "ayar"; split: boolean; meal: number | null }): string {
  const p = (r: number) => pct(r);
  if (b.split && b.source === "kasa") return `Kart payı ${p(b.rate)}: kasa raporlarından kart ÷ Z toplamı${b.meal ? ` (yemek kartı ${p(b.meal)} hariç)` : ""}.`;
  if (b.split) return `Kart payı ${p(b.rate)}: elle yazılan kartlı orandan kasa raporlarındaki yemek kartı payı (${p(b.meal ?? 0)}) düşüldü.`;
  if (b.source === "manual") return `Kartlı satış oranı ${p(b.rate)} (elle yazılan; kasa raporu yok, yemek kartı payı ayrılamadı).`;
  return `Kartlı satış oranı ${p(b.rate)} (Ayarlar; bu ay kasa raporu yok, yemek kartı payı ayrılamadı).`;
}

export interface PnlRowDef {
  key: string;
  label: string;
  section: string;
  kind: PnlRowKind;
  /** Kullanıcı bu hücreyi değiştirebilir mi? (auto satırlar üzerine yazılabilir) */
  editable: boolean;
  hint?: string;
  /** Satır adının altında soluk alt yazı (ör. tedarikçinin sattığı ürünler: "kahve, süt") */
  sub?: string;
  /** fixed:<id> satırlarında sabit gider kimliği (silinmiş kalemde kimlik var, kalem yok) */
  fixedId?: number;
  /** Formatlama: para mı oran mı gün mü */
  format?: "money" | "percent" | "days";
  strong?: boolean;
}

/** Her ay girilen bir harcama kategorisinin bir ayın başabaşına ve tahminine giren tutarı (model.monthlyExpensePlan) */
export interface MonthlyExpensePlan {
  cat: ExpenseCategory;
  /** Girilen harcamalar + bağlı fatura kategorisindeki faturalar (Aylık harcamalar'daki satırın tutarı) */
  amount: number;
  /** Bunun girilen harcamalardan gelen kısmı (ödenen tutar) */
  entries: number;
  /**
   * Nakit karşılığı: girilen harcamalar + bağlı faturaların ödenecek tutarı (KDV dahil; nakit planı bunu yayar). Bağlı
   * fatura yoksa `entries`
   */
  cash: number;
  /** Ayın kendi tutarı (taşınan tutarda "bu ay girilmedi" mi "daha az girildi" mi; E-13) */
  entered: number;
  /** entered: ayın kendi girişi; carried: önceki bir ayın (geçen ay ya da süren ay) tutarı taşındı */
  source: "entered" | "carried";
  /** Tutarın alındığı ay */
  from: string;
}

/**
 * Yabancı para birimli şubenin ayının KDV hariç cirosu nasıl bulundu (P11; posNet'in `ulke` alanı, yalnız
 * `Dataset.yabanciKdv` varken): Genel bakış'ın "Net satış (KDV hariç)" kartının dökümü bunu yazar
 */
export interface UlkeKdvDokumu {
  /** Ülkenin standart oranı (0,16 = %16) */
  oran: number;
  /** Ayın cirosu tek seferde oranla bölündü: ciro ay bilgisinden (elle) ya da kasanın gün gün satırı yok */
  ayToplami: boolean;
  /** Kasanın KDV dökümü günün cirosunu tutan günler: gün sayısı, KDV dahil ciro, matrah ve KDV (dökümden) */
  dokum: { gun: number; ciro: number; matrah: number; kdv: number };
  /** Ülkenin oranıyla bölünen kısım: gün sayısı (dökümsüz ya da tutmayan gün; ay toplamında 0), KDV dahil ciro, matrah */
  oranla: { gun: number; ciro: number; matrah: number };
}

/**
 * Ayın önceki gün iadeleri (PN05; hesap sözleşmesi §5, docs/PARA-BICIMI.md › Önceki gün iadeleri): mağaza kasasının önceki
 * günlerin fişinden yaptığı iadeler, iadenin yapıldığı ayda. Yalnız ciro kasadan geliyorken (ay bilgisinin cirosu elle
 * yazılmışsa iade düşülmez: elle yazılan geçerlidir). `total` KDV dahil; `base` matrahı: dökümü tutan günler dökümden,
 * öteki günler günün oranıyla (yabancı şubede ülkenin oranı, Türkiye'de Ayarlar'ın satış KDV'si) ayrı ayrı kuruşa;
 * `vat` = total − base. Yabancı şubede ülkenin oranı bilinmiyor ve dökümsüz iade günü varsa `base` ve `vat` null (KDV
 * hariç ciro zaten hesaplanmaz)
 */
export interface AyIadesi {
  count: number;
  total: number;
  base: number | null;
  vat: number | null;
}

/**
 * Gelir-gider'in iadeli ayda AYLIK CİRO'nun altındaki satırı: net ciro (KDV dahil) = AYLIK CİRO − önceki gün iadeleri
 * (PN05). Satır yalnız gösterilen aylardan biri iadeliyse vardır: iadesiz yılın tablosu bugünkü gibi
 */
export const IADE_NET_KEY = "revenue:iade";

export interface PnlMonthCalc {
  month: string;
  info: Month | undefined;
  openDays: number;
  /** Aylık kalemlerin ve personelin günü (prorationDays): elle açık gün ya da kasa raporlarının kapsadığı takvim günü */
  prorationDays: number;
  dim: number;
  /** prorationDays ÷ ayın gün sayısı */
  ratio: number;
  cells: Map<string, PnlCell>;
  purchases: number;
  /** Açılış ve kapanış: sayım ya da sayımsız ayda tahmini devir (stockFlow); mal maliyeti = açılış + alınan − kapanış */
  opening: number;
  closing: number;
  cogs: number;
  /** Mal maliyetinin yöntemi ve açıklaması; bu aydan sonraki ya da verisi olmayan ayda null */
  cogsMethod: CogsMethod | null;
  cogsInfo: string | null;
  /** Yalnız sayımla açılış ve kapanış (sayım yoksa 0; elle yazılan geçer): vergi hesabı bunu kullanır */
  countOpening: number;
  countClosing: number;
  /** Resmi kirası olan kalemler: bu aya düşen resmi brüt kira (kiranın gün payıyla) ve stopaj hücresinin değeri */
  officialRent: { id: number; gross: number; stopaj: number }[];
  sections: Record<FixedSection | "komisyon", number>;
  /**
   * İşletme geneli giderler (Faz 5, sahibin kararı 4): şubesi boş sabit gider ve stopajı, silinmiş kalemin elle girişi,
   * elle hücreler, şubesi boş harcama ve harcamaya bağlı faturalar, komisyon faturaları. "Tümü"de bölümlerinin içinde
   * (bir kez); tek şube seçiliyken bölümlere ve kâra girmez, "İşletme geneli payı (bilgi)" satırıdır. `keys`: tamamı
   * işletme geneli olan hücreler (harcama hücresi şubede şubenin kendi kaydıdır, işletme geneli kısmı `parts`'ta)
   */
  shared: { total: number; parts: { key: string; label: string; amount: number }[]; keys: ReadonlySet<string>; hidden?: boolean };
  /**
   * Şubeye yazılan giderler, şube kimliği başına (Faz 5; Tümü'nün şube kırılımı, src/lib/branch-breakdown.ts): şubesi
   * seçilmiş sabit gider ve stopajı, şubesi seçilmiş harcama kaydı (mal dışı), kişinin şubesine göre personel. Fiziksel
   * olmayan kanala (online) yazılan gider kırılımda kendi sütununda görünür. Elle yazılmış personel hücresi bölünmez
   */
  byBranch: Readonly<Record<string, number>>;
  expenses: number;
  /** ModPOS cirosu (KDV dahil, Satışlar'a girilen); girilmediyse null */
  revenue: number | null;
  /**
   * ModPOS cirosunun hizmet (karaoke) payı, KDV dahil: Satışlar'da HİZMET işaretli satırların cirosu, ay cirosuyla
   * sınırlı. revenueNet'te hizmet KDV oranıyla, kalanı satış KDV oranıyla ayrılır; satış listesi yoksa 0.
   */
  serviceRevenue: number;
  /** ModPOS cirosu, KDV hariç (iadeli ayda önceki gün iadesinin matrahı düşülmüş; PN05) */
  revenueNet: number | null;
  /**
   * Ayın önceki gün iadeleri (PN05; posNet'in `iade`'si): yalnız iadeli ve cirosu kasadan gelen ayda. `revenue` satışın
   * cirosudur (Z, iadeden önce), net ciro (KDV dahil) = revenue − iade.total. İadesiz ayda alan yok
   */
  iade?: AyIadesi;
  /** laffogato.net'in online satışı (KDV hariç); ay hiç çekilmediyse null (0 değil) */
  site: SiteMonthRevenue | null;
  /** Kârın ve oranların cirosu: ModPOS (KDV hariç) + online; ikisi de yoksa null */
  revenueTotalNet: number | null;
  /** revenueTotalNet − giderler */
  profit: number;
}

/**
 * Ayın ay sonu görünümünün günleri (docs/planlar/ay-sonu-tahmini.md §6.1; `pnlMonth(ay, { monthEnd })`). Görünüm aylık
 * kalemleri ve maaşı ay bitmiş gibi sayar; ciro, mal maliyeti, komisyon, harcama, fatura ve elle hücreler bugüne kadarki
 * kalır. Biten bir ayda `openDays` ayın açık günü verilince görünüm `pnlMonth(ay)` ile hücre hücre aynıdır
 */
export interface MonthEndDays {
  /** Ayın tahmini açık günü: bugüne kadarki açık gün + kalan ve eksik günler (kapalı işaretliler hariç) */
  openDays: number;
  /** "Tümü"de şube şube aynısı (info.byBranch); verilmeyen şube kendi bilgisiyle */
  byBranch?: Readonly<Record<string, number>>;
}

/**
 * Mal maliyetinin yöntemi (Gelir-gider'in ay sütununda): "sayim" açılış + alınan − ay sonu sayımı; "dagitim" sayım
 * aralığına reçeteye göre tüketim oranında dağıtıldı (tahmini); "tahmin" kapanışı henüz bilinmeyen ay, reçeteye göre;
 * "sube" tek şube seçili: faturalar ve stok devri işletme geneli olduğundan şubenin satışından reçeteye göre
 */
export type CogsMethod = "sayim" | "dagitim" | "tahmin" | "sube";

export const COGS_METHOD_LABELS: Record<CogsMethod, string> = {
  sayim: "sayım",
  dagitim: "sayım aralığına dağıtıldı (tahmini)",
  tahmin: "reçeteye göre tahmini",
  sube: "şubenin satışından reçeteye göre",
};

/**
 * Sayımı olmayan ayın mal maliyeti nasıl hesaplandı (uyarı metinleri; küçük harfle başlar, sonda nokta yok). Yöntem yoksa
 * (hiç sayım yok) eski kural: kapanış 0
 */
export function uncountedCogsText(method: CogsMethod | null): string {
  if (method === "sube") return "mal maliyeti şubenin satışından reçeteye göre (faturalar ve stok devri işletme genelinde)";
  if (method === "dagitim") return "mal maliyeti sayım aralığına reçeteye göre tüketim oranında dağıtıldı (tahmini)";
  if (method === "tahmin") return "mal maliyeti reçeteye göre tahmini; ay sonu sayımı girilince gerçek hesaba döner";
  return "kapanış stoğu 0 sayıldı, alınan malın tamamı maliyet";
}

/** Sayımı olmayan aylar yöntemlerine göre: "Temmuz 2026, Ağustos 2026: mal maliyeti … ; Kasım 2026: mal maliyeti …" */
export function uncountedCogsSummary(methodOf: (month: string) => CogsMethod | null, months: readonly string[]): string {
  const groups = new Map<CogsMethod | null, string[]>();
  for (const m of months) {
    const k = methodOf(m) === "sayim" ? null : methodOf(m);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return [...groups].map(([k, ms]) => `${ms.map(monthLabel).join(", ")}: ${uncountedCogsText(k)}`).join("; ");
}

/** Ayın reçeteye göre mal tüketimi (KDV hariç; engine.ts cogsConsumption) */
export interface CogsConsumption {
  /** "recipe": satış listesi / online; "revenue": liste yok, ciro × maliyet oranı; "none": ikisi de yok */
  basis: "recipe" | "revenue" | "none";
  /** Satışlar'daki malzeme + ambalaj (ürün fire payı dahil) */
  material: number;
  /** Ürün fire payı çıkarılmış tüketim */
  fireFree: number;
  fireRate: number;
  /** fireFree × (1 + genel fire) */
  recipe: number;
  /** Ödenmezlerin tahmini malzeme maliyeti */
  offCost: number;
  /** recipe + offCost: açık ayın tahmini maliyeti ve aralık dağıtımının ağırlığı */
  total: number;
}

/** Ayın stok akışı (engine.ts stockFlow) */
export interface StockFlow {
  opening: number;
  closing: number;
  cogs: number;
  /** Bu aydan sonraki ya da verisi olmayan ayda null (eski kural: sayım ya da 0) */
  method: CogsMethod | null;
  /** Kapanış sayım değil, tahmini devir */
  estimatedClosing: boolean;
  /** Hesabın açıklaması (Gelir-gider hücresinin ipucu) */
  info: string | null;
}

/** Bir ayın online geliri (KDV hariç, TL) ve kaydın bilgisi */
export interface SiteMonthRevenue extends SiteRevenue {
  /** Panelin siteden çektiği an */
  pulledAt: string;
  /** Ay köşkte bitti (rakamlar yalnız sonradan gelen iadeyle değişir) */
  closed: boolean;
}

/** Online kafe satırlarının panel ürünlerine eşlenmesi (menü bağlantısıyla) */
export interface SiteLinesCalc {
  mapped: { line: SiteSalesLine; product: Product }[];
  /** Bağlı ürünü olmayan satırlar: tüketime girmez, eşleştirme için listelenir */
  unmapped: SiteSalesLine[];
  /**
   * Satırların seçenekleri (ekstra shot, şurup, alternatif süt; site gönderiyorsa): adet ve panel ürünü (Extra Shot,
   * Syrup, Alternatif Süt). Ürünü olan seçenek o ürünün reçetesiyle tüketime ve maliyete girer; olmayan listelenir
   */
  options: { kind: OptionKind; qty: number; product: Product | null }[];
}

/**
 * Bir ayın laffogato.net online satışı, reçeteye göre (Genel bakış, zam etkisi; docs/SITE-SATIS.md). Gelir KDV hariç
 * (Gelir-gider'deki üç satırla aynı). Malzeme: ürüne eşlenen kafe satırları ve ürünü olan seçenekler adet × ürünün
 * reçete maliyeti; eşlenmeyen kafe satırları, reçetesi boş ürüne eşlenenler ve mağaza kolileri (kargo hariç) KDV hariç
 * tutar × ayın ortalama maliyet oranı (ModPOS'ta eşleşmeyen ve reçetesi boş satırın kuralı). Karaokenin malzemesi yok;
 * online ödemenin komisyonu faturasıyla Gelir-gider'de (reçeteye göre görünümde yok).
 */
export interface OnlineMonthCalc {
  month: string;
  revenue: SiteMonthRevenue;
  /** Reçeteli ürüne eşlenen satırların ve seçeneklerin reçete maliyeti */
  mappedCost: number;
  /**
   * Ortalama maliyet oranıyla tahmin edilen kısmın dayanağı (KDV hariç) ve maliyeti: eşlenmeyen kafe satırları,
   * reçetesi boş ürüne eşlenen satırlar ve seçenekler (noRecipe), mağaza kolileri
   */
  estimatedBase: number;
  estimatedCost: number;
  /** Ayın ModPOS ortalama maliyet oranı (ayın satış listesi yoksa son satış ayınınki, maliyeti bu ayın fire'ıyla; hiç yoksa 0) */
  avgCostRatio: number;
  material: number;
  /** revenue.total − material */
  grossProfit: number;
  /** Ürüne eşlenen kafe adedi (seçenekler dahil: Extra Shot ürünü gibi) */
  mappedQty: number;
  soldByProduct: Map<number, number>;
  /**
   * Reçetesi boş (maliyeti 0) ürüne eşlenen online satış: ürün, adet ve tahminin dayanağı (KDV hariç; satırın liste
   * tutarı, seçenekte ürünün menü fiyatı). estimatedBase'in içinde (denetim E-47)
   */
  noRecipe: { productId: number; qty: number; base: number }[];
}

export interface StockLine {
  ingredient: Ingredient;
  qty: number | null;
  /** Birim çarpanı: kayıtlı sayımda sayıldığı andaki, sayılmamış satırda bugünkü sayım birimininki */
  factor: number;
  /** Miktarın birimi (KG, LT, ADET, DİLİM); eski sayımda sayıldığı andaki birim */
  countUnit: string;
  /** Sayım biriminin fiyatı, ayın sonunda geçerli hammadde fiyatıyla (süren ayda bugünkü) */
  unitPrice: number;
  amount: number;
  amountVatIncl: number;
  /**
   * Malzeme artık sayım listesinde değil (pasif ya da "Sayılmaz") ama bu ay için kayıtlı sayımı var.
   * Satır geçmiş ayın değerini korumak için gösterilir; formda salt okunur olmalı.
   */
  archived: boolean;
  /** Malzeme pasif ama aktif bir ürünün reçetesinde: tüketildiği için listede kalır, sayılır */
  passiveInUse: boolean;
  /** Kayıtlı sayımın birimi bugünkü sayım biriminden farklı (değer eski birimle hesaplanır) */
  unitChanged: boolean;
  /**
   * Değerleme: "fifo" = sayılan miktar en yeni faturalardan geriye, her parça kendi faturasının fiyatıyla (Ayarlar'daki
   * başlangıç ayından itibaren, faturası olan kalemde); "son-fiyat" = miktar × ay sonu fiyatı. unitPrice FIFO'da
   * tutar ÷ miktardır. valuation, layers, uncoveredQty, pool ve fallbackUnit yalnız yöneticiye gider
   */
  valuation: "fifo" | "son-fiyat";
  /** FIFO katmanları, hammaddenin kendi biriminde (gr, ml, adet); son-fiyatta boş */
  layers: StockLayer[];
  /** Faturayla karşılanmayan, ay sonu fiyatıyla değerlenen miktar (hammaddenin biriminde) */
  uncoveredQty: number;
  /** Ayın havuzu (en yeniden eskiye): formda değişen miktar bununla değerlenir; son-fiyatta boş */
  pool: StockLayer[];
  /** Ay sonu fiyatı, hammaddenin kendi biriminde: havuzun yetmediği kısım */
  fallbackUnit: number;
}

export interface StockSheet {
  month: string;
  /** Ay FIFO ile mi değerlendi (Ayarlar › Stok değerleme başlangıcı) */
  valuation: "fifo" | "son-fiyat";
  /** Malzeme satırlarının faturalardan (FIFO katmanlarından) gelen tutarı; kalan ay sonu fiyatıyla */
  fifoCovered: number;
  /** `name`: hammaddedeki sayım grubu değeri (grupsuzda "DİĞER"); ekrandaki adı countGroupName (ingredient-lists.ts) verir */
  groups: { name: string; lines: StockLine[]; total: number; totalVatIncl: number }[];
  extras: { id: number; name: string; unit: string; qty: number; unitPrice: number; amount: number }[];
  extrasTotal: number;
  total: number;
  totalVatIncl: number;
  hasData: boolean;
}

/**
 * Süren ayda yapıştırılan satış listesinin dönemi, kasa raporlarından kısaysa (engine listPeriod): listenin ilk ve son
 * günü, o güne kadarki kasa açık günü, Z toplamı ve indirimi, takvim günü
 */
export interface ListPeriod {
  from: string;
  through: string;
  openDays: number;
  posRevenue: number;
  discounts: number;
  /** Takvim günü (ilk günden son güne) */
  days: number;
  /** "Tümü"de dönemi kısaltan şubenin adı (listesi bu gün biten ModPOS şubesi; Dataset.commonLists, bulgu 62) */
  short?: string;
}

/** Sabit gider listesi satırı: tutar ve dönem bu aya (ya da kalemin son/ilk ayına) göre */
export interface FixedItemView extends FixedExpense {
  /** İlk sürümden önceki (taban) değerler */
  base: { period: FixedPeriod; amount: number };
  /** Tutar geçmişi, eskiden yeniye (ilk satır taban) */
  history: FixedHistoryEntry[];
  /** Bu ayki (bitmişse son ayki, başlamadıysa ilk ayki) aylık karşılık */
  monthly: number;
  /** Bu ay hesaba giriyor mu */
  inRangeNow: boolean;
  status: RangeStatus;
  /** amount / period hangi ayın değeri */
  valueMonth: string;
  /** Bu aydan sonra başlayacak ilk değişiklik (ör. Kasım'dan itibaren zam) */
  nextChange: FixedHistoryEntry | null;
}

/** Personel listesi satırı: maaş bu aya (ya da kişinin son/ilk ayına) göre */
export interface StaffView extends Staff {
  base: { netSalary: number; extras: number; mealCard: boolean; dailyWage: number };
  history: StaffHistoryEntry[];
  cost: StaffCost;
  /**
   * Gösterilen ayda AsilPOS'ta çalıştığı gün (LM-4b; model.asilposDaysOf; süren ayda bugüne kadar). Yemek kartının günü
   * `cost.asilposDays`'tir (yalnız biten ayda); bu yalnız bilgi. Bilinmiyorsa null
   */
  asilposDays: number | null;
  /** Ay biliniyor ama kişinin kimliği ayın AsilPOS günlerinde hiç yok (bağlı değil ya da eski satıra bağlı; model.asilposUnseenOf) */
  asilposUnseen: boolean;
  inRangeNow: boolean;
  status: RangeStatus;
  valueMonth: string;
  nextChange: StaffHistoryEntry | null;
}

/** Modelin seçenekleri (createModel, loadModel) */
export interface ModelOptions {
  /**
   * Gelir-gider'in personel hücrelerinin metni kişi kişi mi (part-time'ın adı, günü, günlük ücreti ve eki; yemek kartını
   * AsilPOS gününe göre alanların adı ve günü; bağlantısız part-time'ın adı). Varsayılan kapalı: yalnız maaşı gören rol
   * (`can(rol, "maas")`, yönetici) için açılır; öteki okumalar personel giderlerini toplam olarak görür. Tutarlar ve hesap aynı, yalnız metin kişisiz
   */
  personal?: boolean;
}
