import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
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
import type { BolumHesabi, SayimBolumleri } from "../../../lib/perakende/bolum-sayimi";
import type { BolunenOkutma } from "../../../lib/perakende/bolunen-okutma";
import type { UrunNiteligi } from "../../../lib/perakende/katalog";
import type { UrunGecmisDegisimi } from "../../../lib/perakende/urun-ekrani";
import type { IceGirdi, IceRapor, IceSayilar } from "../../../lib/perakende/ice-aktarma";

import { branches, createdAt, updatedAt, users } from "./temel";

// ---------------------------------------------------------------- Perakende kataloğu (KP-20)
/**
 * Perakende şubesinin (mağaza; ilk olarak Madame Coco, Nairobi) ürün kataloğu: docs/PERAKENDE-KATALOG.md. Kafenin ürün,
 * kategori, hammadde ve satış tablolarından AYRIDIR: onlara sütun eklenmez, onlara yabancı anahtar verilmez, kafenin hiçbir
 * okuyucusu (Ürünler, Fiyatlar, Satışlar, menü ucu, bağlantı ucu, MCP, asistan, dışa aktarım) bu tabloyu okumaz
 * (tests/perakende-katalog.test.ts tarar). Satır şubeye bağlıdır; şubesi silinemez (kısıt), kataloğu olan şubenin ülkesi,
 * para birimi ve iş türü değişmez (src/server/actions/branches.ts). Her varyant (renk, ebat) ayrı satırdır ve kendi barkodunu
 * taşır; çeşitler grup koduyla bağlanır. Tutarlar şubenin para biriminin alt biriminde (yüzde biri) tam sayıdır, satırda
 * para birimi yok (şubenin para birimi). Kurallar src/lib/perakende/katalog.ts'te; yazan tek yer src/server/perakende/katalog.ts
 */
export const perakendeUrunler = pgTable(
  "perakende_urunler",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    ad: text("ad").notNull(),
    /** Barkod: boşluksuz, büyük harf (kasada `barkodYaz`); şubede tekil (arşivlenmiş dahil) */
    barkod: text("barkod"),
    /** Stok kodu: tek boşluklu, büyük harf (kasada `urunKoduYaz`); şubede tekil (arşivlenmiş dahil) */
    sku: text("sku"),
    /** Aynı grup kodunu taşıyan ürünler birbirinin çeşididir (renk, ebat) */
    grupKodu: text("grup_kodu"),
    /** Ad ve değer çiftleri (renk "Colour", ebat "Size"); en çok 8, kasanın sınırlarıyla */
    nitelikler: jsonb("nitelikler").$type<UrunNiteligi[]>().notNull().default(sql`'[]'::jsonb`),
    /** Kategori yolu, seviyeler " > " ile ("Bedroom > Bed Linen > Duvet Covers"); en çok 6 seviye */
    kategoriYolu: text("kategori_yolu"),
    /** Satış birimi kodu (kasanın `SATIS_BIRIMLERI`); liste kodda, yeni birim göç istemez */
    satisBirimi: text("satis_birimi").notNull().default("adet"),
    /** Satış fiyatı, KDV dahil, alt birimde */
    fiyat: integer("fiyat").notNull(),
    /** Liste fiyatı (üstü çizili eski fiyat); boşsa indirim yok, doluysa satış fiyatından küçük değil */
    listeFiyati: integer("liste_fiyati"),
    /** Vergi kodu (şubenin ülkesinin kodlarından biri); boş = şubenin varsayılanı */
    vergiKodu: text("vergi_kodu"),
    /** Alış maliyeti, alt birimde; yalnız maliyet gören rol okur */
    alisMaliyeti: integer("alis_maliyeti"),
    /** Az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği): boş = mağazanın varsayılanı, 0 = hiç az kalan sayılmaz; kasaya menü kalemiyle gider */
    azEsigi: integer("az_esigi"),
    /** KRA alanları: menşe ülke (ISO 3166-1 alfa-2), ambalaj ve miktar birimi kodu, ürün sınıflandırma kodu */
    menseUlke: text("mense_ulke"),
    ambalajBirimi: text("ambalaj_birimi"),
    miktarBirimi: text("miktar_birimi"),
    siniflandirmaKodu: text("siniflandirma_kodu"),
    /** Satışta mı (satış dışı ürün katalogda kalır, kasaya satılmaz) */
    aktif: boolean("aktif").notNull().default(true),
    /** Silme yerine arşiv: stok belgesi satırı ürüne bağlanacak (KP-46a); arşivden geri alınır */
    arsivlendiAt: timestamp("arsivlendi_at", { withTimezone: true }),
    /** Her yazımda bir artar (KP-22'de kasaya giden kalemin sürümü); yalnız az kalan eşiği değişince artmaz (menü işareti oynar) */
    rev: integer("rev").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    olusturanId: integer("olusturan_id").references(() => users.id, { onDelete: "set null" }),
    guncelleyenId: integer("guncelleyen_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    // Barkod ve stok kodu şubede tekil; arşivlenmiş satır da tekilliğe girer (geri alınınca çakışma çıkmasın)
    uniqueIndex("perakende_urunler_barkod_uq").on(t.branchId, t.barkod).where(sql`barkod is not null`),
    uniqueIndex("perakende_urunler_sku_uq").on(t.branchId, t.sku).where(sql`sku is not null`),
    // Çeşitler ve kategori ağacı (önek araması LIKE 'yol > %' ile: text_pattern_ops)
    index("perakende_urunler_grup_idx").on(t.branchId, t.grupKodu),
    index("perakende_urunler_kategori_idx").on(t.branchId, t.kategoriYolu.op("text_pattern_ops")),
    check("perakende_urunler_ad_ck", sql`length(${t.ad}) between 1 and 200`),
    check("perakende_urunler_kod_ck", sql`coalesce(length(${t.barkod}), 0) <= 40 and coalesce(length(${t.sku}), 0) <= 40 and coalesce(length(${t.grupKodu}), 0) <= 40`),
    check("perakende_urunler_nitelikler_ck", sql`jsonb_typeof(${t.nitelikler}) = 'array'`),
    check("perakende_urunler_fiyat_ck", sql`${t.fiyat} >= 0 and (${t.listeFiyati} is null or ${t.listeFiyati} >= ${t.fiyat})`),
    check("perakende_urunler_maliyet_ck", sql`${t.alisMaliyeti} is null or ${t.alisMaliyeti} >= 0`),
    check("perakende_urunler_az_esigi_ck", sql`${t.azEsigi} is null or ${t.azEsigi} between 0 and 9999`),
    check("perakende_urunler_vergi_ck", sql`${t.vergiKodu} is null or ${t.vergiKodu} ~ '^[A-Z0-9]{1,4}$'`),
    check(
      "perakende_urunler_kra_ck",
      sql`(${t.menseUlke} is null or ${t.menseUlke} ~ '^[A-Z]{2}$') and (${t.ambalajBirimi} is null or ${t.ambalajBirimi} ~ '^[A-Z0-9]{1,5}$') and (${t.miktarBirimi} is null or ${t.miktarBirimi} ~ '^[A-Z0-9]{1,5}$') and (${t.siniflandirmaKodu} is null or ${t.siniflandirmaKodu} ~ '^[0-9A-Z]{1,20}$')`,
    ),
  ],
);

