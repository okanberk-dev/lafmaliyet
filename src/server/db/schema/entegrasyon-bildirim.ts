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
import { DEFAULT_BRANCH_ID } from "../../../lib/branches";

import { branches, branchIdNullable, createdAt, updatedAt, users } from "./temel";
import { ingredients, invoices, products } from "./urun-satis-fatura";

// ---------------------------------------------------------------- Paraşüt entegrasyonu
/** Entegrasyon durumu: şifrelenmiş erişim belirteci, eşitleme imleci (anahtar → değer) */
export const integrationState = pgTable("integration_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
});

/** Her eşitleme çalışmasının kaydı */
export const parasutSyncRuns = pgTable(
  "parasut_sync_runs",
  {
    id: serial("id").primaryKey(),
    /** "history": tedarikçi sayfasındaki "Geçmiş faturaları al" (günlük eşitlemenin sağlığına sayılmaz) */
    trigger: text("trigger", { enum: ["cron", "manual", "history"] }).notNull(),
    status: text("status", { enum: ["running", "ok", "error"] }).notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    fetched: integer("fetched").notNull().default(0),
    created: integer("created").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    removed: integer("removed").notNull().default(0),
    message: text("message"),
    /** Eşitlenen Paraşüt hesabı (sahibi şube; eski kayıtlar varsayılan şubenin tek hesabı) */
    account: text("account").notNull().default(DEFAULT_BRANCH_ID),
  },
  (t) => [index("parasut_sync_runs_started_idx").on(t.startedAt), index("parasut_sync_runs_account_idx").on(t.account, t.startedAt)],
);

/** Paraşüt faturasının kalemleri (purchase_bill_details); hammaddeye bağlanınca alınan miktar ve fiyat buradan hesaplanır */
export const parasutBillLines = pgTable(
  "parasut_bill_lines",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    productKey: text("product_key").notNull(),
    productName: text("product_name").notNull(),
    description: text("description"),
    quantity: doublePrecision("quantity").notNull().default(0),
    unit: text("unit"),
    unitPrice: doublePrecision("unit_price").notNull().default(0),
    discount: doublePrecision("discount").notNull().default(0),
    vatRate: doublePrecision("vat_rate").notNull().default(0),
    netTotal: doublePrecision("net_total").notNull().default(0),
  },
  (t) => [uniqueIndex("parasut_bill_lines_external_uq").on(t.externalId), index("parasut_bill_lines_product_idx").on(t.productKey)],
);

/** Paraşüt ürünü → hammadde eşleştirmesi. factor: Paraşüt'teki 1 birim kaç hammadde birimi (ör. 1 koli = 12000 ml) */
export const parasutProductLinks = pgTable("parasut_product_links", {
  id: serial("id").primaryKey(),
  productKey: text("product_key").notNull().unique(),
  productName: text("product_name").notNull(),
  ingredientId: integer("ingredient_id")
    .notNull()
    .references(() => ingredients.id, { onDelete: "cascade" }),
  factor: doublePrecision("factor").notNull().default(1),
  /** Yeni faturadaki birim fiyat hammaddenin paket fiyatını güncellesin mi */
  updatePrice: boolean("update_price").notNull().default(true),
  createdAt: createdAt(),
});

/** Paraşüt faturasına panel kategorisi verme kuralları (ilk eşleşen kazanır, öncelik küçükten büyüğe) */
export const parasutCategoryRules = pgTable("parasut_category_rules", {
  id: serial("id").primaryKey(),
  matchType: text("match_type", { enum: ["supplier", "parasut_category", "keyword"] }).notNull(),
  pattern: text("pattern").notNull(),
  category: text("category").notNull(),
  priority: integer("priority").notNull().default(100),
  createdAt: createdAt(),
});

/**
 * Paraşüt faturasından gelen, hammaddenin şimdiki birim fiyatından %40'tan fazla farklı fiyat: kendiliğinden uygulanmaz,
 * yönetici onaylar ya da reddeder (docs/PARASUT.md 5b). Yanlış çarpan (koli ↔ adet) ya da tek seferlik bir fatura bütün
 * reçete maliyetlerini sessizce değiştirmesin. Hammadde başına en çok bir bekleyen öneri olur.
 */
