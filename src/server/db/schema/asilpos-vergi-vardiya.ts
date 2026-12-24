import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Yalnız tip (derlemede silinir): drizzle-kit'in okuduğu şemaya uygulama kodu girmez
import type {
  BankPos,
  PosCashMove,
  PosCollection,
  PosCompanyCardExpense,
  PosCorrection,
  PosDayPush,
  PosDayZ,
  PosDiscountLine,
  IadelerOkunamadi,
  PosIadeler,
  PosIkram,
  PosIptal,
  PosOffDevice,
  PosOkc,
  PosPayment,
  PosRefund,
  PosShiftCount,
} from "../../../lib/asilpos/day";
import type { KasaFoyu } from "../../../lib/modpos/foy";
import type { ModposSheetPrevious } from "../../../lib/modpos/z";
import type { OkcVatLine } from "../../../lib/okc-z";

import { branches, branchId, createdAt, photoCheckJson, updatedAt, users } from "./temel";
import { invoices, products } from "./urun-satis-fatura";
import { suppliers } from "./cari-personel-gider";
import { cashReports } from "./kasa-raporu-fotograf";
import { perakendeUrunler } from "./perakende";

// ---------------------------------------------------------------- AsilPOS (kafenin kasası)
/**
 * AsilPOS'un günlük ürün satışı (docs/ASILPOS.md): gün sonunda gelen satış listesi, sales_lines'ın günlük karşılığı.
 * Geçiş gününden itibaren aylık maliyet modeline ay toplamı olarak girer (src/server/data/asilpos-sales.ts); aynı gün
 * yeniden gelirse (düzeltme) günün satırları tek işlemde silinip yenisi yazılır. Ürün önce sitenin kalemi ve boyuyla
 * (products.site_menu_id + site_menu_slot), yoksa POS eşleştirmesiyle (pos_mappings, posMatchKey) bulunur; bulunmazsa
 * boş kalır ve sonradan bağlanınca (site bağı ya da Satışlar'daki eşleştirme) yeniden gönderim olmadan dolar
 * (src/server/asilpos/rematch.ts).
 */