/**
 * Perakende ürününün kendi işlem geçmişi (KP-23; docs/PERAKENDE-KATALOG.md §9): ürün sayfasında "eklendi", "fiyat değişti eski
 * → yeni", "güncellendi", arşiv satırları şubenin dilinde. İşlem geçmişi (`activity_log`) denetim kaydı olarak aynı yazımda
 * yazılmaya devam eder; orada ürün kimliği yok ve metin Türkçe serbest metin. Bu tablo yalnız yapıyı tutar: tür, fiyat ve liste
 * fiyatı [eski, yeni], değişen alanların anahtarları, toplu işlemden mi, kim ve ne zaman. Ürün silinmez (arşiv); kişi silinirse
 * adı kalır
 */
export const perakendeUrunGecmisi = pgTable(
  "perakende_urun_gecmisi",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    urunId: integer("urun_id")
      .notNull()
      .references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    /** eklendi, fiyat, guncellendi, arsivlendi, arsivden_alindi */
    tur: text("tur").notNull(),
    /** { fiyat?: [eski, yeni], liste?: [eski, yeni], alanlar?: string[] } (tutarlar alt birimde) */
    degisim: jsonb("degisim").$type<UrunGecmisDegisimi>().notNull().default(sql`'{}'::jsonb`),
    /** Toplu işlemle mi yazıldı */
    toplu: boolean("toplu").notNull().default(false),
    kisiId: integer("kisi_id").references(() => users.id, { onDelete: "set null" }),
    kisiAdi: text("kisi_adi"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("perakende_urun_gecmisi_urun_idx").on(t.urunId, t.id),
    check("perakende_urun_gecmisi_tur_ck", sql`${t.tur} in ('eklendi', 'fiyat', 'guncellendi', 'arsivlendi', 'arsivden_alindi')`),
    check("perakende_urun_gecmisi_degisim_ck", sql`jsonb_typeof(${t.degisim}) = 'object'`),
  ],
);

/**
 * Perakende kataloğunun toplu içe aktarması (KP-21; docs/PERAKENDE-KATALOG.md §10): önizleme taslak yazar (ham hücreler, hedef
 * ürünler ve plan karması), uygulama aynı planı kilit altında güncel katalogla yeniden kurar ve karma aynıysa yazar. Taslak 24
 * saat yaşar (yalnız temizlik); uygulanınca girdi ve hedef boşalır, rapor 30 gün kalır. Silme yok: geri alma durumu değiştirir.
 * Şubesi silinemez (kısıt; branchUsageCount da sayar); kişi silinirse adı kalır
 */
export const perakendeIceAktarmalar = pgTable(
  "perakende_ice_aktarmalar",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** taslak, uygulandi, geri_alindi */
    durum: text("durum").notNull(),
    dosyaAdi: text("dosya_adi").notNull(),
    /** xlsx ya da csv */
    bicim: text("bicim").notNull(),
    /** Dosya baytlarının sha256'sı (aynı dosyanın önceki uygulaması) */
    dosyaOzeti: text("dosya_ozeti").notNull(),
    /** Planın kararlı özünün sha256'sı (önizleme = uygulama) */
    planOzeti: text("plan_ozeti").notNull(),
    satirSayisi: integer("satir_sayisi").notNull(),
    /** Taslağın ham hücreleri {basliklar, sutunlar, satirlar, notlar}; uygulanınca null */
    girdi: jsonb("girdi").$type<IceGirdi>(),
    /** Güncellenecek ve arşivden alınacak ürünlerin kimlikleri (artan); uygulanınca null */
    hedef: jsonb("hedef").$type<number[]>(),
    /** Fark raporu (önizlemede kurulur, uygulamada değişmez); 30 gün sonra null */
    rapor: jsonb("rapor").$type<IceRapor>(),
    sayilar: jsonb("sayilar").$type<IceSayilar>().notNull().default(sql`'{}'::jsonb`),
    /** Plan alış maliyetini değiştiriyor mu (geri almayı yalnız yönetici yapar) */
    maliyetVar: boolean("maliyet_var").notNull().default(false),
    olusturanId: integer("olusturan_id").references(() => users.id, { onDelete: "set null" }),
    olusturanAdi: text("olusturan_adi").notNull(),
    createdAt: createdAt(),
    /** Taslağın ömrü buradan (yeniden önizleme yeniler) */
    onizlendiAt: timestamp("onizlendi_at", { withTimezone: true }).notNull().defaultNow(),
    uygulandiAt: timestamp("uygulandi_at", { withTimezone: true }),
    geriAlindiAt: timestamp("geri_alindi_at", { withTimezone: true }),
    geriAlanId: integer("geri_alan_id").references(() => users.id, { onDelete: "set null" }),
    geriAlanAdi: text("geri_alan_adi"),
  },
  (t) => [
    index("perakende_ice_aktarmalar_sube_idx").on(t.branchId, t.id),
    check("perakende_ice_aktarmalar_durum_ck", sql`${t.durum} in ('taslak', 'uygulandi', 'geri_alindi')`),
    check("perakende_ice_aktarmalar_dosya_adi_ck", sql`char_length(${t.dosyaAdi}) between 1 and 200`),
    check("perakende_ice_aktarmalar_bicim_ck", sql`${t.bicim} in ('xlsx', 'csv')`),
    check("perakende_ice_aktarmalar_ozet_ck", sql`${t.dosyaOzeti} ~ '^[0-9a-f]{64}$' and ${t.planOzeti} ~ '^[0-9a-f]{64}$'`),
    check("perakende_ice_aktarmalar_satir_ck", sql`${t.satirSayisi} >= 0`),
    check("perakende_ice_aktarmalar_hedef_ck", sql`${t.hedef} is null or jsonb_typeof(${t.hedef}) = 'array'`),
    check("perakende_ice_aktarmalar_sayilar_ck", sql`jsonb_typeof(${t.sayilar}) = 'object'`),
    check(
      "perakende_ice_aktarmalar_durum_an_ck",
      sql`(${t.durum} = 'taslak') = (${t.uygulandiAt} is null) and (${t.durum} = 'geri_alindi') = (${t.geriAlindiAt} is not null) and (${t.durum} = 'taslak') = (${t.girdi} is not null)`,
    ),
  ],
);

/**
 * İçe aktarmanın ürün başına günlüğü (KP-21; geri almanın tek doğru kaynağı): eklenen, güncellenen ya da arşivden alınan ürün,
 * dosyadaki satırı, değişen alanların eski ve yeni değeri, yazımdan sonraki rev; geri almanın kararı ve geri almadan sonraki
 * rev. Geri almayla arşivlenip o günden beri dokunulmamış ürün (`geri_rev` = ürünün rev'i) sonraki aktarımda arşivden alınır
 */