export const ingredientPriceHolds = pgTable(
  "ingredient_price_holds",
  {
    id: serial("id").primaryKey(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    // Kaleme değil faturaya bağlı: kalemler her eşitlemede silinip yeniden yazılır (sync.ts, lines.ts)
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    productKey: text("product_key").notNull(),
    productName: text("product_name").notNull(),
    /** Bağlantının öneri anındaki çarpanı: bağlantı değişirse öneri geçersiz olur */
    factor: doublePrecision("factor").notNull(),
    /** Faturadaki kalemin miktarı, birimi ve KDV hariç net tutarı (öneri anındaki kopya; kalemler yeniden yazılır) */
    quantity: doublePrecision("quantity").notNull(),
    unit: text("unit"),
    netTotal: doublePrecision("net_total").notNull(),
    invoiceDate: text("invoice_date").notNull(),
    supplier: text("supplier").notNull(),
    invoiceNo: text("invoice_no"),
    /** Önerilen paket fiyatı ve boyu (= çarpan); onaylanınca hammaddeye yazılır */
    packagePrice: doublePrecision("package_price").notNull(),
    packageSize: doublePrecision("package_size").notNull(),
    /** Öneri anında (onaylanınca: değiştirilen) paket fiyatı, boyu ve "Tahmini" işareti; "Geri al" bunları yazar */
    prevPackagePrice: doublePrecision("prev_package_price").notNull(),
    prevPackageSize: doublePrecision("prev_package_size").notNull(),
    prevIsEstimate: boolean("prev_is_estimate").notNull().default(false),
    /** Aynı hammaddenin bir önceki faturadaki birim fiyatı (₺/gr, ₺/ml, ₺/adet), tarihi, tedarikçisi; yoksa boş */
    lastUnitPrice: doublePrecision("last_unit_price"),
    lastDate: text("last_date"),
    lastSupplier: text("last_supplier"),
    /** Arka arkaya kaç faturada benzer (±%10) fiyat geldi: 2+ ise fiyat büyük olasılıkla gerçek */
    repeats: integer("repeats").notNull().default(1),
    status: text("status", { enum: ["pending", "approved", "rejected", "superseded"] }).notNull().default("pending"),
    /** Geçersiz kalma nedeni ("Daha yeni fatura geldi", "Çarpan değişti") ya da yöneticinin red notu */
    note: text("note"),
    /** Reddederken bu ürünün fiyat güncellemesi kapatıldı (geri almada yeniden açılır) */
    stoppedUpdates: boolean("stopped_updates").notNull().default(false),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    /** Karar ya da geçersiz kalma anı ("Son kararlar" son 3 günü gösterir, "Geri al" 30 gün geçerli) */
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ingredient_price_holds_pending_uq").on(t.ingredientId).where(sql`status = 'pending'`),
    index("ingredient_price_holds_status_idx").on(t.status, t.createdAt),
  ],
);

// ---------------------------------------------------------------- Hatırlatıcılar ve bildirimler
/**
 * Ödeme ve beyan hatırlatıcıları. dueDate her zaman sıradaki (bekleyen) tarihtir; tekrar eden bir hatırlatıcı
 * "ödendi" işaretlenince anchorDate'in gününe göre bir sonraki döneme ilerler.
 */
export const reminders = pgTable(
  "reminders",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    kind: text("kind", { enum: ["odeme", "vergi", "kira", "maas", "fatura", "diger"] }).notNull().default("odeme"),
    amount: doublePrecision("amount"),
    dueDate: text("due_date").notNull(),
    anchorDate: text("anchor_date").notNull(),
    repeat: text("repeat", { enum: ["none", "weekly", "monthly", "quarterly", "yearly"] }).notNull().default("none"),
    remindDaysBefore: integer("remind_days_before").notNull().default(3),
    note: text("note"),
    active: boolean("active").notNull().default(true),
    lastDoneAt: timestamp("last_done_at", { withTimezone: true }),
    /**
     * Ödemenin şubesi (docs/SUBE.md › Ödemeler): null = işletme geneli (vergi, muhasebe; her şubenin Ödemeler'inde de
     * görünür). Var olan hatırlatıcılar işletme geneli kaldı; şubeye ait olanı (kira, aidat) yönetici taşır
     */
    branchId: branchIdNullable(),
    /**
     * Muhtasar rolü (19 Aralık 2026; göç 0145): "muhtasar" = muhtasarın tamamı (tahakkuk fişi, kira stopajı dahil),
     * "kira_stopaji" = muhtasarın içindeki kira stopajı, "degil" = muhtasar değil. Düzenleme penceresinde seçilir. Boş =
     * seçilmedi: rol o güne kadarki gibi başlıktan bulunur (src/lib/reminders.ts muhtasarRoluOf; göçten önceki
     * hatırlatıcılar böyle kalır, göç doldurmaz)
     */
    muhtasarRolu: text("muhtasar_rolu", { enum: ["muhtasar", "kira_stopaji", "degil"] }),
    createdAt: createdAt(),
  },
  (t) => [index("reminders_due_idx").on(t.dueDate)],
);

