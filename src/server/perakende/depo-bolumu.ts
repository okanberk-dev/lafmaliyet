import "server-only";

import { randomUUID } from "node:crypto";

import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { bolumAdiKarari, kodsuzAd } from "@/lib/perakende/bolum-adi";
import { bolumNumarasi, numarasiylaBul, taninanNumaralar } from "@/lib/perakende/bolum-numarasi";
import { adlariTekle, bolumleriEkleSemasi, urunYerlesimleri, type OkutulanYer, type SayimOkutmasi, type UrunYerlesimi } from "@/lib/perakende/bolum-yerlesim";
import {
  belgeBolumHareketleri,
  BOLUM_ACIK_BELGE,
  BOLUM_ADI_HATASI,
  BOLUM_AD_BARKOD,
  BOLUM_AD_VAR,
  BOLUM_AD_VAR_MAGAZA,
  BOLUM_NUMARA_VAR,
  BOLUM_ARSIVDE,
  BOLUM_AYNI,
  BOLUM_COK,
  BOLUM_COK_MAGAZA,
  BOLUM_DAGILIM_YOK,
  BOLUM_DOLU,
  BOLUM_ISLEM_FARKLI,
  BOLUM_SAYIMDA,
  BOLUM_SAYILDI,
  BOLUM_SAYIMDA_BOLUM,
  BOLUM_SAYISI_EN_COK,
  BOLUM_YETKI_YOK,
  BOLUM_YOK,
  bolumBakiyesi,
  bolumDuzeltmeAz,
  bolumDuzeltmeBitti,
  bolumKasaBekliyor,
  bolumKaydetSemasi,
  bolumKimligiMi,
  bolumleriSirala,
  bolumTasiSemasi,
  bolumYetmiyor,
  depoUrunleri,
  eksikAdet,
  hareketlerAyni,
  okutmaDeposu,
  okutmaYeri,
  tasimaHareketleri,
  tasimaToplami,
  tasinabilir,
  uygulananDegisimler,
  type BolumHareketi,
  type BolumOkutmasi,
  type BolumStogu,
  type UygulananSatir,
  yalnizDuzeltme,
  yerSayimda,
  type TasimaSayimi,
} from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_ARSIVDE, DEPO_KAPALI, DEPO_YOK, depoAdlariAyni, depoBakiyeleriOku, yerBakiyeleri } from "@/lib/perakende/ic-depo";
import { niteliklerOzeti, type UrunNiteligi } from "@/lib/perakende/katalog";
import { magazaEsanlamlari } from "@/lib/perakende/magaza-arama";
import { ACIK_SAYIM_DURUMLARI, belgeSemaHatasi, type SayilmayanlarKarari } from "@/lib/perakende/stok-belgesi";
import { hesabaGiren, type SayimBolumleri } from "@/lib/perakende/bolum-sayimi";
import { bitisteKalan, sayimdanOnce, type BelgeYaniti } from "@/lib/perakende/sayim-belgeleri";
import { raflariSinirla, sayimdaTasimaSozu } from "@/lib/perakende/raf-yeri";
import { gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { anMetni, KOR_SAYIM_DURUMLARI, saatDilimiOf, stokGizli, type AcikSayimKapsami } from "@/lib/perakende/urun-ekrani";
import { can } from "@/lib/roles";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { bolumSayimiHareketleri, bolumSayimininYerleri } from "./bolum-sayimi";
import { ACIK_BELGE_DURUMLARI, adKilidi, depoKilitle, subeyiKilitle } from "./ic-depo";
import { bolumAdiniTasi, rafKilidi, raflariYaz, type RafSatiri } from "./raf-kaydi";
import { rafIsaretiniOynat, rafSozleri } from "./raf-yeri";
import { beklenenGorur, belgeEtiketi, gecmiseYaz, kisiKapisi, korSayimKapsamlari, subeKapisi, tekilIhlali, type Belge, type Exec, type StokKisisi, type Tx } from "./stok-belgesi";
import { adAramasi } from "./urun-arama";
import { MAGAZA, magazaKilidi, yerde, yeriKilitle, yerlerde, yerSubesiniKilitle, yerYazimKapisi, type Yer } from "./yer";

/**
 * Bölümlerin veri katmanı (docs/MAGAZA-STOK.md › Depo bölümleri, Mağaza'nın bölümleri): bölüm listesi ve düzenlemesi, bölüm
 * miktarları, uygulanan belgenin bölümlere yazılması ve bölümler arası taşıma. `magaza_depo_bolumleri` ve
 * `magaza_stok_bolum_hareketleri`'ne yazan tek yer. Kural src/lib/perakende/depo-bolumu.ts'te; bölüm hiçbir sözleşmede geçmez, kasa onu bilmez.
 *
 * Yer bir iç depo ya da Mağaza'dır (`null`). Mağaza'nın defterinde bölümün son sayımda bulunan adedi durur: satış ve gelen mal
 * bölüm söylemez, yazmaz. Taşıma yalnız depolarda.
 *
 * Kapı: bölümleri `stok.onay` sahibi düzenler; okuturken seçen (`stok.say`) yalnız adları alır, miktar görmez; sayarken ad da
 * ekler (`bolumBulYaDaEkle`). Kilit sırası şube → belge → yer (./yer.ts) → ad kilidi; yerin kilidi bölümlerinin ve bölüm
 * hareketlerinin kilididir.
 */

export interface BolumSatiri {
  id: number;
  ad: string;
  arsiv: boolean;
  /** Bölümde stoğu olan ürün ve toplam adet */
  urun: number;
  adet: number;
}

export interface DepoBolumleri {
  depo: { id: number; ad: string; arsiv: boolean };
  bolumler: BolumSatiri[];
  /** Hiçbir bölümde olmayan, `eksi`: Bölümsüz'ü sıfırın altında olan ürün; kasa depo dağılımını bildirmediyse null */
  bolumsuz: { urun: number; adet: number; eksi: number } | null;
}

export interface KaydedilenBolum {
  id: number;
  ad: string;
  arsiv: boolean;
}

/** Bir yerin bölümleri (ad sırasında, arşivdekiler dahil) */
export interface DepoBolumu {
  id: number;
  /** null: Mağaza */
  depoId: Yer;
  ad: string;
  arsiv: boolean;
  /** Adı değişmeden önce taşıdığı numaralar; yoksa alan yok */
  eskiNumaralar?: number[];
}

/** Yer → ürün → bölüm → miktar (sıfırdan farklı) */
export type BolumMiktarlari = Map<Yer, Map<number, Map<number, number>>>;

const dizi = (l: readonly number[]) => `{${l.join(",")}}`;
const anDizisi = (urunler: readonly number[], anlar: ReadonlyMap<number, Date>) => `{${urunler.map((u) => `"${anlar.get(u)!.toISOString()}"`).join(",")}}`;

function bolumYetkisi(kisi: StokKisisi): void {
  if (!can(kisi.role, "stok.onay")) throw new UserError(BOLUM_YETKI_YOK);
}

export async function subeDili(db: Exec, subeId: string): Promise<string> {
  const [r] = await db.select({ locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, subeId));
  return r?.locale ?? "tr";
}

// ---------------------------------------------------------------- Okuma (kapısız, sunucu içi)

/** Verilen yerlerin bölümleri, şubenin dilinde ada göre. Yer yoksa sorgu yok */
export async function depolarinBolumleri(db: Exec, subeId: string, yerler: readonly Yer[], dil?: string): Promise<DepoBolumu[]> {
  if (!yerler.length) return [];
  const t = s.magazaDepoBolumleri;
  const rows = await db
    .select({ id: t.id, depoId: t.depoId, ad: t.ad, arsivlendiAt: t.arsivlendiAt, eskiNumaralar: t.eskiNumaralar })
    .from(t)
    .where(and(eq(t.branchId, subeId), yerlerde(t.depoId, yerler)));
  if (!rows.length) return [];
  return bolumleriSirala(
    rows.map((r) => ({ id: r.id, depoId: r.depoId, ad: r.ad, arsiv: r.arsivlendiAt !== null, ...(r.eskiNumaralar?.length ? { eskiNumaralar: r.eskiNumaralar } : {}) })),
    dil ?? (await subeDili(db, subeId)),
  );
}

/** Yerlerin verilmiş bölüm numaraları: arşivdekiler ve adı sonradan değişenler dahil */
export async function verilenNumaralar(db: Exec, subeId: string, yerler: readonly Yer[]): Promise<Map<Yer, number[]>> {
  if (!yerler.length) return new Map();
  const t = s.magazaDepoBolumleri;
  const rows = await db
    .select({ yer: t.depoId, ad: t.ad, eskiNumaralar: t.eskiNumaralar })
    .from(t)
    .where(and(eq(t.branchId, subeId), yerlerde(t.depoId, yerler)));
  return new Map([...Map.groupBy(rows, (r) => r.yer)].map(([yer, l]) => [yer, taninanNumaralar(l)]));
}

/** Şubenin bölümlerindeki miktarlar (defterin toplamı), istenirse yalnız verilen yerler ve ürünler, istenirse `an`'daki */
export async function bolumBakiyeleri(db: Exec, subeId: string, secenek: { depoIds?: readonly Yer[]; urunIds?: readonly number[]; an?: Date } = {}): Promise<BolumMiktarlari> {
  const h = s.magazaStokBolumHareketleri;
  const b = s.magazaDepoBolumleri;
  const rows = await db
    .select({ depoId: b.depoId, bolumId: h.bolumId, urunId: h.urunId, n: sql<string>`sum(${h.miktar})` })
    .from(h)
    .innerJoin(b, eq(b.id, h.bolumId))
    .where(
      and(
        eq(b.branchId, subeId),
        secenek.depoIds ? yerlerde(b.depoId, secenek.depoIds) : undefined,
        secenek.urunIds ? sql`${h.urunId} = any(${dizi(secenek.urunIds)}::int[])` : undefined,
        secenek.an ? lte(h.an, secenek.an) : undefined,
      ),
    )
    .groupBy(b.depoId, h.bolumId, h.urunId)
    .having(sql`sum(${h.miktar}) <> 0`);
  const out: BolumMiktarlari = new Map();
  for (const r of rows) {
    const d = out.get(r.depoId) ?? new Map<number, Map<number, number>>();
    const u = d.get(r.urunId) ?? new Map<number, number>();
    u.set(r.bolumId, Number(r.n));
    d.set(r.urunId, u);
    out.set(r.depoId, d);
  }
  return out;
}

/**
 * Belgenin canlı okutmaları (geri alınmamış, geri alma olmayan), ürün ve bölüm başına toplam. `onay` verilirse yalnız o ana kadar
 * gelmiş okutmalar, geri almalar ve barkod eşleşmeleri: sonrakiler belgenin satırlarında yoktur
 */
export async function belgeBolumOkutmalari(db: Exec, belgeId: number, onay: Date | null = null): Promise<BolumOkutmasi[]> {
  const o = s.magazaStokOkutmalari;
  const an = onay?.toISOString();
  const rows = await db
    .select({ urunId: o.urunId, bolumId: o.bolumId, adet: sql<string>`sum(${o.adet})` })
    .from(o)
    .where(
      and(
        eq(o.belgeId, belgeId),
        isNotNull(o.urunId),
        isNull(o.geriAlinan),
        an ? sql`${o.varisAt} <= ${an}::timestamptz and coalesce(${o.baglandiAt} <= ${an}::timestamptz, true)` : undefined,
        sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id${an ? sql` and g.varis_at <= ${an}::timestamptz` : sql``})`,
      ),
    )
    .groupBy(o.urunId, o.bolumId);
  return rows.map((r) => ({ urunId: r.urunId!, bolumId: r.bolumId, adet: Number(r.adet) }));
}

/** Belgede bölüm başına okutulan (stok değil): okutma ekranının "Bu belgede bölümler" listesi */
export interface BelgeBolumleri {
  bolumler: { id: number; ad: string; arsiv: boolean; urun: number; adet: number }[];
  bolumsuz: { urun: number; adet: number };
  /** Belgenin varsayılan bölümü (ekranın ilk seçimi) */
  varsayilanBolum: number | null;
}

/**
 * Belgenin okutmalarının anlattığı yerin bölümleri ve bu belgede okutulanlar: etkin bölümler ve arşivde olup burada okutulanlar.
 * Yerin bölümü yoksa ya da belge bölüm sormuyorsa (Mağaza'nın mal belgeleri, sorgusuz) null: yanıt bölümsüz hâliyle aynı kalır
 */
export async function belgeBolumOzeti(db: Exec, b: Belge): Promise<BelgeBolumleri | null> {
  const y = okutmaYeri(b);
  if (!y) return null;
  const bolumler = await depolarinBolumleri(db, b.branchId, [y.yer]);
  if (!bolumler.length) return null;
  const o = s.magazaStokOkutmalari;
  const rows = await db
    .select({
      bolumId: o.bolumId,
      urun: sql<number>`count(distinct coalesce(${o.urunId}::text, 'b' || coalesce(${o.barkodNorm}, ${o.barkod})))::int`,
      adet: sql<string>`sum(${o.adet})`,
    })
    .from(o)
    .where(and(eq(o.belgeId, b.id), isNull(o.geriAlinan), sql`not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)`))
    .groupBy(o.bolumId);
  const byId = new Map(rows.map((r) => [r.bolumId, { urun: r.urun, adet: Number(r.adet) }]));
  const bos = { urun: 0, adet: 0 };
  // Bölüm sayımında yalnız sayılanlar ve (düzeltilecek) okutması olanlar
  const sayimda = b.sayimBolumleri ? new Set(b.sayimBolumleri.bolumler.map((x) => x.id)) : null;
  const gorunen = bolumler.filter((x) => (sayimda ? sayimda.has(x.id) : !x.arsiv) || byId.has(x.id));
  if (!gorunen.length) return null;
  return {
    bolumler: gorunen.map((x) => ({ id: x.id, ad: x.ad, arsiv: x.arsiv, ...(byId.get(x.id) ?? bos) })),
    bolumsuz: byId.get(null) ?? bos,
    varsayilanBolum: b.sayimBolumleri ? b.sayimBolumleri.varsayilan : b.bolumId,
  };
}

/**
 * Okutmanın bölümleri (kimlik → ad): belgenin okutmalarının anlattığı yerin bölümleri, arşivdekiler dahil (çevrimdışı telefonun
 * okutması adı yüzünden kaybolmaz). İstenen bölüm yoksa ya da belge bölüm sormuyorsa sorgu yok
 */
export async function okutmaBolumleri(tx: Exec, b: Belge, ids: readonly (number | null | undefined)[]): Promise<Map<number, string>> {
  const y = okutmaYeri(b);
  const liste = [...new Set(ids.filter(bolumKimligiMi))];
  if (!y || !liste.length) return new Map();
  const t = s.magazaDepoBolumleri;
  const rows = await tx.select({ id: t.id, ad: t.ad }).from(t).where(and(eq(t.branchId, b.branchId), yerde(t.depoId, y.yer), inArray(t.id, liste)));
  return new Map(rows.map((r) => [r.id, r.ad]));
}

/**
 * Seçilen bölüm (belge açarken, okutmanın bölümü değişirken): bu yerin bölümü değilse `BOLUM_YOK`, arşivdeyse `BOLUM_ARSIVDE`.
 * Yer işlemde kilitli olmalı (`belgeDepolariniKilitle`, Mağaza'da `magazaKilidi`)
 */
export async function secilenBolum(tx: Tx, subeId: string, y: { yer: Yer } | null, id: unknown): Promise<{ id: number; ad: string }> {
  if (!y || !bolumKimligiMi(id)) throw new UserError(BOLUM_YOK);
  const t = s.magazaDepoBolumleri;
  const [r] = await tx.select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.id, id), eq(t.branchId, subeId), yerde(t.depoId, y.yer)));
  if (!r) throw new UserError(BOLUM_YOK);
  if (r.arsivlendiAt) throw new UserError(BOLUM_ARSIVDE);
  return { id: r.id, ad: r.ad };
}

// ---------------------------------------------------------------- Bölüm listesi ve düzenleme

/** Deponun bölümleri ve stokları (`stok.onay`): "Bölümsüz" kasanın son gerçek özetindeki depo miktarından */
export async function depoBolumleriniListele(kisi: StokKisisi, subeId: string, depoId: unknown, db: DB = getDb()): Promise<DepoBolumleri> {
  bolumYetkisi(kisi);
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  if (!bolumKimligiMi(depoId)) throw new UserError(DEPO_YOK);
  const t = s.magazaDepolari;
  const [depo] = await db.select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.id, depoId), eq(t.branchId, sube.id)));
  if (!depo) throw new UserError(DEPO_YOK);
  const oz = s.magazaStokOzetleri;
  const [bolumler, stoklar, [ozet]] = await Promise.all([
    depolarinBolumleri(db, sube.id, [depo.id]),
    bolumBakiyeleri(db, sube.id, { depoIds: [depo.id] }),
    db.select({ depoBakiyeleri: oz.depoBakiyeleri }).from(oz).where(and(eq(oz.branchId, sube.id), eq(oz.egitim, false))),
  ]);
  const stok = stoklar.get(depo.id) ?? new Map<number, Map<number, number>>();
  const toplam = new Map<number | null, { urun: number; adet: number }>();
  const ekle = (id: number | null, q: number) => {
    const x = toplam.get(id) ?? { urun: 0, adet: 0 };
    toplam.set(id, { urun: x.urun + 1, adet: x.adet + q });
  };
  for (const u of stok.values()) for (const [id, q] of u) ekle(id, q);
  // Başka ürünün yerleştirilmemiş stoğu eksiyi örtmesin: eksi ürünler ayrı sayılır
  let eksi = 0;
  const dagilim = depoBakiyeleriOku(ozet?.depoBakiyeleri);
  if (dagilim) {
    for (const [urunId, q] of depoUrunleri(dagilim.filter(([d]) => d === depo.id).map(([, u, n]) => [u, n] as const), stok)) {
      const kalan = [...(stok.get(urunId)?.values() ?? [])].reduce((m, x) => m - x, q);
      if (kalan !== 0) ekle(null, kalan);
      if (kalan < 0) eksi++;
    }
  }
  const bos = { urun: 0, adet: 0 };
  return {
    depo: { id: depo.id, ad: depo.ad, arsiv: depo.arsivlendiAt !== null },
    bolumler: bolumler.map((b) => ({ id: b.id, ad: b.ad, arsiv: b.arsiv, ...(toplam.get(b.id) ?? bos) })),
    bolumsuz: dagilim ? { ...(toplam.get(null) ?? bos), eksi } : null,
  };
}

/** Depoların etkin bölüm sayısı (Depolar ekranının "Bölümler (n)" bağlantısı; Mağaza'nınkiler burada yok); `stok.onay` */
export async function bolumSayilari(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<Record<number, number>> {
  bolumYetkisi(kisi);
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaDepoBolumleri;
  const rows = await db.select({ depoId: t.depoId, n: sql<number>`count(*)::int` }).from(t).where(and(eq(t.branchId, sube.id), isNotNull(t.depoId), isNull(t.arsivlendiAt))).groupBy(t.depoId);
  return Object.fromEntries(rows.map((r) => [r.depoId!, r.n]));
}

/** Belge açarken seçilecek varsayılan bölümler (`stok.say`): verilen depoların etkin bölümleri, depo başına; miktar yok */
export async function bolumSecenekleri(kisi: StokKisisi, subeId: string, depoIds: readonly number[], db: DB = getDb()): Promise<Record<number, { id: number; ad: string }[]>> {
  kisiKapisi(kisi, "stok.say");
  if (!depoIds.length) return {};
  const sube = await subeKapisi(db, kisi, subeId, false);
  const out: Record<number, { id: number; ad: string }[]> = {};
  if (!hasFeature(sube, "icdepo")) return out;
  for (const b of await depolarinBolumleri(db, sube.id, depoIds)) if (!b.arsiv) (out[b.depoId!] ??= []).push({ id: b.id, ad: b.ad });
  return out;
}

/** İşlem geçmişindeki ad: deponun bölümü ya da (Mağaza'nın) bölümü */
const bolumIsi = (yer: Yer, depoda: string, magazada: string): string => (yer === null ? magazada : depoda);

/**
 * Bölüm ekle (`id` yok) ya da yeniden adlandır. Ad yerinde büyük-küçük harf ayrımsız tekil (arşivdekiler dahil), "Bölümsüz" ayrılmış;
 * bir yerde en çok 200 bölüm. Denetim yerin yazım kilidi ve şubenin ad kilidi altında; veritabanının tekil dizini yedek
 */
export async function bolumKaydet(kisi: StokKisisi, subeId: string, yer: unknown, girdi: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  const p = bolumKaydetSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const d = p.data;
  const t = s.magazaDepoBolumleri;
  let adDegisti = false;
  try {
    const bolum = await db.transaction(async (tx) => {
      await yerSubesiniKilitle(tx, sube.id, yer);
      const depo = await yeriKilitle(tx, sube.id, yer);
      await adKilidi(tx, sube.id);
      const mevcut = await tx.select().from(t).where(and(eq(t.branchId, sube.id), yerde(t.depoId, depo.id)));
      if (d.id === undefined) {
        if (depo.arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
        if (mevcut.length >= BOLUM_SAYISI_EN_COK) throw new UserError(yer === null ? BOLUM_COK_MAGAZA : BOLUM_COK);
        if (mevcut.some((x) => depoAdlariAyni(x.ad, d.ad))) throw new UserError(yer === null ? BOLUM_AD_VAR_MAGAZA : BOLUM_AD_VAR);
        if (numaraninBolumu(d.ad, mevcut)) throw new UserError(BOLUM_NUMARA_VAR);
        if (kodsuzAd(d.ad) !== d.ad) throw new UserError(BOLUM_AD_BARKOD);
        const [r] = await tx.insert(t).values({ branchId: sube.id, depoId: depo.id, ad: d.ad, olusturanId: kisi.id, guncelleyenId: kisi.id }).returning();
        await gecmiseYaz(tx, kisi, sube.id, bolumIsi(depo.id, "Depo bölümü eklendi", "Bölüm eklendi"), `${depo.ad} › ${r.ad}`);
        return { id: r.id, ad: r.ad, arsiv: false };
      }
      const eski = mevcut.find((x) => x.id === d.id);
      if (!eski) throw new UserError(BOLUM_YOK);
      if (eski.ad === d.ad) return { id: eski.id, ad: eski.ad, arsiv: eski.arsivlendiAt !== null };
      if (mevcut.some((x) => x.id !== eski.id && depoAdlariAyni(x.ad, d.ad))) throw new UserError(yer === null ? BOLUM_AD_VAR_MAGAZA : BOLUM_AD_VAR);
      if (numaraninBolumu(d.ad, mevcut.filter((x) => x.id !== eski.id))) throw new UserError(BOLUM_NUMARA_VAR);
      if (kodsuzAd(d.ad) !== d.ad) throw new UserError(BOLUM_AD_BARKOD);
      const eskiNumaralar = taninanNumaralar([eski]).filter((n) => n !== bolumNumarasi(d.ad));
      const [r] = await tx.update(t).set({ ad: d.ad, ...(eskiNumaralar.length ? { eskiNumaralar } : {}), guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(t.id, eski.id)).returning();
      await bolumAdiniTasi(tx, sube.id, depo.id, eski.ad, r.ad, mevcut.filter((x) => x.id !== eski.id).map((x) => x.ad));
      await gecmiseYaz(tx, kisi, sube.id, bolumIsi(depo.id, "Depo bölümünün adı değişti", "Bölümün adı değişti"), `${depo.ad} › ${r.ad} (önceki adı ${eski.ad})`);
      adDegisti = true;
      return { id: r.id, ad: r.ad, arsiv: r.arsivlendiAt !== null };
    });
    if (adDegisti) rafIsaretiniOynat(db, sube.id);
    return bolum;
  } catch (e) {
    if (!(e instanceof UserError) && bolumAdiIhlali(e)) throw new UserError(yer === null ? BOLUM_AD_VAR_MAGAZA : BOLUM_AD_VAR);
    throw e;
  }
}

const bolumAdiIhlali = (e: unknown): boolean => /^magaza_depo_bolumleri_(magaza_)?ad_uq$/.test(tekilIhlali(e) ?? "");

/** Adın numarasını taşıyan ya da adı değişmeden önce taşımış bölüm: "1. bölüm" diye bekleyen okutma onundur */
function numaraninBolumu<T extends { ad: string; eskiNumaralar: number[] | null }>(ad: string, mevcut: readonly T[]): T | undefined {
  const n = bolumNumarasi(ad);
  return n === null ? undefined : mevcut.find((x) => taninanNumaralar([x]).includes(n));
}

export interface BulunanBolum {
  id: number;
  ad: string;
  /** Zaten vardı, şimdi eklendi, arşivden geri alındı */
  durum: "var" | "eklendi" | "geri_alindi";
}

/**
 * Yazılan ada göre bölümü bulur, arşivdeyse geri alır, yoksa ekler: aynı ad kaç kez, kaç telefondan gelirse gelsin tek bölümdür
 * (`bolumAdiKarari`). Arşiv ve benzer ad sorusunu ekran önceden sorar; burada yazılan ad olduğu gibi geçerlidir. Kapı çağıranın;
 * şube, belge ve yer kilitli olmalı. Ad olamayan yazı `UserError`; `barkod`: yazı bir ürünün kodu, yalnız kayıtlı bölümün adıysa geçer.
 * `numarayla` (sayan ve telefonu): adı bulunmayan "4. bölüm" o numarayı taşıyan bölümdür, adı sonradan değişmiş ya da öteki dilde
 * açılmış olsa da
 */
export async function bolumBulYaDaEkle(tx: Tx, kim: { id: number | null; name: string }, subeId: string, yer: Yer, yazilan: string, o: { barkod?: boolean; numarayla?: boolean } = {}): Promise<BulunanBolum> {
  await adKilidi(tx, subeId);
  const t = s.magazaDepoBolumleri;
  const mevcut = (await tx.select({ id: t.id, ad: t.ad, eskiNumaralar: t.eskiNumaralar, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.branchId, subeId), yerde(t.depoId, yer)))).map(({ arsivlendiAt, ...x }) => ({ ...x, arsiv: arsivlendiAt !== null }));
  const k = (o.numarayla && numarasiylaBul(yazilan, mevcut)) || bolumAdiKarari(yazilan, mevcut, { ayri: true, taniyor: () => !!o.barkod });
  if (k.durum === "hata") throw new UserError(BOLUM_ADI_HATASI[k.neden]);
  if (k.durum === "var" || k.durum === "benzer") return { id: k.bolum.id, ad: k.bolum.ad, durum: "var" };
  const yerAd = await yerAdiOku(tx, yer);
  if (k.durum === "arsiv") {
    await arsivdenAl(tx, kim, subeId, yer, yerAd, k.bolum);
    return { id: k.bolum.id, ad: k.bolum.ad, durum: "geri_alindi" };
  }
  if (mevcut.length >= BOLUM_SAYISI_EN_COK) throw new UserError(yer === null ? BOLUM_COK_MAGAZA : BOLUM_COK);
  // Tekil dizine takılan ad işlemi (telefonun okutma paketini) durdurmaz: o adla duran bölüm kullanılır
  const [r] = await tx.insert(t).values({ branchId: subeId, depoId: yer, ad: k.ad, olusturanId: kim.id, guncelleyenId: kim.id }).onConflictDoNothing().returning({ id: t.id, ad: t.ad });
  if (!r) {
    const [duran] = await tx.select({ id: t.id, ad: t.ad }).from(t).where(and(eq(t.branchId, subeId), yerde(t.depoId, yer), isNull(t.arsivlendiAt), sql`lower(${t.ad}) = lower(${k.ad})`));
    if (!duran) throw new UserError(yer === null ? BOLUM_AD_VAR_MAGAZA : BOLUM_AD_VAR);
    return { ...duran, durum: "var" };
  }
  await gecmiseYaz(tx, kim, subeId, bolumIsi(yer, "Depo bölümü eklendi", "Bölüm eklendi"), `${yerAd} › ${r.ad}`);
  return { id: r.id, ad: r.ad, durum: "eklendi" };
}

const yerAdiOku = async (tx: Tx, yer: Yer): Promise<string> => (yer === null ? MAGAZA : (await tx.select({ ad: s.magazaDepolari.ad }).from(s.magazaDepolari).where(eq(s.magazaDepolari.id, yer)))[0].ad);

/** Okutması gelen arşivdeki bölüm yeniden kullanılır (ad kilitli olmalı) */
async function arsivdenAl(tx: Tx, kim: { id: number | null; name: string }, subeId: string, yer: Yer, yerAd: string, bolum: { id: number; ad: string }): Promise<void> {
  const t = s.magazaDepoBolumleri;
  await tx.update(t).set({ arsivlendiAt: null, guncelleyenId: kim.id, updatedAt: new Date() }).where(eq(t.id, bolum.id));
  await gecmiseYaz(tx, kim, subeId, bolumIsi(yer, "Depo bölümü arşivden çıkarıldı", "Bölüm arşivden geri alındı"), `${yerAd} › ${bolum.ad}`);
}

/**
 * Telefonda listeden seçilip okutulan kayıtlı bölümler, kimlikleriyle: adı bu arada değişse de aynı bölümdür, arşivlendiyse geri alınır.
 * Bu yerin olmayan kimlik atlanır. Kapı çağıranın; şube, belge ve yer kilitli olmalı
 */
export async function secilenleriAl(tx: Tx, kim: { id: number | null; name: string }, subeId: string, yer: Yer, ids: readonly number[]): Promise<{ id: number; ad: string }[]> {
  if (!ids.length) return [];
  await adKilidi(tx, subeId);
  const t = s.magazaDepoBolumleri;
  const l = await tx.select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.branchId, subeId), yerde(t.depoId, yer), inArray(t.id, [...new Set(ids)]))).orderBy(t.id);
  for (const x of l) if (x.arsivlendiAt) await arsivdenAl(tx, kim, subeId, yer, await yerAdiOku(tx, yer), x);
  return l.map(({ id, ad }) => ({ id, ad }));
}

/** Tek seferde açılan bölümler: yeni açılanlar ve yerde zaten bu adla ya da numarayla olanlar (yeniden açılmaz, değişmez) */
export interface EklenenBolumler {
  eklenen: KaydedilenBolum[];
  /** `arsiv`: arşivde duruyor */
  var: { ad: string; arsiv: boolean }[];
}

/**
 * Birden çok bölümü tek işlemde açar; hepsi ya da hiçbiri (geçersiz ad ya da 200 sınırı hepsini durdurur). Yerde aynı adla olan
 * bölüm atlanır ve yanıtta yazar: yanıtı gelmeyen istek yeniden gönderilince ikinci kez bölüm açılmaz. Kilitler `bolumKaydet`'inki,
 * tek tek açmaktan daha kısa
 */
export async function bolumleriEkle(kisi: StokKisisi, subeId: string, yer: unknown, girdi: unknown, db: DB = getDb()): Promise<EklenenBolumler> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  const p = bolumleriEkleSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const adlar = adlariTekle(p.data.adlar);
  const t = s.magazaDepoBolumleri;
  try {
    return await db.transaction(async (tx) => {
      await yerSubesiniKilitle(tx, sube.id, yer);
      const depo = await yeriKilitle(tx, sube.id, yer);
      await adKilidi(tx, sube.id);
      if (depo.arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
      const mevcut = await tx.select({ ad: t.ad, eskiNumaralar: t.eskiNumaralar, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.branchId, sube.id), yerde(t.depoId, depo.id)));
      const duran = (ad: string) => mevcut.find((x) => depoAdlariAyni(x.ad, ad)) ?? numaraninBolumu(ad, mevcut);
      const ayni = [...new Set(adlar.flatMap((ad) => duran(ad) ?? []))];
      const yeni = adlar.filter((ad) => !duran(ad));
      if (yeni.some((ad) => kodsuzAd(ad) !== ad)) throw new UserError(BOLUM_AD_BARKOD);
      if (mevcut.length + yeni.length > BOLUM_SAYISI_EN_COK) throw new UserError(yer === null ? BOLUM_COK_MAGAZA : BOLUM_COK);
      const rows = yeni.length
        ? await tx
            .insert(t)
            .values(yeni.map((ad) => ({ branchId: sube.id, depoId: depo.id, ad, olusturanId: kisi.id, guncelleyenId: kisi.id })))
            .returning({ id: t.id, ad: t.ad })
        : [];
      if (rows.length)
        await gecmiseYaz(tx, kisi, sube.id, rows.length === 1 ? bolumIsi(depo.id, "Depo bölümü eklendi", "Bölüm eklendi") : bolumIsi(depo.id, "Depo bölümleri eklendi", "Bölümler eklendi"), `${depo.ad} › ${rows.map((r) => r.ad).join(", ")}`);
      return { eklenen: rows.map((r) => ({ id: r.id, ad: r.ad, arsiv: false })), var: ayni.map((x) => ({ ad: x.ad, arsiv: x.arsivlendiAt !== null })) };
    });
  } catch (e) {
    if (!(e instanceof UserError) && bolumAdiIhlali(e)) throw new UserError(yer === null ? BOLUM_AD_VAR_MAGAZA : BOLUM_AD_VAR);
    throw e;
  }
}

/** Bölümün satırı, yerinin yazım kilidi altında */
async function bolumuKilitle(tx: Tx, subeId: string, yer: unknown, id: unknown) {
  const depo = await yeriKilitle(tx, subeId, yer);
  if (!bolumKimligiMi(id)) throw new UserError(BOLUM_YOK);
  const t = s.magazaDepoBolumleri;
  const [r] = await tx.select().from(t).where(and(eq(t.id, id), eq(t.branchId, subeId), yerde(t.depoId, depo.id))).for("update");
  if (!r) throw new UserError(BOLUM_YOK);
  return { depo, bolum: r };
}

/**
 * Bölümü arşivle: herhangi bir üründe stoğu varsa (`BOLUM_DOLU`) ya da açık bir belge onu varsayılan bölüm olarak, sayılacak bölüm
 * olarak ya da canlı bir okutmada kullanıyorsa (`BOLUM_ACIK_BELGE`) arşivlenmez. Mağaza'da stoğu olan da arşivlenir: oradan
 * bölümler arası taşınmaz, kayıtlı adedi "henüz bir bölümde sayılmadı" olur, stok değişmez
 */
export async function bolumArsivle(kisi: StokKisisi, subeId: string, yer: unknown, id: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  let degisti = false;
  const bolum = await db.transaction(async (tx) => {
    await yerSubesiniKilitle(tx, sube.id, yer);
    const { depo, bolum: r } = await bolumuKilitle(tx, sube.id, yer, id);
    if (r.arsivlendiAt) return { id: r.id, ad: r.ad, arsiv: true };
    const h = s.magazaStokBolumHareketleri;
    const dolu = await tx.select({ urunId: h.urunId, n: sql<number>`sum(${h.miktar})::int` }).from(h).where(eq(h.bolumId, r.id)).groupBy(h.urunId).having(sql`sum(${h.miktar}) <> 0`);
    if (dolu.length && depo.id !== null) throw new UserError(BOLUM_DOLU);
    if (await kullananBelgeVar(tx, sube.id, r.id, inArray(s.magazaStokBelgeleri.durum, [...ACIK_BELGE_DURUMLARI]))) throw new UserError(BOLUM_ACIK_BELGE);
    const an = new Date();
    const islemId = randomUUID();
    const satirlar = dolu.map((x) => ({ branchId: sube.id, bolumId: r.id, urunId: x.urunId, miktar: -x.n, islemId, an }));
    for (let i = 0; i < satirlar.length; i += 1000) await tx.insert(h).values(satirlar.slice(i, i + 1000));
    await tx.update(s.magazaDepoBolumleri).set({ arsivlendiAt: an, guncelleyenId: kisi.id, updatedAt: an }).where(eq(s.magazaDepoBolumleri.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, bolumIsi(depo.id, "Depo bölümü arşivlendi", "Bölüm arşivlendi"), `${depo.ad} › ${r.ad}${dolu.length ? ` (kayıtlı ${dolu.reduce((n, x) => n + x.n, 0)} adet artık hiçbir bölümde değil, stok değişmedi)` : ""}`);
    degisti = true;
    return { id: r.id, ad: r.ad, arsiv: true };
  });
  if (degisti) rafIsaretiniOynat(db, sube.id);
  return bolum;
}

/** Koşula uyan bir belge bölümü varsayılan bölüm olarak, sayılacak bölüm olarak ya da canlı bir okutmada kullanıyor mu */
async function kullananBelgeVar(tx: Tx, subeId: string, bolumId: number, kosul: SQL): Promise<boolean> {
  const b = s.magazaStokBelgeleri;
  const o = s.magazaStokOkutmalari;
  const [r] = await tx
    .select({ id: b.id })
    .from(b)
    .where(
      and(
        eq(b.branchId, subeId),
        kosul,
        sql`(${b.bolumId} = ${bolumId} or ${b.sayimBolumleri}->'bolumler' @> ${JSON.stringify([{ id: bolumId }])}::jsonb or exists (select 1 from ${o} where ${o.belgeId} = ${b.id} and ${o.bolumId} = ${bolumId} and ${o.geriAlinan} is null
          and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)))`,
      ),
    )
    .limit(1);
  return !!r;
}

/**
 * Yazılmayan toplamanın (iptal edildi ya da kapandı) arşivden geri getirdiği bölümler arşive döner; anı ilk arşivlendiği andır, çünkü
 * malı bölümden o gün çıkmıştı. O arada mal konan, başka belgenin kullandığı ya da o arada açılıp süren belgenin telefonda seçmiş
 * olabileceği bölüm kalır. Geri çekilen toplamada çağrılmaz: kasa
 * onu önceden uygulamış olabilir, mal o bölümlere yazılır. Kapı çağıranın; şube ve belge kilitli olmalı
 */
export async function geriGelenleriArsivle(tx: Tx, kim: { id: number | null; name: string }, b: { id: number; branchId: string; depoId: number | null; sayimBolumleri: SayimBolumleri | null }): Promise<void> {
  const gelen = new Map((b.sayimBolumleri?.geriGelen ?? []).map((x) => [x.id, new Date(x.arsiv)]));
  if (!gelen.size) return;
  await yeriKilitle(tx, b.branchId, b.depoId);
  const t = s.magazaDepoBolumleri;
  const h = s.magazaStokBolumHareketleri;
  const belge = s.magazaStokBelgeleri;
  const l = await tx.select({ id: t.id, ad: t.ad }).from(t).where(and(eq(t.branchId, b.branchId), yerde(t.depoId, b.depoId), inArray(t.id, [...gelen.keys()]), isNull(t.arsivlendiAt))).orderBy(t.id).for("update");
  const [acik] = await tx.select({ id: belge.id }).from(belge).where(and(eq(belge.branchId, b.branchId), gt(belge.id, b.id), eq(belge.durum, "taslak"), or(yerde(belge.depoId, b.depoId), and(eq(belge.tur, "transfer"), yerde(belge.hedefDepoId, b.depoId))))).limit(1);
  if (acik) return;
  for (const x of l) {
    const [dolu] = await tx.select({ urunId: h.urunId }).from(h).where(eq(h.bolumId, x.id)).groupBy(h.urunId).having(sql`sum(${h.miktar}) <> 0`).limit(1);
    if (dolu || (await kullananBelgeVar(tx, b.branchId, x.id, sql`${belge.id} <> ${b.id} and (${belge.id} > ${b.id} or ${inArray(belge.durum, [...ACIK_BELGE_DURUMLARI])})`))) continue;
    await tx.update(t).set({ arsivlendiAt: gelen.get(x.id)!, guncelleyenId: kim.id, updatedAt: new Date() }).where(eq(t.id, x.id));
    await gecmiseYaz(tx, kim, b.branchId, bolumIsi(b.depoId, "Depo bölümü arşivlendi", "Bölüm arşivlendi"), `${await yerAdiOku(tx, b.depoId)} › ${x.ad} (Sayım #${b.id} yazılmadı, bölüm yeniden arşivde)`);
  }
}

