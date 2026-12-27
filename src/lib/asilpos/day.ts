import { z } from "zod";

import { businessDate } from "@/lib/cash-report";
import { slotRows, type SaleRow } from "@/lib/menu/sale-items";
import { isCalendarDate } from "@/lib/reminders";
import { SITE_MENU_ID } from "@/lib/site-menu/schema";
import { ANA_PARA_BIRIMI, PARA_BIRIMLERI, SUBE_ACILABILIR_PARA_BIRIMLERI, type ParaBirimi } from "@/lib/sube-tipi";

import { TEL_KAYNAK, TEL_KART_ALANI } from "./eski-adlar";
import { sortStaffRefs, STAFF_REF, STAFF_REFS_MAX } from "./personel";
import { kurus, toKurus } from "../money";

/**
 * AsilPOS'un gün sonu (docs/ASILPOS.md; sözleşme AsilPOS deposunda docs/03-ENTEGRASYON.md §4). Kafedeki kasa internetten
 * erişilemediği için panel çekmez: AsilPOS her iş gününü kapanışta bir kez, düzeltmede yeniden `POST /api/pos/gun` ile
 * iter; aynı `date` öncekinin yerine geçer. Saf modül: uç, veritabanı katmanı ve testler paylaşır
 * (tests/asilpos.test.ts).
 *
 * Beyaz liste: yalnız burada adı geçen alanlar okunur ve saklanır, bilinmeyen alan atılır (kişisel veri gelse de
 * yazılmaz). Tutarlar günün para biriminin (`currency`; yoksa TRY) ana birimindedir: Türkiye'de TL (iki ondalık; fazlası
 * yuvarlanır). Ciro ve menü değeri KDV dahil. `date` iş günüdür (05:00 kuralı, Kasa raporuyla aynı).
 */

/** Gövdenin sürümü: tanınmayan sürüm reddedilir (400, alan `version`) */
export const ASILPOS_VERSION = 1;
/** Gövde en çok 256 KB (katı JSON) */
export const POS_DAY_MAX_BYTES = 256 * 1024;

const MAX_TL = 100_000_000;

const tl = z.number().finite().min(0).max(MAX_TL).transform(kurus);
const signedTl = z.number().finite().min(-MAX_TL).max(MAX_TL).transform(kurus);
const count = z.number().int().min(0).max(10_000_000);
const qty = z.number().finite().min(0).max(10_000_000);
/** POS adı: sales_lines'taki gibi boşluklar sadeleşir (eşleştirme posMatchKey ile) */
const posName = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .transform((v) => v.replace(/\s+/g, " "));
const siteMenuId = z.string().regex(SITE_MENU_ID).nullable();
const slot = z.enum(["M", "L"]).nullable();
/** Postgres `integer`'ın üst sınırı (sale_items.id serial) */
const SALE_ITEM_ID_MAX = 2_147_483_647;

/**
 * Faz 2 alanı (23 Kasım 2026; docs/ASILPOS.md › Faz 2 alanları): isteğe bağlı, eski AsilPOS ve saklanmış eski gün
 * göndermez. Bozuk gelirse yok sayılır (alan yazılmaz, parsePosDay günlüğe alan adı ve nedenle yazar: değer değil), gün reddedilmez: 400 AsilPOS'ta
 * kalıcıdır. Saklanan jsonb aynı şemayla yeniden okunur; zorunlu bir alan eski günleri sessizce düşürürdü
 */
const soft = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
/**
 * POS-KİMLİK (3 Aralık 2026): satırın panel satış kalemi kimliği (`sale_items.id`; kasanın menü ucunda `items[].id`,
 * metin). Metin ("184") ya da tam sayı (184) kabul edilir, sayıya döner; `null` yok demektir. İsteğe bağlı (yalnız
 * ekleme): eski kasa göndermez, bozuk gelen yalnız bu alanı düşürür (soft)
 */
const saleItemId = soft(
  z
    .union([z.number().int().min(1).max(SALE_ITEM_ID_MAX), z.string().trim().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(SALE_ITEM_ID_MAX))])
    .nullable(),
);
/**
 * KP-20b (17 Aralık 2026): mağaza satırının panel perakende ürün kimliği (perakende kataloğunun ürün kimliği; kasanın `lines[].perakendeId`'si,
 * AsilPOS docs/03-ENTEGRASYON.md §4). Yalnız tam sayı (kasa sayı gönderir); `null` yok demektir. Yalnız mağaza kasası ve yalnız
 * panelden gelen ürünün satırında yazar: kafenin gövdesinde alan hiç yoktur. Bozuk gelen yalnız bu alanı düşürür (soft)
 */
const perakendeId = soft(z.number().int().min(1).max(SALE_ITEM_ID_MAX).nullable());
/** `lines[].listPrices` en çok bu kadar fiyat (AsilPOS docs/03-ENTEGRASYON.md §4) */
export const LIST_PRICES_MAX = 20;
/** Serbest metin neden: kırpılır, en çok 200 karakter, boşsa null (KVKK: AsilPOS da 200'de keser) */
const reasonText = z
  .string()
  .max(1000)
  .nullable()
  .transform((v) => v?.trim().slice(0, 200) || null);
/** Kısa metin (Z no, hata kodu): kırpılır, boşsa null; baştaki sıfır korunur */
const shortText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((v) => v?.trim() || null);
/** ISO an (AsilPOS'un `new Date().toISOString()`'i) */
const isoInstant = z.string().max(40).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).nullable();

/**
 * Günün KDV dökümünün bir oranı: oran (%), matrah ve KDV, günün para biriminde (AsilPOS'un summary.kdv'si; Σ(matrah + KDV)
 * = zTotal). Vergi kodlu şubede satır oran ve kod başınadır (hesap sözleşmesi §6; aynı orandaki iki satır ayrı kalır:
 * tests/asilpos-gun-vergi-kodu.test.ts). `code` saklanır, gün ayrıntısının etiketi onu yazar ("KDV C %0"; PN04,
 * tests/gun-ayrinti-vergi-kodu.test.ts); bozuk kod yok sayılır, satır kalır, yolu günlüğe yazılır ("z.vat.2.code"). Kodsuz satırda (Türkiye'nin kasası alanı
 * göndermez) anahtar hiç eklenmez: okunmuş döküm ve saklanan gövde bugünkü gibi. Döküm gün özetine (dayHash) girmez
 */
export const vatLineSchema = z
  .object({
    rate: z.number().finite().min(0).max(100),
    code: z.string().trim().min(1).max(8).optional().catch(undefined),
    base: tl,
    vat: tl,
  })
  .transform(({ code, ...v }): { rate: number; base: number; vat: number; code?: string } => (code === undefined ? v : { rate: v.rate, code, base: v.base, vat: v.vat }));
export type PosVatLine = z.output<typeof vatLineSchema>;

/**
 * Z özeti: Kasa raporunun ModPOS Z ve kasa alanları (docs/03-ENTEGRASYON.md §3.2). `cashIn`, `expectedCash`, `cardTips`
 * ve `cardCollections` sonradan geldi: eski AsilPOS'un gövdesinde (ve saklanmış eski özetlerde) yoktur, yazılmayabilir;
 * `cashIn` yoksa 0 sayılır.
 */