/** Hatırlatma e-postalarının gideceği adresler */
export const notificationRecipients = pgTable("notification_recipients", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  active: boolean("active").notNull().default(true),
  /**
   * Adresin şubeleri (şube kapsamı C P1-11; docs/BILDIRIMLER.md › Sabah e-postası): boş = bütün şubeler (bugünkü gibi
   * tek e-posta). Doluysa sabah e-postası bu şubelerin başlığıyla ayrı gider: şubenin ve işletme genelinin ödemeleri,
   * şubenin onay bekleyen istekleri ve kontrol listeleri; öbür şubenin satırı girmez. Yabancı anahtar yok (dizi): silinen
   * şube kimliği gönderimde yok sayılır
   */
  branchIds: text("branch_ids").array().notNull().default(sql`'{}'::text[]`),
  /**
   * Adresi işletme geneli onun olmayan, şubelerle sınırlı bir yönetici yazdı (docs/ROLLER.md): adresin e-postası yalnız
   * `branchIds` şubelerinin; işletme geneli bölümler ve sistem uyarıları gitmez. Hesabı olmayan adreste kişiye bakılamadığı
   * için satırda durur; işletme geneli onun olan yönetici adresin şubelerini yeniden seçince kalkar
   */
  branchOnly: boolean("branch_only").notNull().default(false),
  createdAt: createdAt(),
});

/** Gönderilen bildirimler; key aynı hatırlatmanın iki kez gitmesini önler (ör. "reminder:4:2026-10-28:before") */
export const notificationLog = pgTable(
  "notification_log",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    channel: text("channel").notNull().default("email"),
    subject: text("subject"),
    recipients: text("recipients"),
    ok: boolean("ok").notNull().default(true),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Gönderimin şubesi (şube ayrımı, migration 0101): gün sonu e-postası, AsilPOS gün sonu, vardiya bildirimi ve şubeye
     * bağlı alıcının sabah e-postası; boş: işletme geneli (sabah ve haftalık e-postası, iş uyarıları) ve 0101'den önceki
     * kayıtlar. Ödemeler › Son gönderimler tek şube seçiliyken o şubenin ve şubesiz kayıtları gösterir
     */
    branchId: text("branch_id").references(() => branches.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("notification_log_key_uq").on(t.key), index("notification_log_sent_idx").on(t.sentAt)],
);

// ---------------------------------------------------------------- Günlük işler (Vercel Cron)
/**
 * Zamanlanmış işlerin her çalışması: başlarken "running", biterken sonucu yazılır. Beklenen günde satır yoksa iş
 * çalışmamış, "running"de kaldıysa yarıda kesilmiştir (işlev süresi doldu); zil, Genel bakış ve e-posta bunu söyler
 * (src/lib/job-health.ts). 90 günden eski satırlar iş başlarken silinir.
 */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: serial("id").primaryKey(),
    /** "kontrol": kontrol listesi ve karaoke personel e-postaları (src/lib/job-health.ts RunJobKey); düz metin sütun, göç yok */
    job: text("job", { enum: ["parasut", "gunluk", "kontrol"] }).notNull(),
    status: text("status", { enum: ["running", "ok", "partial", "error", "skipped"] }).notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Adımların kısa sonucu, ör. { sync: "today", digest: "sent", menu: "error" } (ekrandaki karşılıkları STEP_LABELS) */
    steps: jsonb("steps").$type<Record<string, string>>(),
    /** Hata ya da atlanma nedeni (en çok 500 karakter) */
    message: text("message"),
  },
  (t) => [index("job_runs_job_started_idx").on(t.job, t.startedAt)],
);