export const posDailySales = pgTable(
  "pos_daily_sales",
  {
    id: serial("id").primaryKey(),
    /** İş günü (YYYY-MM-DD; 05:00 kuralı, Kasa raporuyla aynı) */
    date: text("date").notNull(),
    branchId: branchId(),
    /** AsilPOS'taki POS adı (posName ya da "AD BOY") */
    posName: text("pos_name").notNull(),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    /** AsilPOS'un gönderdiği sitenin kalemi ve boyu (yoksa null): ürün sonradan siteye bağlanınca satır bununla bulunur */
    siteMenuId: text("site_menu_id"),
    slot: text("slot", { enum: ["M", "L"] }),
    /**
     * POS-KİMLİK (3 Aralık 2026): kasanın gönderdiği panel satış kalemi kimliği (`lines[].saleItemId`; ek parçası satırında
     * ve göndermeyen eski kasada null). Satır her gün sonunda önce bununla bulunur (resolvePosLine); Satışlar'daki
     * eşleştirme bu satırı kalemin ürününden başka ürüne bağlayamaz (refuseUnstableMatch). Yabancı anahtar yok: kasanın
     * eski menüsündeki silinmiş kalem de saklanır, bulunmazsa bugünkü sıra çalışır
     */
    saleItemId: integer("sale_item_id"),
    qty: doublePrecision("qty").notNull(),
    /** TL, KDV dahil */
    revenue: doublePrecision("revenue").notNull(),
    /**
     * Satırın liste değeri, indirimden önce (TL, KDV dahil; Faz 2, 23 Kasım 2026): `revenue` indirimden sonradır, fark
     * satırın indirim payı. Eski AsilPOS göndermez: null
     */
    gross: doublePrecision("gross"),
    /** Birleşen satırda içeceğin seçeneğinden ayrılan ek parçası var (EXTRA SHOT, SYRUP, ALTERNATIF SÜT; Faz 2) */
    isAddon: boolean("is_addon").notNull().default(false),
    /** Hizmet satırı (karaoke): ürün değil, reçetesi yok */
    isService: boolean("is_service").notNull().default(false),
    /**
     * AsilPOS'un gönderdiği hizmet işareti: satır her gün sonunda (düzeltme gönderimi dahil) HİZMET yazılır, eşleştirme
     * onu değiştiremez (resolvePosLine). isService bunu ve HİZMET eşleştirmesini birlikte taşır. Ad değişikliği
     * (migration 0098): eski adlı sütun da durur, tetikleyici ikisini eşit tutar (temizlik PR'ında kalkar)
     */
    asilposService: boolean("asilpos_service").notNull().default(false),
    /**
     * Satılan parçaların dondurulan liste birim fiyatları (TL) ve adetleri (AsilPOS `lines[].listPrices`, şube fiyatı;
     * 24 Kasım 2026). "Eski fiyattan satılanlar" ve fiyat değişikliğinin durumu buradan (src/lib/prices/branch.ts). Eski
     * AsilPOS ve hizmet satırı: null ("Bilinmiyor"; ciro / adetten çıkarılmaz)
     */
    listPrices: jsonb("list_prices").$type<{ price: number; qty: number }[]>(),
    /**
     * KP-20b (17 Aralık 2026; docs/ASILPOS.md › Gün sonu): kasanın satıra yazdığı perakende kimliği, olduğu gibi
     * (`lines[].perakendeId`; src/lib/asilpos/day.ts linePerakendeId: hizmet ve ek parçası satırında yok sayılır). Kimlik
     * kabul de edilse reddedilse de (başka şubenin ya da olmayan ürün, perakende olmayan şube) yazılır; yoksa ya da bozuksa
     * boş. Yabancı anahtar yok: reddedilen kimlik de saklanır. Doluyken `product_id` boştur: kimlikli satır panelin
     * (Türkiye) ürününe hiçbir yoldan bağlanmaz (CHECK). Sonradan bağlama, Satışlar'ın eşleştirmesi, eşleşmeyen sayımları ve
     * okuma anındaki bağ ürünsüz satırı bu sütunla ayırır (katalog bağı düşse de kimlik kalır). Kafe satırında hep boş
     */
    perakendeKimligi: integer("perakende_kimligi"),
    /**
     * KP-20b: mağaza satırının bağlandığı perakende ürünü: `perakende_kimligi` satırın kendi şubesinin kataloğundaysa
     * (src/server/perakende/gun-satiri.ts) o ürün, değilse boş. Yalnız kimlikli satırda dolabilir (CHECK). Katalogda ürün
     * silinmez, arşivlenir; bağ yine de düşerse (`set null`) satır kimliğiyle ayırt edilir. Kafe satırında hep boş
     */
    perakendeUrunId: integer("perakende_urun_id").references(() => perakendeUrunler.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("pos_daily_sales_date_pos_name_uq").on(t.date, t.branchId, t.posName),
    // Kimlikli satıra panelin ürünü yazılmaz; katalog bağı yalnız kimlikli satırda (ikisi birlikte: katalog bağı ile
    // panelin ürünü aynı satırda dolamaz)
    check("pos_daily_sales_perakende_kimligi_ck", sql`${t.perakendeKimligi} is null or ${t.productId} is null`),
    check("pos_daily_sales_perakende_urun_ck", sql`${t.perakendeUrunId} is null or ${t.perakendeKimligi} is not null`),
  ],
);

/**
 * AsilPOS'un gün sonu özeti, gün başına bir satır (docs/ASILPOS.md): Z ve kasa alanları (Kasa raporunun "AsilPOS'tan
 * doldur"u), ödeme kanalları (komisyon anahtarlarıyla) ve ikramlar (menü değeri ve nedeni). Personele yalnız `z` gider.
 */
export const posDayReports = pgTable(
  "pos_day_reports",
  {
    date: text("date").notNull(),
    branchId: branchId(),
    z: jsonb("z").$type<PosDayZ>().notNull(),
    payments: jsonb("payments").$type<PosPayment[]>().notNull(),
    ikram: jsonb("ikram").$type<PosIkram[]>().notNull(),
    /** Banka POS (Pavo) karşılaştırması (src/lib/asilpos/day.ts bankPosSchema); gelmediyse null */
    bankPos: jsonb("bank_pos").$type<BankPos>(),
    /**
     * Faz 2 (23 Kasım 2026; docs/ASILPOS.md › Faz 2 alanları): mali fişi yazarkasada kesilmeyen ödemeler, günün iptal edilen
     * ödemeleri ve kalemleri. Son gövdeninkiler; eski AsilPOS göndermez: null
     */
    offDevice: jsonb("off_device").$type<PosOffDevice>(),
    refunds: jsonb("refunds").$type<PosRefund[]>(),
    iptal: jsonb("iptal").$type<PosIptal[]>(),
    /**
     * Günün son düzeltmesi (yeniden açılış ya da sayım; nedeniyle). AsilPOS onu yalnız düzeltmeden sonraki ilk gövdeyle
     * yollar: alanı taşımayan sonraki gönderim (Pavo sonucu) silmez. Düzeltilmemiş günde null
     */
    correction: jsonb("correction").$type<PosCorrection>(),
    /**
     * Faz 3: günün kasa hareketleri (harcama, teslim, giriş; son gövdeninkiler). Harcama ve teslim ayrıca "Kasadan
     * çıkanlar"a satır olur (cash_outs.asilpos_id); giriş yalnız burada. Eski AsilPOS göndermez ya da okunamadıysa null
     */
    cashMoves: jsonb("cash_moves").$type<PosCashMove[]>(),
    /**
     * Şirket kartıyla ödenen harcamalar (AsilPOS 0.35.0; son gövdeninkiler): kasadan çıkmaz, Aylık harcamalar'a "Kart"
     * ödemesiyle yazılır (expense_entries.asilpos_id). Burada gün görünümü ve gün sonu e-postası için saklanır: yazılamayan
     * (kategorisiz) harcama da görünsün. Kasa alanı yalnız kart harcaması varken yollar; gelmediyse null (göç 0125)
     */
    companyCardExpenses: jsonb("company_card_expenses").$type<PosCompanyCardExpense[]>(),
    /**
     * Gün sonu tam (24 Kasım 2026; docs/ASILPOS.md › Gün sonu otomasyonu): yazarkasanın cihaz belgelerinden rakamları (kasa
     * raporunun yazarkasa alanları bundan), siparişsiz tahsilatlar, vardiya devri sayımları ve indirim satırları. Son
     * gövdeninkiler; eski AsilPOS göndermez ya da okunamadıysa null
     */
    okc: jsonb("okc").$type<PosOkc>(),
    collections: jsonb("collections").$type<PosCollection[]>(),
    shiftCounts: jsonb("shift_counts").$type<PosShiftCount[]>(),
    discountLines: jsonb("discount_lines").$type<PosDiscountLine[]>(),
    /** AsilPOS'un son kabul edilen gövdesinin gönderim sırası (1'den); eski AsilPOS göndermez: null */
    revision: integer("revision"),
    /**
     * LM-4b (personel bağlantısı; docs/ASILPOS.md › Personel bağlantısı): o gün çalışanların lafmaliyet personel kimlikleri
     * (`s:<staff.id>`, tekil, sayı sırasıyla; ad yok). Gövde alanı taşıdıysa yazılır, taşımayan gönderim (eski AsilPOS ya da
     * bağlı kullanıcı kalmadı) öncekini silmez. Hiç gelmediyse null: o günün çalışanları bilinmez (yemek kartı varsayılan
     * günle; src/lib/asilpos/personel.ts asilposWorkedDays)
     */
    workedStaff: jsonb("worked_staff").$type<string[]>(),
    /**
     * Önceki gün iadeleri (KP-17a; mağaza kasası, AsilPOS 0.54.0; src/lib/asilpos/day.ts iadelerSchema): o gün önceki iş
     * günlerinin fişinden yapılan iadeler (belge sayısı, toplam, nakit, yol başına, KDV, belgeler). Günün kendisi: alanı
     * taşımayan gönderimde boşalır. Kafede ve iadesiz günde null (göç 0135). Kasa bloğu gönderdi ama okunamadıysa blok
     * yerine işaret (`{ okunamadi: neden }`): nakit iade düşülmez, otomatik rapor ve e-posta bunu söyler
     */
    iadeler: jsonb("iadeler").$type<PosIadeler | IadelerOkunamadi>(),
    /** Gönderen sistem: "asilpos" (L12 aşama 1'den önce yazılan satırlarda eski adı, ESKI_KASA_KAYNAGI; okuyan yok) */
    source: text("source").notNull(),
    /** Son gönderimin geldiği an (düzeltme yeniden gönderince değişir) */
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.date, t.branchId] })],
);