export const posZSchema = z.object({
  zNo: z.number().int().min(0).max(999_999_999),
  receipts: count,
  zTotal: tl,
  cash: tl,
  card: tl,
  mealCard: tl,
  online: tl,
  other: tl,
  offRevenue: tl,
  discounts: tl,
  openingCash: tl,
  /** AsilPOS'un harcama türü kasa hareketleri */
  cashOut: tl,
  /** Gün sonu sayımı; sayılmadan kapanan günde null */
  countedCash: tl.nullable(),
  /** AsilPOS'un teslim türü kasa hareketleri: gün açıkken, sayımdan önce çekmeceden çıkar */
  handedOver: tl,
  /** Sayılan − beklenen nakit (AsilPOS'un hesabı); sayım yoksa null */
  cashDiff: signedTl.nullable(),
  /** Nakit satış dışında çekmeceye giren nakit: giriş türü kasa hareketleri, nakit müşteri tahsilatı ve nakit bahşiş (isteğe bağlı) */
  cashIn: tl.nullable().optional(),
  /** AsilPOS'un olması gereken nakdi: açılış + nakit satış + cashIn − harcama − teslim (isteğe bağlı) */
  expectedCash: signedTl.nullable().optional(),
  /**
   * Kartla bahşiş ve kartla cari tahsilatı (isteğe bağlı; AsilPOS L1): banka POS'unun gördüğü ama Z'nin kartına girmeyen
   * tutarlar. Kasa raporunun kart farkı AsilPOS günlerinde bunları düşer (src/lib/asilpos/prefill.ts asilposCardExtra)
   */
  cardTips: tl.nullable().optional(),
  cardCollections: tl.nullable().optional(),
  /**
   * Faz 2 (hesap sözleşmesi §5; isteğe bağlı, bozuksa yok sayılır): liste değeri = satılan + ikram + ödenmez (servis
   * dahil, zayi hariç); türüne göre liste değerleri (ikram + ödenmez + zayi = offRevenue; zTotal = liste − indirim −
   * ikram − ödenmez)
   */
  listValue: soft(tl),
  ikramTotal: soft(tl),
  odenmezTotal: soft(tl),
  zayiTotal: soft(tl),
  /** Günün KDV dökümü (kapanmış kasa adisyonları, servis dahil): AsilPOS günlerinde günün KDV'si buradan (yeniden hesaplanmaz) */
  vat: soft(z.array(vatLineSchema).max(10)),
  /** Günün açılış ve son kapanış anı (ISO) */
  openedAt: soft(isoInstant),
  closedAt: soft(isoInstant),
  /** Yazarkasanın (ÖKC) mali Z no'su, günün son tamamlanan cihaz fişinden; metin (AsilPOS'un `zNo`'sundan ayrı); yoksa null */
  okcZNo: soft(shortText(30)),
  /**
   * Faz 3, kasa zinciri (23 Kasım 2026; docs/ASILPOS.md › Kasa zinciri; isteğe bağlı, bozuksa yok sayılır): açılışta
   * beklenen nakit (önceki gerçek günün devri; bilinmiyorsa null), açılış − beklenen (işaretli: eksik açılış eksi;
   * beklenen yoksa null) ve farkın nedeni (en çok 200 karakter; fark ₺1,00 ve üstündeyse AsilPOS'ta zorunlu)
   */
  expectedOpening: soft(tl.nullable()),
  openingDiff: soft(signedTl.nullable()),
  openingReason: soft(reasonText),
  /**
   * Açılış nakdi düzeltmesi (kasa KASA-24S, 2 Aralık 2026; AsilPOS docs/03-ENTEGRASYON.md §4.6; isteğe bağlı, bozuksa yok
   * sayılır): gün içinde yanlış yazılan açılış düzeltildiyse kasanın metni ("Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak
   * düzeltildi"; en çok 200). Yalnız düzeltilmiş günde gelir; `openingCash` zaten düzeltilmiş tutardır
   */
  openingCorrection: soft(reasonText),
  /**
   * Gün sonu tam (24 Kasım 2026; docs/ASILPOS.md › Gün sonu otomasyonu; isteğe bağlı, bozuksa yok sayılır): iade edilmemiş
   * nakit satış ödemelerinin bahşişi (z.cashIn'in içinde), kapanış / föy notu (en çok 200) ve föyde ödeme türü başına
   * sayılan (personelin yazdığı banka POS slibi, yemek kartı raporu; yalnız bilgi, Banka POS'u doldurmaz)
   */
  cashTips: soft(tl),
  closeNote: soft(reasonText),
  methodCounts: soft(z.array(z.object({ name: z.string().trim().min(1).max(60), zField: z.enum(["cash", "card", "meal_card", "online", "other"]), channel: z.string().trim().max(40).nullable().transform((v) => v || null), counted: tl })).max(50)),
});

const lineSchema = z.object({
  posName,
  siteMenuId,
  slot,
  /** POS-KİMLİK: panelin satış kalemi; ürün önce bununla ve `slot`'la bulunur (resolvePosLine) */
  saleItemId,
  qty,
  /** TL, KDV dahil */
  revenue: tl,
  isService: z.boolean(),
  /** Faz 2: satırın liste değeri, indirimden önce (TL, KDV dahil; servis satırında servis ücreti). Σ(gross − revenue) = z.discounts */
  gross: soft(tl),
  /** Faz 2: birleşen satırda içeceğin seçeneğinden ayrılan ek parçası var (EXTRA SHOT, SYRUP, ALTERNATIF SÜT) */
  isAddon: soft(z.boolean()),
  /**
   * Şube fiyatı (LP-E, 24 Kasım 2026): satılan parçaların dondurulan liste birim fiyatları (TL; ana parçada kalemin
   * `basePrice`'ı, ekte seçeneğin fiyatı) ve adetleri, en çok 20. Hizmet satırında ve eski AsilPOS'ta yok. "Eski fiyattan
   * satılanlar" ve fiyat değişikliğinin durumu yalnız buradan okunur (src/lib/prices/branch.ts); `revenue / qty` liste
   * fiyatı değildir. Bozuksa yok sayılır, gün reddedilmez
   */
  listPrices: soft(z.array(z.object({ price: tl, qty })).max(LIST_PRICES_MAX)),
  /**
   * KP-20b: mağaza satırının perakende ürün kimliği. Satır önce bununla ve yalnız kendi şubesinin kataloğunda bulunur
   * (perakendePosLine); kimlikli satır panelin (Türkiye) ürünlerine hiçbir yoldan bağlanmaz. İkram ve iptalde yok
   */
  perakendeId,
});

const ikramSchema = z.object({
  posName,
  siteMenuId,
  slot,
  /** POS-KİMLİK (satırdaki gibi) */
  saleItemId,
  qty,
  /** İkram edilenin menü değeri, TL, KDV dahil */
  menuValue: tl,
  reason: reasonText,
  /** Faz 2: türü (eski AsilPOS göndermez: nedenin ön eki "Ödenmez: ", "Zayi: " okunur; src/lib/asilpos/ikram.ts) */
  kind: soft(z.enum(["ikram", "odenmez", "zayi"])),
  /** Faz 2: ödenmezin kişi türü (kişinin adı ve kimliği gelmez; KVKK); kişisiz ödenmez, ikram ve zayide null */
  personKind: soft(z.enum(["personel", "musteri", "patron"]).nullable()),
});

/**
 * İptalin türü: `tahsilat` aynı gün iptal edilen açık hesap (cari) tahsilatı, `odeme` satış ödemesinin iptali. Alan yoksa
 * ödeme iptali sayılır. Kasa (KS38'den) yalnız `tahsilat` yazar, satış ödemesinin iptali alansız gelir; `odeme` okunur ama
 * kasadan gelmez
 */
export const REFUND_KINDS = ["odeme", "tahsilat"] as const;

/** Faz 2: günün iptal edilen bir ödemesi; `name` ödeme türünün adı (kişi değil) */
const refundSchema = z.object({
  amount: tl,
  zField: z.enum(["cash", "card", "meal_card", "online", "other"]),
  name: z.string().trim().min(1).max(60),
  channel: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v) => v || null),
  reason: reasonText,
  /**
   * İsteğe bağlı (yalnız ekleme): iptalin türü (REFUND_KINDS). Tahsilat iptali gün görünümünde ve e-postada ödeme
   * iptallerinden ayrı satırda (src/lib/asilpos/gun-ayrinti.ts). Tanınmayan değer yalnız bu alanı düşürür (satır ödeme
   * iptali kalır; yolu günlüğe)
   */
  kind: soft(z.enum(REFUND_KINDS)),
});

/**
 * Faz 2: günün kasa adisyonlarının iptal edilen bir kalemi (ana ürün ve ek parçaları ayrı, satırla aynı ad). Hazırlanmış
 * (`prepared`: bar ya da mutfak başlamıştı ya da hazırdı) iptal zayi tüketimidir (src/server/data/asilpos-ikram.ts),
 * hazırlanmamış yalnız bilgi. `refund`: kalem iadesi (nedeni "İade: " ile başlar; tutarı `refunds`'ta da var)
 */
const iptalSchema = z.object({
  posName,
  siteMenuId,
  slot,
  /** POS-KİMLİK (satırdaki gibi) */
  saleItemId,
  qty,
  /** Adet × liste fiyatı, TL, KDV dahil */
  listValue: tl,
  prepared: z.boolean(),
  reason: reasonText,
  refund: z.boolean(),
});

