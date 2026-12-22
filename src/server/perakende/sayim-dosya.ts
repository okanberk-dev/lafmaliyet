import "server-only";

import { createHash } from "node:crypto";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import { barkodDenkleri, denkBul } from "@/lib/gs1";
import { csvCoz, dosyaTuru, ICE_DOSYA_EN_COK, iceDosyaAdi, metinCoz, type OkunanTablo } from "@/lib/perakende/ice-aktarma-dosya";
import { skuGosterimi } from "@/lib/perakende/katalog";
import {
  dosyaCihazi,
  dosyaCihaziMi,
  geriAlmaTohumu,
  iceSorunundan,
  olayKimligiTohumu,
  onizlemeSirasi,
  SAYIM_DOSYA_SATIR_EN_COK,
  SAYIM_SAYFA_ADLARI,
  sayimBaslikPuani,
  sayimBasliklariTani,
  sayimDosyaAdi,
  sayimDosyaPlani,
  sayimPlanOzu,
  sayimSatirlariOku,
  sayimSorunu,
  uuidBicimi,
  type OkunanSayimSatiri,
  type PlanUrunu,
  type SayimDosyaGeriAlma,
  type SayimDosyaOnizlemeSonucu,
  type SayimDosyaSatiri,
  type SayimDosyaSonucu,
  type SayimDosyaSorunu,
  type SayimDosyasi,
  type SayimPlanBaglami,
  type SayimPlani,
} from "@/lib/perakende/sayim-dosya";
import { KISI_ADI_EN_COK } from "@/lib/perakende/stok-belgesi";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { getDb, schema as s, type DB } from "@/server/db";
import { xlsxOku } from "@/server/tablo/xlsx-oku";
import { UserError } from "@/server/user-error";

import { geriArsivlenenOku } from "./geri-arsivlenen";
import { noktasizSku } from "./urun-arama";
import {
  BELGE_YOK,
  belgeEtiketi,
  belgeKapisi,
  belgeKilitle,
  gecmiseYaz,
  kisiKapisi,
  olaylariYazIslemde,
  subeKapisi,
  subeKilitle,
  type Belge,
  type Exec,
  type Gonderim,
  type OlayYazari,
  type StokKisisi,
} from "./stok-belgesi";

/**
 * Dosyadan açılış sayımı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı): önizleme (yazmaz), yükleme, sayıma yüklenmiş
 * dosyalar ve dosyayı geri alma. Kurallar saftır (src/lib/perakende/sayim-dosya.ts); dosya KP-21'in okuyucusuyla okunur.
 *
 * Kapı her çağrıda: `stok.onay` (yönetici, müdür), şube (yalnız şubeler tablosu: kafe şubesinde belgeye inilmez), belge bu
 * şubenin açılış sayımı olmalı; önizleme, yükleme ve geri alma yalnız `sayiliyor` durumunda. Kör sayım: yanıtlarda beklenen,
 * fark, stok, maliyet ve fiyat yok.
 *
 * Önizleme = yükleme: önizleme planın özetini (sha256: dosyanın baytları, belge, sürümü ve satırların sonuçları) verir.
 * Yükleme dosyayı yeniden okur, şube ve belge satırını kilitler (sıra mevcut yazıcınınki: `subeKilitle` → `belgeKilitle`),
 * planı aynı işlemde yeniden kurar; özet tutmazsa hiçbir şey yazmaz. Olaylar mevcut çekirdekle (`olaylariYazIslemde`, dosya
 * seçeneği: an dosyadaki an, alt sınır yok, üst sınır varış; gönderim sınırı yok) tek işlemde yazılır; kimlikler belirleyicidir
 * (aynı dosya ikinci kez yüklenirse yeniden yazılmaz). Göç ve taslak tablosu yok: yüklenmiş dosyalar olayların cihaz
 * anahtarından (`dosya:<sha256'nın ilk 16 hanesi>`) okunur.
 */