export const perakendeIceAktarmaUrunleri = pgTable(
  "perakende_ice_aktarma_urunleri",
  {
    id: serial("id").primaryKey(),
    aktarmaId: integer("aktarma_id")
      .notNull()
      .references(() => perakendeIceAktarmalar.id, { onDelete: "restrict" }),
    urunId: integer("urun_id")
      .notNull()
      .references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    satirNo: integer("satir_no").notNull(),
    /** eklendi, guncellendi, arsivden_alindi */
    islem: text("islem").notNull(),
    /** Yalnız değişen alanların eski değeri (eklendi'de null) */
    once: jsonb("once").$type<Record<string, unknown>>(),
    /** Değişen alanların yeni değeri (eklendi'de bütün alanlar) */
    sonra: jsonb("sonra").$type<Record<string, unknown>>().notNull(),
    revSonra: integer("rev_sonra").notNull(),
    /** geri_alindi, arsivlendi, atlandi_degisti, atlandi_cakisma, atlandi_stok */
    geriAlma: text("geri_alma"),
    geriRev: integer("geri_rev"),
  },
  (t) => [
    uniqueIndex("perakende_ice_aktarma_urunleri_uq").on(t.aktarmaId, t.urunId),
    index("perakende_ice_aktarma_urunleri_urun_idx").on(t.urunId),
    check("perakende_ice_aktarma_urunleri_satir_ck", sql`${t.satirNo} >= 2`),
    check("perakende_ice_aktarma_urunleri_islem_ck", sql`${t.islem} in ('eklendi', 'guncellendi', 'arsivden_alindi')`),
    check("perakende_ice_aktarma_urunleri_once_ck", sql`(${t.islem} = 'eklendi') = (${t.once} is null) and (${t.once} is null or jsonb_typeof(${t.once}) = 'object')`),
    check("perakende_ice_aktarma_urunleri_sonra_ck", sql`jsonb_typeof(${t.sonra}) = 'object'`),
    check(
      "perakende_ice_aktarma_urunleri_geri_ck",
      sql`(${t.geriAlma} is null or ${t.geriAlma} in ('geri_alindi', 'arsivlendi', 'atlandi_degisti', 'atlandi_cakisma', 'atlandi_stok')) and coalesce(${t.geriAlma} in ('geri_alindi', 'arsivlendi'), false) = (${t.geriRev} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------- Mağazanın iç depoları
/**
 * Mağazanın iç depoları (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): satış alanından ("Mağaza"; satır değildir, belgede
 * ve kasada boş yer) ayrı izlenen, yöneticinin açtığı adlı yerler (arka depo, üst kat). Kimlik telde depo kimliğidir ve kasada
 * `stock_locations.id` olur: satır silinmez (yalnız arşiv), kimlik yeniden kullanılmaz. Ad şubede büyük-küçük harf ayrımsız
 * tekildir (arşivdekiler dahil); kod isteğe bağlı, büyük harf ve şubede tekil. Kurallar src/lib/perakende/ic-depo.ts, yazan tek
 * yer src/server/perakende/ic-depo.ts. Şube silinmez (`restrict`); kişi silinirse kim alanları boşalır
 */
export const magazaDepolari = pgTable(
  "magaza_depolari",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Görünen ad; şubede tekil (büyük-küçük harf ayrımsız, arşivdekiler dahil) */
    ad: text("ad").notNull(),
    /** İsteğe bağlı kısa kod; büyük harf, şubede tekil */
    kod: text("kod"),
    not: text("not"),
    /** Arşiv anı: yeni belgede seçilmez, geçmiş belgelerde adı görünür; boş: etkin */
    arsivlendiAt: timestamp("arsivlendi_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    olusturanId: integer("olusturan_id").references(() => users.id, { onDelete: "set null" }),
    guncelleyenId: integer("guncelleyen_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("magaza_depolari_ad_uq").on(t.branchId, sql`lower(${t.ad})`),
    uniqueIndex("magaza_depolari_kod_uq").on(t.branchId, t.kod).where(sql`kod is not null`),
    check("magaza_depolari_ad_ck", sql`length(${t.ad}) between 1 and 60 and ${t.ad} = btrim(${t.ad})`),
    check("magaza_depolari_kod_ck", sql`${t.kod} is null or ${t.kod} ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'`),
    check("magaza_depolari_not_ck", sql`${t.not} is null or length(${t.not}) <= 500`),
  ],
);

/**
 * Yerin bölümleri (docs/MAGAZA-STOK.md › Depo bölümleri, Mağaza'nın bölümleri): raf, dolap, koridor gibi adlı yerler. Yerin
 * toplamının tek kaynağı kasadır; bölüm onu yalnız ayırır ve sözleşmede geçmez. Depoda hiçbir bölümde olmayan miktar
 * ("Bölümsüz") saklanmaz, hesaplanır; Mağaza'da satış bölüm yazmaz, bölümün miktarı son sayımda bulunandır. Ad yerinde
 * büyük-küçük harf ayrımsız tekildir (arşivdekiler dahil); satır silinmez, arşivlenir. Kurallar
 * src/lib/perakende/depo-bolumu.ts, yazan tek yer src/server/perakende/depo-bolumu.ts
 */
export const magazaDepoBolumleri = pgTable(
  "magaza_depo_bolumleri",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** NULL = Mağaza */
    depoId: integer("depo_id").references(() => magazaDepolari.id, { onDelete: "restrict" }),
    ad: text("ad").notNull(),
    /** Adı değişmeden önce taşıdığı sistem numaraları ("4. bölüm"): yeniden önerilmez, telefonda bekleyen "4. bölüm" okutması burayı bulur */
    eskiNumaralar: integer("eski_numaralar").array(),
    /** Arşiv anı: yeni okutmada seçilmez, geçmiş belgelerde adı görünür; boş: etkin */
    arsivlendiAt: timestamp("arsivlendi_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    olusturanId: integer("olusturan_id").references(() => users.id, { onDelete: "set null" }),
    guncelleyenId: integer("guncelleyen_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("magaza_depo_bolumleri_ad_uq").on(t.depoId, sql`lower(${t.ad})`),
    uniqueIndex("magaza_depo_bolumleri_magaza_ad_uq").on(t.branchId, sql`lower(${t.ad})`).where(sql`depo_id is null`),
    index("magaza_depo_bolumleri_sube_idx").on(t.branchId),
    check("magaza_depo_bolumleri_ad_ck", sql`length(${t.ad}) between 1 and 40 and ${t.ad} = btrim(${t.ad})`),
  ],
);

/** Denemenin devrinde kasaya dönen onaylı sayımın önceki bitişi, onayı ve satırları: kasa onu uyguladığını söylerse geri yazılır */
export interface DevirOncesi {
  bitirenId: number | null;
  bittiAt: string | null;
  kapsamUrunler: number[] | null;
  sonucAt: string | null;
  disarida: number | null;
  sayilmayanlar: string | null;
  onaylayanId: number | null;
  onaylayanAdi: string | null;
  onaylandiAt: string | null;
  /** `[ürün, sayılan, ilk okutma, son okutma, kapsam dışı, sayılmadı, kasada yok, beklenen, fark, hareket gördü, karar]`, bölüm sayımında hesabın girdileri de */
  satirlar: [number, number, string | null, string | null, boolean, boolean, boolean, number | null, number | null, boolean | null, string | null, bolumHesabi?: BolumHesabi][];
}

/**
 * Kapanmış belgeye gelip yazılmayan okutmalar, cihaz başına (docs/MAGAZA-STOK.md › Yazılmayan okutmalar). Kişi adı yok. Her
 * barkod bir kez durur, adedi toplamdır; hiçbiri düşmez. `izler` son okutmalardır: aynı gönderim yeniden gelirse iki kez
 * sayılmaz, geri alma ve düzeltme asıl okutmayı bulur, sonradan belgeye giren okutma düşülür
 */
export interface YazilmayanCihaz {
  cihaz: string;
  cihazAdi: string | null;
  /** Son yazılmayan okutmanın geldiği an (ISO) */
  an: string;
  /** `[barkod, ürün kimliği, toplam adet]`: elle seçilen üründe barkod, tanınmayan barkodda ürün boş */
  satirlar: [string | null, number | null, number][];
  /** `[okutmanın kısa izi, satırın sırası, adet, geri almada ve düzeltmenin yeni adedinde asıl okutmanın izi]` */
  izler: ([string, number, number] | [string, number, number, string])[];
  /** Kasanın gönderimi tam parçaydı: kalanını yollamadan "yazılmadı" saymış olabilir */
  devamiOlabilir?: true;
}

/**
 * `kasa_bildirimleri`'nin bir türü: belgenin o andaki sürümü ve bildirimin tekrar anahtarları. `an` ve `duzeltilen` yalnız
 * `gecis`'te (`an` `isaret`'te de), `oncesi` ve `gecOkutma` yalnız `devir`'de (sayımın kasaya döndüğü sürümle; geç gelen okutmanın yeni sürümüne
 * taşınır, kişinin eylemi yeni sürüm verince geçersizdir). `isaret` kasanın değildir: yönetici sayımı açılış sayımı olarak işaretledi
 * (`an`: işaretlendiği an), işaret kalkınca silinir
 */
export interface KasaBildirimKaydi {
  surum: number;
  anahtar: string;
  neden?: string;
  anahtarlar?: string[];
  /** Belgeyi anan en yeni `gecis` mesajının anı; `isaret`'te işaretlendiği an (ISO) */
  an?: string;
  /** Kasanın düzelttiği ürünler, düzelten en yeni mesajın anına göre: `[Unix ms, ürün kimlikleri]` */
  duzeltilen?: [number, number[]][];
  oncesi?: DevirOncesi;
  /** Sayıma kasaya döndükten sonra okutma geldi ya da bekleyen barkodu eşleşti */
  gecOkutma?: boolean;
  /** Yalnız `yazilmayan`'da: belge kapandıktan sonra gelip yazılmayan okutmalar (kasanın değildir, kasaya gitmez) */
  cihazlar?: YazilmayanCihaz[];
}

/**
 * Belgede yanlış okutulmuş bir kodun ya da ürünün okutmalarının seçilen ürüne geçirilmesi (docs/MAGAZA-STOK.md › Barkodu düzeltme).
 * Geçen okutmalar `magaza_stok_okutmalari.duzeltme_id`'si bu `id` olanlardır; `okutma` ve `adet` o andaki sayılardır. `id` istemcinin
 * kimliğidir: yanıtı kaybolan istek iki kez işlemez, geri almanınki (`geri.id`) de öyle
 */
export interface BarkodDuzeltmesi {
  id: string;
  /** Okutulan kod; katalogdaki ürün yanlış okutulmuşsa (`kaynakUrunId`) o ürünün barkodu, stok kodu ya da adı */
  kod: string;
  urunId: number;
  okutma: number;
  adet: number;
  kisiId: number;
  kisi: string;
  an: string;
  /** Yanlış okutulan, katalogda olan ürün; bilinmeyen kodun düzeltmesinde yok */
  kaynakUrunId?: number;
  /** Bir kısmı geçen okutma; düzeltme geri alınsa da durur (src/lib/perakende/bolunen-okutma.ts) */
  bolunen?: BolunenOkutma;
  geri?: { id: string; kisi: string; an: string; adet: number; eslesen: number };
}

// ---------------------------------------------------------------- Mağaza stok belgesi (KP-46a)
/**
 * Mağaza stok belgesi (KP-46a; docs/MAGAZA-STOK.md, sözleşme docs/MAGAZA-STOK-SOZLESME.md): perakende şubede sayım, mal kabul ve
 * stok çıkışı panelde barkod okutularak belge olarak durur; stoğun defteri kasadadır (kasa belgeyi çeker, sayımda farkı
 * hesaplar, onaylı belgeyi uygular). Durum makinesi src/lib/perakende/stok-belgesi.ts, veri katmanı
 * src/server/perakende/stok-belgesi.ts (tek yazan ve okuyan; kafenin okuyucuları bu tabloları bilmez). Kalıcı silme yok: iptal
 * ve geri çekme var, biten sayımı asıl yönetici Silinenler'e taşır (`silindi_at`; src/server/perakende/sayim-silme.ts). Şube silinmez (`restrict`); kişi silinirse kim alanları boşalır.
 *
 * `surum` şubenin artan dizisinden (şubenin belgelerindeki en büyük + 1, şube başına danışma kilidiyle sırayla): belge kasanın
 * işini gerektiren duruma geçince ve kasanın işi kalkınca yeni değer alır; şubenin işareti en büyük `surum`'dur. Kasaya dönük
 * sütunlar (kasa kimliği, kasanın çektiği an, eğitim, kasanın son durum bildirimi, sonuç ve uygulama anı) KP-46b'nin uçlarınındır
 */
export const magazaStokBelgeleri = pgTable(
  "magaza_stok_belgeleri",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** `sayim`, `mal_kabul`, `cikis`, `transfer` (depo transferi: iki yer arasında, toplamı değiştirmez) */
    tur: text("tur").notNull(),
    /** Sayım: sayiliyor, kasada, incelemede, onaylandi, uygulandi, iptal, geri_cekildi; mal kabul, çıkış ve transfer: taslak, onaylandi, uygulandi, iptal, geri_cekildi */
    durum: text("durum").notNull(),
    /** Şubenin artan dizisinden; kasaya dönük her değişiklikte yeni değer (sözleşme › Panelde) */
    surum: integer("surum").notNull(),
    /** Sayımın kapsamı: `tam` ya da `bolum`; mal kabul ve çıkışta boş */
    kapsam: text("kapsam"),
    /** Kategori sayımının kategori yolları ("Bedroom > Bed Linen"); kendisi ve altı kapsamdadır */
    kapsamKategoriler: jsonb("kapsam_kategoriler").$type<string[]>(),
    /** Kategori sayımının bitiş anındaki ürünleri (perakende ürün kimlikleri; kasaya `kapsamUrunler`) */
    kapsamUrunler: jsonb("kapsam_urunler").$type<number[]>(),
    /**
     * Bölüm sayımının bölümleri ve durumları (docs/MAGAZA-STOK.md › Bölüm sayımı); boş: belge bölüm sayımı değil. Dolu belgenin
     * `kapsam`'ı `bolum`, kategorileri boştur: kapsamı okuyan yer önce buna bakar
     */
    sayimBolumleri: jsonb("sayim_bolumleri").$type<SayimBolumleri>(),
    /** Elle barkod düzeltmeleri, geri alınanlar dahil (docs/MAGAZA-STOK.md › Barkodu düzeltme); hiç yoksa boş */
    barkodDuzeltmeleri: jsonb("barkod_duzeltmeleri").$type<BarkodDuzeltmesi[]>(),
    /** Açılış sayımı (kasada hareket türü `acilis`) */
    acilis: boolean("acilis").notNull().default(false),
    /** Mal kabulün kaynağı: `ithalat`, `tedarikci`, `duzeltme`; numarası ve serbest tedarikçi adı */
    kaynakTur: text("kaynak_tur"),
    kaynakNo: text("kaynak_no"),
    tedarikciAdi: text("tedarikci_adi"),
    /** Stok çıkışının nedeni: `hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`, `numune` (S-14, sözleşme seviyesi 2), `diger` */
    neden: text("neden"),
    not: text("not"),
    /** Belgenin yeri: mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda sayılan yer, transferde kaynak. NULL = Mağaza */
    depoId: integer("depo_id").references(() => magazaDepolari.id, { onDelete: "restrict" }),
    /** Yalnız transferde: hedef. NULL = Mağaza */
    hedefDepoId: integer("hedef_depo_id").references(() => magazaDepolari.id, { onDelete: "restrict" }),
    /** Okutmanın varsayılan bölümü (depo bölümleri): okutmaların anlattığı depoda (transferde hedef depo, yoksa kaynak). Sayımda yok */
    bolumId: integer("bolum_id").references(() => magazaDepoBolumleri.id, { onDelete: "restrict" }),
    /** Onayda sayılmayanlar kararı (zorunlu, varsayılan yok): `degistirme` ya da `sifirla` */
    sayilmayanlar: text("sayilmayanlar"),
    /** Kasanın bildirdiği deneme kipi (sonuç ve uygulama; boş: henüz bildirmedi) */
    egitim: boolean("egitim"),
    /** Belgeyi ilk çeken kasanın kimliği (sır değil; anahtar bu tabloya girmez) ve listenin belgeyi son verdiği an */
    kasaKimligi: text("kasa_kimligi"),
    cekildiAt: timestamp("cekildi_at", { withTimezone: true }),
    /** Kasanın son `durum` bildirimi (neden, sayı, an); sürüm değişince silinir */
    kasaDurumNeden: text("kasa_durum_neden"),
    kasaDurumSayi: integer("kasa_durum_sayi"),
    kasaDurumAt: timestamp("kasa_durum_at", { withTimezone: true }),
    /** Kasanın bildirimlerinin tekrar anahtarları (KP-46b; bildirim türü → `KasaBildirimKaydi`) */
    kasaBildirimleri: jsonb("kasa_bildirimleri").$type<Record<string, KasaBildirimKaydi>>().notNull().default(sql`'{}'::jsonb`),
    /** Sonuçta kapsamda olup sonuca giremeyen stoklu kasa ürünü sayısı */
    disarida: integer("disarida"),
    acanId: integer("acan_id").references(() => users.id, { onDelete: "set null" }),
    acildiAt: timestamp("acildi_at", { withTimezone: true }).notNull().defaultNow(),
    bitirenId: integer("bitiren_id").references(() => users.id, { onDelete: "set null" }),
    /** "Bitir" anı: sayılmayanların beklenen anı (geç gelen okutma bu anı değiştirmez) */
    bittiAt: timestamp("bitti_at", { withTimezone: true }),
    /** Kasanın sonucunun geldiği an (incelemede) */
    sonucAt: timestamp("sonuc_at", { withTimezone: true }),
    onaylayanId: integer("onaylayan_id").references(() => users.id, { onDelete: "set null" }),
    /** Onaylayanın görünen adı (kasanın denetim kaydı; kişi silinse de kalır) */
    onaylayanAdi: text("onaylayan_adi"),
    /** Onay (mal kabul ve çıkışta tamamlama) anı */
    onaylandiAt: timestamp("onaylandi_at", { withTimezone: true }),
    uygulandiAt: timestamp("uygulandi_at", { withTimezone: true }),
    /** Deneme kipinde uygulanan belgenin gerçek stok sayıldığı an (kasanın `gecis` mesajının anı); öbür belgede boş */
    gercekOlduAt: timestamp("gercek_oldu_at", { withTimezone: true }),
    iptalEdenId: integer("iptal_eden_id").references(() => users.id, { onDelete: "set null" }),
    iptalAt: timestamp("iptal_at", { withTimezone: true }),
    iptalNedeni: text("iptal_nedeni"),
    geriCekenId: integer("geri_ceken_id").references(() => users.id, { onDelete: "set null" }),
    geriCekildiAt: timestamp("geri_cekildi_at", { withTimezone: true }),
    geriCekmeNedeni: text("geri_cekme_nedeni"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Açma isteğinin formda üretilen işlem numarası: yinelenen istek bu belgeyi bulur. Eski belgede ve numarasız istekte boş */
    acmaIslemi: uuid("acma_islemi"),
    /**
     * Asıl yöneticinin sildiği sayım (docs/MAGAZA-STOK.md › Sayımı silme): listelerden kalkar, satırı ve okutmaları durur, 30 gün
     * içinde geri alınır. Silenin adı kişi silinse de kalır. Boş: silinmedi
     */
    silindiAt: timestamp("silindi_at", { withTimezone: true }),
    silenId: integer("silen_id").references(() => users.id, { onDelete: "set null" }),
    silenAdi: text("silen_adi"),
  },
  (t) => [
    uniqueIndex("magaza_stok_belgeleri_acma_islemi_uq").on(t.branchId, t.acmaIslemi).where(sql`acma_islemi is not null`),
    index("magaza_stok_belgeleri_sube_idx").on(t.branchId, t.durum),
    index("magaza_stok_belgeleri_surum_idx").on(t.branchId, t.surum),
    // Yerde (Mağaza, her depo) aynı anda tek açık sayım; onaylı ama kasada uygulanmamış sayım da açıktır: geri çekilince kapanır
    uniqueIndex("magaza_stok_belgeleri_acik_sayim_uq")
      .on(t.branchId, sql`coalesce(depo_id, 0)`)
      .where(sql`tur = 'sayim' and durum in ('sayiliyor', 'kasada', 'incelemede', 'onaylandi')`),
    index("magaza_stok_belgeleri_depo_idx").on(t.depoId).where(sql`depo_id is not null`),
    index("magaza_stok_belgeleri_hedef_depo_idx").on(t.hedefDepoId).where(sql`hedef_depo_id is not null`),
    check("magaza_stok_belgeleri_tur_ck", sql`${t.tur} in ('sayim', 'mal_kabul', 'cikis', 'transfer')`),
    check(
      "magaza_stok_belgeleri_durum_ck",
      sql`(${t.tur} = 'sayim' and ${t.durum} in ('sayiliyor', 'kasada', 'incelemede', 'onaylandi', 'uygulandi', 'iptal', 'geri_cekildi')) or (${t.tur} <> 'sayim' and ${t.durum} in ('taslak', 'onaylandi', 'uygulandi', 'iptal', 'geri_cekildi'))`,
    ),
    check("magaza_stok_belgeleri_surum_ck", sql`${t.surum} > 0`),
    check(
      "magaza_stok_belgeleri_kapsam_ck",
      sql`(${t.tur} = 'sayim' and ${t.kapsam} in ('tam', 'bolum')) or (${t.tur} <> 'sayim' and ${t.kapsam} is null)`,
    ),
    check("magaza_stok_belgeleri_kategoriler_ck", sql`${t.kapsamKategoriler} is null or jsonb_typeof(${t.kapsamKategoriler}) = 'array'`),
    check("magaza_stok_belgeleri_sayim_bolumleri_ck", sql`${t.sayimBolumleri} is null or (jsonb_typeof(${t.sayimBolumleri}) = 'object' and ${t.tur} = 'sayim' and ${t.kapsam} = 'bolum')`),
    check("magaza_stok_belgeleri_barkod_duzeltmeleri_ck", sql`${t.barkodDuzeltmeleri} is null or jsonb_typeof(${t.barkodDuzeltmeleri}) = 'array'`),
    check("magaza_stok_belgeleri_kapsam_urunler_ck", sql`${t.kapsamUrunler} is null or jsonb_typeof(${t.kapsamUrunler}) = 'array'`),
    check("magaza_stok_belgeleri_kaynak_ck", sql`${t.kaynakTur} is null or (${t.tur} = 'mal_kabul' and ${t.kaynakTur} in ('ithalat', 'tedarikci', 'duzeltme'))`),
    check("magaza_stok_belgeleri_neden_ck", sql`${t.neden} is null or (${t.tur} = 'cikis' and ${t.neden} in ('hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'numune', 'diger'))`),
    check("magaza_stok_belgeleri_sayilmayanlar_ck", sql`${t.sayilmayanlar} is null or (${t.tur} = 'sayim' and ${t.sayilmayanlar} in ('degistirme', 'sifirla'))`),
    check("magaza_stok_belgeleri_kasa_kimligi_ck", sql`${t.kasaKimligi} is null or ${t.kasaKimligi} ~ '^[A-Za-z0-9_-]{8,64}$'`),
    check(
      "magaza_stok_belgeleri_kasa_durum_ck",
      sql`${t.kasaDurumNeden} is null or ${t.kasaDurumNeden} in ('yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim', 'depo_yok')`,
    ),
    // Transferin iki yeri ayrı (ikisi Mağaza da olamaz); hedef yalnız transferde; açılış sayımı yalnız Mağaza'da
    check(
      "magaza_stok_belgeleri_depo_ck",
      sql`((${t.tur} = 'transfer' and ${t.depoId} is distinct from ${t.hedefDepoId}) or (${t.tur} <> 'transfer' and ${t.hedefDepoId} is null)) and not (${t.acilis} and ${t.depoId} is not null)`,
    ),
    check("magaza_stok_belgeleri_bolum_ck", sql`${t.bolumId} is null or (${t.tur} <> 'sayim' and (${t.depoId} is not null or ${t.hedefDepoId} is not null))`),
    check("magaza_stok_belgeleri_bildirimler_ck", sql`jsonb_typeof(${t.kasaBildirimleri}) = 'object'`),
    // Süren sayım ve öbür belgeler silinmez
    check("magaza_stok_belgeleri_silindi_ck", sql`${t.silindiAt} is null or (${t.tur} = 'sayim' and ${t.durum} in ('uygulandi', 'iptal', 'geri_cekildi'))`),
  ],
);

/**
 * Okutma olayı (KP-46a): her okutma bir satır; toplam olayların toplamıdır, ezilmez. Kimlik istemcinin ürettiği uuid'dir: aynı
 * olay iki kez gelirse bir kez yazılır. Elle düzeltme ve geri alma silmez: geri alınan olayın eksi eşi yazılır (`geri_alinan`).
 * `zaman` panel saatine çevrilmiş okutma anıdır (cihaz saati + varış − gönderim), `istemci_zamani` cihazın saati, `varis_at`
 * sunucuya varış. Bitirilmiş ama onaylanmamış sayıma gelen olay `gec` işaretiyle yazılır. Bilinmeyen barkodda ürün boştur
 */
export const magazaStokOkutmalari = pgTable(
  "magaza_stok_okutmalari",
  {
    id: uuid("id").primaryKey(),
    belgeId: integer("belge_id")
      .notNull()
      .references(() => magazaStokBelgeleri.id, { onDelete: "restrict" }),
    /** Eşleşen perakende ürünü; bilinmeyen barkodda boş (ürün silinmez, arşivlenir) */
    urunId: integer("urun_id").references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    /** Okunan ham kod (görünmeyen karakterlerden ayıklanmış) ve katalogla eşleşen hali (boşluksuz, büyük harf) */
    barkod: text("barkod"),
    barkodNorm: text("barkod_norm"),
    /** Sıfır olamaz; eksi yalnız geri almada */
    adet: integer("adet").notNull(),
    /** Geri alınan olayın kimliği (elle düzeltme = geri al + yeni olay) */
    geriAlinan: uuid("geri_alinan"),
    /** Raf notu ("Raf A3"); okutmanın bölümü çözüldüyse bölümün o andaki adı */
    bolum: text("bolum"),
    /** Deponun bölümü; boş: bölümsüz (depoda değilse de boş) */
    bolumId: integer("bolum_id").references(() => magazaDepoBolumleri.id, { onDelete: "restrict" }),
    /** Bilinmeyen barkodun notu */
    not: text("not"),
    /** Okutan hesap (telefon); kasadan gelende boş, görünen adı `kisi_adi`'nda */
    kisiId: integer("kisi_id").references(() => users.id, { onDelete: "set null" }),
    kisiAdi: text("kisi_adi"),
    /** Cihazın rastgele kimliği (`kasa:<kasa kimliği>` kasadan) ve adı */
    cihaz: text("cihaz").notNull(),
    cihazAdi: text("cihaz_adi"),
    /** Panel saatindeki okutma anı (t* bunlardan) */
    zaman: timestamp("zaman", { withTimezone: true }).notNull(),
    /** Cihazın saatiyle okutma anı */
    istemciZamani: timestamp("istemci_zamani", { withTimezone: true }).notNull(),
    /** Sunucuya varış */
    varisAt: timestamp("varis_at", { withTimezone: true }).notNull().defaultNow(),
    /** Bitirilmiş sayıma geç geldi (belge yeniden kasaya gitti) */
    gec: boolean("gec").notNull().default(false),
    /**
     * Okutulduğunda tanınmayan barkodun sonradan ürüne bağlandığı an (docs/MAGAZA-STOK.md › Bekleyen barkod). Boş: okutulurken
     * eşleşti ya da hâlâ bekliyor. Barkodu üründen alınınca yalnız işaretli okutma yeniden eşlenir
     */
    baglandiAt: timestamp("baglandi_at", { withTimezone: true }),
    /**
     * Yanlış okutulan kodu ya da ürünü elle düzeltilmiş okutma: belgenin `barkod_duzeltmeleri`'ndeki kaydı (`barkod` okutulan kodda
     * kalır). Geri alması ve yeni adedi de aynı kaydı taşır; düzeltme geri alınınca hepsi birlikte eski ürününe (bilinmeyen koda) döner
     */
    duzeltmeId: uuid("duzeltme_id"),
  },
  (t) => [
    index("magaza_stok_okutmalari_belge_urun_idx").on(t.belgeId, t.urunId),
    index("magaza_stok_okutmalari_bilinmeyen_idx").on(t.belgeId).where(sql`urun_id is null`),
    index("magaza_stok_okutmalari_cihaz_idx").on(t.belgeId, t.cihaz),
    // "Bu okutma geri alındı mı" her satır için bakılır; dosyadan eklenen belgede binlerce satır olur
    index("magaza_stok_okutmalari_geri_alinan_idx").on(t.geriAlinan).where(sql`geri_alinan is not null`),
    index("magaza_stok_okutmalari_bolum_idx").on(t.bolumId).where(sql`bolum_id is not null`),
    check("magaza_stok_okutmalari_adet_ck", sql`${t.adet} <> 0 and (${t.adet} > 0 or ${t.geriAlinan} is not null)`),
    check("magaza_stok_okutmalari_kod_ck", sql`${t.urunId} is not null or ${t.barkod} is not null`),
    check("magaza_stok_okutmalari_metin_ck", sql`coalesce(length(${t.barkod}), 0) <= 80 and coalesce(length(${t.bolum}), 0) <= 40 and coalesce(length(${t.cihaz}), 0) <= 80`),
  ],
);

/**
 * Sayıma okutma gönderen cihazın son teması (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı): belge, cihaz ve kişi başına
 * tek satır, her gönderimde güncellenir. Bitir geride kalan cihazı adıyla söyler: son gönderimin anı ve telefonun o gönderimden
 * sonra kuyruğunda kalan okutma sayısı (`kuyrukta`; boş: bildirmedi, eski sayfa ya da kasa). Yeni istek ya da zamanlayıcı yok:
 * telefon zaten gönderdiğinde bildirir, kuyruk boşalınca son gönderim 0 der. `kisi_id` 0 kasadan gelen olaylardır (kişi hesabı
 * bağlanmaz); yabancı anahtar yok (kişi silinse de ad kalır). Yazan ve okuyan yalnız src/server/perakende/stok-belgesi.ts
 */
export const magazaStokCihazlari = pgTable(
  "magaza_stok_cihazlari",
  {
    belgeId: integer("belge_id")
      .notNull()
      .references(() => magazaStokBelgeleri.id, { onDelete: "restrict" }),
    /** Cihazın rastgele kimliği (`kasa:<kasa kimliği>` kasadan) */
    cihaz: text("cihaz").notNull(),
    /** Okutan hesap; kasadan gelen olaylarda 0 */
    kisiId: integer("kisi_id").notNull(),
    kisiAdi: text("kisi_adi"),
    cihazAdi: text("cihaz_adi"),
    /** Son gönderimin varış anı (panelin saati) */
    sonTemas: timestamp("son_temas", { withTimezone: true }).notNull(),
    /** Telefonun bu gönderimden sonra kuyruğunda kalan okutma; boş: bildirmedi */
    kuyrukta: integer("kuyrukta"),
  },
  (t) => [
    primaryKey({ columns: [t.belgeId, t.cihaz, t.kisiId] }),
    check("magaza_stok_cihazlari_kuyrukta_ck", sql`${t.kuyrukta} is null or ${t.kuyrukta} >= 0`),
    check("magaza_stok_cihazlari_metin_ck", sql`length(${t.cihaz}) <= 80 and coalesce(length(${t.cihazAdi}), 0) <= 80 and coalesce(length(${t.kisiAdi}), 0) <= 80`),
  ],
);

/**
 * Belge satırı (KP-46a): belge × ürün. Sayım bitince (ve geç gelen okutmayla yeniden) olaylardan toplanır: sayılan, ilk okutma
 * anı (t*) ve son okutma. Kasanın sonucu gelince beklenen, fark ve hareket gördü (KP-46b); sayılmayan ürün `sayilmadi` satırı
 * olarak (sayılan 0) gelir. Mal kabul ve çıkışta `sayilan` adettir (tamamlanınca toplanır). Ürün silinmez (`restrict`)
 */
export const magazaStokBelgeSatirlari = pgTable(
  "magaza_stok_belge_satirlari",
  {
    belgeId: integer("belge_id")
      .notNull()
      .references(() => magazaStokBelgeleri.id, { onDelete: "restrict" }),
    urunId: integer("urun_id")
      .notNull()
      .references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    /** Sayımda sayılan, mal kabul ve çıkışta adet (olayların toplamı); sayılmayan satırda 0 */
    sayilan: integer("sayilan").notNull(),
    ilkOkutma: timestamp("ilk_okutma", { withTimezone: true }),
    sonOkutma: timestamp("son_okutma", { withTimezone: true }),
    /** Kategori sayımında kapsam dışı ürün (yine yazılır, incelemede ayrı) */
    kapsamDisi: boolean("kapsam_disi").notNull().default(false),
    /** Kasanın sonucundaki sayılmayan ürün (kapsamda, sayılmamış, beklenen sıfır değil) */
    sayilmadi: boolean("sayilmadi").notNull().default(false),
    /** Kasada karşılığı yok (sonuçtaki `kasadaYok`) */
    kasadaYok: boolean("kasada_yok").notNull().default(false),
    /** Kasadan: beklenen (t*'da), fark, sayım sırasında hareket gördü */
    beklenen: integer("beklenen"),
    fark: integer("fark"),
    hareketGordu: boolean("hareket_gordu"),
    /** Yetkilinin satır kararı (KP-48b): boş = onay; `ret` satırı onaya girmez */
    karar: text("karar"),
    /** Kasanın uygulamadığı satır: `urun_yok`, `hizmet` ya da (seviye 5) `ortak_kod` */
    uygulanmadi: text("uygulanmadi"),
    /**
     * Bölüm sayımının girdileri (docs/MAGAZA-STOK.md › Bölüm sayımı): hesabın anı, kasanın o andaki beklediği, bölüm başına
     * okutulan ve kayıtlı. Düz sayımda, sayımdan sonra tamamlanan belgelerin yanıtları (`BelgeHesabi`,
     * src/lib/perakende/sayim-belgeleri.ts): ayıran `belgeler`. Miktar taşır: `stok.onay`'ı olmayana gitmez, okuyan sütunları
     * adıyla seçer
     */
    bolumHesabi: jsonb("bolum_hesabi").$type<BolumHesabi>(),
  },
  (t) => [
    primaryKey({ columns: [t.belgeId, t.urunId] }),
    index("magaza_stok_belge_satirlari_urun_idx").on(t.urunId),
    check("magaza_stok_belge_satirlari_sayilan_ck", sql`${t.sayilan} >= 0`),
    check("magaza_stok_belge_satirlari_karar_ck", sql`${t.karar} is null or ${t.karar} in ('onay', 'ret')`),
    check("magaza_stok_belge_satirlari_uygulanmadi_ck", sql`${t.uygulanmadi} is null or ${t.uygulanmadi} in ('urun_yok', 'hizmet', 'ortak_kod')`),
  ],
);

/**
 * Mağazanın stok özeti (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Bildirimler `ozet`): kasanın defterindeki bakiyelerin
 * kopyası, şube başına son gerçek (`egitim` false) ve son deneme (`egitim` true) özeti. Panel defter tutmaz; Stok ekranı (KP-24)
 * kalan, tükenen ve eksiye düşeni buradan gösterir. Anı saklanandan yeni olmayan özet yazılmaz; gerçek özet ve `deneme_bitti`
 * deneme özetinin bakiyelerini siler (satır, tekrar anahtarı için kalır: `bakiyeler` boş). Kasanın "uygulandı" bildirimindeki
 * bakiyeler aynı kipin özetine işlenir. Yazan ve okuyan yalnız src/server/perakende/stok-kasa.ts ve stok-belgesi.ts
 */
export const magazaStokOzetleri = pgTable(
  "magaza_stok_ozetleri",
  {
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Kasanın deneme kipindeki özeti mi (gerçek özetin yerine geçmez) */
    egitim: boolean("egitim").notNull(),
    /** Bakiyenin okunduğu an (panel saatine çevrilmiş) */
    an: timestamp("an", { withTimezone: true }).notNull(),
    /** `gun_sonu`, `belge`, `deneme_bitti` */
    neden: text("neden").notNull(),
    /** Gün sonunda kapanan iş günü (YYYY-AA-GG) */
    gun: text("gun"),
    /** `[perakendeId, miktar]`; boş: deneme özeti silindi */
    bakiyeler: jsonb("bakiyeler").$type<[number, number][]>(),
    /**
     * `[depoId, perakendeId, miktar]`; NULL: kasa depo dağılımını bildirmedi (seviye < 3 ya da deneme özeti silindi). `bakiyeler`
     * ürünün toplamıdır; Mağaza'nın miktarı toplam − Σ o ürünün depo miktarları
     */
    depoBakiyeleri: jsonb("depo_bakiyeleri").$type<[number, number, number][]>(),
    /** Perakende kimliği olmayan stoklu kasa ürünü sayısı */
    disarida: integer("disarida").notNull().default(0),
    /** Özeti gönderen (deneme özeti silindiyse silen) kasanın kimliği ve kaydın tekrar anahtarı */
    kasaKimligi: text("kasa_kimligi").notNull(),
    anahtar: text("anahtar").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.branchId, t.egitim] }),
    check("magaza_stok_ozetleri_neden_ck", sql`${t.neden} in ('gun_sonu', 'belge', 'deneme_bitti')`),
    check("magaza_stok_ozetleri_bakiyeler_ck", sql`${t.bakiyeler} is null or jsonb_typeof(${t.bakiyeler}) = 'array'`),
    check("magaza_stok_ozetleri_depo_bakiyeleri_ck", sql`${t.depoBakiyeleri} is null or jsonb_typeof(${t.depoBakiyeleri}) = 'array'`),
    check("magaza_stok_ozetleri_kasa_kimligi_ck", sql`${t.kasaKimligi} ~ '^[A-Za-z0-9_-]{8,64}$'`),
  ],
);

