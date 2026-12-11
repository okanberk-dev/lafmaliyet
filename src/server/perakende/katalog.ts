import "server-only";

import { and, asc, count, eq, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { ZodError } from "zod";

import { ALL_BRANCHES } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { paraBicimi } from "@/lib/format";
import {
  ALT_BIRIM,
  aramaMetni,
  barkodUyarisi,
  barkodYaz,
  denetimKarakteriVar,
  KATEGORI_AYRACI,
  kategoriYoluCoz,
  kategoriYoluHatasi,
  kategoriYoluYaz,
  likeKacis,
  semaHatasi,
  urunDuzenlemeSemasi,
  urunKoduYaz,
  urunKuraliHatasi,
  urunOlusturmaSemasi,
  VARSAYILAN_SATIS_BIRIMI,
  type UrunDuzenlemeGirdisi,
  type UrunNiteligi,
  type UrunOlusturmaGirdisi,
} from "@/lib/perakende/katalog";
import { can, isAdmin } from "@/lib/roles";
import { isTuruOf } from "@/lib/sube-tipi";
import { currentVia } from "@/server/activity-via";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/**
 * Perakende kataloğunun veri katmanı (KP-20; docs/PERAKENDE-KATALOG.md): listeleme, barkodla bulma, tek ürün, oluşturma,
 * düzenleme (yama), arşivleme ve geri alma. Kafenin tablolarına dokunmaz; kafenin okuyucuları da bu dosyayı ve tabloyu
 * okumaz (tests/perakende-katalog.test.ts tarar).
 *
 * Kapı her çağrıda (`kapi`): kişinin `katalog.yonet` yeteneği (yönetici, müdür; src/lib/roles.ts), şube kimliği istemciden
 * gelir ama kişinin şubesiyle denetlenir (müdür yalnız kendi şubesi, öteki şubenin kataloğunu hiçbir yoldan okuyamaz), kapsam
 * "Tümü" ve perakende olmayan şube reddedilir. Kişi oturumdan gelir (sunucu eylemi `requireCan("katalog.yonet")`'in
 * döndürdüğü kullanıcıyı verir): rol ve şube eyleme gelen değerden okunmaz. Alış maliyeti yalnız maliyet gören rolün
 * yanıtında (bugün yalnız yönetici: panelde ürün maliyeti ve kâr yöneticinindir, docs/ROLLER.md); öbür rolün yanıtında
 * anahtar hiç yoktur ve maliyeti yazamaz.
 *
 * Her yazım tek veritabanı işlemidir: satır, `rev` + 1 ve işlem geçmişi satırı (oluşturma, fiyat değişikliği eski → yeni,
 * öbür alanların değişikliği, arşiv, geri alma) birlikte yazılır. İşlem şubenin satırını kilitleyip iş türünü ve açıklığını
 * yeniden denetler (`subeKilitle`; şube profilinin kilidiyle yarışmasın). Barkod ve stok kodu şubede tekildir (arşivlenmiş dahil):
 * yazım önce denetler, yarışta veritabanının tekil dizini (23505) aynı cümleye çevrilir. Sunucu eylemi ve ekran yok (KP-23);
 * içe aktarma KP-21'de.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Exec = DB | Tx;

/** Kataloğa erişen kişi: oturumun kullanıcısı (src/server/auth/dal.ts CurrentUser) */
export interface KatalogKisisi {
  id: number;
  name: string;
  role: Role;
  /** Müdürün ve personelin şubesi (müdürde hep dolu); yöneticide boş */
  branchId?: string | null;
}

/** Katalogdaki ürün (yanıt). `alisMaliyeti` yalnız maliyet gören rolün yanıtında vardır */
export interface PerakendeUrunu {
  id: number;
  subeId: string;
  ad: string;
  barkod: string | null;
  sku: string | null;
  grupKodu: string | null;
  nitelikler: UrunNiteligi[];
  kategoriYolu: string | null;
  satisBirimi: string;
  /** Satış fiyatı, KDV dahil, şubenin para biriminin alt biriminde */
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
  alisMaliyeti?: number | null;
  menseUlke: string | null;
  ambalajBirimi: string | null;
  miktarBirimi: string | null;
  siniflandirmaKodu: string | null;
  aktif: boolean;
  /** Arşivlendiği an (ISO); arşivde değilse null */
  arsivlendi: string | null;
  rev: number;
  olusturuldu: string;
  guncellendi: string;
}

/** Yazımın sonucu: ürün ve reddedilmeyen uyarılar (sağlaması tutmayan barkod) */
export interface YazimSonucu {
  urun: PerakendeUrunu;
  uyarilar: string[];
}

/** Listenin süzgeci: arşivlenmemişler (varsayılan), satışta olanlar, satış dışı, arşiv, hepsi */
export type KatalogDurumu = "acik" | "satista" | "satis_disi" | "arsiv" | "hepsi";

export interface ListeSecenekleri {
  /** Ad (içinde), barkod (tam), stok kodu (başı) ya da grup kodu (tam) */
  arama?: string;
  /** Kategori yolunun öneki: kendisi ve altındaki seviyeler ("Bedroom" → "Bedroom > Sheets", "Bedrooms" değil) */
  kategori?: string;
  durum?: KatalogDurumu;
  /** 1'den başlar */
  sayfa?: number;
  /** Varsayılan 50, en çok 200 */
  sayfaBoyu?: number;
}

export interface KatalogListesi {
  urunler: PerakendeUrunu[];
  toplam: number;
  sayfa: number;
  sayfaBoyu: number;
}

export const SAYFA_BOYU = 50;
export const SAYFA_BOYU_EN_COK = 200;
/** Sayfa numarasının üst sınırı (sonsuz ya da çok büyük sayı veritabanına gitmez) */
export const SAYFA_EN_COK = 1_000_000;

/** Sayfa ve sayfa boyu: sayı değilse ya da sonsuzsa varsayılan, değilse tam sayıya inip sınırda kalır */
function sayfaSayisi(v: number | undefined, varsayilan: number, enAz: number, enCok: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : varsayilan;
  return Math.min(enCok, Math.max(enAz, n));
}

/** Ürün kimliği veritabanının sınırında mı (pozitif, tam, integer sütuna sığan); değilse ürün yoktur */
function kimlikGecerli(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= 2_147_483_647;
}

/** Maliyeti gören rol (alış maliyeti okunur ve yazılır): ürün maliyeti ve kâr yöneticinin (docs/ROLLER.md) */
export function maliyetGorur(role: Role | null | undefined): boolean {
  return isAdmin(role);
}

interface KatalogSubesi {
  id: string;
  name: string;
  active: boolean;
  country: string;
  currency: string;
  businessType: string;
}

/** Kapının metinleri (kullanıcıya gider) */
export const KATALOG_YETKI_YOK = "Perakende kataloğunu yalnız yönetici ve müdür açabilir";
export const KATALOG_TUMU = "Perakende kataloğu tek mağazada açılır: önce şubeyi seçin";
export const KATALOG_PERAKENDE_DEGIL = "Bu şube perakende şubesi değil: perakende kataloğu yalnız mağazada tutulur";
export const KATALOG_SUBE_KAPALI = "Kapalı şubenin kataloğu değiştirilemez";
const URUN_YOK = "Ürün bu şubenin kataloğunda yok";

async function subeOku(db: Exec, id: string): Promise<KatalogSubesi | null> {
  const [b] = await db
    .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, country: s.branches.country, currency: s.branches.currency, businessType: s.branches.businessType })
    .from(s.branches)
    .where(eq(s.branches.id, id));
  return b ?? null;
}

