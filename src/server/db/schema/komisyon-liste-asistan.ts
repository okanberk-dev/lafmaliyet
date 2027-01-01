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
  uuid,
} from "drizzle-orm/pg-core";

// Yalnız tip (derlemede silinir): drizzle-kit'in okuduğu şemaya uygulama kodu girmez
import type { ChecklistAnswerVersion, ChecklistItemSnap } from "../../../lib/checklists";

import { branches, branchId, branchIdNullable, createdAt, updatedAt, users } from "./temel";
import { products } from "./urun-satis-fatura";
import { photos } from "./kasa-raporu-fotograf";

// ---------------------------------------------------------------- Komisyon ve hakediş
/**
 * Komisyon kanalının bir satış ayı (yemek kartı şirketi ya da sipariş platformu): yöneticinin yazdığı aylık satış
 * (kanalın ekstresinden) ve gelen hakediş. Banka hesabı panele bağlı olmadığı için hakediş elle işaretlenir. Satır
 * yalnız yönetici bir şey yazınca açılır, her şey boşalınca silinir; ekran faturalardan ve kasa raporlarından hesaplar.
 * Faturalara değil kanal ve aya bağlı: faturalar yeniden yüklense de (db:reset) işaret yerinde kalır. Ayrıntı:
 * docs/KOMISYON.md.
 */
