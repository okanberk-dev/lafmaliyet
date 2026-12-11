import "server-only";

import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import {
  baglantiStokAlani,
  imlecYaz,
  kasaStokKey,
  LISTE_EN_COK_BAYT,
  siraKarsilastir,
  type BaglantiStok,
  type OzetGovdesi,
  type SiraAnahtari,
} from "@/lib/perakende/stok-kasa";
import { isTuruOf } from "@/lib/sube-tipi";
import { currentVia } from "@/server/activity-via";
import { getDb, schema as s, type DB } from "@/server/db";

import { KasaBelgeHatasi } from "./stok-belgesi";

/**
 * Mağaza stok belgesinin kasaya dönük okumaları ve özet (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md, notu
 * docs/MAGAZA-STOK.md › Kasa uçları): bağlantı yanıtının `stok` alanı, kasanın bildirdiği seviyenin kaydı, belge listesi
 * (sayfalı), stok özeti. Belgeye yazan bildirimler (sonuç, durum, uygulandı, okutma olayları) veri katmanının kendisindedir
 * (src/server/perakende/stok-belgesi.ts). Uçların imza ve gövde denetimi src/server/asilpos/stok-belgesi.ts'te.
 *
 * Şube her çağrıda İMZANIN şubesidir (uç verir); belge yalnız o şubede aranır. Kafe şubesinde (Tuzla, Marina) mağaza stok
 * tablolarına gidilmez: bağlantı alanı şubenin zaten okunan satırından karar verir (tests/stok-kasa-sabit-db.test.ts sorgu
 * günlüğüyle sınar).
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Belge = typeof s.magazaStokBelgeleri.$inferSelect;

/** Bağlantı ucunun okuduğu şube satırının gereken alanları */
export interface StokSubeSatiri {
  id: string;
  kind: "fiziksel" | "online";
  active: boolean;
  businessType?: string | null;
  features?: readonly string[] | null;
}

/** Şube mağaza stoğunu kasada tutuyor mu: iş türü perakende ve `stok` özelliği açık (yalnız şubenin satırından) */
export function stokSubesi(b: StokSubeSatiri | null): boolean {
  return b !== null && isTuruOf(b.businessType) === "perakende" && hasFeature(b, "stok");
}

// ---------------------------------------------------------------- Bağlantı sorusu

/**
 * Bağlantı yanıtının `stok: { isaret, v }` alanı (sözleşme › Bağlantı sorusu): yalnız şube perakende ve stok açıkken, şubenin
 * belgelerindeki en büyük sürüm (belge yokken "0"). Kafe şubesinde ve şube yokken null, SORGU YOK. Okunamazsa null (alan gitmez,
 * yanıtın gerisi döner)
 */
export async function baglantiStok(db: DB, branch: StokSubeSatiri | null): Promise<BaglantiStok | null> {
  if (!branch || !stokSubesi(branch)) return null;
  try {
    const [r] = await db
      .select({ n: sql<number | null>`max(${s.magazaStokBelgeleri.surum})` })
      .from(s.magazaStokBelgeleri)
      .where(eq(s.magazaStokBelgeleri.branchId, branch.id));
    return baglantiStokAlani(r?.n == null ? 0 : Number(r.n));
  } catch (e) {
    console.error("[asilpos baglanti] stok işareti okunamadı:", e instanceof Error ? e.message : e);
    return null;
  }
}

const YENIDEN_YAZ_MS = 6 * 3_600_000;

/**
 * Kasanın son bildirdiği stok seviyesi (sorgudaki `stok`; yoksa null: eski kasa), yanıttan sonra; yalnız perakende ve stoğu
 * açık şubede çağrılır (bağlantı ucu `stokSubesi` ile). Aynı değer en çok 6 saatte bir yeniden yazılır. Hata yanıtı bozmaz
 */
export async function noteKasaStok(db: Pick<DB, "execute">, branchId: string, seviye: number | null, now: Date = new Date()): Promise<void> {
  try {
    const value = JSON.stringify({ seviye, at: now.toISOString() });
    const eski = new Date(now.getTime() - YENIDEN_YAZ_MS).toISOString();
    await db.execute(sql`
      insert into integration_state (key, value) values (${kasaStokKey(branchId)}, ${value}::jsonb)
      on conflict (key) do update set value = excluded.value, updated_at = now()
        where integration_state.value ->> 'seviye' is distinct from ${seviye === null ? null : String(seviye)}
          or (integration_state.value ->> 'at') < ${eski}`);
  } catch (e) {
    console.error("[asilpos baglanti] kasanın stok seviyesi yazılamadı:", e instanceof Error ? e.message : e);
  }
}

