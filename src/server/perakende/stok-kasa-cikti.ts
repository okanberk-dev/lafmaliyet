import "server-only";

import { asc, eq, sql } from "drizzle-orm";

import { BELGE_EN_COK_BAYT, depoSeviyede, STOK_SOZLESME_SEVIYESI, type SiraAnahtari } from "@/lib/perakende/stok-kasa";
import { schema as s, type DB } from "@/server/db";

/**
 * Mağaza stok belgesinin kasaya giden biçimi (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Belge listesi `belgeler[]`):
 * belgenin alanları (konuşulan seviyeye göre: seviye 3'te belgenin yeri `depo` ve transferin hedefi `hedefDepo`), satırları
 * sözleşmenin dizi biçiminde ve listedeki sıra anahtarı. Belge listesi (src/server/perakende/
 * stok-kasa.ts) bununla yazar; veri katmanı (src/server/perakende/stok-belgesi.ts) bitir, tamamla ve onayda belgenin bu
 * biçimdeki boyunu denetler (`kasayaSigmaz`): en büyük belge de listenin tek sayfasına sığar. Uygulanan belgelerin okuması
 * (src/server/perakende/stok-devir.ts) aynı biçime uygulama bilgisini ekler (`arsivCikti`). Yalnız mağaza şubesinin belgesi
 * için çağrılır; kafe şubesinde hiçbir yoldan gelinmez.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Belge = typeof s.magazaStokBelgeleri.$inferSelect;

const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Belgenin listedeki sıra anahtarı: mal kabul, çıkış ve transfer önce (onay anına göre), sonra sayım (eskisi önce) */
export function siraAnahtari(b: Pick<Belge, "id" | "tur" | "onaylandiAt">): SiraAnahtari {
  return b.tur === "sayim" ? { grup: 1, an: 0, id: b.id } : { grup: 0, an: b.onaylandiAt?.getTime() ?? 0, id: b.id };
}

export interface CiktiSatiri {
  belgeId: number;
  urunId: number;
  barkod: string | null;
  sku: string | null;
  sayilan: number;
  ilk: Date | null;
  son: Date | null;
  sayilmadi: boolean;
  kasadaYok: boolean;
  karar: string | null;
  fark: number | null;
  beklenen: number | null;
  /** Bölüm sayımında kasanın sayım anında deponun tamamında beklediği adet; öbür belgelerde boş */
  kasaBekledi: number | null;
  uygulanmadi: string | null;
}

/** Belgelerin satırları tek sorguda, belge başına ürün kimliğine göre; satırı olmayan belgenin girdisi yok */
export async function ciktiSatirlari(tx: Pick<Tx, "select">, belgeler: readonly number[]): Promise<Map<number, CiktiSatiri[]>> {
  const m = new Map<number, CiktiSatiri[]>();
  if (!belgeler.length) return m;
  const sr = s.magazaStokBelgeSatirlari;
  const u = s.perakendeUrunler;
  const rows = await tx
    .select({
      belgeId: sr.belgeId,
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
      kasaBekledi: sql<number | null>`coalesce(${sr.bolumHesabi}->>'duzeltilen', ${sr.bolumHesabi}->>'beklenen')::int`,
      uygulanmadi: sr.uygulanmadi,
    })
    .from(sr)
    .innerJoin(u, eq(u.id, sr.urunId))
    .where(sql`${sr.belgeId} = any(${`{${belgeler.join(",")}}`}::int[])`)
    .orderBy(asc(sr.belgeId), asc(sr.urunId));
  for (const r of rows) {
    const x = m.get(r.belgeId);
    if (x) x.push(r);
    else m.set(r.belgeId, [r]);
  }
  return m;
}