/**
 * Faz 3: günün bir kasa hareketi (AsilPOS `cash_movements`; docs/ASILPOS.md › Kasadan çıkanlar AsilPOS'tan). Kimlik
 * hareketin ULID'i (26 karakter Crockford base32; değişmez, aynı gün yeniden gönderilince aynı satır). Harcama ve teslim
 * panelin "Kasadan çıkanlar"ına satır olur (src/server/asilpos/cash-moves.ts), giriş olmaz (Kasa raporunun "Gün içinde
 * kasaya giren"i `z.cashIn`'den). Hareketi yazan kişi gelmez; açıklama personelin yazdığı serbest metin (en çok 200, boş
 * olabilir). `categoryId` harcamanın panel gider kategorisi (expense_categories.id) ya da null. `recipient` (AsilPOS 25
 * Kasım 2026, sahibin isteği "teslim edilirken kime olduğu yazılsın"): yalnız teslimde, paranın verildiği kişi ya da yer
 * (yalnız ad, kimlik yok; en çok 60); satırın "Kime"si olur (cash_outs.store; src/lib/asilpos/cash-moves.ts asilposRecipient).
 * Yoksa alan yoktur (eski AsilPOS, harcama, giriş); bozuk gelen yalnız bu alanı düşürür, listeyi değil
 */
export const ASILPOS_MOVE_KINDS = ["harcama", "teslim", "giris"] as const;
export const cashMoveSchema = z.object({
  id: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/),
  kind: z.enum(ASILPOS_MOVE_KINDS),
  amount: tl.refine((v) => v > 0),
  description: z
    .string()
    .max(1000)
    .nullable()
    .transform((v) => v?.trim().slice(0, 200) ?? ""),
  // Takvimde olan an: biçime uyan ama olmayan an ("…T25:99") satırın saatine Invalid Date yazdırır, yazım düşer ve gün
  // 500 alır (AsilPOS yeniden dener, gün hiç yazılmaz). Okunamayan an listeyi düşürür (soft; gün yine yazılır)
  at: z
    .string()
    .max(40)
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/)
    .refine((v) => Number.isFinite(Date.parse(v))),
  categoryId: z.number().int().positive().max(2_147_483_647).nullable(),
  recipient: z.string().max(1000).optional().catch(undefined),
});

/** Hareketlerin listesi: aynı kimlik iki kez geçmez (geçerse liste okunamaz sayılır, satırlara dokunulmaz) */
const cashMovesSchema = z
  .array(cashMoveSchema)
  .max(2000)
  .refine((ms) => new Set(ms.map((m) => m.id)).size === ms.length);

/**
 * Şirket kartıyla ödenen harcama (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği "harcamaya kredi kartı da ekle, kasadaki
 * şirket kartı yaz"): alanları cashMoves satırınınki gibi (tür yok, hep harcama). Kasadan çıkmadığı için `cashMoves`'ta
 * yoktur ve AsilPOS'un `z.cashOut`'una girmez; panel onu Kasadan çıkanlar'a değil, Aylık harcamalar'a "Kart" ödemesiyle
 * yazar (src/server/asilpos/card-expenses.ts)
 */
export const companyCardExpenseSchema = cashMoveSchema.pick({ id: true, amount: true, description: true, at: true, categoryId: true });

/** Şirket kartı harcamalarının listesi: aynı kimlik iki kez geçmez (geçerse liste okunamaz sayılır, kayıtlara dokunulmaz) */
const companyCardExpensesSchema = z
  .array(companyCardExpenseSchema)
  .max(2000)
  .refine((ms) => new Set(ms.map((m) => m.id)).size === ms.length);

/**
 * Ödeme türünün cinsi (AsilPOS payment_methods.kind): "Diğer"in içinde cari ile havaleyi ayırır. `mobil` (KP-8): mobil para
 * (M-Pesa), `zField: other` ile gelir; kabul edilir ve saklanır. Kasa raporunun mobil para alanı (P8a-3) elle girilir;
 * P12'den beri şubede mobil para açıkken otomatik raporda bu ödemelerden dolar (docs/KASA-RAPORU.md › Mobil para)
 */
export const PAYMENT_KINDS = ["nakit", "kart", "yemek", "havale", "cari", "online", "diger", "mobil"] as const;
const paymentKind = z.enum(PAYMENT_KINDS);

const paymentSchema = z.object({
  name: z.string().trim().min(1).max(60),
  zField: z.enum(["cash", "card", "meal_card", "online", "other"]),
  /** Komisyon kanalı (pluxee, multinet, edenred, setcard, metropol, yemeksepeti…) */
  channel: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v) => v || null),
  count,
  amount: tl,
  /** Gün sonu tam: ödeme türünün cinsi (eski AsilPOS göndermez). Günün özetine (dayHash) girmez */
  kind: soft(paymentKind),
});

/**
 * Gün sonu tam (24 Kasım 2026): siparişsiz tahsilatlar (cari tahsilatı), ödeme türü başına. Müşterinin adı ve kimliği
 * gelmez. Kart satırlarının toplamı z.cardCollections
 */
const collectionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  zField: z.enum(["cash", "card", "meal_card", "online", "other"]),
  channel: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v) => v || null),
  kind: paymentKind,
  count,
  amount: tl,
});

/** Gün sonu tam: vardiya devrinde sayım (kişi gelmez); fark işaretli (sayılan − beklenen) */
const shiftCountSchema = z.object({
  at: isoInstant.unwrap(),
  counted: tl,
  expected: tl,
  diff: signedTl,
  confirmed: z.boolean(),
});

/** Gün sonu tam: indirim satırları (Σ amount = z.discounts); indirimi yapan gelmez */
const discountLineSchema = z.object({
  scope: z.enum(["order", "item"]),
  posName: posName.nullable(),
  type: z.enum(["percent", "amount"]),
  value: z.number().finite().min(0).max(MAX_TL),
  amount: tl,
  reason: reasonText,
});

/**
 * Yazarkasa sağlayıcıları: kasanın `okc.provider`'ı (AsilPOS deposunda gün sonu gövdesini kuran buildDayPayload). `pavo` Marina
 * (e-Arşiv, mali Z basmaz), `tokenx` Token'ın bulut ya da yerel ÖKC'si, `tokenkablo` Tuzla'nın Beko'su (Token altyapılı,
 * kablolu; Z ve gün sonu komutunu desteklemez: personel Z'yi elle alır, fotoğrafı Kasa raporu'na gider). Gelecekte kasa
 * yeni bir ad gönderirse gün düşmez ve `okc` alanının tamamı atılmaz: `diger` sayılır, ham ad `providerRaw`'da kalır
 */
export const OKC_PROVIDERS = ["pavo", "tokenx", "tokenkablo"] as const;
export type OkcProvider = (typeof OKC_PROVIDERS)[number] | "diger";
const isKnownOkcProvider = (v: string): v is (typeof OKC_PROVIDERS)[number] => (OKC_PROVIDERS as readonly string[]).includes(v);
/** Ham sağlayıcı adı yalnız bu karakterlerle saklanır (kişisel ya da serbest metin sızmasın) */
const OKC_PROVIDER_RAW = /^[A-Za-z0-9_.-]{1,40}$/;

const okcBaseSchema = z.object({
  /** Okunurken `provider` ham metin; aşağıdaki dönüşüm bilinmeyeni `diger` yapar (saklanan jsonb aynı şemayla yeniden okunur) */
  provider: z.string().trim().min(1).max(40),
  providerRaw: z.string().max(40).optional(),
  zReport: z.boolean(),
  docs: count,
  cash: tl,
  card: tl,
  mealCard: tl,
  other: tl,
  total: tl,
  voided: z.object({ count, cash: tl, card: tl }),
  vat: z.array(z.object({ rate: z.number().finite().min(0).max(100), total: tl, vat: tl })).max(10).nullable(),
});

/**
 * Gün sonu tam (24 Kasım 2026): yazarkasanın (mali cihaz: Pavo e-Arşiv, TokenX ÖKC ya da Tuzla'nın kablolu Beko'su
 * `tokenkablo`) günün belgelerinden rakamları. `zReport`: cihaz mali Z basıyor mu (TokenX ve Beko evet, Pavo hayır: VUK 507,
 * e-Arşiv). `docs` tamamlanan belge sayısı; tutarlar
 * o belgelerle kaydedilen, iade edilmemiş ödemeler (online ve diğer "other"da); `voided` cihazda iptal edilen belgeler
 * (yukarıdakilere girmez); `vat` tamamlanan belgelerin sepetinden (hesaplanamazsa null). Değişmezler: cash = z.cash −
 * offDevice.cash − voided.cash; card = z.card − offDevice.card − voided.card. Cihaz yoksa ya da eski AsilPOS'ta alan yok.
 * Tanınmayan sağlayıcı (kasa ileride yeni ad gönderirse): `provider` "diger", ham ad `providerRaw`
 */
