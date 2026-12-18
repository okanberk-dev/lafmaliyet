import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Yalnız tip (derlemede silinir): drizzle-kit'in okuduğu şemaya uygulama kodu girmez
import type { AdoptPrev, LinkPrev } from "../../../lib/cari/account";

import { authorText, branches, branchId, branchIdNullable, bytea, createdAt, updatedAt, users } from "./temel";
import { invoices } from "./urun-satis-fatura";
import { cashOuts, photos } from "./kasa-raporu-fotograf";

// ---------------------------------------------------------------- Tedarikçiler (cari kartları)
/**
 * Tedarikçinin cari kartı: ticari unvan, vergi numarası ve dairesi, banka (IBAN), iletişim, vade. Faturalar karta
 * yabancı anahtarla bağlanmaz, tedarikçi adıyla eşleşir (büyük/küçük harf, boşluk ve parantezli not sayılmaz;
 * src/app/panel/tedarikciler/logic.ts): `key` kartın adının anahtarı, `aliases` faturalarda geçen başka adlar. Kartı olmayan
 * tedarikçi de faturalarından Tedarikçiler ekranında görünür; kart bilgi girilince (ya da faturalı tedarikçi listeden
 * kaldırılınca, `hiddenOn`) açılır.
 * Ayrıntı: docs/TEDARIKCILER.md.
 */