/**
 * AsilPOS gün sonlarının sürüm geçmişi (23 Kasım 2026; docs/ASILPOS.md › Sürüm geçmişi): kabul edilen (200) HER gövdenin
 * okunmuş hâli, geliş sırasıyla. pos_day_reports günün son hâlidir (yeniden gönderim öncekinin yerine geçer); öncekiler
 * burada kalır: neyin ne zaman, hangi sırayla ve hangi düzeltmeyle geldiği. Yalnız eklenir, aynı işlemde (gün sonunun
 * danışma kilidi altında) yazılır; reddedilen gövde yazılmaz. Günün kaydını silmek (z_conflict'in çözümü, src/server/asilpos/
 * admin.ts removeAsilposDay) geçmişi silmez: silinen Z'nin gövdeleri de denetim için kalır. Gövde kişisel veri taşımaz
 * (beyaz liste: src/lib/asilpos/day.ts)
 */
export const posDayRevisions = pgTable(
  "pos_day_revisions",
  {
    id: serial("id").primaryKey(),
    date: text("date").notNull(),
    branchId: branchId(),
    /** AsilPOS'un gönderim sırası (gövdenin `revision`'ı); eski AsilPOS göndermez: null */
    revision: integer("revision"),
    /** Gövdenin AsilPOS Z no'su (silinen Z'nin gövdeleri de kalır) */
    zNo: integer("z_no").notNull(),
    /** Gövdenin düzeltmesi (yeniden açılış ya da sayım); yoksa null */
    correction: jsonb("correction").$type<PosCorrection>(),
    /** Gövdenin okunmuş hâli (posDaySchema çıktısı) */
    body: jsonb("body").$type<PosDayPush>().notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("pos_day_revisions_day_idx").on(t.date, t.branchId)],
);