// ---------------------------------------------------------------- Belge listesi

const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Belgenin listedeki sıra anahtarı: mal kabul ve çıkış önce (onay anına göre), sonra sayım (eskisi önce) */
function siraAnahtari(b: Pick<Belge, "id" | "tur" | "onaylandiAt">): SiraAnahtari {
  return b.tur === "sayim" ? { grup: 1, an: 0, id: b.id } : { grup: 0, an: b.onaylandiAt?.getTime() ?? 0, id: b.id };
}

/** Belgenin satırları sözleşmenin dizi biçiminde (konumlar sabit; ürün kimliğine göre) */
async function satirlari(tx: Tx, b: Belge): Promise<{ satirlar: unknown[][]; sifirla?: unknown[][] }> {
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const rows = await tx
    .select({
      urunId: sr.urunId,
      barkod: u.barkod,
      sku: u.sku,
      sayilan: sr.sayilan,
      ilk: sr.ilkOkutma,
      son: sr.sonOkutma,
      sayilmadi: sr.sayilmadi,
      kasadaYok: sr.kasadaYok,
      karar: sr.karar,
      fark: sr.fark,
      beklenen: sr.beklenen,
    })
    .from(sr)
    .innerJoin(u, eq(u.id, sr.urunId))
    .where(eq(sr.belgeId, b.id))
    .orderBy(asc(sr.urunId));
  if (b.tur !== "sayim") return { satirlar: rows.filter((r) => r.sayilan > 0).map((r) => [r.urunId, r.barkod, r.sku, r.sayilan]) };
  if (b.durum === "kasada") {
    return {
      satirlar: rows.filter((r) => !r.sayilmadi && (r.ilk ?? r.son)).map((r) => [r.urunId, r.barkod, r.sku, r.sayilan, ms(r.ilk ?? r.son), ms(r.son ?? r.ilk)]),
    };
  }
  // Onaylı sayım: yalnız onaylanan satırlar (sayılan, kasada karşılığı olan, reddedilmemiş, farkı gelmiş); sıfırlanacaklar ayrı
  const satirlar = rows.filter((r) => !r.sayilmadi && !r.kasadaYok && r.karar !== "ret" && r.fark !== null).map((r) => [r.urunId, r.barkod, r.sku, r.sayilan, ms(r.ilk ?? r.son), r.fark]);
  if (b.sayilmayanlar !== "sifirla") return { satirlar };
  return { satirlar, sifirla: rows.filter((r) => r.sayilmadi && r.karar !== "ret" && r.beklenen !== null).map((r) => [r.urunId, r.barkod, r.sku, r.beklenen]) };
}

/** Belge sözleşmenin biçiminde (sözleşme › Belge listesi `belgeler[]`); yalnız sözleşmedeki alanlar */
async function belgeCikti(tx: Tx, b: Belge): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { id: b.id, surum: b.surum, tur: b.tur, durum: b.durum };
  if (b.durum === "onaylandi") {
    out.onaylandi = iso(b.onaylandiAt);
    if (b.onaylayanAdi) out.onaylayan = b.onaylayanAdi.slice(0, 60);
  }
  if (b.tur === "cikis") out.neden = b.neden ?? "diger";
  if (b.tur === "sayim") {
    out.kapsam = b.kapsam;
    if (b.kapsam === "bolum") out.kapsamUrunler = b.kapsamUrunler ?? [];
    out.acilis = b.acilis;
    out.bitti = iso(b.bittiAt);
    if (b.durum === "onaylandi") {
      out.egitim = b.egitim === true;
      out.sayilmayanlar = b.sayilmayanlar;
    }
  }
  return { ...out, ...(await satirlari(tx, b)) };
}

export interface BelgeListesi {
  isaret: string;
  belgeler: Record<string, unknown>[];
  acik: { id: number; tur: string; kapsam?: string; acildi: string }[];
  devam: string | null;
}