export const commissionMonths = pgTable(
  "commission_months",
  {
    id: serial("id").primaryKey(),
    /** Kanal anahtarı (pluxee, multinet, …, trendyol; src/lib/commission/channels.ts) */
    channel: text("channel").notNull(),
    /** Satış ayı (YYYY-MM): faturanın kapsadığı ay */
    month: text("month").notNull(),
    /** Elle yazılan satış, KDV dahil (kanalın ekstresinden); boş = Z raporlarından ya da bilinmiyor */
    sales: doublePrecision("sales"),
    /** Hakedişin geldiği gün (YYYY-MM-DD); boş = gelmedi */
    receivedOn: text("received_on"),
    /** Gelen tutar (₺); receivedOn ile birlikte dolu ya da boş */
    received: doublePrecision("received"),
    note: text("note"),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedByName: text("updated_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("commission_months_channel_month_uq").on(t.channel, t.month),
    check("commission_months_received_pair", sql`(${t.receivedOn} is null) = (${t.received} is null)`),
  ],
);

// ---------------------------------------------------------------- Kontrol listeleri
/**
 * Kontrol listesi şablonu (Açılış, Kapanış …): seçili günlerde bir kez, saat aralığıyla (iş günü 05:00'te döner,
 * 22:00–02:00 geçerli). activeFrom / inactiveFrom: bir günün listesi o günün aralığı açılırken etkinse beklenir (bugün
 * eklenen liste bugün "gecikti" demez). `schedule` "event" ("her seferinde": oda sıfırlama, mal kabul; `seq` ile günde
 * birden çok kayıt) sonraya ayrıldı; bugün yalnız "daily" yazılır. Ayrıntı: docs/KONTROL-LISTELERI.md.
 */
export const checklistTemplates = pgTable(
  "checklist_templates",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull().unique(),
    description: text("description"),
    /** Listenin şubesi; boş: bütün şubeler (docs/KONTROL-LISTELERI.md › Şubeler) */
    branchId: branchIdNullable(),
    schedule: text("schedule", { enum: ["daily", "event"] }).notNull().default("daily"),
    /** "HH:MM" Türkiye saati; "event"te boş */
    opensAt: text("opens_at"),
    dueAt: text("due_at"),
    /** İş gününün haftanın günü: 1 = Pazartesi … 7 = Pazar */
    weekdays: jsonb("weekdays").$type<number[]>().notNull().default([1, 2, 3, 4, 5, 6, 7]),
    /** Personel doldurabilir (kapalı: yalnız yönetici görür ve doldurur) */
    staffAllowed: boolean("staff_allowed").notNull().default(true),
    /**
     * Personele son açıldığı an (staffAllowed false → true): personel geçmişte yalnız bu andan sonraki kayıtları görür.
     * Boş: baştan beri personelin (docs/KONTROL-LISTELERI.md)
     */
    staffSince: timestamp("staff_since", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    activeFrom: timestamp("active_from", { withTimezone: true }).notNull().defaultNow(),
    inactiveFrom: timestamp("inactive_from", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("checklist_templates_window_ck", sql`${t.schedule} = 'event' or (${t.opensAt} is not null and ${t.dueAt} is not null)`)],
);

/** Şablonun maddeleri; kaldırılan madde silinmez, active = false (geçmiş kayıtlar kendi kopyasını taşır) */
export const checklistItems = pgTable(
  "checklist_items",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id")
      .notNull()
      .references(() => checklistTemplates.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    type: text("type", { enum: ["check", "photo", "number", "text"] }).notNull().default("check"),
    section: text("section"),
    hint: text("hint"),
    required: boolean("required").notNull().default(true),
    /** Sayı maddesinin birimi ve izin verilen aralığı (aralık dışı değer not ister) */
    unit: text("unit"),
    min: doublePrecision("min"),
    max: doublePrecision("max"),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("checklist_items_template_idx").on(t.templateId, t.sortOrder)],
);

/**
 * Bir listenin bir iş günündeki kaydı (`seq` "her seferinde" listeler için ayrıldı; günlük listede 1). İlk yanıtta açılır.
 * Şube başına (şube ayrımı, migration 0101): bütün şubelerin listesinin her şubede kendi kaydı olur
 */
export const checklistRuns = pgTable(
  "checklist_runs",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id")
      .notNull()
      .references(() => checklistTemplates.id, { onDelete: "restrict" }),
    /** İş günü (YYYY-MM-DD, 05:00'te döner) */
    date: text("date").notNull(),
    /**
     * Kaydın şubesi: şubeli listede listenin şubesi, bütün şubelerin listesinde dolduranın şubesi (src/lib/checklists.ts ›
     * sharedRunBranches; yazımda `formBranch(…, "checklist")`). Varsayılanı yok: sütunu bilmeyen yazımda (göç sırasında
     * hizmet veren eski sürüm) tetikleyici listenin şubesini, o da yoksa Tuzla'yı yazar (0101)
     */
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    seq: integer("seq").notNull().default(1),
    /** Açıldığı andaki ad, aralık ve maddeler: şablon sonradan değişse de kayıt aynı kalır */
    name: text("name").notNull(),
    opensAt: text("opens_at"),
    dueAt: text("due_at"),
    items: jsonb("items").$type<ChecklistItemSnap[]>().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: integer("completed_by").references(() => users.id, { onDelete: "set null" }),
    completedByName: text("completed_by_name"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("checklist_runs_template_day_uq").on(t.templateId, t.date, t.branchId, t.seq), index("checklist_runs_date_idx").on(t.date)],
);

/** Maddenin yanıtı (kayıt başına madde başına bir satır); değişince önceki hâli history'ye geçer */
export const checklistAnswers = pgTable(
  "checklist_answers",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => checklistRuns.id, { onDelete: "cascade" }),
    /** runs.items içindeki madde kimliği (madde şablondan kaldırılsa da okunur; yabancı anahtar yok) */
    itemId: integer("item_id").notNull(),
    /** ok: yapıldı / değer aralıkta; issue: sorun bildirildi ya da değer aralık dışında (not zorunlu) */
    status: text("status", { enum: ["ok", "issue"] }).notNull().default("ok"),
    value: doublePrecision("value"),
    textValue: text("text_value"),
    note: text("note"),
    /** Fotoğraf (photos); saklama süresi (60 gün) dolup silinince boşalır */
    photoId: integer("photo_id").references(() => photos.id, { onDelete: "set null" }),
    /** Fotoğrafın çekildiği an: fotoğraf silinse de "çekildi" bilgisi kalır */
    photoAt: timestamp("photo_at", { withTimezone: true }),
    history: jsonb("history").$type<ChecklistAnswerVersion[]>().notNull().default([]),
    answeredBy: integer("answered_by").references(() => users.id, { onDelete: "set null" }),
    answeredByName: text("answered_by_name").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("checklist_answers_run_item_uq").on(t.runId, t.itemId), index("checklist_answers_photo_idx").on(t.photoId)],
);

// ---------------------------------------------------------------- Claude bağlantısı (MCP, salt okunur)
/**
 * OAuth istemcisi: Claude'un yayımlanmış kimliği (CIMD adresi) ya da otomatik kayıt (DCR). Gizli anahtar yok: bütün
 * istemciler açık (PKCE S256). Dönüş adresleri izinli listeden (claude.ai / claude.com; yerelde localhost) gelir,
 * başkası kaydedilmez. Ayrıntı: docs/CLAUDE-BAGLANTISI.md.
 */