/** Veri katmanının cümleleri (kullanıcıya gider; eylem koda çevirir, ekran şubenin dilinde yazar) */
export const SAYIM_DOSYA_DEGISTI = "Sayım ya da dosya önizlemeden sonra değişti: yeniden önizleyin";
export const SAYIM_DOSYA_ACILIS_DEGIL = "Dosyadan sayım yalnız açılış sayımına yüklenir";
export const SAYIM_DOSYA_KAPALI = "Sayım dosya yüklemeye kapalı: dosya yalnız sayım sürerken yüklenir ve geri alınır";
export const SAYIM_DOSYA_ATLA = "Sorunlu satırlar var: atlanmasını seçin ya da dosyayı düzeltin";
export const SAYIM_DOSYA_YAZILACAK_YOK = "Yüklenecek satır yok";
export const SAYIM_DOSYA_YOK = "Bu dosya bu sayıma yüklenmemiş";
export const SAYIM_DOSYA_SECIN = "Yüklenecek dosyayı seçin";

/** Bir sorguda en çok bu kadar değer (Postgres'in parametre sınırının altında) */
const PARTI = 5_000;

function sha256(v: string | Uint8Array): string {
  return createHash("sha256").update(v).digest("hex");
}

async function partili<T, R>(liste: readonly T[], oku: (parti: T[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < liste.length; i += PARTI) out.push(...(await oku(liste.slice(i, i + PARTI))));
  return out;
}

// ---------------------------------------------------------------- Kapı

/**
 * Kapı: kişi `stok.onay`, şube (kafe şubesi, "Tümü", başka şube burada durur; yalnız şubeler tablosu okunur), belge bu şubenin
 * sayımı ve açılış sayımı. Şubenin saat dilimi (ofsetsiz sayım zamanı bununla okunur)
 */
async function dosyaKapisi(db: Exec, kisi: StokKisisi, subeId: unknown, belgeId: unknown, yazim: boolean): Promise<{ belge: Belge; saatDilimi: string }> {
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, yazim);
  const { belge } = await belgeKapisi(db, kisi, belgeId, yazim);
  if (belge.tur !== "sayim" || belge.branchId !== sube.id) throw new UserError(BELGE_YOK);
  if (!belge.acilis) throw new UserError(SAYIM_DOSYA_ACILIS_DEGIL);
  const [ulke] = await db.select({ country: s.branches.country }).from(s.branches).where(eq(s.branches.id, sube.id));
  return { belge, saatDilimi: saatDilimiOf(ulke?.country) };
}

function sayiliyorMu(b: Belge): void {
  if (b.durum !== "sayiliyor") throw new UserError(SAYIM_DOSYA_KAPALI);
}

// ---------------------------------------------------------------- Dosya

export interface SayimDosyaGirdisi {
  ad: string;
  bayt: Uint8Array;
}

type OkunanDosya =
  | { tur: "tamam"; dosyaAdi: string; dosyaOzeti: string; satirlar: OkunanSayimSatiri[]; notlar: SayimDosyaSorunu[] }
  | { tur: "hata"; dosyaAdi: string; hatalar: SayimDosyaSorunu[] };

/** Yok sayılan sütunlar notunda en çok bu kadar ad listelenir */
const YOK_SAYILAN_EN_COK = 20;

/**
 * Dosyayı okur (KP-21'in okuyucusu: XLSX zip sınırından geçer, CSV'nin kodlaması ve ayıracı tahmin edilir; satır sınırı
 * 20.000, XLSX tarih hücresi saatiyle), başlıkları tanır, hücreleri okur. Dosya hatası satır önizlemesi vermez
 */
