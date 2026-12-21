import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Yalnız tip (derlemede silinir): drizzle-kit'in okuduğu şemaya uygulama kodu girmez
import type { CashRevisionData } from "../../../lib/cash-report";
import type { InvoiceReading } from "../../../lib/invoice-reading";
import type { OkcVatLine } from "../../../lib/okc-z";

import { authorText, branchId, createdAt, updatedAt, users } from "./temel";
import { ingredients, invoices, products } from "./urun-satis-fatura";

// ---------------------------------------------------------------- Gün sonu kasa raporu
/**
 * Personelin her akşam ModPOS'un Z raporuna ve kasaya bakıp girdiği gün sonu raporu (iş günü başına bir satır; yeniden
 * gönderilince güncellenir, revision artar). Tutarlar TL. Olması gereken nakit = açılış + nakit satış + gün içinde
 * giren − gün içinde çıkan; kasa farkı = sayılan − olması gereken (eksi: eksik, artı: fazla). Hesap
 * src/lib/cash-report.ts'te; farkı liste ve özet için ayrıca saklanır. Ayrıntı: docs/KASA-RAPORU.md.
 */
export const cashReports = pgTable(
  "cash_reports",
  {
    id: serial("id").primaryKey(),
    /** İş günü (YYYY-MM-DD, Türkiye); gece yarısından sonra kapanan gün bir önceki güne yazılır */
    date: text("date").notNull(),
    branchId: branchId(),
    zNo: text("z_no"),
    receipts: integer("receipts"),
    /** Z raporundaki toplam satış ve ödeme türleri */
    zTotal: doublePrecision("z_total").notNull().default(0),
    cash: doublePrecision("cash").notNull().default(0),
    card: doublePrecision("card").notNull().default(0),
    mealCard: doublePrecision("meal_card").notNull().default(0),
    online: doublePrecision("online").notNull().default(0),
    other: doublePrecision("other").notNull().default(0),
    /**
     * Mobil para (M-Pesa; şube özelliği `mobilpara`, yalnız Kenya): `other`'ın İÇİNDEKİ pay, toplamlara ayrıca girmez
     * (docs/KASA-RAPORU.md › Mobil para). Boş: yok (özelliği kapalı şubede hep boş; 0 boş yazılır). Rapor, e-posta ve ekran
     * "Mobil para" satırını ve Diğer'i (other − bu) ayrı yazar
     */
    mobileMoney: doublePrecision("mobile_money"),
    /** Kasa: açılış (dünden devir), gün içinde çıkan (harcama, teslim), akşam sayılan, sayımdan sonra teslim edilen */
    openingCash: doublePrecision("opening_cash").notNull().default(0),
    /**
     * Gün içinde kasaya giren: nakit satış dışında çekmeceye konan (bozuk para, nakit tahsilat, nakit bahşiş; AsilPOS'un
     * `cashIn`'i). Sonradan geldi: önceki raporlarda 0
     */
    cashIn: doublePrecision("cash_in").notNull().default(0),
    cashOut: doublePrecision("cash_out").notNull().default(0),
    cashOutNote: text("cash_out_note"),
    countedCash: doublePrecision("counted_cash").notNull().default(0),
    handedOver: doublePrecision("handed_over").notNull().default(0),
    /**
     * Sayımdan sonra teslim edileni alan ("Kime"; Teslim defteri, docs/KASA-RAPORU.md › Teslim defteri): yönetici
     * kullanıcının adı, "Banka" ya da elle yazılan ad (en çok 60). Teslim yoksa boş; alan gelmeden önceki raporlarda boş
     */
    handedTo: text("handed_to"),
    /** Teslimi alan yönetici hesabıysa kimliği (adı handedTo'da kalır, hesap silinse de okunur) */
    handedToUserId: integer("handed_to_user_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * Banka gün sonu fişinin net toplamı (yazarkasa Z'sinin kart satırı değil); yazarkasa kartı yoksa ModPOS'taki kartla
     * karşılaştırılır. Yazarkasa bölümünden (dalga 13) önceki raporlarda tek kart kanıtı: o günlerde Z'nin kart satırını
     * da tutabilir, anlam iddia edilmez
     */
    bankPos: doublePrecision("bank_pos"),
    /**
     * Yazarkasanın (banka POS, yeni nesil ÖKC) mali Z raporu (docs/planlar/okc-z.md §6.1); bölüm isteğe bağlı, eski
     * raporlarda hepsi boş. Z no metindir (baştaki sıfırlar korunur); tutarlar KDV dahil
     */
    okcZNo: text("okc_z_no"),
    okcReceipts: integer("okc_receipts"),
    okcTotal: doublePrecision("okc_total"),
    okcVatTotal: doublePrecision("okc_vat_total"),
    /** Oran oran KDV dökümü {rate, total, vat}[]: sıfır gruplar yazılmaz, orana göre sıralı (src/lib/okc-z.ts normalizeVat) */
    okcVat: jsonb("okc_vat").$type<OkcVatLine[]>(),
    okcCash: doublePrecision("okc_cash"),
    /** K.KARTI / KREDİ satırı (altındaki banka satırları hariç) */
    okcCard: doublePrecision("okc_card"),
    okcMealCard: doublePrecision("okc_meal_card"),
    /** Diğer ve tanınmayan ödeme satırları */
    okcOther: doublePrecision("okc_other"),
    /**
     * Sunucu sütunları (formdan gelmez, personel yazmaz; yalnız yöneticinin DTO'sunda): rapora bağlı yazarkasa Z
     * fotoğrafının okumasından writeCashReport'ta yazılır. Kümülatif (KÜM. TOPLAM / KÜM. KDV) yalnız inandırıcıysa
     * saklanır; zincir son saklanan kümülatife bağlanır, yönetici temizleyebilir (src/lib/okc-z.ts okcCumulativeToStore)
     */
    okcCumTotal: doublePrecision("okc_cum_total"),
    okcCumVat: doublePrecision("okc_cum_vat"),
    /** Yazarkasa toplamı dışındaki tahsilatlar (faturalı satış, bilgi fişi…); 1 ₺'yi geçerse */
    okcOutside: doublePrecision("okc_outside"),
    /** Z raporundaki ödenmez / ikram tutarı (ciroya girmez; panelde kayıtlı ikramla karşılaştırılır) */
    offRevenue: doublePrecision("off_revenue"),
    /** Z raporundaki indirim toplamı (isteğe bağlı; girilmediyse null: ayın indirimine yalnız girilen günler gider) */
    discounts: doublePrecision("discounts"),
    note: text("note"),
    cashDiff: doublePrecision("cash_diff").notNull().default(0),
    submittedBy: integer("submitted_by").references(() => users.id, { onDelete: "set null" }),
    submittedByName: authorText("submitted_by_name").notNull(),
    /** Çekmeceyi sayan (formda seçilir, varsayılan gönderen) ve adı; eski raporlarda boş: gönderen saymış sayılır */
    countedBy: integer("counted_by").references(() => users.id, { onDelete: "set null" }),
    countedByName: text("counted_by_name"),
    revision: integer("revision").notNull().default(1),
    /** Son gönderimin e-postası: gitti, gitmedi (hata metniyle) ya da kapalı */
    emailStatus: text("email_status", { enum: ["sent", "failed", "off"] }),
    emailError: text("email_error"),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("cash_reports_date_uq").on(t.date, t.branchId)],
);

/**
 * Kasa raporunun önceki sürümleri: rapor yeniden gönderilince yerine yenisi gelen sürümün kopyası (yeniden gönderim
 * başına bir satır; kopya, rapor satırı kilitliyken aynı işlemde yazılır). Değişiklikler ardışık sürümler
 * karşılaştırılarak çıkarılır (src/lib/cash-report.ts revisionChanges); iş günü kapandıktan sonra kasa alanı değişen
 * düzeltme yöneticinin zilinde. Kopya jsonb: bütün formun arşivi, alanına göre sorgulanmaz, forma alan eklenince de
 * geçerli kalır. Rapor silinince geçmişi de gider (silme, değerleriyle işlem geçmişine yazılır).
 */
export const cashReportRevisions = pgTable(
  "cash_report_revisions",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id")
      .notNull()
      .references(() => cashReports.id, { onDelete: "cascade" }),
    /** Raporun iş günü (okuma kolaylığı) */
    date: text("date").notNull(),
    /** Yerine yenisi gelen sürümün numarası */
    revision: integer("revision").notNull(),
    /** O sürümün alanları, kasa farkı ve sayan */
    data: jsonb("data").$type<CashRevisionData>().notNull(),
    submittedBy: integer("submitted_by").references(() => users.id, { onDelete: "set null" }),
    submittedByName: authorText("submitted_by_name").notNull(),
    /** O sürümün gönderildiği an (raporun o andaki updated_at'i) */
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
    /** Yerine yenisinin geldiği an */
    createdAt: createdAt(),
  },
  (t) => [index("cash_report_revisions_report_idx").on(t.reportId)],
);

