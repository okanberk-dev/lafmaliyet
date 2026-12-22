"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_ID_MAX, tillBranches } from "@/lib/branches";
import { money } from "@/lib/format";
import { yabanciMenuSubesiHatasi } from "@/lib/menu/branches";
import { effectiveFromText, effectiveText, type SlotPrices } from "@/lib/prices/branch";
import { pinFailedOnAddText, pinOnAddLogText } from "@/lib/prices/pin";
import { fromMinor } from "@/lib/site-menu/slot";
import { isStaleFailure } from "@/lib/site-menu/push";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { paraAcikOlmali } from "@/server/ekran-tipi";
import { kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { cancelPanelBranchPrice, setSaleItemBranches, writePanelBranchPrice } from "@/server/menu/sale-items";
import { pinAddedBranch } from "@/server/prices/pin";
import { writeSiteListed } from "@/server/site-menu/listed";
import { lockMenu } from "@/server/site-menu/sync";

import { logActivity } from "./log";
import { attempt, UserError, zMoney } from "./util";

/**
 * Ürün kartı › "Satıldığı şubeler" ve Fiyatlar › Şube fiyatı'nın bağsız kalemleri (Ş-E4; tasarım
 * docs/planlar/kasa-menu-panelden.md §2.4, §2.5): bağsız kalemin şube üyeliği ve şube fiyatı yalnız panelde yazılır;
 * bağlı kalemde (laffogato.net'te de olan) şubeler ve şube fiyatı buradan değişmez (§8.1; şube fiyatı bugünkü yoldan önce
 * siteye: src/server/actions/prices.ts › setBranchPrice). Yalnız yönetici. Her yazım tek işlemde: önce menü kilidi (kilit
 * sırası, src/server/menu/sale-items.ts), sonra yazım, şubenin satırının `rev`'i ve yalnız o şubenin kasaya giden menü
 * işareti. İşlem geçmişine şubesiyle yazılır.
 */

const zId = z.number().int().positive();
const zBranch = z.string().trim().min(1).max(BRANCH_ID_MAX);
/** Satırın anı: saat dilimiyle (+03:00 ya da Z); aralık sunucuda denetlenir (src/lib/menu/branches.ts) */
const zEffective = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/, "Geçerlilik tarihini ve saatini seçin")
  .refine((v) => Number.isFinite(Date.parse(v)), "Geçerlilik tarihini ve saatini seçin");

async function branchName(id: string): Promise<string> {
  return (await listBranches()).find((b) => b.id === id)?.name ?? id;
}

const pair = (p: SlotPrices) => `${money(p.M)}${p.L > 0 ? ` / ${money(p.L)}` : ""}`;

const branchInput = z.object({ productId: zId, branchId: zBranch, onMenu: z.boolean() });

/**
 * Ürünün (satış kaleminin) bir şubenin menüsünde olup olmadığı. `onMenu: true` şubenin menüsüne alır, `false`
 * çıkarır (satır kalır; kasa "kaldırıldı"yı okur). Bağlı kalemde reddedilir (şubeleri sitenin durumunu izler).
 * P5-Ş1: başka şubede satılan ürünü bu şubeye alınca bugünkü fiyatı şubenin kendi fiyatı olur (`pinned`; fiyat değişmez)
 */
export async function setProductBranch(input: z.input<typeof branchInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = branchInput.parse(input);
    // Şubelerle sınırlı yönetici yalnız kendi şubesinin menüsünü ve fiyatını yazar (docs/ROLLER.md)
    kapsamYazimKapisi(d.branchId, me);
    if (!tillBranches(await listBranches()).some((b) => b.id === d.branchId)) throw new UserError("Bu şube açık bir şube değil; sayfayı yenileyin");
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      const [p] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, d.productId)).limit(1);
      if (!p) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
      if (p.saleItemId === null) throw new UserError("Ürünün satış kalemi yok; sayfayı yenileyin");
      return setSaleItemBranches(tx, { saleItemId: p.saleItemId, changes: [{ branchId: d.branchId, onMenu: d.onMenu }], by: me.name });
    });
    const name = await branchName(d.branchId);
    const pin = r.pinned.find((p) => p.branchId === d.branchId);
    const pinned: SlotPrices | null = pin ? { M: fromMinor(pin.priceMinor), L: fromMinor(pin.priceMinorL) } : null;
    if (r.changed.length) {
      const detail = `${r.item.name} · ${name}${pinned ? ` · fiyatı şubenin kendi fiyatı oldu: ${pair(pinned)} (değişmedi)` : ""}`;
      await logActivity(me, d.onMenu ? "Ürün şubenin menüsüne eklendi" : "Ürün şubenin menüsünden çıkarıldı", detail, { branchId: d.branchId });
      refresh();
    }
    return { changed: r.changed.length > 0, branch: name, pinned };
  });
}

const customerInput = z.object({ productId: zId, branchId: zBranch, listed: z.boolean() });