/**
 * AsilPOS gün sonunun otomasyonu, (gün, şube) başına bir satır (docs/ASILPOS.md › Gün sonu otomasyonu; src/server/asilpos/gun-sonu.ts):
 * Kasa raporuna kendiliğinden yazılan rapor ve yazdığı değerler (elle düzeltilen alanı ezmemek için), eksik alanlar ve gün
 * sonu e-postasının durumu (aynı içerik iki kez gitmez; düzeltilen gün "düzeltildi" notuyla bir kez daha gider).
 * Ad değişikliği (migration 0098): tablo eski adından taşındı, eski adla görünüm kaldı (canlıdaki eski sürüm yazar).
 */
export const asilposDayEnds = pgTable(
  "asilpos_day_ends",
  {
    date: text("date").notNull(),
    branchId: branchId(),
    /** Otomatik yazılan kasa raporu (rapor silinirse boşalır) */
    reportId: integer("report_id").references(() => cashReports.id, { onDelete: "set null" }),
    /** Son otomatik yazımın alan değerleri; elle girilmiş raporda null (hiç dokunulmaz) */
    autoValues: jsonb("auto_values").$type<Record<string, unknown>>(),
    /**
     * Eksikler: cihaz boşlukları ("bankPos", "okc", "okcZNo"; sayım yoksa "countedCash") ve personelin gün sonu fotoğrafı
     * eklenene kadar "photo" (src/lib/asilpos/gun-sonu.ts autoMissing)
     */
    missing: jsonb("missing").$type<string[]>().notNull().default([]),
    /**
     * Gün sonu fotoğrafının AsilPOS'la karşılaştırması (src/lib/asilpos/foto.ts asilposPhotoCheck): fotoğraf eklenince ya da
     * AsilPOS yeniden gönderince yenilenir; yalnız yönetici görür. Fotoğraf yokken null
     */
    photoCheck: photoCheckJson("photo_check"),
    /**
     * Rapor yokken (AsilPOS'ta sayım yok) personelin eklediği gün sonu fotoğrafları: rapor yazılınca ona bağlanır
     * (src/server/asilpos/foto.ts)
     */
    pendingPhotos: jsonb("pending_photos").$type<number[]>().notNull().default([]),
    /** Son işlenen gün sonunun içerik özeti (Z, ödemeler, ikram) */
    dayHash: text("day_hash"),
    /** Gün sonu e-postası: gönderilen içerik özeti, gönderim sayısı, son hata, gönderim anı */
    emailedHash: text("emailed_hash"),
    /**
     * O e-postanın raporu nasıl anlattığı ("kendiliğinden yazıldı", "düzeltmesiyle güncellendi"; src/lib/asilpos/gun-sonu.ts
     * ReportState): deneme e-postası gidenin aynısı olsun. Bu sütundan önce giden e-postada null
     */
    emailedReport: text("emailed_report", { enum: ["auto", "updated", "human", "no-count", "none"] }),
    emailCount: integer("email_count").notNull().default(0),
    emailError: text("email_error"),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    /** Gönderim sürerken konan işaret (aynı anda ikinci gönderim olmasın; 5 dakikadan eskisi yok sayılır) */
    sendingAt: timestamp("sending_at", { withTimezone: true }),
    /** Pavo karşılaştırmasının e-postayla giden içerik özeti (tam gün sonu e-postasında ya da kısa e-postada) */
    pavoEmailedHash: text("pavo_emailed_hash"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.date, t.branchId] })],
);