/**
 * Kör sayım (docs/KASA-RAPORU.md › Kör sayım; şube ayarı kasa.kor): personel çekmecedeki nakdi önce sayıp kilitler,
 * olması gereken ve kasa farkı ancak ondan sonra görünür. Sayım başına bir satır, yalnız eklenir: ilk satır kör sayımdır
 * (neden yok), sonrakiler değişikliktir (neden zorunlu) ve yöneticiye görünür. Günün geçerli sayımı en son satırdır;
 * personelin raporundaki sayılan nakit ona eşit olmak zorundadır (src/server/cash/blind-count.ts). Rapordan bağımsızdır:
 * rapor silinse de sayım geçmişi kalır.
 */
export const cashCounts = pgTable(
  "cash_counts",
  {
    id: serial("id").primaryKey(),
    branchId: branchId(),
    /** Kasanın iş günü (YYYY-MM-DD) */
    date: text("date").notNull(),
    /** Sayılan nakit (TL) */
    amount: doublePrecision("amount").notNull(),
    /** Değişikliğin nedeni; ilk (kör) sayımda boş */
    reason: text("reason"),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    userName: text("user_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("cash_counts_day_idx").on(t.date, t.branchId)],
);

/**
 * Raporla birlikte gönderilen Z raporu ve banka POS fişi fotoğrafları (kanıt). Yalnız eklenir: rapor yeniden
 * gönderilince eski fotoğraflar bağlı kalır; rapor silinince bağlar da silinir, fotoğraf 30 gün daha saklanır.
 */
export const cashReportPhotos = pgTable(
  "cash_report_photos",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id")
      .notNull()
      .references(() => cashReports.id, { onDelete: "cascade" }),
    photoId: integer("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["kasa-z", "kasa-pos", "kasa-okc"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("cash_report_photos_photo_uq").on(t.photoId), index("cash_report_photos_report_idx").on(t.reportId)],
);

/**
 * Gün içinde kasadan çıkan para, satır satır (market fişi, buz, tamirci; patrona ya da bankaya teslim). Rapor akşam
 * girilmeden önce de eklenir; akşamki raporun "Gün içinde kasadan çıkan" tutarı bunlardan dolar (rapor yine tek toplamı
 * saklar). Alışveriş satırı Aylık harcamalar'a da yazılabilir: o kayıt expense_entries.cash_out_id ile buna bağlanır.
 */
export const cashOuts = pgTable(
  "cash_outs",
  {
    id: serial("id").primaryKey(),
    branchId: branchId(),
    /** Kasanın iş günü (YYYY-MM-DD) */
    date: text("date").notNull(),
    kind: text("kind", { enum: ["harcama", "teslim"] }).notNull().default("harcama"),
    /** Kasadan çıkan tutar (> 0, KDV dahil) */
    amount: doublePrecision("amount").notNull(),
    /** Alışverişte yer (ör. Migros), teslimde kime */
    store: text("store"),
    /** Ne alındı (ör. süt, buz) */
    description: text("description"),
    receiptDate: text("receipt_date"),
    receiptNo: text("receipt_no"),
    /** Fişteki toplam KDV: yalnız bilgi */
    vat: doublePrecision("vat"),
    docType: text("doc_type", { enum: ["fis", "e_arsiv", "fatura", "yok"] }).notNull().default("yok"),
    photoId: integer("photo_id").references(() => photos.id, { onDelete: "set null" }),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: authorText("created_by_name").notNull(),
    /**
     * AsilPOS'un kasa hareketinin kimliği (ULID; Faz 3, docs/ASILPOS.md › Kasadan çıkanlar AsilPOS'tan): satır AsilPOS'tan
     * geldi ya da elle girilmiş eşi AsilPOS'a bağlandı. Tutar, tür ve gün AsilPOS'undur (src/lib/asilpos/cash-moves.ts
     * asilposCashOutChange); fotoğraf, yer, belge ve kategori panelden. Elle girilen satırda null. Ad değişikliği
     * (migration 0098): veritabanında eski adlı sütun da durur (ESKI_SUTUNLAR), tetikleyici ikisini eşit tutar; canlıdaki
     * eski sürüm onu yazar. Eski sütun ve benzersiz dizini temizlik PR'ında (A3) kalkar
     */
    asilposId: text("asilpos_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("cash_outs_date_idx").on(t.date), uniqueIndex("cash_outs_photo_uq").on(t.photoId), uniqueIndex("cash_outs_asilpos_uq").on(t.asilposId)],
);

// ---------------------------------------------------------------- Zayi ve ikram
/**
 * Personelin gün içinde girdiği zayi (atılan, dökülen, bozulan) ve ikram (ödenmez: müşteriye, personele, tadım)
 * kayıtları. Ya bir menü ürünü (adet; malzemesi reçeteden) ya da bir hammadde (sayım ya da kendi biriminde; factor ile
 * malzemenin kendi birimine) olur; ad kayıt anında saklanır (ürün sonra silinse de okunur). Tutarlılık ekranı bunları
 * satıştan ayrı tüketim olarak gösterir, kasa raporu günün özetini taşır. Ayrıntı: docs/ZAYI-IKRAM.md.
 */
export const wasteEntries = pgTable(
  "waste_entries",
  {
    id: serial("id").primaryKey(),
    /** İş günü (YYYY-MM-DD, Türkiye) */
    date: text("date").notNull(),
    branchId: branchId(),
    kind: text("kind", { enum: ["zayi", "ikram"] }).notNull(),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    ingredientId: integer("ingredient_id").references(() => ingredients.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    qty: doublePrecision("qty").notNull(),
    /** "adet" (ürün) ya da hammaddenin girildiği birim (KG, LT, ADET, DİLİM, gr, ml…) */
    unit: text("unit").notNull(),
    /** qty × factor = hammaddenin kendi birimi (KG → gr: 1000); ürün için 1 */
    factor: doublePrecision("factor").notNull().default(1),
    reason: text("reason"),
    note: text("note"),
    /**
     * Zayi formunun istemci anahtarı (her başarılı kayıttan sonra yenilenir): Enter'a ikinci basış ya da yanıtı yolda
     * kalan isteğin tekrarı ikinci kayıt açmaz, var olan döner (denetim UI-01). Onaylanan geç kayıtta boş
     */
    clientKey: text("client_key"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("waste_entries_date_idx").on(t.date), uniqueIndex("waste_entries_client_key_uq").on(t.clientKey)],
);

// ---------------------------------------------------------------- Mal siparişi ve hızlı sayım (kaldırıldı)
// Hızlı sayım ve mal siparişi 26 Eki 2026'da panelden kaldırıldı (sahibin isteği: "normal sayım olsun"; aylık Stok
// sayımı kalır). Üç tablo geçmiş için duruyor: migration yok, veri silinmez (Instant Rollback eski sürümü açabilsin).
// Hiçbir ekran ve iş bunları okumaz ya da yazmaz; jsonb kolonlarının eski biçimleri git geçmişinde
// (src/lib/reorder/types.ts, docs/MAL-SIPARISI.md).
/**
 * (Kaldırıldı, geçmiş için) Hızlı sayımda sayılan ve sipariş önerilen kalemler (10–15 kritik hammadde). Boş alanlar verilerden gelir: hedef
 * kullanımdan, tedarikçi son alınan Paraşüt faturasından, sipariş birimi ve adı o tedarikçinin son fatura kaleminden
 * (eskiden src/server/data/reorder.ts). Miktarlar malzemenin kendi biriminde (gr, ml, adet, dilim): sayım birimi sonradan
 * değişse de anlamı değişmez.
 */
export const reorderItems = pgTable("reorder_items", {
  ingredientId: integer("ingredient_id")
    .primaryKey()
    .references(() => ingredients.id, { onDelete: "cascade" }),
  /** Hedef stok (siparişle tamamlanacak miktar); boş = günlük kullanımdan önerilen */
  parBase: doublePrecision("par_base"),
  /** Teslim süresi (gün); boş = aynı tedarikçinin diğer kalemleri ya da genel ayar */
  leadDays: integer("lead_days"),
  /** Tercih edilen tedarikçinin adı (Tedarikçiler'deki gibi adla eşleşir); boş = son alınan */
  supplier: text("supplier"),
  /** Mesajda yazılacak ad (tedarikçinin ürün adı); boş = son fatura kalemi / paket açıklaması */
  orderName: text("order_name"),
  /** Sipariş birimi ("koli", "paket") ve 1 biriminin içeriği (kendi biriminde); boş = son faturadaki birim ve çarpan */
  orderUnit: text("order_unit"),
  orderUnitSize: doublePrecision("order_unit_size"),
  updatedBy: text("updated_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * (Kaldırıldı, geçmiş için) Haftalık hızlı sayım (ay sonu stok sayımından ayrı): kalem başına iş günü başına bir satır; aynı gün yeniden
 * kaydedilince güncellenir. Eldeki stok = en yeni hızlı sayım ya da ay sonu sayımı (hangisi yeniyse). Personel de yazar.
 */
export const quickCounts = pgTable(
  "quick_counts",
  {
    id: serial("id").primaryKey(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    /** İş günü (YYYY-MM-DD, Türkiye; 05:00'te döner) */
    day: text("day").notNull(),
    /** Sayım birimindeki miktar ve sayıldığı andaki çarpanı (KG/LT = 1000) */
    qty: doublePrecision("qty").notNull(),
    factor: doublePrecision("factor").notNull(),
    countedAt: timestamp("counted_at", { withTimezone: true }).notNull().defaultNow(),
    countedBy: integer("counted_by").references(() => users.id, { onDelete: "set null" }),
    countedByName: text("counted_by_name").notNull(),
  },
  (t) => [uniqueIndex("quick_counts_ingredient_day_uq").on(t.ingredientId, t.day), index("quick_counts_counted_idx").on(t.countedAt)],
);

/**
 * (Kaldırıldı, geçmiş için) Tedarikçiye gönderilen mal siparişi (WhatsApp ya da kopyalanan metin). Kalemler gönderim anının kopyası (jsonb):
 * hammadde sonradan değişse de siparişte ne istendiği okunur. Paraşüt faturası gelince eşitleme faturayı bağlar ve
 * kalem kalem karşılaştırır (delivery_check); fark yoksa sipariş kendiliğinden kapanır. Fiyatlar yalnız yöneticiye
 * gösterilir.
 */
export const supplierOrders = pgTable(
  "supplier_orders",
  {
    id: serial("id").primaryKey(),
    /** İstemcinin ürettiği istek kimliği (UUID): çift dokunuş ya da yeniden deneme ikinci sipariş açmaz */
    requestId: text("request_id").notNull(),
    /** Tedarikçinin adı (gönderim anında; Tedarikçiler'deki gibi adla, varsa vergi noyla eşleşir) */
    supplier: text("supplier").notNull(),
    /** Mesajın gittiği numara (E.164, cep); boş: kişi WhatsApp'ta seçildi ya da metin kopyalandı */
    phone: text("phone"),
    channel: text("channel", { enum: ["whatsapp", "kopya"] }).notNull(),
    /** Açılan (ya da kopyalanan) mesajın kendisi */
    message: text("message").notNull(),
    note: text("note"),
    /** Gönderim anının kalemleri (eski biçim: ReorderLine, git geçmişinde) */
    lines: jsonb("lines").$type<Record<string, unknown>[]>().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    sentBy: integer("sent_by").references(() => users.id, { onDelete: "set null" }),
    sentByName: text("sent_by_name").notNull(),
    /** Beklenen teslim günü (YYYY-MM-DD): gönderim günü + kalemlerin en uzun teslim süresi */
    expectedOn: text("expected_on").notNull(),
    status: text("status", { enum: ["open", "closed", "cancelled"] }).notNull().default("open"),
    /**
     * Mal geldi: elle "Geldi" (dokunuş anı; sayımın gününe kadar beklenen sipariş sayımdan sonra işaretlendiyse sayımın
     * hemen öncesi) ya da eşleşen faturanın günü; sayımdan sonra gelen sipariş listede "siparişte" sayılır
     */
    receivedAt: timestamp("received_at", { withTimezone: true }),
    receivedBy: integer("received_by").references(() => users.id, { onDelete: "set null" }),
    receivedByName: text("received_by_name"),
    /** Eşleşen Paraşüt / elle fatura; silinirse boşalır ve eşitleme yeniden arar */
    invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    /** Fatura elle seçildi ya da eşleşme elle kaldırıldı: eşitleme dokunmaz */
    manualMatch: boolean("manual_match").notNull().default(false),
    /** Faturayla karşılaştırmanın sonucu (eski biçim: DeliveryCheck, git geçmişinde) */
    deliveryCheck: jsonb("delivery_check").$type<Record<string, unknown>>(),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** Kapanış (iptal) anı; yeniden açılan siparişte son kapanış kalır: eşitleme onu kendiliğinden kapatmaz */
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedByName: text("closed_by_name"),
    closeNote: text("close_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("supplier_orders_request_uq").on(t.requestId),
    // Bir fatura en çok bir siparişe bağlanır
    uniqueIndex("supplier_orders_invoice_uq").on(t.invoiceId).where(sql`invoice_id is not null`),
    index("supplier_orders_status_idx").on(t.status, t.sentAt),
  ],
);

// ---------------------------------------------------------------- Fotoğraflar ve fotoğraftan okuma
/**
 * Panelde çekilen fotoğraflar (Z raporu, banka POS fişi, kasadan çıkan fiş; kontrol listeleri). Dosya özel Vercel
 * Blob deposunda (yerelde .data/photos) durur, burada yalnız anahtarı: dosya yalnız /api/foto/[id]'den, yetki
 * denetlenerek verilir; Blob adresi hiçbir yerde görünmez. Her yükleme bağlanmamış başlar ve 2 günde silinir; onu
 * kullanan kayıt keepPhoto ile bağlar (kasa 180, fiş 400 gün). Süresi dolanları sabah işi siler (docs/FOTOGRAF.md).
 */
export const photos = pgTable(
  "photos",
  {
    id: serial("id").primaryKey(),
    /** "kasa-z" | "kasa-pos" | "kasa-okc" | "fis" | "kontrol" (src/lib/photo-rules.ts; yeni tür migration istemez) */
    kind: text("kind", { enum: ["kasa-z", "kasa-pos", "kasa-okc", "fis", "kontrol"] }).notNull(),
    /** Depodaki yol, ör. "fis/2026/10/<uuid>.jpg" (rastgele, üzerine yazılmaz) */
    storageKey: text("storage_key").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    /** Yükleyenin adı (kullanıcı sonra silinse de okunur) */
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
    /** Bu andan sonra silinir; null: süresiz */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Bir kayda bağlandığı an (null: bağlanmamış; yalnız yükleyen ve yönetici görür) */
    linkedAt: timestamp("linked_at", { withTimezone: true }),
    /**
     * Belge taranarak yüklendiyse (docs/FOTOGRAF.md › Belge tarama) asıl fotoğrafın depodaki yolu: `storage_key`
     * taranmış hâldir (okunan ve gösterilen), bu küçültülmüş asıl hâl ("Orijinal" düğmesi, GET /api/foto/{id}?v=asil).
     * Tür uzantıdan; fotoğrafla birlikte silinir. Taranmadan yüklenen fotoğrafta boş
     */
    originalKey: text("original_key"),
    originalSize: integer("original_size"),
    /** Taramanın bilgisi (src/lib/photo-scan.ts ScanInfo: köşeler 0–1000, mod, yöntem, güven, çeyrek dönüş) */
    scan: jsonb("scan"),
  },
  (t) => [
    uniqueIndex("photos_storage_key_uq").on(t.storageKey),
    index("photos_expires_idx").on(t.expiresAt),
    index("photos_created_by_idx").on(t.createdBy, t.createdAt),
  ],
);

/**
 * Fotoğraftan okuma (Claude) çağrıları: maliyet günlüğü, günlük sınırın sayacı ve sunucuda saklanan okuma. `result`
 * doğrulanmış ham okumadır (yalnız başarılıda); ekrandaki "fotoğraftan farklı" karşılaştırması bundan yapılır, istemcinin
 * gönderdiği okumaya güvenilmez. Görüntü ve istem saklanmaz; hata metni en çok 300 karakter.
 */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * "kasa-z" | "kasa-pos" | "kasa-okc" | "fis" | "fatura" | "vardiya" (yazarak doldurma; okuma sınırına sayılmaz) |
     * "asistan" (panel asistanının sorusu, docs/ASISTAN.md; okuma sınırına sayılmaz, yönetici başına kendi sınırı var) |
     * "tarama" (belge taramada köşe ipucu, docs/FOTOGRAF.md › Belge tarama; okuma sınırına sayılmaz, kendi sınırı var) |
     * "kalem" (fatura kalemine yapay zekâ önerisi, docs/STOK-DEFTERI.md §6a; okuma sınırına sayılmaz, kendi sınırı var)
     */
    feature: text("feature").notNull(),
    /** İstenen model */
    model: text("model").notNull(),
    /** Yanıtı veren model (yedek model çalıştıysa farklı) */
    servedModel: text("served_model"),
    status: text("status", { enum: ["running", "ok", "refusal", "incomplete", "invalid", "error"] }).notNull(),
    /** src/server/ai/run.ts AiErrorCode */
    errorCode: text("error_code"),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    photoId: integer("photo_id").references(() => photos.id, { onDelete: "set null" }),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    /** Yedek model (server-side fallback) çalıştı */
    fallback: boolean("fallback").notNull().default(false),
    /** İstenen efor ("low" | "medium"); eforu açıkça seçilen okumalarda (yazarkasa Z'si) ve asistanda, ötekilerde boş */
    effort: text("effort"),
    ms: integer("ms"),
    stopReason: text("stop_reason"),
    requestId: text("request_id"),
    result: jsonb("result"),
    error: text("error"),
  },
  (t) => [index("ai_calls_at_idx").on(t.at), index("ai_calls_photo_idx").on(t.photoId)],
);

/**
 * Panel asistanının onay kartları (docs/ASISTAN-ISLEMLER.md): asistanın önerdiği her işlem burada bir plan olarak durur.
 * Sohbet yalnız planı yazar (önizleme: kartın metni ve önceki değerler); asıl eylem yalnız kartın Onayla düğmesinin
 * sunucu eyleminde çalışır. Onay tek kullanımlıktır: `pending` → `running` geçişi tek koşullu UPDATE'tir (sahibi,
 * süresi ve durumu birlikte denetlenir), ikinci dokunuş satır bulamaz ve hiçbir şey yazmaz. Kim, ne zaman, hangi kartı
 * onayladı: kaydın kendisi de denetim kaydıdır.
 *
 * Çok adımlı plan (AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17): planın kendisi bir satırdır (`tool` "cok_adimli_plan", tek
 * kart, tek onay, tek Geri al); her adımı ayrı bir satırdır, `plan_id` planın satırını, `step` sırasını (0'dan) taşır.
 * Adım satırı kendi başına onaylanamaz, vazgeçilemez, geri alınamaz (store.ts yalnız `plan_id` boş satırı tüketir).
 */
export const assistantOps = pgTable(
  "assistant_ops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Aracın adı (src/lib/assistant/op-specs.ts) */
    tool: text("tool").notNull(),
    /** Modelin girdisi, zod'dan geçmiş hâli (onayda aynı şemayla yeniden ayrıştırılır) */
    input: jsonb("input").notNull(),
    /** Kartın içeriği, sunucunun çözdüğü bağımsız değişkenler ve önizlemede okunan önceki değerler (bayatlık denetimi) */
    preview: jsonb("preview").notNull(),
    /** Yazımın şube kapsamı (şube kimliği ya da "hepsi"); şubesiz işte boş */
    branch: text("branch"),
    status: text("status", { enum: ["pending", "running", "done", "failed", "unknown", "cancelled", "expired", "undoing", "undone"] })
      .notNull()
      .default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Eylemin sonucu ya da hata metni (ekranda gösterilen) */
    result: jsonb("result"),
    /** Geri al için sunucuda saklanan anlık görüntü (yalnız katalogda geri alması tanımlı işlemlerde) */
    undo: jsonb("undo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp("done_at", { withTimezone: true }),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    /** Çok adımlı planın adımıysa planın satırı (yabancı anahtar yok: yedek tabloyu tek seferde yükler); tek kartta boş */
    planId: uuid("plan_id"),
    /** Adımın plandaki sırası (0'dan); tek kartta ve planın kendi satırında boş */
    step: integer("step"),
    /**
     * Kartı kalıcı izin açtıysa iznin satırı (AS1-8, `assistant_standing.id`; yabancı anahtar yok: yedek tabloyu tek
     * seferde yükler). Böyle kartın süresi ve Geri al'ı 24 saattir (sabah açılan kart gün içinde görülür); öteki kartlarda boş
     */
    standingId: integer("standing_id"),
  },
  (t) => [index("assistant_ops_user_idx").on(t.userId, t.createdAt), index("assistant_ops_plan_idx").on(t.planId, t.step)],
);

/**
 * Fatura okumaları (Claude Haiku 5.5; docs/FATURA-OKUMA.md): onay bekleyen fiyatın ya da bağlanacak ürünün faturasında
 * kalemin paket boyu ("1 Adet = 150 adet"). Fatura ve ürün başına bir satır; "Yeniden oku" üzerine yazar. Yalnız
 * doğrulanmış JSON sonuç saklanır, PDF ve istem saklanmaz. Fatura silinince okuması da silinir.
 */
export const invoiceReadings = pgTable(
  "invoice_readings",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    /** Faturadaki kalemin ürün anahtarı (parasut_bill_lines.product_key) */
    productKey: text("product_key").notNull(),
    /** running: okunuyor (yarıda kalan okuma 90 sn sonra yeniden okunabilir); ok; error: okunamadı (nedeni `error`) */
    status: text("status", { enum: ["running", "ok", "error"] }).notNull(),
    /** Doğrulanmış okuma (src/lib/invoice-reading.ts); yalnız başarılıda */
    result: jsonb("result").$type<InvoiceReading>(),
    /** Okunamadıysa ekrandaki metin (en çok 300 karakter) */
    error: text("error"),
    model: text("model"),
    aiCallId: integer("ai_call_id").references(() => aiCalls.id, { onDelete: "set null" }),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    /** Okumanın başladığı an */
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invoice_readings_invoice_product_uq").on(t.invoiceId, t.productKey)],
);
