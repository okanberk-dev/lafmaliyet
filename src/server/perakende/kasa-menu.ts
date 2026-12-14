import "server-only";

import { asc, eq } from "drizzle-orm";

import type { PosMenuContent } from "@/lib/menu/pos-menu";
import { perakendeMenuIcerigi } from "@/lib/perakende/kasa-menu";
import { schema as s, type DB } from "@/server/db";

/**
 * Menü ucunda mağaza kalemi (KP-22): mağaza şubesinin kataloğunu okur ve kasaya giden içeriği kurar (saf kural
 * src/lib/perakende/kasa-menu.ts). Yalnız menü ucunun çekirdeği (src/server/asilpos/menu.ts › loadPosMenuContent) ve yalnız
 * iş türü perakende olan şube için çağırır: kafe şubesinde bu dosyaya inilmez, perakende tablosu okunmaz
 * (tests/perakende-kasa-menu-db.test.ts sorgu günlüğüyle). Kapısızdır: kimlik kasa anahtarının imzasından gelir, kişi yok.
 *
 * Okunan sütunlar açıkça seçilir: alış maliyeti ve KRA alanları sorguya hiç girmez. Arşivdeki ürün de okunur (kasaya
 * `onMenu: false` ile iner). Kasaya gönderilmeyen ürün (fiyatı 0, tanınmayan vergi kodu, Türkiye'de KDV'nin
 * kaynağı yok: `kdv_yok`) günlüğe düşer.
 */

type Exec = Pick<DB, "select">;

export async function perakendeKasaMenusu(db: Exec, sube: { id: string; country: string | null; locale: string | null }): Promise<PosMenuContent> {
  const t = s.perakendeUrunler;
  const rows = await db
    .select({
      id: t.id,
      ad: t.ad,
      barkod: t.barkod,
      sku: t.sku,
      grupKodu: t.grupKodu,
      nitelikler: t.nitelikler,
      kategoriYolu: t.kategoriYolu,
      satisBirimi: t.satisBirimi,
      fiyat: t.fiyat,
      listeFiyati: t.listeFiyati,
      vergiKodu: t.vergiKodu,
      aktif: t.aktif,
      arsivlendiAt: t.arsivlendiAt,
      rev: t.rev,
      updatedAt: t.updatedAt,
    })
    .from(t)
    .where(eq(t.branchId, sube.id))
    .orderBy(asc(t.id));
  const { content, atlanan } = perakendeMenuIcerigi(
    rows.map(({ arsivlendiAt, updatedAt, ...r }) => ({ ...r, arsivde: arsivlendiAt !== null, updatedAt: updatedAt.toISOString() })),
    sube,
  );
  if (atlanan.length) {
    console.warn(`[asilpos menu] sube=${sube.id} kasaya gitmeyen mağaza ürünü (${atlanan.length}): ${atlanan.slice(0, 20).map((x) => `${x.id}:${x.neden}`).join(",")}`);
  }
  return content;
}
