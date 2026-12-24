import "server-only";

import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import {
  belgeBolumHareketleri,
  BOLUM_ACIK_BELGE,
  BOLUM_AD_VAR,
  BOLUM_ARSIVDE,
  BOLUM_COK,
  BOLUM_DOLU,
  BOLUM_SAYISI_EN_COK,
  BOLUM_YETKI_YOK,
  BOLUM_YOK,
  bolumKaydetSemasi,
  bolumKimligiMi,
  bolumleriSirala,
  depoUrunleri,
  okutmaDeposu,
  uygulananDegisimler,
  type BolumHareketi,
  type BolumOkutmasi,
  type BolumStogu,
  type UygulananSatir,
} from "@/lib/perakende/depo-bolumu";
import { DEPO_ARSIVDE, DEPO_YOK, depoAdlariAyni, depoBakiyeleriOku } from "@/lib/perakende/ic-depo";
import { belgeSemaHatasi, type SayilmayanlarKarari } from "@/lib/perakende/stok-belgesi";
import { gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { anMetni, saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { can } from "@/lib/roles";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { ACIK_BELGE_DURUMLARI, adKilidi, depoKilitle, subeyiKilitle, yazimKapisi } from "./ic-depo";
import { belgeEtiketi, gecmiseYaz, kisiKapisi, subeKapisi, tekilIhlali, type Belge, type Exec, type StokKisisi, type Tx } from "./stok-belgesi";

/**
 * Depo bölümlerinin veri katmanı (docs/MAGAZA-STOK.md › Depo bölümleri): bölüm listesi ve düzenlemesi, bölüm miktarları ve
 * uygulanan belgenin bölümlere yazılması. `magaza_depo_bolumleri` ve `magaza_stok_bolum_hareketleri`'ne yazan tek yer. Kural
 * src/lib/perakende/depo-bolumu.ts'te; bölüm hiçbir sözleşmede geçmez, kasa onu bilmez.
 *
 * Kapı: bölümleri `stok.onay` sahibi düzenler; okuturken seçen (`stok.say`) yalnız adları alır, miktar görmez. Bölümler İç
 * depolar özelliğinindir. Kilit sırası şube → belge → depo → ad kilidi; deponun satırı (`for update`) o deponun bölümlerinin ve
 * bölüm hareketlerinin kilididir.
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

/** Bir deponun bölümleri (ad sırasında, arşivdekiler dahil) */
export interface DepoBolumu {
  id: number;
  depoId: number;
  ad: string;
  arsiv: boolean;
}

/** Depo → ürün → bölüm → miktar (sıfırdan farklı) */
export type BolumMiktarlari = Map<number, Map<number, Map<number, number>>>;

const dizi = (l: readonly number[]) => `{${l.join(",")}}`;
const anDizisi = (urunler: readonly number[], anlar: ReadonlyMap<number, Date>) => `{${urunler.map((u) => `"${anlar.get(u)!.toISOString()}"`).join(",")}}`;

function bolumYetkisi(kisi: StokKisisi): void {
  if (!can(kisi.role, "stok.onay")) throw new UserError(BOLUM_YETKI_YOK);
}

async function subeDili(db: Exec, subeId: string): Promise<string> {
  const [r] = await db.select({ locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, subeId));
  return r?.locale ?? "tr";
}

// ---------------------------------------------------------------- Okuma (kapısız, sunucu içi)

/** Verilen depoların bölümleri, şubenin dilinde ada göre. Depo yoksa sorgu yok */
export async function depolarinBolumleri(db: Exec, subeId: string, depoIds: readonly number[], dil?: string): Promise<DepoBolumu[]> {
  if (!depoIds.length) return [];
  const t = s.magazaDepoBolumleri;
  const rows = await db
    .select({ id: t.id, depoId: t.depoId, ad: t.ad, arsivlendiAt: t.arsivlendiAt })
    .from(t)
    .where(and(eq(t.branchId, subeId), inArray(t.depoId, [...depoIds])));
  if (!rows.length) return [];
  return bolumleriSirala(
    rows.map((r) => ({ id: r.id, depoId: r.depoId, ad: r.ad, arsiv: r.arsivlendiAt !== null })),
    dil ?? (await subeDili(db, subeId)),
  );
}

/** Şubenin bölümlerindeki miktarlar (defterin toplamı), istenirse yalnız verilen depolar ve ürünler */
export async function bolumBakiyeleri(db: Exec, subeId: string, secenek: { depoIds?: readonly number[]; urunIds?: readonly number[] } = {}): Promise<BolumMiktarlari> {
  const h = s.magazaStokBolumHareketleri;
  const b = s.magazaDepoBolumleri;
  const rows = await db
    .select({ depoId: b.depoId, bolumId: h.bolumId, urunId: h.urunId, n: sql<string>`sum(${h.miktar})` })
    .from(h)
    .innerJoin(b, eq(b.id, h.bolumId))
    .where(
      and(
        eq(b.branchId, subeId),
        secenek.depoIds ? sql`${b.depoId} = any(${dizi(secenek.depoIds)}::int[])` : undefined,
        secenek.urunIds ? sql`${h.urunId} = any(${dizi(secenek.urunIds)}::int[])` : undefined,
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
 * Belgenin okutmalarının anlattığı deponun bölümleri ve bu belgede okutulanlar: etkin bölümler ve arşivde olup burada okutulanlar.
 * Yer Mağaza ise (sorgusuz) ya da deponun bölümü yoksa null: yanıt bölümsüz hâliyle aynı kalır
 */
export async function belgeBolumOzeti(db: Exec, b: Belge): Promise<BelgeBolumleri | null> {
  const depoId = okutmaDeposu(b);
  if (depoId === null) return null;
  const bolumler = await depolarinBolumleri(db, b.branchId, [depoId]);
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
  const gorunen = bolumler.filter((x) => !x.arsiv || byId.has(x.id));
  if (!gorunen.length) return null;
  return {
    bolumler: gorunen.map((x) => ({ id: x.id, ad: x.ad, arsiv: x.arsiv, ...(byId.get(x.id) ?? bos) })),
    bolumsuz: byId.get(null) ?? bos,
    varsayilanBolum: b.bolumId,
  };
}

/**
 * Okutmanın bölümleri (kimlik → ad): belgenin okutmalarının anlattığı deponun bölümleri, arşivdekiler dahil (çevrimdışı telefonun
 * okutması adı yüzünden kaybolmaz). İstenen bölüm yoksa ya da yer Mağaza ise sorgu yok
 */
export async function okutmaBolumleri(tx: Exec, b: Belge, ids: readonly (number | null | undefined)[]): Promise<Map<number, string>> {
  const depoId = okutmaDeposu(b);
  const liste = [...new Set(ids.filter(bolumKimligiMi))];
  if (depoId === null || !liste.length) return new Map();
  const t = s.magazaDepoBolumleri;
  const rows = await tx.select({ id: t.id, ad: t.ad }).from(t).where(and(eq(t.branchId, b.branchId), eq(t.depoId, depoId), inArray(t.id, liste)));
  return new Map(rows.map((r) => [r.id, r.ad]));
}

/**
 * Seçilen bölüm (belge açarken, okutmanın bölümü değişirken): bu deponun bölümü değilse `BOLUM_YOK`, arşivdeyse `BOLUM_ARSIVDE`.
 * Depo işlemde kilitli olmalı (`belgeDepolariniKilitle`)
 */
export async function secilenBolum(tx: Tx, subeId: string, depoId: number | null, id: unknown): Promise<{ id: number; ad: string }> {
  if (depoId === null || !bolumKimligiMi(id)) throw new UserError(BOLUM_YOK);
  const t = s.magazaDepoBolumleri;
  const [r] = await tx.select({ id: t.id, ad: t.ad, arsivlendiAt: t.arsivlendiAt }).from(t).where(and(eq(t.id, id), eq(t.branchId, subeId), eq(t.depoId, depoId)));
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

/** Depoların etkin bölüm sayısı (Depolar ekranının "Bölümler (n)" bağlantısı); `stok.onay` */
export async function bolumSayilari(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<Record<number, number>> {
  bolumYetkisi(kisi);
  kisiKapisi(kisi, "stok.onay");
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaDepoBolumleri;
  const rows = await db.select({ depoId: t.depoId, n: sql<number>`count(*)::int` }).from(t).where(and(eq(t.branchId, sube.id), isNull(t.arsivlendiAt))).groupBy(t.depoId);
  return Object.fromEntries(rows.map((r) => [r.depoId, r.n]));
}

/** Belge açarken seçilecek varsayılan bölümler (`stok.say`): verilen depoların etkin bölümleri, depo başına; miktar yok */
export async function bolumSecenekleri(kisi: StokKisisi, subeId: string, depoIds: readonly number[], db: DB = getDb()): Promise<Record<number, { id: number; ad: string }[]>> {
  kisiKapisi(kisi, "stok.say");
  if (!depoIds.length) return {};
  const sube = await subeKapisi(db, kisi, subeId, false);
  const out: Record<number, { id: number; ad: string }[]> = {};
  if (!hasFeature(sube, "icdepo")) return out;
  for (const b of await depolarinBolumleri(db, sube.id, depoIds)) if (!b.arsiv) (out[b.depoId] ??= []).push({ id: b.id, ad: b.ad });
  return out;
}

/**
 * Bölüm ekle (`id` yok) ya da yeniden adlandır. Ad depoda büyük-küçük harf ayrımsız tekil (arşivdekiler dahil), "Bölümsüz" ayrılmış;
 * bir depoda en çok 200 bölüm. Denetim deponun yazım kilidi ve şubenin ad kilidi altında; veritabanının tekil dizini yedek
 */
export async function bolumKaydet(kisi: StokKisisi, subeId: string, depoId: unknown, girdi: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  bolumYetkisi(kisi);
  const sube = await yazimKapisi(db, kisi, subeId);
  const p = bolumKaydetSemasi.safeParse(girdi);
  if (!p.success) throw new UserError(belgeSemaHatasi(p.error));
  const d = p.data;
  const t = s.magazaDepoBolumleri;
  try {
    return await db.transaction(async (tx) => {
      await subeyiKilitle(tx, sube.id);
      const depo = await depoKilitle(tx, sube.id, depoId);
      await adKilidi(tx, sube.id);
      const mevcut = await tx.select().from(t).where(and(eq(t.branchId, sube.id), eq(t.depoId, depo.id)));
      if (d.id === undefined) {
        if (depo.arsivlendiAt) throw new UserError(DEPO_ARSIVDE);
        if (mevcut.length >= BOLUM_SAYISI_EN_COK) throw new UserError(BOLUM_COK);
        if (mevcut.some((x) => depoAdlariAyni(x.ad, d.ad))) throw new UserError(BOLUM_AD_VAR);
        const [r] = await tx.insert(t).values({ branchId: sube.id, depoId: depo.id, ad: d.ad, olusturanId: kisi.id, guncelleyenId: kisi.id }).returning();
        await gecmiseYaz(tx, kisi, sube.id, "Depo bölümü eklendi", `${depo.ad} › ${r.ad}`);
        return { id: r.id, ad: r.ad, arsiv: false };
      }
      const eski = mevcut.find((x) => x.id === d.id);
      if (!eski) throw new UserError(BOLUM_YOK);
      if (mevcut.some((x) => x.id !== eski.id && depoAdlariAyni(x.ad, d.ad))) throw new UserError(BOLUM_AD_VAR);
      if (eski.ad === d.ad) return { id: eski.id, ad: eski.ad, arsiv: eski.arsivlendiAt !== null };
      const [r] = await tx.update(t).set({ ad: d.ad, guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(t.id, eski.id)).returning();
      await gecmiseYaz(tx, kisi, sube.id, "Depo bölümünün adı değişti", `${depo.ad} › ${r.ad} (önceki adı ${eski.ad})`);
      return { id: r.id, ad: r.ad, arsiv: r.arsivlendiAt !== null };
    });
  } catch (e) {
    if (!(e instanceof UserError) && tekilIhlali(e)?.includes("magaza_depo_bolumleri_ad")) throw new UserError(BOLUM_AD_VAR);
    throw e;
  }
}

/** Bölümün satırı, deposunun yazım kilidi altında */
async function bolumuKilitle(tx: Tx, subeId: string, depoId: unknown, id: unknown) {
  const depo = await depoKilitle(tx, subeId, depoId);
  if (!bolumKimligiMi(id)) throw new UserError(BOLUM_YOK);
  const t = s.magazaDepoBolumleri;
  const [r] = await tx.select().from(t).where(and(eq(t.id, id), eq(t.branchId, subeId), eq(t.depoId, depo.id))).for("update");
  if (!r) throw new UserError(BOLUM_YOK);
  return { depo, bolum: r };
}

/**
 * Bölümü arşivle: herhangi bir üründe stoğu varsa (`BOLUM_DOLU`) ya da açık bir belge onu varsayılan bölüm olarak ya da canlı bir
 * okutmada kullanıyorsa (`BOLUM_ACIK_BELGE`) arşivlenmez
 */
export async function bolumArsivle(kisi: StokKisisi, subeId: string, depoId: unknown, id: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  bolumYetkisi(kisi);
  const sube = await yazimKapisi(db, kisi, subeId);
  return db.transaction(async (tx) => {
    await subeyiKilitle(tx, sube.id);
    const { depo, bolum: r } = await bolumuKilitle(tx, sube.id, depoId, id);
    if (r.arsivlendiAt) return { id: r.id, ad: r.ad, arsiv: true };
    const h = s.magazaStokBolumHareketleri;
    const [dolu] = await tx.select({ urunId: h.urunId }).from(h).where(eq(h.bolumId, r.id)).groupBy(h.urunId).having(sql`sum(${h.miktar}) <> 0`).limit(1);
    if (dolu) throw new UserError(BOLUM_DOLU);
    const b = s.magazaStokBelgeleri;
    const o = s.magazaStokOkutmalari;
    const [acik] = await tx
      .select({ id: b.id })
      .from(b)
      .where(
        and(
          eq(b.branchId, sube.id),
          inArray(b.durum, [...ACIK_BELGE_DURUMLARI]),
          sql`(${b.bolumId} = ${r.id} or exists (select 1 from ${o} where ${o.belgeId} = ${b.id} and ${o.bolumId} = ${r.id} and ${o.geriAlinan} is null
            and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id)))`,
        ),
      )
      .limit(1);
    if (acik) throw new UserError(BOLUM_ACIK_BELGE);
    const an = new Date();
    await tx.update(s.magazaDepoBolumleri).set({ arsivlendiAt: an, guncelleyenId: kisi.id, updatedAt: an }).where(eq(s.magazaDepoBolumleri.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, "Depo bölümü arşivlendi", `${depo.ad} › ${r.ad}`);
    return { id: r.id, ad: r.ad, arsiv: true };
  });
}

/** Bölümü arşivden çıkar. Arşivde olmayan bölümde bir şey yapmaz */
export async function bolumGeriAl(kisi: StokKisisi, subeId: string, depoId: unknown, id: unknown, db: DB = getDb()): Promise<KaydedilenBolum> {
  bolumYetkisi(kisi);
  const sube = await yazimKapisi(db, kisi, subeId);
  return db.transaction(async (tx) => {
    await subeyiKilitle(tx, sube.id);
    const { depo, bolum: r } = await bolumuKilitle(tx, sube.id, depoId, id);
    if (!r.arsivlendiAt) return { id: r.id, ad: r.ad, arsiv: false };
    await tx.update(s.magazaDepoBolumleri).set({ arsivlendiAt: null, guncelleyenId: kisi.id, updatedAt: new Date() }).where(eq(s.magazaDepoBolumleri.id, r.id));
    await gecmiseYaz(tx, kisi, sube.id, "Depo bölümü arşivden çıkarıldı", `${depo.ad} › ${r.ad}`);
    return { id: r.id, ad: r.ad, arsiv: false };
  });
}

// ---------------------------------------------------------------- Uygulanan belge

/** Kasanın "uygulandı" bildiriminin bölümlere gereken kısmı */
export interface UygulananBelge {
  uygulanan: readonly (readonly [number, number])[];
  uygulanmayan: readonly (readonly [number, string])[];
  depoBakiyeleri?: readonly (readonly [number, number, number])[];
}

/** Denemenin devrinde ayrılan belge: yalnız bu depoların bölümlerine; `oncekiler` belgeden önce uygulanan belgeler */
interface DevirAyrimi {
  depolar: ReadonlySet<number>;
  oncekiler: readonly number[];
}

/** Ürünlerin bölümlerdeki stoğu: şimdi ve verilen anda (`an` ≤ t) */
export async function bolumStoklari(tx: Exec, bolumIds: readonly number[], anlar: ReadonlyMap<number, Date>): Promise<BolumStogu[]> {
  if (!anlar.size) return [];
  const h = s.magazaStokBolumHareketleri;
  const urunler = [...anlar.keys()];
  const rows = await tx
    .select({ bolumId: h.bolumId, urunId: h.urunId, simdi: sql<string>`sum(${h.miktar})`, oAn: sql<string>`coalesce(sum(${h.miktar}) filter (where ${h.an} <= x.t), 0)` })
    .from(h)
    .innerJoin(sql`unnest(${dizi(urunler)}::int[], ${anDizisi(urunler, anlar)}::timestamptz[]) as x(urun_id, t)`, sql`x.urun_id = ${h.urunId}`)
    .where(sql`${h.bolumId} = any(${dizi(bolumIds)}::int[])`)
    .groupBy(h.bolumId, h.urunId);
  return rows.map((r) => ({ bolumId: r.bolumId, urunId: r.urunId, simdi: Number(r.simdi), oAn: Number(r.oAn) }));
}

/** Sayılan ürünün anı: satırın ilk okutması; sonraki hareketler korunur (onaydaki "sıfırlanacak" uyarısı da bununla hesaplar) */
export function sayilanAni(b: Pick<Belge, "bittiAt" | "onaylandiAt">, ilkOkutma: Date | null, simdi = new Date()): Date {
  return ilkOkutma ?? b.bittiAt ?? b.onaylandiAt ?? simdi;
}

/**
 * Ürünlerin sayım anından (t) sonra depodan çıkıp bölümlerinden düşemeyen adedi: uygulandığı bildirilmiş çıkış ve transferlerin
 * adedi eksi bölüm defterindeki düşüşleri. Belge t'den sonra onaylandıysa da t'den sonradır (kasanın saati geri kalabilir).
 * `oncekiler` verilirse yalnız o belgeler: devirde sayımdan sonra uygulanan çıkışlar da kayıtlıdır, kendi adetlerini kendileri düşer
 */
async function dusemeyenCikislar(tx: Exec, b: Belge, bolumIds: readonly number[], anlar: ReadonlyMap<number, Date>, oncekiler?: readonly number[]): Promise<Map<number, number>> {
  if (!anlar.size) return new Map();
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
        eq(c.depoId, b.depoId!),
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

/** Sayımın bölümlere etkisi: sayılan satırlar ve "sıfırla" kararıyla sayılmayan ürünler (docs/MAGAZA-STOK.md › Depo bölümleri) */
async function sayimHareketleri(tx: Tx, b: Belge, g: UygulananBelge, bolumIds: readonly number[], bakiye: ReadonlyMap<number, number>, okutmalar: readonly BolumOkutmasi[], simdi: Date, oncekiler?: readonly number[]): Promise<BolumHareketi[]> {
  const sr = s.magazaStokBelgeSatirlari;
  const satirlar = await tx
    .select({ urunId: sr.urunId, sayilan: sr.sayilan, ilkOkutma: sr.ilkOkutma, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar, uygulanmadi: sr.uygulanmadi })
    .from(sr)
    .where(eq(sr.belgeId, b.id));
  const uygulanan = new Set(g.uygulanan.map(([id]) => id));
  const uygulanmayan = new Set(g.uygulanmayan.map(([id]) => id));
  const disarida = (r: (typeof satirlar)[number]) => r.kasadaYok || r.karar === "ret" || r.uygulanmadi !== null || uygulanmayan.has(r.urunId);
  const bitti = b.bittiAt ?? b.onaylandiAt ?? simdi;
  const sayilan = satirlar.filter((r) => !r.sayilmadi && !disarida(r) && uygulanan.has(r.urunId)).map((r) => ({ urunId: r.urunId, adet: r.sayilan, t: sayilanAni(b, r.ilkOkutma, simdi) }));
  let sifirlanan: { urunId: number; t: Date }[] = [];
  if ((b.sayilmayanlar as SayilmayanlarKarari | null) === "sifirla") {
    // Kapsamda olup sayılmayan ve bölümlerde kaydı olan her ürün; sayılan, reddedilen ve uygulanmayan satır girmez
    const dokunulmaz = new Set([...satirlar.filter((r) => !r.sayilmadi || disarida(r)).map((r) => r.urunId), ...uygulanmayan]);
    const kapsam = b.kapsam === "bolum" ? new Set(b.kapsamUrunler ?? []) : null;
    const h = s.magazaStokBolumHareketleri;
    const kayitli = await tx.selectDistinct({ urunId: h.urunId }).from(h).where(sql`${h.bolumId} = any(${dizi(bolumIds)}::int[])`);
    sifirlanan = kayitli.filter((r) => !dokunulmaz.has(r.urunId) && (!kapsam || kapsam.has(r.urunId))).map((r) => ({ urunId: r.urunId, t: bitti }));
  }
  const anlar = new Map([...sifirlanan, ...sayilan].map((x) => [x.urunId, x.t]));
  const stok = await bolumStoklari(tx, bolumIds, anlar);
  const dusemeyen = await dusemeyenCikislar(tx, b, bolumIds, anlar, oncekiler);
  return belgeBolumHareketleri({ yon: "sayim", sayilan, sifirlanan, okutmalar, stok, bakiye, dusemeyen });
}

/** Belgenin dokunduğu depolar, kimlik sırasıyla */
const belgeDepolari = (b: Pick<Belge, "depoId" | "hedefDepoId">): number[] => [...new Set([b.depoId, b.hedefDepoId].filter((x): x is number => x !== null))].sort((x, y) => x - y);

/**
 * Kasanın uyguladığı belgeyi depolarının bölümlerine yazar (`bolumlereAyir`'ın kayıt noktasında): depolar kimlik sırasıyla kilitlenir,
 * bölümü olmayan depoda bir şey yapılmaz. Yalnız belgenin kendi satırlarında olup kasanın uyguladığı ürünler; bildirimin tanınmayan
 * kimliği hiçbir satır yazmaz
 */
async function belgeBolumleriniIsle(tx: Tx, b: Belge, g: UygulananBelge, devir?: DevirAyrimi): Promise<void> {
  const depolar = belgeDepolari(b).filter((x) => !devir || devir.depolar.has(x));
  const d = s.magazaDepolari;
  for (const id of depolar) await tx.select({ id: d.id }).from(d).where(and(eq(d.id, id), eq(d.branchId, b.branchId))).for("update");
  const t = s.magazaDepoBolumleri;
  const bolumler = await tx.select({ id: t.id, depoId: t.depoId }).from(t).where(and(eq(t.branchId, b.branchId), inArray(t.depoId, depolar)));
  if (!bolumler.length) return;
  const bolumlerOf = (depoId: number) => bolumler.filter((x) => x.depoId === depoId).map((x) => x.id);
  // Devirden önceki onayına dönen sayımda, onaydan sonra gelen okutma belgede durur ama satırlarında yoktur (stok-devir.ts)
  const okutmalar = await belgeBolumOkutmalari(tx, b.id, devir && b.tur === "sayim" ? b.onaylandiAt : null);
  const simdi = new Date();
  const an = b.onaylandiAt ?? simdi;
  const hareketler: BolumHareketi[] = [];
  /** Kasanın bu depo için bildirdiği yeni miktarlar */
  const bakiyeOf = (depoId: number) => new Map((g.depoBakiyeleri ?? []).filter(([x]) => x === depoId).map(([, u, q]) => [u, q]));

  if (b.tur === "sayim") {
    if (b.depoId !== null) hareketler.push(...(await sayimHareketleri(tx, b, g, bolumlerOf(b.depoId), bakiyeOf(b.depoId), okutmalar, simdi, devir?.oncekiler)));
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
}

/**
 * Uygulanan belgenin bölümlere yazımı, kendi kayıt noktasında (savepoint): hata yalnız bölümleri geri alır; belgenin durumu ve
 * deponun toplamı her durumda yazılır. Yazılamayan belgenin stoğu Bölümsüz'de görünür, işlem geçmişine satır düşer. Mağaza'daki
 * belgede sorgu yok. `devir` yalnız denemenin devrinde (`devriBolumlereAyir`)
 */
export async function bolumlereAyir(tx: Tx, kim: { id: number | null; name: string }, b: Belge, g: UygulananBelge, devir?: DevirAyrimi): Promise<void> {
  if (b.depoId === null && b.hedefDepoId === null) return;
  try {
    await tx.transaction((ic) => belgeBolumleriniIsle(ic, b, g, devir));
  } catch (e) {
    console.error(`[stok belgesi] belge ${b.id} bölümlere ayrılamadı:`, gunlukHatasi(e));
    await gecmiseYaz(tx, kim, b.branchId, "Belge bölümlere ayrılamadı", `${belgeEtiketi(b)}: deponun toplamı doğru; belgenin stoğu "Bölümsüz"de görünür`);
  }
}

// ---------------------------------------------------------------- Denemenin devri

/** Devirde gerçek olan ya da bu devirde gerçek olmuşken farkı düzeltilen belge */
export type DevirBelgesi = Pick<Belge, "id" | "depoId" | "hedefDepoId">;

/**
 * Denemenin devrinde (`gecis`; docs/MAGAZA-STOK.md › Depo bölümleri) gerçek olan depo belgeleri bölümlere ayrılır: canlı
 * girilselerdi nasıl ayrılacaklarsa öyle, uygulama sırasıyla (an, eşitse kimlik). Kasa bu mesajda depo miktarı bildirmez: her
 * belgeden sonraki miktar, kasanın o depoda uyguladığı gerçek belgelerin yürüyen toplamıdır (satış depoya dokunmaz).
 *
 * Bölünmüş mesajın parçaları hangi sırada gelirse gelsin sonuç aynıdır: sırada önce duran belge sonra gelirse, aynı devrin (aynı
 * an, aynı kasa) ondan sonraki belgeleri yeniden ayrılır. Devrin dışından dokunulmuş depoda (`disaridanDokunulan`) hiçbir belge
 * ayrılmaz, yazılmış olan değişmez; mal "Bölümsüz"de kalır, işlem geçmişine depo başına devirde bir satır düşer.
 *
 * Belgeler yazılmış, şube kilitli olmalı. Hata devri geri almaz (kendi kayıt noktasında). Depodaki belge yoksa sorgu yok
 */
export async function devriBolumlereAyir(tx: Tx, kim: { id: number | null; name: string }, subeId: string, devir: { kasa: string; an: Date }, degisen: readonly DevirBelgesi[]): Promise<void> {
  if (!degisen.some((b) => belgeDepolari(b).length)) return;
  try {
    await tx.transaction((ic) => devriIsle(ic, kim, subeId, devir, degisen));
  } catch (e) {
    console.error("[stok belgesi] devrin belgeleri bölümlere ayrılamadı:", gunlukHatasi(e));
    await gecmiseYaz(tx, kim, subeId, "Belge bölümlere ayrılamadı", `Denemede girilen belgeler: depoların toplamı doğru; belgelerin stoğu "Bölümsüz"de görünür`);
  }
}

/**
 * Devrin dışından dokunulmuş depolar: bölümlerinde başka belgenin ya da taşımanın satırı var, ya da devrin o depodaki ilk
 * belgesinden sonra başka bir gerçek belge oradan mal almış ya da orayı saymış. İkincisi bölümler henüz boşken satır yazmaz, oysa
 * canlıda bölümleri değiştirirdi. Bölümsüz giren mal ve devrin ilk belgesinden önceki belge bölümlere dokunmaz. Devrin belgeleri yazılmış olmalı.
 *
 * Kasanın hâlâ denemede duran uygulanmış belgesi de devrin belgesi sayılır: mesajın sonraki parçasıyla gelebilir, depo ilk parçada
 * kapanmazsa sonuç parçaların sırasına bağlı kalırdı. Hiç devralınmayacaksa da depo ayrılmaz: panel ikisini ayırt edemez
 */
async function disaridanDokunulan(tx: Tx, subeId: string, devir: { kasa: string; an: Date }, depoIds: readonly number[]): Promise<Set<number>> {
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
    .where(and(inArray(t.depoId, [...depoIds]), devirDisi));
  const alinan = await tx
    .selectDistinct({ depoId: c.depoId })
    .from(c)
    .where(
      and(
        eq(c.branchId, subeId),
        inArray(c.depoId, [...depoIds]),
        inArray(c.tur, ["cikis", "transfer", "sayim"]),
        eq(c.durum, "uygulandi"),
        eq(c.egitim, false),
        devirDisi,
        sql`exists (select 1 from ${c} d where d.branch_id = ${subeId} and d.durum = 'uygulandi'
          and ((d.gercek_oldu_at = ${an}::timestamptz and d.kasa_kimligi = ${devir.kasa}) or (d.egitim and coalesce(d.kasa_kimligi, ${devir.kasa}) = ${devir.kasa}))
          and (d.depo_id = ${c.depoId} or d.hedef_depo_id = ${c.depoId}) and (d.uygulandi_at, d.id) < (${c.uygulandiAt}, ${c.id}))`,
      ),
    );
  return new Set([...yazilan, ...alinan].map((x) => x.depoId!));
}

async function devriIsle(tx: Tx, kim: { id: number | null; name: string }, subeId: string, devir: { kasa: string; an: Date }, degisen: readonly DevirBelgesi[]): Promise<void> {
  const d = s.magazaDepolari;
  const h = s.magazaStokBolumHareketleri;
  const c = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const depolar = await tx
    .select({ id: d.id, ad: d.ad })
    .from(d)
    .where(and(eq(d.branchId, subeId), inArray(d.id, [...new Set(degisen.flatMap(belgeDepolari))])))
    .orderBy(asc(d.id))
    .for("update");
  const bolumler = new Map<number, number[]>();
  for (const x of await depolarinBolumleri(tx, subeId, depolar.map((x) => x.id), "tr")) bolumler.set(x.depoId, [...(bolumler.get(x.depoId) ?? []), x.id]);
  if (!bolumler.size) return;

  const disaridan = await disaridanDokunulan(tx, subeId, devir, [...bolumler.keys()]);
  for (const { id, ad } of depolar) if (disaridan.has(id) && bolumler.delete(id)) await ayrilmadiYaz(tx, kim, subeId, ad, devir.an);
  if (!bolumler.size) return;

  const acik = dizi([...bolumler.keys()]);
  const belgeler = await tx
    .select()
    .from(c)
    .where(and(eq(c.branchId, subeId), eq(c.durum, "uygulandi"), eq(c.egitim, false), eq(c.kasaKimligi, devir.kasa), sql`(${c.depoId} = any(${acik}::int[]) or ${c.hedefDepoId} = any(${acik}::int[]))`))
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
  const bas = new Map<number, number>();
  for (const [i, b] of belgeler.entries()) if (degisenler.has(b.id)) for (const x of belgeDepolari(b)) if (bolumler.has(x) && !bas.has(x)) bas.set(x, i);
  const ayrilacak = belgeler.map((b, i) => (b.gercekOlduAt?.getTime() === devir.an.getTime() ? belgeDepolari(b).filter((x) => i >= (bas.get(x) ?? Infinity)) : []));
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
    const depoBakiyeleri = ayrilacak[i].flatMap((x) => uygulanan.map(([urunId]) => [x, urunId, miktar.get(`${x}:${urunId}`) ?? 0] as const));
    const oncekiler = b.tur === "sayim" ? belgeler.slice(0, i).map((x) => x.id) : [];
    await bolumlereAyir(tx, kim, b, { uygulanan, uygulanmayan: [], depoBakiyeleri }, { depolar: new Set(ayrilacak[i]), oncekiler });
  }
}

/**
 * Devirde ayrılmayan belgesi ya da düzeltmesi olan deponun satırı: aynı devrin öbür parçası yazdıysa yinelenmez. Önceki parçanın
 * malı bölümlerinde olabilir: satır hangisi olursa olsun doğru kalmalı
 */
async function ayrilmadiYaz(tx: Tx, kim: { id: number | null; name: string }, subeId: string, depo: string, an: Date): Promise<void> {
  const [sube] = await tx.select({ country: s.branches.country }).from(s.branches).where(eq(s.branches.id, subeId));
  const action = "Deneme malları bölümlere tam ayrılmadı";
  const detail = `${depo}: bölümlere yazılmayan deneme belgesi ya da düzeltmesi var (${anMetni(an.toISOString(), "tr-TR", saatDilimiOf(sube?.country))} devri). Deponun toplamı doğru; yazılmayan mal "Bölümsüz"de görünür, eksi de olabilir. Depoda bu devrin dışında stok işlemi var; bölümlerin oturması için depoyu bölüm bölüm sayın`;
  const al = s.activityLog;
  const [onceki] = await tx.select({ id: al.id }).from(al).where(and(eq(al.branchId, subeId), eq(al.action, action), eq(al.detail, detail))).limit(1);
  if (!onceki) await gecmiseYaz(tx, kim, subeId, action, detail);
}
