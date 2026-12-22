import "server-only";

import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { schema as s, type DB } from "@/server/db";

type Exec = Pick<DB, "selectDistinct">;

/**
 * Geri almayla arşivlenmiş ve o günden beri dokunulmamış ürünler (günlükteki `geri_rev` ürünün rev'ine eşit). İçe aktarma
 * dosyada geçerse arşivden alır; stok belgesi ve sayım, içe aktarma hiç yapılmamış gibi bu ürünü tanımaz (okutması ürününü
 * bekler). Sonradan elle değişen ya da elle arşivlenen ürünün rev'i farklıdır, küme dışında kalır. `ids` verilirse yalnız onlar
 */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function geriArsivlenenOku(db: Exec, subeId: string, ids?: readonly number[]): Promise<Set<number>> {
  const u = s.perakendeUrunler;
  const k = s.perakendeIceAktarmaUrunleri;
  const out = new Set<number>();
  const partiler = ids ? Array.from({ length: Math.ceil(ids.length / 5000) }, (_, i) => ids.slice(i * 5000, (i + 1) * 5000)) : [undefined];
  for (const parti of partiler) {
    for (const r of await db
      .selectDistinct({ id: u.id })
      .from(u)
      .innerJoin(k, and(eq(k.urunId, u.id), eq(k.geriAlma, "arsivlendi"), eq(k.geriRev, u.rev)))
      .where(and(eq(u.branchId, subeId), isNotNull(u.arsivlendiAt), parti && inArray(u.id, parti))))
      out.add(r.id);
  }
  return out;
}