export const okcSchema = okcBaseSchema.transform(({ provider, providerRaw, ...rest }): PosOkc => {
  if (isKnownOkcProvider(provider)) return { provider, ...rest };
  const raw = provider === "diger" ? providerRaw : provider;
  return { provider: "diger", ...(raw && OKC_PROVIDER_RAW.test(raw) ? { providerRaw: raw } : {}), ...rest };
});
export type PosOkc = Omit<z.output<typeof okcBaseSchema>, "provider" | "providerRaw"> & { provider: OkcProvider; providerRaw?: string };

/** Cihaz ayrı mali Z basıyor mu (kasa `zReport: true` dedi ve Pavo değil): personelden yazarkasa Z'si de istenir */
export const okcPrintsOwnZ = (okc: Pick<PosOkc, "provider" | "zReport"> | null | undefined): boolean => okc?.zReport === true && okc.provider !== "pavo";
/** Tuzla'nın Beko'su (tokenkablo): Z'yi personel elle alır, fotoğrafı yüklenir (Beko'ya özel metinler) */
export const isBekoOkc = (okc: Pick<PosOkc, "provider"> | null | undefined): boolean => okc?.provider === "tokenkablo";

/**
 * Gün sonu tam: Pavo'nun bu AsilPOS gününe ait başarılı gün sonları (batch), eskiden yeniye (gün ortasında elle alınan da).
 * `total` Pavo'nun genel toplamı (TL); okunamadıysa null
 */
const batchSchema = z.object({
  batchNo: z
    .string()
    .max(60)
    .nullable()
    .transform((v) => v?.trim() || null),
  at: z.string().trim().max(40),
  total: tl.nullable(),
  trigger: z.enum(["otomatik", "elle"]),
  dayClosed: z.boolean(),
});
export type PavoBatch = z.output<typeof batchSchema>;

/**
 * Banka POS (Pavo) gün sonu karşılaştırması (isteğe bağlı; AsilPOS PR #154, server/sync/lafmaliyet.ts buildDayPayload):
 * Pavo'nun kart toplamı AsilPOS'un kart toplamıyla. Pavo sonucu gün kapandıktan birkaç dakika sonra geldiği için aynı gün
 * bu alanla ikinci kez gelir. Tutarlar TL. Okunamayan alan günü reddetmez: yalnız karşılaştırma düşer (posDaySchema'da
 * `.catch`; parsePosDay günlüğe yazar), gün sonu yine yazılır. Bilinmeyen durum (ileride gelecek ya da AsilPOS'un eski
 * sürümünün "running"i) karşılaştırmayı düşürmez, "unknown" okunur: mesaj ve tutarlar yine görünür.
 */
export const BANK_POS_STATUSES = ["ok", "failed", "unknown"] as const;

/** Kasa kartı toplamının yeni adı: ileride kasa bununla gönderebilir; okunurken saklanan eski ada (TEL_KART_ALANI) çevrilir */
export const YENI_KART_ALANI = "asilposCard";

/**
 * Kasa kartı toplamı iki adla gelebilir: eski kasa ve pos_day_reports.bank_pos satırları eski adla (TEL_KART_ALANI), yeni
 * ad (YENI_KART_ALANI) gelirse eski ada çevrilir; ikisi de varsa eski ad kalır. Saklanan alan eski adla durur (geri dönüş
 * güvenli: eski sürüm aynı satırı okur)
 */
function cardAlias(v: unknown): unknown {
  if (!v || typeof v !== "object" || Array.isArray(v) || !(YENI_KART_ALANI in v)) return v;
  const { [YENI_KART_ALANI]: yeni, ...rest } = v as Record<string, unknown>;
  return TEL_KART_ALANI in rest ? rest : { ...rest, [TEL_KART_ALANI]: yeni };
}

const bankPosObject = z.object({
  status: z
    .string()
    .max(40)
    .transform((s): (typeof BANK_POS_STATUSES)[number] => ((BANK_POS_STATUSES as readonly string[]).includes(s) ? (s as (typeof BANK_POS_STATUSES)[number]) : "unknown")),
  batchNo: z
    .string()
    .max(60)
    .nullable()
    .transform((v) => v?.trim() || null),
  at: z.string().trim().max(40),
  pavoCard: tl.nullable(),
  [TEL_KART_ALANI]: tl.nullable(),
  diff: signedTl.nullable(),
  acquirers: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        count: count.nullable(),
        total: tl.nullable(),
      }),
    )
    .max(50),
  message: z
    .string()
    .max(1000)
    .nullable()
    .transform((v) => v?.trim().slice(0, 300) || null),
  /** Faz 2: cihazın hata kodu (alınamayan gün sonu, ör. "5085"); alındıysa ya da kod yoksa null. Bozuksa yok sayılır */
  errorCode: soft(shortText(40)),
  /**
   * Gün sonu tam (24 Kasım 2026): günün bütün başarılı Pavo gün sonları (eskiden yeniye, en çok 20; hiçbiri başarılı
   * değilse `[]`). pavoCard / kasa kartı (TEL_KART_ALANI) / diff yalnız son batch'indir; günün banka toplamı Σ batches.total. Eski AsilPOS
   * göndermez
   */
  batches: soft(z.array(batchSchema).max(20)),
  /** Gün sonu tam: AsilPOS'un bütün günün kıyas tabanı (Z kartı + kart bahşişi + kart tahsilatı − yazarkasadan geçmeyen − cihazda iptal); gün açıkken null */
  dayCard: soft(tl.nullable()),
});

export const bankPosSchema = z.preprocess(cardAlias, bankPosObject);

export type BankPos = z.output<typeof bankPosSchema>;

/** Gövdenin `workedStaffRefs`'i: en çok 500 kimlik; okunurken tekil ve sayı sırasıyla (src/lib/asilpos/personel.ts) */
const workedStaffRefsSchema = z.array(z.string().regex(STAFF_REF)).max(STAFF_REFS_MAX).transform(sortStaffRefs);

/** `iadeler.docs` en çok bu kadar belge (kasa fazlasını keser: AsilPOS deposu server/sync/lafmaliyet.ts LIST_MAX) */
export const IADE_DOCS_MAX = 2000;
/** Bir iade belgesinin en çok satırı */
export const IADE_LINES_MAX = 500;

const iadePaymentSchema = z.object({
  name: z.string().trim().min(1).max(60),
  zField: z.enum(["cash", "card", "meal_card", "online", "other"]),
  /** Ödeme türünün cinsi (iade anında donar); tanınmayan cins yalnız bu alanı düşürür */
  kind: soft(paymentKind),
  channel: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v) => v || null),
  count,
  amount: tl,
});

const iadeDocSchema = z.object({
  /** Belge no (R-000001) */
  no: z.string().trim().min(1).max(30),
  at: z.string().max(40).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/),
  /** Asıl fişin iş günü ve Z no'su */
  originalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  originalZNo: z.number().int().min(0).max(999_999_999).nullable(),
  /** Neden kodu (kusurlu, beden, vazgecti, yanlis, diger) */
  reason: z.string().trim().min(1).max(30),
  /** Süre dışı (yetkili onayıyla) */
  late: z.boolean(),
  total: tl,
  lines: z
    .array(z.object({ name: z.string().trim().min(1).max(160), qty: count, amount: tl, restock: z.boolean() }))
    .max(IADE_LINES_MAX),
});

/**
 * Önceki gün iadeleri (KP-17a; AsilPOS deposu docs/kenya/iade-tasarim.md §4, docs/03-ENTEGRASYON.md "iadeler"): mağaza
 * kasasında o gün önceki iş günlerinin fişinden yapılan iadeler. Yalnız iadesi olan günde gelir. Tutarlar pozitif ve
 * "düşülecek"tir (gövdenin para biriminde); ciro alanlarına (z, lines, payments, vat) girmez: net ciro
 * `z.zTotal − iadeler.total` (hesap sözleşmesi §5). Nakit iade çekmeceden çıkmıştır: beklenen nakit `iadeler.cash` kadar
 * düşer (src/lib/asilpos/prefill.ts). Kişi ve alıcı gelmez.
 *
 * Kendi içinde tutarlı olmalı (iadeTutarsizligi): Σ yol = toplam, nakit = nakit yolların toplamı, Σ belge = toplam (belge
 * listesi kesildiyse ≤). Bozuk ya da tutarsız blok yalnız kendisi düşer (soft; günlükte nedeniyle), gün reddedilmez.
 * İstisna: tutan ama küsuratlı blok kesirsiz para biriminde günü reddettirir (posDayTutarlari)
 */
