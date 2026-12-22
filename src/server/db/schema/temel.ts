import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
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
import { DEFAULT_BRANCH_ID, type BranchKind, type BranchPosSource } from "../../../lib/branches";
import type { Dil } from "../../../lib/dil";
import type { IsTuru, Sahiplik, SubeDili } from "../../../lib/sube-tipi";
import { ESKI_KASA_KAYNAGI, KASA_YAZARI, OTOMATIK_YAZAR } from "../../../lib/asilpos/eski-adlar";
import type { PaketServisDurumlari } from "../../../lib/asilpos/paket-servis";
import type { AsilposPhotoCheck } from "../../../lib/asilpos/foto";
import { photoCheckFromDb, photoCheckToDb } from "../../../lib/asilpos/foto-kayit";

export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
/** İkili veri (belge dosyaları); postgres.js Buffer olarak okur ve yazar */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
export const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
/**
 * Satırın şubesi (dalga 2, docs/SUBE.md). Ciro, kasa, satış, stok ve personelde BOŞ KALAMAZ; eski satırlar
 * 'tuzla' ile doldurulur (sahibin kararı, 4 Kasım 2026). Varsayılan bilerek duruyor: şube yazmayan eski bir
 * kod yolu kalırsa satır kaybolmaz, Tuzla'ya düşer.
 */
export const branchId = () => text("branch_id").notNull().default(DEFAULT_BRANCH_ID).references(() => branches.id);
/** Ortak gider: null = "işletme geneli" (muhasebeci, yazılım); yalnız expense_entries'te geçerli */
export const branchIdNullable = () => text("branch_id").references(() => branches.id);