async function dosyaOku(dosya: SayimDosyaGirdisi | null | undefined, saatDilimi: string): Promise<OkunanDosya> {
  const bayt = dosya?.bayt instanceof Uint8Array ? dosya.bayt : new Uint8Array();
  const dosyaAdi = sayimDosyaAdi(dosya?.ad);
  const hata = (h: SayimDosyaSorunu): OkunanDosya => ({ tur: "hata", dosyaAdi, hatalar: [h] });
  if (bayt.length > ICE_DOSYA_EN_COK) return hata(sayimSorunu("dosya_cok_buyuk"));
  // Tür uzantıdan da okunur: 80 karakterde kesilen ad uzantıyı kaybetmesin
  const tur = dosyaTuru(bayt, iceDosyaAdi(dosya?.ad));
  if ("hata" in tur) return hata(iceSorunundan(tur.hata));
  let tablo: OkunanTablo;
  if (tur.tur === "xlsx") {
    const x = await xlsxOku(bayt, { satirEnCok: SAYIM_DOSYA_SATIR_EN_COK, sayfaAdlari: SAYIM_SAYFA_ADLARI, tarihSaat: true });
    if ("hata" in x) return hata(iceSorunundan(x.hata));
    tablo = x;
  } else {
    const m = metinCoz(bayt);
    const c = csvCoz(m.metin, sayimBaslikPuani, SAYIM_DOSYA_SATIR_EN_COK);
    if ("hata" in c) return hata(iceSorunundan(c.hata));
    tablo = { ...c, notlar: [...m.notlar, ...c.notlar] };
  }
  const tanima = sayimBasliklariTani(tablo.basliklar);
  if (tanima.hatalar.length) return { tur: "hata", dosyaAdi, hatalar: tanima.hatalar };
  const r = sayimSatirlariOku(tablo, tanima.sutunlar, saatDilimi);
  if ("hata" in r) return hata(r.hata);
  const notlar = tablo.notlar.map(iceSorunundan);
  if (tanima.yokSayilan.length) {
    const adlar = tanima.yokSayilan.slice(0, YOK_SAYILAN_EN_COK).join(", ") + (tanima.yokSayilan.length > YOK_SAYILAN_EN_COK ? ", …" : "");
    notlar.push(sayimSorunu("yok_sayilan_sutunlar", { param: { adlar } }));
  }
  return { tur: "tamam", dosyaAdi, dosyaOzeti: sha256(bayt), satirlar: r.satirlar, notlar: [...notlar, ...r.notlar] };
}

// ---------------------------------------------------------------- Plan

/** Bu dosyanın bu belgedeki asıl olayları (geri alma değil) ve geri alınmışları */
async function dosyaOlaylari(ex: Exec, belgeId: number, cihaz: string) {
  const o = s.magazaStokOkutmalari;
  const asillar = await ex
    .select({ id: o.id, adet: o.adet, barkod: o.barkod, urunId: o.urunId, bolum: o.bolum, cihazAdi: o.cihazAdi })
    .from(o)
    .where(and(eq(o.belgeId, belgeId), eq(o.cihaz, cihaz), isNull(o.geriAlinan)))
    .orderBy(asc(o.varisAt), asc(o.id));
  const geriAlinmis = new Set(
    (
      await partili(
        asillar.map((a) => a.id),
        (ids) => ex.select({ g: o.geriAlinan }).from(o).where(and(eq(o.belgeId, belgeId), inArray(o.geriAlinan, ids))),
      )
    ).map((r) => r.g!),
  );
  return { asillar, geriAlinmis };
}

/**
 * Planın bağlamı: dosyanın barkodlarının ve stok kodlarının ürünleri (şubenin kataloğu, arşivdeki dahil), belgedeki ürün
 * toplamları (bütün olaylar ve bu dosyanınkiler dışındakiler), bölüm sayımının kapsamı, dosyanın önceden yazılmış olayları.
 * Barkod önce tam eşitlikle; tam tutmayan barkod denk biçimiyle (12 haneli UPC-A ↔ 13 hane, 14 haneli koli kodu, UPC-E) ve
 * yalnız tek ürün çıkarsa o ürüne bağlanır (`denkBul`; telefonun okutmasıyla aynı kural). Stok kodu da önce tam eşitlikle,
 * sonra ekrandaki yazımıyla (sondaki nokta sayılmaz). Geri alınan içe aktarmanın ürünü
 * tanınmaz: satırı bilinmeyen sayılır ve önizlemede görünür
 */
