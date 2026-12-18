import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Yalnız tip (derlemede silinir): drizzle-kit'in okuduğu şemaya uygulama kodu girmez
import { INVOICE_SOURCES } from "../../../lib/import-labels";

import { branches, branchId, branchIdNullable, createdAt, updatedAt } from "./temel";

// ---------------------------------------------------------------- Hammaddeler
export const ingredients = pgTable("ingredients", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  category: text("category").notNull(),
  supplier: text("supplier"),
  packageDesc: text("package_desc"),
  packagePrice: doublePrecision("package_price").notNull().default(0),
  packageSize: doublePrecision("package_size").notNull().default(1),
  unit: text("unit", { enum: ["gr", "ml", "adet", "dilim"] }).notNull(),
  vatRate: doublePrecision("vat_rate").notNull().default(0.01),
  note: text("note"),
  isEstimate: boolean("is_estimate").notNull().default(false),
  priceSource: text("price_source", { enum: ["manual", "water"] }).notNull().default("manual"),
  countUnit: text("count_unit", { enum: ["KG", "LT", "ADET", "DİLİM"] }),
  countGroup: text("count_group"),
  /**
   * Sayım listesine girdiği ay (YYYY-MM): sayımda "Listeye ekle" ve sayim_yeni_kalemler migration'ı yazar. Daha önceki
   * aylarda, o ay sayılmadıysa listede çıkmaz (sayımı bitmiş ay "kalem kaldı" demesin). Boşsa her ayda.
   */
  countFrom: text("count_from"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  updatedAt: updatedAt(),
});

