import "server-only";

import { eq } from "drizzle-orm";

import type { AsilposBranchData } from "@/components/sube-islemleri/kasa-anahtari";
import { ASILPOS_GROUP, BRANCH_SETTING_GROUPS } from "@/lib/branch-settings/groups";
import { branchDeleteError, type BranchRow } from "@/lib/branches";
import { ASILPOS_SWITCH_MAX_AHEAD, ASILPOS_SWITCH_MIN, switchEffects } from "@/lib/asilpos/switch";
import type { GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import type { KasaDurumu } from "@/lib/asilpos/kasa-durumu";
import { uzaktanDurumu, type UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";
import { businessDate } from "@/lib/cash-report";
import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { addDays } from "@/lib/reminders";
import { posKeyState } from "@/server/asilpos/branch";
import { loadKasaDurumu, loadSerbestBilgileri } from "@/server/asilpos/kasa-durumu";
import { branchSettingsCloseError, resolveBranchSetting } from "@/server/branch-settings";
import { branchUsageCount, listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { gecisStokDurumu } from "@/server/perakende/gecis-stok";
import { loadPosTillIds } from "@/server/pos/tills";

/** Geçiş günü formunun verisi (src/components/sube-islemleri/gecis-gunu.tsx) */
export interface GecisGunuVerisi {
  effects: string[];
  value: string | null;
  today: string;
  min: string;
  max: string;
  /** Şubenin anahtarı kullanılabilir mi (değilse onay penceresi "bağlantı kurulmadı" der) */
  linked: boolean;
  /** Mağazanın stoğu (Mağaza 0'ken ya da onay bekleyen sayım varken pencere uyarır); kafede ve stoğu kapalı mağazada yok */
  stok?: GecisStokDurumu;
}

export interface SubeIslemVerisi {
  branch: BranchRow;
  /** Bütün şubeler (ekran kapatma ve tür kurallarını sunucuyla aynı işlevle önceden söyler: branchChangeError) */
  rows: BranchRow[];
  /** Fiziksel şubenin kasa durumu; online kanalda null */
  kasa: KasaDurumu | null;
  /** Kasaya giden AsilPOS Uzaktan anahtarının durumu (değeri değil); online kanalda ve Silinenler'de null */
  uzaktan: UzaktanDurumu | null;
  /** Son CANLI_GUN günde kasadan gün sonu geldi (canlı şube, bugün Marina): yıkıcı işlemlerde belirgin uyarı */
  canli: boolean;
  /**
   * Silinemiyorsa nedeni (deleteBranch'in kuralı: sabit kayıt, ayarı başka şubece kullanılan şube). Kaydı olan şube silinemez
   * değildir: Silinenler'e taşınır (`kayit` > 0; src/lib/sube-silme.ts silmeYolu)
   */
  silinemez: string | null;
  /** Şubeye yazılmış kayıt sayısı (branchUsageCount): 0 ise hemen silinir, değilse Silinenler'e taşınır */
  kayit: number;
  /** Silinenler'deki şubeyi taşıyan (asıl yöneticinin o anki adı); silinmemiş şubede yok */
  silen?: string | null;
  /** Kasa anahtarı kartı: kasası AsilPOS olan ya da AsilPOS kurulumu yapılmış şubede; yoksa null */
  asilpos: AsilposBranchData | null;
  /** Kasası artık AsilPOS olmayan şubede kalan, panelde saklı eski anahtar (yalnız silinir) */
  eskiAnahtar: boolean;
  /** Geçiş günü: yalnız kasası AsilPOS olan şubede (sunucu da yalnız orada yazar); yoksa null */
  gecis: GecisGunuVerisi | null;
  /**
   * Franchise sahibinin adı ve e-postası (Şube tipi kartı; konsol yalnız asıl yöneticiye açık). Yalnız franchise şubede,
   * yoksa null. Şube listesine (listBranches, istemci bileşenlerine de gider) girmez: ayrı okunur ve yalnız bu kartta
   */
  sahip: { ad: string | null; eposta: string | null } | null;
}

/**
 * Yönetim konsolu › Şubeler ve kasalar › şube (/yonetim/sube/[id]; docs/SUBE.md › Şube işlemleri): bir şubenin açık /
 * kapalı durumu, türü, kasa programı, silinip silinemeyeceği, kasa durumu, canlı mı, AsilPOS'a geçiş günü ve kasa
 * anahtarının durumu. Anahtarın kendisi dönmez (yalnız kaynağı ve sorunu). Yalnız okur: anahtar üretmez, kasanın
 * çağırdığı uçlara dokunmaz. Ölçütler ladmin'in Şube ayarları sayfasıyla ve sunucu eylemleriyle aynı (kasası AsilPOS ya
 * da kurulumu yapılmış şubede kasa anahtarı kartı; geçiş günü yalnız kasası AsilPOS olanda). Yetki denetimi burada değil:
 * çağıran sayfa requireYonetim ister. `dil`: geçiş günü penceresinin maddeleri. Şube yoksa null
 */
export async function subeIslemVerisi(id: string, db: DB = getDb(), now: Date = new Date(), dil: Dil = VARSAYILAN_DIL): Promise<SubeIslemVerisi | null> {
  const rows = await listBranches(db);
  const branch = rows.find((b) => b.id === id);
  if (!branch) return null;
  const sahip = branch.ownership === "franchise" ? await sahipBilgisi(db, id) : null;
  const kayit = await branchUsageCount(db, id);
  // Silinenler'deki şubenin sayfası yalnız Silinenler durumunu gösterir (geri al; kalıcı silme): kasa ve ayar okunmaz
  if (branch.deletedAt) {
    const [row] = await db.select({ by: s.branches.deletedBy }).from(s.branches).where(eq(s.branches.id, id)).limit(1);
    return { branch, rows, kasa: null, uzaktan: null, canli: false, silinemez: null, kayit, silen: row?.by ?? null, asilpos: null, eskiAnahtar: false, gecis: null, sahip };
  }
  const silinemez = branchDeleteError(branch, 0) ?? (await branchSettingsCloseError(db, branch, BRANCH_SETTING_GROUPS));
  if (branch.kind !== "fiziksel") return { branch, rows, kasa: null, uzaktan: null, canli: false, silinemez, kayit, asilpos: null, eskiAnahtar: false, gecis: null, sahip };

  const [{ ids: tillIds }, [installed], setting, kasa, serbest] = await Promise.all([
    loadPosTillIds(db, now.getTime(), true),
    db.select({ id: s.asilposInstalls.id }).from(s.asilposInstalls).where(eq(s.asilposInstalls.branchId, id)).limit(1),
    resolveBranchSetting(ASILPOS_GROUP, id, db),
    loadKasaDurumu(id, db, now),
    loadSerbestBilgileri([id], db, now),
  ]);
  const till = tillIds.includes(id);
  const asilposHere = till || Boolean(installed);
  const stored = setting.secrets.secret ?? "none";
  const key = asilposHere ? await posKeyState(id, db) : null;
  const asilpos: AsilposBranchData | null = key
    ? {
        branchId: id,
        switchDay: setting.value.switchDay,
        stored,
        source: key.source,
        problem: key.problem,
        envName: key.envName,
        sourceModpos: branch.posSource !== "asilpos",
        till,
        legacy: id === LEGACY_POS_BRANCH_ID,
      }
    : null;
  const today = businessDate(now);
  const stok = till && key ? await gecisStokDurumu(branch, db) : null;
  const gecis: GecisGunuVerisi | null =
    till && key
      ? {
          effects: switchEffects({
            branchName: branch.name,
            modposNames: rows.filter((b) => b.active && b.kind === "fiziksel" && b.posSource === "modpos").map((b) => b.name),
            stockEstimate: true,
            isTuru: branch.businessType,
            dil,
          }),
          value: setting.value.switchDay,
          today,
          min: ASILPOS_SWITCH_MIN,
          max: addDays(today, ASILPOS_SWITCH_MAX_AHEAD),
          linked: key.problem === null,
          ...(stok ? { stok } : {}),
        }
      : null;
  return {
    branch,
    rows,
    kasa,
    uzaktan: uzaktanDurumu({ id: branch.id, country: branch.country, businessType: branch.businessType }),
    canli: serbest[id]?.canli ?? false,
    silinemez,
    kayit,
    asilpos,
    eskiAnahtar: !asilposHere && stored !== "none",
    gecis,
    sahip,
  };
}

/** Franchise sahibinin iletişimi (yalnız bu sayfa okur; şube listesinde yok) */
async function sahipBilgisi(db: DB, id: string): Promise<{ ad: string | null; eposta: string | null }> {
  const [row] = await db.select({ ad: s.branches.ownerName, eposta: s.branches.ownerEmail }).from(s.branches).where(eq(s.branches.id, id)).limit(1);
  return { ad: row?.ad ?? null, eposta: row?.eposta ?? null };
}