// ---------------------------------------------------------------- Hata kaydı
/**
 * Canlıdaki hataların kısa ömürlü kaydı (docs/HATA-KAYDI.md): sunucu hataları (`src/instrumentation.ts` ›
 * onRequestError), sunucu eylemlerinin beklenmeyen hataları (`attempt()`), tarayıcı hataları (`/api/hata`) ve CSP ihlal
 * raporları (`/api/csp-rapor`). Aynı hata tek satırdır (`fingerprint`): sayısı, ilk ve son görülüşü. Kişisel veri ve
 * anahtar taşımaz (istek gövdesi, çerez, başlık, sorgu dizgesi yok; metinler kısaltılıp temizlenir: src/lib/error-log.ts).
 * Kaynak başına günde en çok sınırlı sayıda yeni satır açılır; 30 günden eski satırları sabah işi siler. Yedeğe girmez.
 */
export const errorLog = pgTable(
  "error_log",
  {
    id: serial("id").primaryKey(),
    /** Hatanın özeti (kaynak, ad, sayıları atılmış ileti, yol): aynı hata aynı satırı artırır */
    fingerprint: text("fingerprint").notNull(),
    source: text("source", { enum: ["server", "action", "client", "csp"] }).notNull(),
    level: text("level", { enum: ["error", "warning"] }).notNull().default("error"),
    /** Hatanın adı (TypeError, PostgresError…) ya da CSP yönergesi */
    name: text("name"),
    message: text("message").notNull(),
    /** Sayfanın ya da yolun adresi (sorgu dizgesi yok) */
    path: text("path"),
    /** Bağlam: sayfa / API yolu / eylem, tarayıcı, CSP kaynağı */
    detail: text("detail"),
    /** Next'in hata kodu (hata ekranındaki "Hata kodu") */
    digest: text("digest"),
    /** Yığının ilk satırları (dosya yolları kısaltılmış) */
    stack: text("stack"),
    count: integer("count").notNull().default(1),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
    /** Yönetici "Çözüldü" dedi; hata yeniden görülürse boşalır */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("error_log_fingerprint_uq").on(t.fingerprint),
    index("error_log_last_seen_idx").on(t.lastSeen),
    index("error_log_source_first_idx").on(t.source, t.firstSeen),
    check("error_log_source_ck", sql`${t.source} in ('server','action','client','csp')`),
    check("error_log_level_ck", sql`${t.level} in ('error','warning')`),
    check("error_log_count_ck", sql`${t.count} > 0`),
  ],
);

// ---------------------------------------------------------------- Reçete değişiklik önerileri
/** Önerideki ve öneri anındaki reçete: satır adları da saklanır (malzeme sonra silinse ya da adı değişse de okunur) */
export type RecipeSnapshot = {
  note: string | null;
  items: { ingredientId: number; name: string; unit: string; qty: number; qtyExpr: string | null; note: string | null }[];
};

/**
 * Yeni ürün önerisinde önerilen ürün (yönetici onaylarken adı ve kategoriyi değiştirebilir; boy sabit). `price`:
 * personelin yazdığı satış fiyatı (KDV dahil, isteğe bağlı); onayda fiyat alanı bununla dolu gelir. Eski önerilerde yok.
 */
export type ProposedProduct = { name: string; size: "M" | "L" | "Tek"; categoryId: number; price?: number | null };

/**
 * Personelin reçete defterinden önerdiği değişiklik: yönetici önceki ve önerilen reçeteyi yan yana görür, onaylarsa
 * reçete `after` ile değişir. Kişi başına ürün başına en çok bir bekleyen öneri olur (yenisi onu günceller).
 * Yeni ürün önerisi (`kind = 'new'`) boy başına bir satırdır: ürün onaylanana kadar yoktur (`productId` boş,
 * `proposed` ad / boy / kategori, `before` boş reçete); yönetici satış fiyatını yazıp onaylayınca ürün açılır ve
 * `productId` ona bağlanır.
 */