/** Hammadde fiyat geçmişi (her fiyat değişikliğinde bir satır) */
export const ingredientPrices = pgTable(
  "ingredient_prices",
  {
    id: serial("id").primaryKey(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    packagePrice: doublePrecision("package_price").notNull(),
    packageSize: doublePrecision("package_size").notNull(),
    note: text("note"),
    changedBy: text("changed_by"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ingredient_prices_ingredient_idx").on(t.ingredientId)],
);

// ---------------------------------------------------------------- Ürünler & reçeteler
export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    size: text("size", { enum: ["M", "L", "Tek"] }).notNull(),
    price: doublePrecision("price").notNull().default(0),
    fireOverride: doublePrecision("fire_override"),
    note: text("note"),
    active: boolean("active").notNull().default(true),
    showOnMenu: boolean("show_on_menu").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * laffogato.net menüsündeki kalemin kimliği (mnu-0011); bağlı değilse boş. Bağlı üründe satış fiyatı ve menü
     * durumunun doğru kaynağı sitedir: panel değişikliği önce siteye yazar, sitedeki değişiklik çekilir.
     * Ayrıntı: docs/SITE-MENU.md.
     */
    siteMenuId: text("site_menu_id"),
    /** Bu satır sitedeki hangi fiyat: M = priceMinor (tek boyda tek fiyat), L = priceMinorL */
    siteMenuSlot: text("site_menu_slot", { enum: ["M", "L"] }),
    /**
     * ESKİ: kasada duran eski fiyat ve kasanın geri kaldığı an, şubeler öncesi tek kasa. 24 Kasım 2026'dan beri kasanın
     * durumu şube başına `pos_stale`'de (göç 0079 bu değerleri oraya kopyaladı); bu iki sütun ne okunur ne yazılır, bir
     * sürüm geri dönüş güvenliği için durur, sonraki göçle kalkar (tests/fiyatlar.test.ts kaynakta arar).
     */
    posStalePrice: doublePrecision("pos_stale_price"),
    posStaleSince: timestamp("pos_stale_since", { withTimezone: true }),
    /**
     * Satırın satış kalemi (`sale_items`; kasa menüsü tasarımı §2.2, migration 0105): kasada ve müşteri yüzünde tek ürün
     * olan şeyin bu boyu. Bir kalemin en çok iki satırı olur (M ya da Tek satırı ve L satırı). Taban fiyat, reçete ve
     * maliyet bu satırda kalır. Yeni satır kalemiyle doğar ve bağ değişince kalemi eşitlenir
     * (src/server/menu/sale-items.ts › syncSaleItems). Boş olabilir: zorunlu yapan daraltma ayrı ve geç bir göçtür
     */
    saleItemId: integer("sale_item_id").references(() => saleItems.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_sale_item_idx").on(t.saleItemId),
    uniqueIndex("products_name_size_uq").on(t.name, t.size),
    // Bir site kaleminin bir fiyatına en çok bir panel satırı bağlanır (boş olanlar birbirini engellemez)
    uniqueIndex("products_site_menu_uq").on(t.siteMenuId, t.siteMenuSlot),
    check("products_site_menu_slot_ck", sql`${t.siteMenuSlot} is null or ${t.siteMenuSlot} in ('M', 'L')`),
    check("products_site_menu_pair_ck", sql`(${t.siteMenuId} is null) = (${t.siteMenuSlot} is null)`),
  ],
);

/**
 * Satış kalemi (docs/planlar/kasa-menu-panelden.md §2.2; migration 0105): kasada ve müşteri yüzünde tek ürün (M ve L
 * birlikte). `id` kasaya giden kalıcı kimliktir, bir daha verilmez (kalem silinmez, `archived_at` alır). Boyların
 * satırları `products.sale_item_id` ile bağlanır. Saf kurallar src/lib/menu/sale-items.ts'te, okuma ve kalemin
 * eşitlenmesi src/server/menu/sale-items.ts'te. Kasanın menü ucu okur (GET /api/panel/pos/menu, docs/ASILPOS.md)
 */
export const saleItems = pgTable(
  "sale_items",
  {
    id: serial("id").primaryKey(),
    /** Kasada görünen ad: siteye bağlı kalemde sitedeki ad, değilse panelin adı */
    name: text("name").notNull(),
    /** Panelin kategorisi (bağlı olmayan kalemin kasadaki kategorisi); kategori silinirse boşalır */
    categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** KDV yüzdesi (0, 1, 10, 20). Boş: bağlı kalemde sitenin oranı, değilse 10 */
    kdvRate: integer("kdv_rate"),
    /** Hizmet (karaoke saati): reçetesiz, kasada `isService` */
    isService: boolean("is_service").notNull().default(false),
    /** Görsel deposundaki nesnenin adı (tasarım §6.3); gizli değer değil */
    imageKey: text("image_key"),
    /**
     * Panelde elle verilen görselin herkese açık https adresi (Ürünler › ürün › Menüde › Kasadaki görsel). Boşsa bağlı
     * kalemde laffogato.net'teki görsel kasaya gider (sitenin son listesinin kopyasından; src/lib/menu/urun-gorseli.ts).
     * Sitenin çekmesi bu alana hiç yazmaz: elle konan görsel ezilmez
     */
    imageUrl: text("image_url"),
    /** laffogato.net kalemi (mnu-0123); `products.site_menu_id` ile aynı tutulur */
    siteMenuId: text("site_menu_id"),
    /** Nereden açıldı: panel, site, uzaktan, kasa */
    origin: text("origin", { enum: ["panel", "site", "uzaktan", "kasa"] }).notNull(),
    /** Kasadan geldiyse `<şube>:<kasadaki ürün kimliği>` (çift kayıt önleme, tasarım §7) */
    originRef: text("origin_ref"),
    /** Uzaktan'ın ya da kasanın isteğinin kimliği (yeniden gönderim güvenliği) */
    requestId: text("request_id"),
    /** Kasaya giden alanlardan biri değişince artar (çakışma denetimi, tasarım §4.4; touchSaleItems) */
    rev: integer("rev").notNull().default(1),
    /**
     * Satırı kalmadı (kalem emekli; eşitleme ona satır taşımaz). Adı tasarımda "menüden kaldırıldı" idi; kodda emeklilik
     * anlamına oturdu, menüden kaldırma `menu_removed_at`'tedir
     */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /**
     * Menüden kaldırıldı, her şube (P10, M-C2; tasarım docs/planlar/kasa-menu-panelden.md §8.3): kasaya `onMenu: false`
     * gider, şube satırları ve fiyatları yerinde kalır ("Menüye geri koy" eski hâline döndürür). Bağlı kalemde sitenin
     * `archived`'ının aynası (önce sitede yazılır), bağsız kalemde panelin kendi kaydı. Boş: menüde
     */
    menuRemovedAt: timestamp("menu_removed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    updatedBy: text("updated_by"),
  },
  (t) => [
    uniqueIndex("sale_items_site_menu_uq").on(t.siteMenuId),
    uniqueIndex("sale_items_origin_ref_uq").on(t.originRef),
    uniqueIndex("sale_items_request_uq").on(t.requestId),
    check("sale_items_origin_ck", sql`${t.origin} in ('panel', 'site', 'uzaktan', 'kasa')`),
  ],
);

/**
 * Kalemin şubeleri (tasarım §2.2): satırı olmayan şubede kalem yoktur. `on_menu = false` şubenin menüsünden kaldırıldı
 * demektir (kalıcı; Tükendi değil); satır silinmez. Şube silinirse satırları da gider (durumdur, para kaydı değil)
 */
export const saleItemBranches = pgTable(
  "sale_item_branches",
  {
    saleItemId: integer("sale_item_id")
      .notNull()
      .references(() => saleItems.id, { onDelete: "cascade" }),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    onMenu: boolean("on_menu").notNull().default(true),
    /** Müşteri yüzünde de (uygulama, masa QR'ı; Tuzla'da web). Yalnız `site` özelliği açık şubede anlamlı */
    customerMenu: boolean("customer_menu").notNull().default(false),
    /** Şubedeki sıra (kasada yalnız ürün ilk gelirken uygulanır) */
    sortOrder: integer("sort_order"),
    /**
     * Yalnız bu şubeyi değiştiren yazımların sayacı (şube fiyatı, şubenin menüsüne alma ya da çıkarma; göç 0107). Kasaya
     * giden `rev` = `sale_items.rev` + bu: Marina'nın fiyatı değişince Marina kasasının gördüğü sürüm artar, Tuzla'nın
     * yanıtı bayt bayt aynı kalır (src/server/menu/sale-items.ts › bumpBranchRevs)
     */
    rev: integer("rev").notNull().default(0),
    addedBy: text("added_by"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.saleItemId, t.branchId] }), index("sale_item_branches_branch_idx").on(t.branchId)],
);

/**
 * Kalemin şube fiyatı (tasarım §2.2; sitenin `menu_item_branch_prices` kuralı, src/lib/prices/branch.ts): satır eklenir,
 * silinmez; kendi anından sonrakinin anına dek geçerlidir; yalnız anı gelmemiş satır iptal edilir. Bağlı kalemde satırın
 * sahibi sitedir (`source = 'site'`, sitenin satırlarının aynası); bağlı olmayan kalemde ve sitesiz şubede panel
 */
export const saleItemBranchPrices = pgTable(
  "sale_item_branch_prices",
  {
    saleItemId: integer("sale_item_id")
      .notNull()
      .references(() => saleItems.id, { onDelete: "cascade" }),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    /** M ya da tek boy, kuruş (KDV dahil). Boş: o andan sonra yine taban */
    priceMinor: integer("price_minor"),
    /** L, kuruş; 0 = taban L */
    priceMinorL: integer("price_minor_l").notNull().default(0),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    source: text("source", { enum: ["panel", "site"] }).notNull(),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    // Ad elle: kendiliğinden ad 63 karakteri aşar, Postgres keser
    primaryKey({ name: "sale_item_branch_prices_pk", columns: [t.saleItemId, t.branchId, t.effectiveFrom] }),
    index("sale_item_branch_prices_branch_idx").on(t.branchId, t.effectiveFrom),
    check("sale_item_branch_prices_price_ck", sql`${t.priceMinor} is null or ${t.priceMinor} > 0`),
    check("sale_item_branch_prices_price_l_ck", sql`${t.priceMinorL} >= 0`),
  ],
);

export const recipeItems = pgTable(
  "recipe_items",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    qty: doublePrecision("qty").notNull().default(0),
    qtyExpr: text("qty_expr"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("recipe_items_product_idx").on(t.productId), index("recipe_items_ingredient_idx").on(t.ingredientId)],
);

/** Satış fiyatı geçmişi: her fiyat değişikliğinde bir satır (panel, toplu, site, yeni ürün). Ayrıntı: docs/FIYATLAR.md */
export const productPrices = pgTable(
  "product_prices",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Önceki fiyat (TL, KDV dahil); yeni üründe boş */
    priceBefore: doublePrecision("price_before"),
    price: doublePrecision("price").notNull(),
    source: text("source", { enum: ["manual", "suggestion", "bulk", "undo", "site", "create", "uzaktan"] }).notNull(),
    /** Panelin değişikliği laffogato.net'e de yazıldı */
    onSite: boolean("on_site").notNull().default(false),
    /** Aynı toplu değişikliğin (ve geri almasının) satırları; uuid */
    batchId: text("batch_id"),
    /** Toplu kuralın özeti ("+%10 · 5 ₺'ye yukarı · Espresso Bazlı") */
    note: text("note"),
    changedBy: text("changed_by"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("product_prices_product_idx").on(t.productId, t.changedAt),
    index("product_prices_changed_idx").on(t.changedAt),
    index("product_prices_batch_idx").on(t.batchId),
  ],
);

// ---------------------------------------------------------------- Aylar & satışlar
/**
 * Ay bilgisi: yalnız elle yazılan değerler. Boş alan kasa raporlarından dolar (src/lib/cash-month.ts; hiçbir şey buraya
 * kopyalanmaz, model yüklenirken hesaplanır). İndirim ve ödenmez bu yüzden boş bırakılabilir: boş = kasa raporlarından,
 * 0 elle yazılmış sıfırdır (eski ayların sıfırları elle yazılmış sayılır).
 */
/** Ayın şube başına özeti (dalga 2: anahtar month -> (month, branch_id)) */
export const months = pgTable(
  "months",
  {
    month: text("month").notNull(), // YYYY-MM
    branchId: branchId(),
    openDays: integer("open_days"),
    posRevenue: doublePrecision("pos_revenue"),
    discounts: doublePrecision("discounts"),
    offRevenue: doublePrecision("off_revenue"),
    /** Kartlı satış oranı (0–1), elle; boşsa o ayın kasa raporlarından, o da yoksa Ayarlar › kartlı satış oranı */
    cardShare: doublePrecision("card_share"),
    note: text("note"),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.month, t.branchId] })],
);

