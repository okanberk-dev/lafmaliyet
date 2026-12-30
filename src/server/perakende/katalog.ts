import "server-only";

import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { ZodError } from "zod";

import { STORE_VAT_GROUP } from "@/lib/branch-settings/groups";
import { tumuMu } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { paraBicimi } from "@/lib/format";
import { barkodDenkleri, denkBul } from "@/lib/gs1";
import { magazaHata } from "@/lib/perakende/hata-metin";
import {
  ALT_BIRIM,
  aramaMetni,
  barkodUyarisi,
  barkodYaz,
  denetimKarakteriVar,
  KATEGORI_AYRACI,
  kategoriOnekiTutar,
  kategoriYoluCoz,
  kategoriYoluHatasi,
  kategoriYoluYaz,
  KategoriYazimi,
  kraAlanHatasi,
  likeKacis,
  semaHatasi,
  skuGosterimi,
  urunDuzenlemeSemasi,
  urunKoduYaz,
  urunKuraliHatasi,
  urunOlusturmaSemasi,
  VARSAYILAN_SATIS_BIRIMI,
  type UrunDuzenlemeGirdisi,
  type UrunKuralGirdisi,
  type UrunNiteligi,
  type UrunOlusturmaGirdisi,
} from "@/lib/perakende/katalog";
import { magazaEsanlamlari } from "@/lib/perakende/magaza-arama";
import { magazadaSubesiz } from "@/lib/perakende/magaza-yetkileri";
import {
  ADLA_EN_AZ,
  ADLA_EN_COK,
  ATLAMA_NEDENLERI,
  CESIT_EN_COK,
  fiyatIslemiMi,
  GECMIS_SATIRI,
  kategoriAgaciKur,
  ONIZLEME_SATIRI,
  TOPLU_EN_COK,
  topluIslemHatasi,
  topluIslemSemasi,
  topluOzetMetni,
  topluSonucu,
  type AtlamaNedeni,
  type GecmisTuru,
  type KategoriAgaci,
  type TopluDeger,
  type TopluIslem,
  type UrunGecmisDegisimi,
} from "@/lib/perakende/urun-ekrani";
import type { EslesmeSonucu } from "@/lib/perakende/stok-belgesi";
import { kdvAdi, kdvGorunumu, kdvKoduGecerli, magazaVergisi, type KdvGorunumu } from "@/lib/perakende/vergi";
import { can, isAdmin, type Capability } from "@/lib/roles";
import { isTuruOf } from "@/lib/sube-tipi";
import { KAPSAM_METINLERI } from "@/lib/yonetici-kapsami";
import { currentVia } from "@/server/activity-via";
import { logSetting, putBranchSetting } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";
import { touchBranchMenu } from "@/server/menu/sale-items";
import { UserError } from "@/server/user-error";

import { magazayiGorur, type MagazaKisisi } from "./kisi";
import { acikBelgeleriKilitle, tanitilanBarkodlariBagla } from "./stok-belgesi";
import { adAramasi, ARAMA_EN_COK, noktasizSku, SOZCUK_ICI, turkceSira } from "./urun-arama";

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
 * öbür alanların değişikliği, arşiv, geri alma) birlikte yazılır. Satır yazan her yol aynı işlemde şubenin menü işaretini
 * oynatır (`touchBranchMenu`, KP-22: kasa değişikliği menü ucundan öğrenir); yazım yoksa (değişiklik yok, zaten arşivde)
 * işaret oynamaz. İşlem şubenin satırını kilitleyip iş türünü ve açıklığını
 * yeniden denetler (`subeKilitle`; şube profilinin kilidiyle yarışmasın). Barkod ve stok kodu şubede tekildir (arşivlenmiş dahil;
 * barkodun denk biçimleri de aynı barkod sayılır, kasanın kuralı: `barkodDenkleri`): yazım önce denetler, yarışta
 * veritabanının tekil dizini (23505, yalnız tam eşitlik) aynı cümleye çevrilir. Okutulan ya da yazılan kodla bulma önce tam
 * eşitlikle, yoksa denk biçimlerle ve yalnız tek ürün çıkarsa bulur (`denkBul`; docs/BARKOD.md › Biçim ve sağlama hanesi).
 * Sunucu eylemi ve ekran yok (KP-23); içe aktarma KP-21'de.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Exec = DB | Tx;

/** Kataloğa erişen kişi: oturumun kullanıcısı (src/server/perakende/kisi.ts) */
export type KatalogKisisi = MagazaKisisi;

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
  /**
   * Ürünün kendi az kalan eşiği; boşsa mağazanın varsayılanı, 0 hiç az kalan sayılmaz (src/lib/perakende/az-kalan.ts). Yalnız
   * ürün ekranlarının (`katalog.yonet`) yanıtında: Ürün bul'da (personel de açar) anahtar hiç yoktur
   */
  azEsigi?: number | null;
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
  /** Bekleyen okutmaların sonucu (docs/MAGAZA-STOK.md › Bekleyen barkod); bağlanan ve kapanmış belgede kalan yoksa anahtar yok */
  eslesme?: EslesmeSonucu;
}

/** Listenin süzgeci: arşivlenmemişler (varsayılan), satışta olanlar, satış dışı, arşiv, hepsi */
export type KatalogDurumu = "acik" | "satista" | "satis_disi" | "arsiv" | "hepsi";

export interface ListeSecenekleri {
  /**
   * Ad ve nitelik değerleri (içinde; harf katlanmış: "cift kisilik" "Çift Kişilik"i bulur; dili Türkçe olmayan mağazada
   * İngilizce sözcük de: src/lib/perakende/magaza-arama.ts), barkod (tam ya da denk biçimi), stok kodu (başı) ya da grup kodu (tam)
   */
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
// dışa açık: yalnız src/server/perakende/* kullanır
export function kimlikGecerli(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && id <= 2_147_483_647;
}

/** Maliyeti gören rol (alış maliyeti okunur ve yazılır): ürün maliyeti ve kâr yöneticinin (docs/ROLLER.md) */
export function maliyetGorur(role: Role | null | undefined): boolean {
  // yönetici-kapsamı: sube şubesi kapıda denetlenir; sınırlı yönetici de kendi mağazasının maliyetini görür
  return isAdmin(role);
}

// dışa açık: yalnız src/server/perakende/* kullanır
export interface KatalogSubesi {
  id: string;
  name: string;
  active: boolean;
  country: string;
  currency: string;
  businessType: string;
  /** Ekranların dili ("tr", "en"): dili Türkçe olmayan mağazada arama İngilizce sözcükleri de anlar */
  locale: string;
}

/** Kapının metinleri (kullanıcıya gider) */
export const KATALOG_YETKI_YOK = magazaHata.tr.katalog.yetkiYok;
export const KATALOG_TUMU = magazaHata.tr.katalog.tumu;
/** Şubesiz kişi (yönetici değil, hesabında şube yok; KP-56): şube okunmadan */
export const KATALOG_SUBESIZ = magazaHata.tr.katalog.subesiz;
export const KATALOG_PERAKENDE_DEGIL = magazaHata.tr.katalog.perakendeDegil;
export const KATALOG_SUBE_KAPALI = magazaHata.tr.katalog.subeKapali;
const URUN_YOK = magazaHata.tr.katalog.urunYok;
/** Ürün bulma (KP-23): katalog.yonet ya da stok.say; ikisi de yoksa */
export const URUN_BULMA_YETKI_YOK = magazaHata.tr.katalog.bulmaYetkiYok;
/** Düzenleme formu ürünün sürümünü (rev) taşır: arada başka sekme ya da kişi yazdıysa (KP-23) */
export const URUN_DEGISTI = magazaHata.tr.katalog.degisti;
/** Toplu işlemin üst sınırı (KP-23) */
export const TOPLU_COK = magazaHata.tr.katalog.toplu.cok(TOPLU_EN_COK);

async function subeOku(db: Exec, id: string): Promise<KatalogSubesi | null> {
  const [b] = await db
    .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, country: s.branches.country, currency: s.branches.currency, businessType: s.branches.businessType, locale: s.branches.locale })
    .from(s.branches)
    .where(eq(s.branches.id, id));
  return b ?? null;
}

