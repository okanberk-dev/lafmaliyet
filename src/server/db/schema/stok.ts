import { sql } from "drizzle-orm";
import {
  bigint,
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
import type { SealInputs } from "../../../lib/stok-defteri/muhur";
import type { LedgerMoveKind, LedgerOpening, LedgerPeriodStatus } from "../../../lib/stok-defteri/turler";

import { authorText, branches, branchId, createdAt, updatedAt, users } from "./temel";
import { ingredients, invoices } from "./urun-satis-fatura";

// ---------------------------------------------------------------- Stok sayımı & tutarlılık
export const stockCounts = pgTable(
  "stock_counts",
  {
    id: serial("id").primaryKey(),
    month: text("month").notNull(),
    branchId: branchId(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    qty: doublePrecision("qty").notNull(),
    /** Sayıldığı andaki birim çarpanı (KG/LT = 1000, ADET/DİLİM = 1); sayım birimi sonradan değişse de eski değer korunur */
    factor: doublePrecision("factor"),
    countedBy: text("counted_by"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("stock_counts_month_ingredient_uq").on(t.month, t.branchId, t.ingredientId)],
);

/**
 * Sayımın "Listede olmayanlar"ı. Şube başına (docs/SUBE.md › Stok ve sayım; migration 0059): Tuzla'nın ve Marina'nın
 * ay sonu ek kalemleri ayrı listedir, "Tümü" ikisini toplar. Eski satırlar Tuzla'nın (21 Kasım denetimi #19/#24)
 */
export const stockExtras = pgTable("stock_extras", {
  id: serial("id").primaryKey(),
  month: text("month").notNull(),
  branchId: branchId(),
  name: text("name").notNull(),
  unit: text("unit").notNull().default("ADET"),
  qty: doublePrecision("qty").notNull().default(0),
  unitPrice: doublePrecision("unit_price").notNull().default(0),
});

/** Tutarlılık kontrolü için ay içinde faturayla alınan miktar (malzemenin kendi biriminde) */
export const purchaseQuantities = pgTable(
  "purchase_quantities",
  {
    id: serial("id").primaryKey(),
    month: text("month").notNull(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    qty: doublePrecision("qty").notNull(),
    note: text("note"),
  },
  (t) => [uniqueIndex("purchase_quantities_month_ingredient_uq").on(t.month, t.ingredientId)],
);

// ---------------------------------------------------------------- Tahmini stok (docs/STOK-TAHMINI.md)
/**
 * Kritik stok eşiği, şube ve malzeme başına (bugün yalnız Marina: tahmin AsilPOS'un şubesinindir). Miktar malzemenin
 * kendi biriminde (gr, ml, adet, dilim): sayım birimi sonradan değişse de anlamı değişmez; ekran sayım biriminde
 * yazdırır. Tahmini stok eşiğe eşit ya da altındaysa Tahmini stok listesi, Genel bakış ve Bugün uyarır. Satır yoksa
 * eşik yoktur, uyarı da yok. Stok sayımı, değerleme ve mal maliyeti bunu okumaz.
 */
export const stockThresholds = pgTable(
  "stock_thresholds",
  {
    branchId: branchId(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    qty: doublePrecision("qty").notNull(),
    updatedByName: text("updated_by_name"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.ingredientId] }), check("stock_thresholds_qty_ck", sql`${t.qty} >= 0`)],
);

// ---------------------------------------------------------------- Sürekli stok defteri (docs/STOK-DEFTERI.md, ST1)
/**
 * Defter dönemi (tasarım docs/planlar/surekli-stok.md §4.2): bir şubenin iki sayımı arasındaki zaman. İlk dönem şubenin
 * başlangıcıdır ve yöneticinin "Sürekli stoğu başlat"ıyla en son tam sayımdan açılır; daha eski bir dönem eklenemez
 * (eylem ve migration 0110'daki tetik), şube başına en çok bir açık dönem (kısmi benzersiz dizin). Açılış katmanları
 * (`opening_layers`) sayım kesinleşince yazılır (ST1-6); boşken her okunuşta sayımdan hesaplanır. Bu tablo hiçbir ayın
 * rakamına girmez: Gelir-gider, Stok sayımı tutarı ve kapalı aylar onu okumaz.
 */
export const stockLedgerPeriods = pgTable(
  "stock_ledger_periods",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Dönemi açan sayımın ayı (YYYY-MM) */
    openingCountMonth: text("opening_count_month").notNull(),
    /** Dönemin ilk iş günü (YYYY-MM-DD): sayım ayının ertesi ayının 1'i */
    startsOn: text("starts_on").notNull(),
    /** Dönemi kapatan sayımın ayı; boşsa kapanmadı */
    closingCountMonth: text("closing_count_month"),
    status: text("status").$type<LedgerPeriodStatus>().notNull().default("acik"),
    /** Kesinleşmiş açılış (ST1-6 yazar); boşsa sayımdan okunur */
    openingLayers: jsonb("opening_layers").$type<LedgerOpening>(),
    /** Mühürde kalem kalem özet (ST1-6) */
    summary: jsonb("summary"),
    /**
     * Mühür anının girdi fotoğrafı (ST1-6 dilim 6-3b; src/lib/stok-defteri/muhur.ts SealInputs): farksız yürüyüşün sonundaki
     * FIFO durumu ve kapatan sayımın değerleme girdileri. Yalnız mühürde (açık → mühürlü) yazılır, sonra değişmez (migration
     * 0122'nin tetiği); yeniden mühür bununla hesaplar. Bu sütundan önce mühürlenen dönemde boş: yeniden mühürlenemez
     */
    sealInputs: jsonb("seal_inputs").$type<SealInputs>(),
    sealedAt: timestamp("sealed_at", { withTimezone: true }),
    sealedBy: text("sealed_by"),
    /** Yönetici "Sürekli stoğu durdur" dedi (dönem okunur kalır) */
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    stoppedBy: text("stopped_by"),
    /**
     * Satırı ekleyen işlemin kimliği (migration 0123; tetik her eklemede `txid_current()` yazar, elle verilen değer geçmez,
     * sonra değişmez; 0123'ten önceki satırlarda 0). Geri yükleme istisnası buna dayanır: mühürlü döneme hareket ve yeniden
     * mühür kaydı yalnız dönem AYNI işlemde eklendiyse kuralsız yazılır
     */
    createdTxid: bigint("created_txid", { mode: "number" }).notNull().default(sql`txid_current()`),
    createdAt: createdAt(),
    createdBy: text("created_by"),
  },
  (t) => [
    uniqueIndex("stock_ledger_periods_branch_month_uq").on(t.branchId, t.openingCountMonth),
    uniqueIndex("stock_ledger_periods_open_uq").on(t.branchId).where(sql`${t.status} = 'acik'`),
    check("stock_ledger_periods_month_ck", sql`${t.openingCountMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("stock_ledger_periods_starts_ck", sql`${t.startsOn} ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$' and left(${t.startsOn}, 7) > ${t.openingCountMonth}`),
    check(
      "stock_ledger_periods_closing_ck",
      sql`${t.closingCountMonth} is null or (${t.closingCountMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and ${t.closingCountMonth} > ${t.openingCountMonth})`,
    ),
    check("stock_ledger_periods_status_ck", sql`${t.status} in ('acik','muhurlu','durduruldu')`),
  ],
);

/**
 * Mühürlü dönemin hareketleri (yalnız ekleme; ST1-6 yazar): gün + malzeme + tür + kaynak başına bir satır, miktar
 * malzemenin kendi biriminde ve işaretli, değer FIFO ile (KDV hariç, yuvarlanmaz). Açık dönemin hareketleri kaynak
 * tablolardan bellekte türetilir (K2); ekran ikisini aynı biçimde okur.
 */
export const stockLedgerMoves = pgTable(
  "stock_ledger_moves",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id")
      .notNull()
      .references(() => stockLedgerPeriods.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id),
    date: text("date").notNull(),
    kind: text("kind").$type<LedgerMoveKind>().notNull(),
    qty: doublePrecision("qty").notNull(),
    value: doublePrecision("value").notNull(),
    /** Kaynağın kimliği: fatura id, gün sonu günü + POS adı, zayi kaydı id, mal girişi id */
    ref: text("ref"),
    createdAt: createdAt(),
  },
  (t) => [
    index("stock_ledger_moves_period_idx").on(t.periodId, t.ingredientId, t.date),
    index("stock_ledger_moves_branch_idx").on(t.branchId, t.ingredientId, t.date),
    check("stock_ledger_moves_date_ck", sql`${t.date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    check(
      "stock_ledger_moves_kind_ck",
      sql`${t.kind} in ('baslangic','fatura','iade','giris','transfer_giris','transfer_cikis','satis','fire','online','zayi','ikram','iptal','duzeltme','sayim_farki')`,
    ),
  ],
);

/**
 * Yeniden mühür kaydı (ST1-6 dilim 6-3; docs/STOK-DEFTERI.md §10d): mühürlü dönemin kapanış sayımı sonradan düzeltilip
 * dönem yeniden mühürlendiğinde değişmeden önceki özet ve sonraki dönemin eski açılışı burada saklanır. Yalnız ekleme
 * (migration 0121'deki tetik güncellemeyi ve silmeyi reddeder). 6-3a tabloyu boş kurar; yazan 6-3b'dir.
 */
export const stockLedgerReseals = pgTable(
  "stock_ledger_reseals",
  {
    id: serial("id").primaryKey(),
    /** Yeniden mühürlenen dönem */
    periodId: integer("period_id")
      .notNull()
      .references(() => stockLedgerPeriods.id),
    /** Açılışı değişen sonraki dönem */
    nextPeriodId: integer("next_period_id")
      .notNull()
      .references(() => stockLedgerPeriods.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Kaçıncı mühür (ilki dönem satırındadır; buradakiler 2'den başlar) */
    sealNo: integer("seal_no").notNull(),
    /** Yeniden mühürden önceki özet */
    previousSummary: jsonb("previous_summary").notNull(),
    /** Sonraki dönemin yeniden mühürden önceki açılışı */
    previousNextOpening: jsonb("previous_next_opening").$type<LedgerOpening>().notNull(),
    /** Sayımı değişen kalem sayısı */
    changedItems: integer("changed_items").notNull().default(0),
    /**
     * Satırı yazan işlemin kimliği (migration 0122; tetik her eklemede `txid_current()` yazar): yeniden mühür geçişi
     * (`stok_defteri.yeniden_muhur`) yalnız AYNI işlemde bu döneme eklenmiş yeniden mühür satırıyla geçerlidir
     */
    createdTxid: bigint("created_txid", { mode: "number" }).notNull().default(sql`txid_current()`),
    createdAt: createdAt(),
    createdBy: text("created_by"),
  },
  (t) => [
    uniqueIndex("stock_ledger_reseals_period_no_uq").on(t.periodId, t.sealNo),
    index("stock_ledger_reseals_branch_idx").on(t.branchId),
    check("stock_ledger_reseals_no_ck", sql`${t.sealNo} >= 2`),
  ],
);

/**
 * Açılışa ekleme kaydı (docs/STOK-DEFTERI.md §10d "Açılışa eksik kalemleri ekle"): açık dönemin dondurulmuş açılışına, açılış
 * ayının sayımına sonradan eklenip sayılan kalemler eklendiğinde eklemeden önceki açılış, eklenen malzemeler, değer ve kişi.
 * Yalnız ekleme (migration 0137'deki tetik güncellemeyi ve silmeyi reddeder). Dönemin açılışı yalnız AYNI işlemde yazılmış bir
 * kayıtla, yalnız satır ekleyerek değişir (aynı tetik)
 */
export const stockLedgerOpeningAdditions = pgTable(
  "stock_ledger_opening_additions",
  {
    id: serial("id").primaryKey(),
    /** Açılışına ekleme yapılan açık dönem */
    periodId: integer("period_id")
      .notNull()
      .references(() => stockLedgerPeriods.id),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Eklenen malzemeler */
    ingredientIds: integer("ingredient_ids").array().notNull(),
    /** Eklemeden önceki açılış (dönemin o anki açılışı) ve değeri */
    previousOpening: jsonb("previous_opening").$type<LedgerOpening>().notNull(),
    previousValue: doublePrecision("previous_value").notNull(),
    /** Eklemeden sonraki açılış değeri */
    newValue: doublePrecision("new_value").notNull(),
    /** Satırı yazan işlemin kimliği (tetik her eklemede `txid_current()` yazar; 0122/0123 düzeni) */
    createdTxid: bigint("created_txid", { mode: "number" }).notNull().default(sql`txid_current()`),
    createdAt: createdAt(),
    createdBy: text("created_by"),
  },
  (t) => [
    index("stock_ledger_opening_additions_period_idx").on(t.periodId),
    index("stock_ledger_opening_additions_branch_idx").on(t.branchId),
    check("stock_ledger_opening_additions_items_ck", sql`cardinality(${t.ingredientIds}) > 0`),
  ],
);

/**
 * Elle stok hareketi (ST1-4; tasarım docs/planlar/surekli-stok.md §4.2, §9): faturasız şubenin **mal girişi** ve yöneticinin
 * **düzeltmesi**. Miktar malzemenin kendi biriminde (`qty`), girildiği birim ve çarpan korunur (`entered_qty`, `entered_unit`,
 * `factor`; zayi kaydıyla aynı). Tutar isteğe bağlı, KDV hariç; yoksa son alış fiyatıyla "tahmini maliyet". Silinmez, iptal
 * edilir. `client_key` ikinci basışı ya da yolda kalan isteğin tekrarını tek kayıtta tutar. Transfer ve faturaya bağlama
 * (`kind` 'transfer', `transfer_key`, `invoice_id`) ST1-4b'de bu tabloya eklenir. Yeni tablo, yalnız ekleme: rakam üreten
 * hiçbir tabloya yazmaz; Gelir-gider mal maliyeti değişmez.
 */
export const stockEntries = pgTable(
  "stock_entries",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** İş günü (YYYY-MM-DD) */
    date: text("date").notNull(),
    /** `transfer` (ST1-4c): şubeler arası, çift satır (çıkan şube eksi, giren artı), ortak `transfer_key` */
    kind: text("kind").$type<"giris" | "duzeltme" | "transfer">().notNull(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id),
    /** İşaretli miktar, malzemenin kendi biriminde (gr, ml, adet, dilim); giriş artı, düzeltme ±, transfer çıkan eksi / giren artı */
    qty: doublePrecision("qty").notNull(),
    enteredQty: doublePrecision("entered_qty").notNull(),
    enteredUnit: text("entered_unit").notNull(),
    factor: doublePrecision("factor").notNull().default(1),
    /** Satırın tutarı, KDV hariç (isteğe bağlı; yalnız yönetici görür ve yazar) */
    amount: doublePrecision("amount"),
    supplier: text("supplier"),
    note: text("note"),
    source: text("source").$type<"panel" | "kasa" | "uzaktan" | "asistan">().notNull().default("panel"),
    clientKey: text("client_key"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by"),
    voidReason: text("void_reason"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
    /** Transferin iki satırını bağlar (ST1-4c; yalnız `transfer` satırında dolu) */
    transferKey: text("transfer_key"),
    /**
     * Mal girişinin bağlandığı elle girilmiş (kalemsiz) fatura (ST1-4c; tasarım §8.4): faturanın kalemleri sonradan gelirse
     * kalemler esas olur, bu giriş deftere girmez (çift sayım yok). Fatura silinirse bağ düşer
     */
    invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  },
  (t) => [
    index("stock_entries_branch_date_idx").on(t.branchId, t.date),
    uniqueIndex("stock_entries_client_key_uq").on(t.clientKey),
    index("stock_entries_transfer_key_idx").on(t.transferKey),
    index("stock_entries_invoice_idx").on(t.invoiceId),
    check("stock_entries_date_ck", sql`${t.date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    check("stock_entries_kind_ck", sql`${t.kind} in ('giris','duzeltme','transfer')`),
    check("stock_entries_transfer_ck", sql`(${t.kind} = 'transfer') = (${t.transferKey} is not null)`),
    check("stock_entries_invoice_ck", sql`${t.invoiceId} is null or ${t.kind} = 'giris'`),
    check("stock_entries_qty_ck", sql`${t.qty} <> 0 and (${t.kind} <> 'giris' or ${t.qty} > 0)`),
    check("stock_entries_amount_ck", sql`${t.amount} is null or ${t.amount} >= 0`),
    check("stock_entries_source_ck", sql`${t.source} in ('panel','kasa','uzaktan','asistan')`),
  ],
);

/**
 * Faturanın "Stoğa ekle" kabulü (ST1-5a; docs/STOK-DEFTERI.md › Faturayla stok girişi): şubenin "Faturayla stok girişi"
 * ayarı faturanın gününde kapalıyken fatura "Stoğa ekle bekliyor" durur; yönetici kabul edince fatura (şube için) kabul
 * gününden deftere girer. Yalnız ekleme: satır silinmez ya da değişmez (bir faturanın kabulü geri alınmaz, defter
 * düzeltmeyle yürür). Kaynak tablolara (faturalar, kalemler) hiçbir şey yazılmaz; defter kabul edilmiş faturayı açık gibi
 * okur. Fatura şube değiştirirse kabul eski şubede kalır, yeni şube için ayrıca kabul gerekir.
 */
export const stockInvoiceAccepts = pgTable(
  "stock_invoice_accepts",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Kabul günü (iş günü, YYYY-MM-DD): kalemler bu günden (fatura daha yeniyse kendi gününden) deftere girer */
    acceptedOn: text("accepted_on").notNull(),
    acceptedBy: text("accepted_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("stock_invoice_accepts_invoice_branch_uq").on(t.invoiceId, t.branchId),
    index("stock_invoice_accepts_branch_idx").on(t.branchId, t.acceptedOn),
    check("stock_invoice_accepts_day_ck", sql`${t.acceptedOn} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  ],
);

/**
 * "Kalan kalemleri 0 say" kaydı (ST1-5a): eksik bir sayımda yönetici boş kalan kalemleri sıfır saydığında hangi malzemelerin
 * sıfırlandığı ve ne zaman yazıldığı. Geri alma yalnız bu malzemelerin HÂLÂ o anki sıfır kaydını (sonradan dokunulmamış)
 * boşa döndürür; dokunulmuş satıra ve sürekli stok o sayımdan açıldıktan sonra hiçbir şeye dokunmaz. Sayım satırları
 * kendi tablosunda (`stock_counts`) yazılır; bu tablo yalnız izdir (geri alınınca `undone_at` dolar).
 */
export const stockCountZeroFills = pgTable(
  "stock_count_zero_fills",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    /** Sayımın ayı (YYYY-MM) */
    month: text("month").notNull(),
    /** Sıfır sayılan malzemeler */
    ingredientIds: jsonb("ingredient_ids").$type<number[]>().notNull(),
    /** Sıfırların yazıldığı an: geri alma yalnız bu andan sonra değişmemiş satırlara dokunur */
    filledAt: timestamp("filled_at", { withTimezone: true }).notNull().defaultNow(),
    filledBy: text("filled_by"),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneBy: text("undone_by"),
  },
  (t) => [index("stock_count_zero_fills_branch_idx").on(t.branchId, t.month), check("stock_count_zero_fills_month_ck", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)],
);

/**
 * Fatura kalemine yapay zekâ önerisi (ST1-AI; src/lib/invoice-line-ai.ts, src/server/invoice-line-ai.ts): Paraşüt ürünü
 * başına EN ÇOK BİR satır. Satır varken aynı kalem yeniden sorulmaz (yeniden ücretlendirilmez). Yalnız öneriyi tutar:
 * bağlantı, fiyat ve stok burada değil, yönetici "Uygula"ya basınca var olan bağlama eylemiyle yazılır. "running":
 * soruluyor (iki sekme aynı kalemi aynı anda sormasın; çöküp kalan satır 2 dakika sonra yeniden alınabilir); "ok":
 * öneri var; "ret": model reddetti; "gecersiz": yanıt şemaya uymadı (ikisi de ücretlendi, yeniden sorulmaz). İstem ve
 * yanıtın metni yazılmaz; yalnız doğrulanmış öneri (result) ve maliyet. "Yok say" `dismissed_at`'i doldurur.
 */
export const invoiceLineSuggestions = pgTable(
  "invoice_line_suggestions",
  {
    id: serial("id").primaryKey(),
    productKey: text("product_key").notNull(),
    status: text("status", { enum: ["running", "ok", "ret", "gecersiz"] }).notNull(),
    /** Doğrulanmış öneri (LineSuggestion); "running", "ret" ve "gecersiz"de boş */
    result: jsonb("result"),
    /** Sorulan modeller, sırayla */
    models: jsonb("models").$type<string[]>().notNull().default([]),
    /** ai_calls satırları (maliyet orada) */
    callIds: jsonb("call_ids").$type<number[]>().notNull().default([]),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    promptVersion: integer("prompt_version").notNull().default(1),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("invoice_line_suggestions_product_uq").on(t.productKey)],
);

export const findings = pgTable(
  "findings",
  {
    id: serial("id").primaryKey(),
    section: text("section").notNull(),
    title: text("title").notNull(),
    detail: text("detail"),
    resolved: boolean("resolved").notNull().default(false),
    /** Bulgu ekle penceresinin istemci anahtarı: kısayolun ikinci basışı ikinci bulgu açmaz (denetim UI-03) */
    clientKey: text("client_key"),
    createdAt: createdAt(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("findings_client_key_uq").on(t.clientKey)],
);

/** Kim, ne zaman, neyi değiştirdi */
export const activityLog = pgTable(
  "activity_log",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userName: authorText("user_name"),
    /**
     * İşlemi yapan hesap (eski kayıtlarda ve "Sistem"de boş). Ad serbest metindir ve kişi kendi adını değiştirebilir:
     * İşlem geçmişi hesabın e-postasını da gösterir, başkasının adını alan kayıt sahibini taklit edemez
     */
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    detail: text("detail"),
    /**
     * Kaydın aracı: "asistan" = kullanıcı panel asistanının onay kartında Onayla'ya bastı (docs/ASISTAN-ISLEMLER.md
     * › İşlem geçmişi); boş = kişi ekrandan kendisi yaptı. İşlem geçmişi "… (asistan aracılığıyla)" diye gösterir
     */
    via: text("via"),
    /**
     * Kaydın şubesi (şube ayrımı, migration 0101): yazımın şubesi (formun şubesi ya da seçili şube); boş: "Tümü"de,
     * sistemin ve işletme geneli kayıtlar ile 0101'den önceki kayıtlar. İşlem geçmişi (son 60 kayıt ve "Daha eski
     * kayıtlar", docs/AYARLAR.md § 11) tek şube seçiliyken yalnız o şubenin kayıtlarını gösterir, şubesizler "Tümü"de;
     * zilin bilgi satırları o şubenin ve şubesiz kayıtları. Şube silinirse boşalır (kayıt şubeyi silmeye engel değil)
     */
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
  },
  (t) => [index("activity_log_at_idx").on(t.at)],
);