async function baglamOku(ex: Exec, b: Belge, okunan: readonly OkunanSayimSatiri[], dosyaOzeti: string, simdi: Date): Promise<SayimPlanBaglami> {
  const u = s.perakendeUrunler;
  const o = s.magazaStokOkutmalari;
  const cihaz = dosyaCihazi(dosyaOzeti);
  const alanlar = { id: u.id, ad: u.ad, barkod: u.barkod, sku: u.sku, satisBirimi: u.satisBirimi, kategoriYolu: u.kategoriYolu };
  const barkodlar = [...new Set(okunan.map((x) => x.barkodNorm).filter((x): x is string => !!x))];
  const skular = [...new Set(okunan.filter((x) => x.barkodHam === null && x.sku).map((x) => x.sku!))];
  // Sırayla: yüklemede aynı işlemin bağlantısı
  const geriAlinan = await geriArsivlenenOku(ex, b.branchId);
  const taninan = <T extends { id: number }>(rows: T[]) => rows.filter((r) => !geriAlinan.has(r.id));
  const barkodlu = taninan(await partili(barkodlar, (p) => ex.select(alanlar).from(u).where(and(eq(u.branchId, b.branchId), inArray(u.barkod, p)))));
  const tamBarkodlar = new Set(barkodlu.map((r) => r.barkod));
  const denkAranan = barkodlar.filter((x) => !tamBarkodlar.has(x));
  const denkDegerler = [...new Set(denkAranan.flatMap(barkodDenkleri))];
  const denkler = new Map(taninan(await partili(denkDegerler, (p) => ex.select(alanlar).from(u).where(and(eq(u.branchId, b.branchId), inArray(u.barkod, p))))).map((r) => [r.barkod!, r]));
  const skulu = taninan(await partili(skular, (p) => ex.select(alanlar).from(u).where(and(eq(u.branchId, b.branchId), inArray(u.sku, p)))));
  const skuyla = new Map(skulu.map((r) => [r.sku!, r]));
  // Tam tutmayan stok kodu ekrandaki yazımıyla (sondaki nokta sayılmaz) ve yalnız tek ürün çıkarsa eşlenir (`koduylaBul` gibi)
  const noktasizAranan = skular.filter((x) => !skuyla.has(x));
  const noktasizlar = new Map<string, (typeof skulu)[number] | null>();
  for (const r of taninan(await partili([...new Set(noktasizAranan.map(skuGosterimi))], (p) => ex.select(alanlar).from(u).where(and(eq(u.branchId, b.branchId), inArray(noktasizSku(u.sku), p)))))) {
    const kod = skuGosterimi(r.sku!);
    noktasizlar.set(kod, noktasizlar.has(kod) ? null : r);
  }
  for (const x of noktasizAranan) {
    const r = noktasizlar.get(skuGosterimi(x));
    if (r) skuyla.set(x, r);
  }
  const toplamlar = await ex
    .select({
      urunId: o.urunId,
      toplam: sql<string>`sum(${o.adet})`,
      baska: sql<string>`coalesce(sum(${o.adet}) filter (where ${o.cihaz} <> ${cihaz}), 0)`,
    })
    .from(o)
    .where(and(eq(o.belgeId, b.id), sql`${o.urunId} is not null`))
    .groupBy(o.urunId);
  const onceki = await dosyaOlaylari(ex, b.id, cihaz);
  const urun = (r: (typeof barkodlu)[number]): PlanUrunu => ({ id: r.id, ad: r.ad, satisBirimi: r.satisBirimi, kategoriYolu: r.kategoriYolu });
  const barkodla = new Map(barkodlu.filter((r) => r.barkod).map((r) => [r.barkod!, urun(r)]));
  for (const k of denkAranan) {
    const r = denkBul(k, (x) => denkler.get(x));
    if (r) barkodla.set(k, urun(r));
  }
  return {
    barkodla,
    skuyla: new Map([...skuyla].map(([kod, r]) => [kod, urun(r)])),
    mevcut: new Map(toplamlar.map((r) => [r.urunId!, { toplam: Number(r.toplam), baska: Number(r.baska) }])),
    kapsam: b.kapsam === "bolum" ? (b.kapsamKategoriler ?? []) : null,
    oncekiler: new Map(onceki.asillar.map((a) => [a.id, onceki.geriAlinmis.has(a.id)])),
    kimlik: (satir, kusak) => uuidBicimi(sha256(olayKimligiTohumu(b.id, dosyaOzeti, satir, kusak))),
    simdi,
  };
}

