import "server-only";

import { and, eq, inArray, isNull, notInArray, sql, type SQL } from "drizzle-orm";

import { posMatchKey } from "@/lib/calc/pos-paste";
import { closedMonthsLocked } from "@/server/closed-period";
import { schema as s, type DB } from "@/server/db";

import { yabanciHaric, yabanciSubeler } from "./ad-esleme";

/**
 * Ürünsüz AsilPOS satırlarının sonradan bağlanması (docs/ASILPOS.md › Günlük satış; denetim E-33). Ürün gün sonu
 * yazılırken bir kez bulunur (resolvePosLine); bulunamayan satır ürünsüz saklanır. Sonradan ürün sitenin kalemine
 * bağlanınca (Ürünler › Site menüsü) ya da POS adı bir ürüne eşleştirilince (Satışlar) o satırlar burada, AsilPOS günü
 * yeniden göndermeden bağlanır. Yalnız ürünsüz ve hizmet olmayan satırlara dokunulur: bağlı satırın ürünü değişmez.
 * Çağıran işlemin içinde çalışır (eşleştirmeyle aynı işlem). Kapalı ayların (Ayarlar › Dönem kapanışı) satırlarına dokunulmaz:
 * kapalı ayın maliyeti değişmesin (L7); liste kapanışla sıraya girerek aynı işlemde okunur (closedMonthsLocked).
 * Para birimi ana para birimi olmayan şubenin (Kenya) satırına da dokunulmaz (P7; src/lib/ad-esleme.ts): sitenin kalemi ve
 * ad hafızası Türkiye'nin ürünlerine çıkar, o satır ürünsüz kalır. Böyle şube yokken koşul yok. Perakende kimliği taşıyan
 * mağaza satırı (KP-20b, `perakende_kimligi` dolu; kataloğa bağlı, reddedilen ya da bağı düşmüş; Türkiye mağazasında da)
 * eşleşmemiş sayılmaz ve panelin ürününe bağlanmaz (veritabanı da izin vermez: pos_daily_sales_perakende_kimligi_ck; süzgeç
 * olmasa kısıt bütün eşleştirmeyi düşürürdü).
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Satırın günü kapalı ayda değil (kapalı ay yoksa koşul yok) */
async function openMonthsOnly(tx: DB | Tx): Promise<SQL | undefined> {
  const closed = await closedMonthsLocked(tx);
  return closed.length ? notInArray(sql`left(${s.posDailySales.date}, 7)`, closed) : undefined;
}

/** Sitenin kalemine ve boyuna bağlanan ürünler: o kalem ve boyla gelmiş ürünsüz satırlar ürüne bağlanır. Dönen: satır sayısı */
export async function rematchPosSalesBySite(tx: DB | Tx, links: readonly { productId: number; siteMenuId: string; slot: "M" | "L" }[]): Promise<number> {
  const d = s.posDailySales;
  if (!links.length) return 0;
  const open = await openMonthsOnly(tx);
  const yabanci = yabanciHaric(d.branchId, await yabanciSubeler(tx));
  let n = 0;
  for (const l of links) {
    const done = await tx
      .update(d)
      .set({ productId: l.productId })
      .where(and(isNull(d.productId), eq(d.isService, false), isNull(d.perakendeKimligi), eq(d.siteMenuId, l.siteMenuId), eq(d.slot, l.slot), open, yabanci))
      .returning({ id: d.id });
    n += done.length;
  }
  return n;
}

/**
 * POS adı eşleştirmesi (pos_mappings): adı aynı anahtara (posMatchKey: büyük / küçük harf, I / İ ve boşluk farkı yok)
 * düşen ürünsüz satırlar eşleştirmenin ürününe ya da hizmete bağlanır. Eşleştirme kaldırılınca (ürün yok, hizmet değil)
 * hiçbir şey yapılmaz. Hafıza tektir (şubesiz); Türk lirası şubelerinin satırları bağlanır, yabancı para birimli şubeninki
 * değil (P7). Dönen: satır sayısı
 */
export async function rematchPosSalesByName(tx: DB | Tx, posName: string, target: { productId: number | null; isService: boolean }): Promise<number> {
  if (target.productId === null && !target.isService) return 0;
  const d = s.posDailySales;
  const key = posMatchKey(posName);
  const openMonths = await openMonthsOnly(tx);
  const yabanci = yabanciHaric(d.branchId, await yabanciSubeler(tx));
  const open = await tx.select({ id: d.id, posName: d.posName }).from(d).where(and(isNull(d.productId), eq(d.isService, false), isNull(d.perakendeKimligi), openMonths, yabanci));
  const ids = open.filter((r) => posMatchKey(r.posName) === key).map((r) => r.id);
  if (!ids.length) return 0;
  const done = await tx
    .update(d)
    .set({ productId: target.isService ? null : target.productId, isService: target.isService })
    .where(and(inArray(d.id, ids), isNull(d.productId), eq(d.isService, false)))
    .returning({ id: d.id });
  return done.length;
}