// ---------------------------------------------------------------- ModPOS kasa föyü (docs/arsiv/MODPOS-API.md)
/**
 * ModPOS'un (Gafdigi) kasa föyü, kasa günü başına bir satır (geçmiş): panel 3–29 Kasım 2026 arasında her sabah dünün
 * föyünü API'den çekti; canlı bağlantı kaldırıldı (docs/planlar/modpos-kaldirma.md), satırlar yalnız okunur. `sheet` föyün okunmuş hâlidir (src/lib/modpos/foy.ts KasaFoyu): kişi adları (personel,
 * müşteri; sahibin kararı, 3 Kasım 2026) ve kitapçıkta olmayan alanlar dahil, `raw` ham XML'i. Aynı gün yeniden çekilince içerik aynıysa yalnız `fetched_at` (ve kesinleştiyse `final`) değişir;
 * farklıysa `revision` artar, önceki özet `previous`'a yazılır. Yalnız yöneticinin ekranlarına gider.
 */
export const modposCashSheets = pgTable(
  "modpos_cash_sheets",
  {
    /** Kasa günü (YYYY-MM-DD): kasanın açıldığı gün */
    day: text("day").notNull(),
    branchId: branchId(),
    sheet: jsonb("sheet").$type<KasaFoyu>().notNull(),
    /** KAPALI: bütün kasalar kapandı; ACIK: en az biri açık; BOS: o gün kasa açılmamış */
    state: text("state", { enum: ["KAPALI", "ACIK", "BOS"] }).notNull(),
    /** Kesin: kasalar kapalı ve föy ertesi sabah 07:00'den (TR) sonra alındı (belge §8) */
    final: boolean("final").notNull().default(false),
    /** Föyün içeriğinin özeti (sha256; hazırlanma anı ve kota hariç): aynıysa yeniden yazılmaz */
    fingerprint: text("fingerprint").notNull(),
    revision: integer("revision").notNull().default(1),
    /** İçerik değişince önceki sürümün kısa özeti (yalnız sonuncusu) */
    previous: jsonb("previous").$type<ModposSheetPrevious>(),
    /** Föyün ModPOS'ta hazırlandığı an (olusturulma) */
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    /** Son çekildiği an (içerik değişmese de) */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    /** İçeriğin son değiştiği an */
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * ModPOS'un gönderdiği ham XML (son çekimin; kitapçıkta olmayan alan da kaybolmasın): yalnız günün görünümü okur,
     * ay listeleri okumaz. Bu sütundan önce saklanan föylerde boş
     */
    raw: text("raw"),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.branchId] }),
    check("modpos_cash_sheets_revision_pos", sql`${t.revision} >= 1`),
  ],
);

/**
 * ModPOS geçmişinin içe aktarılan günleri (docs/ASILPOS.md › ModPOS geçmişini içe aktarma; Ayarlar › ModPOS geçmişi):
 * yönetici ModPOS Patron'un raporlarından çıkarılmış gün dosyasını (gunler.json) yükler, önizlemeden sonra tek işlemde
 * yazılır. Yalnız AsilPOS'un ModPOS dönemi ucu okur (src/server/asilpos/modpos-gunler.ts) ve en düşük önceliktir: aynı
 * günün kasa raporu ya da kapanmış föyü varsa o geçer, içe aktarılan gün kasaya gitmez. Panelin ay rakamına, Kasa'ya
 * ve Gelir-gider'e girmez. `batch` içe aktarmanın kimliğidir (modpos_imports): "Geri al" o içe aktarmanın satırlarını
 * siler. Aynı (şube, gün) yeniden içe aktarılınca satır yeni içe aktarmanınki olur. Tutarlar TL, KDV dahil; kişi adı yok.
 */
export const modposImportDays = pgTable(
  "modpos_import_days",
  {
    id: serial("id").primaryKey(),
    branchId: branchId(),
    /** İş günü (YYYY-MM-DD) */
    date: text("date").notNull(),
    batch: text("batch").notNull(),
    zNo: text("z_no"),
    receipts: integer("receipts"),
    cash: doublePrecision("cash").notNull().default(0),
    card: doublePrecision("card").notNull().default(0),
    mealCard: doublePrecision("meal_card").notNull().default(0),
    online: doublePrecision("online").notNull().default(0),
    other: doublePrecision("other").notNull().default(0),
    /** Bilinmiyorsa null */
    discounts: doublePrecision("discounts"),
    /** Ödenmez + ikram (ciro dışı) */
    offRevenue: doublePrecision("off_revenue").notNull().default(0),
    /** Oran oran KDV dökümü {rate, total, vat}[] (dosyada yoksa null: uç %10 sayar) */
    vat: jsonb("vat").$type<OkcVatLine[]>(),
  },
  (t) => [uniqueIndex("modpos_import_days_branch_date_uq").on(t.branchId, t.date), index("modpos_import_days_batch_idx").on(t.batch)],
);