/** Planın özeti (sha256): önizleme verir, yükleme kilit altında kurduğu planınkiyle karşılaştırır */
function planOzeti(p: SayimPlani, b: Belge, dosyaOzeti: string): string {
  return sha256(sayimPlanOzu(p, { belgeId: b.id, surum: b.surum, dosyaOzeti }));
}

/** Önizlemenin satırı: yazımın alanları (kimlik, ürün kimliği, olayın barkodu) istemciye gitmez */
function istemciSatiri(x: SayimPlani["satirlar"][number]): SayimDosyaSatiri {
  const { id: _i, urunId: _u, barkod: _b, ...satir } = x;
  void _i;
  void _u;
  void _b;
  return satir;
}

// ---------------------------------------------------------------- Önizleme ve yükleme

/**
 * Dosyanın önizlemesi (hiçbir şey yazmaz): dosya okunur, satırlar şubenin kataloğuyla ve belgenin olaylarıyla planlanır.
 * Dosya hatasında (okuma, başlık, belgenin ürün sınırı) satır yok. Önizleme önce sorunlu satırları verir
 */
export async function sayimDosyasiOnizle(kisi: StokKisisi, subeId: string, belgeId: number, dosya: SayimDosyaGirdisi, db: DB = getDb()): Promise<SayimDosyaOnizlemeSonucu> {
  const { belge, saatDilimi } = await dosyaKapisi(db, kisi, subeId, belgeId, true);
  sayiliyorMu(belge);
  const okunan = await dosyaOku(dosya, saatDilimi);
  if (okunan.tur === "hata") return { tur: "dosya_hatasi", dosyaAdi: okunan.dosyaAdi, hatalar: okunan.hatalar };
  const plan = sayimDosyaPlani(okunan.satirlar, await baglamOku(db, belge, okunan.satirlar, okunan.dosyaOzeti, new Date()));
  if (plan.dosyaHatasi) return { tur: "dosya_hatasi", dosyaAdi: okunan.dosyaAdi, hatalar: [plan.dosyaHatasi] };
  const notlar = [...okunan.notlar];
  if (plan.sayilar.onceden) notlar.push(sayimSorunu("dosya_onceden", { param: { sayi: plan.sayilar.onceden } }));
  return {
    tur: "onizleme",
    dosyaAdi: okunan.dosyaAdi,
    ozet: planOzeti(plan, belge, okunan.dosyaOzeti),
    sayilar: plan.sayilar,
    notlar,
    satirlar: onizlemeSirasi(plan.satirlar).map(istemciSatiri),
  };
}

/**
 * Dosyayı sayıma yükler: istemci önizlediği dosyayı ve planın özetini yeniden gönderir. Dosya yeniden okunur, şube ve belge
 * kilitlenir, plan aynı işlemde yeniden kurulur; özet tutmazsa ya da belge artık sayılmıyorsa hiçbir şey yazılmaz. Hatalı satır
 * varsa yalnız `atla` ile yüklenir (hatalı ve sıfır satır yazılmaz). Olaylar tek işlemde, mevcut çekirdekle (dosya seçeneği);
 * cihaz dosyanın anahtarı, cihaz adı dosyanın adı, kişi yükleyen; cihaz teması kuyruğu sıfır yazar (Bitir'in uyarısına
 * girmez). İşlem geçmişine "Açılış sayımı dosyadan yüklendi"
 */