// ---------------------------------------------------------------- Kullanıcılar
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    /** Rol (docs/ROLLER.md, src/lib/roles.ts): yönetici, müdür, personel, muhasebeci; users_role_ck */
    role: text("role", { enum: ["admin", "manager", "staff", "accountant"] }).notNull().default("staff"),
    /**
     * Personelin ve müdürün şubesi (docs/SUBE.md › Personel hesabının şubesi): doluysa paneli bu şubede kilitli açılır
     * (kasa raporu, kontrol listeleri o şubenin). Personelde boş: bütün şubeler, seçici serbest. Müdürde ZORUNLU
     * (users_manager_branch_ck). Yöneticide ve muhasebecide kullanılmaz.
     */
    branchId: text("branch_id").references(() => branches.id),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** İki adımlı doğrulama anahtarı (AES-GCM ile şifreli); kurulum onaylanana kadar totpEnabled false kalır */
    totpSecret: text("totp_secret"),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    /** Son kabul edilen TOTP zaman adımı (aynı kod iki kez kullanılamaz) */
    totpLastStep: integer("totp_last_step"),
    /** Kullanılmamış kurtarma kodlarının sha256 özetleri */
    recoveryCodes: jsonb("recovery_codes").$type<string[]>(),
    /**
     * Asıl yöneticinin parola kurtarma kodları (docs/DEPLOY.md › Asıl yönetici kilitlenirse): kullanılmamış kodların
     * kişiye özel tuzlu scrypt özetleri (src/server/auth/parola-kurtarma-kodu.ts). İki adımlının kurtarma kodlarından
     * ayrı tuzla: biri öbürünün yerine geçmez. Yalnız Yönetim konsolu › Yöneticiler'de parolayla üretilir; yedeğe girmez
     */
    passwordRecoveryCodes: jsonb("password_recovery_codes").$type<string[]>(),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /**
     * Asıl yöneticinin art arda kilit sayısı (kademeli kilit; src/lib/giris-kilidi.ts). Yalnız locked_until son
     * KILIT_SERI_SAAT saat içindeyse geçerli; başarılı giriş kilidi boşaltınca seri de düşer. Geçici: yedeğe girmez
     */
    lockStreak: integer("lock_streak").notNull().default(0),
    /** Asıl yöneticiye en son kilit e-postasının gittiği an (saatte en çok bir e-posta; geçici, yedeğe girmez) */
    lockMailAt: timestamp("lock_mail_at", { withTimezone: true }),
    /** Parola, iki adımlı doğrulama ya da yetki değişince artar; eski oturumlar geçersiz olur */
    sessionVersion: integer("session_version").notNull().default(1),
    /**
     * Şube görünümü (docs/SUBE.md › Şube ayrımı; src/lib/branch-view.ts): şube seçiliyken ekran ekran "yalnız şube" ya da
     * "firma geneli" tercihi, `{"nakit":"firma"}`. Eksik anahtar rolün varsayılanı; okurken bilinmeyen anahtar ve değer
     * düşer (`parseBranchView`). Yalnız kişinin kendisi yazar (Hesabım ve ekranın çipi, `saveBranchView`)
     */
    branchView: jsonb("branch_view").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    /**
     * Yalnız yöneticide: true ise yönetici user_branch_scopes'taki şubelerle sınırlıdır (docs/ROLLER.md › Şubelerle sınırlı
     * yönetici; src/lib/yonetici-kapsami.ts). Boş küme hiçbir şube demektir. Asıl yönetici bayraktan bağımsız olarak
     * kapsamsızdır. Bayrağı kapatan yalnız iki yazım var: asıl yöneticinin "Bütün şubeler" seçimi ve yöneticiliğin alınması
     */
    branchScoped: boolean("branch_scoped").notNull().default(false),
    /**
     * Kişinin dili (docs/DIL.md; src/lib/dil): "tr" ya da "en"; boş: seçmemiş, bugünkü kural geçer (panel Türkçe, mağaza
     * ekranları şubenin dilinde). Kişinin kendisi Hesabım'da, yönetici Kullanıcılar'da yazar; oturumları kapatmaz
     */
    locale: text("locale").$type<Dil>(),
  },
  (t) => [
    // Tanınmayan rol yazılamaz (oturum da tanımaz: src/server/auth/session.ts)
    check("users_role_ck", sql`${t.role} in ('admin','manager','staff','accountant')`),
    // Müdür şubesine kilitli: şubesiz müdür olmaz (src/server/auth/dal.ts › managerWithoutBranch)
    check("users_manager_branch_ck", sql`${t.role} <> 'manager' or ${t.branchId} is not null`),
    // Şube görünümü nesne olmalı ("||" ile anahtar anahtar yazılır)
    check("users_branch_view_ck", sql`jsonb_typeof(${t.branchView}) = 'object'`),
    // Şube kapsamı yalnız yöneticide (müdür ve personelin şubesi branch_id'de)
    check("users_branch_scoped_ck", sql`not ${t.branchScoped} or ${t.role} = 'admin'`),
    check("users_locale_ck", sql`${t.locale} is null or ${t.locale} in ('tr','en')`),
  ],
);

/**
 * Tek kullanımlık bağlantılar: davet (kişi ilk parolasını kendisi belirler) ve parola sıfırlama. Ham anahtar
 * yalnızca bir kez gösterilir; burada sha256 özeti durur. `attempts`: bu bağlantıyla yapılan parola denemesi sayısı.
 */
export const userTokens = pgTable(
  "user_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["invite", "reset"] }).notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("user_tokens_hash_uq").on(t.tokenHash), index("user_tokens_user_idx").on(t.userId, t.kind)],
);

/**
 * Bilinen cihazın giriş hata payı (cihaz + kişi; src/server/auth/login-locks.ts): hesap kilidi bilinen cihazı dışarıda
 * bırakmaz, o cihazın kendi denemeleri burada sayılır (10 hatada 15 dakika). Başarılı girişte satır silinir. Yedeğe
 * girmez (geçici sayaç; src/lib/backup/format.ts).
 */
export const loginDeviceLocks = pgTable(
  "login_device_locks",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Bilinen cihaz çerezindeki kimlik (çerez imzalı; kimlik tek başına giriş sağlamaz) */
    deviceId: text("device_id").notNull(),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deviceId] })],
);

