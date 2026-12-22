import "server-only";

import { raporBaslangici } from "@/lib/kasa-gunden-gune";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { loadBranchSwitchDay } from "@/server/pos/tills";

/**
 * Kasanın raporunun beklendiği ilk gün (kural: src/lib/kasa-gunden-gune.ts raporBaslangici): Kasa raporu'nun "Rapor
 * girilmedi" listesi ve sayacı, personelin "Girilmemiş günler"i, Bugün ve zil aynı günü okur. `ilkKayit` kafenin ilk kasa
 * kaydının günüdür; verilmezse kafede sınır yok
 */
export async function kasaRaporBaslangici(branchId: string, ilkKayit?: string | null): Promise<string | null> {
  const db = getDb();
  const sube = (await listBranches(db)).find((b) => b.id === branchId);
  if (!sube) return null;
  if (ilkKayit === undefined && !kimlikZorunlu(sube)) return null;
  const gecis = await loadBranchSwitchDay(branchId, db);
  return raporBaslangici(sube, gecis, ilkKayit);
}

/**
 * Bugün'ün, zilin ve sabah e-postasının "dünkü rapor girilmedi" sınırı: kasanın ilk raporu (`ilkRapor`; hiç yoksa null, rapor beklenmez) ile
 * raporun beklendiği ilk günün geç olanı. Başlangıç okunamazsa ilk rapor (bugünkü kural)
 */
export async function ilkBeklenenGun(branchId: string, ilkRapor: string | null): Promise<string | null> {
  if (ilkRapor === null) return null;
  const baslangic = await kasaRaporBaslangici(branchId, ilkRapor).catch(() => null);
  return baslangic !== null && baslangic > ilkRapor ? baslangic : ilkRapor;
}