export const salesLines = pgTable(
  "sales_lines",
  {
    id: serial("id").primaryKey(),
    month: text("month").notNull(),
    branchId: branchId(),
    posName: text("pos_name").notNull(),
    qty: doublePrecision("qty").notNull().default(0),
    revenue: doublePrecision("revenue").notNull().default(0),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    isService: boolean("is_service").notNull().default(false),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * ModPOS geçmişinin içe aktarmasıyla yazıldıysa içe aktarmanın kimliği (modpos_import_days.batch ile aynı; docs/ASILPOS.md
     * › ModPOS geçmişini içe aktarma): "Geri al" bu satırları siler. Satışlar'dan yüklenen ve elle yazılan satırda boş
     */
    importBatch: text("import_batch"),
  },
  (t) => [
    index("sales_lines_month_idx").on(t.month, t.branchId),
    index("sales_lines_import_batch_idx").on(t.importBatch),
    // Ay artık şubeyle birlikte anahtar: satır ayın O ŞUBEDEKİ kaydına bağlı
    foreignKey({
      columns: [t.month, t.branchId],
      foreignColumns: [months.month, months.branchId],
      name: "sales_lines_month_branch_fk",
    }).onDelete("cascade"),
  ],
);

/** POS ürün adı → menü ürünü eşleştirme hafızası (her ay yeniden eşleştirmemek için) */
export const posMappings = pgTable("pos_mappings", {
  // Eşleştirme anahtarı: posMatchKey (tr büyük harf, tek boşluk, İ→I, ’‘`´→'). Eski kayıtlar tr-TR büyük harfle (İ'li)
  // yazıldı; createPosMappingIndex iki tarafa da posMatchKey uyguladığı için taşıma gerekmez (src/lib/calc/pos-paste.ts).
  posName: text("pos_name").primaryKey(),
  productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }),
  isService: boolean("is_service").notNull().default(false),
  /**
   * "Eski ürün: tahmini maliyetle bırak" (Satışlar › Ürünle eşleştir): ürünü ve hizmeti olmayan, menüden kalkmış POS adı.
   * Bu ad için ürün da hizmet de yoktur (`product_id` boş, `is_service` yanlış): eski okuyucular onu eşleşmemiş sayar,
   * yalnız Satışlar ve model (`SalesLine.legacy`) eşleşmeyen sayısından düşürür; maliyet tahmini kalır. "Eşleşmeyi kaldır"
   * kaydı siler, böylece işaret de kalkar
   */
  legacy: boolean("legacy").notNull().default(false),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- Faturalar