const iadelerObject = z.object({
  count: count,
  total: tl,
  cash: tl,
  payments: z.array(iadePaymentSchema).max(50),
  /** Oran ve vergi kodu başına matrah ve KDV (vergi kodsuz şubede kod yok) */
  vat: z.array(z.object({ rate: z.number().finite().min(0).max(100), code: z.string().trim().min(1).max(8).optional(), base: tl, vat: tl })).max(20),
  docs: z.array(iadeDocSchema).max(IADE_DOCS_MAX),
});
export type PosIadeler = z.output<typeof iadelerObject>;

/**
 * Saklı `iadeler` sütununda bloğun yerine duran işaret: kasa bloğu gönderdi ama panel okuyamadı (bozuk ya da tutarsız;
 * parsePosDay `iadelerOkunamadi`). `okunamadi` nedenidir ("payments: custom"; değer yok). Okuyucular onu blok saymaz
 * (iadelerOf null döner): nakit iade düşülmez, otomatik rapor ve gün sonu e-postası bunu açıkça söyler
 */
export interface IadelerOkunamadi {
  okunamadi: string;
}

/**
 * Bloğun tutarsızlığı (kuruşla): ilk tutmayan denklemin adı; tutuyorsa null. Belge listesi belge sayısından uzun olamaz;
 * listede belge sayısı kadar belge varsa belgelerin toplamı toplama eşit olmalı. Kasa listeyi kestiyse (liste sayıdan
 * kısa: bugün IADE_DOCS_MAX'te, ileride bayt bütçesiyle daha erken de kesebilir) belgelerin toplamı yalnız toplamı aşamaz
 */
export function iadeTutarsizligi(b: PosIadeler): string | null {
  const k = (xs: readonly number[]) => xs.reduce((a, v) => a + toKurus(v), 0);
  const total = toKurus(b.total);
  if (k(b.payments.map((p) => p.amount)) !== total) return "payments";
  if (k(b.payments.filter((p) => p.zField === "cash").map((p) => p.amount)) !== toKurus(b.cash)) return "cash";
  const docs = k(b.docs.map((d) => d.total));
  if (b.docs.length > b.count) return "count";
  const cut = b.docs.length < b.count;
  if (cut ? docs > total : docs !== total) return "docs";
  return null;
}

const iadelerSchema = iadelerObject.superRefine((b, ctx) => {
  const why = iadeTutarsizligi(b);
  if (why) ctx.addIssue({ code: "custom", path: [why], message: `iadeler.${why} tutmuyor` });
});

/**
 * Gün yükünün para birimi (KP-8; docs/ASILPOS.md › Para birimi): ISO 4217 biçimi (üç büyük harf). Biçim bozuksa gün 400
 * alır (`field: "currency"`); biçimi doğru ama panelin tanımadığı kod (ör. `USD`) şemadan geçer, alım 503
 * `currency_not_ready` döner (src/server/asilpos/ingest.ts). Alan yoksa gün ana para biriminde (TRY) sayılır: Türkiye'nin
 * kasası alanı göndermez. Gün özetine (dayHash) girmez
 */
const currencyCode = z.string().regex(/^[A-Z]{3}$/);

/** Yükün para birimi: alan yoksa ana para birimi (TRY) */
export function posDayCurrency(day: { currency?: string }): string {
  return day.currency ?? ANA_PARA_BIRIMI;
}

/** Z'nin kasa raporuna geçen tutar alanları (posDayTutarlari) */
const Z_TUTAR_ALANLARI = ["zTotal", "cash", "card", "mealCard", "online", "other", "offRevenue", "discounts", "openingCash", "cashOut", "countedCash", "handedOver", "cashDiff", "cashIn", "expectedCash"] as const;

/**
 * Günün kasa raporuna, satışlara, kasadan çıkanlara ve Aylık harcamalar'a yazılan tutarları, alan yoluyla ("z.zTotal",
 * "lines.3.revenue"): Z'nin tutar alanları, ödemeler, satış satırlarının cirosu, kasa hareketleri, şirket kartı harcamaları
 * (Aylık harcamalar'a yazılır; küsuratlı kayıt sonra düzenlenemezdi), yazarkasadan geçmeyen, ödeme iptalleri ve önceki gün
 * iadelerinin toplamı, nakdi ve yolları (iadenin nakdi otomatik raporda "Gün içinde çıkan"a girer). Türkiye'nin cihaz
 * alanları (`bankPos`, `okc`) yok: ülkesi TR olmayan şubede gelmez, kasa da kesirsiz birimde tam sayıya zorlar. KDV dökümü
 * (`z.vat`, `iadeler.vat`) yok: kasanın hesap sözleşmesinde KDV iki ondalıklıdır; iadenin belgeleri de yok, yalnız gösterilir.
 * Kesirsiz para biriminde (KES) alım bunların tam sayı olduğunu denetler (src/server/asilpos/ingest.ts, kesirAsar): otomatik
 * kasa raporu kasa formundan geçmeden yazılır, küsuratlı tutar yazılsaydı personelin sonraki düzeltmesi KESIRSIZ_TUTAR ile
 * takılırdı. Boş alan (null, gelmeyen) yok
 */
export function posDayTutarlari(day: Pick<PosDayPush, "z" | "payments" | "lines" | "cashMoves" | "offDevice" | "companyCardExpenses" | "refunds" | "iadeler">): [string, number][] {
  const out: [string, number][] = [];
  const ekle = (yol: string, v: number | null | undefined) => {
    if (typeof v === "number") out.push([yol, v]);
  };
  for (const k of Z_TUTAR_ALANLARI) ekle(`z.${k}`, day.z[k]);
  day.payments.forEach((p, i) => ekle(`payments.${i}.amount`, p.amount));
  day.lines.forEach((l, i) => ekle(`lines.${i}.revenue`, l.revenue));
  day.cashMoves?.forEach((m, i) => ekle(`cashMoves.${i}.amount`, m.amount));
  day.companyCardExpenses?.forEach((m, i) => ekle(`companyCardExpenses.${i}.amount`, m.amount));
  if (day.offDevice) for (const k of ["card", "cash", "cardTips"] as const) ekle(`offDevice.${k}`, day.offDevice[k]);
  day.refunds?.forEach((r, i) => ekle(`refunds.${i}.amount`, r.amount));
  if (day.iadeler) {
    for (const k of ["total", "cash"] as const) ekle(`iadeler.${k}`, day.iadeler[k]);
    day.iadeler.payments.forEach((p, i) => ekle(`iadeler.payments.${i}.amount`, p.amount));
  }
  return out;
}

/** Kod panelin tanıdığı bir para birimi mi (src/lib/sube-tipi.ts PARA_BIRIMLERI) */
export function isParaBirimi(code: string): code is ParaBirimi {
  return (PARA_BIRIMLERI as readonly string[]).includes(code);
}

/**
 * Günü kabul edilen para birimleri (KP-8 kabul kapısı). Bu bir AYAR DEĞİL, kod sabitidir: şube açılabilen her para birimi
 * (src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI; aynı dizi). P12 (16 Aralık 2026) kapıyı ana para biriminden
 * açılabilen listeye genişletti: yabancı para birimli şubenin günü Türkiye'ninkiyle aynı yoldan yazılır (kasa raporu,
 * gün sonu e-postası ve satışlar şubenin para biriminde; para sızıntısı taraması CI'da: tests/para-sizinti-gun-db.test.ts).
 * Para birimi bu listede olmayan şubenin ya da tanınmayan kodun günü yazılmaz, 503 `currency_not_ready` alır ve kasanın
 * kuyruğunda bekler (kasa 503'ü kendiliğinden yeniden dener). Yeni para birimi şube açılış kapısına girince günü de kabul
 * edilir; para sızıntısı taraması o para biriminin fikstürünü ister (genellik bekçisi). tests/asilpos-gun-para-birimi.test.ts
 * listeyi bağlar
 */
export const GUN_KABUL_PARA_BIRIMLERI: readonly ParaBirimi[] = SUBE_ACILABILIR_PARA_BIRIMLERI;