/**
 * ModPOS geçmişinin içe aktarmaları (Ayarlar › ModPOS geçmişi'nin listesi): kim, ne zaman, hangi dosya, önizlemenin
 * özeti. Günler modpos_import_days'te, ürün satırları sales_lines'ta (`import_batch`). Geri alınınca satırlar silinir,
 * kayıt `undone_at` ile kalır.
 */
export const modposImports = pgTable("modpos_imports", {
  batch: text("batch").primaryKey(),
  branchId: branchId(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  /** İçe aktaran yöneticinin adı */
  importedBy: text("imported_by").notNull(),
  /** Dosyanın adı (en çok 120) */
  fileName: text("file_name"),
  /** Yazılan gün, ay ve ürün satırı sayısı; günlerin aralığı */
  summary: jsonb("summary").$type<{ days: number; months: string[]; lines: number; from: string | null; to: string | null }>().notNull(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
});

// ---------------------------------------------------------------- Vergi (docs/arsiv/VERGI.md)
// Kullanılmıyor: Vergi bölümü 27 Kasım 2026'da kaldırıldı (vergiyi muhasebeci yürütüyor). Tablolar ve kayıtlar bilerek
// silinmedi (sahibin isteği "veriler silinmesin"); yedek onları da alır. Tanımlar burada durur ki drizzle-kit DROP üretmesin
/** Demirbaş ve özel maliyet: vergi amortismanı; faturaya bağlanan maliyet o faturanın giderinden düşer */
export const taxAssets = pgTable(
  "tax_assets",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    /** Bağlandığı anki fatura künyesi ("XND Teknoloji · 13.07.2026 · 338.169,58"); fatura silinince uyarı ve aday arama için */
    invoiceLabel: text("invoice_label"),
    /** YYYY-MM-DD */
    acquiredOn: text("acquired_on").notNull(),
    /** KDV hariç */
    cost: doublePrecision("cost").notNull(),
    kind: text("kind", { enum: ["demirbas", "ozel_maliyet", "diger"] }).notNull().default("demirbas"),
    method: text("method", { enum: ["amortisman", "dogrudan_gider"] }).notNull().default("amortisman"),
    /** Boş = girilmedi (amortisman 0) */
    lifeYears: integer("life_years"),
    note: text("note"),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("tax_assets_invoice_idx").on(t.invoiceId),
    check("tax_assets_cost_pos", sql`${t.cost} > 0`),
    check("tax_assets_life_range", sql`${t.lifeYears} is null or ${t.lifeYears} between 1 and 50`),
  ],
);

/** Muhasebecinin beyanname / tahakkuk rakamları: dönem başına bir kayıt; tahminin yerine geçer, matrahı varsa sonraki tahminin çapasıdır */
export const taxFilings = pgTable(
  "tax_filings",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", { enum: ["gecici", "kv", "mphb", "kdv_matrah"] }).notNull(),
    /** "2026-Q3" | "2026" | "2026-09" */
    period: text("period").notNull(),
    /** Ödenecek vergi; kdv_matrah'ta 0 (KDV ödemesi nakit planında) */
    payable: doublePrecision("payable").notNull(),
    /** Beyanname damgası */
    stamp: doublePrecision("stamp").notNull().default(0),
    /** Türüne göre değerler (eski Vergi bölümünün hesapları) */
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    note: text("note"),
    enteredBy: integer("entered_by").references(() => users.id, { onDelete: "set null" }),
    enteredByName: text("entered_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("tax_filings_kind_period_uq").on(t.kind, t.period)],
);

/** Panelin bilemediği gelir ve gider: kafe dışı, indirilemeyen gider, indirim (ay başına çok kayıt) */
export const taxAdjustments = pgTable(
  "tax_adjustments",
  {
    id: serial("id").primaryKey(),
    /** YYYY-MM (çeyrekse çeyreğin son ayı) */
    month: text("month").notNull(),
    span: text("span", { enum: ["ay", "ceyrek"] }).notNull().default("ay"),
    kind: text("kind", {
      enum: ["gelir_kafe_disi", "gelir_diger", "gider_kafe_disi", "gider_belgeli", "kkeg", "indirim"],
    }).notNull(),
    amount: doublePrecision("amount").notNull(),
    label: text("label").notNull(),
    note: text("note"),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("tax_adjustments_month_idx").on(t.month),
    check("tax_adjustments_amount_pos", sql`${t.amount} > 0`),
    check("tax_adjustments_span_kind", sql`${t.span} = 'ay' or ${t.kind} in ('gelir_kafe_disi', 'gider_kafe_disi')`),
  ],
);

// ---------------------------------------------------------------- Vardiya planı
/**
 * Vardiya planı (docs/VARDIYA.md): şube, gün ve kişi başına tek satır. Kişi panel kullanıcısıysa `userId` dolu ve
 * `personRef` "u:<id>"; hesabı olmayan çalışan yalnız adıyla yazılır (`personRef` "n:<küçük harfli ad>"). `kind` "work":
 * `startMin`–`endMin` günün başından dakika (gece yarısını geçen vardiyada `endMin` 1440'tan büyük, en çok 1800 =
 * ertesi gün 06:00); "off": izin (saat yok). Satır yoksa o gün için kişi planlanmamıştır. Karaoke personel e-postaları
 * (src/server/karaoke/staff-mail.ts) o gün çalışanları buradan okur.
 */
export const shifts = pgTable(
  "shifts",
  {
    id: serial("id").primaryKey(),
    branchId: branchId(),
    /** Vardiyanın başladığı gün (Türkiye), YYYY-MM-DD */
    date: text("date").notNull(),
    /** Kişinin anahtarı: "u:<kullanıcı kimliği>" ya da "n:<ad>" */
    personRef: text("person_ref").notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Planda ve PDF'te görünen ad (kullanıcıda kaydedildiği andaki adı) */
    personName: text("person_name").notNull(),
    kind: text("kind", { enum: ["work", "off"] }).notNull().default("work"),
    startMin: integer("start_min"),
    endMin: integer("end_min"),
    /** Kısa not: görev ya da yer (ör. "kasa", "bar") */
    note: text("note"),
    updatedByName: text("updated_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("shifts_branch_date_person_uq").on(t.branchId, t.date, t.personRef),
    index("shifts_date_idx").on(t.date),
    check("shifts_time_ck", sql`(${t.kind} = 'off' and ${t.startMin} is null and ${t.endMin} is null) or (${t.kind} = 'work' and ${t.startMin} >= 0 and ${t.startMin} < 1440 and ${t.endMin} > ${t.startMin} and ${t.endMin} <= 1800)`),
  ],
);

// ---------------------------------------------------------------- Şube başına ayarlar
/**
 * Şube başına ayarlar (docs/SUBE.md › Şube başına ayarlar; gruplar src/lib/branch-settings/groups.ts): şube başına
 * grup başına bir satır. `same_as` doluysa şube kendi değerini tutmaz (`value` boş, `secrets` yok), bağlandığı şubenin
 * değerini kullanır ("Tuzla ile aynı"). Bağ tek adımlıdır: hedef başka şubeye bağlı olamaz (sunucu denetler,
 * src/server/branch-settings.ts). Satırı olmayan şube eski genel kayıttan (integration_state) ya da varsayılandan okur;
 * "aynı" sunulan grupta varsayılan şube dışındaki şube örtük olarak varsayılan şubeye bağlıdır. Şifreli alanlar
 * `secrets`'ta (alan → secret-box mühürü); yedeğe girmez (src/lib/backup/format.ts).
 */
export const branchSettings = pgTable(
  "branch_settings",
  {
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    /** Grup kimliği ("kasa.rapor", "kasa.calisan") */
    grp: text("grp").notNull(),
    /** Grubun şifresiz alanları; bağlı satırda boş */
    value: jsonb("value").notNull().default({}),
    /** Şifreli alanlar (alan → mühür); yedeğe girmez, bağlı satırda boş */
    secrets: jsonb("secrets"),
    /** Değerin okunduğu şube ("diğer şubeyle aynı"); bağlı şubeler varken o şube kapatılamaz, silinemez */
    sameAs: text("same_as").references(() => branches.id, { onDelete: "restrict" }),
    updatedBy: text("updated_by"),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.branchId, t.grp] }),
    index("branch_settings_same_as_idx").on(t.sameAs),
    check("branch_settings_not_self_ck", sql`${t.sameAs} is null or ${t.sameAs} <> ${t.branchId}`),
    check("branch_settings_linked_empty_ck", sql`${t.sameAs} is null or (${t.value} = '{}'::jsonb and ${t.secrets} is null)`),
  ],
);