/**
 * Yazım işleminin içinde şubenin yeniden okunması, satır kilidiyle (`for share`): şube profilinin düzenlemesi
 * (src/server/actions/branches.ts updateBranch) aynı satırı `for update` ile kilitleyip kataloğa bakar. Böylece iş türü
 * kafeye dönerken kataloğa ilk ürün aynı anda yazılamaz: ya ürün önce yazılır ve profil kilidi onu görür, ya da iş türü
 * önce değişir ve burada yazım reddedilir. Kurallar (para birimi, vergi kodu) bu güncel satırla denetlenir. `no key update`:
 * yalnız içe aktarmayı geri almada (o sırada belge açılmaz, okutma yazılmaz; şubeye bağlı öbür kayıtlar beklemez)
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function subeKilitle(tx: Tx, subeId: string, kilit: "share" | "no key update" = "share"): Promise<KatalogSubesi> {
  const [b] = await tx
    .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, country: s.branches.country, currency: s.branches.currency, businessType: s.branches.businessType, locale: s.branches.locale })
    .from(s.branches)
    .where(eq(s.branches.id, subeId))
    .for(kilit);
  if (!b) throw new UserError(magazaHata.tr.ortak.subeYok);
  if (isTuruOf(b.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
  if (!b.active) throw new UserError(KATALOG_SUBE_KAPALI);
  return b;
}

/**
 * Kapı: yetenek, şubesiz kişi (KP-56: şube okunmadan, kendi cümlesiyle), "Tümü", şube, kişinin şubesi, iş türü; yazımda şube
 * açık olmalı. Müdür başka mağazanın kataloğunu hiçbir yoldan okuyamaz (yalnız mağazanın adını görür: hangi şubede olduğunu
 * söyleyen cümle). Şubelerle sınırlı yönetici (docs/ROLLER.md) kümesinin dışındaki şubede, şube okunmadan ve adı söylenmeden
 * reddedilir
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function kapi(db: Exec, kisi: KatalogKisisi, subeId: string, yazim: boolean, yetenekler: readonly Capability[] = ["katalog.yonet"]): Promise<KatalogSubesi> {
  if (!yetenekler.some((y) => can(kisi.role, y))) throw new UserError(yetenekler.includes("stok.say") ? URUN_BULMA_YETKI_YOK : KATALOG_YETKI_YOK);
  if (magazadaSubesiz(kisi)) throw new UserError(KATALOG_SUBESIZ);
  if (!subeId || tumuMu(subeId)) throw new UserError(KATALOG_TUMU);
  // İstemciden gelen kimlik: metin değilse ya da denetim karakteri (NUL) taşıyorsa şube yoktur (veritabanına gitmez)
  if (typeof subeId !== "string" || denetimKarakteriVar(subeId)) throw new UserError(magazaHata.tr.ortak.subeYok);
  // yönetici-kapsamı: sube sınırlı yönetici yalnız kendi şubeleri; kapsamsız yöneticide hep doğru
  if (isAdmin(kisi.role) && !magazayiGorur(kisi, subeId)) throw new UserError(yazim ? KAPSAM_METINLERI.tr.YAZIM : KAPSAM_METINLERI.tr.KAYIT);
  const sube = await subeOku(db, subeId);
  if (!sube) throw new UserError(magazaHata.tr.ortak.subeYok);
  // yönetici-kapsamı: muaf müdürün ve personelin kuralı; yönetici yukarıda denetlendi
  if (!isAdmin(kisi.role) && !magazayiGorur(kisi, sube.id)) {
    // Kafenin adı mağazanın hesabına söylenmez (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı)
    if (isTuruOf(sube.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
    const kendi = kisi.branchId ? await subeOku(db, kisi.branchId) : null;
    throw new UserError(kendi ? magazaHata.tr.katalog.baskaSube(sube.name, kendi.name) : KATALOG_SUBESIZ);
  }
  if (isTuruOf(sube.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
  if (yazim && !sube.active) throw new UserError(KATALOG_SUBE_KAPALI);
  return sube;
}

// dışa açık: yalnız src/server/perakende/* kullanır
export type Satir = typeof s.perakendeUrunler.$inferSelect;

function yanit(r: Satir, maliyet: boolean, esik = true): PerakendeUrunu {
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
  if (esik) out.azEsigi = r.azEsigi;
  return out;
}

const DURUM_KOSULU: Record<KatalogDurumu, SQL | undefined> = {
  acik: isNull(s.perakendeUrunler.arsivlendiAt),
  satista: and(isNull(s.perakendeUrunler.arsivlendiAt), eq(s.perakendeUrunler.aktif, true)),
  satis_disi: and(isNull(s.perakendeUrunler.arsivlendiAt), eq(s.perakendeUrunler.aktif, false)),
  arsiv: isNotNull(s.perakendeUrunler.arsivlendiAt),
  hepsi: undefined,
};

type ListeSuzgeci = Pick<ListeSecenekleri, "arama" | "kategori" | "durum">;
type AramaSubesi = Pick<KatalogSubesi, "id" | "locale">;

/**
 * Aramanın koşulu (ad ve nitelik, barkod, stok kodu, grup kodu) ve sırası; boş aramada null. Listenin, toplu işlemin, kategori
 * sayaçlarının ve Ürün bul'un ad aramasının tek kuralı
 */
function aramaKosulu(sube: AramaSubesi, arama: string | undefined): { kosul: SQL; yakinlik: SQL } | null {
  const t = s.perakendeUrunler;
  const q = aramaMetni(arama).slice(0, ARAMA_EN_COK);
  if (!q) return null;
  const kodlar: SQL[] = [];
  // Barkod tam ya da denk biçimiyle (12 haneli UPC-A 13 haneli kaydı da listeler; birden çoğu tutarsa hepsi listede)
  const barkod = barkodYaz(q);
  if (barkod) kodlar.push(inArray(t.barkod, barkodDenkleri(barkod)));
  const kod = urunKoduYaz(q);
  if (kod) kodlar.push(sql`${t.sku} like ${`${likeKacis(kod)}%`} escape '\\'`, eq(t.grupKodu, kod));
  // Boş sütunda koşul null olur: sıralamada "tutmadı" sayılsın
  const kodla = kodlar.length ? sql`coalesce(${or(...kodlar)}, false)` : sql`false`;
  const ad = adAramasi({ ad: t.ad, nitelikler: t.nitelikler }, q, magazaEsanlamlari(sube));
  // Çıplak `0` olmaz: `order by 0` Postgres'te sütun sırası sayılır
  if (!ad) return { kosul: kodla, yakinlik: sql`0::int` };
  return {
    kosul: or(kodla, ad.kosul)!,
    yakinlik: sql`case when ${kodla} then 0 else ${ad.yakinlik} end`,
  };
}

/** Listenin ve toplu işlemin süzgecinin koşulu (arama, kategori öneki, durum) ve aramanın yakınlığı (aramasız null) */
function listeSorgusu(sube: AramaSubesi, secenek: ListeSuzgeci): { where: SQL | undefined; yakinlik: SQL | null } {
  const t = s.perakendeUrunler;
  const durum = secenek.durum ?? "acik";
  if (!Object.hasOwn(DURUM_KOSULU, durum)) throw new UserError(magazaHata.tr.katalog.suzgecYok);
  const kosullar: (SQL | undefined)[] = [eq(t.branchId, sube.id), DURUM_KOSULU[durum]];
  const arama = aramaKosulu(sube, secenek.arama);
  if (arama) kosullar.push(arama.kosul);
  if (secenek.kategori != null && typeof secenek.kategori === "string" && secenek.kategori.trim()) {
    const seviyeler = kategoriYoluCoz(secenek.kategori);
    const hata = kategoriYoluHatasi(seviyeler);
    if (hata) throw new UserError(hata);
    const onek = kategoriYoluYaz(seviyeler)!;
    kosullar.push(or(eq(t.kategoriYolu, onek), sql`${t.kategoriYolu} like ${`${likeKacis(onek)}${KATEGORI_AYRACI}%`} escape '\\'`));
  }
  return { where: and(...kosullar), yakinlik: arama?.yakinlik ?? null };
}

/** Ürünlerin sırası: ad (Türkçe harmanlama), aynı adda kimlik */
function adSirasi(): SQL[] {
  const t = s.perakendeUrunler;
  return [turkceSira(t.ad), asc(t.ad), asc(t.id)];
}

/** Şubenin kataloğu: süzgeç, arama ve sayfa; ada göre sıralı (aynı adda kimliğe göre), aramada önce yakın eşleşme (Ürün bul gibi) */
export async function katalogListele(kisi: KatalogKisisi, subeId: string, secenek: ListeSecenekleri = {}, db: DB = getDb()): Promise<KatalogListesi> {
  const sube = await kapi(db, kisi, subeId, false);
  const t = s.perakendeUrunler;
  const { where, yakinlik } = listeSorgusu(sube, secenek);
  const sayfaBoyu = sayfaSayisi(secenek.sayfaBoyu, SAYFA_BOYU, 1, SAYFA_BOYU_EN_COK);
  const sayfa = sayfaSayisi(secenek.sayfa, 1, 1, SAYFA_EN_COK);
  const [rows, [{ n }]] = await Promise.all([
    db
      .select()
      .from(t)
      .where(where)
      .orderBy(...(yakinlik ? [yakinlik] : []), ...adSirasi())
      .limit(sayfaBoyu)
      .offset((sayfa - 1) * sayfaBoyu),
    db.select({ n: count() }).from(t).where(where),
  ]);
  const maliyet = maliyetGorur(kisi.role);
  return { urunler: rows.map((r) => yanit(r, maliyet)), toplam: Number(n), sayfa, sayfaBoyu };
}

/**
 * Ürün bul'un ad araması: arşivde olmayan ürünler, Ürünler'in arama kuralıyla; önce adı böyle başlayan, sonra içeren, sonra
 * eşanlamlısı tutan. En çok `ADLA_EN_COK` ürün; `fazla` gerisi var mı. En az `ADLA_EN_AZ` harf (kısası boş liste). Alış
 * maliyeti hiçbir rolün yanıtında yok. `arsivli`: arşivdekiler de, en sonda (Barkodu düzelt: neden seçilemediği yazsın)
 */