/** Belgenin satırları sözleşmenin dizi biçiminde (konumlar sabit; ürün kimliğine göre) */
function satirlari(b: Belge, rows: readonly CiktiSatiri[]): { satirlar: unknown[][]; sifirla?: unknown[][] } {
  if (b.tur !== "sayim") return { satirlar: rows.filter((r) => r.sayilan > 0).map((r) => [r.urunId, r.barkod, r.sku, r.sayilan]) };
  if (b.durum === "kasada") {
    return {
      satirlar: rows.filter((r) => !r.sayilmadi && (r.ilk ?? r.son)).map((r) => [r.urunId, r.barkod, r.sku, r.sayilan, ms(r.ilk ?? r.son), ms(r.son ?? r.ilk)]),
    };
  }
  // Onaylı sayım: yalnız onaylanan satırlar (sayılan, kasada karşılığı olan, reddedilmemiş, farkı gelmiş); sıfırlanacaklar ayrı.
  // Bölüm sayımının adedi yalnız bölümlerinkidir: kasaya deponun yeni toplamı (beklenen + fark) gider. Sayılmayan ürünün bitişten
  // sonra belgeyle çıkan malı bitişte oradaydı: sıfırlanmaz, o adetle bitiş anında sayılmış gider (sayim-belgeleri.ts)
  const sifirlanir = (r: CiktiSatiri) => b.sayilmayanlar === "sifirla" && r.sayilmadi && r.karar !== "ret" && r.beklenen !== null;
  const kalan = (r: CiktiSatiri) => (r.fark === null ? 0 : r.beklenen! + r.fark);
  const satirlar = rows.flatMap((r) => {
    if (r.sayilmadi) return sifirlanir(r) && kalan(r) > 0 ? [[r.urunId, r.barkod, r.sku, kalan(r), ms(b.bittiAt), r.fark]] : [];
    if (r.kasadaYok || r.karar === "ret" || r.fark === null) return [];
    return [[r.urunId, r.barkod, r.sku, r.kasaBekledi === null ? r.sayilan : r.kasaBekledi + r.fark, ms(r.ilk ?? r.son), r.fark]];
  });
  if (b.sayilmayanlar !== "sifirla") return { satirlar };
  return { satirlar, sifirla: rows.filter((r) => sifirlanir(r) && !(kalan(r) > 0)).map((r) => [r.urunId, r.barkod, r.sku, r.beklenen]) };
}

/**
 * Belge sözleşmenin biçiminde (sözleşme › Belge listesi `belgeler[]`); yalnız sözleşmedeki alanlar. `v` konuşulan seviye: 3 ve
 * üstünde belgenin yeri (`depo`) ve transferin hedefi (`hedefDepo`) yalnız değer bir depoyken yazılır (Mağaza'da alan yok:
 * deposuz belge seviye 2'dekiyle bayt bayt aynı)
 */
export async function belgeCikti(tx: Tx, b: Belge, v: number): Promise<Record<string, unknown>> {
  return belgeBicimi(b, (await ciktiSatirlari(tx, [b.id])).get(b.id) ?? [], v);
}

function belgeBicimi(b: Belge, rows: readonly CiktiSatiri[], v: number): Record<string, unknown> {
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
  if (depoSeviyede(v)) {
    if (b.depoId != null) out.depo = b.depoId;
    if (b.tur === "transfer" && b.hedefDepoId != null) out.hedefDepo = b.hedefDepoId;
  }
  return { ...out, ...satirlari(b, rows) };
}

/**
 * Onaylanmış belgenin arşiv biçimi (sözleşme › Denemenin devri `uygulananlar`): listedeki onaylı belgenin biçimi, belgenin
 * bugünkü durumu ve uygulama bilgisi. Uygulanmamış belgede `uygulandi` yok. `reddedilen` yalnız sayımda: yetkilinin onaylamadığı
 * satırlar. `uygulanmayan`: kasanın deftere yazmadığı satırlar, kasada karşılığı olmayan sayılmış ürünler dahil
 */
export function arsivCikti(b: Belge, rows: readonly CiktiSatiri[], v: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...belgeBicimi({ ...b, durum: "onaylandi" }, rows, v), durum: b.durum, egitim: b.egitim === true };
  if (b.durum === "uygulandi") out.uygulandi = iso(b.uygulandiAt);
  if (b.tur === "sayim") out.reddedilen = rows.filter((r) => r.karar === "ret").map((r) => [r.urunId, r.barkod, r.sku, r.sayilan]);
  out.uygulanmayan = rows.flatMap((r) => (r.uygulanmadi ? [[r.urunId, r.uygulanmadi]] : r.kasadaYok && r.karar !== "ret" ? [[r.urunId, "urun_yok"]] : []));
  return out;
}

/** Belgenin kasaya giden biçimindeki boyu (bayt, sıkıştırmasız), panelin en yüksek seviyesindeki (en uzun) biçimiyle */
export async function kasaBoyu(tx: Tx, b: Belge): Promise<number> {
  return Buffer.byteLength(JSON.stringify(await belgeCikti(tx, b, STOK_SOZLESME_SEVIYESI)), "utf8");
}

/** Belge kasaya giden biçimde listenin tek sayfasına sığmıyor mu (`BELGE_EN_COK_BAYT`) */
export async function kasayaSigmaz(tx: Tx, b: Belge): Promise<boolean> {
  return (await kasaBoyu(tx, b)) > BELGE_EN_COK_BAYT;
}