/**
 * Deponun stoğunun bölümlere ayrılması (docs/MAGAZA-STOK.md › Depo bölümleri): yalnız eklenen defter (yalnız denemenin devri kendi
 * satırlarını, parçası sonradan gelince yeniden yazar), yalnız gerçek stok (deneme kipi yazılmaz; deneme bitince devir yazar). Bölümün miktarı satırların toplamıdır; "Bölümsüz" = deponun kasadaki miktarı − bölümlerin toplamı. Satırı
 * uygulanan belge (`belge_id`) ya da belgesiz taşıma (`islem_id`, istemcinin kimliği) yazar. `an` satırın geçerli olduğu an:
 * giriş ve çıkışta onay anı, sayımda satırın ilk okutması
 */
export const magazaStokBolumHareketleri = pgTable(
  "magaza_stok_bolum_hareketleri",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    bolumId: integer("bolum_id")
      .notNull()
      .references(() => magazaDepoBolumleri.id, { onDelete: "restrict" }),
    urunId: integer("urun_id")
      .notNull()
      .references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    miktar: integer("miktar").notNull(),
    belgeId: integer("belge_id").references(() => magazaStokBelgeleri.id, { onDelete: "restrict" }),
    islemId: uuid("islem_id"),
    an: timestamp("an", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("magaza_stok_bolum_hareketleri_bolum_idx").on(t.bolumId, t.urunId),
    uniqueIndex("magaza_stok_bolum_hareketleri_belge_uq").on(t.belgeId, t.bolumId, t.urunId).where(sql`belge_id is not null`),
    uniqueIndex("magaza_stok_bolum_hareketleri_islem_uq").on(t.islemId, t.bolumId, t.urunId).where(sql`islem_id is not null`),
    check("magaza_stok_bolum_hareketleri_miktar_ck", sql`${t.miktar} <> 0`),
    check("magaza_stok_bolum_hareketleri_kaynak_ck", sql`(${t.belgeId} is null) <> (${t.islemId} is null)`),
  ],
);

