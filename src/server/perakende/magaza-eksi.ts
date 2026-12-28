import "server-only";

import { and, eq } from "drizzle-orm";

import { type BranchFeature } from "@/lib/branch-features";
import { depoBakiyeleriOku } from "@/lib/perakende/ic-depo";
import { magazaEksi, type MagazaEksi } from "@/lib/perakende/magaza-eksi";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { getDb, schema as s, type DB } from "@/server/db";

import { magazayiBekleyenler } from "./bekleyen-belge";

/**
 * Özetin satırından Mağaza'da eksiye düşen ürünler ve onlara mal getiren, kasayı bekleyen belgeler (Bugün'ün mağaza kartı ve Stok
 * özeti). İç depolar kapalıysa (`icdepo` false) Stok özeti yer ayırmaz: sayı da toplamdan (`ozetDepolari`'nın kuralı). Belgeler yalnız eksiye
 * düşen ürün varken okunur
 */
export async function eksiVeBekleyenler(subeId: string, ozet: { bakiyeler: unknown; depoBakiyeleri: unknown }, icdepo: boolean, db: DB = getDb()): Promise<MagazaEksi | null> {
  const bakiyeler = bakiyeleriOku(ozet.bakiyeler);
  const depolar = icdepo ? depoBakiyeleriOku(ozet.depoBakiyeleri) : null;
  return magazaEksi(bakiyeler, depolar) && magazaEksi(bakiyeler, depolar, await magazayiBekleyenler(subeId, icdepo, db));
}

/**
 * Mağaza'da eksiye düşen ürünler, kasanın son gerçek özetinden ve anıyla (Bugün'ün mağaza kartı). Yoksa null. Kapısız iç okuma:
 * çağıran yalnız yetkilide (`stok.onay`) ve stoğu açık mağazada okur. Yeni istek yok: kasa bu özeti zaten gönderir
 */
export async function magazaEksiOku(subeId: string, features: readonly BranchFeature[], db: DB = getDb()): Promise<(MagazaEksi & { an: string }) | null> {
  const o = s.magazaStokOzetleri;
  const [r] = await db.select({ an: o.an, bakiyeler: o.bakiyeler, depoBakiyeleri: o.depoBakiyeleri }).from(o).where(and(eq(o.branchId, subeId), eq(o.egitim, false)));
  const eksi = r ? await eksiVeBekleyenler(subeId, r, features.includes("icdepo"), db) : null;
  return eksi && { ...eksi, an: r.an.toISOString() };
}