export async function sayimDosyasiUygula(
  kisi: StokKisisi,
  subeId: string,
  belgeId: number,
  dosya: SayimDosyaGirdisi,
  girdi: { ozet: unknown; atla?: unknown },
  db: DB = getDb(),
): Promise<SayimDosyaSonucu> {
  const { belge, saatDilimi } = await dosyaKapisi(db, kisi, subeId, belgeId, true);
  sayiliyorMu(belge);
  if (typeof girdi?.ozet !== "string" || !/^[0-9a-f]{64}$/.test(girdi.ozet)) throw new UserError(SAYIM_DOSYA_DEGISTI);
  const okunan = await dosyaOku(dosya, saatDilimi);
  if (okunan.tur === "hata") throw new UserError(SAYIM_DOSYA_DEGISTI);
  const cihaz = dosyaCihazi(okunan.dosyaOzeti);
  const yazar: OlayYazari = { kisiId: kisi.id, kisiAdi: kisi.name.slice(0, KISI_ADI_EN_COK) };
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    if (b.tur !== "sayim" || !b.acilis) throw new UserError(BELGE_YOK);
    sayiliyorMu(b);
    const plan = sayimDosyaPlani(okunan.satirlar, await baglamOku(tx, b, okunan.satirlar, okunan.dosyaOzeti, new Date()));
    if (plan.dosyaHatasi || planOzeti(plan, b, okunan.dosyaOzeti) !== girdi.ozet) throw new UserError(SAYIM_DOSYA_DEGISTI);
    if (plan.sayilar.hata > 0 && girdi.atla !== true) throw new UserError(SAYIM_DOSYA_ATLA);
    const yazilacak = plan.satirlar.filter((x) => x.yazilir);
    if (!yazilacak.length && !plan.sayilar.onceden) throw new UserError(SAYIM_DOSYA_YAZILACAK_YOK);
    let yazilan = 0;
    if (yazilacak.length) {
      const varis = new Date();
      const g: Gonderim = {
        cihaz,
        cihazAdi: okunan.dosyaAdi,
        gonderim: varis,
        olaylar: yazilacak.map((x) => ({ id: x.id!, barkod: x.barkod, urunId: x.urunId, adet: x.adet!, geriAlinan: null, bolum: x.bolum, not: null, zaman: new Date(x.an!) })),
      };
      // Plan kilit altında kuruldu: çekirdek bir satırı reddederse (`butun`) hiçbiri yazılmaz
      const r = await olaylariYazIslemde(tx, b, b.branchId, g, { cihaz, cihazAdi: okunan.dosyaAdi, kuyrukta: 0 }, yazar, { butun: true, dosya: true });
      yazilan = r.yazilan;
    }
    const { onceden, atlanan } = plan.sayilar;
    await gecmiseYaz(
      tx,
      kisi,
      b.branchId,
      "Açılış sayımı dosyadan yüklendi",
      `${belgeEtiketi(b)}: ${okunan.dosyaAdi}; ${yazilan} satır yazıldı, ${atlanan} satır atlandı, ${onceden} satır önceden yüklenmişti`,
    );
    return { dosyaAdi: okunan.dosyaAdi, cihaz, yazilan, onceden, atlanan };
  });
}

// ---------------------------------------------------------------- Yüklenmiş dosyalar ve geri alma

/**
 * Bu sayıma yüklenmiş dosyalar (olayların dosya anahtarından): adı, son yükleyen ve anı, sayılan (geri alınmamış) ve geri
 * alınmış satırı, durumu. Belgenin her durumunda okunur (yalnız `stok.onay`, yalnız açılış sayımı); en eski yükleme önce
 */