export const recipeChangeRequests = pgTable(
  "recipe_change_requests",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id").references(() => products.id, { onDelete: "cascade" }),
    /** change: var olan ürünün reçetesi değişsin; new: menüde olmayan ürün eklensin */
    kind: text("kind", { enum: ["change", "new"] }).notNull().default("change"),
    /** Yalnız yeni ürün önerisinde */
    proposed: jsonb("proposed").$type<ProposedProduct>(),
    requestedBy: integer("requested_by").references(() => users.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name").notNull(),
    status: text("status", { enum: ["pending", "approved", "rejected", "withdrawn"] }).notNull().default("pending"),
    /** Öneri anındaki reçete: onayda bugünkü reçeteyle karşılaştırılır (arada değiştiyse yönetici uyarılır) */
    before: jsonb("before").$type<RecipeSnapshot>().notNull(),
    after: jsonb("after").$type<RecipeSnapshot>().notNull(),
    /** Personelin yöneticiye notu ("süt az geliyordu") */
    message: text("message"),
    /**
     * Personel öneriyi her güncellediğinde artar: yönetici yalnız ekranda gördüğü sürümü onaylar (seenVersion;
     * docs/ONAYLAR.md). Eski satırlar 1
     */
    version: integer("version").notNull().default(1),
    /** Yöneticinin notu (red gerekçesi ya da açıklama) */
    reviewNote: text("review_note"),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedByName: text("reviewed_by_name"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("recipe_change_requests_status_idx").on(t.status, t.createdAt),
    index("recipe_change_requests_product_idx").on(t.productId),
    // Yeni ürün önerisinde productId boş: boşlar birbirini engellemez; aynı ad + boy kuralı eylemde, danışma kilidiyle
    uniqueIndex("recipe_change_requests_pending_uq").on(t.productId, t.requestedBy).where(sql`status = 'pending'`),
    check(
      "recipe_change_requests_kind_ck",
      sql`(${t.kind} = 'change' and ${t.productId} is not null) or (${t.kind} = 'new' and ${t.proposed} is not null)`,
    ),
  ],
);

/**
 * Reçete geçmişi (docs/DONEM-KAPANISI.md › Reçete geçmişi): reçeteyi (satırlar ya da hazırlama notu) değiştiren her
 * kayıtta bir satır: kim, ne zaman, nereden, önceki ve sonraki reçete. Satır adları anlık görüntüde saklanır (malzeme
 * sonra silinse de okunur). Yalnız eklenir; ürün silinince geçmişi de gider.
 */
export const recipeVersions = pgTable(
  "recipe_versions",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** edit: ürün kartından; approval: personelin onaylanan önerisi; create: ürün açılırken yazılan ilk reçete */
    source: text("source", { enum: ["edit", "approval", "create"] }).notNull().default("edit"),
    before: jsonb("before").$type<RecipeSnapshot>().notNull(),
    after: jsonb("after").$type<RecipeSnapshot>().notNull(),
    /** Farkın tek satırlık özeti (summarizeDiff): liste bunu gösterir, ayrıntı açılınca fark hesaplanır */
    summary: text("summary").notNull(),
    changedBy: integer("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: text("changed_by_name").notNull(),
    /** Onaylanan öneride öneren personelin adı */
    requestedByName: text("requested_by_name"),
    createdAt: createdAt(),
  },
  (t) => [index("recipe_versions_product_idx").on(t.productId, t.createdAt)],
);

// ---------------------------------------------------------------- Kişisel hatırlatıcılar
/**
 * Her kullanıcının kendi hatırlatıcıları (personel de kullanır): yalnız sahibi görür. İşletmenin ödeme
 * hatırlatıcılarından (reminders) ayrıdır; sabah e-postasına ve Ödemeler ekranına girmez. dueDate sıradaki tarihtir;
 * tekrar eden "tamamlandı" işaretlenince bir sonraki döneme ilerler, tek seferlik kapanır (active = false).
 */
export const userReminders = pgTable(
  "user_reminders",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    note: text("note"),
    dueDate: text("due_date").notNull(),
    /** "HH:MM" (Türkiye saati); boşsa gün içinde herhangi bir saat */
    dueTime: text("due_time"),
    /** Aylık tekrarın günü (31 Ocak → 28 Şubat → 31 Mart) */
    anchorDate: text("anchor_date").notNull(),
    /**
     * Tekrarın saati ("HH:MM"; saatsizse boş): "1 saat sonra hatırlat" yalnız bu dönemin `dueTime`'ını kaydırır,
     * "Yaptım" sıradaki döneme bu saatle geçer. Önceden erteleme saati serinin saati oluyordu: 09:00'daki günlük
     * hatırlatma bir kez ertelenince her gün 10:05'te çalıyordu (denetim 21 Kasım #15). Eski satırlar `due_time` ile
     * dolduruldu (migration 0059)
     */
    anchorTime: text("anchor_time"),
    repeat: text("repeat", { enum: ["none", "daily", "weekly", "monthly"] }).notNull().default("none"),
    /**
     * Bilgisayarda çalan uyarı (4 Kasım 2026): "tek" bugünkü davranış (bir zil), "surekli" durdurulana kadar
     * (karaoke alarmı gibi), "yok" sessiz — bildirim yine çıkar. Eski satırlar "tek" ile gelir.
     */
    sound: text("sound", { enum: ["tek", "surekli", "yok"] }).notNull().default("tek"),
    /**
     * Hatırlatıcıyı kim kurdu: başkasına atanmışsa yöneticinin kimliği, kendi kurduysa boş. Sahibi `userId`'dir
     * ve yalnız o görür / tamamlar; atayan yalnız ekranda "Yönetici kurdu" diye görünür.
     */
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    active: boolean("active").notNull().default(true),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("user_reminders_user_idx").on(t.userId, t.active, t.dueDate)],
);

