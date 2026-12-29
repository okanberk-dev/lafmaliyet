import "server-only";

import { createHash } from "node:crypto";

import { and, asc, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";

import { subeDili, type Dil } from "@/lib/dil";
import { magazaHata } from "@/lib/perakende/hata-metin";
import {
  basliklariTani,
  baslikPuani,
  birlesenSatir,
  girdiKur,
  girdiOku,
  girdiSutunlari,
  gruplariKur,
  iceSorun,
  kayitliKodlarOf,
  type AktarmaDetayi,
  type AktarmaDurumu,
  type AktarmaOzeti,
  type DegisiklikSatiri,
  type GeriAlmaNedeni,
  type GeriAlmaOnizleme,
  type GeriAlmaSonucu,
  type IceGirdi,
  type IceGruplar,
  type IceOnizlemeSonucu,
  type IceRapor,
  type IceSayilar,
  type IceSorun,
  type IceSorunKodu,
  type IceUygulama,
  type IsaretliSatir,
} from "@/lib/perakende/ice-aktarma";
import {
  csvCoz,
  dosyaTuru,
  hucreMetni,
  ICE_DOSYA_EN_COK,
  ICE_EKRAN_DEGISIKLIK,
  ICE_EKRAN_HATA,
  ICE_EKRAN_UYARI,
  ICE_GECMIS_SATIRI,
  ICE_GERI_ALMA_GUN,
  ICE_RAPOR_GUN,
  ICE_TASLAK_OMRU_SAAT,
  iceDosyaAdi,
  metinCoz,
} from "@/lib/perakende/ice-aktarma-dosya";
import {
  degisiklikSatirlari,
  urunBilgisiEkle,
  geriAlmaOzu,
  geriAlmaPlani,
  oburYazimSahipleri,
  planla,
  planOzu,
  type AktarmaKaydi,
  type GeriAlmaPlani,
  type Islem,
  type KatalogSatiri,
  type KodlariAyniKalan,
  type Plan,
  type UrunAlanlari,
} from "@/lib/perakende/ice-aktarma-plan";
import { dokumGirdisi, tedarikciBicimiBul } from "@/lib/perakende/ice-aktarma-dokum";
import { aktarmaDosyaAdi, hataliSatirKitabi, katalogDosyaAdi, katalogKitabi, kitapBaytlari, raporKitabi, vergiAciklamasi } from "@/lib/perakende/ice-aktarma-kitap";
import { saatDilimiOf, type GecmisTuru, type UrunGecmisDegisimi } from "@/lib/perakende/urun-ekrani";
import { kraAlanlariVar } from "@/lib/perakende/vergi";
import { ulkeOf } from "@/lib/sube-tipi";
import { currentVia } from "@/server/activity-via";
import { getDb, schema as s, type DB } from "@/server/db";
import { magazaDili } from "@/server/dil";
import { paraKaydiKilidi } from "@/server/para";
import { touchBranchMenu } from "@/server/menu/sale-items";
import { xlsxOku } from "@/server/tablo/xlsx-oku";
import { UserError } from "@/server/user-error";

import { geriArsivlenenOku } from "./geri-arsivlenen";
import { acikBelgeleriKilitle, baglananOkutmalariBeklet, stoktaKullanilanUrunler, tanitilanBarkodlariBagla, type TanitilanKodlar } from "./stok-belgesi";
import { alanAdiMetni, kapi, kdvVarsayilaniOku, kimlikGecerli, maliyetGorur, PARTI, subeKilitle, TANITAN_ALANLAR, tekilIhlali, tutarMetni, URUN_KILIDI, urunEtiketi, yalnizAzEsigi, type KatalogKisisi, type KatalogSubesi, type Satir } from "./katalog";

/**
 * Perakende kataloğunun toplu içe aktarması (KP-21; docs/PERAKENDE-KATALOG.md §10): önizleme, yeniden önizleme, uygulama,
 * geri almanın önizlemesi ve kendisi, son aktarmalar ve bir aktarmanın ayrıntısı. Kurallar saftır (src/lib/perakende/
 * ice-aktarma*.ts); bu dosya dosyayı okur, kataloğu okur, taslağı ve günlüğü yazar.
 *
 * Önizleme = uygulama: önizleme ham hücreleri, hedef ürünleri ve planın karmasını taslağa yazar. Uygulama tek işlemde, kilit
 * altında güncel katalogla aynı saf `planKur`'u yeniden çalıştırır; karma önizlenenle aynı değilse hiçbir şey yazmaz. Kilit
 * sırası: şubenin danışma kilidi → şube satırı (`for share`) → taslak (`for update`) → ürünler (`for update`, artan kimlik).
 * Formun sırası (şube `for share` → ürün `for update`) bununla uyumludur; form danışma kilidini almaz.
 *
 * Kapı `kapi`'dir (katalog.yonet; müdür yalnız kendi şubesi; kafe şubesi reddedilir): önizleme, uygulama ve geri alma yazım
 * kapısıyla, okumalar okuma kapısıyla. Alış maliyeti yalnız yöneticinin planına girer; müdürün yanıtında anahtar hiç yoktur.
 * Silme yok: geri alma eklenen ürünü arşivler, sonraki aktarım onu arşivden alır.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Exec = DB | Tx;

/** Veri katmanının cümleleri (kullanıcıya gider; ekran src/lib/perakende/urun-metin.ts hataMetni ile çevirir) */
export const ICE_TASLAK_YOK = magazaHata.tr.iceAktarma.taslakYok;
export const ICE_SURE_DOLDU = magazaHata.tr.iceAktarma.sureDoldu;
export const ICE_BASKASININ = magazaHata.tr.iceAktarma.baskasinin;
export const ICE_DEGISTI = magazaHata.tr.iceAktarma.degisti;
export const ICE_YARIS = magazaHata.tr.iceAktarma.yaris;
export const ICE_MESGUL = magazaHata.tr.iceAktarma.mesgul;
export const ICE_UYGULANACAK_YOK = magazaHata.tr.iceAktarma.uygulanacakYok;
export const ICE_UYGULANMADI = magazaHata.tr.iceAktarma.uygulanmadi;
export const ICE_GERI_ALINDI = magazaHata.tr.iceAktarma.geriAlindi;
export const ICE_YALNIZ_SON = magazaHata.tr.iceAktarma.yalnizSon;
export const ICE_GERI_SURE = magazaHata.tr.iceAktarma.geriSure;
export const ICE_MALIYET_GERI = magazaHata.tr.iceAktarma.maliyetGeri;
export const ICE_DOSYA_SECIN = magazaHata.tr.iceAktarma.dosyaSecin;
export const ICE_RAPOR_YOK = magazaHata.tr.iceAktarma.raporYok;

const A = s.perakendeIceAktarmalar;
const K = s.perakendeIceAktarmaUrunleri;
const U = s.perakendeUrunler;

/** Kilit beklemenin üst sınırı: aşan istek "başka bir yazım sürüyor" alır */
const KILIT_SURESI = "10s";

function sha256(v: string | Uint8Array): string {
  return createHash("sha256").update(v).digest("hex");
}

/** Postgres'in kilit süresi doldu hatası (55P03), sürücü sarmalasa da (src/server/closed-period.ts'in kalıbı) */
// dışa açık: yalnız src/server/perakende/* kullanır
export function kilitDoldu(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 4; cur = (cur as { cause?: unknown }).cause, i++) {
    if ((cur as { code?: unknown }).code === "55P03") return true;
  }
  return false;
}

/** Yazım işleminin hatası: tekil dizin yarışı ve kilit süresi kullanıcının cümlesine çevrilir, öbürü olduğu gibi fırlar */
function yazimHatasi(e: unknown): never {
  if (e instanceof UserError) throw e;
  if (tekilIhlali(e) !== null) throw new UserError(ICE_YARIS);
  if (kilitDoldu(e)) throw new UserError(ICE_MESGUL);
  throw e;
}

