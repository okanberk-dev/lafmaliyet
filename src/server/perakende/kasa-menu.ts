import "server-only";

import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { STORE_VAT_GROUP } from "@/lib/branch-settings/groups";
import type { PosMenuContent } from "@/lib/menu/pos-menu";
import { perakendeMenuIcerigi } from "@/lib/perakende/kasa-menu";
import { kasaRafMetni } from "@/lib/perakende/raf-yeri";
import { schema as s, type DB } from "@/server/db";

import { azVarsayilaniOku } from "./az-kalan";
import { rafYerleri } from "./raf-yeri";

/**
 * Menü ucunda mağaza kalemi (KP-22): mağaza şubesinin kataloğunu okur ve kasaya giden içeriği kurar (saf kural
 * src/lib/perakende/kasa-menu.ts). Yalnız menü ucunun çekirdeği (src/server/asilpos/menu.ts › loadPosMenuContent) ve yalnız
 * iş türü perakende olan şube için çağırır: kafe şubesinde bu dosyaya inilmez, perakende tablosu okunmaz
 * (tests/perakende-kasa-menu-db.test.ts sorgu günlüğüyle). Kapısızdır: kimlik kasa anahtarının imzasından gelir, kişi yok.
 *
 * Okunan sütunlar açıkça seçilir: alış maliyeti ve KRA alanları sorguya hiç girmez. Arşivdeki ürün de okunur (kasaya
 * `onMenu: false` ile iner). Mağazanın varsayılan KDV'si (şube ayarı `magaza.kdv`, sahibin kararı 14 Aralık 2026) aynı
 * yerde tek ek okumayla, mağazanın az kalan eşiği (`magaza.az-kalan`) bir okumayla daha gelir; yalnız bu dalda, kafede hiç. Grubun adı sorguya düz yazılır: sorgu günlüğünde görünsün
 * (tests/perakende-kasa-menu-db.test.ts kafe dalında bu okumanın olmadığını adıyla arar). Kasaya gönderilmeyen ürün (fiyatı
 * 0, tanınmayan vergi kodu, Türkiye'de oran seçilmemiş: `kdv_yok`) günlüğe düşer.
 *
 * Ürünlerin son bilinen yeri (./raf-yeri.ts) bütün katalog için bir kez okunur; stok ve iç depolar özelliğini kendisi sorar,
 * loadPosMenuContent'in ortak şube okuması değişmez.
 */

type Exec = DB;

export async function perakendeKasaMenusu(db: Exec, sube: { id: string; country: string | null; locale: string | null }): Promise<PosMenuContent> {
  const t = s.perakendeUrunler;
  const bs = s.branchSettings;
  const [rows, ayar, az, yerler] = await Promise.all([
    db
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
        azEsigi: t.azEsigi,
      })
      .from(t)
      .where(eq(t.branchId, sube.id))
      .orderBy(asc(t.id)),
    // Grubun adı sabit (harf ve nokta; istemciden gelmez): düz yazılır
    db
      .select({ value: bs.value })
      .from(bs)
      .where(and(eq(bs.branchId, sube.id), sql`${bs.grp} = ${sql.raw(`'${STORE_VAT_GROUP.id}'`)}`, isNull(bs.sameAs))),
    azVarsayilaniOku(db, sube.id),
    rafYerleri(db, sube.id, null),
  ]);
  const deger = ayar[0]?.value;
  const vergiVarsayilani = STORE_VAT_GROUP.read(deger && typeof deger === "object" && !Array.isArray(deger) ? (deger as Record<string, unknown>) : {}, {}).varsayilan;
  const { content, atlanan } = perakendeMenuIcerigi(
    rows.map(({ arsivlendiAt, updatedAt, ...r }) => ({ ...r, arsivde: arsivlendiAt !== null, updatedAt: updatedAt.toISOString(), raf: kasaRafMetni(yerler.get(r.id) ?? []) })),
    { ...sube, vergiVarsayilani, azVarsayilan: az.secildi ? az.esik : null },
  );
  if (atlanan.length) {
    console.warn(`[asilpos menu] sube=${sube.id} kasaya gitmeyen mağaza ürünü (${atlanan.length}): ${atlanan.slice(0, 20).map((x) => `${x.id}:${x.neden}`).join(",")}`);
  }
  return content;
}