// ---------------------------------------------------------------- Mutabakat (banka ve tedarikçi ekstresi)
/**
 * Yüklenen ekstre (docs/MUTABAKAT.md): banka hesabının ya da tedarikçinin cari ekstresi. DOSYA SAKLANMAZ (KVKK, veri
 * en azı): yalnız okunan satırlar recon_lines'ta durur ve `expires_on`'dan sonra günlük işte silinir (yüklendiği gün +
 * 90; src/lib/mutabakat/match.ts KEEP_DAYS). Panel kaydına hiçbir şey yazılmaz: mutabakat bir karşılaştırmadır.
 */
export const reconStatements = pgTable(
  "recon_statements",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", { enum: ["banka", "tedarikci"] }).notNull(),
    /** Banka: yöneticinin yazdığı hesap adı ("Garanti TL"); tedarikçi: tedarikçinin yükleme anındaki adı */
    account: text("account").notNull(),
    /** Tedarikçi ekstresinin kartı (kartsız tedarikçide boş; o zaman `supplierNames`'ten bulunur) */
    supplierCardId: integer("supplier_card_id").references(() => suppliers.id, { onDelete: "set null" }),
    /** Tedarikçinin ad anahtarları (faturalardaki adlar, kartın adları): kartsız tedarikçiyi bulmak için */
    supplierNames: jsonb("supplier_names").$type<string[]>().notNull().default([]),
    /** Yüklenen dosyanın adı (yalnız ekranda; içeriği saklanmaz) */
    fileName: text("file_name"),
    /** Ekstrenin ilk ve son hareket günü (YYYY-MM-DD) */
    periodFrom: text("period_from").notNull(),
    periodTo: text("period_to").notNull(),
    /** Yazılan satır sayısı; dosyada olup önceki yüklemede yazılmış (aynı) satırlar `duplicates`'ta */
    lineCount: integer("line_count").notNull().default(0),
    duplicates: integer("duplicates").notNull().default(0),
    /** Yüklendiği gün (Türkiye) ve satırların saklandığı son gün (ertesi gün silinir) */
    uploadedOn: text("uploaded_on").notNull(),
    expiresOn: text("expires_on").notNull(),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("recon_statements_expires_idx").on(t.expiresOn),
    check("recon_statements_period_ck", sql`${t.periodFrom} <= ${t.periodTo}`),
    check("recon_statements_supplier_ck", sql`${t.kind} = 'tedarikci' or (${t.supplierCardId} is null and ${t.supplierNames} = '[]'::jsonb)`),
  ],
);