export async function adlaBul(
  kisi: KatalogKisisi,
  subeId: string,
  arama: string,
  db: DB = getDb(),
  yetenekler: readonly Capability[] = ["katalog.yonet", "stok.say"],
  arsivli = false,
): Promise<{ urunler: PerakendeUrunu[]; fazla: boolean }> {
  const sube = await kapi(db, kisi, subeId, false, yetenekler);
  const metin = aramaMetni(typeof arama === "string" ? arama : "");
  const ara = metin.length >= ADLA_EN_AZ ? aramaKosulu(sube, metin) : null;
  if (!ara) return { urunler: [], fazla: false };
  const t = s.perakendeUrunler;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, sube.id), arsivli ? undefined : DURUM_KOSULU.acik, ara.kosul))
    .orderBy(...(arsivli ? [isNotNull(t.arsivlendiAt)] : []), ara.yakinlik, ...adSirasi())
    .limit(ADLA_EN_COK + 1);
  return { urunler: rows.slice(0, ADLA_EN_COK).map((r) => yanit(r, false, false)), fazla: rows.length > ADLA_EN_COK };
}

/**
 * Barkodun ve denk biçimlerinin şubedeki ürünleri (`barkodDenkleri`: en çok on altı değer, `(branch_id, barkod)` tekil
 * dizininden tek sorgu); saklanan barkoddan satır. Arşivlenmiş dahil
 */
async function denkSatirlari(db: Exec, subeId: string, kod: string): Promise<Map<string, typeof s.perakendeUrunler.$inferSelect>> {
  const t = s.perakendeUrunler;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, subeId), inArray(t.barkod, barkodDenkleri(kod))));
  return new Map(rows.map((r) => [r.barkod!, r]));
}

/**
 * Barkodla ürün (okutulan metin kasanın kuralıyla çevrilir: boşluklar atılır, büyük harf; görünmeyen karakterler de atılır):
 * önce tam eşitlik; yoksa denk biçimlerden (12 haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E) yalnız tek ürün varsa o
 * (`denkBul`; birden çoğu varsa null). Arşivlenmiş dahil; yoksa null
 */
export async function barkodlaBul(kisi: KatalogKisisi, subeId: string, barkod: string, db: DB = getDb()): Promise<PerakendeUrunu | null> {
  await kapi(db, kisi, subeId, false);
  const kod = barkodYaz(aramaMetni(typeof barkod === "string" ? barkod : ""));
  if (!kod) return null;
  const satirlar = await denkSatirlari(db, subeId, kod);
  const r = denkBul(kod, (x) => satirlar.get(x));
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

/**
 * Yazımın beklediği sürüm (KP-23): düzenleme formu ve arşiv düğmesi ürünü açtığı andaki `rev`'i taşır. Verilmezse denetim yok
 * (var olan çağıranlar, içe aktarma)
 */
export interface RevSecenegi {
  beklenenRev?: number | null;
  /** Formun açıldığı andaki az kalan eşiği: yalnız eşik değişince `rev` artmaz, aradaki değişikliği bu yakalar. Verilmezse denetim yok */
  beklenenAzEsigi?: number | null;
  /** İşlem geçmişinde değişen alanın yanına yazılan not: elle yazılan barkodla mağaza içi kod ayrılsın ("barkod, mağaza içi kod") */
  gecmisNotu?: string;
}

function revDegisti(rev: number, beklenen: number | null | undefined): boolean {
  return beklenen != null && rev !== beklenen;
}

/** Barkodun ve stok kodunun tekillik cümleleri (denk biçimle çakışmada öbür ürünün saklanan barkodu da yazılır) */
/** Barkod çakışmasının cümlesinin başı (mağaza içi kod veren iş çakışmayı bununla tanır) */
export const BARKOD_CAKISTI = magazaHata.tr.katalog.barkodVar;
const barkodCakisti = (ad: string, denk?: string) => magazaHata.tr.katalog.barkodVarUrun(denk ? `${ad} (${denk})` : ad);
const skuCakisti = (ad: string) => magazaHata.tr.katalog.skuVarUrun(ad);

/**
 * Şubede aynı barkodu ya da stok kodunu taşıyan başka ürün varsa cümlesi (arşivlenmiş dahil). Barkodun denk biçimi de
 * çakışmadır (kasanın kuralı: aynı GTIN iki ürüne yazılamaz; UPC-E ile UPC-A karşılığı da): okutma ikisini ayıramaz. Önce tam
 * eşitlik söylenir; denk çakışmada öbür ürünün saklanan barkodu cümlededir. Veritabanının tekil dizini yalnız tam eşitliği
 * tutar: denk biçimin yarışını bu denetim yakalar
 */
async function tekillikHatasi(db: Exec, subeId: string, u: { barkod: string | null; sku: string | null }, haric: number | null): Promise<string | null> {
  const t = s.perakendeUrunler;
  const baska = haric === null ? undefined : ne(t.id, haric);
  if (u.barkod) {
    const rows = await db
      .select({ ad: t.ad, barkod: t.barkod })
      .from(t)
      .where(and(eq(t.branchId, subeId), inArray(t.barkod, barkodDenkleri(u.barkod)), baska))
      .orderBy(asc(t.id));
    const r = rows.find((x) => x.barkod === u.barkod) ?? rows[0];
    if (r) return r.barkod === u.barkod ? barkodCakisti(r.ad) : barkodCakisti(r.ad, r.barkod!);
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
// dışa açık: yalnız src/server/perakende/* kullanır
export function tekilIhlali(e: unknown): string | null {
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
  throw new UserError(dizin.includes("sku") ? magazaHata.tr.katalog.skuVar : magazaHata.tr.katalog.barkodVar);
}

/** Para tutarının işlem geçmişindeki hali (şubenin para biriminde; alt birim → ana birim) */
// dışa açık: yalnız src/server/perakende/* kullanır
export function tutarMetni(v: number | null, currency: string): string {
  return v == null ? "yok" : paraBicimi(currency).money(v / ALT_BIRIM);
}

/** Ürünün işlem geçmişindeki adı: "Duvet Cover Beige 200x220 (8680000000017)" */
// dışa açık: yalnız src/server/perakende/* kullanır
export function urunEtiketi(u: { ad: string; barkod: string | null; sku: string | null }): string {
  const kod = u.barkod ?? u.sku;
  return kod ? `${u.ad} (${kod})` : u.ad;
}

async function gecmiseYaz(tx: Tx, kisi: KatalogKisisi, subeId: string, action: string, detail: string): Promise<void> {
  await tx.insert(s.activityLog).values({ userName: kisi.name, userId: kisi.id, action, detail: detail.slice(0, 500), via: currentVia(), branchId: subeId });
}

/**
 * Ürünün kendi geçmişi (KP-23; perakende_urun_gecmisi): ürün sayfası şubenin dilinde yazar. İşlem geçmişi (activity_log) aynı
 * yazımda denetim kaydı olarak ayrıca yazılır
 */
async function urunGecmisineYaz(tx: Tx, kisi: KatalogKisisi, subeId: string, urunId: number, tur: GecmisTuru, degisim: UrunGecmisDegisimi = {}, toplu = false): Promise<void> {
  await tx.insert(s.perakendeUrunGecmisi).values({ branchId: subeId, urunId, tur, degisim, toplu, kisiId: kisi.id, kisiAdi: kisi.name.slice(0, 80) });
}

function girdiOku<T>(sonuc: { success: true; data: T } | { success: false; error: ZodError }): T {
  if (!sonuc.success) throw new UserError(semaHatasi(sonuc.error));
  return sonuc.data;
}

/**
 * Ürün kuralının ilk hatası (urunKuraliHatasi). Kurallar mağazanın varsayılan KDV'sine bağlı değil, yalnız vergi kodunun
 * cümlesi onu söyler ("boşsa şubenin varsayılanı C"): varsayılan yalnız hata varken okunur
 */
async function kuralHatasi(db: Exec, u: UrunKuralGirdisi, sube: KatalogSubesi): Promise<string | null> {
  if (!urunKuraliHatasi(u, sube)) return null;
  return urunKuraliHatasi(u, { ...sube, vergiVarsayilani: await kdvVarsayilaniOku(db, sube.id) });
}

/** Yazılan kategori yolunun mağazada kayıtlı yazımı (`KategoriYazimi`); düzenlenen ürünün kendi yazımı (`haric`) sayılmaz */
async function kategoriYaziminaUy(db: Exec, sube: KatalogSubesi, yol: string | null, haric: number | null): Promise<string | null> {
  if (yol === null) return null;
  const t = s.perakendeUrunler;
  const rows = await db
    .select({ yol: t.kategoriYolu, n: count() })
    .from(t)
    .where(and(eq(t.branchId, sube.id), isNotNull(t.kategoriYolu), ...(haric === null ? [] : [ne(t.id, haric)])))
    .groupBy(t.kategoriYolu);
  return new KategoriYazimi(rows, sube.country).uydur(yol);
}

/** Yeni ürün: ad ve fiyat zorunlu; tek işlemde satır ve işlem geçmişi */
export async function urunOlustur(kisi: KatalogKisisi, subeId: string, girdi: UrunOlusturmaGirdisi, db: DB = getDb()): Promise<YazimSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = girdiOku(urunOlusturmaSemasi.safeParse(girdi));
  if (d.alisMaliyeti != null && !maliyetGorur(kisi.role)) throw new UserError(magazaHata.tr.katalog.maliyetYetki);
  // KRA alanları yalnız Kenya'da (sahibin kararı, 15 Aralık 2026): Türkiye'de yeni ürüne null olmayan KRA değeri yazılmaz
  const kra = kraAlanHatasi(d, sube.country);
  if (kra) throw new UserError(kra);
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
    azEsigi: d.azEsigi ?? null,
    menseUlke: d.menseUlke ?? null,
    ambalajBirimi: d.ambalajBirimi ?? null,
    miktarBirimi: d.miktarBirimi ?? null,
    siniflandirmaKodu: d.siniflandirmaKodu ?? null,
    aktif: d.aktif ?? true,
    olusturanId: kisi.id,
    guncelleyenId: kisi.id,
  };
  const kural = await kuralHatasi(db, yeni, sube);
  if (kural) throw new UserError(kural);
  try {
    const { satir, eslesme } = await db.transaction(async (tx) => {
      const guncel = await subeKilitle(tx, sube.id);
      const kraGuncel = kraAlanHatasi(yeni, guncel.country);
      if (kraGuncel) throw new UserError(kraGuncel);
      const kuralGuncel = await kuralHatasi(tx, yeni, guncel);
      if (kuralGuncel) throw new UserError(kuralGuncel);
      // Bekleyen barkod: açık stok belgeleri üründen önce kilitlenir (kilit sırası acikBelgeleriKilitle'de)
      const belgeler = yeni.barkod || yeni.sku ? await acikBelgeleriKilitle(tx, sube.id) : [];
      const cakisma = await tekillikHatasi(tx, sube.id, yeni, null);
      yeni.kategoriYolu = await kategoriYaziminaUy(tx, sube, yeni.kategoriYolu, null);
      if (cakisma) throw new UserError(cakisma);
      const [r] = await tx.insert(s.perakendeUrunler).values(yeni).returning();
      const ek = [`fiyat ${tutarMetni(r.fiyat, sube.currency)}`, ...(r.listeFiyati != null ? [`liste fiyatı ${tutarMetni(r.listeFiyati, sube.currency)}`] : [])];
      await gecmiseYaz(tx, kisi, sube.id, "Perakende ürünü eklendi", `${urunEtiketi(r)}: ${ek.join(", ")}`);
      await urunGecmisineYaz(tx, kisi, sube.id, r.id, "eklendi", { fiyat: [null, r.fiyat], ...(r.listeFiyati != null ? { liste: [null, r.listeFiyati] as [null, number] } : {}) });
      await touchBranchMenu(tx, [sube.id]);
      return { satir: r, eslesme: await tanitilanBarkodlariBagla(tx, kisi, sube.id, belgeler, [r]) };
    });
    return { urun: yanit(satir, maliyetGorur(kisi.role)), uyarilar: uyarilar(satir.barkod), ...(eslesme ? { eslesme } : {}) };
  } catch (e) {
    if (e instanceof UserError) throw e;
    return yarisHatasi(db, e, sube.id, yeni, null);
  }
}

function uyarilar(barkod: string | null): string[] {
  const u = barkodUyarisi(barkod);
  return u ? [u] : [];
}

/** İşlem geçmişinde alanların adı (fiyat ve liste fiyatı ayrı satırda, eski → yeni); ülkeye göre adı `alanAdiMetni` verir */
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
  azEsigi: "az kalan eşiği",
  menseUlke: "menşe ülke",
  ambalajBirimi: "ambalaj birimi",
  miktarBirimi: "miktar birimi",
  siniflandirmaKodu: "sınıflandırma kodu",
  aktif: "satış durumu",
};

