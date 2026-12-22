import "server-only";

import { asc, eq } from "drizzle-orm";

import { BELGE_EN_COK_BAYT, depoSeviyede, STOK_SOZLESME_SEVIYESI, type SiraAnahtari } from "@/lib/perakende/stok-kasa";
import { schema as s, type DB } from "@/server/db";

/**
 * Mağaza stok belgesinin kasaya giden biçimi (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Belge listesi `belgeler[]`):
 * belgenin alanları (konuşulan seviyeye göre: seviye 3'te belgenin yeri `depo` ve transferin hedefi `hedefDepo`), satırları
 * sözleşmenin dizi biçiminde ve listedeki sıra anahtarı. Belge listesi (src/server/perakende/
 * stok-kasa.ts) bununla yazar; veri katmanı (src/server/perakende/stok-belgesi.ts) bitir, tamamla ve onayda belgenin bu
 * biçimdeki boyunu denetler (`kasayaSigmaz`): en büyük belge de listenin tek sayfasına sığar. Yalnız mağaza şubesinin belgesi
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

/**
 * Belge sözleşmenin biçiminde (sözleşme › Belge listesi `belgeler[]`); yalnız sözleşmedeki alanlar. `v` konuşulan seviye: 3 ve
 * üstünde belgenin yeri (`depo`) ve transferin hedefi (`hedefDepo`) yalnız değer bir depoyken yazılır (Mağaza'da alan yok:
 * deposuz belge seviye 2'dekiyle bayt bayt aynı)
 */
export async function belgeCikti(tx: Tx, b: Belge, v: number): Promise<Record<string, unknown>> {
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
  return { ...out, ...(await satirlari(tx, b)) };
}

/** Belgenin kasaya giden biçimindeki boyu (bayt, sıkıştırmasız), panelin en yüksek seviyesindeki (en uzun) biçimiyle */
export async function kasaBoyu(tx: Tx, b: Belge): Promise<number> {
  return Buffer.byteLength(JSON.stringify(await belgeCikti(tx, b, STOK_SOZLESME_SEVIYESI)), "utf8");
}

/** Belge kasaya giden biçimde listenin tek sayfasına sığmıyor mu (`BELGE_EN_COK_BAYT`) */
export async function kasayaSigmaz(tx: Tx, b: Belge): Promise<boolean> {
  return (await kasaBoyu(tx, b)) > BELGE_EN_COK_BAYT;
}