export async function sayimDosyalari(kisi: StokKisisi, subeId: string, belgeId: number, db: DB = getDb()): Promise<SayimDosyasi[]> {
  const { belge } = await dosyaKapisi(db, kisi, subeId, belgeId, false);
  const o = s.magazaStokOkutmalari;
  const asil = sql`${o.geriAlinan} is null`;
  const geriAlinmis = sql`exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`;
  const rows = await db
    .select({
      cihaz: o.cihaz,
      ad: sql<string | null>`(array_agg(${o.cihazAdi} order by ${o.varisAt} desc) filter (where ${asil}))[1]`,
      yukleyen: sql<string | null>`(array_agg(${o.kisiAdi} order by ${o.varisAt} desc) filter (where ${asil}))[1]`,
      an: sql<Date | null>`max(${o.varisAt}) filter (where ${asil})`,
      satir: sql<number>`count(*) filter (where ${asil} and not ${geriAlinmis})::int`,
      geriAlinan: sql<number>`count(*) filter (where ${asil} and ${geriAlinmis})::int`,
    })
    .from(o)
    .where(and(eq(o.belgeId, belge.id), sql`starts_with(${o.cihaz}, 'dosya:')`))
    .groupBy(o.cihaz);
  return rows
    .filter((r) => dosyaCihaziMi(r.cihaz))
    .map((r) => ({
      cihaz: r.cihaz,
      dosyaAdi: r.ad ?? r.cihaz,
      yukleyen: r.yukleyen,
      an: r.an ? new Date(r.an).toISOString() : null,
      satir: Number(r.satir),
      geriAlinan: Number(r.geriAlinan),
      durum: Number(r.satir) > 0 ? ("yuklendi" as const) : ("geri_alindi" as const),
    }))
    .sort((a, b) => (a.an ?? "").localeCompare(b.an ?? "") || a.cihaz.localeCompare(b.cihaz));
}

/**
 * Dosyayı geri alır ("Undo this file"): o dosyanın geri alınmamış her olayı için mevcut geri alma olayı (adet = −asıl,
 * geri_alinan = asıl, kimlik asıldan belirleyici) tek işlemde, mevcut çekirdekle. Yalnız `stok.onay`, yalnız `sayiliyor`.
 * İkinci geri alma etkisizdir (0). t* (ilk okutma anı) geri alma kuralıyla kendiliğinden yeniden hesaplanır. İşlem geçmişine
 * "Dosyadan yüklenen açılış sayımı geri alındı"
 */
export async function sayimDosyasiniGeriAl(kisi: StokKisisi, subeId: string, belgeId: number, cihaz: unknown, db: DB = getDb()): Promise<SayimDosyaGeriAlma> {
  const { belge } = await dosyaKapisi(db, kisi, subeId, belgeId, true);
  sayiliyorMu(belge);
  if (!dosyaCihaziMi(cihaz as string)) throw new UserError(SAYIM_DOSYA_YOK);
  const anahtar = cihaz as string;
  const yazar: OlayYazari = { kisiId: kisi.id, kisiAdi: kisi.name.slice(0, KISI_ADI_EN_COK) };
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    sayiliyorMu(b);
    const { asillar, geriAlinmis } = await dosyaOlaylari(tx, b.id, anahtar);
    if (!asillar.length) throw new UserError(SAYIM_DOSYA_YOK);
    const kalan = asillar.filter((a) => !geriAlinmis.has(a.id) && a.adet > 0);
    const dosyaAdi = asillar[asillar.length - 1].cihazAdi ?? anahtar;
    if (!kalan.length) return { dosyaAdi, geriAlinan: 0 };
    const varis = new Date();
    const g: Gonderim = {
      cihaz: anahtar,
      cihazAdi: dosyaAdi,
      gonderim: varis,
      olaylar: kalan.map((a) => ({ id: uuidBicimi(sha256(geriAlmaTohumu(a.id))), barkod: a.barkod, urunId: a.urunId, adet: -a.adet, geriAlinan: a.id, bolum: a.bolum, not: null, zaman: varis })),
    };
    const r = await olaylariYazIslemde(tx, b, b.branchId, g, { cihaz: anahtar, cihazAdi: dosyaAdi, kuyrukta: 0 }, yazar, { butun: true, dosya: true });
    await gecmiseYaz(tx, kisi, b.branchId, "Dosyadan yüklenen açılış sayımı geri alındı", `${belgeEtiketi(b)}: ${dosyaAdi}; ${r.yazilan} satır geri alındı`);
    return { dosyaAdi, geriAlinan: r.yazilan };
  });
}