/**
 * Ekstrenin satırı ve yöneticinin kararı. Eşleşme okuma anında hesaplanır (saklanmaz); yalnız karar durur: `elle`
 * (bu kayıtla eşleşir: `match_kind` + `match_id`), `yoksay`, `ayir` (kendiliğinden eşleşmez), `pos` (POS hakedişi say).
 * Tutar işaretlidir: banka + giren / − çıkan; tedarikçi + fatura / − ödeme. Açıklamadaki IBAN, kart ve uzun numaralar
 * yazılmadan örtülür (src/lib/mutabakat/parse.ts maskSensitive). `scope` + `fingerprint`: aynı hesabın aynı hareketi
 * ikinci yüklemede yeniden yazılmaz.
 */
export const reconLines = pgTable(
  "recon_lines",
  {
    id: serial("id").primaryKey(),
    statementId: integer("statement_id")
      .notNull()
      .references(() => reconStatements.id, { onDelete: "cascade" }),
    /** Hesabın kimliği: "banka:<hesap adı>" ya da "tedarikci:<kart ya da ad>" */
    scope: text("scope").notNull(),
    fingerprint: text("fingerprint").notNull(),
    /** Dosyadaki satır (1'den) */
    rowNo: integer("row_no").notNull(),
    date: text("date").notNull(),
    description: text("description").notNull().default(""),
    amount: doublePrecision("amount").notNull(),
    balance: doublePrecision("balance"),
    ref: text("ref"),
    decision: text("decision", { enum: ["elle", "yoksay", "ayir", "pos"] }),
    matchKind: text("match_kind", { enum: ["harcama", "odeme", "fatura-odeme", "teslim", "fatura"] }),
    matchId: integer("match_id"),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    index("recon_lines_statement_idx").on(t.statementId, t.date),
    uniqueIndex("recon_lines_fingerprint_uq").on(t.scope, t.fingerprint),
    check("recon_lines_amount_ck", sql`${t.amount} <> 0`),
    check("recon_lines_match_ck", sql`(${t.decision} is not distinct from 'elle') = (${t.matchKind} is not null and ${t.matchId} is not null)`),
  ],
);