/** Şubenin danışma kilidi ve kilit süresi: aynı şubenin iki içe aktarma yazımı sıraya girer */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function aktarmaKilidi(tx: Tx, subeId: string): Promise<void> {
  await tx.execute(sql`set local lock_timeout = '${sql.raw(KILIT_SURESI)}'`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`perakende-ice-aktarma:${subeId}`}))`);
}

// ---------------------------------------------------------------- Katalog

function katalogSatiri(r: Satir): KatalogSatiri {
  return {
    id: r.id,
    rev: r.rev,
    arsivlendiAt: r.arsivlendiAt,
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
    alisMaliyeti: r.alisMaliyeti,
    menseUlke: r.menseUlke,
    ambalajBirimi: r.ambalajBirimi,
    miktarBirimi: r.miktarBirimi,
    siniflandirmaKodu: r.siniflandirmaKodu,
    aktif: r.aktif,
    azEsigi: r.azEsigi,
  };
}

/** Katalog satırının düzenlenebilir alanları (yazımın tam hali bunun üstüne kurulur) */
function alanlariOf(u: KatalogSatiri): UrunAlanlari {
  return {
    ad: u.ad,
    barkod: u.barkod,
    sku: u.sku,
    grupKodu: u.grupKodu,
    nitelikler: u.nitelikler,
    kategoriYolu: u.kategoriYolu,
    satisBirimi: u.satisBirimi,
    fiyat: u.fiyat,
    listeFiyati: u.listeFiyati,
    vergiKodu: u.vergiKodu,
    alisMaliyeti: u.alisMaliyeti,
    menseUlke: u.menseUlke,
    ambalajBirimi: u.ambalajBirimi,
    miktarBirimi: u.miktarBirimi,
    siniflandirmaKodu: u.siniflandirmaKodu,
    aktif: u.aktif,
    azEsigi: u.azEsigi ?? null,
  };
}

/** Şubenin bütün ürünleri (arşiv dahil; tek sorgu) */
async function katalogOku(db: Exec, subeId: string): Promise<KatalogSatiri[]> {
  const rows = await db.select().from(U).where(eq(U.branchId, subeId)).orderBy(asc(U.id));
  return rows.map(katalogSatiri);
}

/** Kimlikleri artan sırayla, partiler halinde satır kilidiyle okur (kilit sırası sabit: döngü yok) */
async function urunleriKilitle(tx: Tx, subeId: string, ids: readonly number[]): Promise<void> {
  const sirali = [...new Set(ids)].sort((a, b) => a - b);
  for (let i = 0; i < sirali.length; i += PARTI) {
    await tx
      .select({ id: U.id })
      .from(U)
      .where(and(eq(U.branchId, subeId), inArray(U.id, sirali.slice(i, i + PARTI))))
      .orderBy(asc(U.id))
      .for(URUN_KILIDI);
  }
}

interface YazimSatiri {
  id: number;
  /** Beklenen rev: ürün arada değiştiyse satır yazılmaz ve işlem geri sarılır */
  rev: number;
  /** Ürünün tam hali (katalog satırı + değişenler) */
  alanlar: UrunAlanlari;
  /** Arşiv: dokunma, arşivden al, arşive koy */
  arsiv: "koru" | "kaldir" | "koy";
  /** Yalnız az kalan eşiği değişiyor: rev, an ve güncelleyen yerinde kalır (`yalnizAzEsigi`) */
  yalnizEsik: boolean;
}

/**
 * Ürünleri tam halleriyle yazar (partide tek ifade): rev + 1, güncelleyen ve an (yalnız eşiği değişen üründe bunlar kalır); arşiv sütunu istenen yöne. Koşul şube ve
 * beklenen rev: yazılan satır sayısı gönderilenden azsa katalog arada değişmiştir (işlem geri sarılır). Yeni rev'ler döner
 */
async function urunleriYaz(tx: Tx, subeId: string, kisiId: number, an: Date, satirlar: readonly YazimSatiri[]): Promise<Map<number, number>> {
  const yeniRev = new Map<number, number>();
  const anMetni = an.toISOString();
  for (let i = 0; i < satirlar.length; i += PARTI) {
    const parti = satirlar.slice(i, i + PARTI).map((x) => ({
      id: x.id,
      rev: x.rev,
      ad: x.alanlar.ad,
      barkod: x.alanlar.barkod,
      sku: x.alanlar.sku,
      grup_kodu: x.alanlar.grupKodu,
      nitelikler: x.alanlar.nitelikler,
      kategori_yolu: x.alanlar.kategoriYolu,
      satis_birimi: x.alanlar.satisBirimi,
      fiyat: x.alanlar.fiyat,
      liste_fiyati: x.alanlar.listeFiyati,
      vergi_kodu: x.alanlar.vergiKodu,
      alis_maliyeti: x.alanlar.alisMaliyeti,
      mense_ulke: x.alanlar.menseUlke,
      ambalaj_birimi: x.alanlar.ambalajBirimi,
      miktar_birimi: x.alanlar.miktarBirimi,
      siniflandirma_kodu: x.alanlar.siniflandirmaKodu,
      aktif: x.alanlar.aktif,
      az_esigi: x.alanlar.azEsigi ?? null,
      arsiv: x.arsiv,
      yalniz_esik: x.yalnizEsik,
    }));
    const donen = (await tx.execute(sql`
      update perakende_urunler p
         set ad = v.ad, barkod = v.barkod, sku = v.sku, grup_kodu = v.grup_kodu, nitelikler = v.nitelikler,
             kategori_yolu = v.kategori_yolu, satis_birimi = v.satis_birimi, fiyat = v.fiyat, liste_fiyati = v.liste_fiyati,
             vergi_kodu = v.vergi_kodu, alis_maliyeti = v.alis_maliyeti, mense_ulke = v.mense_ulke,
             ambalaj_birimi = v.ambalaj_birimi, miktar_birimi = v.miktar_birimi, siniflandirma_kodu = v.siniflandirma_kodu,
             aktif = v.aktif, az_esigi = v.az_esigi,
             arsivlendi_at = case v.arsiv when 'kaldir' then null when 'koy' then ${anMetni}::timestamptz else p.arsivlendi_at end,
             rev = case when v.yalniz_esik then p.rev else p.rev + 1 end,
             updated_at = case when v.yalniz_esik then p.updated_at else ${anMetni}::timestamptz end,
             guncelleyen_id = case when v.yalniz_esik then p.guncelleyen_id else ${kisiId}::int end
        from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) as v(
               id int, rev int, ad text, barkod text, sku text, grup_kodu text, nitelikler jsonb, kategori_yolu text,
               satis_birimi text, fiyat int, liste_fiyati int, vergi_kodu text, alis_maliyeti int, mense_ulke text,
               ambalaj_birimi text, miktar_birimi text, siniflandirma_kodu text, aktif boolean, az_esigi int, arsiv text, yalniz_esik boolean)
       where p.id = v.id and p.branch_id = ${subeId} and p.rev = v.rev
      returning p.id, p.rev`)) as unknown as { id: number; rev: number }[];
    if (donen.length !== parti.length) throw new UserError(ICE_DEGISTI);
    for (const r of donen) yeniRev.set(Number(r.id), Number(r.rev));
  }
  return yeniRev;
}

/** Partili ekleme (Postgres'in parametre sınırının altında) */
async function partiliEkle<T>(liste: readonly T[], yaz: (parti: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < liste.length; i += PARTI) await yaz(liste.slice(i, i + PARTI));
}

// ---------------------------------------------------------------- Maliyet

/** Sayıların alış maliyetsiz kopyası (maliyet görmeyen kişinin yanıtı: anahtar hiç yok) */
function maliyetsizSayilar(v: IceSayilar): IceSayilar {
  if (!v?.alanlar || !Object.hasOwn(v.alanlar, "alisMaliyeti")) return v;
  const alanlar = { ...v.alanlar };
  delete alanlar.alisMaliyeti;
  return { ...v, alanlar };
}

function maliyetsizDegisiklik(d: DegisiklikSatiri): DegisiklikSatiri {
  if (!Object.hasOwn(d.alanlar, "alisMaliyeti")) return d;
  const alanlar = { ...d.alanlar };
  delete alanlar.alisMaliyeti;
  return { ...d, alanlar };
}

/** Kişinin görebileceği hali: maliyet görmeyen kişide alış maliyeti sayılardan, değişikliklerden ve sorunlardan çıkar */
function gorunen(maliyet: boolean) {
  return {
    sayilar: (v: IceSayilar) => (maliyet ? v : maliyetsizSayilar(v)),
    degisiklikler: (v: DegisiklikSatiri[]) => (maliyet ? v : v.map(maliyetsizDegisiklik)),
    sorunlar: (v: IceSorun[]) => (maliyet ? v : v.filter((x) => x.sutun !== "alisMaliyeti")),
  };
}

/** Raporun ekrana giden satır grupları (maliyetsiz kişide değişikliklerden alış maliyeti çıkar) */
function gruplarOf(rapor: IceRapor, maliyet: boolean): IceGruplar | null {
  return gruplariKur(maliyet ? rapor : { ...rapor, degisiklikler: rapor.degisiklikler.map(maliyetsizDegisiklik) }, ICE_EKRAN_DEGISIKLIK);
}

// ---------------------------------------------------------------- Önizleme

interface PlanSonucu {
  plan: Plan;
  katalog: KatalogSatiri[];
  dosyaNotlari: IceSorun[];
  isaretliler: IsaretliSatir[];
  ozet: string;
}

/**
 * Girdiden plan: satırlar yorumlanır, şubenin bütün kataloğu, geri almayla arşivlenenler ve mağazanın varsayılan KDV'si
 * (yalnız vergi kodu hatasının metni için; vergi kodu olduğu gibi karşılaştırılır, boş kod mağazanın oranına eşit koddan
 * ayrıdır) okunur, `planKur` ve karması. Uygulamada şube satırı kilitliyken çağrılır
 */
async function planHesapla(db: Exec, sube: Pick<KatalogSubesi, "id" | "country" | "currency">, maliyet: boolean, girdi: IceGirdi): Promise<PlanSonucu> {
  const sutunlar = girdiSutunlari(girdi.sutunlar, sube.country);
  const sayac = { sayiKod: 0, noktali: 0 };
  const katalog = await katalogOku(db, sube.id);
  const satirlar = girdiOku(girdi, sutunlar, { currency: sube.currency, country: sube.country, sayac, kayitliKodlar: kayitliKodlarOf(katalog) });
  const geriArsivlenen = await geriArsivlenenOku(db, sube.id);
  const vergiVarsayilani = await kdvVarsayilaniOku(db, sube.id);
  const { plan, isaretliler, noktaliKayit } = planla({ satirlar, katalog, geriArsivlenen, sube: { country: sube.country, currency: sube.currency, vergiVarsayilani }, maliyet });
  const sayili = (kod: IceSorunKodu, sayi: number) => (sayi ? [iceSorun(kod, { param: { sayi } })] : []);
  const dosyaNotlari = [...girdi.notlar, ...sayili("sayi_hucresi_kod", sayac.sayiKod), ...sayili("nokta_temizlendi", sayac.noktali), ...sayili("nokta_kayitli", noktaliKayit)];
  return { plan, katalog, dosyaNotlari, isaretliler, ozet: sha256(planOzu(plan)) };
}

/** Fark raporu (§13): bütün sorunlar, hatalı satırların görünen hücreleri, bütün değişiklikler ve işaretli satırlar */
function raporKur(girdi: IceGirdi, sayfa: string | null, p: PlanSonucu, maliyet: boolean): IceRapor {
  const hatali = new Set(p.plan.sorunlar.filter((x) => x.seviye === "hata" && x.satir != null).map((x) => x.satir!));
  const birlesen = birlesenSatir(girdi);
  return {
    sayfa,
    sutunlar: girdi.sutunlar,
    basliklar: girdi.basliklar,
    dosyaNotlari: p.dosyaNotlari,
    sorunlar: p.plan.sorunlar,
    hataliSatirlar: girdi.satirlar.filter(([n]) => hatali.has(n)).map(([n, h]) => [n, h.map(hucreMetni)]),
    degisiklikler: urunBilgisiEkle(degisiklikSatirlari(p.plan, p.katalog, maliyet), p.plan, p.katalog, ICE_EKRAN_DEGISIKLIK, ICE_EKRAN_DEGISIKLIK),
    isaretliler: p.isaretliler,
    ...(birlesen ? { birlesen } : {}),
  };
}

/** Plan alış maliyeti yazıyor mu (yeni üründe dolu maliyet, güncellemede değişen maliyet) */
function maliyetYazar(islemler: readonly Islem[]): boolean {
  return islemler.some((i) => (i.tur === "ekle" ? i.sonra.alisMaliyeti != null : Object.hasOwn(i.sonra, "alisMaliyeti")));
}

/** Aynı dosyanın (baytlarının karması) bu şubedeki son uygulaması */
async function oncekiUygulamaOku(db: Exec, subeId: string, dosyaOzeti: string, haricId: number | null): Promise<{ at: string; kisi: string } | null> {
  const [r] = await db
    .select({ at: A.uygulandiAt, kisi: A.olusturanAdi })
    .from(A)
    .where(and(eq(A.branchId, subeId), eq(A.dosyaOzeti, dosyaOzeti), ne(A.durum, "taslak"), haricId === null ? undefined : ne(A.id, haricId)))
    .orderBy(desc(A.uygulandiAt), desc(A.id))
    .limit(1);
  return r?.at ? { at: r.at.toISOString(), kisi: r.kisi } : null;
}

function onizlemeYaniti(
  t: { id: number; planOzeti: string; dosyaAdi: string; bicim: string; sayilar: IceSayilar },
  rapor: IceRapor,
  oncekiUygulama: { at: string; kisi: string } | null,
  maliyet: boolean,
): IceOnizlemeSonucu {
  const g = gorunen(maliyet);
  const sorunlar = g.sorunlar(rapor.sorunlar);
  return {
    tur: "onizleme",
    aktarmaId: t.id,
    planOzeti: t.planOzeti,
    dosyaAdi: t.dosyaAdi,
    bicim: t.bicim === "csv" ? "csv" : "xlsx",
    sayfa: rapor.sayfa,
    sayilar: g.sayilar(t.sayilar),
    dosyaNotlari: rapor.dosyaNotlari,
    hatalar: sorunlar.filter((x) => x.seviye === "hata").slice(0, ICE_EKRAN_HATA),
    uyarilar: sorunlar.filter((x) => x.seviye === "uyari").slice(0, ICE_EKRAN_UYARI),
    degisiklikler: g.degisiklikler(rapor.degisiklikler.slice(0, ICE_EKRAN_DEGISIKLIK)),
    gruplar: gruplarOf(rapor, maliyet),
    oncekiUygulama,
  };
}

const bayatKosulu = () => sql<boolean>`${A.onizlendiAt} < now() - make_interval(hours => ${ICE_TASLAK_OMRU_SAAT}::int)`;
/**
 * Ömrü dolmamış taslak (`bayatKosulu`'nun tersi): uygulanabilir, yeniden önizlenebilir. Şubenin para kaydı kilidi
 * (src/server/actions/branches.ts paraKaydiVar) yalnız bunu sayar: ömrü dolmuş taslak uygulanamaz, yeniden önizlenemez ve
 * atılacak yolu yok (yalnız aynı şubedeki yeni önizleme siler, o da yeni taslak yazar)
 */
export const canliTaslakKosulu = () => sql<boolean>`${A.durum} = 'taslak' and not (${bayatKosulu()})`;
const eskiKosulu = () => sql<boolean>`coalesce(${A.uygulandiAt} <= now() - make_interval(days => ${ICE_GERI_ALMA_GUN}::int), false)`;

/**
 * Dosyanın önizlemesi: dosya okunur (XLSX zip sınırından geçer, CSV'nin kodlaması ve ayıracı tahmin edilir), başlıklar tanınır
 * (müdürde maliyet sütunu notla atılır), satırlar şubenin bütün kataloğuyla eşlenir. Dosya hatasında hiçbir şey yazılmaz.
 * Yoksa taslak yazılır (kişinin bu şubedeki eski taslağı ve 24 saati geçmiş taslaklar silinir, 30 günü geçmiş raporlar boşalır)
 */
export async function iceAktarmaOnizle(kisi: KatalogKisisi, subeId: string, dosya: { ad: string; bayt: Uint8Array }, db: DB = getDb()): Promise<IceOnizlemeSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const maliyet = maliyetGorur(kisi.role);
  const bayt = dosya?.bayt instanceof Uint8Array ? dosya.bayt : new Uint8Array();
  const dosyaHatasi = (h: IceSorun): IceOnizlemeSonucu => ({ tur: "dosya_hatasi", hatalar: [h] });
  if (bayt.length > ICE_DOSYA_EN_COK) return dosyaHatasi(iceSorun("dosya_cok_buyuk"));
  const dosyaAdi = iceDosyaAdi(dosya?.ad);
  const tur = dosyaTuru(bayt, dosyaAdi);
  if ("hata" in tur) return dosyaHatasi(tur.hata);

  let tablo: { basliklar: string[]; satirlar: IceGirdi["satirlar"]; notlar: IceSorun[] };
  let sayfa: string | null = null;
  if (tur.tur === "xlsx") {
    const x = await xlsxOku(bayt);
    if ("hata" in x) return dosyaHatasi(x.hata);
    tablo = x;
    sayfa = x.sayfa;
  } else {
    const m = metinCoz(bayt);
    const c = csvCoz(m.metin, (b) => baslikPuani(b, sube.currency, sube.country));
    if ("hata" in c) return dosyaHatasi(c.hata);
    tablo = { ...c, notlar: [...m.notlar, ...c.notlar] };
  }
  // Tedarikçi dökümü (KP-21b; §10.14): imzası tutan dosya kanonik sütunlara çevrilir; tutmayan bugünkü yoldan okunur
  const dokum = tedarikciBicimiBul(tablo.basliklar) ? dokumGirdisi(tablo, { dil: (await diller(db, sube.id)).subeninDili, currency: sube.currency }) : null;
  let girdi: IceGirdi;
  if (dokum) {
    if ("hata" in dokum) return dosyaHatasi(dokum.hata);
    girdi = dokum.girdi;
  } else {
    const tanima = basliklariTani(tablo.basliklar, { currency: sube.currency, country: sube.country, maliyet });
    if (tanima.hatalar.length) return { tur: "dosya_hatasi", hatalar: tanima.hatalar };
    const g = girdiKur(tablo, tanima);
    if ("hata" in g) return dosyaHatasi(g.hata);
    girdi = g.girdi;
  }

  const p = await planHesapla(db, sube, maliyet, girdi);
  const rapor = raporKur(girdi, sayfa, p, maliyet);
  const dosyaOzeti = sha256(bayt);
  const id = await db.transaction(async (tx) => {
    // Taslak şubenin para kaydıdır (fiyatları şubenin para biriminde okundu): şube satırı kilitli, para birimi aynı (K-05)
    await paraKaydiKilidi(tx, sube.currency, sube.id);
    await tx
      .delete(A)
      .where(and(eq(A.branchId, sube.id), eq(A.durum, "taslak"), or(bayatKosulu(), eq(A.olusturanId, kisi.id))));
    await tx
      .update(A)
      .set({ rapor: null })
      .where(and(eq(A.branchId, sube.id), ne(A.durum, "taslak"), isNotNull(A.rapor), lt(A.uygulandiAt, sql`now() - make_interval(days => ${ICE_RAPOR_GUN}::int)`)));
    const [r] = await tx
      .insert(A)
      .values({
        branchId: sube.id,
        durum: "taslak",
        dosyaAdi,
        bicim: tur.tur,
        dosyaOzeti,
        planOzeti: p.ozet,
        satirSayisi: girdi.satirlar.length,
        girdi,
        hedef: p.plan.hedef,
        rapor,
        sayilar: p.plan.sayilar,
        maliyetVar: maliyetYazar(p.plan.islemler),
        olusturanId: kisi.id,
        olusturanAdi: kisi.name.slice(0, 80),
      })
      .returning({ id: A.id });
    return r.id;
  });
  const onceki = await oncekiUygulamaOku(db, sube.id, dosyaOzeti, null);
  return onizlemeYaniti({ id, planOzeti: p.ozet, dosyaAdi, bicim: tur.tur, sayilar: p.plan.sayilar }, rapor, onceki, maliyet);
}

/**
 * `subeninDili`: kataloğa yazılan adlar (dökümün nitelik ve kategori adları, boş şablonun nitelikleri): veri herkesindir,
 * aktaran kişinin dili onu değiştirmez (docs/DIL.md). `dosyaDili`: indirilen dosyanın yazıları; kişinin seçimi, yoksa şubenin dili
 */
async function diller(db: Exec, subeId: string): Promise<{ subeninDili: Dil; dosyaDili: Dil }> {
  const [b] = await db.select({ locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, subeId));
  return { subeninDili: subeDili(b?.locale), dosyaDili: await magazaDili(b) };
}

/** Taslağın satırı ve süre bayrakları (`kilit`: satır kilidiyle, yazım işleminin içinde) */
async function aktarmaOku(db: Exec, subeId: string, id: number, kilit: boolean) {
  const q = db
    .select({
      id: A.id,
      durum: A.durum,
      dosyaAdi: A.dosyaAdi,
      bicim: A.bicim,
      dosyaOzeti: A.dosyaOzeti,
      planOzeti: A.planOzeti,
      girdi: A.girdi,
      hedef: A.hedef,
      sayilar: A.sayilar,
      maliyetVar: A.maliyetVar,
      olusturanId: A.olusturanId,
      olusturanAdi: A.olusturanAdi,
      uygulandiAt: A.uygulandiAt,
      bayat: bayatKosulu(),
      eski: eskiKosulu(),
    })
    .from(A)
    .where(and(eq(A.id, id), eq(A.branchId, subeId)));
  const [r] = kilit ? await q.for("update") : await q;
  return r ?? null;
}

/**
 * Taslağın yeniden önizlemesi ("Yeniden önizle"): dosya yeniden seçilmez, taslağın saklı hücreleri güncel katalogla yeniden
 * planlanır; taslak yeni karma, hedef, rapor ve sayılarla güncellenir, ömrü yenilenir. Yalnız taslağı açan kişi, 24 saat içinde
 */
export async function iceAktarmaYenidenOnizle(kisi: KatalogKisisi, subeId: string, aktarmaId: number, db: DB = getDb()): Promise<IceOnizlemeSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  const maliyet = maliyetGorur(kisi.role);
  if (!kimlikGecerli(aktarmaId)) throw new UserError(ICE_TASLAK_YOK);
  const t = await aktarmaOku(db, sube.id, aktarmaId, false);
  if (!t || t.durum !== "taslak" || !t.girdi) throw new UserError(ICE_TASLAK_YOK);
  if (t.olusturanId !== kisi.id) throw new UserError(ICE_BASKASININ);
  if (t.bayat) throw new UserError(ICE_SURE_DOLDU);
  const [eski] = await db.select({ rapor: A.rapor }).from(A).where(eq(A.id, t.id));
  const p = await planHesapla(db, sube, maliyet, t.girdi);
  const rapor = raporKur(t.girdi, eski?.rapor?.sayfa ?? null, p, maliyet);
  const [r] = await db
    .update(A)
    .set({ planOzeti: p.ozet, hedef: p.plan.hedef, rapor, sayilar: p.plan.sayilar, maliyetVar: maliyetYazar(p.plan.islemler), onizlendiAt: sql`now()` })
    .where(and(eq(A.id, t.id), eq(A.durum, "taslak"), eq(A.olusturanId, kisi.id)))
    .returning({ id: A.id });
  if (!r) throw new UserError(ICE_TASLAK_YOK);
  const onceki = await oncekiUygulamaOku(db, sube.id, t.dosyaOzeti, null);
  return onizlemeYaniti({ id: t.id, planOzeti: p.ozet, dosyaAdi: t.dosyaAdi, bicim: t.bicim, sayilar: p.plan.sayilar }, rapor, onceki, maliyet);
}

// ---------------------------------------------------------------- Uygulama

type GecmisSatiri = typeof s.perakendeUrunGecmisi.$inferInsert;
type GunlukSatiri = { action: string; detail: string };

/** Fiyat ve liste fiyatının işlem geçmişi parçası ("fiyat 1,990 → 2,190, liste fiyatı yok → 2,500") */
function fiyatParcasi(once: Partial<UrunAlanlari>, sonra: Partial<UrunAlanlari>, currency: string): string {
  const para = (v: number | null | undefined) => tutarMetni(v ?? null, currency);
  return [
    ...(Object.hasOwn(sonra, "fiyat") ? [`fiyat ${para(once.fiyat)} → ${para(sonra.fiyat)}`] : []),
    ...(Object.hasOwn(sonra, "listeFiyati") ? [`liste fiyatı ${para(once.listeFiyati)} → ${para(sonra.listeFiyati)}`] : []),
  ].join(", ");
}

/** Fiyat ve liste fiyatının ürün geçmişindeki [eski, yeni] çiftleri */
function fiyatDegisimi(once: Partial<UrunAlanlari>, sonra: Partial<UrunAlanlari>): UrunGecmisDegisimi {
  return {
    ...(Object.hasOwn(sonra, "fiyat") ? { fiyat: [once.fiyat ?? null, sonra.fiyat ?? null] as [number | null, number | null] } : {}),
    ...(Object.hasOwn(sonra, "listeFiyati") ? { liste: [once.listeFiyati ?? null, sonra.listeFiyati ?? null] as [number | null, number | null] } : {}),
  };
}

/** Değişen alanların fiyat dışı olanları (işlem geçmişinde adlarıyla) */
const fiyatDisi = (sonra: Partial<UrunAlanlari>) => Object.keys(sonra).filter((k) => k !== "fiyat" && k !== "listeFiyati");

/**
 * Taslağı uygular (tek veritabanı işlemi): taslak, kişi ve süre denetlenir; hedef ürünler kilitlenir; plan güncel katalogla
 * yeniden kurulur ve karması önizlenenle aynı değilse hiçbir şey yazılmaz. Yeni ürünler eklenir, güncellenen ve arşivden
 * alınan ürünler tam halleriyle yazılır (rev + 1), işlem geçmişine ürün başına satırlar ve bir özet, ürünün geçmişine
 * `toplu` ve aktarmanın kimliğiyle satırlar, günlüğe ürün başına bir satır yazılır. Aynı taslağın ikinci uygulaması aynı
 * sonucu döner (yazım yok)
 */
export async function iceAktarmaUygula(kisi: KatalogKisisi, subeId: string, aktarmaId: number, planOzeti: string, db: DB = getDb()): Promise<IceUygulama> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!kimlikGecerli(aktarmaId)) throw new UserError(ICE_TASLAK_YOK);
  try {
    return await db.transaction(async (tx) => {
      await aktarmaKilidi(tx, sube.id);
      const guncel = await subeKilitle(tx, sube.id);
      const maliyet = maliyetGorur(kisi.role);
      const t = await aktarmaOku(tx, sube.id, aktarmaId, true);
      if (!t) throw new UserError(ICE_TASLAK_YOK);
      if (t.durum === "uygulandi" && t.olusturanId === kisi.id) return { aktarmaId: t.id, sayilar: gorunen(maliyet).sayilar(t.sayilar), zatenUygulandi: true };
      if (t.durum !== "taslak" || !t.girdi) throw new UserError(ICE_TASLAK_YOK);
      if (t.olusturanId !== kisi.id) throw new UserError(ICE_BASKASININ);
      if (t.bayat) throw new UserError(ICE_SURE_DOLDU);
      if (t.planOzeti !== planOzeti) throw new UserError(ICE_DEGISTI);
      // Bekleyen barkod: barkodu, stok kodunu ya da birimi yazan planda açık stok belgeleri üründen önce kilitlenir. Sayılar önizlenen
      // planındır; plan aşağıda aynı çıkmazsa hiçbir şey yazılmaz
      const belgeler = urunTanitir(t.sayilar) ? await acikBelgeleriKilitle(tx, guncel.id) : [];
      await urunleriKilitle(tx, guncel.id, Array.isArray(t.hedef) ? t.hedef.filter(kimlikGecerli) : []);
      const p = await planHesapla(tx, guncel, maliyet, t.girdi);
      if (p.ozet !== t.planOzeti) throw new UserError(ICE_DEGISTI);
      if (!p.plan.islemler.length) throw new UserError(ICE_UYGULANACAK_YOK);
      const at = new Date();
      await planiYaz(tx, kisi, guncel, t.id, t.dosyaAdi, p, at);
      // Kasaya giden kalemler değişti (KP-22): şubenin menü işareti aynı işlemde. Az kalan eşiği de kalemdedir
      await touchBranchMenu(tx, [guncel.id], at);
      const eslesme = urunTanitir(p.plan.sayilar) ? await tanitilanBarkodlariBagla(tx, kisi, guncel.id, belgeler, tanitilanKodlar(p)) : null;
      const sayilar: IceSayilar = eslesme ? { ...p.plan.sayilar, eslesme } : p.plan.sayilar;
      const [r] = await tx
        .update(A)
        .set({ durum: "uygulandi", girdi: null, hedef: null, uygulandiAt: at, sayilar, maliyetVar: maliyetYazar(p.plan.islemler) })
        .where(and(eq(A.id, t.id), eq(A.durum, "taslak")))
        .returning({ id: A.id });
      if (!r) throw new UserError(ICE_TASLAK_YOK);
      return { aktarmaId: t.id, sayilar: gorunen(maliyet).sayilar(sayilar), zatenUygulandi: false };
    });
  } catch (e) {
    return yazimHatasi(e);
  }
}

/** İşlem yalnız ürünün az kalan eşiğini mi yazıyor (ekleme ve arşivden alma değil) */
const yalnizEsikIslemi = (i: Islem): boolean => i.tur === "guncelle" && yalnizAzEsigi(Object.keys(i.sonra));

/** Yazılan alanlar arasında ürünün okutmayla bulunmasını değiştiren var mı (`TANITAN_ALANLAR`) */
const tanitir = (alanlar: object) => TANITAN_ALANLAR.some((x) => Object.hasOwn(alanlar, x));

/** Plan ürün ekliyor, arşivden alıyor ya da bir ürünün barkodunu, stok kodunu, satış birimini değiştiriyor mu (yalnız fiyat yazan plan değil) */
const urunTanitir = (v: IceSayilar) => v.yeni > 0 || v.arsivden > 0 || tanitir(v.alanlar);

/** Planın tanıttığı kodlar: eklenen ve arşivden alınan ürününkiler; barkodu, stok kodu ya da birimi değişenin eskisi ve yenisi */
function tanitilanKodlar(p: PlanSonucu): TanitilanKodlar[] {
  const byId = new Map(p.katalog.map((u) => [u.id, u]));
  return p.plan.islemler.flatMap((i) => {
    if (i.tur === "ekle") return [i.sonra];
    if (i.tur === "guncelle" && !tanitir(i.sonra)) return [];
    return [byId.get(i.id) ?? {}, i.sonra];
  });
}

/** Planın yazımı (§10 adım 8–10): ekleme, güncelleme, işlem geçmişi, ürün geçmişi ve günlük; hepsi aynı anla (`at`) */
async function planiYaz(tx: Tx, kisi: KatalogKisisi, sube: KatalogSubesi, aktarmaId: number, dosyaAdi: string, p: PlanSonucu, at: Date): Promise<void> {
  const byId = new Map(p.katalog.map((u) => [u.id, u]));
  const ekle = p.plan.islemler.filter((i): i is Extract<Islem, { tur: "ekle" }> => i.tur === "ekle");
  const guncelle = p.plan.islemler.filter((i): i is Extract<Islem, { tur: "guncelle" | "arsivden_al" }> => i.tur !== "ekle");

  // Ekleme: dönen satır barkodla (yoksa SKU ile) işleme bağlanır; her yeni satırın tekil bir anahtarı var
  const anahtar = (x: { barkod: string | null; sku: string | null }) => (x.barkod ? `b:${x.barkod}` : `s:${x.sku}`);
  const eklenen = new Map<number, { id: number; rev: number }>();
  await partiliEkle(ekle, async (parti) => {
    const donen = await tx
      .insert(U)
      .values(parti.map((e) => ({ ...e.sonra, branchId: sube.id, olusturanId: kisi.id, guncelleyenId: kisi.id, createdAt: at, updatedAt: at })))
      .returning({ id: U.id, barkod: U.barkod, sku: U.sku, rev: U.rev });
    const m = new Map(donen.map((d) => [anahtar(d), d]));
    for (const e of parti) {
      const d = m.get(anahtar(e.sonra));
      if (!d) throw new Error("İçe aktarmada eklenen satır işlemine bağlanamadı");
      eklenen.set(e.satir, { id: d.id, rev: d.rev });
    }
  });

  // Geri alınan aktarmanın arşivdeki kopyası barkodunu bırakır (`KopyaDevri`); alan üründen ÖNCE: barkod şubede tekil
  const veren = guncelle.flatMap((i) => (i.veren ? [{ satir: i.satir, u: byId.get(i.veren.id)! }] : []));
  const verenRev = await urunleriYaz(
    tx,
    sube.id,
    kisi.id,
    at,
    veren.map(({ u }) => ({ id: u.id, rev: u.rev, alanlar: { ...alanlariOf(u), barkod: null }, arsiv: "koru", yalnizEsik: false })),
  );

  // Güncelleme ve arşivden alma: tam hal (katalog satırı + değişenler; müdürde maliyet katalogdaki değeriyle kalır)
  const yeniRev = await urunleriYaz(
    tx,
    sube.id,
    kisi.id,
    at,
    guncelle.map((i) => ({ id: i.id, rev: i.rev, alanlar: { ...alanlariOf(byId.get(i.id)!), ...i.sonra }, arsiv: i.tur === "arsivden_al" ? "kaldir" : "koru", yalnizEsik: yalnizEsikIslemi(i) })),
  );

  const gunluk: GunlukSatiri[] = [];
  const gecmis: GecmisSatiri[] = [];
  const kayitlar: (typeof K.$inferInsert)[] = [];
  const g = (urunId: number, tur: GecmisTuru, degisim: UrunGecmisDegisimi): GecmisSatiri => ({
    branchId: sube.id,
    urunId,
    tur,
    degisim: { ...degisim, aktarim: aktarmaId },
    toplu: true,
    kisiId: kisi.id,
    kisiAdi: kisi.name.slice(0, 80),
    at,
  });
  for (const i of p.plan.islemler) {
    if (i.tur === "ekle") {
      const d = eklenen.get(i.satir)!;
      const ek = [`fiyat ${tutarMetni(i.sonra.fiyat, sube.currency)}`, ...(i.sonra.listeFiyati != null ? [`liste fiyatı ${tutarMetni(i.sonra.listeFiyati, sube.currency)}`] : [])];
      gunluk.push({ action: "Perakende ürünü eklendi", detail: `${urunEtiketi(i.sonra)}: ${ek.join(", ")} (içe aktarma)` });
      gecmis.push(g(d.id, "eklendi", { fiyat: [null, i.sonra.fiyat], ...(i.sonra.listeFiyati != null ? { liste: [null, i.sonra.listeFiyati] as [null, number] } : {}) }));
      kayitlar.push({ aktarmaId, urunId: d.id, satirNo: i.satir, islem: "eklendi", once: null, sonra: i.sonra, revSonra: d.rev });
      continue;
    }
    const etiket = urunEtiketi({ ...alanlariOf(byId.get(i.id)!), ...i.sonra });
    if (i.tur === "arsivden_al") {
      gunluk.push({ action: "Perakende ürünü arşivden alındı", detail: `${etiket} (içe aktarma)` });
      gecmis.push(g(i.id, "arsivden_alindi", {}));
    }
    if (Object.hasOwn(i.sonra, "fiyat") || Object.hasOwn(i.sonra, "listeFiyati")) {
      gunluk.push({ action: "Perakende fiyatı değişti", detail: `${etiket}: ${fiyatParcasi(i.once, i.sonra, sube.currency)} (içe aktarma)` });
      gecmis.push(g(i.id, "fiyat", fiyatDegisimi(i.once, i.sonra)));
    }
    const obur = fiyatDisi(i.sonra);
    if (obur.length) {
      gunluk.push({ action: "Perakende ürünü güncellendi", detail: `${etiket}: ${obur.map((k) => alanAdiMetni(k, sube.country)).join(", ")} (içe aktarma)` });
      gecmis.push(g(i.id, "guncellendi", { alanlar: obur }));
    }
    kayitlar.push({ aktarmaId, urunId: i.id, satirNo: i.satir, islem: i.tur === "arsivden_al" ? "arsivden_alindi" : "guncellendi", once: i.once, sonra: i.sonra, revSonra: yeniRev.get(i.id)! });
  }
  for (const { satir, u } of veren) {
    gunluk.push({ action: "Perakende ürünü güncellendi", detail: `${urunEtiketi(u)}: ${alanAdiMetni("barkod", sube.country)} (içe aktarma)` });
    gecmis.push(g(u.id, "guncellendi", { alanlar: ["barkod"] }));
    kayitlar.push({ aktarmaId, urunId: u.id, satirNo: satir, islem: "guncellendi", once: { barkod: u.barkod }, sonra: { barkod: null }, revSonra: verenRev.get(u.id)! });
  }
  const sy = p.plan.sayilar;
  gunluk.push({
    action: "Perakende içe aktarma",
    detail: `${dosyaAdi}: ${sy.yeni} eklendi, ${sy.guncel} güncellendi, ${sy.arsivden} arşivden alındı; ${sy.hatali} satır uygulanmadı`,
  });
  await gunlugeYaz(tx, kisi, sube.id, at, gunluk);
  await partiliEkle(gecmis, (parti) => tx.insert(s.perakendeUrunGecmisi).values(parti));
  await partiliEkle(kayitlar, (parti) => tx.insert(K).values(parti));
}

/** İşlem geçmişine (activity_log) partili yazım: hepsi aynı an ve aracıyla */
async function gunlugeYaz(tx: Tx, kisi: KatalogKisisi, subeId: string, at: Date, gunluk: readonly GunlukSatiri[]): Promise<void> {
  const via = currentVia();
  await partiliEkle(gunluk, async (parti) => {
    await tx.insert(s.activityLog).values(parti.map((x) => ({ userName: kisi.name, userId: kisi.id, action: x.action, detail: x.detail.slice(0, 500), via, branchId: subeId, at })));
  });
}

// ---------------------------------------------------------------- Geri alma

type AktarmaSatiri = NonNullable<Awaited<ReturnType<typeof aktarmaOku>>>;

/** Geri almanın uygunluğu (§11): uygulanmış, şubenin en son uygulaması, 7 günden yeni; maliyet yazdıysa yalnız yönetici */
async function geriUygunlugu(db: Exec, kisi: KatalogKisisi, subeId: string, t: AktarmaSatiri): Promise<void> {
  if (t.durum === "geri_alindi") throw new UserError(ICE_GERI_ALINDI);
  if (t.durum !== "uygulandi") throw new UserError(ICE_UYGULANMADI);
  const [son] = await db
    .select({ id: A.id })
    .from(A)
    .where(and(eq(A.branchId, subeId), eq(A.durum, "uygulandi")))
    .orderBy(desc(A.uygulandiAt), desc(A.id))
    .limit(1);
  if (son?.id !== t.id) throw new UserError(ICE_YALNIZ_SON);
  if (t.eski) throw new UserError(ICE_GERI_SURE);
  if (t.maliyetVar && !maliyetGorur(kisi.role)) throw new UserError(ICE_MALIYET_GERI);
}

/**
 * Verilen ürünlerden stok kodu ya da barkodu aktarmadan önce de bugünkü gibi olanlar ve o zaman da satışta olanlar. Ürünün kendi
 * geçmişinden: aktarmanın yazdığı ilk satırdan (o dahil) sonra eklenmemiş, arşivden alınmamış ve o alanı değişmemiş ürün.
 * Aktarmanın geçmişi yoksa bilinmez: hiçbiri sayılmaz
 */
async function kodlariAyniKalan(db: Exec, aktarmaId: number, ids: readonly number[]): Promise<KodlariAyniKalan | undefined> {
  if (!ids.length) return undefined;
  const G = s.perakendeUrunGecmisi;
  const [ilk] = await db
    .select({ id: sql<number | null>`min(${G.id})` })
    .from(G)
    .where(and(inArray(G.urunId, db.select({ id: K.urunId }).from(K).where(eq(K.aktarmaId, aktarmaId))), sql`(${G.degisim}->>'aktarim')::int = ${aktarmaId}`));
  if (ilk?.id == null) return undefined;
  const out = { barkod: new Set(ids), sku: new Set(ids) };
  for (let i = 0; i < ids.length; i += PARTI) {
    const rows = await db
      .select({ urunId: G.urunId, tur: G.tur, degisim: G.degisim })
      .from(G)
      .where(and(inArray(G.urunId, ids.slice(i, i + PARTI)), gte(G.id, ilk.id)));
    for (const r of rows)
      for (const alan of ["barkod", "sku"] as const) if (r.tur === "eklendi" || r.tur === "arsivden_alindi" || r.degisim.alanlar?.includes(alan)) out[alan].delete(r.urunId);
  }
  return out;
}

/**
 * Geri almanın planı: aktarmanın günlüğü, şubenin güncel kataloğu (anahtar sahipleri dahil) ve stok kullanımı. KRA alanları
 * yalnız şubenin bugünkü ülkesinde varsa geri yazılır (vergi.ts `kraAlanlariVar`)
 */
async function geriPlanHesapla(db: Exec, sube: { id: string; country: string | null }, aktarmaId: number): Promise<{ plan: GeriAlmaPlani; katalog: KatalogSatiri[]; ozet: string }> {
  const subeId = sube.id;
  const rows = await db.select().from(K).where(eq(K.aktarmaId, aktarmaId)).orderBy(asc(K.urunId));
  const kayitlar: AktarmaKaydi[] = rows.map((r) => ({
    urunId: r.urunId,
    satirNo: r.satirNo,
    islem: r.islem as AktarmaKaydi["islem"],
    once: (r.once ?? null) as AktarmaKaydi["once"],
    sonra: r.sonra as AktarmaKaydi["sonra"],
    revSonra: r.revSonra,
  }));
  const katalog = await katalogOku(db, subeId);
  const stok = await stoktaKullanilanUrunler(
    db,
    kayitlar.filter((k) => k.islem !== "guncellendi").map((k) => k.urunId),
  );
  const plan = geriAlmaPlani(kayitlar, katalog, katalog, stok, kraAlanlariVar(sube.country), await kodlariAyniKalan(db, aktarmaId, oburYazimSahipleri(kayitlar, katalog)));
  return { plan, katalog, ozet: sha256(geriAlmaOzu(plan)) };
}

const ATLAMA: Partial<Record<string, GeriAlmaNedeni>> = { atlandi_degisti: "degisti", atlandi_cakisma: "cakisma", atlandi_stok: "stok" };

/** Geri almanın önizlemesi (kilitsiz, yazım yok): uygunluk, ürün başına karar, sayılar ve atlananların ilk 20'si */
export async function iceAktarmaGeriAlOnizle(kisi: KatalogKisisi, subeId: string, aktarmaId: number, db: DB = getDb()): Promise<GeriAlmaOnizleme> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!kimlikGecerli(aktarmaId)) throw new UserError(ICE_TASLAK_YOK);
  const t = await aktarmaOku(db, sube.id, aktarmaId, false);
  if (!t) throw new UserError(ICE_TASLAK_YOK);
  await geriUygunlugu(db, kisi, sube.id, t);
  const { plan, ozet } = await geriPlanHesapla(db, sube, t.id);
  const atlananlar: GeriAlmaOnizleme["atlananlar"] = [];
  for (const a of plan.adimlar) {
    const neden = ATLAMA[a.karar];
    if (neden && !a.veren && atlananlar.length < 20) atlananlar.push({ ad: a.ad, neden });
  }
  return { aktarmaId: t.id, planOzeti: ozet, geriDonen: plan.geriDonen, arsivlenen: plan.arsivlenen, atlanan: plan.atlanan, atlananlar };
}

/**
 * Geri alma (tek işlem): uygunluk kilit altında yeniden denetlenir, günlükteki ürünler kilitlenir, plan güncel katalogla
 * yeniden kurulur ve karması önizlenenle aynı değilse hiçbir şey yazılmaz. Güncellenen ürünün yalnız aktarımın değiştirdiği
 * alanları eski değerine döner; eklenen ürün arşivlenir; arşivden alınan ürün eski alanlarıyla yeniden arşivlenir. Sonradan
 * değişen, eski anahtarı başkasına geçen ve stoğa girmiş eklenen ya da arşivden alınan ürün atlanır (yalnız sonradan
 * bağlanmış okutması olan ve belgesi hâlâ okutulan ürün atlanmaz: okutmaları yeniden bekler). Geri almanın geri alınması yoktur
 */
export async function iceAktarmaGeriAl(kisi: KatalogKisisi, subeId: string, aktarmaId: number, planOzeti: string, db: DB = getDb()): Promise<GeriAlmaSonucu> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!kimlikGecerli(aktarmaId)) throw new UserError(ICE_TASLAK_YOK);
  try {
    return await db.transaction(async (tx) => {
      await aktarmaKilidi(tx, sube.id);
      // Ürün kilidi okutmayı bekletmez: geri alma boyunca belge açılmaz ve okutma yazılmaz, stok kullanımı aşağıda kesindir
      const guncel = await subeKilitle(tx, sube.id, "no key update");
      const t = await aktarmaOku(tx, guncel.id, aktarmaId, true);
      if (!t) throw new UserError(ICE_TASLAK_YOK);
      await geriUygunlugu(tx, kisi, guncel.id, t);
      const gunlukSatirlari = await tx.select({ id: K.urunId, islem: K.islem, once: K.once }).from(K).where(eq(K.aktarmaId, t.id));
      const koduDoner = (once: unknown) => !!once && typeof once === "object" && tanitir(once);
      // Açık stok belgeleri üründen önce (uygulamadaki sıra); yalnız fiyat yazmış aktarmada kilit yok
      const belgeler = gunlukSatirlari.some((x) => x.islem !== "guncellendi" || koduDoner(x.once)) ? await acikBelgeleriKilitle(tx, guncel.id) : [];
      await urunleriKilitle(tx, guncel.id, gunlukSatirlari.map((x) => x.id));
      const { plan, katalog, ozet } = await geriPlanHesapla(tx, guncel, t.id);
      if (ozet !== planOzeti) throw new UserError(ICE_DEGISTI);
      const at = new Date();
      const byId = new Map(katalog.map((u) => [u.id, u]));
      const geriYalnizEsik = (a: (typeof plan.adimlar)[number]) => !a.arsivle && yalnizAzEsigi(Object.keys(a.once ?? {}));
      const yazilan = plan.adimlar.filter((a) => a.karar === "geri_alindi" || a.karar === "arsivlendi");
      const geriYaz = (adimlar: typeof yazilan) =>
        urunleriYaz(
          tx,
          guncel.id,
          kisi.id,
          at,
          adimlar.map((a) => ({ id: a.urunId, rev: a.rev!, alanlar: { ...alanlariOf(byId.get(a.urunId)!), ...(a.once ?? {}) }, arsiv: a.arsivle ? "koy" : "koru", yalnizEsik: geriYalnizEsik(a) })),
        );
      // Barkodunu bırakmış kopya en sonda: barkod önce satıştaki üründen kalkar (barkod şubede tekil)
      const yeniRev = new Map([...(await geriYaz(yazilan.filter((a) => !a.veren))), ...(await geriYaz(yazilan.filter((a) => a.veren)))]);
      // Ürün yazıldıysa (hepsi atlanmadıysa) şubenin menü işareti aynı işlemde (KP-22); az kalan eşiği de kalemdedir
      if (yazilan.length) await touchBranchMenu(tx, [guncel.id], at);
      // Günlüğün geri alma kararı ve geri almadan sonraki rev (geri almayla arşivlenen ürünün sonraki aktarımda geri
      // gelmesi); aşağıdaki eşleme de geri alınan ürünü bundan tanır
      await partiliEkle(plan.adimlar, (parti) =>
        tx.execute(sql`
          update perakende_ice_aktarma_urunleri k
             set geri_alma = v.karar, geri_rev = v.rev
            from jsonb_to_recordset(${JSON.stringify(parti.map((a) => ({ urun_id: a.urunId, karar: a.karar, rev: yeniRev.get(a.urunId) ?? null })))}::jsonb)
                 as v(urun_id int, karar text, rev int)
           where k.aktarma_id = ${t.id} and k.urun_id = v.urun_id`),
      );
      // Arşivlenen ürüne (eklenmiş ya da arşivden dönmüş) sonradan bağlanmış okutma yeniden bekler: ürün barkodunu tutar ama
      // artık tanınmaz (`geriArsivlenenOku`); barkodu, stok kodu ya da birimi eski haline dönen ürünün kodları güncel kataloğa göre eşlenir
      await baglananOkutmalariBeklet(tx, kisi, belgeler, yazilan.filter((a) => a.arsivle).map((a) => a.urunId));
      await tanitilanBarkodlariBagla(
        tx,
        kisi,
        guncel.id,
        belgeler,
        yazilan.filter((a) => koduDoner(a.once)).flatMap((a) => [byId.get(a.urunId)!, a.once ?? {}]),
      );

      const gunluk: GunlukSatiri[] = [];
      const gecmis: GecmisSatiri[] = [];
      const g = (urunId: number, tur: GecmisTuru, degisim: UrunGecmisDegisimi): GecmisSatiri => ({
        branchId: guncel.id,
        urunId,
        tur,
        degisim: { ...degisim, geriAlma: t.id },
        toplu: true,
        kisiId: kisi.id,
        kisiAdi: kisi.name.slice(0, 80),
        at,
      });
      for (const a of yazilan) {
        const u = byId.get(a.urunId)!;
        const simdi = alanlariOf(u);
        const once = (a.once ?? {}) as Partial<UrunAlanlari>;
        const etiket = urunEtiketi({ ...simdi, ...once });
        if (Object.hasOwn(once, "fiyat") || Object.hasOwn(once, "listeFiyati")) {
          gunluk.push({ action: "Perakende fiyatı değişti", detail: `${etiket}: ${fiyatParcasi(simdi, once, guncel.currency)} (içe aktarma geri alındı)` });
          gecmis.push(g(a.urunId, "fiyat", fiyatDegisimi(simdi, once)));
        }
        const obur = fiyatDisi(once);
        if (obur.length) {
          gunluk.push({ action: "Perakende ürünü güncellendi", detail: `${etiket}: ${obur.map((k) => alanAdiMetni(k, guncel.country)).join(", ")} (içe aktarma geri alındı)` });
          gecmis.push(g(a.urunId, "guncellendi", { alanlar: obur }));
        }
        if (a.arsivle) {
          gunluk.push({ action: "Perakende ürünü arşivlendi", detail: `${etiket} (içe aktarma geri alındı)` });
          gecmis.push(g(a.urunId, "arsivlendi", {}));
        }
      }
      const atlanan = plan.atlanan.degisti + plan.atlanan.cakisma + plan.atlanan.stok;
      gunluk.push({
        action: "Perakende içe aktarma geri alındı",
        detail: `${t.dosyaAdi}: ${plan.geriDonen} ürün eski değerine döndü, ${plan.arsivlenen} arşivlendi, ${atlanan} atlandı`,
      });
      await gunlugeYaz(tx, kisi, guncel.id, at, gunluk);
      await partiliEkle(gecmis, (parti) => tx.insert(s.perakendeUrunGecmisi).values(parti));
      const sayilar: IceSayilar = { ...t.sayilar, geri: { geriDonen: plan.geriDonen, arsivlenen: plan.arsivlenen, atlanan } };
      const [r] = await tx
        .update(A)
        .set({ durum: "geri_alindi", geriAlindiAt: at, geriAlanId: kisi.id, geriAlanAdi: kisi.name.slice(0, 80), sayilar })
        .where(and(eq(A.id, t.id), eq(A.durum, "uygulandi")))
        .returning({ id: A.id });
      if (!r) throw new UserError(ICE_GERI_ALINDI);
      return { aktarmaId: t.id, geriDonen: plan.geriDonen, arsivlenen: plan.arsivlenen, atlanan };
    });
  } catch (e) {
    return yazimHatasi(e);
  }
}

// ---------------------------------------------------------------- Okumalar

/** Şubenin geri alınabilir aktarması: en son uygulanmış olanın kimliği (yoksa null) */
async function sonUygulanan(db: Exec, subeId: string): Promise<number | null> {
  const [r] = await db
    .select({ id: A.id })
    .from(A)
    .where(and(eq(A.branchId, subeId), eq(A.durum, "uygulandi")))
    .orderBy(desc(A.uygulandiAt), desc(A.id))
    .limit(1);
  return r?.id ?? null;
}

/**
 * Şubenin son 10 aktarması (en yeni önce): uygulanmış ve geri alınmış olanlar ile kişinin kendi taslakları. Geri alınabilir
 * mi (en son uygulanan, 7 günden yeni, maliyet yazdıysa yalnız yönetici) ve rapor saklanıyor mu
 */
export async function iceAktarmaGecmisi(kisi: KatalogKisisi, subeId: string, db: DB = getDb()): Promise<AktarmaOzeti[]> {
  const sube = await kapi(db, kisi, subeId, false);
  const maliyet = maliyetGorur(kisi.role);
  const rows = await db
    .select({
      id: A.id,
      durum: A.durum,
      dosyaAdi: A.dosyaAdi,
      bicim: A.bicim,
      kisi: A.olusturanAdi,
      uygulandiAt: A.uygulandiAt,
      onizlendiAt: A.onizlendiAt,
      sayilar: A.sayilar,
      maliyetVar: A.maliyetVar,
      raporVar: sql<boolean>`${A.rapor} is not null`,
      eski: eskiKosulu(),
    })
    .from(A)
    .where(and(eq(A.branchId, sube.id), or(ne(A.durum, "taslak"), eq(A.olusturanId, kisi.id))))
    .orderBy(desc(A.id))
    .limit(ICE_GECMIS_SATIRI);
  const son = await sonUygulanan(db, sube.id);
  const g = gorunen(maliyet);
  return rows.map((r) => ({
    id: r.id,
    durum: r.durum as AktarmaDurumu,
    dosyaAdi: r.dosyaAdi,
    bicim: r.bicim,
    kisi: r.kisi,
    at: (r.uygulandiAt ?? r.onizlendiAt).toISOString(),
    sayilar: g.sayilar(r.sayilar),
    geriAlinabilir: r.durum === "uygulandi" && r.id === son && !r.eski && (!r.maliyetVar || maliyet),
    raporVar: !!r.raporVar,
  }));
}

/**
 * Bir aktarmanın ayrıntısı (`?aktarma=<id>` sonucu yeniden açar): özet, taslakta plan özeti, raporun ekranda görünen
 * parçaları, önceki uygulama ve geri alan. Başkasının taslağı ve başka şubenin aktarması null
 */
export async function iceAktarmaGetir(kisi: KatalogKisisi, subeId: string, aktarmaId: number, db: DB = getDb()): Promise<AktarmaDetayi | null> {
  const sube = await kapi(db, kisi, subeId, false);
  if (!kimlikGecerli(aktarmaId)) return null;
  const maliyet = maliyetGorur(kisi.role);
  const [t] = await db
    .select({
      id: A.id,
      durum: A.durum,
      dosyaAdi: A.dosyaAdi,
      bicim: A.bicim,
      dosyaOzeti: A.dosyaOzeti,
      planOzeti: A.planOzeti,
      rapor: A.rapor,
      sayilar: A.sayilar,
      maliyetVar: A.maliyetVar,
      olusturanId: A.olusturanId,
      kisi: A.olusturanAdi,
      uygulandiAt: A.uygulandiAt,
      onizlendiAt: A.onizlendiAt,
      geriAlindiAt: A.geriAlindiAt,
      geriAlanAdi: A.geriAlanAdi,
      eski: eskiKosulu(),
    })
    .from(A)
    .where(and(eq(A.id, aktarmaId), eq(A.branchId, sube.id)));
  if (!t) return null;
  if (t.durum === "taslak" && t.olusturanId !== kisi.id) return null;
  const son = await sonUygulanan(db, sube.id);
  const g = gorunen(maliyet);
  const sorunlar = g.sorunlar(t.rapor?.sorunlar ?? []);
  const [onceki] = await db
    .select({ at: A.uygulandiAt, kisi: A.olusturanAdi })
    .from(A)
    .where(
      and(
        eq(A.branchId, sube.id),
        eq(A.dosyaOzeti, t.dosyaOzeti),
        ne(A.durum, "taslak"),
        ne(A.id, t.id),
        t.uygulandiAt ? lt(A.uygulandiAt, t.uygulandiAt) : undefined,
      ),
    )
    .orderBy(desc(A.uygulandiAt), desc(A.id))
    .limit(1);
  return {
    id: t.id,
    durum: t.durum as AktarmaDurumu,
    dosyaAdi: t.dosyaAdi,
    bicim: t.bicim,
    kisi: t.kisi,
    at: (t.uygulandiAt ?? t.onizlendiAt).toISOString(),
    sayilar: g.sayilar(t.sayilar),
    geriAlinabilir: t.durum === "uygulandi" && t.id === son && !t.eski && (!t.maliyetVar || maliyet),
    raporVar: t.rapor != null,
    planOzeti: t.durum === "taslak" ? t.planOzeti : null,
    sayfa: t.rapor?.sayfa ?? null,
    dosyaNotlari: t.rapor?.dosyaNotlari ?? [],
    hatalar: sorunlar.filter((x) => x.seviye === "hata").slice(0, ICE_EKRAN_HATA),
    uyarilar: sorunlar.filter((x) => x.seviye === "uyari").slice(0, ICE_EKRAN_UYARI),
    degisiklikler: g.degisiklikler((t.rapor?.degisiklikler ?? []).slice(0, ICE_EKRAN_DEGISIKLIK)),
    gruplar: t.rapor ? gruplarOf(t.rapor, maliyet) : null,
    oncekiUygulama: onceki?.at ? { at: onceki.at.toISOString(), kisi: onceki.kisi } : null,
    geriAlan: t.geriAlindiAt ? { at: t.geriAlindiAt.toISOString(), kisi: t.geriAlanAdi ?? "" } : null,
  };
}

// ---------------------------------------------------------------- İndirilen dosyalar

export type IceDosyaTuru = "katalog" | "hatalar" | "rapor";

/**
 * İndirilen dosya (okuma kapısı): bugünkü katalog (şablon), bir aktarmanın hatalı satırları ya da tam raporu, kişinin
 * dilinde (seçmediyse şubenin). Taslağın dosyasını yalnız açan kişi indirir; raporu 30 günden eski (silinmiş) aktarmada `ICE_RAPOR_YOK`. Maliyet
 * görmeyen kişinin dosyasında alış maliyeti yoktur (sütunu, değeri, sorunu)
 */
export async function iceAktarmaDosyasi(
  kisi: KatalogKisisi,
  subeId: string,
  tur: IceDosyaTuru,
  aktarmaId: number | null,
  db: DB = getDb(),
): Promise<{ ad: string; bayt: Uint8Array }> {
  const sube = await kapi(db, kisi, subeId, false);
  const maliyet = maliyetGorur(kisi.role);
  const { subeninDili, dosyaDili: dil } = await diller(db, sube.id);
  if (tur === "katalog") {
    const [katalog, vergiVarsayilani] = await Promise.all([katalogOku(db, sube.id), kdvVarsayilaniOku(db, sube.id)]);
    const wb = katalogKitabi(katalog, {
      dil,
      subeDili: subeninDili,
      currency: sube.currency,
      country: sube.country,
      kesir: ulkeOf(sube.country).kesir,
      maliyet,
      vergiAciklama: vergiAciklamasi(sube.country, dil, vergiVarsayilani),
    });
    return { ad: katalogDosyaAdi(sube.name, dil, saatDilimiOf(sube.country)), bayt: await kitapBaytlari(wb) };
  }
  if (aktarmaId === null || !kimlikGecerli(aktarmaId)) throw new UserError(ICE_TASLAK_YOK);
  const [t] = await db
    .select({ id: A.id, durum: A.durum, olusturanId: A.olusturanId, dosyaAdi: A.dosyaAdi, rapor: A.rapor, sayilar: A.sayilar })
    .from(A)
    .where(and(eq(A.id, aktarmaId), eq(A.branchId, sube.id)));
  if (!t) throw new UserError(ICE_TASLAK_YOK);
  if (t.durum === "taslak" && t.olusturanId !== kisi.id) throw new UserError(ICE_BASKASININ);
  if (!t.rapor) throw new UserError(ICE_RAPOR_YOK);
  const wb =
    tur === "hatalar"
      ? hataliSatirKitabi(t.rapor, { dil, maliyet, country: sube.country })
      : raporKitabi(t.rapor, gorunen(maliyet).sayilar(t.sayilar), { dil, maliyet, country: sube.country, currency: sube.currency, dosyaAdi: t.dosyaAdi });
  return { ad: aktarmaDosyaAdi(sube.name, dil, t.id, tur), bayt: await kitapBaytlari(wb) };
}