export const suppliers = pgTable(
  "suppliers",
  {
    id: serial("id").primaryKey(),
    /** Faturalardaki (kısa) ad, ör. "Sütaş" */
    name: text("name").notNull(),
    /** Adın eşleşme anahtarı (supplierMatchKey): iki kart aynı adı taşıyamaz */
    key: text("key").notNull(),
    /** Aynı tedarikçinin faturalarda geçen başka adları ("SÜTAŞ SÜT ÜRÜNLERİ A.Ş."); onların faturaları da bu karttadır */
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    /** Ticari unvan (faturadaki tam ad) */
    legalName: text("legal_name"),
    /** VKN (10 hane) ya da TCKN (11 hane) */
    taxNumber: text("tax_number"),
    taxOffice: text("tax_office"),
    /** Boşluksuz, büyük harf (TR + 24 hane); ekranda dörderli gösterilir */
    iban: text("iban"),
    bankName: text("bank_name"),
    /** Hesap sahibi (unvandan farklıysa, ör. şahıs şirketinde kişinin adı) */
    accountHolder: text("account_holder"),
    /** Yetkili / satış temsilcisi */
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    /** Vade (gün): vadesi yazılmamış faturanın tahmini vadesi fatura tarihi + bu gün (boşsa Ödemeler'deki genel ayar) */
    paymentTermDays: integer("payment_term_days"),
    /** Genelde nasıl ödenir: ödeme penceresinde önce bu seçili gelir */
    paymentMethod: text("payment_method", { enum: ["havale", "nakit", "kart", "cek", "diger"] }),
    /** Peşin çalışılır: Paraşüt'ten gelen yeni faturası ödendi (fatura günü) olarak gelir */
    paidOnDelivery: boolean("paid_on_delivery").notNull().default(false),
    /**
     * Faturalarının varsayılan şubesi (docs/SUBE.md › Faturanın şubesi): Paraşüt'ten gelen yeni fatura bunu alır
     * (ayrı Paraşüt hesabının faturası hesabın şubesini). Boşsa ve `defaultCompanyWide` kapalıysa yeni fatura "Şubesi
     * seçilmemiş" gelir
     */
    defaultBranchId: text("default_branch_id").references(() => branches.id),
    /** Varsayılan: işletme geneli (muhasebeci, ortak hizmet) */
    defaultCompanyWide: boolean("default_company_wide").notNull().default(false),
    note: text("note"),
    /**
     * Listeden kaldırıldığı gün (YYYY-MM-DD, Türkiye). Faturası olan tedarikçi silinmez, listeden kalkar; ödenmemiş
     * faturası olunca ya da bu günden sonraki tarihli faturası gelince listeye kendiliğinden döner.
     */
    hiddenOn: text("hidden_on"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("suppliers_key_uq").on(t.key),
    check("suppliers_default_branch_ck", sql`not (${t.defaultCompanyWide} and ${t.defaultBranchId} is not null)`),
  ],
);

/**
 * Cari hesabın elle kayıtları (docs/TEDARIKCILER.md "Hesap hareketleri"): borç (faturasız ya da elden alım, eski borç)
 * ve ödeme (hesaba, kısmi, toptan, kasadan). Kayıt tedarikçi kartına bağlıdır (kartsız gruba ilk kayıtta görünen
 * adıyla kart açılır). Ödemenin hangi faturaya ya da borca sayıldığı supplier_allocations'ta; ödeme hiçbir zaman gider
 * ya da KDV değildir. Borcun gideri `cost_mode`'a göre: fatura gelince fatura, "gider" bir Aylık harcamalar kaydı
 * (expense_entries.supplier_entry_id), "mevcut" var olan bir kayıt, "devir" hiç.
 */
export const supplierEntries = pgTable(
  "supplier_entries",
  {
    id: serial("id").primaryKey(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    kind: text("kind", { enum: ["borc", "odeme"] }).notNull(),
    /** Alım ya da ödeme günü (YYYY-MM-DD) */
    date: text("date").notNull(),
    /** KDV dahil, kuruşa yuvarlanmış (> 0) */
    amount: doublePrecision("amount").notNull(),
    /** Borçta ne alındı */
    description: text("description"),
    note: text("note"),
    // borç
    costMode: text("cost_mode", { enum: ["fatura", "gider", "mevcut", "devir"] }),
    categoryId: integer("category_id").references(() => expenseCategories.id, { onDelete: "set null" }),
    dueDate: text("due_date"),
    /** "Faturası geldi": bağlandığı fatura (n borç → 1 fatura); bağlıyken kalanı 0 */
    invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    linkedAt: timestamp("linked_at", { withTimezone: true }),
    /** Bağlanmadan önceki hâli: bağ kaldırılınca ya da fatura silinince geri gelir */
    linkPrev: jsonb("link_prev").$type<LinkPrev>(),
    /**
     * "Gideri zaten girildi": sahiplenilen Aylık harcamalar kaydının sahiplenmeden önceki günü ve tutarı (kayıt borca
     * eşitlenir; sahiplik kalkınca bu değerler geri yazılır)
     */
    adoptPrev: jsonb("adopt_prev").$type<AdoptPrev>(),
    /** "Faturası 45 gündür gelmedi" uyarısı bu günden sonra (Beklemeye devam) */
    remindAfter: text("remind_after"),
    /** "Ayrı alım" denmiş faturalar: bu borcun faturası değil */
    dismissedInvoiceIds: jsonb("dismissed_invoice_ids").$type<number[]>().notNull().default([]),
    /**
     * Borç ekle'nin Kasa denetiminde "Ayrı alım" denmiş Teslim satırları: bu alımın ödemesi değil (satır işlenmemiş
     * kalır, Ödeme ekle › Kasadan seçilebilir; yalnız bu borcu "Kasadan ödenmiş olabilir" diye sessize almaz)
     */
    dismissedCashOutIds: jsonb("dismissed_cash_out_ids").$type<number[]>().notNull().default([]),
    // ödeme
    method: text("method", { enum: ["kasa", "elden", "havale", "kart", "cek", "diger"] }),
    /** Kasadan ödemenin Kasa satırı (Teslim) */
    cashOutId: integer("cash_out_id").references(() => cashOuts.id, { onDelete: "restrict" }),
    /** Kasa satırını bu ödeme açtı (silinince o da silinir); değilse var olan satıra bağlandı */
    cashOutCreated: boolean("cash_out_created").notNull().default(false),
    // ortak
    photoId: integer("photo_id").references(() => photos.id, { onDelete: "set null" }),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("supplier_entries_supplier_idx").on(t.supplierId, t.date),
    index("supplier_entries_invoice_idx").on(t.invoiceId),
    uniqueIndex("supplier_entries_cash_out_uq").on(t.cashOutId),
    uniqueIndex("supplier_entries_photo_uq").on(t.photoId),
    check("supplier_entries_amount_ck", sql`${t.amount} > 0`),
    check(
      "supplier_entries_kind_ck",
      sql`(${t.kind} = 'borc' and ${t.costMode} is not null and ${t.method} is null and ${t.cashOutId} is null) or (${t.kind} = 'odeme' and ${t.method} is not null and ${t.costMode} is null and ${t.invoiceId} is null and ${t.dueDate} is null and ${t.categoryId} is null)`,
    ),
    check("supplier_entries_kasa_ck", sql`${t.kind} <> 'odeme' or ((${t.method} = 'kasa') = (${t.cashOutId} is not null))`),
    // Faturaya bağlı borcun gider kaydı silinmiştir (önceki hâli link_prev'de): kategorisi silinebilir, bağ kalkınca
    // borç "Faturası gelecek" olur
    check("supplier_entries_gider_ck", sql`${t.costMode} is distinct from 'gider' or ${t.categoryId} is not null or ${t.invoiceId} is not null`),
  ],
);

/**
 * Ödemenin dağıtımı: ödeme kaydının ne kadarı hangi faturaya ya da borca sayıldı. Dağıtılmayan kısım ödemenin
 * hesabında durur ("hesapta sayılmamış ödeme"). `origin_debt_id`: borca sayılmışken "Faturası geldi" ile faturaya
 * taşınan dağıtımın borcu (bağ kaldırılınca geri döner). Yalnız src/server/cari/settle.ts yazar.
 */
export const supplierAllocations = pgTable(
  "supplier_allocations",
  {
    id: serial("id").primaryKey(),
    paymentId: integer("payment_id")
      .notNull()
      .references(() => supplierEntries.id, { onDelete: "cascade" }),
    invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "cascade" }),
    debtId: integer("debt_id").references(() => supplierEntries.id, { onDelete: "cascade" }),
    originDebtId: integer("origin_debt_id").references(() => supplierEntries.id, { onDelete: "set null" }),
    amount: doublePrecision("amount").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("supplier_allocations_payment_idx").on(t.paymentId),
    index("supplier_allocations_invoice_idx").on(t.invoiceId),
    index("supplier_allocations_debt_idx").on(t.debtId),
    check("supplier_allocations_amount_ck", sql`${t.amount} > 0`),
    check("supplier_allocations_target_ck", sql`num_nonnulls(${t.invoiceId}, ${t.debtId}) = 1`),
  ],
);