/**
 * Alanın işlem geçmişindeki adı, şubenin ülkesine göre: Türkiye'de vergi kodu KDV oranıdır ("KDV oranı"), Kenya'da "vergi
 * kodu"; öbür alanlar `ALAN_ADI`'ndan (tanınmayan alan kendi adıyla)
 */
// dışa açık: yalnız src/server/perakende/* kullanır (günlük satırı: ret cümlesi değil, CEVIRI'de yok)
export function alanAdiMetni(alan: string, country: string | null | undefined): string {
  return alan === "vergiKodu" && !magazaVergisi(country).kodGider ? "KDV oranı" : (ALAN_ADI[alan] ?? alan);
}

/**
 * Yazımda yalnız az kalan eşiği mi değişti. O zaman `rev` ve `updated_at` artmaz (açık ürün formu ve toplu önizleme geçerli
 * kalır), ama menü işareti oynar: eşik kasaya menü kaleminin `azEsigi` alanıyla gider (docs/MAGAZA-STOK.md › Az kalan eşiği).
 * Kimin ne zaman yazdığı ürünün geçmişinde ve işlem geçmişinde
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export function yalnizAzEsigi(degisenAlanlar: readonly string[]): boolean {
  return degisenAlanlar.length > 0 && degisenAlanlar.every((k) => k === "azEsigi");
}

/**
 * Yazılacak ürün satırının kilidi: iki yazım sırayla işler, ama ürüne bağlanan satırın (stok belgesi satırı, okutma) yabancı
 * anahtar kilidiyle çakışmaz. `for update` olsaydı kasadaki sayımın satırlarını yeniden kuran ürün tanıtma ile aynı anda başka
 * ürünün fiyatını yazan işlem birbirini beklerdi (menü işareti ve ürün satırı; toplu işlemde yalnız ürün satırları)
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export const URUN_KILIDI = "no key update";

/** Değişince okutmanın bulduğu ürünü değiştiren alanlar: okutma barkodla, barkodsuz üründe stok koduyla ve adetle bağlanır */
// dışa açık: yalnız src/server/perakende/* kullanır
export const TANITAN_ALANLAR = ["barkod", "sku", "satisBirimi"] as const;

/**
 * Barkodu, stok kodunu ya da satış birimini değiştirecek düzenlemede şubenin açık stok belgeleri, ürün satırından önce kilitli; değiştirmeyen
 * kayıtta (ör. fiyat; form bütün alanları gönderir) kilit yok, null
 */
async function tanitmaKilidi(tx: Tx, subeId: string, id: number, d: { barkod?: string | null; sku?: string | null; satisBirimi?: string }) {
  if (TANITAN_ALANLAR.every((x) => d[x] === undefined)) return null;
  const t = s.perakendeUrunler;
  const [r] = await tx.select({ barkod: t.barkod, sku: t.sku, satisBirimi: t.satisBirimi }).from(t).where(and(eq(t.branchId, subeId), eq(t.id, id)));
  const degisir = !!r && TANITAN_ALANLAR.some((x) => d[x] !== undefined && d[x] !== r[x]);
  return degisir ? acikBelgeleriKilitle(tx, subeId) : null;
}

/**
 * Düzenleme (yama): yalnız gönderilen alanlar değişir, gönderilmeyen alan yerinde kalır. Arşivlenmiş ürün önce geri alınır.
 * Kurallar birleşmiş hâle bakar (liste fiyatı yeni fiyattan küçük olamaz). Değişen alan yoksa yazım yok (rev artmaz).
 * Yalnız az kalan eşiği değiştiyse eşik ve geçmiş yazılır, menü işareti oynar, rev artmaz (`yalnizAzEsigi`)
 */