export const posDaySchema = z.object({
  version: z.literal(ASILPOS_VERSION),
  /** Gönderen: eski kasa eski adı, yeni kasa ileride yeni adı gönderebilir; ikisi de kabul (saklanan eski ad, ingest.ts) */
  source: z.enum([TEL_KAYNAK, "asilpos"]),
  /** Kasanın şubesi (AsilPOS › Ayarlar › Şube); eski kasa göndermez. AsilPOS'un şubesinden (kütükten, asilposBranchId) başkaysa gün reddedilir */
  sube: z.string().regex(/^[a-z][a-z0-9-]{1,23}$/).optional(),
  /**
   * KP-8: günün para birimi (ISO 4217, üç büyük harf); yoksa TRY. Tutarlar bu birimin ana birimindedir. Türkiye'nin kasası
   * göndermez. Soft DEĞİL: biçim bozuksa 400 (`currency`); tanınıp tanınmadığına ve şubeninkiyle uyuşmasına alım karar verir
   */
  currency: currencyCode.optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(realDate),
  z: posZSchema,
  lines: z.array(lineSchema).max(3000),
  ikram: z.array(ikramSchema).max(2000),
  payments: z.array(paymentSchema).max(200),
  /** Pavo – AsilPOS kart karşılaştırması (isteğe bağlı; eski AsilPOS göndermez). Bozuksa yok sayılır, gün reddedilmez */
  bankPos: bankPosSchema.nullable().optional().catch(undefined),
  // Faz 2 (23 Kasım 2026; docs/ASILPOS.md › Faz 2 alanları). Hepsi isteğe bağlı; bozuksa yok sayılır, gün reddedilmez
  /** Bu tarihin kaçıncı gönderimi (1'den; AsilPOS'tan 200 almış gönderimler + 1). Sürüm geçmişi (pos_day_revisions) bunu da saklar */
  revision: soft(z.number().int().min(1).max(1_000_000)),
  /** Düzeltme: gün yeniden açıldı (`reopen`) ya da kapandıktan sonra sayım değişti (`recount`); yalnız düzeltmeyi taşıyan gövdede */
  correction: soft(z.object({ kind: z.enum(["reopen", "recount"]), reason: z.string().max(1000).transform((v) => v.trim().slice(0, 200)) })),
  /**
   * Mali fişi yazarkasada kesilmeyen satış ödemeleri (bahşiş hariç); gün sonu tam: o kart ödemelerinin bahşişi ayrıca
   * (`cardTips`; Pavo'nun batch'inde de yok, eski AsilPOS göndermez)
   */
  offDevice: soft(z.object({ card: tl, cash: tl, cardTips: soft(tl) })),
  /** Günün iptal edilen ödemeleri (en çok 2000) */
  refunds: soft(z.array(refundSchema).max(2000)),
  /** Günün iptal edilen kalemleri (en çok 2000 parça) */
  iptal: soft(z.array(iptalSchema).max(2000)),
  /**
   * Faz 3: günün kasa hareketleri yazıldığı sırayla (harcama, teslim, giriş). Yeni AsilPOS hep gönderir, hareketsiz günde
   * `[]`: "hareket yok" eski AsilPOS'tan (alan yok) ayrılır. Bozuk tek hareket bütün listeyi düşürür (satırlara dokunulmaz)
   */
  cashMoves: soft(cashMovesSchema),
  /**
   * Şirket kartıyla ödenen harcamalar (AsilPOS 0.35.0). Yalnız böyle harcama varken gelir: alan yoksa "yok" ya da eski
   * AsilPOS; ikisinde de kayıtlara dokunulmaz. Bozuk tek satır bütün listeyi düşürür (kayıtlara dokunulmaz)
   */
  companyCardExpenses: soft(companyCardExpensesSchema),
  // Gün sonu tam (24 Kasım 2026; docs/ASILPOS.md › Gün sonu otomasyonu). Hepsi isteğe bağlı; bozuksa yok sayılır
  /** Yazarkasanın (mali cihaz) günün belgelerinden rakamları; cihaz yoksa ya da eski AsilPOS'ta yok */
  okc: soft(okcSchema),
  /** Siparişsiz tahsilatlar (cari), ödeme türü başına (en çok 200; yoksa `[]`) */
  collections: soft(z.array(collectionSchema).max(200)),
  /** Vardiya devri sayımları (en çok 50; yoksa `[]`) */
  shiftCounts: soft(z.array(shiftCountSchema).max(50)),
  /** İndirim satırları (en çok 2000; yoksa `[]`) */
  discountLines: soft(z.array(discountLineSchema).max(2000)),
  /**
   * LM-4b (personel bağlantısı; docs/ASILPOS.md › Personel bağlantısı): o gün çalışanların lafmaliyet personel kimlikleri
   * (`s:<staff.id>`), tekil, sayı sırasıyla. Yalnız en az bir AsilPOS kullanıcısı bağlıyken gelir (yoksa bilinmiyor); `[]`
   * "bağlı var, o gün kimse çalışmadı". Ad ve kullanıcı kimliği gitmez. Bozuksa yok sayılır, gün reddedilmez
   */
  workedStaffRefs: soft(workedStaffRefsSchema),
  /**
   * Pavo'nun banka gün sonu bu gün için sürüyor ya da birazdan başlayacak mı (AsilPOS 25 Kasım 2026; docs/ASILPOS.md › Gün
   * sonu otomasyonu). `false`: başlamayacak, atlandı ya da bitti; gün sonu e-postası Pavo'yu beklemez. `true`: bekler (en
   * çok PAVO_WAIT_MS). Eski AsilPOS göndermez (önceki günün sonucuna bakılır). Bozuksa yok sayılır
   */
  bankPosPending: soft(z.boolean()),
  /**
   * Önceki gün iadeleri (KP-17a; mağaza kasası, AsilPOS 0.54.0): yalnız iadesi olan günde. Bozuk ya da kendi içinde
   * tutarsızsa yok sayılır (günlükte nedeniyle), gün reddedilmez. Kafenin gövdesinde hiç yok
   */
  iadeler: soft(iadelerSchema),
});

export type PosDayPush = z.output<typeof posDaySchema>;
export type PosDayZ = z.output<typeof posZSchema>;
export type PosDayLine = PosDayPush["lines"][number];
export type PosIkram = PosDayPush["ikram"][number];
export type PosPayment = PosDayPush["payments"][number];
export type PosRefund = NonNullable<PosDayPush["refunds"]>[number];
export type PosIptal = NonNullable<PosDayPush["iptal"]>[number];
export type PosCorrection = NonNullable<PosDayPush["correction"]>;
export type PosOffDevice = NonNullable<PosDayPush["offDevice"]>;
export type PosCashMove = NonNullable<PosDayPush["cashMoves"]>[number];
export type PosCompanyCardExpense = NonNullable<PosDayPush["companyCardExpenses"]>[number];
export type PosCollection = NonNullable<PosDayPush["collections"]>[number];
export type PosShiftCount = NonNullable<PosDayPush["shiftCounts"]>[number];
export type PosDiscountLine = NonNullable<PosDayPush["discountLines"]>[number];
export type PosIadeDoc = PosIadeler["docs"][number];

/** Takvimde olan gün (2026-02-30 değil), 2020'den sonra */
function realDate(v: string): boolean {
  return isCalendarDate(v) && Number(v.slice(0, 4)) >= 2020;
}

/**
 * Okuma sonucu. `iadelerOkunamadi`: gövde `iadeler` taşıyordu ama blok bozuk ya da tutarsız olduğu için düştü (nedeni:
 * "payments: custom"; değer yok). Gün yine yazılır; panel bunu saklar ki otomatik rapor, gün sonu e-postası ve işlem
 * geçmişi nakit iadenin düşülmediğini söylesin (storePosDay). Kafede ve geçerli blokta yok
 */
export type PosDayParse = { ok: true; data: PosDayPush; iadelerOkunamadi?: string } | { ok: false; field: string };

/**
 * Gövdeyi okur: katı JSON, şema, ileri tarih (bugünün iş gününden sonrası; AsilPOS'un saati kaymış) ve aynı POS adının
 * iki kez geçmesi (günde bir ada bir satır: lafmaliyet ürünü adla eşleştirir). Hata yanıtı yalnız ilk sorunlu alanın
 * yolunu verir (`lines.3.qty`); gövde okunamazsa `body`.
 */
