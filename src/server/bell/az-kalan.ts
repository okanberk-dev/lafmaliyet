import "server-only";

import { haberZilSatiri } from "@/lib/az-kalan-haberi";
import { kapsamIcerir, type BranchRow } from "@/lib/branches";
import { magazaDiliCoz, type Dil } from "@/lib/dil";
import { can } from "@/lib/roles";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { currentBranchScope, currentBranches } from "@/server/branch-scope";
import { defterAzKalanlari } from "@/server/data/defter-az-kalan";
import { getDb, type DB } from "@/server/db";
import { magazaAzKalanlari } from "@/server/perakende/az-kalan-haberi";

import { zilMagazalari } from "./magaza";

/**
 * Zilin azalan ürün satırları (docs/BILDIRIMLER.md › Azalan ürünler): Uyarılar başlığında, şube başına bir satır; ürün başına
 * satır yok. Kimlik haberin en yeni numarasından (src/lib/az-kalan-haberi.ts): okunan satır yeni bir ürün azalana ya da düzelen
 * yeniden azalana kadar okunmuş kalır; az kalan kalmayınca kalkar. Söylenen numara kayda yazılır.
 *
 * Mağaza: `zilMagazalari`nın kuralı (yönetici seçili kapsamın mağazaları, müdür kendi mağazası, personel hiçbiri); kapsamda
 * stoğu açık mağaza yoksa sorgu gitmez. Dil bakan kişinin, seçmemişse mağazanın
 */
export async function magazaAzKalanBell(user: Pick<CurrentUser, "role" | "branchId" | "locale">, db: DB = getDb(), kutukOku: () => Promise<BranchRow[]> = currentBranches): Promise<PanelNotification[]> {
  if (!can(user.role, "stok.onay")) return [];
  const magazalar = await zilMagazalari(user, kutukOku);
  const dili = new Map(magazalar.map((b) => [b.id, magazaDiliCoz(user, b.locale)]));
  return (await magazaAzKalanlari(db, magazalar)).map((h) => haberZilSatiri(h, dili.get(h.subeId) ?? "tr"));
}

/** Kafe: seçili kapsamda sürekli stoğu açık şubelerin defter uyarısı. Çağıran yönetici zilidir (müdüre ve personele gitmez) */
export async function defterAzKalanBell(dil: Dil = "tr", db: DB = getDb(), now = new Date()): Promise<PanelNotification[]> {
  const [scope, subeler] = await Promise.all([currentBranchScope(), currentBranches()]);
  return (await defterAzKalanlari(subeler.filter((b) => kapsamIcerir(scope, b.id)), db, now)).map((h) => haberZilSatiri(h, dil));
}