export async function urunGuncelle(kisi: KatalogKisisi, subeId: string, id: number, yama: UrunDuzenlemeGirdisi, db: DB = getDb(), secenek: RevSecenegi = {}): Promise<YazimSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = girdiOku(urunDuzenlemeSemasi.safeParse(yama));
  const maliyet = maliyetGorur(kisi.role);
  if (d.alisMaliyeti !== undefined && !maliyet) throw new UserError(magazaHata.tr.katalog.maliyetYetki);
  if (!kimlikGecerli(id)) throw new UserError(URUN_YOK);
  let tekil = { barkod: null as string | null, sku: null as string | null };
  try {
    const sonuc = await db.transaction(async (tx) => {
      const guncel = await subeKilitle(tx, sube.id);
      const belgeler = await tanitmaKilidi(tx, sube.id, id, d);
      const [eski] = await tx
        .select()
        .from(s.perakendeUrunler)
        .where(and(eq(s.perakendeUrunler.branchId, sube.id), eq(s.perakendeUrunler.id, id)))
        .for(URUN_KILIDI);
      if (!eski) throw new UserError(URUN_YOK);
      if (revDegisti(eski.rev, secenek.beklenenRev)) throw new UserError(URUN_DEGISTI);
      if (d.azEsigi !== undefined && secenek.beklenenAzEsigi !== undefined && eski.azEsigi !== secenek.beklenenAzEsigi) throw new UserError(URUN_DEGISTI);
      if (eski.arsivlendiAt) throw new UserError(magazaHata.tr.katalog.arsivde);
      // Kategori değişiyorsa mağazadaki yazımıyla yazılır
      if (d.kategoriYolu != null && d.kategoriYolu !== eski.kategoriYolu) d.kategoriYolu = await kategoriYaziminaUy(tx, sube, d.kategoriYolu, eski.id);
      const degisen: Partial<Satir> = {};
      for (const [k, v] of Object.entries(d) as [keyof typeof d, unknown][]) {
        if (v === undefined) continue;
        const once = eski[k as keyof Satir];
        if (JSON.stringify(once) !== JSON.stringify(v)) (degisen as Record<string, unknown>)[k] = v;
      }
      if (!Object.keys(degisen).length) return { satir: eski, yazildi: false, eslesme: null };
      const tanitildi = TANITAN_ALANLAR.some((x) => x in degisen);
      // Barkod, stok kodu ya da birim kilitsiz okumadan sonra değişti: belgeler kilitlenmedi, üründen sonra kilitlenemez
      if (tanitildi && !belgeler) throw new UserError(URUN_DEGISTI);
      // KRA alanları yalnız Kenya'da: Türkiye'de yalnız DEĞİŞEN ve null olmayan KRA değeri reddedilir (birleşmiş satıra
      // bakılmaz: kayıtlı KRA değeri taşıyan eski ürün kaydedilebilir kalır; null'a çekmek serbest)
      const kra = kraAlanHatasi(degisen, guncel.country);
      if (kra) throw new UserError(kra);
      const sonra = { ...eski, ...degisen };
      const surumArtar = !yalnizAzEsigi(Object.keys(degisen));
      // Yalnız eşik değişiyorsa satış kuralları yeniden denetlenmez (eşik onlara girmez)
      const kural = surumArtar ? await kuralHatasi(tx, sonra, guncel) : null;
      if (kural) throw new UserError(kural);
      tekil = { barkod: "barkod" in degisen ? sonra.barkod : null, sku: "sku" in degisen ? sonra.sku : null };
      const cakisma = await tekillikHatasi(tx, sube.id, tekil, eski.id);
      if (cakisma) throw new UserError(cakisma);
      const [r] = await tx
        .update(s.perakendeUrunler)
        .set({ ...degisen, ...(surumArtar ? { rev: sql`${s.perakendeUrunler.rev} + 1`, updatedAt: new Date(), guncelleyenId: kisi.id } : {}) })
        .where(eq(s.perakendeUrunler.id, eski.id))
        .returning();
      const etiket = urunEtiketi(r);
      if ("fiyat" in degisen || "listeFiyati" in degisen) {
        const parca = [
          ...("fiyat" in degisen ? [`fiyat ${tutarMetni(eski.fiyat, sube.currency)} → ${tutarMetni(r.fiyat, sube.currency)}`] : []),
          ...("listeFiyati" in degisen ? [`liste fiyatı ${tutarMetni(eski.listeFiyati, sube.currency)} → ${tutarMetni(r.listeFiyati, sube.currency)}`] : []),
        ];
        await gecmiseYaz(tx, kisi, sube.id, "Perakende fiyatı değişti", `${etiket}: ${parca.join(", ")}`);
        await urunGecmisineYaz(tx, kisi, sube.id, r.id, "fiyat", {
          ...("fiyat" in degisen ? { fiyat: [eski.fiyat, r.fiyat] as [number, number] } : {}),
          ...("listeFiyati" in degisen ? { liste: [eski.listeFiyati, r.listeFiyati] as [number | null, number | null] } : {}),
        });
      }
      const obur = Object.keys(degisen).filter((k) => k !== "fiyat" && k !== "listeFiyati");
      if (obur.length) {
        await gecmiseYaz(tx, kisi, sube.id, "Perakende ürünü güncellendi", `${etiket}: ${[...obur.map((k) => alanAdiMetni(k, guncel.country)), ...(secenek.gecmisNotu ? [secenek.gecmisNotu] : [])].join(", ")}`);
        await urunGecmisineYaz(tx, kisi, sube.id, r.id, "guncellendi", { alanlar: obur });
      }
      await touchBranchMenu(tx, [sube.id]);
      const eslesme = tanitildi ? await tanitilanBarkodlariBagla(tx, kisi, sube.id, belgeler!, [eski, r]) : null;
      return { satir: r, yazildi: true, eslesme };
    });
    return { urun: yanit(sonuc.satir, maliyet), uyarilar: sonuc.yazildi && d.barkod !== undefined ? uyarilar(sonuc.satir.barkod) : [], ...(sonuc.eslesme ? { eslesme: sonuc.eslesme } : {}) };
  } catch (e) {
    if (e instanceof UserError) throw e;
    return yarisHatasi(db, e, sube.id, tekil, id);
  }
}

/**
 * Arşivle (`arsiv: true`) ya da arşivden geri al (`false`). Silme yok: stok belgesi satırı ürüne bağlanacak (KP-46a).
 * Arşivdeki ürün barkodunu ve stok kodunu tutar (tekillik arşivi de kapsar), geri alınınca çakışma çıkmaz. Arşivden alınan
 * ürüne bekleyen okutmaları düzenlemedeki gibi aynı işlemde bağlanır (`eslesme`; yoksa anahtar yok)
 */
export async function urunArsivle(kisi: KatalogKisisi, subeId: string, id: number, arsiv: boolean, db: DB = getDb(), secenek: RevSecenegi = {}): Promise<PerakendeUrunu & { eslesme?: EslesmeSonucu }> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!kimlikGecerli(id)) throw new UserError(URUN_YOK);
  const { satir, eslesme } = await db.transaction(async (tx) => {
    await subeKilitle(tx, sube.id);
    // Bekleyen barkod: açık stok belgeleri üründen önce kilitlenir (kilit sırası acikBelgeleriKilitle'de)
    const belgeler = arsiv ? [] : await acikBelgeleriKilitle(tx, sube.id);
    const [eski] = await tx
      .select()
      .from(s.perakendeUrunler)
      .where(and(eq(s.perakendeUrunler.branchId, sube.id), eq(s.perakendeUrunler.id, id)))
      .for(URUN_KILIDI);
    if (!eski) throw new UserError(URUN_YOK);
    if (!!eski.arsivlendiAt === arsiv) return { satir: eski, eslesme: null };
    if (revDegisti(eski.rev, secenek.beklenenRev)) throw new UserError(URUN_DEGISTI);
    const [r] = await tx
      .update(s.perakendeUrunler)
      .set({ arsivlendiAt: arsiv ? new Date() : null, rev: sql`${s.perakendeUrunler.rev} + 1`, updatedAt: new Date(), guncelleyenId: kisi.id })
      .where(eq(s.perakendeUrunler.id, eski.id))
      .returning();
    await gecmiseYaz(tx, kisi, sube.id, arsiv ? "Perakende ürünü arşivlendi" : "Perakende ürünü arşivden alındı", urunEtiketi(r));
    await urunGecmisineYaz(tx, kisi, sube.id, r.id, arsiv ? "arsivlendi" : "arsivden_alindi");
    await touchBranchMenu(tx, [sube.id]);
    return { satir: r, eslesme: arsiv ? null : await tanitilanBarkodlariBagla(tx, kisi, sube.id, belgeler, [r]) };
  });
  return { ...yanit(satir, maliyetGorur(kisi.role)), ...(eslesme ? { eslesme } : {}) };
}

/**
 * Şubenin kataloğunda satır var mı (arşivlenmiş dahil): şube profili kilidi (src/server/actions/branches.ts) ve şube
 * silme engeli buna bakar. Kapısız: yalnız sunucu içi okuma, hiçbir ürün bilgisi döndürmez
 */
export async function katalogSatiriVar(branchId: string, db: Exec = getDb()): Promise<boolean> {
  const [r] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, branchId)).limit(1);
  return !!r;
}

// ---------------------------------------------------------------- Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026)

/** Ülkenin tablosunda olmayan oran seçilirse (eski sekme, elle gönderilen değer) */
export const KDV_GECERSIZ = magazaHata.tr.katalog.kdvGecersiz;

/**
 * Mağazanın kayıtlı varsayılan KDV kodu (şube ayarı `magaza.kdv`; biçimi denetlenmiş ham değer: ülkenin tablosunda olup
 * olmadığına okuyan bakar, src/lib/perakende/vergi.ts subeKdvVarsayilani). Kapısız: yalnız bu dizin, kapıdan sonra çağırır
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function kdvVarsayilaniOku(db: Exec, subeId: string): Promise<string | null> {
  const bs = s.branchSettings;
  const [r] = await db
    .select({ value: bs.value })
    .from(bs)
    .where(and(eq(bs.branchId, subeId), eq(bs.grp, STORE_VAT_GROUP.id), isNull(bs.sameAs)));
  const v = r?.value;
  return STORE_VAT_GROUP.read(v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}, {}).varsayilan;
}

/** Mağazanın KDV durumu (Ürünler ve ürün ekranları): ülke, kayıtlı seçim ve oranı olmadığı için kasaya gitmeyen ürünler */
export interface MagazaKdvDurumu {
  country: string;
  /** Kayıtlı seçim (ülkenin tablosunda olmayabilir: ekran kdvGorunumu ile `gecersiz` der) */
  kayitli: string | null;
  /**
   * Kendi oranı olmayan ve mağazanın oranı da olmadığı için kasaya gönderilmeyen ürün sayısı (arşivdekiler sayılmaz):
   * yalnız Türkiye'de oran seçilmemişken; başka durumda 0
   */
  gitmeyen: number;
}

/**
 * Mağazanın KDV durumunu okur. Kapı ürün ekranlarınınki (`katalog.yonet`; Ürün bul `stok.say` ile de okur: oran maliyet ya
 * da kâr değildir). Kafe şubesinde kapı durur, ayar okunmaz
 */
export async function magazaKdvOku(kisi: KatalogKisisi, subeId: string, db: DB = getDb(), yetenekler: readonly Capability[] = ["katalog.yonet"]): Promise<MagazaKdvDurumu> {
  const sube = await kapi(db, kisi, subeId, false, yetenekler);
  const kayitli = await kdvVarsayilaniOku(db, sube.id);
  if (kdvGorunumu(sube.country, "tr", kayitli).varsayilan !== null) return { country: sube.country, kayitli, gitmeyen: 0 };
  const t = s.perakendeUrunler;
  const [r] = await db
    .select({ n: count() })
    .from(t)
    .where(and(eq(t.branchId, sube.id), isNull(t.vergiKodu), isNull(t.arsivlendiAt)));
  return { country: sube.country, kayitli, gitmeyen: Number(r?.n ?? 0) };
}