/**
 * Çıkışta kapatılan oturumlar (src/server/auth/dal.ts › endSession): oturum çerezindeki rastgele kimlik (jti). Çerezin
 * bir kopyası alınmış olsa da çıkıştan sonra geçmez; kişinin öteki cihazları etkilenmez. Aynı tarayıcıda yerine yeni
 * oturum açılınca (ad değişikliği, sıradaki kişinin girişi) eskisi de buraya yazılır. Satır çerezin süresiyle
 * (`expires_at`) gereksizleşir ve silinir. Kişiye yabancı anahtarla bağlı değil: silinmiş bir hesabın çerezi de
 * kapatılabilsin. Yedeğe girmez (geri yükleme bütün oturumları zaten kapatır; src/lib/backup/format.ts).
 */
export const revokedSessions = pgTable("revoked_sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- Ayarlar (anahtar → değer)
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
});

/**
 * Ay bazlı ayarların sürümleri (docs/AYARLAR.md; src/lib/month-settings.ts): parayı etkileyen oranlar ve tutarlar (KDV,
 * POS komisyonu, kartlı oran, fire, dört SGK oranı, yemek kartı, alış KDV'leri; şubede POS oranı) "şu aydan itibaren"
 * saklanır, hesap her ayı kendi değeriyle yapar. Ayda geçerli değer `from_month` ≤ ay olan en son sürüm; sürümü olmayan
 * anahtar `settings` satırını (yoksa varsayılanı), şubenin POS oranı `branches.pos_rate`'i okur. Bu anahtarlar yalnız
 * src/server/setting-versions.ts ile yazılır: settings satırına doğrudan yazmak ilk sürümün arkasında kalır.
 * `branch_id` genel ayarda boş metin (şube kimliği yalnız POS oranında). Göç 0101 bugünkü değerleri "2000-01"den geçerli
 * ilk sürüm olarak yazdı (hiçbir ayın rakamı değişmedi)
 */