/**
 * Ürünün son bilinen yerinin elle, transferden sonra, toplu ya da bölüm taşımasıyla yazılan sözü (docs/PERAKENDE-KATALOG.md §9 ›
 * Son bilinen yer): uygulanmış sayımın raf notunun yanında ikinci kaynak. Yalnız eklenen tablo; satır bir üründe ve yerde
 * rafların tamamıdır (boş dizi: yeri bilinmiyor). En yeni `an` geçer. Tek istisna: bölümün adı değişince kendi deposunun
 * satırlarındaki eski ad da değişir. Sayım, okutma, stok ve özet bu tablodan etkilenmez; miktar yoktur. Yazan tek yer
 * src/server/perakende/raf-kaydi.ts
 */
export const magazaStokRafKayitlari = pgTable(
  "magaza_stok_raf_kayitlari",
  {
    id: serial("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    urunId: integer("urun_id")
      .notNull()
      .references(() => perakendeUrunler.id, { onDelete: "restrict" }),
    /** NULL = Mağaza */
    depoId: integer("depo_id").references(() => magazaDepolari.id, { onDelete: "restrict" }),
    raflar: text("raflar").array().notNull().default(sql`'{}'::text[]`),
    /** `elle` (Ürün bul), `transfer` (raf notlarını taşıma), `toplu` (sayımın yanlış notu), `bolum` (bölümler arası taşıma) */
    kaynak: text("kaynak").notNull(),
    /** Notların geldiği transfer ya da sayım */
    belgeId: integer("belge_id").references(() => magazaStokBelgeleri.id, { onDelete: "restrict" }),
    /** Sözün tarihi: hangisinin daha yeni olduğu buna bakar; taşınan not kendi tarihini korur */
    an: timestamp("an", { withTimezone: true }).notNull(),
    /** Kaydedildiği an */
    kayitAn: timestamp("kayit_an", { withTimezone: true }).notNull().defaultNow(),
    kisiId: integer("kisi_id").references(() => users.id, { onDelete: "set null" }),
    kisiAdi: text("kisi_adi"),
  },
  (t) => [
    index("magaza_stok_raf_kayitlari_urun_idx").on(t.branchId, t.urunId),
    // Bir transferde ürünün notu her yere bir kez yazılır: aynı istek yeniden gelirse ikinci satır olmaz
    uniqueIndex("magaza_stok_raf_kayitlari_transfer_uq").on(t.belgeId, t.urunId, sql`coalesce(${t.depoId}, 0)`).where(sql`kaynak = 'transfer'`),
    check("magaza_stok_raf_kayitlari_raflar_ck", sql`cardinality(${t.raflar}) <= 10`),
    check("magaza_stok_raf_kayitlari_kaynak_ck", sql`${t.kaynak} in ('elle', 'transfer', 'toplu', 'bolum')`),
  ],
);