/**
 * "Müşteri menüsünde de göster" (P5; tasarım §8.1) ve Menüde › "Bu şubede satılsın / satılmasın" (P10): bağlı ürünün
 * kalemi bir site şubesinin menüsüne konur ya da çıkarılır. Önce sitede (`{id, branch, listed}`); site kabul edince
 * panelde kopya ve şube satırı, yalnız o şubenin kasaya giden işareti. Siteye ulaşılamazsa ya da site reddederse panelde
 * hiçbir şey yazılmaz. **P5-Ş1-b:** kalem başka şubede satılırken eklenen şubenin (ana şube değil) bugünkü fiyatı
 * Sabitleme'nin site yolundan kendi satırı olur (`pinned`; fiyat değişmez; sitenin yanıtı kopyanın taze olduğunu
 * kanıtlamazsa yazılmaz). Sabitlenemezse şube eklenmiş kalır, fiyat değişmez: `pinError` nedene göre ne olduğunu ve (varsa)
 * Sabitleme'den yeniden deneme yolunu söyler, İşlem geçmişine de girer. Yalnız yönetici; İşlem geçmişine şubesiyle
 */
export async function setProductCustomerMenu(input: z.input<typeof customerInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = customerInput.parse(input);
    kapsamYazimKapisi(d.branchId, me);
    const r = await writeSiteListed(me, { productId: d.productId, branch: d.branchId, listed: d.listed }).catch((e: unknown) => {
      // Site "bu arada değişti" dedi ve panel kopyayı ve satırı sitenin dediğine çekti: kart güncel anahtarı görsün
      if (isStaleFailure(e)) refresh();
      throw e;
    });
    // P5-Ş1-b: şube eklendi; başka şubede satılıyorsa bugünkü fiyatı kendi satırına (siteye; hata atmaz, sonucu söyler)
    const pin = r.changed && d.listed ? await pinAddedBranch(me, { siteMenuId: r.siteMenuId, branch: d.branchId, branches: r.branches, view: r.view }) : null;
    const pinned: SlotPrices | null = pin?.kind === "pinned" ? pin.price : null;
    const pinError = pin?.kind === "failed" ? pinFailedOnAddText(r.branchName, pin) : null;
    if (r.changed) {
      const note = pinned ? ` · fiyatı şubenin kendi fiyatı oldu: ${pair(pinned)} (değişmedi)` : pin?.kind === "failed" ? ` · ${pinOnAddLogText(pin)}` : "";
      await logActivity(
        me,
        d.listed ? "Ürün şubenin müşteri menüsüne eklendi" : "Ürün şubenin müşteri menüsünden çıkarıldı",
        `${r.name} · ${r.branchName} (laffogato.net: uygulama, masa QR'ı ve kasa)${note}`,
        { branchId: d.branchId },
      );
    }
    refresh();
    return { changed: r.changed, branch: r.branchName, pinned, pinError };
  });
}

const priceInput = z.object({
  saleItemId: zId,
  branchId: zBranch,
  effectiveFrom: zEffective,
  /** Boy boy yeni fiyat (verilmeyen boy değişmez) ya da tabana dön */
  M: zMoney.positive("Fiyat 0'dan büyük olmalı").optional(),
  L: zMoney.positive("Fiyat 0'dan büyük olmalı").optional(),
  base: z.boolean().optional(),
  /** Geçerlilik "Hemen": an sunucunun saatidir (tabletin saati geri ya da ileriyse kayıt düşmesin, gecikmesin) */
  immediate: z.boolean().optional(),
});

/** Bağsız kalemin şube fiyatı: bir andan itibaren, panelde (`source = 'panel'`) */
export async function setPanelBranchPrice(input: z.input<typeof priceInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = priceInput.parse(input);
    kapsamYazimKapisi(d.branchId, me);
    // Şube fiyatı şubenin para biriminde gösterilemiyorsa yazılmaz (P3; src/lib/ekran-para.ts); ekran kapısından bağımsız
    // olarak menünün fiyatı ana para biriminde: yabancı para birimli şubeye şube fiyatı yazılmaz (P10c)
    await paraAcikOlmali("/panel/urunler", d.branchId);
    const sube = (await listBranches()).find((b) => b.id === d.branchId);
    const yabanci = sube ? yabanciMenuSubesiHatasi(sube) : null;
    if (yabanci) throw new UserError(yabanci);
    const set = d.base ? ({ base: true } as const) : { ...(d.M !== undefined ? { M: d.M } : {}), ...(d.L !== undefined ? { L: d.L } : {}) };
    const w = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      const effectiveFrom = d.immediate ? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString() : d.effectiveFrom;
      return writePanelBranchPrice(tx, { saleItemId: d.saleItemId, branchId: d.branchId, effectiveFrom, set, by: me.name });
    });
    if (w.kind === "none") throw new UserError("Şubenin o andaki fiyatı zaten bu");
    const name = await branchName(d.branchId);
    await logActivity(me, "Şube fiyatı", `${name} · ${w.name} · ${effectiveFromText(w.effectiveFrom)} ${pair(w.before)} → ${pair(w.after)} (panel)`, { branchId: d.branchId });
    refresh();
    return { before: w.before, after: w.after };
  });
}

const cancelInput = z.object({ saleItemId: zId, branchId: zBranch, effectiveFrom: zEffective });

/** Bağsız kalemin anı gelmemiş şube fiyatını geri alır (iptal) */
export async function cancelPanelBranchPriceRow(input: z.input<typeof cancelInput>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = cancelInput.parse(input);
    kapsamYazimKapisi(d.branchId, me);
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      return cancelPanelBranchPrice(tx, { saleItemId: d.saleItemId, branchId: d.branchId, effectiveFrom: d.effectiveFrom });
    });
    await logActivity(me, "Şube fiyatı iptal edildi", `${await branchName(d.branchId)} · ${r.name} · ${effectiveText(d.effectiveFrom)} (panel)`, { branchId: d.branchId });
    refresh();
    return null;
  });
}