/**
 * Fatura belgeleri: Paraşüt'ten alınan e-fatura PDF'i (önbellek; bir kez indirilir) ya da panelden yüklenen
 * PDF / fotoğraf. Dosya veritabanında durur, yalnız yöneticiye sunulur.
 */
export const invoiceDocuments = pgTable(
  "invoice_documents",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["parasut", "upload"] }).notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: text("uploaded_by"),
    createdAt: createdAt(),
  },
  (t) => [index("invoice_documents_invoice_idx").on(t.invoiceId)],
);

// ---------------------------------------------------------------- Personel & giderler
// Geçmiş aylar korunur: netSalary/extras ve period/amount ilk sürümden ÖNCEKİ değerlerdir (taban);
// sonraki değişiklikler *_versions tablolarında "şu aydan itibaren" satırı olarak durur.
// startMonth / endMonth (YYYY-MM, boş = sınırsız) kalemin hangi aylarda hesaba girdiğini belirler.
// active yalnızca geriye dönük uyumluluk içindir: active = endMonth boş ya da endMonth >= bu ay.
export const staff = pgTable("staff", {
  id: serial("id").primaryKey(),
  /** Kişinin şubesi (dalga 2): maaşı o şubenin gideri (sahibin kararı, 4 Kasım 2026) */
  branchId: branchId(),
  name: text("name").notNull(),
  netSalary: doublePrecision("net_salary").notNull().default(0),
  extras: doublePrecision("extras").notNull().default(0),
  /**
   * Yemek kartı (Faz 5, sahibin kararı 11): işaretliyse işveren maliyetine Ayarlar'daki günlük tutar × gün eklenir,
   * brütleştirilmez (src/lib/calc/engine.ts staffCost). Taban değer: sürüm (staff_versions) aydan itibaren değiştirir
   */
  mealCard: boolean("meal_card").notNull().default(false),
  /**
   * Tam zamanlı ya da part-time (Faz 5, sahibin kararı 12). Part-time: günlük ücret × Vardiya'da o şubede çağrıldığı gün
   * (shifts.kind = work), SGK brütleştirmesi yok; net maaş kullanılmaz
   */
  kind: text("kind", { enum: ["full_time", "part_time"] }).notNull().default("full_time"),
  /** Part-time günlük ücret (₺; işletmenin gün başına maliyeti). Taban değer: sürüm aydan itibaren değiştirir */
  dailyWage: doublePrecision("daily_wage").notNull().default(0),
  /**
   * Vardiya / hesap bağlantısı (Faz 5; sahibin kararı 2): bu maaş satırının panel hesabı. Yalnız yönetici, açıkça bağlar;
   * kendiliğinden bağlanmaz. Bir hesap aynı ayda tek satıra (benzersiz; aralığı çakışmayan eski satırı, ör. "devam ettir"in
   * açtığı yeni kayıttan önceki, kendi geçmişiyle bağlı kalır: src/lib/staff-link.ts). Vardiya anahtarı "u:<id>"
   */
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  /** Hesabı olmayan Vardiya kişisi: "n:<küçük harfli ad>" (src/lib/vardiya.ts nameRef); user_id varken boş */
  personRef: text("person_ref"),
  active: boolean("active").notNull().default(true),
  startMonth: text("start_month"),
  endMonth: text("end_month"),
  sortOrder: integer("sort_order").notNull().default(0),
}, (t) => [
  index("staff_user_idx").on(t.userId),
  check("staff_kind_ck", sql`${t.kind} in ('full_time','part_time')`),
  check("staff_link_ck", sql`${t.userId} is null or ${t.personRef} is null`),
]);