export function parsePosDay(body: string, now: Date = new Date()): PosDayParse {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, field: "body" };
  }
  const r = posDaySchema.safeParse(json);
  if (!r.success) {
    const path = r.error.issues[0]?.path ?? [];
    return { ok: false, field: path.length ? path.map(String).join(".") : "body" };
  }
  if (r.data.date > businessDate(now)) return { ok: false, field: "date" };
  // Pavo karşılaştırması okunamadıysa gün yine yazılır, ama sessiz kalmaz (önceki karşılaştırma yerinde kalır)
  const sentBank = (json as { bankPos?: unknown }).bankPos;
  if (sentBank !== undefined && sentBank !== null && r.data.bankPos === undefined) {
    const issue = bankPosSchema.safeParse(sentBank).error?.issues[0];
    console.warn("[asilpos] bankPos okunamadı, karşılaştırma yazılmadı:", issue ? `${issue.path.map(String).join(".") || "bankPos"}: ${issue.code}` : "bankPos");
  }
  // Okunamayan Faz 2 ve Faz 3 alanları: gün yazılır, alan yazılmaz; günlükte görünür (AsilPOS'un sürümü ile panelin şeması ayrıştı)
  const dropped = droppedSoftFields(json, r.data);
  if (dropped.length) console.warn("[asilpos] okunamayan alanlar yazılmadı:", r.data.date, dropped.map((k) => softDropReason(json, k)).join(", "));
  // Önceki gün iadeleri düştüyse nedeni (alan yolu ve kod; değer yok) sonuçla gider: saklanır, sessiz kalmaz
  const iadelerOkunamadi = dropped.includes("iadeler") ? softDropReason(json, "iadeler").replace(/^iadeler \((.*)\)$/, "$1") : undefined;
  // Tanınmayan yazarkasa sağlayıcısı günü ve `okc`'yi düşürmez, `diger` sayılır; sessiz kalmaz (değer değil, alan adı ve neden)
  if (r.data.okc?.provider === "diger") console.warn("[asilpos] okc.provider tanınmıyor, diger sayıldı (ham ad providerRaw'da saklandı):", r.data.date);
  const seen = new Set<string>();
  for (const [i, l] of r.data.lines.entries()) {
    if (seen.has(l.posName)) return { ok: false, field: `lines.${i}.posName` };
    seen.add(l.posName);
  }
  return iadelerOkunamadi === undefined ? { ok: true, data: r.data } : { ok: true, data: r.data, iadelerOkunamadi };
}

const TOP_SOFT = ["revision", "correction", "offDevice", "refunds", "iptal", "cashMoves", "companyCardExpenses", "okc", "collections", "shiftCounts", "discountLines", "workedStaffRefs", "bankPosPending", "iadeler"] as const;
const Z_SOFT = [
  "listValue",
  "ikramTotal",
  "odenmezTotal",
  "zayiTotal",
  "vat",
  "openedAt",
  "closedAt",
  "okcZNo",
  "expectedOpening",
  "openingDiff",
  "openingReason",
  "openingCorrection",
  "cashTips",
  "closeNote",
  "methodCounts",
] as const;

/**
 * Düşen alanın günlük satırı: alan adı ve nedeni (zod hata yolu ve kodu); DEĞER yazılmaz (kişisel veri gelebilir). Nedeni
 * `okc` (sağlayıcı ya da rakam şeması tutmadı: "okc (provider: invalid_type)") ve `iadeler` (tutmayan denklem: "iadeler
 * (cash: custom)") için çıkarılır; öbür alanlar adıyla
 */
function softDropReason(json: unknown, field: string): string {
  if (field === "iadeler") {
    const issue = iadelerSchema.safeParse((json as { iadeler?: unknown }).iadeler).error?.issues[0];
    return issue ? `iadeler (${issue.path.map(String).join(".") || "iadeler"}: ${issue.code})` : "iadeler";
  }
  if (field !== "okc") return field;
  const issue = okcSchema.safeParse((json as { okc?: unknown }).okc).error?.issues[0];
  return issue ? `okc (${issue.path.map(String).join(".") || "okc"}: ${issue.code})` : "okc";
}

/**
 * Gönderilip okunamayan Faz 2, Faz 3, gün sonu tam ve şube fiyatı alanlarının yolları ("z.vat", "z.vat.2.code", "lines.3.gross", "lines.3.listPrices", "bankPos.errorCode",
 * "bankPos.batches", "offDevice.cardTips", "payments.0.kind", "cashMoves")
 */
function droppedSoftFields(json: unknown, data: PosDayPush): string[] {
  const raw = json as Record<string, unknown> & {
    z?: Record<string, unknown>;
    lines?: Record<string, unknown>[];
    ikram?: Record<string, unknown>[];
    iptal?: Record<string, unknown>[];
    payments?: Record<string, unknown>[];
    bankPos?: Record<string, unknown> | null;
    offDevice?: Record<string, unknown> | null;
  };
  const sent = (o: Record<string, unknown> | null | undefined, k: string) => !!o && typeof o === "object" && k in o && o[k] !== undefined;
  const out: string[] = [];
  for (const k of TOP_SOFT) if (sent(raw, k) && data[k] === undefined) out.push(k);
  for (const k of Z_SOFT) if (sent(raw.z, k) && data.z[k] === undefined) out.push(`z.${k}`);
  // Vergi kodu (PN04): bozuk kod düşer, satır kalır; düşen kod da öteki satır alanları gibi günlüğe
  const rawVat = Array.isArray(raw.z?.vat) ? (raw.z.vat as Record<string, unknown>[]) : [];
  (data.z.vat ?? []).forEach((v, i) => {
    if (sent(rawVat[i], "code") && v.code === undefined) out.push(`z.vat.${i}.code`);
  });
  data.lines.forEach((l, i) => {
    for (const k of ["gross", "isAddon", "listPrices", "saleItemId", "perakendeId"] as const) if (sent(raw.lines?.[i], k) && l[k] === undefined) out.push(`lines.${i}.${k}`);
  });
  data.ikram.forEach((l, i) => {
    for (const k of ["kind", "personKind", "saleItemId"] as const) if (sent(raw.ikram?.[i], k) && l[k] === undefined) out.push(`ikram.${i}.${k}`);
  });
  (data.iptal ?? []).forEach((l, i) => {
    if (sent(raw.iptal?.[i], "saleItemId") && l.saleItemId === undefined) out.push(`iptal.${i}.saleItemId`);
  });
  data.payments.forEach((p, i) => {
    if (sent(raw.payments?.[i], "kind") && p.kind === undefined) out.push(`payments.${i}.kind`);
  });
  const rawRefunds = Array.isArray(raw.refunds) ? (raw.refunds as Record<string, unknown>[]) : [];
  (data.refunds ?? []).forEach((r, i) => {
    if (sent(rawRefunds[i], "kind") && r.kind === undefined) out.push(`refunds.${i}.kind`);
  });
  for (const k of ["errorCode", "batches", "dayCard"] as const) if (data.bankPos && sent(raw.bankPos, k) && data.bankPos[k] === undefined) out.push(`bankPos.${k}`);
  if (data.offDevice && sent(raw.offDevice, "cardTips") && data.offDevice.cardTips === undefined) out.push("offDevice.cardTips");
  return out.slice(0, 20);
}

/**
 * Gövde `workedStaffRefs`'i taşıyor ve okunuyor mu (uç 200 yanıtına `staff`'ı yalnız o zaman koyar; src/server/asilpos/
 * status.ts handlePosDay): okunmuş liste ya da undefined (alan yok, bozuk ya da gövde JSON değil). Gövdenin kendisi
 * receivePosDay'de denetlenir; bu yalnız alanı yeniden okur
 */