/** Mağazanın KDV seçiminin sonucu */
export interface MagazaKdvKaydi {
  /** Değer değişti mi (aynı seçim yazılmaz, menü işareti oynamaz) */
  degisti: boolean;
  /** Yazılan seçim (null: seçim kaldırıldı) */
  varsayilan: string | null;
}

/**
 * Mağazanın varsayılan KDV'sini yazar (Ürünler ekranı ve Şube ayarları; yönetici ve o mağazanın müdürü: kapı `katalog.yonet`,
 * müdür yalnız kendi şubesi, kafe ve kapalı şube reddedilir). Kod ülkenin tablosundan (Türkiye "20", "10", "1", "0"; Kenya
 * "B", "C", "A"); null ya da boş seçimi kaldırır. Tek işlem: şubenin satırı kilitlenir (`for no key update`: profil
 * düzenlemesinin `for update`'iyle ve kataloğun yazımlarının `for share`'iyle sıralanır; içe aktarma, toplu işlem ve ürün
 * formu varsayılanı o kilidin altında okur), iş türü, açıklık ve ülke yeniden denetlenir, ayar yazılır (grubun kilidiyle),
 * işlem geçmişine "Şube ayarı" satırı ve şubenin menü işareti (`touchBranchMenu`: kasa ürünleri yeni oranla yeniden çeker).
 * Seçim aynıysa hiçbir şey yazılmaz. Kafe şubelerinin işareti hiç oynamaz
 */
export async function magazaKdvYaz(kisi: KatalogKisisi, subeId: string, kod: unknown, db: DB = getDb()): Promise<MagazaKdvKaydi> {
  const sube = await kapi(db, kisi, subeId, true);
  if (kod != null && typeof kod !== "string") throw new UserError(KDV_GECERSIZ);
  const yeni = typeof kod === "string" && kod.trim() ? kod.trim() : null;
  return db.transaction(async (tx) => {
    const [b] = await tx
      .select({ id: s.branches.id, name: s.branches.name, active: s.branches.active, country: s.branches.country, businessType: s.branches.businessType })
      .from(s.branches)
      .where(eq(s.branches.id, sube.id))
      .for("no key update");
    if (!b) throw new UserError(magazaHata.tr.ortak.subeYok);
    if (isTuruOf(b.businessType) !== "perakende") throw new UserError(KATALOG_PERAKENDE_DEGIL);
    if (!b.active) throw new UserError(KATALOG_SUBE_KAPALI);
    if (yeni !== null && !kdvKoduGecerli(yeni, b.country)) throw new UserError(KDV_GECERSIZ);
    const once = await kdvVarsayilaniOku(tx, b.id);
    if (once === yeni) return { degisti: false, varsayilan: yeni };
    await putBranchSetting(tx, STORE_VAT_GROUP, b.id, { varsayilan: yeni }, kisi.name);
    const g = kdvGorunumu(b.country, "tr", null);
    const ad = (k: string | null) => (k ? kdvAdi(g, k) : "seçilmedi");
    await logSetting(tx, { id: kisi.id, name: kisi.name }, "Şube ayarı", `${b.name} · ${STORE_VAT_GROUP.label}: ${ad(once)} → ${ad(yeni)}`, b.id);
    // Kasaya giden kalemlerin KDV'si değişti: şubenin menü işareti aynı işlemde
    await touchBranchMenu(tx, [b.id]);
    return { degisti: true, varsayilan: yeni };
  });
}

/** Ekranın KDV görünümü (şubenin dilinde): ülkenin tablosu ve mağazanın seçimi */
export function magazaKdvGorunumu(d: MagazaKdvDurumu, dil: string | null | undefined): KdvGorunumu & { gitmeyen: number } {
  return { ...kdvGorunumu(d.country, dil, d.kayitli), gitmeyen: d.gitmeyen };
}

// ---------------------------------------------------------------- Ürün ekranları (KP-23)

/**
 * Ürün bulmanın kapısı (KP-23): `katalog.yonet` ya da `stok.say` (personel de rafta okutur), "Tümü" ve kafe şubesi reddedilir,
 * müdür ve personel yalnız kendi şubesi. Okuma: kapalı şube de okunur
 */
export async function bulmaKapisi(kisi: KatalogKisisi, subeId: string, db: DB = getDb()): Promise<{ id: string; name: string; country: string; currency: string }> {
  const b = await kapi(db, kisi, subeId, false, ["katalog.yonet", "stok.say"]);
  return { id: b.id, name: b.name, country: b.country, currency: b.currency };
}

/**
 * Okutulan ya da yazılan kodla ürün (ürün bulma ve Ürünler'in okutması): önce barkod tam (kasanın kuralıyla çevrilir), yoksa
 * stok kodu tam, yoksa barkodun denk biçimi (12 haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E; `denkBul`: yalnız tek ürün
 * çıkarsa, birden çoğunda bulunamadı), o da yoksa stok kodunun ekrandaki yazımı (sondaki nokta sayılmaz, `skuGosterimi`; yine
 * yalnız tek ürün çıkarsa). Tam eşitlik (barkod ya da stok kodu) önce gelir: öbürlerine yalnız hiçbir şeyin tam tutmadığı kodda
 * bakılır. Arşivdeki dahil; yoksa null. Alış maliyeti hiçbir rolün yanıtında yok (ürün bulmada
 * maliyet gösterilmez). `yalnizBarkod`: stok koduna bakılmaz (Ürünler'in arama kutusu: stok kodu orada başıyla aranır, "MC-01"
 * MC-010'u da listeler; yalnız barkodun tam ya da denk eşleşmesi ürünü doğrudan açar)
 */
export async function koduylaBul(
  kisi: KatalogKisisi,
  subeId: string,
  kod: string,
  db: DB = getDb(),
  yetenekler: readonly Capability[] = ["katalog.yonet", "stok.say"],
  secenek: { yalnizBarkod?: boolean } = {},
): Promise<PerakendeUrunu | null> {
  await kapi(db, kisi, subeId, false, yetenekler);
  const metin = aramaMetni(typeof kod === "string" ? kod : "");
  const barkod = barkodYaz(metin);
  const sku = urunKoduYaz(metin);
  if (!barkod && !sku) return null;
  const t = s.perakendeUrunler;
  const barkodlu = barkod && barkod.length <= 80 ? await denkSatirlari(db, subeId, barkod) : null;
  const tam = barkodlu?.get(barkod!);
  if (tam) return yanit(tam, false, false);
  if (sku && sku.length <= 80 && !secenek.yalnizBarkod) {
    const [r] = await db.select().from(t).where(and(eq(t.branchId, subeId), eq(t.sku, sku)));
    if (r) return yanit(r, false, false);
  }
  if (barkodlu?.size) {
    const r = denkBul(barkod!, (x) => barkodlu.get(x));
    return r ? yanit(r, false, false) : null;
  }
  if (!sku || sku.length > 80 || secenek.yalnizBarkod) return null;
  const noktasiz = await db.select().from(t).where(and(eq(t.branchId, subeId), eq(noktasizSku(t.sku), skuGosterimi(sku)))).limit(2);
  return noktasiz.length === 1 ? yanit(noktasiz[0], false, false) : null;
}

/** Kimlikle ürün, ürün bulmanın kapısıyla (personel de; çeşide dokunmak): alış maliyeti hiçbir rolün yanıtında yok */
export async function urunGetirMaliyetsiz(
  kisi: KatalogKisisi,
  subeId: string,
  id: number,
  db: DB = getDb(),
  yetenekler: readonly Capability[] = ["katalog.yonet", "stok.say"],
): Promise<PerakendeUrunu | null> {
  await kapi(db, kisi, subeId, false, yetenekler);
  if (!kimlikGecerli(id)) return null;
  const [r] = await db
    .select()
    .from(s.perakendeUrunler)
    .where(and(eq(s.perakendeUrunler.branchId, subeId), eq(s.perakendeUrunler.id, id)));
  return r ? yanit(r, false, false) : null;
}

/**
 * Aynı gruptaki çeşitler (grup kodu aynı; renk, ebat): ürünün kendisi hariç, arşivdekiler sonda, ada ve niteliğe göre. Grup
 * kodu boşsa boş liste. Maliyet yok. `yetenekler`: Ürünler (katalog.yonet) ya da ürün bulma (stok.say da)
 */
export async function grupCesitleri(
  kisi: KatalogKisisi,
  subeId: string,
  grupKodu: string | null,
  haricId: number | null,
  db: DB = getDb(),
  yetenekler: readonly Capability[] = ["katalog.yonet"],
): Promise<PerakendeUrunu[]> {
  await kapi(db, kisi, subeId, false, yetenekler);
  const kod = typeof grupKodu === "string" ? urunKoduYaz(grupKodu) : null;
  if (!kod) return [];
  const t = s.perakendeUrunler;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.grupKodu, kod), haricId != null && kimlikGecerli(haricId) ? ne(t.id, haricId) : undefined))
    .orderBy(sql`${t.arsivlendiAt} is not null`, ...adSirasi())
    .limit(CESIT_EN_COK);
  return rows.map((r) => yanit(r, false, false));
}

/** Kategori ağacı (durum süzgeciyle): kategori yolu başına sayı, ağaç saf kuralla kurulur (src/lib/perakende/urun-ekrani.ts) */
export async function katalogAgaci(kisi: KatalogKisisi, subeId: string, durum: KatalogDurumu = "acik", db: DB = getDb()): Promise<KategoriAgaci> {
  return (await katalogAgaclari(kisi, subeId, { durum }, db)).tam;
}