export const settingVersions = pgTable(
  "setting_versions",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    branchId: text("branch_id").notNull().default(""),
    /** YYYY-MM: bu aydan itibaren (sonraki sürüme kadar) */
    fromMonth: text("from_month").notNull(),
    value: doublePrecision("value").notNull(),
    note: text("note"),
    /** Değiştiren kişinin adı (geçmişte görünür) */
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("setting_versions_key_month_uq").on(t.key, t.branchId, t.fromMonth),
    check("setting_versions_month_ck", sql`${t.fromMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

// ---------------------------------------------------------------- Şubeler ve kanallar
/**
 * Şube ve kanal kütüğü (docs/SUBE.md): fiziksel şubeler (Tuzla, Marina) ile laffogato.net'in online kanalı tek
 * listede. Ciro, kasa ve gider bu kimliğe göre ayrılır; menü, reçete, hammadde ve tedarikçi ORTAKTIR (sahibin
 * kararı, 4 Kasım 2026). Kimlik elle verilen kısa bir metindir (adreste ve çerezde geçer, veriye yazılır):
 * değişmez, kayıtlar ona bağlanır. Kurallar ve etiketler src/lib/branches.ts'te (saf, testli).
 */
/**
 * Kasa kaynağı sütunu (ad değişikliği, AsilPOS; L12 aşama 1, docs/planlar/L12-DARALTMA.md): yeni değer ("asilpos")
 * yazılır; okunurken eski değer de (ESKI_KASA_KAYNAGI: aşama 1'den önce yazılmış satırlar, eski yedekler) yenisine
 * çevrilir. Aşama 1'den önceki sürüm de yeni değeri okur (onun okuyucusu da "asilpos"u olduğu gibi bırakır): geri dönüş
 * güvenli. Karşılaştırma (eq, inArray) yalnız yazılan değere çevrilir, eski değerli satırı BULMAZ: kaynağa göre süzme
 * okunduktan sonra JS'te yapılır (tests/asilpos-adi.test.ts denetler). CHECK iki değeri de kabul eder (migration 0098);
 * eski değer aşama 2'nin göçüyle kalkar
 */
const posSourceText = customType<{ data: BranchPosSource; driverData: string }>({
  dataType: () => "text",
  toDriver: (v) => v,
  fromDriver: (v) => (v === ESKI_KASA_KAYNAGI ? "asilpos" : v) as BranchPosSource,
});
/**
 * Kasanın yazdığı satırların yazar adı (kasa raporu, sürümü, kasadan çıkan ve harcama kaydı, işlem geçmişi; ad
 * değişikliği, plan A1): veritabanına eski ad yazılır (OTOMATIK_YAZAR, KASA_YAZARI; canlıdaki eski sürüm ve geri dönüş
 * onunla karşılaştırır), okunurken ekranda yeni ad görünür. Yalnız bu iki ad çevrilir; kişilerin adları olduğu gibi
 */
const AUTHOR_NEW: Readonly<Record<string, string>> = { [OTOMATIK_YAZAR]: "AsilPOS (otomatik)", [KASA_YAZARI]: "AsilPOS" };
const AUTHOR_OLD: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(AUTHOR_NEW).map(([eski, yeni]) => [yeni, eski]));
export const authorText = customType<{ data: string; driverData: string }>({
  dataType: () => "text",
  toDriver: (v) => AUTHOR_OLD[v] ?? v,
  fromDriver: (v) => AUTHOR_NEW[v] ?? v,
});

/**
 * Gün sonu fotoğrafının karşılaştırması (asilpos_day_ends.photo_check; ad değişikliği, plan A1): satırlarda AsilPOS'taki
 * değer eski adlı alanla yazılır (canlıdaki eski sürüm ve geri dönüş onu okur), okunurken yeni alana çevrilir
 * (src/lib/asilpos/foto-kayit.ts). Sütun yine jsonb
 */
export const photoCheckJson = customType<{ data: AsilposPhotoCheck; driverData: unknown }>({
  dataType: () => "jsonb",
  toDriver: (v) => JSON.stringify(photoCheckToDb(v)),
  fromDriver: (v) => photoCheckFromDb(typeof v === "string" ? JSON.parse(v) : v),
});

/** CHECK'in kabul ettiği kasa kaynakları: yeni ad ve veritabanındaki eski ad */
const POS_SOURCE_SQL = sql.raw(["modpos", ESKI_KASA_KAYNAGI, "asilpos", "yok"].map((v) => `'${v}'`).join(","));

export const branches = pgTable(
  "branches",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** "fiziksel" (şube) ya da "online" (laffogato.net kanalı) */
    kind: text("kind").$type<BranchKind>().notNull(),
    /** Gün sonu hangi sistemden gelir: ModPOS, AsilPOS ya da yok (online kanal) */
    posSource: posSourceText("pos_source").notNull().default("yok"),
    active: boolean("active").notNull().default(true),
    /** Açılış günü (YYYY-MM-DD); boşsa "başından beri" (Tuzla) */
    openedOn: text("opened_on"),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * Banka POS komisyon oranı (0,02 = %2; sahibin kararı 23 Kasım 2026: iki şube %2, Şubeler'den yönetici değiştirir).
     * Banka POS komisyonu = Σ şube (kart × bu oran) (src/lib/calc/engine.ts posCommission); Ayarlar'daki genel oran
     * yalnız kasa kartı olmayan eski aylarda
     */
    posRate: doublePrecision("pos_rate").notNull().default(0.02),
    /**
     * Şubenin açık özellikleri (şube kapsamı B6; src/lib/branch-features.ts): "karaoke", "siparis" (uygulama siparişi),
     * "garson" (masa çağrısı), "yemek_karti" (komisyon & hakediş), "site" (laffogato.net ve mobil uygulama bağlantısı;
     * yalnız göçle). Yeni şube yalnız yemek kartıyla doğar (migration 0102; site ve uygulama yalnız Tuzla ve Marina'da);
     * Tuzla'ya karaoke migration 0085'te, Tuzla ve Marina'ya site 0102'de. Online kanalda anlamı yok (boş)
     */
    features: text("features").array().notNull().default(sql`'{yemek_karti}'::text[]`),
    /**
     * Şubenin e-postası (şube kurulumu, docs/ASILPOS.md › Şube kurulumu): şubenin panel hesabı bu adresle açılır, AsilPOS
     * kurulum bağlantısı buraya gider. Boşsa kurulum bağlantısı gönderilmez (eski şubeler)
     */
    email: text("email"),
    /**
     * Şube profili (KP-2; src/lib/sube-tipi.ts): ülke (ISO 3166-1, "TR", "KE"), para birimi (ISO 4217; ülkeden gelir,
     * istemciden alınmaz), iş türü, perakendenin sektörü (liste kodda; yeni sektör göç istemez), şubenin varsayılan dili
     * ve sahiplik. Var olan şubeler TR/TRY/kafe/tr/kendi. Ülke, para birimi ve iş türü kasa kullanımdayken değişmez
     * (updateBranch). Kasaya profil şube varsayılanın dışındaysa ya da profili bir kez değiştiyse gider (src/lib/asilpos/profil.ts)
     */
    country: text("country").notNull().default("TR"),
    currency: text("currency").notNull().default("TRY"),
    businessType: text("business_type").$type<IsTuru>().notNull().default("kafe"),
    sector: text("sector"),
    locale: text("locale").$type<SubeDili>().notNull().default("tr"),
    /** Kendi şubemiz ya da franchise (KP-44 ilk dilim: yalnız kayıt; rol ve davet yok) */
    ownership: text("ownership").$type<Sahiplik>().notNull().default("kendi"),
    /** Franchise sahibinin adı ve e-postası (yalnız bilgi; davet gönderilmez) */
    ownerName: text("owner_name"),
    ownerEmail: text("owner_email"),
    /**
     * Kasaya giden profilin (ülke, iş türü, sektör, dil, profile giren özellikler) son değiştiği an. Şube açılırken
     * yazılmaz; updateBranch ve setBranchFeatureTx profili gerçekten değiştirince aynı işlemde yazar. Doluysa varsayılana
     * dönmüş şube de profili açık varsayılan değerlerle gönderir (kasa "alan yoksa değişiklik yok" der; src/lib/asilpos/profil.ts)
     */
    profileChangedAt: timestamp("profile_changed_at", { withTimezone: true }),
    /**
     * Silinenler (docs/SUBE.md › Şube işlemleri › Silme): şube Silinenler'e taşındığı an ve taşıyan (asıl yöneticinin adı).
     * Doluysa şube kapalıdır (active=false) ve hiçbir listede, seçicide ve kasada görünmez; "Tümü"nün para okuması onu
     * dışarıda bırakır. Kayıtlar durur; geri alınınca boşalır (şube kapalı kalır). Kalıcı silme Silinenler'den
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("branches_active_idx").on(t.active, t.sortOrder),
    check("branches_kind_ck", sql`${t.kind} in ('fiziksel','online')`),
    check("branches_business_type_ck", sql`${t.businessType} in ('kafe','perakende')`),
    check("branches_locale_ck", sql`${t.locale} in ('tr','en')`),
    check("branches_ownership_ck", sql`${t.ownership} in ('kendi','franchise')`),
    // Silinenler'deki şube hep kapalıdır (yeniden açılmadan önce geri alınır)
    check("branches_deleted_closed_ck", sql`${t.deletedAt} is null or not ${t.active}`),
    check("branches_pos_source_ck", sql`${t.posSource} in (${POS_SOURCE_SQL})`),
    // Online kanalın kasası olmaz, fiziksel şube kasasız kalmaz (src/lib/branches.ts branchSourceError)
    check(
      "branches_source_kind_ck",
      sql`(${t.kind} = 'online' and ${t.posSource} = 'yok') or (${t.kind} = 'fiziksel' and ${t.posSource} <> 'yok')`,
    ),
  ],
);

// ---------------------------------------------------------------- Yöneticinin şube kapsamı
/**
 * Şubelerle sınırlı yöneticinin şubeleri (docs/ROLLER.md › Şubelerle sınırlı yönetici; src/lib/yonetici-kapsami.ts). Yalnız
 * `users.branch_scoped` açıkken okunur; bayrak kapalıyken satır bulunmaz. Yalnız asıl yönetici Yönetim konsolunda yazar.
 * Şube kalıcı silinince satır gider ve yöneticinin oturumu kapanır (src/server/sube-kalici-silme.ts): küme boşalsa da
 * "bütün şubeler" olmaz, bayrak kalır. Yedeğe girer (yetki verisi, kimlik bilgisi değil)
 */
export const userBranchScopes = pgTable(
  "user_branch_scopes",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    /** Kapsamı yazan (asıl yönetici); hesap silinirse boşalır */
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.branchId] }), index("user_branch_scopes_branch_idx").on(t.branchId)],
);

// ---------------------------------------------------------------- AsilPOS şube kurulumu
/**
 * Şubeye özel AsilPOS kurulum kodu (docs/ASILPOS.md › Şube kurulumu): indirme bağlantısında ve kurucunun içinde durur;
 * kasa ilk açılışta bir kez verir, karşılığında şubesini ve bağlantı bilgilerini alır. `tokenHash` (sha256) ile
 * bulunur; ham kod yalnız şube hesabına bağlantıyı yeniden göstermek için mühürlü durur (`tokenSealed`, secret-box
 * KURULUM_SIFRE_AMACI, eski adla). Kullanılınca (`usedAt`) ya da süresi dolunca bir daha geçmez; yenisi eskisini iptal eder.
 * Ad değişikliği (migration 0098): tablo eski adından taşındı, eski adla görünüm (view) kaldı (ESKI_TABLOLAR; canlıdaki
 * eski sürüm onu okur ve yazar); görünüm temizlik PR'ında (A3) kalkar
 */
export const asilposInstalls = pgTable(
  "asilpos_installs",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenSealed: text("token_sealed").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** İndirme sayısı (bilgi için) */
    downloads: integer("downloads").notNull().default(0),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("asilpos_installs_branch_idx").on(t.branchId, t.createdAt)],
);

/**
 * Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları): şube × platform × alan başına
 * şifreli değer (secret-box, amaç "paket-servis"; anahtar AUTH_SECRET'tan). Kasa bağlantı sorusunun yanıtında yalnız
 * kendi şubesininkileri alır. Değer hiçbir yanıtta, günlükte ve işlem geçmişinde geçmez; ekranda yalnız "kayıtlı",
 * kim ve ne zaman. Yedeğe girmez (başka AUTH_SECRET'la açılmaz; src/lib/backup/format.ts)
 */
export const posPlatformKeys = pgTable(
  "pos_platform_keys",
  {
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    /** "trendyol", "yemeksepeti" (src/lib/asilpos/paket-servis.ts) */
    platform: text("platform").notNull(),
    /** Kasadaki ayar adı ("TRENDYOL_API_KEY") */
    field: text("field").notNull(),
    /** Mühürlü değer */
    sealed: text("sealed").notNull(),
    updatedBy: text("updated_by"),
    updatedById: integer("updated_by_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.platform, t.field] })],
);

/**
 * Paket servis bağlantılarının şube başına durumu (docs/ASILPOS.md › Paket servis bağlantıları): "Anahtar gelince
 * platformu kendiliğinden aç" işareti (kasaya `platform.otomatik` olarak gider; satır yokken de açık) ve kasanın son
 * raporu (bağlantı sorusundaki `psurum` ve `pdurum`; yalnız sabit kodlar, değer taşımaz). Satır ilk değişiklikte ya da
 * ilk raporda açılır. Rapor geçicidir, yedeğe girmez (src/lib/backup/format.ts); işaret girer
 */
export const posPlatformState = pgTable("pos_platform_state", {
  branchId: text("branch_id")
    .primaryKey()
    .references(() => branches.id, { onDelete: "cascade" }),
  autoEnable: boolean("auto_enable").notNull().default(true),
  /** Kasanın uyguladığını söylediği `platform.surum` (16 onaltılık); söylemediyse null */
  reportedSurum: text("reported_surum"),
  /** Çözülmüş `pdurum`: platform → kasadaki mod ve sınamanın sonucu */
  reportedStatus: jsonb("reported_status").$type<PaketServisDurumlari>(),
  reportedAt: timestamp("reported_at", { withTimezone: true }),
});