/** Zarfın payı: `v`, `sube`, `simdi`, `isaret`, `devam` ve açık belgelerin başlıkları dışında kalan yer belgelere */
const ZARF_PAYI = 2048;

/**
 * Kasanın belge listesi (sözleşme › Belge listesi): `kasada` sayımlar ve `onaylandi` belgeler, önce mal kabul ve çıkış (onay
 * anına göre), sonra sayım; başka kasa kimliğinin çektiği belge görünmez. Yanıt 1 MB'ı aşacaksa kalan belgeler sonraki sayfaya
 * (`devam`: son verilen belgenin sıra anahtarı); her sayfada en az bir belge. Verilen belgeye kasa kimliği (ilk çeken) ve
 * çekildiği an yazılır; sürüm ve işaret değişmez. Açık sayım ve mal kabullerin yalnız başlığı (kör sayım: adet ve beklenen yok).
 * Tek işlem; şube perakende ve stok açık değilse `perakende_degil`
 */
export async function belgeListesi(subeId: string, kasa: string, devam: SiraAnahtari | null, db: DB = getDb()): Promise<BelgeListesi> {
  return db.transaction(async (tx) => {
    const [sube] = await tx
      .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
      .from(s.branches)
      .where(eq(s.branches.id, subeId))
      .for("share");
    if (!sube || !stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
    const t = s.magazaStokBelgeleri;
    const [m] = await tx.select({ n: sql<number | null>`max(${t.surum})` }).from(t).where(eq(t.branchId, subeId));
    const isaret = baglantiStokAlani(m?.n == null ? 0 : Number(m.n)).isaret;
    const adaylar = await tx
      .select()
      .from(t)
      .where(and(eq(t.branchId, subeId), or(and(eq(t.tur, "sayim"), eq(t.durum, "kasada")), eq(t.durum, "onaylandi")), or(isNull(t.kasaKimligi), eq(t.kasaKimligi, kasa))))
      .orderBy(asc(t.id));
    const sirali = adaylar
      .map((b) => ({ b, k: siraAnahtari(b) }))
      .filter((x) => !devam || siraKarsilastir(x.k, devam) > 0)
      .sort((x, y) => siraKarsilastir(x.k, y.k));
    const acik = (
      await tx
        .select({ id: t.id, tur: t.tur, kapsam: t.kapsam, acildi: t.acildiAt })
        .from(t)
        .where(and(eq(t.branchId, subeId), or(and(eq(t.tur, "sayim"), eq(t.durum, "sayiliyor")), and(eq(t.tur, "mal_kabul"), eq(t.durum, "taslak")))))
        .orderBy(asc(t.id))
    ).map((r) => ({ id: r.id, tur: r.tur, ...(r.tur === "sayim" && r.kapsam ? { kapsam: r.kapsam } : {}), acildi: r.acildi.toISOString() }));
    let butce = LISTE_EN_COK_BAYT - ZARF_PAYI - Buffer.byteLength(JSON.stringify(acik), "utf8");
    const belgeler: Record<string, unknown>[] = [];
    const verilen: number[] = [];
    let son: SiraAnahtari | null = null;
    let sonraki: string | null = null;
    for (const { b, k } of sirali) {
      const c = await belgeCikti(tx, b);
      const boy = Buffer.byteLength(JSON.stringify(c), "utf8") + 1;
      if (son && boy > butce) {
        sonraki = imlecYaz(son);
        break;
      }
      butce -= boy;
      belgeler.push(c);
      verilen.push(b.id);
      son = k;
    }
    if (verilen.length) {
      const an = new Date();
      await tx.update(t).set({ cekildiAt: an }).where(inArray(t.id, verilen));
      await tx.update(t).set({ kasaKimligi: kasa }).where(and(inArray(t.id, verilen), isNull(t.kasaKimligi)));
    }
    return { isaret, belgeler, acik, devam: sonraki };
  });
}

// ---------------------------------------------------------------- Stok özeti

const KASA_ADI = "AsilPOS";

/**
 * Kasanın stok özeti (sözleşme › Bildirimler `ozet`): şube başına son gerçek ve son deneme özeti. Aynı tekrar anahtarı her
 * denetimden önce `tekrar`. Anı saklanandan yeni değilse yok sayılır (`tekrar`); `egitim: true` özet gerçek özetin yerine
 * geçmez; `deneme_bitti` ve her `egitim: false` özet deneme özetinin bakiyelerini siler. Tek işlem, işlem geçmişine "AsilPOS"
 * adıyla (bakiyeler değil, sayısı)
 */
export async function kasaOzetiYaz(subeId: string, g: Pick<OzetGovdesi, "kasa" | "anahtar" | "egitim" | "an" | "neden" | "gun" | "bakiyeler" | "disarida">, db: DB = getDb()): Promise<{ tekrar: boolean }> {
  return db.transaction(async (tx) => {
    const [sube] = await tx
      .select({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, businessType: s.branches.businessType, features: s.branches.features })
      .from(s.branches)
      .where(eq(s.branches.id, subeId))
      .for("share");
    const o = s.magazaStokOzetleri;
    const satirlar = await tx.select().from(o).where(eq(o.branchId, subeId)).for("update");
    if (satirlar.some((r) => r.anahtar === g.anahtar)) return { tekrar: true };
    if (!sube || !stokSubesi(sube)) throw new KasaBelgeHatasi("perakende_degil");
    const gercek = satirlar.find((r) => !r.egitim) ?? null;
    const deneme = satirlar.find((r) => r.egitim) ?? null;
    const simdi = new Date();
    const yaz = async (egitim: boolean, deger: { an: Date; neden: string; gun: string | null; bakiyeler: [number, number][] | null; disarida: number }) => {
      const satir = { ...deger, kasaKimligi: g.kasa, anahtar: g.anahtar, updatedAt: simdi };
      await tx
        .insert(o)
        .values({ branchId: subeId, egitim, ...satir })
        .onConflictDoUpdate({ target: [o.branchId, o.egitim], set: satir });
    };
    const gecmis = async (action: string, detail: string) =>
      void (await tx.insert(s.activityLog).values({ userName: KASA_ADI, userId: null, action, detail: detail.slice(0, 500), via: currentVia(), branchId: subeId }));
    if (g.neden === "deneme_bitti") {
      const an = deneme && deneme.an > g.an ? deneme.an : g.an;
      await yaz(true, { an, neden: "deneme_bitti", gun: null, bakiyeler: null, disarida: 0 });
      await gecmis("Kasa denemeyi bitirdi", "Deneme kipinin stok özeti silindi");
      return { tekrar: false };
    }
    const hedef = g.egitim ? deneme : gercek;
    if (hedef && hedef.an.getTime() >= g.an.getTime()) return { tekrar: true };
    const bakiyeler = [...new Map(g.bakiyeler.map(([id, q]) => [id, q] as const))].sort((a, b) => a[0] - b[0]);
    await yaz(g.egitim, { an: g.an, neden: g.neden, gun: g.gun ?? null, bakiyeler, disarida: g.disarida ?? 0 });
    if (!g.egitim && deneme?.bakiyeler) {
      await tx.update(o).set({ bakiyeler: null, updatedAt: simdi }).where(and(eq(o.branchId, subeId), eq(o.egitim, true)));
    }
    const ne = g.neden === "gun_sonu" ? `gün sonu${g.gun ? ` ${g.gun}` : ""}` : "belge uygulaması";
    await gecmis(g.egitim ? "Kasa deneme stok özetini gönderdi" : "Kasa stok özetini gönderdi", `${ne}: ${bakiyeler.length} ürün${g.disarida ? `, ${g.disarida} ürün perakende kimliksiz` : ""}${!g.egitim && deneme?.bakiyeler ? "; deneme özeti silindi" : ""}`);
    return { tekrar: false };
  });
}

/** Şubenin stok özeti (KP-24'ün ekranı okuyacak): gerçek ve (silinmediyse) deneme; okunamazsa hata */
export async function stokOzeti(subeId: string, db: DB = getDb()): Promise<{ gercek: typeof s.magazaStokOzetleri.$inferSelect | null; deneme: typeof s.magazaStokOzetleri.$inferSelect | null }> {
  const rows = await db.select().from(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.branchId, subeId));
  return { gercek: rows.find((r) => !r.egitim) ?? null, deneme: rows.find((r) => r.egitim && r.bakiyeler !== null) ?? null };
}
