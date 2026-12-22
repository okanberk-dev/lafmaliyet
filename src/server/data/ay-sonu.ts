import "server-only";

import { eq } from "drizzle-orm";

import { PROFIT_TARGET_KEY, profitTargetOf } from "@/lib/ay-sonu-hedef";
import { ALL_BRANCHES } from "@/lib/branches";
import { aySonuOf, type AySonu } from "@/lib/calc/ay-sonu";
import type { Model } from "@/lib/calc/engine";
import { businessDate } from "@/lib/cash-report";
import { getDb, schema as s, type DB } from "@/server/db";
import { ortakGorunur, satirGorunur } from "@/server/kapsam-kosulu";

/** Kartın kapsamı: hedef kârın anahtarı ("hepsi" ya da şube kimliği) ve ekrandaki adı */
export interface AySonuScope {
  id: string;
  name: string;
}

/** Modelin kapsamı: şube seçiliyse o şube, değilse "Tümü" */
export function aySonuScopeOf(model: Model): AySonuScope {
  const view = model.ds.branchView;
  return view ? { id: view.id, name: view.name } : { id: ALL_BRANCHES, name: "Tümü" };
}

/** Kayıtlı hedef kârların ham değeri (§9; `settings` › `aySonuHedef`); okunamazsa boş */
export async function readProfitTargets(db: Pick<DB, "select"> = getDb()): Promise<unknown> {
  const [row] = await db.select({ value: s.settings.value }).from(s.settings).where(eq(s.settings.key, PROFIT_TARGET_KEY)).limit(1);
  return row?.value ?? null;
}

/** Kapsamın aylık hedef kârı (KDV hariç); yoksa ya da değer bozuksa null */
export async function loadProfitTarget(scope: string, db: DB = getDb()): Promise<number | null> {
  // Şubelerle sınırlı yönetici: "Tümü"nün hedefi işletmenindir, yalnız bütün Türk lirası şubeleri onunsa okunur
  // yönetici-kapsamı: isletme "hepsi" işletmenin hedefi
  if (scope === ALL_BRANCHES ? !ortakGorunur() : !satirGorunur(scope)) return null;
  return profitTargetOf(await readProfitTargets(db), scope);
}

/**
 * Süren ayın ay sonu tahmini (docs/planlar/ay-sonu-tahmini.md, docs/AY-SONU-TAHMINI.md): sayfanın zaten kurduğu modelden.
 * "Bugün" iş günüdür (05:00'te döner, src/lib/cash-report.ts › businessDate): online satışın kalan payının günü ondan.
 * Online kanal seçiliyken ya da kapsamda açık fiziksel şube yokken null (kart çizilmez).
 *
 * Erişim çağıranın kapısındadır: Genel bakış `requireAdmin()`, Gelir-gider `requireCan("muhasebe.oku")`; model rolün
 * `personal` seçeneğiyle kurulur (maaşı görmeyen role kişisiz). Hedef kâr (§9) kapsamın kendi hedefidir; okunamazsa hedefsiz
 * hesaplanır (kart yine çizilir)
 */
export async function loadAySonu(model: Model, opts: { now?: Date } = {}): Promise<AySonu | null> {
  const scope = aySonuScopeOf(model);
  const target = await loadProfitTarget(scope.id).catch((e: unknown) => {
    console.error("[ay-sonu] hedef kâr okunamadı", e);
    return null;
  });
  return aySonuOf(model, { today: businessDate(opts.now ?? new Date()), target });
}