export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    date: text("date").notNull(), // YYYY-MM-DD
    supplier: text("supplier").notNull(),
    description: text("description"),
    invoiceNo: text("invoice_no"),
    category: text("category").notNull(),
    amount: doublePrecision("amount").notNull().default(0),
    discount: doublePrecision("discount").notNull().default(0),
    payable: doublePrecision("payable").notNull().default(0),
    unpaid: boolean("unpaid").notNull().default(false),
    note: text("note"),
    /** Faturanın nereden geldiği: elle, ilk kurulumdaki içe aktarım (`excel`; ekranda "İçe aktarılmış (eski)") ya da Paraşüt eşitlemesi */
    source: text("source", { enum: INVOICE_SOURCES }).notNull().default("manual"),
    /** Kaydı ilk kim açtı; Paraşüt'e bağlanınca source "parasut" olur ama origin değişmez (iptalde silinip silinmeyeceğine bakılır) */
    origin: text("origin", { enum: INVOICE_SOURCES }).notNull().default("manual"),
    /** Paraşüt'teki gider faturası (purchase_bill) kimliği */
    externalId: text("external_id"),
    vat: doublePrecision("vat").notNull().default(0),
    /** Vade (son ödeme) tarihi, YYYY-MM-DD; ödenmemiş faturalar hatırlatıcıya düşer */
    dueDate: text("due_date"),
    /**
     * Paraşüt'ün son bildirdiği "ödenmedi" değeri (gider faturasında; e-faturada boş). Paneldeki ödeme durumunu
     * kullanıcı işaretler; bu yalnız ipucudur (Tedarikçiler'de "Paraşüt'te ödendi")
     */
    parasutUnpaid: boolean("parasut_unpaid"),
    /** Kalan borç (TL, KDV dahil); kısmen ödenmiş faturada hatırlatıcı bunu gösterir */
    outstanding: doublePrecision("outstanding"),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    /**
     * Paraşüt'teki gelen e-fatura (e_invoices) kimliği. "İçeri al" yapılmamış e-faturalar da panele bundan gelir;
     * sonradan içeri alınırsa gider faturası (externalId) aynı kayda bağlanır, kopya açılmaz.
     */
    eInvoiceId: text("e_invoice_id"),
    /** E-faturanın ETTN'si (GİB) */
    eInvoiceUuid: text("e_invoice_uuid"),
    /** Eşitlemenin kategorisini tahmin ettiği yeni fatura; kullanıcı onaylayınca ya da değiştirince kalkar */
    needsReview: boolean("needs_review").notNull().default(false),
    /**
     * E-faturanın UBL belgesindeki kalemlerin okunduğu an (belge okunamadıysa da yazılır, her eşitlemede yeniden
     * denenmesin). Boşsa sıradaki eşitleme okur; e-fatura değişirse yeniden boşaltılır.
     */
    ublReadAt: timestamp("ubl_read_at", { withTimezone: true }),
    /**
     * Ödeme günü (YYYY-MM-DD): "Ödendi" işaretlenirken girilen (varsayılan o gün). "Ödenmedi"ye dönünce boşalır;
     * bu sütundan önce ödenmiş faturalarda boştur.
     */
    paidAt: text("paid_at"),
    /** Ödeme şekli (Tedarikçiler'deki ödeme penceresinden; boş = belirtilmedi) */
    paidVia: text("paid_via", { enum: ["havale", "nakit", "kart", "cek", "diger"] }),
    /** Ödemesi istendiği / ödeme talebi verildiği gün (YYYY-MM-DD): ödenmemiş faturada "Talep edildi" */
    paymentRequestedAt: text("payment_requested_at"),
    /**
     * Tedarikçinin VKN / TCKN'si (yalnız rakam, 10 ya da 11 hane): Paraşüt gider faturasında e-belgenin `from_vkn`'i ya da
     * kişi kartının `tax_number`'ı, gelen e-faturada `from_vkn`, UBL'de satıcının kimliği. Elle girilen ve içe aktarılmış
     * faturada boş. Tedarikçiler aynı (geçerli) vergi nolu faturaları tek tedarikçide toplar (logic.ts supplierResolver).
     * Kontrol hanesi tutmayan ya da yer tutucu numara saklanır ama eşleşmede kullanılmaz (taxKey).
     */
    supplierTaxNumber: text("supplier_tax_number"),
    /**
     * Bu faturaya sayılan cari ödemelerin toplamı (supplier_allocations; KDV dahil). Yalnız src/server/cari/settle.ts
     * yazar, her yazışta SUM ile yeniden (docs/TEDARIKCILER.md "Hesap hareketleri")
     */
    allocated: doublePrecision("allocated").notNull().default(0),
    /**
     * Panel takibi (cari): boşsa kalan bugünkü kuraldır (Paraşüt'ün `outstanding`'i); doluysa kalan = Ödenecek − bu −
     * `allocated`. Kart ilk ödeme kaydını alınca grubun faturalarına Paraşüt'ün o ana kadar ödendi gösterdiği kısım
     * yazılır, sonradan gelen faturaya 0 (src/lib/cari/balance.ts openBalance). Eşitleme yazmaz.
     */
    ledgerBase: doublePrecision("ledger_base"),
    /** Faturayı cari ödemelerin dağıtımı kapattı (ödendi): karşılık düşerse defter yeniden açar; elle ✓'ye dokunulmaz */
    paidByLedger: boolean("paid_by_ledger").notNull().default(false),
    /**
     * Vergi: "Demirbaş olabilir" listesinde "Gider (demirbaş değil)" denildi; Paraşüt eşitlemesi dokunmaz. Kullanılmıyor:
     * Vergi bölümü 27 Kasım 2026'da kaldırıldı, değer yerinde (docs/arsiv/VERGI.md)
     */
    taxNotAsset: boolean("tax_not_asset").notNull().default(false),
    /**
     * Elle eklenen faturanın istemci anahtarı (Fatura ekle penceresinin ürettiği UUID): kısayolun ikinci basışı ya da
     * yanıtı yolda kalan isteğin tekrarı ikinci fatura açmaz, var olan döner (denetim UI-03). Eşitleme ve içe aktarım yazmaz
     */
    clientKey: text("client_key"),
    /**
     * Faturanın geldiği Paraşüt hesabı (sahibi şube; docs/PARASUT.md › Şube başına Paraşüt hesabı): Paraşüt'e bağlı her
     * kayıtta dolu (gider faturası ya da e-fatura kimliği varsa), elle girilende ve içe aktarılmışta boş. Paraşüt kimlikleri hesap
     * içinde benzersizdir; eşitleme yalnız kendi hesabının faturalarını görür, kaldırır
     */
    parasutAccount: text("parasut_account").references(() => branches.id),
    /**
     * Faturanın şubesi (sahibin kararı, 25 Kasım 2026; docs/SUBE.md › Faturanın şubesi): seçilen şube; boşsa
     * `companyWide`'a bakılır. Eşitleme yalnız yeni açtığı faturaya yazar (ayrı Paraşüt hesabı → o şube, yoksa
     * tedarikçinin varsayılan şubesi). Tahmini stoğun "Marina'ya gelen faturalar"ı da bunu okur (tek kaynak)
     */
    branchId: branchIdNullable(),
    /**
     * Bilinçli "İşletme geneli" seçimi (muhasebe, ortak hizmet): şubesi boş ve bu kapalıysa fatura "Şubesi seçilmemiş"
     * kutusundadır; tek şube seçiliyken görünmez (src/lib/invoice-branch.ts)
     */
    companyWide: boolean("company_wide").notNull().default(false),
    /**
     * Kapalı dönem kararı (docs/DONEM-KAPANISI.md): ay kapandıktan sonra o aya tarihli gelen fatura hesaplara girmez
     * ("Kapalı döneme düşenler" kutusu), ta ki yönetici karar verene kadar. Karar bu sütuna yazılır: faturanın hesaplarda
     * sayılacağı gün (YYYY-MM-DD). Kendi tarihiyse kapalı aya bilerek işlendi; başka bir günse o günün ayında sayılır
     * (belgenin tarihi `date` değişmez). Boş: karar yok. Eşitleme dokunmaz
     */
    periodDate: text("period_date"),
    createdAt: createdAt(),
  },
  (t) => [
    index("invoices_date_idx").on(t.date),
    check("invoices_company_wide_ck", sql`not (${t.companyWide} and ${t.branchId} is not null)`),
    // Paraşüt kimlikleri hesap içinde benzersiz. Hesabı boş Paraşüt faturası varsayılan hesabındır (invoiceAccountWhere;
    // eski yedekten ya da "Geri al" kopyasından gelebilir): boş hesap "tuzla" sayılır, aynı kimlik iki kez yazılamaz.
    // Elle girilen faturanın kimlikleri boş: çakışmaz
    uniqueIndex("invoices_external_id_uq").on(sql`coalesce(${t.parasutAccount}, 'tuzla')`, t.externalId),
    uniqueIndex("invoices_e_invoice_id_uq").on(sql`coalesce(${t.parasutAccount}, 'tuzla')`, t.eInvoiceId),
    uniqueIndex("invoices_client_key_uq").on(t.clientKey),
    index("invoices_branch_idx").on(t.branchId),
  ],
);