/**
 * Ürünler'in kategori ağaçları tek sorguda: `tam` durum süzgecinin bütün ürünleri; `agac` aynı süzgeçte aramaya uyanlar (arama
 * boşsa `tam`'ın kendisi). Aramada eşleşmesi olmayan kategori ağaçta yoktur; seçili kategori (`kategori`) sıfırla da kalır ki
 * ekran nerede olduğunu göstersin
 */
export async function katalogAgaclari(kisi: KatalogKisisi, subeId: string, secenek: ListeSuzgeci = {}, db: DB = getDb()): Promise<{ tam: KategoriAgaci; agac: KategoriAgaci }> {
  const sube = await kapi(db, kisi, subeId, false);
  const durum = secenek.durum ?? "acik";
  if (!Object.hasOwn(DURUM_KOSULU, durum)) throw new UserError(magazaHata.tr.katalog.suzgecYok);
  const t = s.perakendeUrunler;
  const arama = aramaKosulu(sube, secenek.arama);
  const rows = await db
    .select({ yol: t.kategoriYolu, n: count(), aranan: arama ? sql<number>`count(*) filter (where ${arama.kosul})`.mapWith(Number) : count() })
    .from(t)
    .where(and(eq(t.branchId, sube.id), DURUM_KOSULU[durum]))
    .groupBy(t.kategoriYolu);
  const tam = kategoriAgaciKur(rows.map((r) => ({ yol: r.yol, n: Number(r.n) })));
  if (!arama) return { tam, agac: tam };
  const bulunan = rows.filter((r) => r.aranan > 0).map((r) => ({ yol: r.yol, n: r.aranan }));
  const secili = secenek.kategori && rows.some((r) => kategoriOnekiTutar(r.yol, secenek.kategori!)) ? [{ yol: secenek.kategori, n: 0 }] : [];
  return { tam, agac: kategoriAgaciKur([...bulunan, ...secili]) };
}

/** Ürünün işlem geçmişinin satırı (ürün sayfası; şubenin dilinde yazılır) */
export interface UrunGecmisSatiri {
  id: number;
  tur: GecmisTuru;
  degisim: UrunGecmisDegisimi;
  toplu: boolean;
  kisi: string | null;
  an: string;
}

/** Ürünün kendi geçmişi (en yeni önce, en çok 50); ürün bu şubenin değilse boş */
export async function urunGecmisi(kisi: KatalogKisisi, subeId: string, id: number, db: DB = getDb()): Promise<UrunGecmisSatiri[]> {
  await kapi(db, kisi, subeId, false);
  if (!kimlikGecerli(id)) return [];
  const g = s.perakendeUrunGecmisi;
  const rows = await db
    .select()
    .from(g)
    .where(and(eq(g.branchId, subeId), eq(g.urunId, id)))
    .orderBy(desc(g.id))
    .limit(GECMIS_SATIRI);
  return rows.map((r) => ({ id: r.id, tur: r.tur as GecmisTuru, degisim: r.degisim ?? {}, toplu: r.toplu, kisi: r.kisiAdi, an: r.at.toISOString() }));
}

// ---------------------------------------------------------------- Toplu işlemler (KP-23)

/** Toplu işlemin hedefi: listede seçilen ürünler ya da süzgecin tamamı (en çok 5.000) */
export type TopluSecim = { ids: number[] } | { suzgec: Pick<ListeSecenekleri, "arama" | "kategori" | "durum"> };

export interface OnizlemeSatiri {
  id: number;
  ad: string;
  nitelikler: UrunNiteligi[];
  eski: TopluDeger;
  yeni: TopluDeger;
}

/**
 * Önizlemenin gördüğü ürün: [kimlik, rev]; az kalan eşiğinde bir de o anki eşik. Yalnız eşiği yazılan ürünün rev'i artmadığı
 * için arada değişen eşik ancak kendisinden anlaşılır
 */
export type TopluHedefUrunu = [id: number, rev: number] | [id: number, rev: number, azEsigi: number | null];

export interface TopluOnizleme {
  /** Hedefteki ürün sayısı */
  toplam: number;
  /** Değişecek ürün sayısı */
  degisecek: number;
  /** Değişeceklerden aranan sözcük adında yalnız başka bir sözcüğün içinde geçenler ("bag" → "Tabağı"): `satirlar`da başta */
  sozcukIci: number;
  /** Değişecek ilk 50 ürün, eski → yeni */
  satirlar: OnizlemeSatiri[];
  /** Atlanacaklar, nedenine göre sayı */
  atlanan: Record<AtlamaNedeni, number>;
  /** Kural hatasıyla atlananların ilk metni (varsa) */
  kuralHatasi: string | null;
  /** Değişecek ürünlerin önizlemedeki hâli; arada değişen ürün uygulamada atlanır */
  hedef: TopluHedefUrunu[];
}

export interface TopluUygulama {
  uygulanan: number;
  atlanan: Record<AtlamaNedeni, number>;
  /** Önizlemeden sonra değiştiği için atlananların adı (ilk 20) */
  degisenler: string[];
  /** Fiyatı değişen ürünler (yalnız fiyat işlemlerinde): etiketi yenilenecekler */
  kimlikler?: number[];
}

const bosAtlanan = (): Record<AtlamaNedeni, number> => Object.fromEntries(ATLAMA_NEDENLERI.map((n) => [n, 0])) as Record<AtlamaNedeni, number>;

/** Toplu işlemin şeması ve şubeye bağlı ön denetimi; vergi kodunun cümlesi mağazanın varsayılanını söyler (kuralHatasi gibi) */
async function topluIslemOku(db: Exec, islem: unknown, sube: KatalogSubesi): Promise<TopluIslem> {
  const p = topluIslemSemasi.safeParse(islem);
  if (!p.success) throw new UserError(semaHatasi(p.error));
  if (topluIslemHatasi(p.data, sube)) throw new UserError(topluIslemHatasi(p.data, { ...sube, vergiVarsayilani: await kdvVarsayilaniOku(db, sube.id) })!);
  return p.data;
}

/**
 * Seçimin satırları (şubenin; en çok 5.000). Süzgecin tamamında yalnız bir sözcüğün içinde geçen eşleşmeler (`sozcukIci`)
 * başta: aranan ürün olmayabilirler, önizlemenin ilk satırlarında görünsünler
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function secimSatirlari(db: Exec, sube: AramaSubesi, secim: TopluSecim): Promise<{ satir: Satir; sozcukIci: boolean }[]> {
  const t = s.perakendeUrunler;
  if (secim && typeof secim === "object" && "ids" in secim) {
    const ids = Array.isArray(secim.ids) ? [...new Set(secim.ids.filter(kimlikGecerli))] : [];
    if (!ids.length) throw new UserError(magazaHata.tr.katalog.toplu.sec);
    if (ids.length > TOPLU_EN_COK) throw new UserError(TOPLU_COK);
    const rows = await db.select().from(t).where(and(eq(t.branchId, sube.id), inArray(t.id, ids))).orderBy(...adSirasi());
    return rows.map((satir) => ({ satir, sozcukIci: false }));
  }
  if (!secim || typeof secim !== "object" || !("suzgec" in secim) || !secim.suzgec || typeof secim.suzgec !== "object") throw new UserError(magazaHata.tr.katalog.toplu.sec);
  const { where, yakinlik } = listeSorgusu(sube, { arama: typeof secim.suzgec.arama === "string" ? secim.suzgec.arama : undefined, kategori: secim.suzgec.kategori, durum: secim.suzgec.durum });
  const sozcukIci = yakinlik ? sql<boolean>`(${yakinlik} = ${SOZCUK_ICI})` : sql<boolean>`false`;
  const rows = await db
    .select({ satir: t, sozcukIci })
    .from(t)
    .where(where)
    .orderBy(...(yakinlik ? [desc(sozcukIci)] : []), ...adSirasi())
    .limit(TOPLU_EN_COK + 1);
  if (rows.length > TOPLU_EN_COK) throw new UserError(TOPLU_COK);
  return rows;
}

const topluGirdisi = (r: Satir) => ({ fiyat: r.fiyat, listeFiyati: r.listeFiyati, vergiKodu: r.vergiKodu, siniflandirmaKodu: r.siniflandirmaKodu, azEsigi: r.azEsigi, arsivde: !!r.arsivlendiAt });

/**
 * Toplu işlemin önizlemesi (yazım yok): kaç ürün, değişecek ilk 50 ürünün eski → yeni hâli, atlanacaklar ve nedenleri
 * (arşivde, liste fiyatı satıştan küçük kalırdı, değişmeyen, kural). Ürün başına sonuç uygulamanın da kullandığı saf işlevle
 * (topluSonucu): önizleme = uygulama. `hedef` değişecek ürünlerin sürümüdür (az kalan eşiğinde eşiğiyle);
 * uygulama yalnız onlara ve değişmemişlerse yazar
 */