export function sentWorkedStaffRefs(body: string): string[] | undefined {
  try {
    const json = JSON.parse(body) as { workedStaffRefs?: unknown } | null;
    if (!json || typeof json !== "object" || json.workedStaffRefs === undefined) return undefined;
    const r = workedStaffRefsSchema.safeParse(json.workedStaffRefs);
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}

/** Sitenin kalemi ve boyu → panel ürünü aramasının anahtarı */
export const siteSlotKey = (siteMenuId: string, slot: "M" | "L") => `${siteMenuId}|${slot}`;

/**
 * Satış kalemi ve yuvası → panel ürünü aramasının anahtarı (POS-KİMLİK). `tek`: boysuz satırın yuvası; yalnız L yuvası
 * olmayan (tek boylu) kalemde vardır
 */
export const saleItemSlotKey = (saleItemId: number, slot: "M" | "L" | "tek") => `${saleItemId}|${slot}`;

/**
 * Satış kalemi kimliğiyle arama (POS-KİMLİK): kalemin satırları yuvalarına (src/lib/menu/sale-items.ts › slotRows; kasanın
 * menü ucuyla aynı kural: M ya da Tek satırı M, L satırı L) dağıtılır, anahtar `saleItemSlotKey`. Kalemsiz satır girmez.
 * - `M` / `L`: boyu yazılı satır (kasa iki boylu üründe boyu site bağı olmasa da yazar; docs/ASILPOS.md). Bağsız kalem
 *   yalnız L satırına indiyse (slotRows onu tek fiyat olarak M yuvasına koyar) `M` anahtarı YOK, `L` var: kasanın eski
 *   menüsünden gelen M satışı L ürününe gitmez, bugünkü sıraya düşer.
 * - `tek`: boysuz satır yalnız tek boylu kalemde (L yuvası yok) bulunur. Kalemde L varken boysuz satır hangi boy olduğu
 *   bilinmediğinden kalemle bulunmaz (bugünkü kasa bağsız üründe boy yazmaz; L satışı M'ye yazılırdı)
 */
export function buildSaleItemIndex(rows: readonly (SaleRow & { saleItemId: number | null })[]): Map<string, number> {
  const byItem = new Map<number, (SaleRow & { saleItemId: number | null })[]>();
  for (const r of rows) if (r.saleItemId !== null) byItem.set(r.saleItemId, [...(byItem.get(r.saleItemId) ?? []), r]);
  const out = new Map<string, number>();
  for (const [id, list] of byItem) {
    const slots = slotRows(list);
    if (slots.L) {
      if (slots.M) out.set(saleItemSlotKey(id, "M"), slots.M.id);
      out.set(saleItemSlotKey(id, "L"), slots.L.id);
    } else if (slots.M) {
      // Tek boylu kalem. Bağsız tek L satırı (slotRows'un M yuvasına koyduğu) boyu yazılı gelirse yalnız L'dir
      const loneL = !slots.M.siteMenuId && slots.M.size === "L";
      out.set(saleItemSlotKey(id, loneL ? "L" : "M"), slots.M.id);
      out.set(saleItemSlotKey(id, "tek"), slots.M.id);
    }
  }
  return out;
}

/** Satırın satış kalemiyle bulunan ürünü (POS-KİMLİK; buildSaleItemIndex): boysuz satır `tek` yuvası; yoksa undefined */
export function saleItemProduct(
  bySaleItem: ReadonlyMap<string, number>,
  line: { saleItemId?: number | null; slot: "M" | "L" | null },
): number | undefined {
  if (!line.saleItemId) return undefined;
  return bySaleItem.get(saleItemSlotKey(line.saleItemId, line.slot ?? "tek"));
}

export interface PosLineMatch {
  productId: number | null;
  isService: boolean;
  /**
   * Nereden bulundu: panelin satış kalemi, sitenin kalemi, POS adı eşleştirmesi, AsilPOS'un hizmet işareti, şubenin perakende
   * kataloğu (KP-20b); bulunmadıysa null
   */
  via: "kalem" | "site" | "eslestirme" | "hizmet" | "perakende" | null;
  /** KP-20b: satırın bağlandığı perakende ürünü (yalnız `via: "perakende"`; o zaman `productId` hep null) */
  perakendeUrunId?: number;
}

/**
 * Satırın kalem kimliği kullanılır mı (POS-KİMLİK): ek parçası satırı (`isAddon`) kimliği yok sayar (kasa ana kalemin
 * kimliğini eke de koyarsa ek ana ürüne bağlanırdı); gün sonu satırla `pos_daily_sales.sale_item_id` olarak bunu saklar
 */
export const lineSaleItemId = (line: { saleItemId?: number | null; isAddon?: boolean }): number | null =>
  line.isAddon ? null : (line.saleItemId ?? null);

/**
 * Satırın panel ürünü (docs/03-ENTEGRASYON.md §4): AsilPOS'un hizmet satırı (karaoke) ürüne bağlanmaz; sonra panelin
 * satış kalemi ve boyu (POS-KİMLİK: `saleItemId` + `slot`; `bySaleItem` buildSaleItemIndex'ten: boysuz satır yalnız tek
 * boylu kalemde bulunur, ek parçası satırı kimliği yok sayar); sonra sitenin kalemi ve boyu (`products.site_menu_id` +
 * `site_menu_slot`); bulunmazsa POS adı eşleştirmesi (`pos_mappings`, posMatchKey: büyük / küçük harf ve I / İ farkı yok;
 * ModPOS'tan öğrenilmiş eşleştirmeler çalışmaya devam eder; HİZMET eşleştirmesi de). Hiçbiri yoksa ürünsüz satır.
 * Kimliği göndermeyen eski kasa ve kimliği panelde bulunmayan satır (silinmiş satır, olmayan boy, iki boylu kalemin boysuz
 * satırı) bugünkü sırayla çözülür. Siteye bağsız satırın adı Satışlar'da HİZMET'e eşleştirildiyse kalem adımı atlanır:
 * yöneticinin hizmet kararı kimlik gelince ezilmez
 */
export function resolvePosLine(
  line: Pick<PosDayLine, "posName" | "siteMenuId" | "slot" | "isService"> & { saleItemId?: number | null; isAddon?: boolean },
  bySite: ReadonlyMap<string, number>,
  mapping: (posName: string) => { productId: number | null; isService: boolean } | undefined,
  bySaleItem?: ReadonlyMap<string, number>,
): PosLineMatch {
  if (line.isService) return { productId: null, isService: true, via: "hizmet" };
  const saleItemId = lineSaleItemId(line);
  if (bySaleItem && saleItemId && !(line.siteMenuId === null && mapping(line.posName)?.isService)) {
    const id = saleItemProduct(bySaleItem, { saleItemId, slot: line.slot });
    if (id !== undefined) return { productId: id, isService: false, via: "kalem" };
  }
  if (line.siteMenuId && line.slot) {
    const id = bySite.get(siteSlotKey(line.siteMenuId, line.slot));
    if (id !== undefined) return { productId: id, isService: false, via: "site" };
  }
  const m = mapping(line.posName);
  if (m && (m.productId !== null || m.isService)) return { productId: m.productId, isService: m.isService, via: "eslestirme" };
  return { productId: null, isService: false, via: null };
}

/**
 * Para birimi ana para birimi olmayan şubenin satırı (P7; src/lib/ad-esleme.ts): resolvePosLine'ın hiçbir adımı (satış
 * kalemi, sitenin kalemi, POS adı eşleştirmesi) çalışmaz, çünkü üçü de panelin Türkiye ürünlerine çıkar. Kimliksiz satır
 * ürünsüz kalır (kimlikli mağaza satırı perakendePosLine'la şubenin kataloğuna bağlanır); yalnız kasanın kendi hizmet
 * işareti (ürün bağı değil) korunur
 */
export function yabanciPosLine(line: Pick<PosDayLine, "isService">): PosLineMatch {
  return line.isService ? { productId: null, isService: true, via: "hizmet" } : { productId: null, isService: false, via: null };
}

/**
 * Satırın perakende kimliği (KP-20b): kasanın `perakendeId`'si; hizmet satırında (kasanın hizmet işareti ürün bağı değildir,
 * önce gelir) ve ek parçası satırında (`isAddon`; satış kalemi kimliği gibi, lineSaleItemId) yok sayılır. Yoksa null. Gün
 * alımı bunu `pos_daily_sales.perakende_kimligi`'ne yazar
 */
export const linePerakendeId = (line: { perakendeId?: number | null; isService: boolean; isAddon?: boolean }): number | null =>
  line.isService || line.isAddon ? null : (line.perakendeId ?? null);

/**
 * Mağaza satırının ürünü (KP-20b; docs/ASILPOS.md › Gün sonu, docs/PERAKENDE-KATALOG.md): kimliği olmayan satırda null (satır
 * bugünkü yoldan çözülür: resolvePosLine ya da yabanciPosLine). Kimlikli satır panelin (Türkiye) ürünlerine hiçbir yoldan
 * bağlanmaz (P7; kalem, site ve ad adımı çalışmaz, para birimi ne olursa olsun): kimlik `katalog`'daysa (şubenin kendi
 * perakende ürünleri, arşivdeki de; src/server/perakende/gun-satiri.ts) satır o ürüne bağlanır, değilse (başka şubenin ya da
 * olmayan ürün) ürünsüz kalır. Reddi çağıran günlüğe yazar (src/server/asilpos/ingest.ts)
 */
export function perakendePosLine(line: { perakendeId?: number | null; isService: boolean; isAddon?: boolean }, katalog: ReadonlySet<number>): PosLineMatch | null {
  const id = linePerakendeId(line);
  if (id === null) return null;
  return katalog.has(id) ? { productId: null, isService: false, via: "perakende", perakendeUrunId: id } : { productId: null, isService: false, via: null };
}
