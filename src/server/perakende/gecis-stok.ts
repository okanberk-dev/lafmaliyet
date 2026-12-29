import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { bekleyenOf, stokDurumuOf, type GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import { hasFeature } from "@/lib/branch-features";
import { BRANCH_PARAM, type BranchRow } from "@/lib/branches";
import { bekleyenYolu } from "@/lib/perakende/bekleyen-belge";
import { panelUrl } from "@/lib/yonetim-host";
import { getDb, schema as s, type DB } from "@/server/db";

import { magazayiBekleyenler } from "./bekleyen-belge";
import { denemeUyarisiOku } from "./deneme-uyarisi";
import { stokOzeti, stokSubesi } from "./stok-kasa";

/**
 * Geçiş günü penceresinin stok durumu (kural src/lib/asilpos/gecis-stok.ts). Yalnız okur, kapısı yok: konsolun sayfası
 * yönetim oturumunu ister. Kafede ve stoğu kapalı mağazada sorgusuz null. Deneme özeti yalnız kayıtlı kasa denemedeyken (o zaman
 * gerçeğinden yenidir) ya da gerçek özet yokken okunur: şubedeki ikinci bir kasanın denemesi canlı kasanın stoğu değildir. Bekleyen
 * belgeler yalnız Mağaza'nın stoğu 0'ken okunur
 */
export async function gecisStokDurumu(sube: Pick<BranchRow, "id" | "country" | "kind" | "active" | "businessType" | "features">, db: DB = getDb()): Promise<GecisStokDurumu | null> {
  if (!stokSubesi(sube)) return null;
  const b = s.magazaStokBelgeleri;
  const [ozet, sayimlar, deneme] = await Promise.all([
    stokOzeti(sube.id, db),
    db
      .select({ id: b.id })
      .from(b)
      .where(and(eq(b.branchId, sube.id), eq(b.tur, "sayim"), eq(b.durum, "incelemede")))
      .orderBy(asc(b.id)),
    denemeUyarisiOku(sube, db),
  ]);
  const icdepo = hasFeature(sube, "icdepo");
  const durum = stokDurumuOf(deneme || !ozet.gercek ? (ozet.deneme ?? ozet.gercek) : ozet.gercek, icdepo);
  const bekleyen = durum?.magazaUrun === 0 ? bekleyenOf(durum.depoAdet, await magazayiBekleyenler(sube.id, icdepo, db)) : null;
  return {
    ulke: sube.country ?? null,
    ozet: durum,
    sayimlar: sayimlar.map((x) => x.id),
    ...(bekleyen ? { bekleyen: { ...bekleyen, adres: `${panelUrl()}${bekleyenYolu(bekleyen.belgeler)}?${BRANCH_PARAM}=${encodeURIComponent(sube.id)}` } } : {}),
    denemede: deneme,
  };
}