export async function topluOnizle(kisi: KatalogKisisi, subeId: string, secim: TopluSecim, islem: unknown, db: DB = getDb()): Promise<TopluOnizleme> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = await topluIslemOku(db, islem, sube);
  const rows = await secimSatirlari(db, sube, secim);
  const atlanan = bosAtlanan();
  const satirlar: OnizlemeSatiri[] = [];
  const hedef: TopluHedefUrunu[] = [];
  let kuralHatasi: string | null = null;
  let sozcukIci = 0;
  for (const { satir: r, sozcukIci: icinde } of rows) {
    const x = topluSonucu(topluGirdisi(r), d, sube);
    if (!x.degisir) {
      atlanan[x.neden]++;
      if (x.neden === "kural" && !kuralHatasi) kuralHatasi = x.hata ?? null;
      continue;
    }
    hedef.push(d.tur === "az_esigi" ? [r.id, r.rev, r.azEsigi] : [r.id, r.rev]);
    if (icinde) sozcukIci++;
    if (satirlar.length < ONIZLEME_SATIRI) {
      satirlar.push({ id: r.id, ad: r.ad, nitelikler: Array.isArray(r.nitelikler) ? r.nitelikler : [], eski: { fiyat: r.fiyat, listeFiyati: r.listeFiyati, vergiKodu: r.vergiKodu, siniflandirmaKodu: r.siniflandirmaKodu, ...(d.tur === "az_esigi" ? { azEsigi: r.azEsigi } : {}) }, yeni: x.yeni });
    }
  }
  return { toplam: rows.length, degisecek: hedef.length, sozcukIci, satirlar, atlanan, kuralHatasi, hedef };
}

/** Toplu yazımda bir parti (Postgres'in parametre sınırının altında kalsın) */
// dışa açık: yalnız src/server/perakende/* kullanır
export const PARTI = 1000;

/**
 * Toplu işlemi uygular (tek veritabanı işlemi): önizlemenin hedefi (TopluHedefUrunu) satır kilidiyle okunur; sürümü (az kalan
 * eşiğinde eşiği de) değişmiş ürün atlanır ("degisti"), sonuç önizlemenin işleviyle yeniden hesaplanır (arada arşivlenen ya
 * da kuralı bozulan da atlanır).
 * Değişen her üründe rev + 1, işlem geçmişine ürün başına satır (fiyat: "Perakende fiyatı değişti" eski → yeni; kodlar:
 * "Perakende ürünü güncellendi") ve bir özet satırı ("Toplu fiyat: 120 ürün, %10 artış"); ürünün kendi geçmişine de. Değişmeyen
 * ürünün rev'i artmaz. Az kalan eşiğinde yalnız özet satırı ("Toplu az kalan eşiği: 120 ürün, 10") ve ürünlerin kendi geçmişi:
 * rev artmaz, menü işareti oynar (`yalnizAzEsigi`)
 */
export async function topluUygula(kisi: KatalogKisisi, subeId: string, islem: unknown, hedef: unknown, db: DB = getDb()): Promise<TopluUygulama> {
  const sube = await kapi(db, kisi, subeId, true);
  const d = await topluIslemOku(db, islem, sube);
  const esikMi = d.tur === "az_esigi";
  const beklenen = new Map<number, { rev: number; azEsigi: unknown }>();
  if (Array.isArray(hedef)) {
    for (const x of hedef) {
      if (Array.isArray(x) && x.length === (esikMi ? 3 : 2) && kimlikGecerli(x[0]) && Number.isInteger(x[1])) beklenen.set(x[0], { rev: x[1], azEsigi: x[2] });
    }
  }
  if (!beklenen.size) throw new UserError(magazaHata.tr.katalog.toplu.yok);
  if (beklenen.size > TOPLU_EN_COK) throw new UserError(TOPLU_COK);
  const t = s.perakendeUrunler;
  return db.transaction(async (tx) => {
    const guncel = await subeKilitle(tx, sube.id);
    const ids = [...beklenen.keys()].sort((a, b) => a - b);
    const rows: Satir[] = [];
    for (let i = 0; i < ids.length; i += PARTI) {
      rows.push(...(await tx.select().from(t).where(and(eq(t.branchId, sube.id), inArray(t.id, ids.slice(i, i + PARTI)))).orderBy(asc(t.id)).for(URUN_KILIDI)));
    }
    const atlanan = bosAtlanan();
    atlanan.yok = ids.length - rows.length;
    const degisenler: string[] = [];
    const yazilacak: { r: Satir; yeni: TopluDeger }[] = [];
    for (const r of rows) {
      const b = beklenen.get(r.id)!;
      if (r.rev !== b.rev || (esikMi && r.azEsigi !== b.azEsigi)) {
        atlanan.degisti++;
        if (degisenler.length < 20) degisenler.push(r.ad);
        continue;
      }
      const x = topluSonucu(topluGirdisi(r), d, guncel);
      if (!x.degisir) atlanan[x.neden]++;
      else yazilacak.push({ r, yeni: x.yeni });
    }
    if (!yazilacak.length) return { uygulanan: 0, atlanan, degisenler };
    const simdi = new Date();
    // Kilit sırası: şube, ürün satırları (yukarıda), sonra menü işareti; yazımla aynı işlemde
    await touchBranchMenu(tx, [sube.id], simdi);
    if (d.tur === "az_esigi") {
      for (let i = 0; i < yazilacak.length; i += PARTI) {
        const partiIds = yazilacak.slice(i, i + PARTI).map(({ r }) => r.id);
        await tx.update(t).set({ azEsigi: d.esik }).where(and(eq(t.branchId, sube.id), inArray(t.id, partiIds)));
        await tx
          .insert(s.perakendeUrunGecmisi)
          .values(partiIds.map((urunId) => ({ branchId: sube.id, urunId, tur: "guncellendi" as GecmisTuru, degisim: { alanlar: ["azEsigi"] }, toplu: true, kisiId: kisi.id, kisiAdi: kisi.name.slice(0, 80), at: simdi })));
      }
      await tx.insert(s.activityLog).values({ userName: kisi.name, userId: kisi.id, action: "Perakende toplu işlem", detail: topluOzetMetni(d, yazilacak.length, String, guncel.country), via: currentVia(), branchId: sube.id, at: simdi });
      return { uygulanan: yazilacak.length, atlanan, degisenler };
    }
    for (let i = 0; i < yazilacak.length; i += PARTI) {
      const parti = yazilacak.slice(i, i + PARTI).map(({ r, yeni }) => ({ id: r.id, fiyat: yeni.fiyat, liste: yeni.listeFiyati, vergi: yeni.vergiKodu, sinif: yeni.siniflandirmaKodu }));
      await tx.execute(sql`
        update perakende_urunler p
           set fiyat = v.fiyat, liste_fiyati = v.liste, vergi_kodu = v.vergi, siniflandirma_kodu = v.sinif,
               rev = p.rev + 1, updated_at = ${simdi.toISOString()}::timestamptz, guncelleyen_id = ${kisi.id}
          from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) as v(id int, fiyat int, liste int, vergi text, sinif text)
         where p.id = v.id and p.branch_id = ${sube.id}`);
    }
    const fiyatMi = fiyatIslemiMi(d.tur);
    const via = currentVia();
    const para = (v: number | null) => tutarMetni(v, sube.currency);
    const gunluk = yazilacak.map(({ r, yeni }) => {
      const etiket = urunEtiketi(r);
      if (fiyatMi) {
        const parca = [
          ...(r.fiyat !== yeni.fiyat ? [`fiyat ${para(r.fiyat)} → ${para(yeni.fiyat)}`] : []),
          ...(r.listeFiyati !== yeni.listeFiyati ? [`liste fiyatı ${para(r.listeFiyati)} → ${para(yeni.listeFiyati)}`] : []),
        ];
        return { action: "Perakende fiyatı değişti", detail: `${etiket}: ${parca.join(", ")} (toplu)` };
      }
      return { action: "Perakende ürünü güncellendi", detail: `${etiket}: ${alanAdiMetni(d.tur === "vergi" ? "vergiKodu" : "siniflandirmaKodu", guncel.country)} (toplu)` };
    });
    for (let i = 0; i < gunluk.length; i += PARTI) {
      await tx.insert(s.activityLog).values(gunluk.slice(i, i + PARTI).map((g) => ({ userName: kisi.name, userId: kisi.id, action: g.action, detail: g.detail.slice(0, 500), via, branchId: sube.id, at: simdi })));
    }
    await tx.insert(s.activityLog).values({ userName: kisi.name, userId: kisi.id, action: "Perakende toplu işlem", detail: topluOzetMetni(d, yazilacak.length, (v) => para(v), guncel.country).slice(0, 500), via, branchId: sube.id, at: simdi });
    const gecmis = yazilacak.map(({ r, yeni }) => {
      const degisim: UrunGecmisDegisimi = fiyatMi
        ? {
            ...(r.fiyat !== yeni.fiyat ? { fiyat: [r.fiyat, yeni.fiyat] as [number, number] } : {}),
            ...(r.listeFiyati !== yeni.listeFiyati ? { liste: [r.listeFiyati, yeni.listeFiyati] as [number | null, number | null] } : {}),
          }
        : { alanlar: [d.tur === "vergi" ? "vergiKodu" : "siniflandirmaKodu"] };
      return { branchId: sube.id, urunId: r.id, tur: (fiyatMi ? "fiyat" : "guncellendi") as GecmisTuru, degisim, toplu: true, kisiId: kisi.id, kisiAdi: kisi.name.slice(0, 80), at: simdi };
    });
    for (let i = 0; i < gecmis.length; i += PARTI) await tx.insert(s.perakendeUrunGecmisi).values(gecmis.slice(i, i + PARTI));
    return { uygulanan: yazilacak.length, atlanan, degisenler, ...(fiyatMi ? { kimlikler: yazilacak.map(({ r }) => r.id) } : {}) };
  });
}
