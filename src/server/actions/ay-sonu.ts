"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { PROFIT_TARGET_ERROR, PROFIT_TARGET_KEY, PROFIT_TARGET_MAX, profitTargetLog, profitTargetOf, profitTargetScopeName, withProfitTarget } from "@/lib/ay-sonu-hedef";
import { ALL_BRANCHES, yabanciParaKapsami } from "@/lib/branches";
import { dilli } from "@/lib/dil/hata";
import { kararHata } from "@/lib/karar-hata-metin";
import { YABANCI_KAR_HEDEFI } from "@/lib/yabanci-rapor";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { readProfitTargets } from "@/server/data/ay-sonu";
import { getDb, schema as s } from "@/server/db";
import { kapsamYazimKapisi } from "@/server/kapsam-kosulu";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

// Ay sonu tahmininin hedef kârı (docs/planlar/ay-sonu-tahmini.md §9): yalnız yönetici. Kapsam gövdeden gelir ama şube
// kütüğüyle doğrulanır ("hepsi" ya da var olan bir fiziksel şube). Tutar boşsa kapsamın hedefi kalkar.

const targetSchema = z.object({
  scope: z.string().trim().min(1).max(64),
  amount: z.number().finite().gt(0, PROFIT_TARGET_ERROR).max(PROFIT_TARGET_MAX, PROFIT_TARGET_ERROR).nullable(),
});

export async function saveProfitTarget(input: z.input<typeof targetSchema>): Promise<ActionResult> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { scope, amount } = targetSchema.parse(input);
    // Şubelerle sınırlı yönetici kendi şubesinin hedefini yazar; "Tümü"nün hedefi işletmenindir (yalnız işletme geneli onunsa)
    // yönetici-kapsamı: isletme "hepsi" işletmenin hedefi
    kapsamYazimKapisi(scope === ALL_BRANCHES ? null : scope, me);
    const branches = await listBranches();
    // yönetici-kapsamı: muaf hedefin anahtarı; kapsam yukarıda denetlendi
    if (scope !== ALL_BRANCHES && !branches.some((b) => b.id === scope && b.kind === "fiziksel")) throw new UserError(dilli(kararHata, (m) => m.subeBulunamadi));
    // Hedef ay sonu tahminiyle karşılaştırılır; tahmin Türkiye'nin bordrosuyla ve mal maliyetiyle kurulur (ülkeye göre
    // bordro yok; P11 yalnız KDV hariç ciroyu ve kayıtlı giderlerle kârı getirdi): yabancı para birimli şubeye hedef yazılmaz. Genel bakış P10a'dan beri o şubede açık ("hazir"; src/lib/ekran-para.ts): P3'ün para kapısı
    // (paraAcikOlmali) reddetmeyeceği için kapı burada
    if (yabanciParaKapsami(scope, branches)) throw new UserError(YABANCI_KAR_HEDEFI);
    const db = getDb();
    const before = await db.transaction(async (tx) => {
      // İki yönetici aynı anda farklı kapsama yazarsa biri kaybolmasın: anahtar başına işlem kilidi
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${PROFIT_TARGET_KEY}))`);
      const raw = await readProfitTargets(tx);
      const prev = profitTargetOf(raw, scope);
      if (prev === amount) return { changed: false, prev };
      const value = withProfitTarget(raw, scope, amount);
      if (Object.keys(value).length === 0) await tx.delete(s.settings).where(eq(s.settings.key, PROFIT_TARGET_KEY));
      else await tx.insert(s.settings).values({ key: PROFIT_TARGET_KEY, value }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
      return { changed: true, prev };
    });
    if (!before.changed) return null;
    // yönetici-kapsamı: muaf işlem geçmişinin şubesi
    await logActivity(me, "Hedef kâr", profitTargetLog(profitTargetScopeName(scope, branches), before.prev, amount), { branchId: scope === ALL_BRANCHES ? null : scope });
    refresh();
    return null;
  });
}
