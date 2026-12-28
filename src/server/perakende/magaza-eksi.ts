import "server-only";

import { and, eq } from "drizzle-orm";

import { type BranchFeature } from "@/lib/branch-features";
import { depoBakiyeleriOku } from "@/lib/perakende/ic-depo";
import { magazaEksi, type MagazaEksi } from "@/lib/perakende/magaza-eksi";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Mağaza'da eksiye düşen ürünler, kasanın son gerçek özetinden ve anıyla (Bugün'ün mağaza kartı). Yoksa null. Kapısız iç okuma:
 * çağıran yalnız yetkilide (`stok.onay`) ve stoğu açık mağazada okur. İç depolar kapalıysa Stok özeti yer ayırmaz: sayı da
 * toplamdan (`ozetDepolari`'nın kuralı). Yeni istek yok: kasa bu özeti zaten gönderir
 */
export async function magazaEksiOku(subeId: string, features: readonly BranchFeature[], db: DB = getDb()): Promise<(MagazaEksi & { an: string }) | null> {
  const o = s.magazaStokOzetleri;
  const [r] = await db.select({ an: o.an, bakiyeler: o.bakiyeler, depolar: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
  const eksi = r ? magazaEksi(bakiyeleriOku(r.bakiyeler), features.includes("icdepo") ? depoBakiyeleriOku(r.depolar) : null) : null;
  return eksi && { ...eksi, an: r.an.toISOString() };
}