/** Bölümü arşivden çıkar. Arşivde olmayan bölümde bir şey yapmaz */
export async function bolumGeriAl(kisi: StokKisisi, subeId: string, yer: unknown, id: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  const sube = await yerYazimKapisi(db, kisi, subeId, yer);
  let degisti = false;
  const bolum = await db.transaction(async (tx) => {
    await yerSubesiniKilitle(tx, sube.id, yer);
    const { depo, bolum: r } = await bolumuKilitle(tx, sube.id, yer, id);
    if (!r.arsivlendiAt) return { id: r.id, ad: r.ad, arsiv: false };
    await tx.update(s.magazaDepoBolumleri).set({ arsivlendiAt: null, guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(s.magazaDepoBolumleri.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, bolumIsi(depo.id, "Depo bölümü arşivden çıkarıldı", "Bölüm arşivden geri alındı"), `${depo.ad} › ${r.ad}`);
    degisti = true;
    return { id: r.id, ad: r.ad, arsiv: false };
  });
  if (degisti) rafIsaretiniOynat(db, sube.id);
  return bolum;
}

// ---------------------------------------------------------------- Bölümler arası taşıma

/** Taşıma ekranında seçilebilen depo; arşivdeki depo ve bölüm yalnız defterinde stok kaldıysa */
export interface TasimaDeposu {
  id: number;
  ad: string;
  arsiv: boolean;
  bolumler: { id: number; ad: string; arsiv: boolean }[];
}

export interface BolumdekiUrun {
  id: number;
  ad: string;
  nitelikler: UrunNiteligi[];
  sku: string | null;
  barkod: string | null;
  kategoriYolu: string | null;
  /** Taşınabilecek adet */
  adet: number;
  /** Onaylı belgesi kasayı bekliyor: seçilemez */
  bekliyor?: true;
  /** Yalnız Bölümsüz'de: uygulanmış sayımlarda okutulduğu yerler */
  yerlesim?: UrunYerlesimi;
}

/** Ürünlerin okutulduğu sayım (süzgeçte "24 Aralık · Ayşe · 45 ürün (Sayım #12)") */
export interface SuzgecSayimi {
  id: number;
  /** Uygulandığı an (ISO) */
  an: string;
  /** Sayımı açan */
  kisi: string | null;
}

/** Bir bölümün (ya da Bölümsüz'ün) içindekiler, ürün adına göre */
export interface Bolumdekiler {
  urunler: BolumdekiUrun[];
  /** Bu kişiden ürün gizleyen sayım sürüyor. Kaç ürün gizlendiği, hiç gizlenip gizlenmediği söylenmez: sayana stoğu ele verir */
  gizli: boolean;
  /** Depoda açık sayım var (sayfası eski kalan ekran bunu "taşınmaz" diye okur) */
  sayimda: boolean;
  /** Açık sayım ve taşımaya kapattığı yerler */
  sayim: TasimaSayimi | null;
  /** Bu deponun kasayı bekleyen onaylı belgesi */
  bekleyen: number;
  /** Kasa depo dağılımını bildirdi mi; bildirmediyse taşınmaz */
  dagilim: boolean;
  /** Okunduğu an (ISO); bu listede başlayan seçim taşınırken gönderilir (`okundu`) */
  an: string;
  /** Yalnız Bölümsüz'de ve listedeki bir ürün uygulanmış sayımda okutulduysa: süzgecin rafları ve sayımları */
  yerler?: OkutulanYer[];
  sayimlar?: SuzgecSayimi[];
}

/** Taşıma okumalarının kapısı: `stok.say`, kişinin şubesi, İç depolar açık */
async function tasimaKapisi(db: DB, kisi: StokKisisi, subeId: string, yazim: boolean) {
  kisiKapisi(kisi, "stok.say");
  const sube = await subeKapisi(db, kisi, subeId, yazim);
  if (!hasFeature(sube, "icdepo")) throw new UserError(DEPO_KAPALI);
  return sube;
}

/** Bölümü olan depolar, ada göre (Bölümler arası taşıma'nın seçenekleri ve ona giden bağlantıların koşulu); miktar yok */
export async function tasimaDepolari(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<TasimaDeposu[]> {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  const t = s.magazaDepolari;
  const depolar = await db
    .select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt })
    .from(t)
    .where(eq(t.branchId, sube.id))
    .orderBy(asc(sql`lower(${t.ad})`), asc(t.id));
  const bolumler = await depolarinBolumleri(db, sube.id, depolar.map((d) => d.id));
  if (!bolumler.length) return [];
  const arsivli = bolumler.some((b) => b.arsiv) || depolar.some((d) => d.arsivlendiAt !== null);
  const dolu = new Set(arsivli ? [...(await bolumBakiyeleri(db, sube.id)).values()].flatMap((u) => [...u.values()].flatMap((x) => [...x.keys()])) : []);
  return depolar.flatMap((d) => {
    const icinde = bolumler.filter((b) => b.depoId === d.id && ((!b.arsiv && d.arsivlendiAt === null) || dolu.has(b.id)));
    return icinde.length ? [{ id: d.id, ad: d.ad, arsiv: d.arsivlendiAt !== null, bolumler: icinde.map((b) => ({ id: b.id, ad: b.ad, arsiv: b.arsiv })) }] : [];
  });
}

/**
 * Deponun açık (sayılan, kasada, incelemede ya da onaylanıp kasayı bekleyen) sayımı; şubede en çok bir tane olur. Sayan kişiye deponun
 * tamamı kapalıdır, onaylanan sayım uygulanana kadar da. Taşımada depo kilitlendikten sonra okunur: sayım açan ve sayıma bölüm
 * ekleyen de o satırı kilitler. Belgenin satırı kilitlenmez (kilit sırası belge → depo)
 */
async function depoSayimi(db: Exec, kisi: StokKisisi, subeId: string, depoId: number): Promise<TasimaSayimi | null> {
  const b = s.magazaStokBelgeleri;
  const [r] = await db
    .select({ id: b.id, sb: b.sayimBolumleri })
    .from(b)
    .where(and(eq(b.branchId, subeId), eq(b.tur, "sayim"), eq(b.depoId, depoId), inArray(b.durum, [...ACIK_SAYIM_DURUMLARI])))
    .limit(1);
  return r ? { id: r.id, bolumler: r.sb && beklenenGorur(kisi.role) ? r.sb.bolumler.map((x) => x.id) : null } : null;
}

/**
 * Yerlerden biri (Bölümsüz sayılmaz) `an`dan sonra sayılıp uygulandı mı; "sayılmadı" denen bölüm sayılmaz. An onayla karşılaştırılır:
 * o da listenin anı gibi panelin saatiyle, uygulandığı an kasanınkiyle yazılır. Arada okunan listede sayılan yer zaten kapalıdır
 */
async function sonraSayildi(db: Exec, subeId: string, depoId: number, an: string, yerler: readonly (number | null)[]): Promise<boolean> {
  const b = s.magazaStokBelgeleri;
  const sayimlar = await db
    .select({ sb: b.sayimBolumleri })
    .from(b)
    .where(and(eq(b.branchId, subeId), eq(b.tur, "sayim"), eq(b.depoId, depoId), eq(b.durum, "uygulandi"), isNotNull(b.sayimBolumleri), sql`coalesce(${b.onaylandiAt}, ${b.uygulandiAt}) > ${an}::timestamptz`));
  return sayimlar.some(({ sb }) => hesabaGiren(sb!).some((id) => yerler.includes(id)));
}

/**
 * Deponun onaylanmış ve kasanın henüz uygulamadığı belgeleri ile ürünleri. Bölüm sayımı değil: yalnız kendi bölümlerine yazar, onlara
 * ve Bölümsüz'e taşımayı `depoSayimi` kapatır; ondan sonraki taşıma uygulanırken yeniden yürütülür (bolumUygula)
 */
async function kasayiBekleyenler(db: Exec, subeId: string, depoId: number): Promise<{ belge: number; urunler: Set<number> }> {
  const b = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const rows = await db
    .selectDistinct({ belgeId: b.id, urunId: sr.urunId })
    .from(b)
    .leftJoin(sr, eq(sr.belgeId, b.id))
    .where(and(eq(b.branchId, subeId), eq(b.durum, "onaylandi"), isNull(b.sayimBolumleri), or(eq(b.depoId, depoId), eq(b.hedefDepoId, depoId))));
  return { belge: new Set(rows.map((r) => r.belgeId)).size, urunler: new Set(rows.flatMap((r) => (r.urunId === null ? [] : [r.urunId]))) };
}

/**
 * Kasanın son gerçek özetindeki yer miktarları (ürün, miktar); dağılım bildirilmediyse depoda null, Mağaza'da toplam. `kilit`: taşıma
 * sürerken değişmesin
 */
export async function depoMiktarlari(db: Exec, subeId: string, depoId: Yer, kilit = false): Promise<[number, number][] | null> {
  const o = s.magazaStokOzetleri;
  if (depoId === null) {
    const [oz] = await db.select({ bakiyeler: o.bakiyeler, depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
    return oz ? yerBakiyeleri(bakiyeleriOku(oz.bakiyeler), depoBakiyeleriOku(oz.depoBakiyeleri), null) : null;
  }
  const q = db.select({ depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
  const [oz] = await (kilit ? q.for("share") : q);
  return depoBakiyeleriOku(oz?.depoBakiyeleri)?.flatMap(([d, u, n]) => (d === depoId ? [[u, n] as [number, number]] : [])) ?? null;
}

/** Sayan kişiden adedi gizlenen ürünleri belirleyen açık sayımlar; yetkilide sorgu yok */
const gizleyenSayimlar = (db: Exec, kisi: StokKisisi, subeId: string): Promise<AcikSayimKapsami[]> => (beklenenGorur(kisi.role) ? Promise.resolve([]) : korSayimKapsamlari(subeId, db));

/** Geçmişte ve ret cümlesinde ürünün adı, nitelikleriyle */
export const urunEtiketi = (u: { ad: string; nitelikler: unknown }) => [u.ad, niteliklerOzeti(Array.isArray(u.nitelikler) ? (u.nitelikler as UrunNiteligi[]) : [])].filter(Boolean).join(" ");

/**
 * Bölümsüz'deki ürünlerin (`adet`: ürün → bölümsüz adet) uygulanmış sayımlarda okutulduğu yerler; kural
 * src/lib/perakende/bolum-yerlesim.ts. Yalnız okur, kapısız: ürünler kör sayımdan süzülmüş gelir.
 *
 * Sayılan sayımlar: kasada gerçekten uygulanmış olanlar (devirde gerçek olan deneme sayımı da); iptal, süren, bekleyen ve hâlâ
 * denemede duran değil. Deponun kendi sayımı her zaman; satış alanının sayımı yalnız ürünü ondan sonra uygulanan bir transfer bu
 * depoya getirdiyse. Bölüm sayımı da değil: okuttuğu mal zaten bölümüne yazılmıştır. Reddedilen ya da kasanın uygulamadığı satırın okutması sayılmaz
 */
async function yerlesimleriOku(db: DB, subeId: string, depoId: number, adet: ReadonlyMap<number, number>) {
  const ids = [...adet.keys()];
  const urunler = sql`any(${dizi(ids)}::int[])`;
  const [okutmalar, bilinenler, sozler] = await Promise.all([
    db.execute(sql`
      with b as (
        select b.id, b.depo_id, b.uygulandi_at from magaza_stok_belgeleri b
        where b.branch_id = ${subeId} and b.tur = 'sayim' and b.durum = 'uygulandi' and b.egitim is not true and b.sayim_bolumleri is null and (b.depo_id = ${depoId} or b.depo_id is null)
      ), n as (
        select o.belge_id, o.urun_id, nullif(btrim(o.bolum), '') raf, sum(o.adet) adet, max(o.zaman) zaman
        from b join magaza_stok_okutmalari o on o.belge_id = b.id
        where o.urun_id = ${urunler} and o.geri_alinan is null and not exists (select 1 from magaza_stok_okutmalari g where g.geri_alinan = o.id)
        group by 1, 2, 3
      ), t as (
        select r.urun_id, t.id, t.uygulandi_at from magaza_stok_belgeleri t join magaza_stok_belge_satirlari r on r.belge_id = t.id
        where t.branch_id = ${subeId} and t.tur = 'transfer' and t.depo_id is null and t.hedef_depo_id = ${depoId} and t.durum = 'uygulandi' and t.egitim is not true
          and r.urun_id = ${urunler} and r.uygulanmadi is null and r.sayilan > 0
      )
      select n.belge_id, n.urun_id, n.raf, n.adet::float8 adet, b.depo_id is not null depoda, (extract(epoch from n.zaman) * 1000)::float8 zaman,
        (extract(epoch from case when b.depo_id is null then g.an else b.uygulandi_at end) * 1000)::float8 an
      from n join b on b.id = n.belge_id
        left join lateral (select max(t.uygulandi_at) an from t where b.depo_id is null and t.urun_id = n.urun_id and (t.uygulandi_at, t.id) > (b.uygulandi_at, b.id)) g on true
      where (b.depo_id is not null or g.an is not null)
        and not exists (select 1 from magaza_stok_belge_satirlari r where r.belge_id = n.belge_id and r.urun_id = n.urun_id and (r.karar = 'ret' or r.uygulanmadi is not null))
    `) as unknown as Promise<{ belge_id: number; urun_id: number; raf: string | null; adet: number; depoda: boolean; zaman: number; an: number }[]>,
    // Taşıma ve geri alınması birbirini götürür; belgenin yazdığı satır ürünü her zaman tanıtır
    db.execute(sql`
      select distinct x.urun_id from (
        select h.urun_id from magaza_stok_bolum_hareketleri h join magaza_depo_bolumleri d on d.id = h.bolum_id
        where d.depo_id = ${depoId} and h.urun_id = ${urunler}
        group by h.urun_id, h.bolum_id having count(h.belge_id) > 0 or sum(h.miktar) <> 0
      ) x
    `) as unknown as Promise<{ urun_id: number }[]>,
    rafSozleri(db, subeId, depoId, ids),
  ]);
  if (!okutmalar.length) return null;
  const sonuc = urunYerlesimleri(
    okutmalar.map((r): SayimOkutmasi => ({ belgeId: r.belge_id, urunId: r.urun_id, raf: r.raf, adet: Number(r.adet), depoda: r.depoda, an: Number(r.an), zaman: Number(r.zaman) })),
    {
      adet,
      bilinen: new Set(bilinenler.map((r) => r.urun_id)),
      // Sayımın sözü okutmaların kendisidir; taşımanınki (geri alınmış olabilir) defterden okunur
      konum: new Map([...sozler].flatMap(([id, x]) => (x.kaynak === "sayim" || x.kaynak === "bolum" ? [] : [[id, x.raflar.map((r) => r.ad)] as const]))),
    },
  );
  const b = s.magazaStokBelgeleri;
  const sayimlar = await db
    .select({ id: b.id, an: b.uygulandiAt, kisi: s.users.name })
    .from(b)
    .leftJoin(s.users, eq(s.users.id, b.acanId))
    .where(sql`${b.id} = any(${dizi([...new Set(okutmalar.map((r) => r.belge_id))])}::int[])`)
    .orderBy(sql`${b.uygulandiAt} desc`, sql`${b.id} desc`);
  return { ...sonuc, sayimlar: sayimlar.map((x): SuzgecSayimi => ({ id: x.id, an: x.an!.toISOString(), kisi: x.kisi })) };
}

/**
 * Kaynakta ne var (`stok.say`): bölümün ya da Bölümsüz'ün (`null`) taşınabilecek ürünleri ve adetleri. Kör sayımın bu kişiden
 * gizlediği ürün listede yoktur, sayısı da söylenmez. Bölümsüz'de ürünün uygulanmış sayımlarda okutulduğu yerler de (`yerlesim`)
 */
export async function bolumdekiler(kisi: StokKisisi, subeId: string, depoId: unknown, kaynakBolumId: unknown, db: DB = getDb()): Promise<Bolumdekiler> {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  if (!bolumKimligiMi(depoId)) throw new UserError(DEPO_YOK);
  const [depo] = await db.select({ id: s.magazaDepolari.id }).from(s.magazaDepolari).where(and(eq(s.magazaDepolari.id, depoId), eq(s.magazaDepolari.branchId, sube.id)));
  if (!depo) throw new UserError(DEPO_YOK);
  if (kaynakBolumId !== null) {
    if (!bolumKimligiMi(kaynakBolumId)) throw new UserError(BOLUM_YOK);
    if (!(await depolarinBolumleri(db, sube.id, [depo.id], "tr")).some((b) => b.id === kaynakBolumId)) throw new UserError(BOLUM_YOK);
  }
  const an = new Date().toISOString();
  const [stoklar, miktarlar, bekleyen, sayim, sayimlar] = await Promise.all([
    bolumBakiyeleri(db, sube.id, { depoIds: [depo.id] }),
    depoMiktarlari(db, sube.id, depo.id),
    kasayiBekleyenler(db, sube.id, depo.id),
    depoSayimi(db, kisi, sube.id, depo.id),
    gizleyenSayimlar(db, kisi, sube.id),
  ]);
  const stok = stoklar.get(depo.id) ?? new Map<number, Map<number, number>>();
  const icinde = new Map(
    (kaynakBolumId === null && miktarlar === null ? [] : bolumBakiyesi(depoUrunleri(miktarlar ?? [], stok), stok, kaynakBolumId)).map(([u, q]) => [u, tasinabilir(q)] as const).filter(([, q]) => q > 0),
  );
  const u = s.perakendeUrunler;
  const rows = icinde.size
    ? await db
        .select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler, sku: u.sku, barkod: u.barkod, kategoriYolu: u.kategoriYolu })
        .from(u)
        .where(and(eq(u.branchId, sube.id), sql`${u.id} = any(${dizi([...icinde.keys()])}::int[])`))
        .orderBy(asc(sql`lower(${u.ad})`), asc(u.id))
    : [];
  const gorunen = rows.filter((x) => !stokGizli(false, sayimlar, x));
  const yerlesim = kaynakBolumId === null && !sayim && gorunen.length ? await yerlesimleriOku(db, sube.id, depo.id, new Map(gorunen.map((x) => [x.id, icinde.get(x.id)!]))) : null;
  return {
    urunler: gorunen.map((x) => ({
      ...x,
      nitelikler: Array.isArray(x.nitelikler) ? x.nitelikler : [],
      adet: icinde.get(x.id)!,
      ...(bekleyen.urunler.has(x.id) ? { bekliyor: true as const } : {}),
      ...(yerlesim?.yerlesimler.has(x.id) ? { yerlesim: yerlesim.yerlesimler.get(x.id)! } : {}),
    })),
    gizli: sayimlar.length > 0,
    sayimda: sayim !== null,
    sayim,
    bekleyen: bekleyen.belge,
    dagilim: miktarlar !== null,
    an,
    ...(yerlesim ? { yerler: yerlesim.yerler, sayimlar: yerlesim.sayimlar } : {}),
  };
}

/** Taşıma ekranı bu şubede eşanlamlıları sunucuya sorsun mu (tablo ekrana inmez) */
export const esanlamliAranir = (sube: { locale?: string | null }): boolean => magazaEsanlamlari(sube);

/** Aranan sözcüğe eşanlamlısıyla uyan ürünler (yalnız kimlik; stok okunmaz). En çok bu kadar */
const ARAMA_EN_COK_URUN = 5_000;

/**
 * Taşıma ekranının aramasında eşanlamlılar (`stok.say`): dili Türkçe olmayan mağazada "towel" adı "Havlu" olan ürünü de bulur;
 * kural ve tablo Ürün bul'unki (./urun-arama.ts). Ekran sonucu kendi listesiyle kesiştirir. Türkçe mağazada ve boş aramada boş
 */
export async function esanlamliUrunler(kisi: StokKisisi, subeId: string, arama: unknown, db: DB = getDb()): Promise<number[]> {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  if (typeof arama !== "string" || !magazaEsanlamlari({ locale: await subeDili(db, sube.id) })) return [];
  const u = s.perakendeUrunler;
  const a = adAramasi({ ad: u.ad, nitelikler: u.nitelikler }, arama, true);
  if (!a) return [];
  return (await db.select({ id: u.id }).from(u).where(and(eq(u.branchId, sube.id), a.kosul)).orderBy(asc(u.id)).limit(ARAMA_EN_COK_URUN)).map((x) => x.id);
}

// ---------------------------------------------------------------- Geçmiş taşımalar

/** Yapılmış bir taşıma; adlar bölümün bugünkü adı */
export interface GecmisTasima {
  /** Taşımanın defterdeki son satırı. İsteğin kimliği (`islemId`) verilmez: onunla yinelenen istek kör sayımın gizlediği adedi tahmin ettirir */
  sira: number;
  an: string;
  /** Taşıyan; kaydı yoksa null */
  kisi: string | null;
  /** null: Bölümsüz */
  kaynak: { ad: string; arsiv: boolean } | null;
  hedef: { ad: string; arsiv: boolean } | null;
  /** Bu kişinin görebildiği ürünler ve adetleri */
  urun: number;
  adet: number;
}

/** Bir sayfada en çok taşıma */
export const GECMIS_TASIMA_ADIMI = 20;

/** Taşıma okumalarının deposu: kişinin şubesinin deposu (arşivdeki de) */
async function gecmisDeposu(db: DB, kisi: StokKisisi, subeId: string, depoId: unknown) {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  if (!bolumKimligiMi(depoId)) throw new UserError(DEPO_YOK);
  const [depo] = await db.select({ id: s.magazaDepolari.id }).from(s.magazaDepolari).where(and(eq(s.magazaDepolari.id, depoId), eq(s.magazaDepolari.branchId, sube.id)));
  if (!depo) throw new UserError(DEPO_YOK);
  return { sube, depo };
}

/** Taşımaların ürün satırları: taşıma başına ürün ve taşınan adet, ürünün adıyla */
async function tasimaSatirlari(db: DB, subeId: string, islemler: readonly string[]) {
  const h = s.magazaStokBolumHareketleri;
  const u = s.perakendeUrunler;
  return db
    .select({ islemId: h.islemId, id: u.id, ad: u.ad, nitelikler: u.nitelikler, kategoriYolu: u.kategoriYolu, adet: sql<number>`max(abs(${h.miktar}))::int` })
    .from(h)
    .innerJoin(u, eq(u.id, h.urunId))
    .where(and(eq(h.branchId, subeId), sql`${h.islemId} = any(${`{${islemler.join(",")}}`}::uuid[])`))
    .groupBy(h.islemId, u.id)
    .orderBy(asc(sql`lower(${u.ad})`), asc(u.id));
}

/**
 * Deponun yapılmış taşımaları, en yenisi önce (`stok.say`); geri alma da ayrı bir taşımadır. `once` önceki sayfanın `sonraki`'si.
 * Kör sayımın gizlediği ürün adedi ve ürün sayısına girmez; `gizli` yalnız böyle bir sayımın sürdüğünü söyler
 */
export async function bolumTasimalari(kisi: StokKisisi, subeId: string, depoId: unknown, once: unknown = null, db: DB = getDb()): Promise<{ tasimalar: GecmisTasima[]; gizli: boolean; sonraki: number | null }> {
  const { sube, depo } = await gecmisDeposu(db, kisi, subeId, depoId);
  const sinir = typeof once === "number" && Number.isSafeInteger(once) && once > 0 ? once : null;
  // Bölüm sayımı sürerken yetkili taşıyabilir; `sira` art arda iki taşımanın arasında kaç ürün taşındığını söylerdi
  const sayimdanOnce = beklenenGorur(kisi.role)
    ? sql``
    : sql`and h.an < coalesce((select min(x.acildi_at) from magaza_stok_belgeleri x where x.branch_id = ${sube.id} and x.tur = 'sayim' and x.sayim_bolumleri is not null and x.durum = any(${`{${KOR_SAYIM_DURUMLARI.join(",")}}`}::text[])), 'infinity')`;
  const rows = (await db.execute(sql`
    select g.*, k.ad kaynak_ad, k.arsivlendi_at is not null kaynak_arsiv, v.ad hedef_ad, v.arsivlendi_at is not null hedef_arsiv,
      (select l.user_name from activity_log l where l.branch_id = ${sube.id} and l.at = g.kayit and l.action = 'Bölümler arası taşındı' limit 1) kisi
    from (
      select h.islem_id, max(h.id)::float8 sira, min(h.created_at) kayit, (extract(epoch from min(h.an)) * 1000)::float8 an,
        max(h.bolum_id) filter (where h.miktar < 0) kaynak, max(h.bolum_id) filter (where h.miktar > 0) hedef
      from magaza_stok_bolum_hareketleri h join magaza_depo_bolumleri b on b.id = h.bolum_id
      where h.branch_id = ${sube.id} and b.depo_id = ${depo.id} and h.islem_id is not null ${sayimdanOnce}
      group by h.islem_id ${sinir === null ? sql`` : sql`having max(h.id) < ${sinir}`}
      order by max(h.id) desc limit ${GECMIS_TASIMA_ADIMI + 1}
    ) g left join magaza_depo_bolumleri k on k.id = g.kaynak left join magaza_depo_bolumleri v on v.id = g.hedef
    order by g.sira desc
  `)) as unknown as { islem_id: string; sira: number; an: number; kaynak: number | null; hedef: number | null; kaynak_ad: string | null; kaynak_arsiv: boolean; hedef_ad: string | null; hedef_arsiv: boolean; kisi: string | null }[];
  const sayfa = rows.slice(0, GECMIS_TASIMA_ADIMI);
  const sayimlar = await gizleyenSayimlar(db, kisi, sube.id);
  if (!sayfa.length) return { tasimalar: [], gizli: sayimlar.length > 0, sonraki: null };
  const satirlar = await tasimaSatirlari(db, sube.id, sayfa.map((r) => r.islem_id));
  const toplam = new Map<string, { urun: number; adet: number }>();
  for (const x of satirlar) {
    if (stokGizli(false, sayimlar, x)) continue;
    const t = toplam.get(x.islemId!) ?? { urun: 0, adet: 0 };
    toplam.set(x.islemId!, { urun: t.urun + 1, adet: t.adet + Number(x.adet) });
  }
  return {
    tasimalar: sayfa.map((r) => ({
      sira: Number(r.sira),
      an: new Date(Number(r.an)).toISOString(),
      kisi: r.kisi,
      kaynak: r.kaynak === null ? null : { ad: r.kaynak_ad!, arsiv: r.kaynak_arsiv },
      hedef: r.hedef === null ? null : { ad: r.hedef_ad!, arsiv: r.hedef_arsiv },
      ...(toplam.get(r.islem_id) ?? { urun: 0, adet: 0 }),
    })),
    gizli: sayimlar.length > 0,
    sonraki: rows.length > sayfa.length ? Number(sayfa[sayfa.length - 1].sira) : null,
  };
}

/** Bir taşımanın ürünleri, ada göre (`stok.say`); kör sayımın gizlediği ürün yok. `sira`: `GecmisTasima.sira` */
export async function bolumTasimasininUrunleri(kisi: StokKisisi, subeId: string, sira: unknown, db: DB = getDb()): Promise<{ urunler: { id: number; ad: string; adet: number }[] }> {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  const h = s.magazaStokBolumHareketleri;
  const [satir] = typeof sira === "number" && Number.isSafeInteger(sira) && sira > 0 ? await db.select({ islemId: h.islemId }).from(h).where(and(eq(h.id, sira), eq(h.branchId, sube.id))) : [];
  if (!satir?.islemId) return { urunler: [] };
  const [satirlar, sayimlar] = await Promise.all([tasimaSatirlari(db, sube.id, [satir.islemId]), gizleyenSayimlar(db, kisi, sube.id)]);
  return { urunler: satirlar.filter((x) => !stokGizli(false, sayimlar, x)).map((x) => ({ id: x.id, ad: urunEtiketi(x), adet: Number(x.adet) })) };
}

/** Ürünün bir depodaki bölümleri ve düzeltilecek adet */
export interface UrununBolumleri {
  id: number;
  ad: string;
  bolumler: { id: number; ad: string; adet: number }[];
  /** Bölümlerin toplamı deponun miktarını şu an kaç aşıyor; aşmıyorsa 0, kasa dağılımı bildirmediyse null */
  eksik: number | null;
}

/**
 * Ürünün bu depodaki bölümleri ve o anki eksik adet (Bölümsüz'ü eksiye düşen ürünü doğru bölümden almak için); gizli ya da başka
 * mağazanınsa null. Eksik adet bağlantıdan değil buradan okunur: bağlantı eskimiş, düzeltme yapılmış olabilir
 */
export async function urununBolumleri(kisi: StokKisisi, subeId: string, depoId: number, urunId: unknown, db: DB = getDb()): Promise<UrununBolumleri | null> {
  const sube = await tasimaKapisi(db, kisi, subeId, false);
  if (!bolumKimligiMi(urunId)) return null;
  const u = s.perakendeUrunler;
  const [urun] = await db.select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler, kategoriYolu: u.kategoriYolu }).from(u).where(and(eq(u.id, urunId), eq(u.branchId, sube.id)));
  if (!urun || stokGizli(false, await gizleyenSayimlar(db, kisi, sube.id), urun)) return null;
  const [bolumler, stoklar, miktarlar] = await Promise.all([
    depolarinBolumleri(db, sube.id, [depoId]),
    bolumBakiyeleri(db, sube.id, { depoIds: [depoId], urunIds: [urunId] }),
    depoMiktarlari(db, sube.id, depoId),
  ]);
  const depodaki = stoklar.get(depoId) ?? new Map<number, Map<number, number>>();
  const stok = depodaki.get(urunId);
  const bolumsuz = miktarlar && (bolumBakiyesi(depoUrunleri(miktarlar.filter(([u]) => u === urunId), depodaki), depodaki, null)[0]?.[1] ?? 0);
  const eksik = bolumsuz === null ? null : eksikAdet(bolumsuz);
  return { id: urun.id, ad: urunEtiketi(urun), eksik, bolumler: bolumler.flatMap((b) => ((stok?.get(b.id) ?? 0) > 0 ? [{ id: b.id, ad: b.ad, adet: stok!.get(b.id)! }] : [])) };
}

/**
 * Stoğu aynı deponun bölümleri arasında taşır (`stok.say`): tek kaynak, tek hedef, hepsi ya da hiçbiri. Yalnız bölüm defterine,
 * toplamı değiştirmeyen satırlar yazılır: deponun miktarı, belgeler ve kasa etkilenmez.
 *
 * Sıra: kilitler (şube, depo, ürünün yeri, kasanın gerçek özeti); aynı `islemId` daha önce yazıldıysa listeler karşılaştırılır (aynıysa başarı,
 * değilse `BOLUM_ISLEM_FARKLI`); kaynak, hedef, ürünler, dağılım; açık sayım ve kör sayım (miktardan önce: yanıt sayana adet
 * söylemez); kasayı bekleyen belge; düzeltmede o anki eksik; yeten miktar. Arşivdeki depodan yalnız Bölümsüz'e taşınır (fazla görüneni düzeltmek)
 */
export async function bolumTasi(kisi: StokKisisi, subeId: string, girdi: unknown, db: DB = getDb()): Promise<{ urun: number; adet: number; tekrar: boolean }> {
  const sube = await tasimaKapisi(db, kisi, subeId, true);
  const p = bolumTasiSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const g = p.data;
  const sonuc = { urun: g.satirlar.length, adet: tasimaToplami(g.satirlar) };
  const h = s.magazaStokBolumHareketleri;
  return db.transaction(async (tx) => {
    await subeyiKilitle(tx, sube.id);
    const depo = await depoKilitle(tx, sube.id, g.depoId);
    // Özetten önce: uygulanan belge de önce ürünün yerini yazar, sonra özeti (öbür sırada iki depo birbirini kilitlerdi)
    await rafKilidi(tx, sube.id);
    const miktarlar = await depoMiktarlari(tx, sube.id, depo.id, true);
    const an = new Date();
    const hareketler = tasimaHareketleri(g, an);
    const kayitli = await tx.select({ bolumId: h.bolumId, urunId: h.urunId, miktar: h.miktar }).from(h).where(eq(h.islemId, g.islemId));
    if (kayitli.length) {
      if (hareketlerAyni(kayitli, hareketler)) return { ...sonuc, tekrar: true };
      throw new UserError(BOLUM_ISLEM_FARKLI);
    }

    if (g.kaynakBolumId === g.hedefBolumId) throw new UserError(BOLUM_AYNI);
    const bolumler = await depolarinBolumleri(tx, sube.id, [depo.id], "tr");
    const bul = (id: number | null) => {
      if (id === null) return null;
      const b = bolumler.find((x) => x.id === id);
      if (!b) throw new UserError(BOLUM_YOK);
      return b;
    };
    const kaynak = bul(g.kaynakBolumId);
    const hedef = bul(g.hedefBolumId);
    if (hedef?.arsiv) throw new UserError(BOLUM_ARSIVDE);
    if (hedef && depo.arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
    const u = s.perakendeUrunler;
    const ids = g.satirlar.map((x) => x.urunId);
    const urunler = new Map(
      (await tx.select({ id: u.id, ad: u.ad, nitelikler: u.nitelikler, kategoriYolu: u.kategoriYolu }).from(u).where(and(eq(u.branchId, sube.id), sql`${u.id} = any(${dizi(ids)}::int[])`))).map((x) => [x.id, x]),
    );
    if (urunler.size !== ids.length) throw new UserError(magazaHata.tr.katalog.urunYok);
    if (miktarlar === null) throw new UserError(BOLUM_DAGILIM_YOK);

    const sayim = await depoSayimi(tx, kisi, sube.id, depo.id);
    if (yerSayimda(sayim, g.kaynakBolumId) || yerSayimda(sayim, g.hedefBolumId)) throw new UserError(sayim!.bolumler ? BOLUM_SAYIMDA_BOLUM : BOLUM_SAYIMDA);
    // Yalnız eksiği kapatan düzeltme sayımdan sonra da geçer: eksik aşağıda o anki stoktan denetlenir
    if (g.okundu && !yalnizDuzeltme(g) && (await sonraSayildi(tx, sube.id, depo.id, g.okundu, [g.kaynakBolumId, g.hedefBolumId]))) throw new UserError(BOLUM_SAYILDI);
    const sayimlar = await gizleyenSayimlar(tx, kisi, sube.id);
    if (ids.some((id) => stokGizli(false, sayimlar, urunler.get(id)!))) throw new UserError(BOLUM_SAYIMDA);

    const bekleyen = (await kasayiBekleyenler(tx, sube.id, depo.id)).urunler;
    const bekleyenUrun = ids.find((id) => bekleyen.has(id));
    if (bekleyenUrun !== undefined) throw new UserError(bolumKasaBekliyor(urunEtiketi(urunler.get(bekleyenUrun)!)));

    const stok = (await bolumBakiyeleri(tx, sube.id, { depoIds: [depo.id], urunIds: ids })).get(depo.id) ?? new Map<number, Map<number, number>>();
    const depodaki = depoUrunleri(miktarlar, stok);
    if (g.duzeltme) {
      const { urunId, adet } = g.duzeltme;
      const eksik = eksikAdet(bolumBakiyesi(depodaki.filter(([u]) => u === urunId), stok, null)[0]?.[1] ?? 0);
      const etiket = urunEtiketi(urunler.get(urunId)!);
      if (adet > eksik) throw new UserError(eksik ? bolumDuzeltmeAz(etiket, eksik) : bolumDuzeltmeBitti(etiket));
    }
    const burada = new Map(bolumBakiyesi(depodaki, stok, g.kaynakBolumId));
    for (const { urunId, adet } of g.satirlar) {
      const n = tasinabilir(burada.get(urunId) ?? 0);
      if (adet > n) throw new UserError(bolumYetmiyor(urunEtiketi(urunler.get(urunId)!), n));
    }

    const satirlar = hareketler.map((x) => ({ branchId: sube.id, islemId: g.islemId, ...x }));
    for (let i = 0; i < satirlar.length; i += 1000) await tx.insert(h).values(satirlar.slice(i, i + 1000));
    await gecmiseYaz(tx, kisi, sube.id, "Bölümler arası taşındı", `${depo.ad}: ${kaynak?.ad ?? "Bölümsüz"} → ${hedef?.ad ?? "Bölümsüz"}, ${sonuc.urun} ürün, ${sonuc.adet} adet`);
    // Taşıma ürünün yerini de söyler: kaldığı adlı bölümler (Bölümsüz ve arşivdeki bölüm yazılmaz, hiçbiri yoksa yeri bilinmiyor)
    const adlar = new Map(bolumler.filter((x) => !x.arsiv).map((x) => [x.id, x.ad]));
    const kaldigi = new Map(ids.map((id) => [id, new Map(stok.get(id))]));
    for (const { urunId, bolumId, miktar } of hareketler) kaldigi.get(urunId)!.set(bolumId, (kaldigi.get(urunId)!.get(bolumId) ?? 0) + miktar);
    const sozler = sayim ? await rafSozleri(tx, sube.id, depo.id, ids) : null;
    // On bölümden çoksa taşındığı bölüm hep yazılır
    const yerler = [...kaldigi].map(([urunId, l]) => ({
      urunId,
      depoId: depo.id,
      raflar: sozler
        ? sayimdaTasimaSozu(sozler.get(urunId)?.raflar ?? [], [kaynak!, hedef!].map((x) => ({ ad: x.ad, dolu: !x.arsiv && (l.get(x.id) ?? 0) > 0 })))
        : raflariSinirla([...l].flatMap(([id, n]) => (n > 0 && adlar.has(id) ? [{ ad: adlar.get(id)!, an: Number(id === g.hedefBolumId) }] : []))).raflar,
      an,
    }));
    await raflariYaz(tx, kisi, sube.id, yerler, "bolum");
    return { ...sonuc, tekrar: false };
  });
}

// ---------------------------------------------------------------- Uygulanan belge

/** Kasanın "uygulandı" bildiriminin bölümlere gereken kısmı */
export interface UygulananBelge {
  uygulanan: readonly (readonly [number, number])[];
  uygulanmayan: readonly (readonly [number, string])[];
  depoBakiyeleri?: readonly (readonly [number, number, number])[];
}

/** Denemenin devrinde ayrılan belge: yalnız bu yerlerin bölümlerine; `oncekiler` belgeden önce uygulanan belgeler */
interface DevirAyrimi {
  yerler: ReadonlySet<Yer>;
  oncekiler: readonly number[];
}

/** Ürünlerin bölümlerdeki stoğu (Mağaza'da son sayımda bulunan): şimdi, verilen anda (`an` ≤ t) ve sonraki hareketlerine göre o an en az kaç adet olduğu */
export async function bolumStoklari(tx: Exec, bolumIds: readonly number[], anlar: ReadonlyMap<number, Date>): Promise<BolumStogu[]> {
  if (!anlar.size) return [];
  const h = s.magazaStokBolumHareketleri;
  const urunler = [...anlar.keys()];
  const rows = await tx
    .select({ bolumId: h.bolumId, urunId: h.urunId, simdi: sql<string>`sum(${h.miktar})`, oAn: sql<string>`coalesce(sum(${h.miktar}) filter (where ${h.an} <= x.t), 0)`, sonra: sql<number[] | null>`array_agg(${h.miktar} order by ${h.an}, ${h.id}) filter (where ${h.an} > x.t)` })
    .from(h)
    .innerJoin(sql`unnest(${dizi(urunler)}::int[], ${anDizisi(urunler, anlar)}::timestamptz[]) as x(urun_id, t)`, sql`x.urun_id = ${h.urunId}`)
    .where(sql`${h.bolumId} = any(${dizi(bolumIds)}::int[])`)
    .groupBy(h.bolumId, h.urunId);
  return rows.map((r) => ({ bolumId: r.bolumId, urunId: r.urunId, simdi: Number(r.simdi), oAn: Number(r.oAn), kalan: bitisteKalan(r.sonra ?? []) }));
}

/** Sayılan ürünün anı: satırın ilk okutması; sonraki hareketler korunur (onaydaki "sıfırlanacak" uyarısı da bununla hesaplar) */
export function sayilanAni(b: Pick<Belge, "bittiAt" | "onaylandiAt">, ilkOkutma: Date | null, simdi = new Date()): Date {
  return ilkOkutma ?? b.bittiAt ?? b.onaylandiAt ?? simdi;
}

/**
 * Ürünlerin sayım anından (t) sonra depodan çıkıp bölümlerinden düşemeyen adedi: uygulandığı bildirilmiş çıkış ve transferlerin
 * adedi eksi bölüm defterindeki düşüşleri. Belge t'den sonra onaylandıysa da t'den sonradır (kasanın saati geri kalabilir).
 * `oncekiler` verilirse yalnız o belgeler: devirde sayımdan sonra uygulanan çıkışlar da kayıtlıdır, kendi adetlerini kendileri düşer.
 * Mağaza'da çıkış hiçbir zaman bölümden düşmez
 */
async function dusemeyenCikislar(tx: Exec, b: Belge, bolumIds: readonly number[], anlar: ReadonlyMap<number, Date>, oncekiler?: readonly number[]): Promise<Map<number, number>> {
  if (!anlar.size || b.depoId === null) return new Map();
  const c = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const h = s.magazaStokBolumHareketleri;
  const urunler = [...anlar.keys()];
  const dusen = sql`coalesce((select sum(${h.miktar}) from ${h} where ${h.belgeId} = ${c.id} and ${h.urunId} = ${sr.urunId} and ${h.bolumId} = any(${dizi(bolumIds)}::int[])), 0)`;
  const rows = await tx
    .select({ urunId: sr.urunId, n: sql<string>`sum(${sr.sayilan} + ${dusen})` })
    .from(c)
    .innerJoin(sr, eq(sr.belgeId, c.id))
    .innerJoin(sql`unnest(${dizi(urunler)}::int[], ${anDizisi(urunler, anlar)}::timestamptz[]) as x(urun_id, t)`, sql`x.urun_id = ${sr.urunId}`)
    .where(
      and(
        eq(c.branchId, b.branchId),
        eq(c.depoId, b.depoId),
        inArray(c.tur, ["cikis", "transfer"]),
        eq(c.durum, "uygulandi"),
        eq(c.egitim, false),
        isNull(sr.uygulanmadi),
        sql`greatest(${c.uygulandiAt}, ${c.onaylandiAt}) >= x.t`,
        oncekiler ? sql`${c.id} = any(${dizi(oncekiler)}::int[])` : undefined,
      ),
    )
    .groupBy(sr.urunId);
  return new Map(rows.map((r) => [r.urunId, Number(r.n)]));
}

/** (ürün, belge) çiftlerinin bölüm defterindeki satırları */
async function belgelerinBolumleri(tx: Exec, bolumIds: readonly number[], l: readonly (readonly [urunId: number, belge: number])[]) {
  const h = s.magazaStokBolumHareketleri;
  return tx
    .select({ bolumId: h.bolumId, urunId: h.urunId, miktar: h.miktar, an: h.an })
    .from(h)
    .innerJoin(sql`unnest(${dizi(l.map((x) => x[0]))}::int[], ${dizi(l.map((x) => x[1]))}::int[]) as x(urun_id, belge_id)`, sql`x.urun_id = ${h.urunId} and x.belge_id = ${h.belgeId}`)
    .where(sql`${h.bolumId} = any(${dizi(bolumIds)}::int[])`);
}

/** Sayımın bölümlere etkisi: sayılan satırlar ve "sıfırla" kararıyla sayılmayan ürünler (docs/MAGAZA-STOK.md › Depo bölümleri) */
async function sayimHareketleri(tx: Tx, b: Belge, g: UygulananBelge, bolumIds: readonly number[], bakiye: ReadonlyMap<number, number>, okutmalar: readonly BolumOkutmasi[], simdi: Date, oncekiler?: readonly number[]): Promise<BolumHareketi[]> {
  const sr = s.magazaStokBelgeSatirlari;
  const satirlar = await tx
    .select({ urunId: sr.urunId, sayilan: sr.sayilan, ilkOkutma: sr.ilkOkutma, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, uygulanmadi: sr.uygulanmadi, beklenen: sr.beklenen, fark: sr.fark, belgeler: sql<BelgeYaniti[] | null>`${sr.bolumHesabi}->'belgeler'` })
    .from(sr)
    .where(eq(sr.belgeId, b.id));
  const uygulanan = new Set(g.uygulanan.map(([id]) => id));
  const uygulanmayan = new Set(g.uygulanmayan.map(([id]) => id));
  const disarida = (r: (typeof satirlar)[number]) => r.kasadaYok || r.karar === "ret" || r.uygulanmadi !== null || uygulanmayan.has(r.urunId);
  const bitti = b.bittiAt ?? b.onaylandiAt ?? simdi;
  const sayilan = satirlar.filter((r) => !r.sayilmadi && !disarida(r) && uygulanan.has(r.urunId)).map((r) => ({ urunId: r.urunId, adet: r.sayilan, t: sayilanAni(b, r.ilkOkutma, simdi) }));
  let sifirlanan: { urunId: number; t: Date; kalan: number }[] = [];
  if ((b.sayilmayanlar as SayilmayanlarKarari | null) === "sifirla") {
    // Kapsamda olup sayılmayan ve bölümlerde kaydı olan her ürün; sayılan, reddedilen ve uygulanmayan satır girmez
    const dokunulmaz = new Set([...satirlar.filter((r) => !r.sayilmadi || disarida(r)).map((r) => r.urunId), ...uygulanmayan]);
    const kapsam = b.kapsam === "bolum" ? new Set(b.kapsamUrunler ?? []) : null;
    const h = s.magazaStokBolumHareketleri;
    const kayitli = await tx.selectDistinct({ urunId: h.urunId }).from(h).where(sql`${h.bolumId} = any(${dizi(bolumIds)}::int[])`);
    const kalan = new Map(satirlar.map((r) => [r.urunId, r.beklenen === null || r.fark === null ? 0 : Math.max(0, r.beklenen + r.fark)]));
    sifirlanan = kayitli.filter((r) => !dokunulmaz.has(r.urunId) && (!kapsam || kapsam.has(r.urunId))).map((r) => ({ urunId: r.urunId, t: bitti, kalan: kalan.get(r.urunId) ?? 0 }));
  }
  const anlar = new Map([...sifirlanan, ...sayilan].map((x) => [x.urunId, x.t]));
  const stok = await bolumStoklari(tx, bolumIds, anlar);
  // Malı sayımdan önce yer değiştirmiş denen belge: bölümlerin sayım anındaki stoğu o belgenin sonrasıdır
  const oncekiBelgeler = satirlar.flatMap((r) => (anlar.has(r.urunId) ? (r.belgeler ?? []).filter(sayimdanOnce).map(([belge]) => [r.urunId, belge] as const) : []));
  for (const x of oncekiBelgeler.length ? await belgelerinBolumleri(tx, bolumIds, oncekiBelgeler) : []) {
    const y = stok.find((z) => z.bolumId === x.bolumId && z.urunId === x.urunId);
    if (y && x.an > anlar.get(x.urunId)!) y.oAn = (y.oAn ?? 0) + x.miktar;
  }
  const dusemeyen = await dusemeyenCikislar(tx, b, bolumIds, anlar, oncekiler);
  return belgeBolumHareketleri({ yon: "sayim", sayilan, sifirlanan, okutmalar, stok, bakiye, dusemeyen });
}

/** Belgenin bölümlerine dokunabildiği yerler: sayımda sayılan yer (Mağaza da), öbürlerinde yalnız depoları, kimlik sırasıyla */
const belgeYerleri = (b: Pick<Belge, "tur" | "depoId" | "hedefDepoId">): Yer[] =>
  b.tur === "sayim" ? [b.depoId] : [...new Set([b.depoId, b.hedefDepoId].filter((x): x is number => x !== null))].sort((x, y) => x - y);

/**
 * Kasanın uyguladığı belgeyi yerlerinin bölümlerine yazar (`bolumlereAyir`'ın kayıt noktasında): yerler kimlik sırasıyla kilitlenir,
 * bölümü olmayan yerde bir şey yapılmaz. Yalnız belgenin kendi satırlarında olup kasanın uyguladığı ürünler; bildirimin tanınmayan
 * kimliği hiçbir satır yazmaz. Bölüm sayımında ürünlerin sayımdan sonraki yerlerini döner (çağıran kendi kayıt noktasında yazar)
 */
async function belgeBolumleriniIsle(tx: Tx, b: Belge, g: UygulananBelge, devir?: DevirAyrimi): Promise<readonly RafSatiri[]> {
  const yerleri = belgeYerleri(b).filter((x) => !devir || devir.yerler.has(x));
  const d = s.magazaDepolari;
  for (const id of yerleri) {
    if (id === null) await magazaKilidi(tx, b.branchId);
    else await tx.select({ id: d.id }).from(d).where(and(eq(d.id, id), eq(d.branchId, b.branchId))).for("update");
  }
  const t = s.magazaDepoBolumleri;
  const bolumler = await tx.select({ id: t.id, depoId: t.depoId }).from(t).where(and(eq(t.branchId, b.branchId), yerlerde(t.depoId, yerleri)));
  if (!bolumler.length) return [];
  const bolumlerOf = (depoId: Yer) => bolumler.filter((x) => x.depoId === depoId).map((x) => x.id);
  // Devirden önceki onayına dönen sayımda, onaydan sonra gelen okutma belgede durur ama satırlarında yoktur (stok-devir.ts)
  const okutmalar = await belgeBolumOkutmalari(tx, b.id, devir && b.tur === "sayim" ? b.onaylandiAt : null);
  const simdi = new Date();
  const an = b.onaylandiAt ?? simdi;
  const hareketler: BolumHareketi[] = [];
  /** Kasanın bu depo için bildirdiği yeni miktarlar (Mağaza'nınki bildirilmez) */
  const bakiyeOf = (depoId: Yer) => new Map((g.depoBakiyeleri ?? []).filter(([x]) => x === depoId).map(([, u, q]) => [u, q]));

  let yerler: readonly RafSatiri[] = [];
  if (b.sayimBolumleri) {
    const r = await bolumSayimiHareketleri(tx, b, g);
    hareketler.push(...r.hareketler);
    yerler = r.yerler;
  } else if (b.tur === "sayim") {
    hareketler.push(...(await sayimHareketleri(tx, b, g, bolumlerOf(b.depoId), bakiyeOf(b.depoId), okutmalar, simdi, devir?.oncekiler)));
  } else {
    const sr = s.magazaStokBelgeSatirlari;
    const satirlar = new Set((await tx.select({ urunId: sr.urunId }).from(sr).where(eq(sr.belgeId, b.id))).map((r) => r.urunId));
    const uygulanmayan = new Set(g.uygulanmayan.map(([id]) => id));
    const urunler = [...new Set(g.uygulanan.map(([id]) => id))].filter((id) => satirlar.has(id) && !uygulanmayan.has(id));
    const giris = b.tur === "mal_kabul" ? b.depoId : b.tur === "transfer" ? b.hedefDepoId : null;
    const cikis = b.tur === "mal_kabul" ? null : b.depoId;
    if (giris !== null && bolumlerOf(giris).length) hareketler.push(...belgeBolumHareketleri({ yon: "giris", an, urunler, okutmalar }));
    if (cikis !== null && bolumlerOf(cikis).length) {
      hareketler.push(
        ...belgeBolumHareketleri({
          yon: "cikis",
          an,
          urunler,
          // Okutmanın bölümü hedef deponunsa kaynaktan bölümü söylenmeden alınmıştır
          okutmalar: okutmaDeposu(b) === cikis ? okutmalar : okutmalar.map((o) => ({ ...o, bolumId: null })),
          stok: await bolumStoklari(tx, bolumlerOf(cikis), new Map(urunler.map((u) => [u, simdi]))),
          bakiye: bakiyeOf(cikis),
        }),
      );
    }
  }
  const satirlar = hareketler.map((x) => ({ branchId: b.branchId, belgeId: b.id, ...x }));
  for (let i = 0; i < satirlar.length; i += 1000) await tx.insert(s.magazaStokBolumHareketleri).values(satirlar.slice(i, i + 1000));
  return yerler;
}

/**
 * Uygulanan belgenin bölümlere yazımı, kendi kayıt noktasında (savepoint): hata yalnız bölümleri geri alır; belgenin durumu ve
 * yerin toplamı her durumda yazılır. Yazılamayan belgenin stoğu Bölümsüz'de görünür, işlem geçmişine satır düşer. Mağaza'nın mal
 * belgelerinde sorgu yok. `devir` yalnız denemenin devrinde (`devriBolumlereAyir`)
 */
export async function bolumlereAyir(tx: Tx, kim: { id: number | null; name: string }, b: Belge, g: UygulananBelge, devir?: DevirAyrimi): Promise<void> {
  if (!belgeYerleri(b).length) return;
  let yerler: readonly RafSatiri[] = [];
  try {
    yerler = await tx.transaction((ic) => belgeBolumleriniIsle(ic, b, g, devir));
  } catch (e) {
    console.error(`[stok belgesi] belge ${b.id} bölümlere ayrılamadı:`, gunlukHatasi(e));
    await gecmiseYaz(tx, kim, b.branchId, "Belge bölümlere ayrılamadı", b.depoId === null && b.tur === "sayim" ? `${belgeEtiketi(b)}: Mağaza'nın toplamı doğru; bölümlerin sayımı yazılamadı, bölümleri yeniden sayın` : `${belgeEtiketi(b)}: deponun toplamı doğru; belgenin stoğu "Bölümsüz"de görünür`);
  }
  await bolumSayimininYerleri(tx, kim, b, yerler);
}

// ---------------------------------------------------------------- Denemenin devri

/** Devirde gerçek olan ya da bu devirde gerçek olmuşken farkı düzeltilen belge */
export type DevirBelgesi = Pick<Belge, "id" | "tur" | "depoId" | "hedefDepoId">;

/**
 * Denemenin devrinde (`gecis`; docs/MAGAZA-STOK.md › Depo bölümleri) gerçek olan depo belgeleri ve Mağaza'nın sayımları bölümlere ayrılır: canlı
 * girilselerdi nasıl ayrılacaklarsa öyle, uygulama sırasıyla (an, eşitse kimlik). Kasa bu mesajda depo miktarı bildirmez: her
 * belgeden sonraki miktar, kasanın o depoda uyguladığı gerçek belgelerin yürüyen toplamıdır (satış depoya dokunmaz).
 *
 * Bölünmüş mesajın parçaları hangi sırada gelirse gelsin sonuç aynıdır: sırada önce duran belge sonra gelirse, aynı devrin (aynı
 * an, aynı kasa) ondan sonraki belgeleri yeniden ayrılır. Devrin dışından dokunulmuş depoda (`disaridanDokunulan`) hiçbir belge
 * ayrılmaz, yazılmış olan değişmez; mal "Bölümsüz"de kalır, işlem geçmişine depo başına devirde bir satır düşer.
 *
 * Belgeler yazılmış, şube kilitli olmalı. Hata devri geri almaz (kendi kayıt noktasında). Bölümü olabilen belge yoksa sorgu yok
 */
export async function devriBolumlereAyir(tx: Tx, kim: { id: number | null; name: string }, subeId: string, devir: { kasa: string; an: Date }, degisen: readonly DevirBelgesi[]): Promise<void> {
  if (!degisen.some((b) => belgeYerleri(b).length)) return;
  try {
    await tx.transaction((ic) => devriIsle(ic, kim, subeId, devir, degisen));
  } catch (e) {
    console.error("[stok belgesi] devrin belgeleri bölümlere ayrılamadı:", gunlukHatasi(e));
    await gecmiseYaz(tx, kim, subeId, "Belge bölümlere ayrılamadı", `Denemede girilen belgeler: depoların toplamı doğru; belgelerin stoğu "Bölümsüz"de görünür`);
  }
}

/**
 * Devrin dışından dokunulmuş yerler: bölümlerinde başka belgenin ya da taşımanın satırı var, ya da devrin o depodaki ilk
 * belgesinden sonra başka bir gerçek belge oradan mal almış ya da orayı saymış. İkincisi bölümler henüz boşken satır yazmaz, oysa
 * canlıda bölümleri değiştirirdi (Mağaza'da yalnız sayım değiştirir). Bölümsüz giren mal ve devrin ilk belgesinden önceki belge bölümlere dokunmaz. Devrin belgeleri yazılmış olmalı.
 *
 * Kasanın hâlâ denemede duran uygulanmış belgesi de devrin belgesi sayılır: mesajın sonraki parçasıyla gelebilir, depo ilk parçada
 * kapanmazsa sonuç parçaların sırasına bağlı kalırdı. Hiç devralınmayacaksa da depo ayrılmaz: panel ikisini ayırt edemez
 */
async function disaridanDokunulan(tx: Tx, subeId: string, devir: { kasa: string; an: Date }, yerler: readonly Yer[]): Promise<Set<Yer>> {
  const t = s.magazaDepoBolumleri;
  const h = s.magazaStokBolumHareketleri;
  const c = s.magazaStokBelgeleri;
  const an = devir.an.toISOString();
  const devirDisi = or(sql`${c.gercekOlduAt} is distinct from ${an}::timestamptz`, sql`${c.kasaKimligi} is distinct from ${devir.kasa}`);
  const yazilan = await tx
    .selectDistinct({ depoId: t.depoId })
    .from(h)
    .innerJoin(t, eq(t.id, h.bolumId))
    .leftJoin(c, eq(c.id, h.belgeId))
    .where(and(eq(t.branchId, subeId), yerlerde(t.depoId, yerler), devirDisi));
  const alinan = await tx
    .selectDistinct({ depoId: c.depoId })
    .from(c)
    .where(
      and(
        eq(c.branchId, subeId),
        yerlerde(c.depoId, yerler),
        inArray(c.tur, ["cikis", "transfer", "sayim"]),
        or(isNotNull(c.depoId), eq(c.tur, "sayim")),
        eq(c.durum, "uygulandi"),
        eq(c.egitim, false),
        devirDisi,
        sql`exists (select 1 from ${c} d where d.branch_id = ${subeId} and d.durum = 'uygulandi'
          and ((d.gercek_oldu_at = ${an}::timestamptz and d.kasa_kimligi = ${devir.kasa}) or (d.egitim and coalesce(d.kasa_kimligi, ${devir.kasa}) = ${devir.kasa}))
          and (d.depo_id = ${c.depoId} or d.hedef_depo_id = ${c.depoId} or (${c.depoId} is null and d.depo_id is null and d.tur = 'sayim')) and (d.uygulandi_at, d.id) < (${c.uygulandiAt}, ${c.id}))`,
      ),
    );
  return new Set([...yazilan, ...alinan].map((x) => x.depoId));
}

async function devriIsle(tx: Tx, kim: { id: number | null; name: string }, subeId: string, devir: { kasa: string; an: Date }, degisen: readonly DevirBelgesi[]): Promise<void> {
  const d = s.magazaDepolari;
  const h = s.magazaStokBolumHareketleri;
  const c = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const dokunulan = [...new Set(degisen.flatMap(belgeYerleri))];
  const depolar: { id: Yer; ad: string }[] = await tx
    .select({ id: d.id, ad: d.ad })
    .from(d)
    .where(and(eq(d.branchId, subeId), inArray(d.id, dokunulan.filter((x) => x !== null))))
    .orderBy(asc(d.id))
    .for("update");
  if (dokunulan.includes(null)) {
    await magazaKilidi(tx, subeId);
    depolar.push({ id: null, ad: MAGAZA });
  }
  const bolumler = new Map<Yer, number[]>();
  for (const x of await depolarinBolumleri(tx, subeId, depolar.map((x) => x.id), "tr")) bolumler.set(x.depoId, [...(bolumler.get(x.depoId) ?? []), x.id]);
  if (!bolumler.size) return;

  const disaridan = await disaridanDokunulan(tx, subeId, devir, [...bolumler.keys()]);
  for (const { id, ad } of depolar) if (disaridan.has(id) && bolumler.delete(id)) await ayrilmadiYaz(tx, kim, subeId, { id, ad }, devir.an);
  if (!bolumler.size) return;

  const acik = dizi([...bolumler.keys()].filter((x) => x !== null));
  const belgeler = await tx
    .select()
    .from(c)
    .where(and(eq(c.branchId, subeId), eq(c.durum, "uygulandi"), eq(c.egitim, false), eq(c.kasaKimligi, devir.kasa), sql`(${c.depoId} = any(${acik}::int[]) or ${c.hedefDepoId} = any(${acik}::int[])${bolumler.has(null) ? sql` or (${c.depoId} is null and ${c.tur} = 'sayim')` : sql``})`))
    .orderBy(asc(c.uygulandiAt), asc(c.id));
  const satirlar = new Map<number, UygulananSatir[]>();
  for (const { belgeId, ...r } of await tx
    .select({ belgeId: sr.belgeId, urunId: sr.urunId, sayilan: sr.sayilan, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, uygulanmadi: sr.uygulanmadi, fark: sr.fark })
    .from(sr)
    .where(sql`${sr.belgeId} = any(${dizi(belgeler.map((b) => b.id))}::int[])`)) {
    const l = satirlar.get(belgeId);
    if (l) l.push(r);
    else satirlar.set(belgeId, [r]);
  }

  // Depoda ilk değişen belgeden önce ayrılmış olanlar yerinde kalır; ondan sonrakiler yeniden ayrılır
  const degisenler = new Set(degisen.map((b) => b.id));
  const bas = new Map<Yer, number>();
  for (const [i, b] of belgeler.entries()) if (degisenler.has(b.id)) for (const x of belgeYerleri(b)) if (bolumler.has(x) && !bas.has(x)) bas.set(x, i);
  const ayrilacak = belgeler.map((b, i) => (b.gercekOlduAt?.getTime() === devir.an.getTime() ? belgeYerleri(b).filter((x) => i >= (bas.get(x) ?? Infinity)) : []));
  for (const x of bas.keys()) {
    const ids = belgeler.filter((_, i) => ayrilacak[i].includes(x)).map((b) => b.id);
    await tx.delete(h).where(and(inArray(h.bolumId, bolumler.get(x)!), sql`${h.belgeId} = any(${dizi(ids)}::int[])`));
  }

  const miktar = new Map<string, number>();
  const isle = (depoId: number | null, urunId: number, n: number) => {
    if (depoId !== null) miktar.set(`${depoId}:${urunId}`, (miktar.get(`${depoId}:${urunId}`) ?? 0) + n);
  };
  for (const [i, b] of belgeler.entries()) {
    const uygulanan = uygulananDegisimler(b, satirlar.get(b.id) ?? []);
    for (const [urunId, n] of uygulanan) {
      isle(b.depoId, urunId, n);
      if (b.tur === "transfer") isle(b.hedefDepoId, urunId, -n);
    }
    if (!ayrilacak[i].length) continue;
    const depoBakiyeleri = ayrilacak[i].flatMap((x) => (x === null ? [] : uygulanan.map(([urunId]) => [x, urunId, miktar.get(`${x}:${urunId}`) ?? 0] as const)));
    const oncekiler = b.tur === "sayim" ? belgeler.slice(0, i).map((x) => x.id) : [];
    await bolumlereAyir(tx, kim, b, { uygulanan, uygulanmayan: [], depoBakiyeleri }, { yerler: new Set(ayrilacak[i]), oncekiler });
  }
}

/**
 * Devirde ayrılmayan belgesi ya da düzeltmesi olan deponun satırı: aynı devrin öbür parçası yazdıysa yinelenmez. Önceki parçanın
 * malı bölümlerinde olabilir: satır hangisi olursa olsun doğru kalmalı
 */
async function ayrilmadiYaz(tx: Tx, kim: { id: number | null; name: string }, subeId: string, yer: { id: Yer; ad: string }, an: Date): Promise<void> {
  const [sube] = await tx.select({ country: s.branches.country }).from(s.branches).where(eq(s.branches.id, subeId));
  const action = "Deneme malları bölümlere tam ayrılmadı";
  const devirAni = anMetni(an.toISOString(), "tr-TR", saatDilimiOf(sube?.country));
  const detail = yer.id === null
    ? `${yer.ad}: bölümlere yazılmayan deneme sayımı ya da düzeltmesi var (${devirAni} devri). Mağaza'nın toplamı doğru. Mağaza'da bu devrin dışında sayım var; bölümlerin oturması için Mağaza'yı bölüm bölüm sayın`
    : `${yer.ad}: bölümlere yazılmayan deneme belgesi ya da düzeltmesi var (${devirAni} devri). Deponun toplamı doğru; yazılmayan mal "Bölümsüz"de görünür, eksi de olabilir. Depoda bu devrin dışında stok işlemi var; bölümlerin oturması için depoyu bölüm bölüm sayın`;
  const al = s.activityLog;
  const [onceki] = await tx.select({ id: al.id }).from(al).where(and(eq(al.branchId, subeId), eq(al.action, action), eq(al.detail, detail))).limit(1);
  if (!onceki) await gecmiseYaz(tx, kim, subeId, action, detail);
}