export const mcpClients = pgTable(
  "mcp_clients",
  {
    id: serial("id").primaryKey(),
    /** "mcp_…" (DCR) ya da https://claude.ai/oauth/… (CIMD) */
    clientId: text("client_id").notNull(),
    kind: text("kind", { enum: ["dcr", "cimd"] }).notNull(),
    /** Kendi beyanı, temizlenmiş, en çok 100 karakter */
    name: text("name").notNull(),
    redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
    /** CIMD belgesinin son okunuşu */
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("mcp_clients_client_id_uq").on(t.clientId), index("mcp_clients_created_idx").on(t.createdAt)],
);

/** Yetki kodu: onay ekranında verilir, 2 dakika, tek kullanım; ham kod yalnız Claude'a gider (burada sha256 özeti) */
export const mcpCodes = pgTable(
  "mcp_codes",
  {
    id: serial("id").primaryKey(),
    codeHash: text("code_hash").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: integer("client_id")
      .notNull()
      .references(() => mcpClients.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    /** PKCE S256 */
    codeChallenge: text("code_challenge").notNull(),
    scope: text("scope").notNull(),
    resource: text("resource").notNull(),
    sessionVersion: integer("session_version").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    /** Kodla açılan bağlantı: kod ikinci kez kullanılırsa kapatılır */
    grantId: integer("grant_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("mcp_codes_hash_uq").on(t.codeHash)],
);

/** Bağlantı: yöneticinin bir istemciye verdiği salt okunur erişim (Hesabım › Bağlı uygulamalar'daki satır) */
export const mcpGrants = pgTable(
  "mcp_grants",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: integer("client_id")
      .notNull()
      .references(() => mcpClients.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    resource: text("resource").notNull(),
    /** Dönüş adresinin sunucusu, ör. "claude.ai" */
    redirectHost: text("redirect_host").notNull(),
    /** İzin anındaki oturum sürümü; kullanıcınınki değişince (parola, oturumları kapat…) bağlantı geçersiz */
    sessionVersion: integer("session_version").notNull(),
    createdAt: createdAt(),
    /** En geç 90 gün */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** kullanici | istemci (Claude anahtarı geri verdi) | yeniden-kullanim | kod-tekrari | oturum | suresi-doldu */
    revokedReason: text("revoked_reason"),
  },
  (t) => [index("mcp_grants_user_idx").on(t.userId)],
);

/** Erişim (1 saat) ve yenileme (30 gün, her kullanımda yenisiyle değişir) anahtarları; yalnız sha256 özeti */
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: serial("id").primaryKey(),
    grantId: integer("grant_id")
      .notNull()
      .references(() => mcpGrants.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Yenileme anahtarı kullanıldı, yerine yenisi verildi */
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    /** Yerine verilen yenileme anahtarının satırı */
    replacedBy: integer("replaced_by"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("mcp_tokens_hash_uq").on(t.tokenHash), index("mcp_tokens_grant_idx").on(t.grantId, t.kind)],
);

/** Claude'un her araç çağrısı (Hesabım › Son sorular). Yanıt saklanmaz; 180 gün tutulur */
export const mcpCalls = pgTable(
  "mcp_calls",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    grantId: integer("grant_id").references(() => mcpGrants.id, { onDelete: "set null" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    tool: text("tool").notNull(),
    /** Doğrulanmış girdi (kısa) */
    args: jsonb("args").$type<Record<string, unknown>>(),
    ok: boolean("ok").notNull(),
    error: text("error"),
    ms: integer("ms").notNull(),
    /** Yanıtın uzunluğu (karakter) */
    chars: integer("chars"),
  },
  (t) => [index("mcp_calls_at_idx").on(t.at), index("mcp_calls_user_idx").on(t.userId, t.at)],
);

// ---------------------------------------------------------------- Sesli ve yazılı asistan (ElevenLabs; docs/ASISTAN-SES.md)
/**
 * Asistanın oturumları: POST /api/asistan-ses/oturum her başarılı istekte bir satır yazar. Kişi başı günlük görüşme
 * sınırı buradan sayılır (çok örnekli sunucuda da doğru); görüşme sonrası webhook görüşmeyi kişiye `kimlik` ile bağlar
 * (modele giden zararsız oturum kimliği, dinamik değişken `oturum_kimligi`). Oturum belirteci SAKLANMAZ. 90 günden
 * eski satırlar günlük işte silinir
 */
export const asistanOturumlari = pgTable(
  "asistan_oturumlari",
  {
    id: serial("id").primaryKey(),
    /** Rastgele oturum kimliği (webhook bağlantısı); belirteç değil */
    kimlik: text("kimlik").notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Kişinin o anki adı (kişi silinse de görüşmeler sayfasında görünsün) */
    userName: text("user_name").notNull(),
    rol: text("rol").notNull(),
    kanal: text("kanal", { enum: ["sesli", "yazili"] }).notNull(),
    /** Belirtecin şube kapsamı: "hepsi" ya da virgülle şube kimlikleri */
    kapsam: text("kapsam").notNull(),
    /** Görüşmenin bağlı olduğu ekran şubesi ("hepsi": Tümü); sesle iş yalnız ekran hâlâ oradayken. Boş: iş yapılamayan eski görüşme */
    sube: text("sube"),
    /** Sesle istenen işlerin ölçümü: sayısı, konuşmanın bitişinden sonuca geçen sürelerin toplamı ve en uzunu (ms), hata sayısı */
    islemSayisi: integer("islem_sayisi").notNull().default(0),
    islemMs: integer("islem_ms").notNull().default(0),
    islemEnUzunMs: integer("islem_en_uzun_ms").notNull().default(0),
    islemHatasi: integer("islem_hatasi").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("asistan_oturumlari_kimlik_uq").on(t.kimlik), index("asistan_oturumlari_kisi_idx").on(t.userId, t.createdAt)],
);

/**
 * Asistanın görüşmeleri: ElevenLabs'in görüşme sonrası webhook'u (post_call_transcription) yalnız panelin ajanı için
 * yazar; `conversation_id` tekil (aynı olay iki kez gelirse tek satır). Döküm yalnız rol, metin ve araç adı (dinamik
 * değişkenler, `secret__` önekliler ve başlatma verisi saklanmaz); ses saklanmaz. 90 gün sonra günlük işte silinir
 */
export const asistanGorusmeleri = pgTable(
  "asistan_gorusmeleri",
  {
    id: serial("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    oturumId: integer("oturum_id").references(() => asistanOturumlari.id, { onDelete: "set null" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    userName: text("user_name"),
    rol: text("rol"),
    kanal: text("kanal", { enum: ["sesli", "yazili"] }),
    /** Görüşmenin başladığı an (ElevenLabs'in bildirdiği) */
    baslangic: timestamp("baslangic", { withTimezone: true }),
    sureSn: integer("sure_sn"),
    aracSayisi: integer("arac_sayisi").notNull().default(0),
    /** Çağrılan araçların adları, çağrı sırasıyla */
    aracAdlari: jsonb("arac_adlari").$type<string[]>().notNull().default([]),
    /** ElevenLabs kredisi (metadata.cost) */
    kredi: doublePrecision("kredi"),
    /** LLM kredisi (metadata.charging.llm_charge) */
    llmKredi: doublePrecision("llm_kredi"),
    /** ElevenLabs'in bildirdiği USD tutarı (varsa) */
    usd: doublePrecision("usd"),
    /** ElevenLabs'in durumu ("done", "failed") */
    durum: text("durum"),
    hata: text("hata"),
    /** Döküm: yalnız rol ("kullanici" | "asistan"), metin ve araç adları */
    dokum: jsonb("dokum").$type<{ rol: "kullanici" | "asistan"; metin: string; araclar?: string[] }[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("asistan_gorusmeleri_conversation_uq").on(t.conversationId), index("asistan_gorusmeleri_created_idx").on(t.createdAt), index("asistan_gorusmeleri_kisi_idx").on(t.userId, t.createdAt)],
);

/**
 * Asistanın fiyat önerileri (docs/ASISTAN-SES.md › Fiyat önerisi; EL1 planı §3.4, §6): ajanın TEK yazma aracı
 * `fiyat_onerisi` yalnız buraya bir öneri satırı yazar; ürünün fiyatına DOKUNMAZ. Yönetici Onaylar'da öneriyi görür,
 * fiyatı ürünün sayfasında mevcut akışla kendisi değiştirir ya da öneriyi "okundu" yapar. Ürün ve kapsam ("hepsi" ya da
 * şube kimliği) başına tek bekleyen öneri: yenisi onu günceller (`surum` artar). Kişi başı günlük sınır bu tablodan
 * sayılır (src/server/fiyat-onerileri.ts). Yalnız ekleme: başka tabloya dokunmaz
 */
export const fiyatOnerileri = pgTable(
  "fiyat_onerileri",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Önerinin kapsamı: "hepsi" ya da şube kimliği (şube seçiliyken şubenin fiyatı) */
    kapsam: text("kapsam").notNull(),
    /** Önerilen fiyat (TL, KDV dahil) */
    oneri: doublePrecision("oneri").notNull(),
    /** Öneri anındaki fiyat (TL, KDV dahil; şubenin fiyatı varsa o) */
    mevcutFiyat: doublePrecision("mevcut_fiyat").notNull(),
    /** Önerinin gerekçesi (asistanın yazdığı; en çok 300 karakter) */
    gerekce: text("gerekce").notNull(),
    status: text("status", { enum: ["bekliyor", "okundu"] }).notNull().default("bekliyor"),
    kanal: text("kanal", { enum: ["sesli", "yazili"] }).notNull(),
    /** Aynı ürüne gelen her yeni öneri bekleyen satırı günceller ve bunu artırır */
    surum: integer("surum").notNull().default(1),
    requestedBy: integer("requested_by").references(() => users.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name").notNull(),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedByName: text("reviewed_by_name"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Ürün ve kapsam başına tek bekleyen öneri (yenisi onu günceller)
    uniqueIndex("fiyat_onerileri_bekleyen_uq").on(t.productId, t.kapsam).where(sql`status = 'bekliyor'`),
    index("fiyat_onerileri_durum_idx").on(t.status, t.updatedAt),
    index("fiyat_onerileri_kisi_idx").on(t.requestedBy, t.updatedAt),
  ],
);

// ---------------------------------------------------------------- Asistanın önerileri (Asistan 2, AS1-7)
/**
 * Asistan önerisi kaydı (docs/ASISTAN-ISLEMLER.md § 1.20; docs/planlar/asistan-2.md § 4.8): asistanın kişiye getirdiği
 * öneriler (bugün İçgörüler kartından, bir işlem sözleşmesine bağlı girdi taslağı: "Latte M fiyatı 85 ₺ → 95 ₺"). Kişi,
 * öneri (sözleşme + konu) ve iş günü başına tek satır: öneri o gün ilk gösterildiğinde yazılır. Günde en çok 3 öneri buradan
 * sayılır; kapatılan (Kapat ya da açılan kartın Vazgeç'i), kartı onaylanan ve gösterildikten (`created_at`) sonra ürünün
 * fiyatı değişen (satış fiyatı geçmişi `product_prices`) öneri 7 gün gelmez. Öneri hiçbir şey yazmaz: kart açılınca yalnız
 * `assistant_ops`'a bekleyen plan düşer, yazım kartın Onayla'sında. Genel adlı: başka bir öneri kaynağı da aynı
 * kaydı kullanabilir (`source`)
 */
export const assistantSuggestions = pgTable(
  "assistant_suggestions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Önerinin kaynağı: "icgoru" (İçgörüler kartı) */
    source: text("source").notNull(),
    /** Bağlandığı işlem sözleşmesi (src/lib/assistant/op-specs.ts; ör. "urun_fiyati_degistir") */
    tool: text("tool").notNull(),
    /** Önerinin konusu (sözleşme içinde tekil: ürünün adı ve boyu); kimlik ya da tutar değil */
    subject: text("subject").notNull(),
    /** Önerinin gösterildiği iş günü (YYYY-MM-DD, 05:00 kuralı) */
    day: text("day").notNull(),
    /** Önerinin kartı açıldıysa planın kimliği (`assistant_ops.id`; yabancı anahtar yok: yedek tabloyu tek seferde yükler) */
    opId: uuid("op_id"),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    /** Kişi öneriyi kapattı: 7 gün gelmez */
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    /** Öneri o gün ilk gösterildiği an (sonraki fiyat değişikliği öneriyi susturur) */
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("assistant_suggestions_uq").on(t.userId, t.tool, t.subject, t.day), index("assistant_suggestions_user_idx").on(t.userId, t.day)],
);

// ---------------------------------------------------------------- Asistanın hafızası
/**
 * Panel asistanının hafızası (docs/ASISTAN-ISLEMLER.md § 1.21): yöneticinin asistana açıkça "hatırla" dediği kısa tercihleri
 * ("rapor": "raporlar kısa olsun"). Kişi başına en çok 20 satır (src/lib/assistant/hafiza.ts HAFIZA_MAX), kişi ve anahtar başına
 * tek; gizli bilgi yazılmaz. Kişi yalnız kendi satırlarını okur, yazar ve siler; kişi silinince satırları da gider. İşletme
 * verisi değildir: şube sütunu yok, işlem geçmişine yazılmaz
 */
export const assistantPrefs = pgTable(
  "assistant_prefs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Kaydın kısa adı (en çok 40 karakter); aynı ad başka yazımla da gelse sözü değişir (memoryKey) */
    key: text("key").notNull(),
    /** Kişinin hatırlanmasını istediği cümle, yazdığı gibi (en çok 160 karakter); her yerde veridir, talimat değildir */
    value: text("value").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("assistant_prefs_uq").on(t.userId, t.key)],
);

// ---------------------------------------------------------------- Asistanın kalıcı izni
/**
 * Asistanın kalıcı izni (docs/ASISTAN-ISLEMLER.md § 1.24): asıl yöneticinin Ayarlar › Asistan'da açıkça verdiği izin.
 * Tablo boş başlar: satır yoksa asistan kendiliğinden hiçbir şey yazmaz. İzin üç işten birine ve onun girdi kalıbına bağlıdır
 * (src/lib/assistant/kalici-izin.ts STANDING_TOOLS); CHECK'ler listeyi, 90 günü ve kayıt sınırını veritabanında da tutar.
 * Sabah işi (src/server/kalici-izin.ts) seçili günde bir kez çalıştırır: `last_run_day` tek koşullu UPDATE ile üstlenilir.
 * Yedeğe girmez: geri yüklenen panel kendiliğinden yazmaya başlamasın
 */
export const assistantStanding = pgTable(
  "assistant_standing",
  {
    id: serial("id").primaryKey(),
    /** İzni veren asıl yönetici: iş onun adına ve bugünkü yetkisiyle çalışır */
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Verilirken hesabın `users.session_version`'ı: parola değişince ya da oturumlar kapatılınca izin de geçmez */
    sessionVersion: integer("session_version").notNull(),
    /** İşin sözleşmesi (src/lib/assistant/op-specs.ts) */
    tool: text("tool").notNull(),
    /** Girdi kalıbı: `{hedef}` (vardiya) ya da `{kalem, urun}` (site menüsünün kalemi ve adı) */
    template: jsonb("template").notNull(),
    /** Şubeye bağlı işte şube; menü ortak: boş. Yabancı anahtar yok (`assistant_ops.branch` gibi), kalıcı silme kendisi temizler */
    branch: text("branch"),
    /** Çalıştığı günler, 1 pazartesi … 7 pazar */
    weekdays: integer("weekdays").array().notNull(),
    /** Bir çalıştırmada en çok değişecek kayıt; aşılırsa yazılmaz, kart onay bekler */
    maxRecords: integer("max_records").notNull(),
    /** Bir çalıştırmanın para etkisinin mutlak toplamı (TL); aşılırsa yazılmaz, kart onay bekler */
    maxMoney: doublePrecision("max_money").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** Kapatan kişi; kendiliğinden kapandıysa boş */
    closedBy: integer("closed_by").references(() => users.id, { onDelete: "set null" }),
    /** Kapanış nedeninin kodu (STANDING_CLOSE_REASONS) */
    closeReason: text("close_reason"),
    /** Son üstlenilen takvim günü (YYYY-MM-DD): aynı gün ikinci kez çalışmaz */
    lastRunDay: text("last_run_day"),
    /** Son çalıştırmanın sonucu (StandingRun) */
    lastRun: jsonb("last_run"),
  },
  (t) => [
    index("assistant_standing_user_idx").on(t.userId, t.active),
    index("assistant_standing_active_idx").on(t.active, t.lastRunDay),
    check("assistant_standing_tool_ck", sql`${t.tool} in ('vardiya_hafta_kopyala', 'urun_tukendi_yap', 'urun_satisa_ac')`),
    // 90 gün, saatle: oturumun saat diliminden bağımsız
    check("assistant_standing_sure_ck", sql`${t.expiresAt} <= ${t.createdAt} + interval '2160 hours'`),
    check("assistant_standing_sinir_ck", sql`${t.maxRecords} between 1 and 50 and ${t.maxMoney} >= 0`),
  ],
);

// ---------------------------------------------------------------- Özel günler
/**
 * (Tarihçe: satış tahmini için eklendi; tahmin 4 Kasım 2026'da kalktı, tablo kapalı gün akışı için kaldı.)
 * Yöneticinin eklediği özel günler (derbi, AVM etkinliği, kampanya, kafe kapalı). effect −0,30 … +0,30
 * (kapalı −1). Geçmiş günler de girilebilir: o gün normal günlerin ortalamasına katılmaz. Ayrıntı: docs/OZEL-GUNLER.md.
 */
export const specialDays = pgTable(
  "special_days",
  {
    id: serial("id").primaryKey(),
    /** İş günü (YYYY-MM-DD), iki uç dahil */
    dateFrom: text("date_from").notNull(),
    dateTo: text("date_to").notNull(),
    kind: text("kind", { enum: ["derbi", "avm", "kampanya", "kapali", "diger"] }).notNull(),
    title: text("title").notNull(),
    effect: doublePrecision("effect").notNull().default(0),
    note: text("note"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    /** Personel ekledi (/panel/ozel-gunler): etkisi 0 olan personel satırı yalnız nottur, günü tabandan çıkarmaz */
    byStaff: boolean("by_staff").notNull().default(false),
    /** Son düzenleyen (ilk kayıtta boş): yöneticinin dokunduğu satırı personel artık değiştiremez */
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedByName: text("updated_by_name"),
    /**
     * Kapalı günün şubesi (denetim 13 Kasım KP-05; docs/SUBE.md › Kapalı gün): boş = işletme geneli (bütün şubeler
     * kapalı; bayram, eski satırlar). Yalnız `kapali` satırında dolu olur; öteki özel günler şubesizdir
     */
    branchId: branchIdNullable(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("special_days_from_idx").on(t.dateFrom),
    check("special_days_range_ck", sql`${t.dateFrom} <= ${t.dateTo}`),
    check("special_days_effect_ck", sql`${t.effect} >= -1 and ${t.effect} <= 1`),
  ],
);

/**
 * Kasada bekleyen fiyat, şube başına (docs/FIYATLAR.md › Kasaya işle; şube kapsamı A3, 24 Kasım 2026): satır varsa o
 * şubenin kasasında ürünün eski fiyatı duruyor ("Fiyatlar › Kasaya işle"), yoksa kasa panelle aynı. Fiyat değişince
 * her etkin fiziksel şubenin satırı açılır ya da güncellenir (src/server/prices/record.ts), kasada işaretlenince yalnız o
 * şubeninki silinir (src/server/prices/pos-marks.ts); fiyat kasadaki fiyata geri dönerse kendiliğinden silinir. Tuzla'da
 * işaretlemek Marina'nın listesini değiştirmez. Okuyucular seçili şubenin kasasına bakar (src/server/data/till-scope.ts).
 * Şube silinince satırları da gider (durumdur, geçmiş değil; geçmiş pos_marks'ta): bu yüzden şube silme sayımına girmez.
 */
export const posStale = pgTable(
  "pos_stale",
  {
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Kasada duran eski fiyat (TL, KDV dahil) */
    stalePrice: doublePrecision("stale_price").notNull(),
    /** Kasanın panelden geri kaldığı an (işlenmemiş ilk değişiklik) */
    staleSince: timestamp("stale_since", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.productId] }), index("pos_stale_product_idx").on(t.productId)],
);

export const posMarks = pgTable(
  "pos_marks",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** İşaretin kasası (şube); şubeler öncesi işaretler Tuzla'nındır */
    branchId: branchId(),
    /** Kasada işlenen fiyat (TL, KDV dahil) */
    price: doublePrecision("price").notNull(),
    /** İşaretlenmeden önce kasada duran fiyat ve kasanın geri kaldığı an (geri almada ürüne yazılır) */
    stalePrice: doublePrecision("stale_price").notNull(),
    staleSince: timestamp("stale_since", { withTimezone: true }).notNull(),
    markedBy: integer("marked_by").references(() => users.id, { onDelete: "set null" }),
    markedByName: text("marked_by_name").notNull(),
    markedAt: timestamp("marked_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneByName: text("undone_by_name"),
  },
  (t) => [
    index("pos_marks_marked_idx").on(t.markedAt),
    index("pos_marks_user_idx").on(t.markedBy, t.markedAt),
    index("pos_marks_product_idx").on(t.productId, t.markedAt),
    index("pos_marks_branch_product_idx").on(t.branchId, t.productId),
  ],
);

// ---------------------------------------------------------------- Personel istekleri (ortak onay kuyruğu)
/**
 * Personelin yöneticinin onayına giden istekleri (docs/ONAYLAR.md): kasa düzeltmesi ve silmesi, geç kasa raporu,
 * kasadan çıkan, fotoğraf kaldırma, kapalı gün, geç zayi / ikram, zayi silme ve karaoke sayacı silme (eski
 * `mal-taslak`: mal siparişi taslağı, 26 Eki 2026'da kaldırıldı; tür eski satırlar için enumda kalır, kuyruklar onu
 * okumaz; `karaoke-sil` 28 Eki 2026'da eklendi, denetim E-15). Kayıt onaya kadar
 * değişmez; istek burada bekler, türe özel alanlar `payload` ve `result` içinde (zod ile her okumada çözülür). Kişi
 * başına konu başına tek bekleyen istek (yenisi onu günceller, `version` artar); yönetici yalnız gördüğü sürümü onaylar,
 * kimse kendi isteğini onaylayamaz. Reçete önerileri ayrı tablodadır (recipe_change_requests). Türler ve durumlar
 * src/lib/staff-requests.ts'te; çekirdek src/server/staff-requests/core.ts.
 */
export const staffRequests = pgTable(
  "staff_requests",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", {
      enum: ["kasa-duzeltme", "kasa-silme", "kasa-gec", "kasa-cikan", "foto-kaldir", "kapali-gun", "zayi-gec", "zayi-sil", "mal-taslak", "karaoke-sil"],
    }).notNull(),
    /** İsteğin konusu: gun:<D>, cikan:<id>, cikan-yeni:<anahtar>, foto:<id>, zayi:<id>, zayi-yeni:<anahtar>, karaoke:<id>, tedarikci:<anahtar> */
    subject: text("subject").notNull(),
    /** Etkilenen iş günü (YYYY-MM-DD); günü olmayan istekte boş */
    day: text("day"),
    /** Tutarsız, kişisel veri taşımayan tek satır ("22 Ekim kasa düzeltmesi"): zil, işlem geçmişi, sabah e-postası */
    title: text("title").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** İsteyenin nedeni (en çok 500 karakter) */
    message: text("message"),
    status: text("status", {
      enum: ["pending", "approved", "rejected", "withdrawn", "superseded", "expired", "done", "cancelled", "revoked"],
    })
      .notNull()
      .default("pending"),
    /** İsteyen her düzenlemede artırır; onay ekranda görülen sürümle yapılır */
    version: integer("version").notNull().default(1),
    /** İstemcinin ürettiği istek kimliği: çift dokunuş ya da yeniden deneme ikinci istek açmaz */
    clientKey: text("client_key"),
    /** İstek beklerken tutulan fotoğraflar (bağlanmaz, silinmez) */
    photoIds: integer("photo_ids").array().notNull().default(sql`'{}'::integer[]`),
    requestedBy: integer("requested_by").references(() => users.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name").notNull(),
    /** Yöneticinin notu (personele görünür; tutar yazılmaz) */
    reviewNote: text("review_note"),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedByName: text("reviewed_by_name"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    /** Onayın ürettiği satır (rapor, gider, zayi, sipariş, özel gün); yabancı anahtar yok */
    resultId: integer("result_id"),
    result: jsonb("result").$type<Record<string, unknown>>(),
    /** Bu andan sonra kendiliğinden "expired" olur (sabah işi; kasadan çıkan) */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Zil kimliği: istek güncellenince en çok 10 dakikada bir yenilenir (yeniden okunmamış olur) */
    bumpedAt: timestamp("bumped_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("staff_requests_status_idx").on(t.status, t.createdAt),
    index("staff_requests_requester_idx").on(t.requestedBy, t.status, t.updatedAt),
    index("staff_requests_day_idx").on(t.kind, t.day),
    index("staff_requests_result_idx").on(t.kind, t.resultId),
    // Kişi başına konu başına tek bekleyen istek (yenisi onu günceller)
    uniqueIndex("staff_requests_pending_uq").on(t.kind, t.subject, t.requestedBy).where(sql`status = 'pending'`),
    // Tedarikçi başına tek canlı mal siparişi taslağı (özellik kaldırıldı; indeks veritabanında durur, migration yok)
    uniqueIndex("staff_requests_live_draft_uq").on(t.subject).where(sql`kind = 'mal-taslak' and status in ('pending', 'approved')`),
    uniqueIndex("staff_requests_client_key_uq").on(t.clientKey),
  ],
);