/** Personel maaş değişiklikleri: fromMonth ayından itibaren geçerli net maaş, ek ödemeler ve yemek kartı */
export const staffVersions = pgTable(
  "staff_versions",
  {
    id: serial("id").primaryKey(),
    staffId: integer("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    fromMonth: text("from_month").notNull(),
    netSalary: doublePrecision("net_salary").notNull().default(0),
    extras: doublePrecision("extras").notNull().default(0),
    /** Yemek kartı bu aydan itibaren (Faz 5) */
    mealCard: boolean("meal_card").notNull().default(false),
    /** Part-time günlük ücret bu aydan itibaren (Faz 5) */
    dailyWage: doublePrecision("daily_wage").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("staff_versions_staff_month_uq").on(t.staffId, t.fromMonth)],
);

/**
 * Personel belgeleri (docs/PERSONEL-BELGE.md): hijyen eğitimi, sağlık raporu, SGK işe giriş bildirgesi ve öteki
 * belgeler; kişi başına birden çok, geçerlilik bitişi isteğe bağlı. Dosya özel depoda (src/server/storage/staff-docs.ts;
 * fotoğraf deposuyla aynı sürücü), yalnız yöneticiye /api/personel/belge/{id}'den verilir; dosyasız belge de girilir
 * (yalnız tarih takibi). Bitişe 30 gün kala ve bitince yöneticinin zili ve e-postası (src/lib/staff-docs.ts). Kişi
 * silinince belgeleri de silinir (dosyalarını eylem siler).
 */
export const staffDocuments = pgTable(
  "staff_documents",
  {
    id: serial("id").primaryKey(),
    staffId: integer("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    /** "hijyen" | "saglik" | "sgk" | "diger" (src/lib/staff-docs.ts DOC_KINDS; yeni tür migration istemez) */
    kind: text("kind").notNull(),
    /** "diger" türünde belgenin adı; ötekilerde isteğe bağlı ek ad */
    label: text("label"),
    /** Düzenlenme günü (YYYY-MM-DD); bilinmiyorsa boş */
    issuedOn: text("issued_on"),
    /** Geçerliliğin son günü (YYYY-MM-DD); süresiz belgede boş (hatırlatma yok) */
    validUntil: text("valid_until"),
    note: text("note"),
    /** Depodaki yol ("personel-belge/2026/11/<uuid>.pdf"); dosyasız belgede boş */
    storageKey: text("storage_key"),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    fileName: text("file_name"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
  },
  (t) => [index("staff_documents_staff_idx").on(t.staffId), index("staff_documents_valid_idx").on(t.validUntil), uniqueIndex("staff_documents_storage_key_uq").on(t.storageKey)],
);

/**
 * Personel avansları (docs/PERSONEL-BELGE.md): `avans` kişiye verilen para, `kesinti` maaşından düşülen. Tutar hep
 * artı; kişinin bakiyesi (maaşından düşülecek kalan) = avansların toplamı − kesintilerin toplamı
 * (src/lib/staff-advances.ts). Avans gider değildir: maaş zaten işveren maliyetinde; avans onun erken ödenen parçasıdır,
 * kâr-zarara ikinci kez girmez.
 */
export const staffAdvances = pgTable(
  "staff_advances",
  {
    id: serial("id").primaryKey(),
    staffId: integer("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    /** Paranın verildiği / maaştan düşüldüğü gün (YYYY-MM-DD) */
    date: text("date").notNull(),
    kind: text("kind", { enum: ["avans", "kesinti"] }).notNull(),
    amount: doublePrecision("amount").notNull(),
    note: text("note"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: createdAt(),
  },
  (t) => [
    index("staff_advances_staff_idx").on(t.staffId, t.date),
    check("staff_advances_kind_ck", sql`${t.kind} in ('avans','kesinti')`),
    check("staff_advances_amount_ck", sql`${t.amount} > 0`),
  ],
);

export const fixedExpenses = pgTable("fixed_expenses", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  section: text("section", { enum: ["personel", "faturalar", "kira", "genel"] }).notNull(),
  period: text("period", { enum: ["aylik", "gunluk", "haftalik", "yillik"] }).notNull().default("aylik"),
  /** KDV hariç (gelir-gider bu tutarla) */
  amount: doublePrecision("amount").notNull().default(0),
  /**
   * Faturasındaki KDV oranı (0, 0,01, 0,1, 0,2): nakit planı gideri KDV dahil öder (src/lib/cash-plan.ts). Boşsa
   * bölümün varsayılanı: personel KDV'siz, ötekiler %20 (FIXED_SECTION_VAT)
   */
  vatRate: doublePrecision("vat_rate"),
  note: text("note"),
  active: boolean("active").notNull().default(true),
  startMonth: text("start_month"),
  endMonth: text("end_month"),
  sortOrder: integer("sort_order").notNull().default(0),
  /**
   * Vergi: giderin belgesi (boş = sınıflandırılmadı). `bordro` yalnız personel bölümünde, `yok` personel bölümünde değil.
   * Kullanılmıyor: Vergi bölümü 27 Kasım 2026'da kaldırıldı, değer yerinde (docs/arsiv/VERGI.md)
   */
  taxDoc: text("tax_doc", { enum: ["fatura", "belgeli", "yok", "bordro"] }),
  /**
   * Stopaj profili: ödemeden kesilen stopaj ya da yurt dışı hizmet (boş = seçilmedi). Nakit planı ve Ödemeler okur
   * (src/lib/bordro/stopaj.ts); Giderler'in sabit gider penceresinde seçilir (27 Kasım 2026'ya kadar Vergi › sınıflandırma)
   */
  taxWithholding: text("tax_withholding", {
    enum: ["yok", "kira", "serbest_meslek", "internet_reklam", "internet_reklam_yurtdisi", "yurt_disi_hizmet"],
  }),
  /**
   * Kira: resmi (sözleşmedeki) aylık kira; boşsa yok. Gelir-gider "Kira stopajı" = resmi brüt × kira stopajı oranı;
   * src/lib/calc/engine.ts officialRentGross
   */
  officialAmount: doublePrecision("official_amount"),
  /** Resmi kira brüt mü net mi (net: brüt = net ÷ 0,8) */
  officialBasis: text("official_basis", { enum: ["brut", "net"] }),
  /**
   * Kira: ev sahibi şahıs mı şirket mi (Faz 5; boş = seçilmedi, bugünkü kural). Şahıs: KDV yok, stopaj %20 resmi kiradan;
   * şirket: %20 KDV, stopaj yok, belgesi fatura (src/lib/constants.ts fixedVatRate)
   */
  landlordType: text("landlord_type", { enum: ["sahis", "sirket"] }),
  /** Açık güne göre oranla; false: biten ayda tam ay (kira varsayılanı) */
  prorate: boolean("prorate").notNull().default(true),
  /**
   * Şube (docs/SUBE.md, dalga 3): null = işletme geneli (muhasebe, abonelik; her şubenin görünümünde de görünür).
   * Mevcut kalemler işletme geneli başlar (sahibin kararı, 4 Kasım 2026); kira gibi şubeye ait olanı yönetici taşır
   */
  branchId: branchIdNullable(),
  /**
   * Genel bakış'ın "Para nereye gitti?" grubu (DP7, 18 Aralık 2026; göç 0143): Giderler'in sabit gider penceresinde seçilir.
   * Boş = seçilmedi: grup addan ve bölümden bulunur (src/lib/fixed-expense-choices.ts panelGroupOf; göçten önceki kalemler
   * böyle kalır, göç doldurmaz). Kart yeni kalemde addan bulunanı önerir, kaydedince saklar
   */
  panelGroup: text("panel_group", { enum: ["kira", "personel", "reklam", "diger"] }),
  /**
   * Kalem kira stopajının kendisi mi (DP7; göç 0143): resmi kiradan hesaplanan stopaj da sayılıyorsa Gelir-gider ve Genel
   * bakış çift sayımı uyarır, tutar değişmez (engine.ts pnlMonth). Boş = seçilmedi: addan ("Kira stopajı"; isRentStopajItem)
   */
  rentStopajItem: boolean("rent_stopaj_item"),
});

/** Sabit gider tutar değişiklikleri: fromMonth ayından itibaren geçerli dönem ve tutar */
export const fixedExpenseVersions = pgTable(
  "fixed_expense_versions",
  {
    id: serial("id").primaryKey(),
    fixedExpenseId: integer("fixed_expense_id")
      .notNull()
      .references(() => fixedExpenses.id, { onDelete: "cascade" }),
    fromMonth: text("from_month").notNull(),
    period: text("period", { enum: ["aylik", "gunluk", "haftalik", "yillik"] }).notNull().default("aylik"),
    amount: doublePrecision("amount").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("fixed_expense_versions_item_month_uq").on(t.fixedExpenseId, t.fromMonth)],
);

export const investments = pgTable("investments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  amount: doublePrecision("amount").notNull().default(0),
  date: text("date"),
  note: text("note"),
  /**
   * Yatırımın şubesi; boş: işletme geneli (şube ayrımı, migration 0101; eski kayıtlar işletme geneli). Şube seçiliyken
   * Sabit giderler › Tek seferlik yatırımlar o şubenin ve işletme genelinin kayıtlarını gösterir, toplam şubeninkidir
   */
  branchId: branchIdNullable(),
});

// ---------------------------------------------------------------- Fatura kategorileri
/**
 * Fatura kategorileri (P6a; Ayarlar › Fatura kategorileri; migration 0141). `key` kayıtlarda duran değerdir
 * (invoices.category, expense_categories.invoice_category, parasut_category_rules.category) ve değişmez; `name` ekranda ve
 * raporda görünen addır. Kayıtlardan bu tabloya yabancı anahtar yok: listede olmayan eski değer gider sayılır ve kendi
 * adıyla görünür. `role` gelir-giderdeki yeri: mal alışı, gider, komisyon, kafe dışı, ortak hesabı (src/lib/invoice-categories.ts).
 */
export const invoiceCategories = pgTable("invoice_categories", {
  key: text("key").primaryKey(),
  name: text("name").notNull().unique(),
  role: text("role", { enum: ["mal", "gider", "komisyon", "kafe_disi", "ortak_hesabi"] }).notNull().default("gider"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- Hammadde kategorileri ve sayım grupları
/**
 * Hammadde kategorileri ve sayım grupları (P6b; Ayarlar; migration 0142; src/lib/ingredient-lists.ts). `key` hammaddede duran
 * değerdir (ingredients.category, ingredients.count_group; sayım grubununki stok defterinin dondurulmuş açılışında da durur)
 * ve değişmez; `name` ekranda ve raporda görünen addır. Hammaddeden bu tablolara yabancı anahtar yok: listede olmayan eski
 * değer kendi adıyla görünür.
 */
export const ingredientCategories = pgTable("ingredient_categories", {
  key: text("key").primaryKey(),
  name: text("name").notNull().unique(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

export const countGroups = pgTable("count_groups", {
  key: text("key").primaryKey(),
  name: text("name").notNull().unique(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- Aylık harcamalar
/**
 * Aylık harcama kategorileri: her ay farklı tutarla girilen (reklam, influencer) ve fatura dışı (nakit alım,
 * bakım) giderler. Kategori Gelir-gider'de kendi satırında, seçilen bölümde (mal = mal maliyeti); Genel bakış'ta
 * "Para nereye gitti" grubunda sayılır.
 */
export const expenseCategories = pgTable("expense_categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  section: text("section", { enum: ["mal", "personel", "faturalar", "kira", "genel"] }).notNull().default("genel"),
  panelGroup: text("panel_group", { enum: ["kira", "personel", "reklam", "diger"] }).notNull().default("diger"),
  /** Bu fatura kategorisindeki faturalar da bu satırda sayılır (ör. "Reklam & Tabela"); boşsa yalnız girilenler */
  invoiceCategory: text("invoice_category"),
  /** Her ay girilmesi beklenir: girilmediyse Genel bakış › Bu ayın işleri hatırlatır */
  monthly: boolean("monthly").notNull().default(false),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  /** Vergi: kategorideki harcamaların belgesi (boş = sınıflandırılmadı). Kullanılmıyor: Vergi bölümü kaldırıldı, değer yerinde */
  taxDoc: text("tax_doc", { enum: ["fatura", "belgeli", "yok"] }),
});

/**
 * Aylık harcama kayıtları: ödenen tutar gider sayılır (KDV ayrılmaz). Kasadan çıkan bir fişten yazılan kayıt o satıra
 * (`cashOutId`) ve fişin fotoğrafına (`photoId`) bağlıdır; tutarı ve tarihi Kasa raporu'nda düzeltilir. Bağ bu yönde:
 * db:reset harcama kayıtlarını CASCADE ile boşaltır, kasadan çıkanlar kalır (docs/FOTOGRAF.md).
 */
export const expenseEntries = pgTable(
  "expense_entries",
  {
    id: serial("id").primaryKey(),
    branchId: branchIdNullable(),
    date: text("date").notNull(), // YYYY-MM-DD
    categoryId: integer("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    description: text("description"),
    amount: doublePrecision("amount").notNull(),
    paymentMethod: text("payment_method", { enum: ["nakit", "kart", "havale", "diger"] }),
    note: text("note"),
    /** Yazan kişinin adı; kasadan gelen satırda AsilPOS (veritabanında eski adla, authorText) */
    createdBy: authorText("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Fişin fotoğrafı (kasadan çıkan satırıyla aynı fotoğraf) */
    photoId: integer("photo_id").references(() => photos.id, { onDelete: "set null" }),
    /** Fişteki toplam KDV: yalnız bilgi (tutar KDV dahil kalır) */
    vat: doublePrecision("vat"),
    /** Bu kaydı yazan kasadan çıkan satırı */
    cashOutId: integer("cash_out_id").references(() => cashOuts.id, { onDelete: "set null" }),
    /**
     * Kaydın sahibi olan cari borç ("Faturası yok · gider yaz" ya da "Gideri zaten girildi"): tutarı, günü ve kategorisi
     * Tedarikçiler'de düzeltilir, burada kilitli
     */
    supplierEntryId: integer("supplier_entry_id").references(() => supplierEntries.id, { onDelete: "set null" }),
    /** Kapalı dönem kararı: harcamanın hesaplarda sayılacağı gün (faturalardaki `periodDate` ile aynı kural) */
    periodDate: text("period_date"),
    /**
     * AsilPOS'ta şirket kartıyla girilen harcamanın kimliği (kasa hareketinin ULID'i; AsilPOS 0.35.0, 6 Aralık 2026): kayıt
     * gün sonu gövdesinin `companyCardExpenses`'ından geldi (src/server/asilpos/card-expenses.ts). Tutar ve gün kasanındır;
     * kategori, açıklama, ödeme şekli ve not panelde düzeltilir. Elle girilen kayıtta null
     */
    asilposId: text("asilpos_id"),
  },
  (t) => [
    index("expense_entries_date_idx").on(t.date),
    uniqueIndex("expense_entries_asilpos_uq").on(t.asilposId),
    index("expense_entries_category_idx").on(t.categoryId),
    uniqueIndex("expense_entries_photo_uq").on(t.photoId),
    uniqueIndex("expense_entries_cash_out_uq").on(t.cashOutId),
    uniqueIndex("expense_entries_supplier_entry_uq").on(t.supplierEntryId),
  ],
);

/** Gelir-Gider tablosunda elle girilen ya da üzerine yazılan hücreler */
export const pnlEntries = pgTable(
  "pnl_entries",
  {
    id: serial("id").primaryKey(),
    month: text("month").notNull(),
    rowKey: text("row_key").notNull(),
    amount: doublePrecision("amount").notNull(),
    /** Hücre notu (ör. "makine servisi"): elle düzeltmenin açıklaması */
    note: text("note"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("pnl_entries_month_row_uq").on(t.month, t.rowKey)],
);
