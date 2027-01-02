"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_ID_MAX, tillBranches } from "@/lib/branches";
import { toMinor } from "@/lib/site-menu/slot";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { ekranAcikOlmali } from "@/server/ekran-tipi";
import { kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { menuFiyatiYaz } from "@/server/menu/menu-fiyati";

import { attempt, UserError, zMoney } from "./util";

const zBranch = z.string().trim().min(1).max(BRANCH_ID_MAX);
const zSurum = z.string().regex(/^[0-9a-f]{12}$/);
const zFiyat = zMoney.positive("Fiyat 0'dan büyük olmalı").optional();

const priceInput = z.object({
  branchId: zBranch,
  saleItemId: z.number().int().positive(),
  /** Boy boy yeni fiyat, lira (verilmeyen boy değişmez) */
  set: z.object({ M: zFiyat, L: zFiyat }).refine((v) => v.M !== undefined || v.L !== undefined, "Fiyat yazın"),
  /** `yalniz`: yalnız bu şube · `hepsi`: ürünün satıldığı öbür şubeler de */
  kapsam: z.enum(["yalniz", "hepsi"]),
  surum: zSurum,
  digerleri: z.array(z.object({ branchId: zBranch, surum: zSurum })).max(20),
});

/**
 * Menü sayfasında fiyat (docs/ASILPOS.md › Menü sayfası): Uzaktan'ın fiyat çekirdeğiyle, "Hemen" geçerli. Yalnız yönetici;
 * şubelerle sınırlı yönetici yalnız kendi şubelerine yazar. Okunan fiyat bu arada değiştiyse hiçbir şey yazılmaz. Hata da
 * olsa liste yenilenir: ekran güncel fiyatı göstersin
 */
export async function setMenuItemPrice(input: z.input<typeof priceInput>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const d = priceInput.parse(input);
    const hedefler = [{ branchId: d.branchId, surum: d.surum }, ...(d.kapsam === "hepsi" ? d.digerleri : [])];
    for (const h of hedefler) kapsamYazimKapisi(h.branchId, me);
    if (new Set(hedefler.map((h) => h.branchId)).size !== hedefler.length) throw new UserError("Aynı şube iki kez seçilmiş; sayfayı yenileyin");
    if (d.kapsam === "hepsi" && !d.digerleri.length) throw new UserError("Ürünün satıldığı şubeler bu arada değişti; sayfayı yenileyin");
    const kasalar = tillBranches(await listBranches());
    const subeler = [];
    for (const h of hedefler) {
      const sube = kasalar.find((b) => b.id === h.branchId);
      if (!sube) throw new UserError("Bu şube açık bir şube değil; sayfayı yenileyin");
      await ekranAcikOlmali("/panel/menu", sube.id);
      subeler.push({ id: sube.id, name: sube.name, surum: h.surum });
    }
    try {
      return await menuFiyatiYaz(getDb(), { id: me.id, name: me.name }, {
        saleItemId: d.saleItemId,
        set: { ...(d.set.M !== undefined ? { priceMinor: toMinor(d.set.M) } : {}), ...(d.set.L !== undefined ? { priceMinorL: toMinor(d.set.L) } : {}) },
        kapsam: d.kapsam,
        sube: subeler[0]!,
        digerleri: subeler.slice(1),
      });
    } finally {
      refresh();
    }
  });
}