/**
 * Yazım işleminin içinde şubenin yeniden okunması, satır kilidiyle (`for share`): şube profilinin düzenlemesi
 * (src/server/actions/branches.ts updateBranch) aynı satırı `for update` ile kilitleyip kataloğa bakar. Böylece iş türü
 * kafeye dönerken kataloğa ilk ürün aynı anda yazılamaz: ya ürün önce yazılır ve profil kilidi onu görür, ya da iş türü
 * önce değişir ve burada yazım reddedilir. Kurallar (para birimi, vergi kodu) bu güncel satırla denetlenir
 */
async function subeKilitle(tx: Tx, subeId: string): Promise<KatalogSubesi> {
  const [b] = await tx
    .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, country: s.branches.country, currency: s.branches.currency, businessType: s.branches.businessType })
    .from(s.branches)
    .where(eq(s.branches.id, subeId))
    .for("share");
  if (!b) throw new UserError("Şube bulunamadı");
  if (isTuruOf(b.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
  if (!b.active) throw new UserError(KATALOG_SUBE_KAPALI);
  return b;
}

/**
 * Kapı: yetenek, "Tümü", şube, kişinin şubesi, iş türü; yazımda şube açık olmalı. Müdür başka şubenin kataloğunu hiçbir
 * yoldan okuyamaz (yalnız şubenin adını görür: hangi şubede olduğunu söyleyen cümle)
 */
async function kapi(db: Exec, kisi: KatalogKisisi, subeId: string, yazim: boolean): Promise<KatalogSubesi> {
  if (!can(kisi.role, "katalog.yonet")) throw new UserError(KATALOG_YETKI_YOK);
  if (!subeId || subeId === ALL_BRANCHES) throw new UserError(KATALOG_TUMU);
  // İstemciden gelen kimlik: metin değilse ya da denetim karakteri (NUL) taşıyorsa şube yoktur (veritabanına gitmez)
  if (typeof subeId !== "string" || denetimKarakteriVar(subeId)) throw new UserError("Şube bulunamadı");
  const sube = await subeOku(db, subeId);
  if (!sube) throw new UserError("Şube bulunamadı");
  if (!isAdmin(kisi.role) && kisi.branchId !== sube.id) {
    const kendi = kisi.branchId ? await subeOku(db, kisi.branchId) : null;
    throw new UserError(kendi ? `Bu katalog ${sube.name} şubesinin; hesabınız ${kendi.name} şubesinde` : KATALOG_YETKI_YOK);
  }
  if (isTuruOf(sube.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
  if (yazim && !sube.active) throw new UserError(KATALOG_SUBE_KAPALI);
  return sube;
}

type Satir = typeof s.perakendeUrunler.$inferSelect;

function yanit(r: Satir, maliyet: boolean): PerakendeUrunu {
  const out: PerakendeUrunu = {
    id: r.id,
    subeId: r.branchId,
    ad: r.ad,
    barkod: r.barkod,
    sku: r.sku,
    grupKodu: r.grupKodu,
    nitelikler: Array.isArray(r.nitelikler) ? r.nitelikler.map((n) => ({ name: n.name, value: n.value })) : [],
    kategoriYolu: r.kategoriYolu,
    satisBirimi: r.satisBirimi,
    fiyat: r.fiyat,
    listeFiyati: r.listeFiyati,
    vergiKodu: r.vergiKodu,
    menseUlke: r.menseUlke,
    ambalajBirimi: r.ambalajBirimi,
    miktarBirimi: r.miktarBirimi,
    siniflandirmaKodu: r.siniflandirmaKodu,
    aktif: r.aktif,
    arsivlendi: r.arsivlendiAt ? r.arsivlendiAt.toISOString() : null,
    rev: r.rev,
    olusturuldu: r.createdAt.toISOString(),
    guncellendi: r.updatedAt.toISOString(),
  };
  if (maliyet) out.alisMaliyeti = r.alisMaliyeti;
  return out;
}

const DURUM_KOSULU: Record<KatalogDurumu, SQL | undefined> = {
  acik: isNull(s.perakendeUrunler.arsivlendiAt),
  satista: and(isNull(s.perakendeUrunler.arsivlendiAt), eq(s.perakendeUrunler.aktif, true)),
  satis_disi: and(isNull(s.perakendeUrunler.arsivlendiAt), eq(s.perakendeUrunler.aktif, false)),
  arsiv: isNotNull(s.perakendeUrunler.arsivlendiAt),
  hepsi: undefined,
};

/** Şubenin kataloğu: süzgeç, arama ve sayfa; ada göre sıralı (aynı adda kimliğe göre) */
export async function katalogListele(kisi: KatalogKisisi, subeId: string, secenek: ListeSecenekleri = {}, db: DB = getDb()): Promise<KatalogListesi> {
  await kapi(db, kisi, subeId, false);
  const t = s.perakendeUrunler;
  const durum = secenek.durum ?? "acik";
  if (!Object.hasOwn(DURUM_KOSULU, durum)) throw new UserError("Bilinmeyen durum süzgeci");
  const kosullar: (SQL | undefined)[] = [eq(t.branchId, subeId), DURUM_KOSULU[durum]];
  const q = aramaMetni(secenek.arama);
  if (q) {
    const ara: (SQL | undefined)[] = [sql`${t.ad} ilike ${`%${likeKacis(q)}%`} escape '\\'`];
    const barkod = barkodYaz(q);
    if (barkod) ara.push(eq(t.barkod, barkod));
    const kod = urunKoduYaz(q);
    if (kod) ara.push(sql`${t.sku} like ${`${likeKacis(kod)}%`} escape '\\'`, eq(t.grupKodu, kod));
    kosullar.push(or(...ara));
  }
  if (secenek.kategori != null && secenek.kategori.trim()) {
    const seviyeler = kategoriYoluCoz(secenek.kategori);
    const hata = kategoriYoluHatasi(seviyeler);
    if (hata) throw new UserError(hata);
    const onek = kategoriYoluYaz(seviyeler)!;
    kosullar.push(or(eq(t.kategoriYolu, onek), sql`${t.kategoriYolu} like ${`${likeKacis(onek)}${KATEGORI_AYRACI}%`} escape '\\'`));
  }
  const sayfaBoyu = sayfaSayisi(secenek.sayfaBoyu, SAYFA_BOYU, 1, SAYFA_BOYU_EN_COK);
  const sayfa = sayfaSayisi(secenek.sayfa, 1, 1, SAYFA_EN_COK);
  const where = and(...kosullar);
  const [rows, [{ n }]] = await Promise.all([
    db
      .select()
      .from(t)
      .where(where)
      .orderBy(asc(t.ad), asc(t.id))
      .limit(sayfaBoyu)
      .offset((sayfa - 1) * sayfaBoyu),
    db.select({ n: count() }).from(t).where(where),
  ]);
  const maliyet = maliyetGorur(kisi.role);
  return { urunler: rows.map((r) => yanit(r, maliyet)), toplam: Number(n), sayfa, sayfaBoyu };
}

/**
 * Barkodla ürün (okutulan metin kasanın kuralıyla çevrilir: boşluklar atılır, büyük harf; görünmeyen karakterler de atılır);
 * arşivlenmiş dahil; yoksa null
 */
export async function barkodlaBul(kisi: KatalogKisisi, subeId: string, barkod: string, db: DB = getDb()): Promise<PerakendeUrunu | null> {
  await kapi(db, kisi, subeId, false);
  const kod = barkodYaz(aramaMetni(typeof barkod === "string" ? barkod : ""));
  if (!kod) return null;
  const [r] = await db
    .select()
    .from(s.perakendeUrunler)
    .where(and(eq(s.perakendeUrunler.branchId, subeId), eq(s.perakendeUrunler.barkod, kod)));
  return r ? yanit(r, maliyetGorur(kisi.role)) : null;
}

/** Tek ürün (şubenin kataloğunda değilse null: başka şubenin ürünü kimliğiyle de okunmaz) */
export async function urunGetir(kisi: KatalogKisisi, subeId: string, id: number, db: DB = getDb()): Promise<PerakendeUrunu | null> {
  await kapi(db, kisi, subeId, false);
  if (!kimlikGecerli(id)) return null;
  const [r] = await db
    .select()
    .from(s.perakendeUrunler)
    .where(and(eq(s.perakendeUrunler.branchId, subeId), eq(s.perakendeUrunler.id, id)));
  return r ? yanit(r, maliyetGorur(kisi.role)) : null;
}

/** Barkodun ve stok kodunun tekillik cümleleri */
const barkodCakisti = (ad: string) => `Bu barkod bu şubede başka bir üründe: ${ad}`;
const skuCakisti = (ad: string) => `Bu stok kodu (SKU) bu şubede başka bir üründe: ${ad}`;

/** Şubede aynı barkodu ya da stok kodunu taşıyan başka ürün varsa cümlesi (arşivlenmiş dahil) */
async function tekillikHatasi(db: Exec, subeId: string, u: { barkod: string | null; sku: string | null }, haric: number | null): Promise<string | null> {
  const t = s.perakendeUrunler;
  const baska = haric === null ? undefined : ne(t.id, haric);
  if (u.barkod) {
    const [r] = await db
      .select({ ad: t.ad })
      .from(t)
      .where(and(eq(t.branchId, subeId), eq(t.barkod, u.barkod), baska))
      .limit(1);
    if (r) return barkodCakisti(r.ad);
  }
  if (u.sku) {
    const [r] = await db
      .select({ ad: t.ad })
      .from(t)
      .where(and(eq(t.branchId, subeId), eq(t.sku, u.sku), baska))
      .limit(1);
    if (r) return skuCakisti(r.ad);
  }
  return null;
}

/** Postgres'in tekil dizin ihlali (23505) ve dizinin adı */
function tekilIhlali(e: unknown): string | null {
  const err = e as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23505") return null;
  return err?.constraint_name ?? err?.cause?.constraint_name ?? "";
}

/**
 * Yarışta (iki yazım aynı anda denetimi geçti) veritabanının tekil dizini: aynı cümle, çakışan ürünün adıyla. Ad yazımdan
 * sonra ayrıca okunur (düşen işlem kapandı)
 */
async function yarisHatasi(db: DB, e: unknown, subeId: string, u: { barkod: string | null; sku: string | null }, haric: number | null): Promise<never> {
  const dizin = tekilIhlali(e);
  if (dizin === null) throw e;
  const cumle = await tekillikHatasi(db, subeId, u, haric);
  if (cumle) throw new UserError(cumle);
  throw new UserError(dizin.includes("sku") ? "Bu stok kodu (SKU) bu şubede başka bir üründe" : "Bu barkod bu şubede başka bir üründe");
}

/** Para tutarının işlem geçmişindeki hali (şubenin para biriminde; alt birim → ana birim) */
function tutarMetni(v: number | null, currency: string): string {
  return v == null ? "yok" : paraBicimi(currency).money(v / ALT_BIRIM);
}

/** Ürünün işlem geçmişindeki adı: "Duvet Cover Beige 200x220 (8680000000017)" */
function urunEtiketi(u: { ad: string; barkod: string | null; sku: string | null }): string {
  const kod = u.barkod ?? u.sku;
  return kod ? `${u.ad} (${kod})` : u.ad;
}

async function gecmiseYaz(tx: Tx, kisi: KatalogKisisi, subeId: string, action: string, detail: string): Promise<void> {
  await tx.insert(s.activityLog).values({ userName: kisi.name, userId: kisi.id, action, detail: detail.slice(0, 500), via: currentVia(), branchId: subeId });
}

function girdiOku<T>(sonuc: { success: true; data: T } | { success: false; error: ZodError }): T {
  if (!sonuc.success) throw new UserError(semaHatasi(sonuc.error));
  return sonuc.data;
}

/** Yeni ürün: ad ve fiyat zorunlu; tek işlemde satır ve işlem geçmişi */
export async function urunOlustur(kisi: KatalogKisisi, subeId: string, girdi: UrunOlusturmaGirdisi, db: DB = getDb()): Promise<YazimSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = girdiOku(urunOlusturmaSemasi.safeParse(girdi));
  if (d.alisMaliyeti != null && !maliyetGorur(kisi.role)) throw new UserError("Alış maliyetini yalnız yönetici yazar");
  const yeni = {
    branchId: sube.id,
    ad: d.ad,
    barkod: d.barkod ?? null,
    sku: d.sku ?? null,
    grupKodu: d.grupKodu ?? null,
    nitelikler: d.nitelikler ?? [],
    kategoriYolu: d.kategoriYolu ?? null,
    satisBirimi: d.satisBirimi ?? VARSAYILAN_SATIS_BIRIMI,
    fiyat: d.fiyat,
    listeFiyati: d.listeFiyati ?? null,
    vergiKodu: d.vergiKodu ?? null,
    alisMaliyeti: d.alisMaliyeti ?? null,
    menseUlke: d.menseUlke ?? null,
    ambalajBirimi: d.ambalajBirimi ?? null,
    miktarBirimi: d.miktarBirimi ?? null,
    siniflandirmaKodu: d.siniflandirmaKodu ?? null,
    aktif: d.aktif ?? true,
    olusturanId: kisi.id,
    guncelleyenId: kisi.id,
  };
  const kural = urunKuraliHatasi(yeni, sube);
  if (kural) throw new UserError(kural);
  try {
    const satir = await db.transaction(async (tx) => {
      const guncel = await subeKilitle(tx, sube.id);
      const kuralGuncel = urunKuraliHatasi(yeni, guncel);
      if (kuralGuncel) throw new UserError(kuralGuncel);
      const cakisma = await tekillikHatasi(tx, sube.id, yeni, null);
      if (cakisma) throw new UserError(cakisma);
      const [r] = await tx.insert(s.perakendeUrunler).values(yeni).returning();
      const ek = [`fiyat ${tutarMetni(r.fiyat, sube.currency)}`, ...(r.listeFiyati != null ? [`liste fiyatı ${tutarMetni(r.listeFiyati, sube.currency)}`] : [])];
      await gecmiseYaz(tx, kisi, sube.id, "Perakende ürünü eklendi", `${urunEtiketi(r)}: ${ek.join(", ")}`);
      return r;
    });
    return { urun: yanit(satir, maliyetGorur(kisi.role)), uyarilar: uyarilar(satir.barkod) };
  } catch (e) {
    if (e instanceof UserError) throw e;
    return yarisHatasi(db, e, sube.id, yeni, null);
  }
}

function uyarilar(barkod: string | null): string[] {
  const u = barkodUyarisi(barkod);
  return u ? [u] : [];
}

/** İşlem geçmişinde alanların adı (fiyat ve liste fiyatı ayrı satırda, eski → yeni) */
const ALAN_ADI: Record<string, string> = {
  ad: "ad",
  barkod: "barkod",
  sku: "stok kodu",
  grupKodu: "grup kodu",
  nitelikler: "nitelikler",
  kategoriYolu: "kategori",
  satisBirimi: "satış birimi",
  vergiKodu: "vergi kodu",
  alisMaliyeti: "alış maliyeti",
  menseUlke: "menşe ülke",
  ambalajBirimi: "ambalaj birimi",
  miktarBirimi: "miktar birimi",
  siniflandirmaKodu: "sınıflandırma kodu",
  aktif: "satış durumu",
};

/**
 * Düzenleme (yama): yalnız gönderilen alanlar değişir, gönderilmeyen alan yerinde kalır. Arşivlenmiş ürün önce geri alınır.
 * Kurallar birleşmiş hâle bakar (liste fiyatı yeni fiyattan küçük olamaz). Değişen alan yoksa yazım yok (rev artmaz)
 */
export async function urunGuncelle(kisi: KatalogKisisi, subeId: string, id: number, yama: UrunDuzenlemeGirdisi, db: DB = getDb()): Promise<YazimSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = girdiOku(urunDuzenlemeSemasi.safeParse(yama));
  const maliyet = maliyetGorur(kisi.role);
  if (d.alisMaliyeti !== undefined && !maliyet) throw new UserError("Alış maliyetini yalnız yönetici yazar");
  if (!kimlikGecerli(id)) throw new UserError(URUN_YOK);
  let tekil = { barkod: null as string | null, sku: null as string | null };
  try {
    const sonuc = await db.transaction(async (tx) => {
      const guncel = await subeKilitle(tx, sube.id);
      const [eski] = await tx
        .select()
        .from(s.perakendeUrunler)
        .where(and(eq(s.perakendeUrunler.branchId, sube.id), eq(s.perakendeUrunler.id, id)))
        .for("update");
      if (!eski) throw new UserError(URUN_YOK);
      if (eski.arsivlendiAt) throw new UserError("Ürün arşivde: önce arşivden geri alın");
      const degisen: Partial<Satir> = {};
      for (const [k, v] of Object.entries(d) as [keyof typeof d, unknown][]) {
        if (v === undefined) continue;
        const once = eski[k as keyof Satir];
        if (JSON.stringify(once) !== JSON.stringify(v)) (degisen as Record<string, unknown>)[k] = v;
      }
      if (!Object.keys(degisen).length) return { satir: eski, yazildi: false };
      const sonra = { ...eski, ...degisen };
      const kural = urunKuraliHatasi(sonra, guncel);
      if (kural) throw new UserError(kural);
      tekil = { barkod: "barkod" in degisen ? sonra.barkod : null, sku: "sku" in degisen ? sonra.sku : null };
      const cakisma = await tekillikHatasi(tx, sube.id, tekil, eski.id);
      if (cakisma) throw new UserError(cakisma);
      const [r] = await tx
        .update(s.perakendeUrunler)
        .set({ ...degisen, rev: sql`${s.perakendeUrunler.rev} + 1`, updatedAt: new Date(), guncelleyenId: kisi.id })
        .where(eq(s.perakendeUrunler.id, eski.id))
        .returning();
      const etiket = urunEtiketi(r);
      if ("fiyat" in degisen || "listeFiyati" in degisen) {
        const parca = [
          ...("fiyat" in degisen ? [`fiyat ${tutarMetni(eski.fiyat, sube.currency)} → ${tutarMetni(r.fiyat, sube.currency)}`] : []),
          ...("listeFiyati" in degisen ? [`liste fiyatı ${tutarMetni(eski.listeFiyati, sube.currency)} → ${tutarMetni(r.listeFiyati, sube.currency)}`] : []),
        ];
        await gecmiseYaz(tx, kisi, sube.id, "Perakende fiyatı değişti", `${etiket}: ${parca.join(", ")}`);
      }
      const obur = Object.keys(degisen).filter((k) => k !== "fiyat" && k !== "listeFiyati");
      if (obur.length) await gecmiseYaz(tx, kisi, sube.id, "Perakende ürünü güncellendi", `${etiket}: ${obur.map((k) => ALAN_ADI[k] ?? k).join(", ")}`);
      return { satir: r, yazildi: true };
    });
    return { urun: yanit(sonuc.satir, maliyet), uyarilar: sonuc.yazildi && d.barkod !== undefined ? uyarilar(sonuc.satir.barkod) : [] };
  } catch (e) {
    if (e instanceof UserError) throw e;
    return yarisHatasi(db, e, sube.id, tekil, id);
  }
}

/**
 * Arşivle (`arsiv: true`) ya da arşivden geri al (`false`). Silme yok: stok belgesi satırı ürüne bağlanacak (KP-46a).
 * Arşivdeki ürün barkodunu ve stok kodunu tutar (tekillik arşivi de kapsar), geri alınınca çakışma çıkmaz
 */
export async function urunArsivle(kisi: KatalogKisisi, subeId: string, id: number, arsiv: boolean, db: DB = getDb()): Promise<PerakendeUrunu> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!kimlikGecerli(id)) throw new UserError(URUN_YOK);
  const satir = await db.transaction(async (tx) => {
    await subeKilitle(tx, sube.id);
    const [eski] = await tx
      .select()
      .from(s.perakendeUrunler)
      .where(and(eq(s.perakendeUrunler.branchId, sube.id), eq(s.perakendeUrunler.id, id)))
      .for("update");
    if (!eski) throw new UserError(URUN_YOK);
    if (!!eski.arsivlendiAt === arsiv) return eski;
    const [r] = await tx
      .update(s.perakendeUrunler)
      .set({ arsivlendiAt: arsiv ? new Date() : null, rev: sql`${s.perakendeUrunler.rev} + 1`, updatedAt: new Date(), guncelleyenId: kisi.id })
      .where(eq(s.perakendeUrunler.id, eski.id))
      .returning();
    await gecmiseYaz(tx, kisi, sube.id, arsiv ? "Perakende ürünü arşivlendi" : "Perakende ürünü arşivden alındı", urunEtiketi(r));
    return r;
  });
  return yanit(satir, maliyetGorur(kisi.role));
}

/**
 * Şubenin kataloğunda satır var mı (arşivlenmiş dahil): şube profili kilidi (src/server/actions/branches.ts) ve şube
 * silme engeli buna bakar. Kapısız: yalnız sunucu içi okuma, hiçbir ürün bilgisi döndürmez
 */
export async function katalogSatiriVar(branchId: string, db: Exec = getDb()): Promise<boolean> {
  const [r] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, branchId)).limit(1);
  return !!r;
}