// ---------------------------------------------------------------- Karaoke
/**
 * Karaoke oturumları: laffogato.net'teki rezervasyonların panelde tutulan kopyası (source "site", externalId krk-…)
 * ve panelden açılan rezervasyonsuz sayaçlar (source "panel"). Eşitleme yalnız site satırlarının rezervasyon
 * alanlarını yazar; sayaç alanları (extraMinutes, endedAt) panelindir. Ayrıntı: docs/KARAOKE.md.
 */
export const karaokeSessions = pgTable(
  "karaoke_sessions",
  {
    id: serial("id").primaryKey(),
    externalId: text("external_id"),
    source: text("source", { enum: ["site", "panel"] }).notNull().default("site"),
    /** Başladığı gün (Türkiye), YYYY-MM-DD */
    date: text("date").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** Rezervasyonun bitişi; uzatma (extraMinutes) eklenmeden */
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    guests: integer("guests"),
    /** Müşterinin yalnızca adı (soyadı, telefon, e-posta panele gelmez) ya da sayacın etiketi */
    customerName: text("customer_name"),
    note: text("note"),
    status: text("status", { enum: ["requested", "confirmed", "cancelled"] }).notNull().default("confirmed"),
    paymentStatus: text("payment_status", { enum: ["none", "pending", "paid", "refunding", "refunded", "expired"] }).notNull().default("none"),
    /** Sitenin tuttuğu toplam (kuruş); yalnız yönetici görür */
    totalMinor: integer("total_minor"),
    /**
     * İptalin iade tutarı (kuruş; sitenin `refundMinor`'ı, 29 Ekim 2026): 0 hiçbir şey geri gitmedi, toplamdan küçük bir
     * kısmı, boş tamamı ya da bilinmiyor. Tutar gibi yalnız yönetici görür; personel ekranı yalnız türünü yazar
     */
    refundMinor: integer("refund_minor"),
    channel: text("channel"),
    /** Sitedeki satırın updatedAt değeri (bilgi için) */
    extUpdatedAt: text("ext_updated_at"),
    /** Sitede rezervasyonun yapıldığı an (sitenin createdAt'i): doluluk haritasının "kaç gün önceden"i. Sayaçta boş */
    bookedAt: timestamp("booked_at", { withTimezone: true }),
    /** İptal anı: eşitleme iptale geçişi görünce yazar (bilinmiyorsa boş); yeniden açılan rezervasyonda boşalır */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** Son eşitlemede ne oldu: zil ve bildirim metni buradan */
    lastEvent: text("last_event", { enum: ["created", "confirmed", "cancelled", "changed"] }),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    /** Panelde verilen ek süre (dakika) */
    extraMinutes: integer("extra_minutes").notNull().default(0),
    /** Erken bitirildi ya da süre dolunca "haber verdim" denildi: alarm susar */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedBy: text("ended_by"),
    /**
     * Misafir gelmedi: ne zaman ve kim işaretledi (docs/KARAOKE.md › Gelmedi). Panelindir; eşitleme yalnız başlangıç
     * değişince boşaltır (işaret konduğu saatindir: src/lib/karaoke/no-show.ts › noShowAtOf)
     */
    noShowAt: timestamp("no_show_at", { withTimezone: true }),
    noShowBy: text("no_show_by"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("karaoke_sessions_external_uq").on(t.externalId),
    index("karaoke_sessions_starts_idx").on(t.startsAt),
    index("karaoke_sessions_date_idx").on(t.date),
  ],
);

/**
 * Elle eklenen karaoke rezervasyonunun "bir gün kaldı" hatırlatma e-postası (docs/KARAOKE.md › Hatırlatma e-postası).
 * Misafirin adresi panelde yalnız burada, şifreli (AES-256-GCM, secret-box "karaoke-reminder") ve yalnız hatırlatma
 * gidene kadar durur: gönderilince, rezervasyon kaldırılınca / iptal edilince ya da gönderilemeden saati yaklaşınca adres
 * silinir, satır yalnız sonucuyla kalır (birkaç gün sonra o da silinir). Rezervasyonun kendisi sitededir: saat, ad ve
 * durum gönderim anında `karaoke_sessions`'tan (sitenin kimliğiyle) okunur. Yedeğe girmez (TABLE_RULES).
 */
export const karaokeReminders = pgTable(
  "karaoke_reminders",
  {
    /** Sitenin rezervasyon kimliği (`karaoke_sessions.external_id`); satır, kopya eşitlenmeden önce de yazılabilir */
    externalId: text("external_id").primaryKey(),
    /** Misafirin e-posta adresi, şifreli; iş bitince (gönderildi, vazgeçildi) boşalır */
    emailSealed: text("email_sealed"),
    status: text("status", { enum: ["pending", "sent", "skipped", "failed"] }).notNull().default("pending"),
    /** Vazgeçmenin ya da hatanın nedeni (adres taşımaz) */
    detail: text("detail"),
    attempts: integer("attempts").notNull().default(0),
    /** Bir çalışmanın gönderimi sahiplendiği an (iki tetikleyici aynı iletiyi iki kez göndermesin) */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    /** Gönderildiği ya da vazgeçildiği an */
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("karaoke_reminders_status_idx").on(t.status)],
);

// ---------------------------------------------------------------- Anlık bildirim (Web Push)
/**
 * Tarayıcı bildirim abonelikleri (cihaz başına bir satır). Gönderim yalnız aktif kullanıcıya ve aboneliği alırken
 * geçerli olan oturum sürümüyle yapılır: parola, rol ya da erişim değişince eski cihazlara bildirim gitmez. Bildirimin
 * içeriği (başlık, kısa metin) uçtan uca şifreli gider (RFC 8291); tutar ya da kişisel veri konmaz.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh"),
    auth: text("auth"),
    /** "Chrome · Windows" gibi; cihaz listesinde gösterilir */
    label: text("label"),
    sessionVersion: integer("session_version").notNull(),
    /** Yeni karaoke rezervasyonu, iptal ve saat değişikliği */
    karaoke: boolean("karaoke").notNull().default(true),
    /** Sabahları bugünün kişisel hatırlatıcıları */
    reminders: boolean("reminders").notNull().default(true),
    /**
     * laffogato.net'ten gelen yeni uygulama siparişi (bar ekranı, docs/SITE-SIPARIS.md). Boş: kişinin rolüne göre
     * (personel cihazında açık, yöneticininkinde kapalı); cihazda değiştirilince açık ya da kapalı yazılır.
     */
    orders: boolean("orders"),
    /**
     * Onay bildirimleri: yöneticiye ve isteğin şubesinin müdürüne personelin yeni açtığı istek (src/server/staff-requests/push.ts;
     * docs/ONAYLAR.md), mağazanın onay bekleyen belgesi. Cihazdaki "Onay bildirimleri" anahtarı yöneticide bunu, müdürde
     * `managerApprovals`'ı yazar. Kendi isteğinin sonucunda seçime yalnız yöneticide bakılır: müdür ve personel kapalıyken de alır
     */
    approvals: boolean("approvals").notNull().default(true),
    /**
     * Müdürün "Onay bildirimleri" seçimi. Ayrı sütun: 27 Aralık 2026'ya dek anahtar yalnız yöneticide görünürdü; müdürün
     * kaydında kalmış kapalı `approvals` onun seçimi değildir (yöneticiyken kapatmış ya da cihaz önceden bir yöneticinindi)
     */
    managerApprovals: boolean("manager_approvals").notNull().default(true),
    /** Kontrol listesi hatırlatması (docs/KONTROL-LISTELERI.md § 6): cihazda açılmadıkça gitmez; hatırlatma e-postası buna bakmaz */
    checklists: boolean("checklists").notNull().default(false),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    failures: integer("failures").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);
