"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { money, numPossessive } from "@/lib/format";
import {
  branchPriceAt,
  branchPriceTargets,
  effectiveFromText,
  effectiveText,
  HOME_BRANCH_ID,
  homeChangedSlots,
  homeFollowers,
  homeFollowersText,
  homeOthers,
  rowsOf,
  siteSellsAt,
  type SlotPrices,
} from "@/lib/prices/branch";
import { yabanciMenuSubesiHatasi } from "@/lib/menu/branches";
import { nothingToUndoText, undoPlan } from "@/lib/prices/history";
import { fromMinor, toMinor } from "@/lib/site-menu/slot";
import { kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { loadBatch } from "@/server/data/prices";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { paraAcikOlmali } from "@/server/ekran-tipi";
import { genelYazimKapisi, kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { readBranchPrices, readSiteSnapshot } from "@/server/site-menu/sync";
import { applyPriceBatch, CHANGED_ERROR, type BatchResult } from "@/server/prices/batch";
import { applyBranchPriceBatch, cancelBranchPrice, writeBranchPrice } from "@/server/prices/branch-write";
import { pinBranchPrices, unpinBranchPrices, type PinResult } from "@/server/prices/pin";

import { logActivity } from "./log";
import { attempt, UserError, zMoney } from "./util";

/**
 * Ürünler › Fiyatlar (docs/FIYATLAR.md): toplu fiyat değişikliği ve geri alması. Yalnız yönetici. Kasada (ModPOS)
 * değiştirilen fiyatların işaretlenmesi ve geri alınması personelle ortak, ayrı dosyada (src/server/actions/pos-marks.ts).
 */

const zId = z.number().int().positive();
const bulkSchema = z.object({
  items: z
    .array(z.object({ productId: zId, from: zMoney.min(0), to: zMoney.positive("Yeni fiyat 0'dan büyük olmalı") }))
    .min(1, "Değişecek fiyat yok")
    .max(200, "Bir seferde en çok 200 ürün")
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, "Aynı ürün iki kez seçilmiş"),
  /** Kuralın özeti (geçmişte toplu değişikliğin başlığı) */
  note: z.string().transform((v) => v.trim().slice(0, 200)),
  /** "Tekrar dene": ilk denemenin kimliği (geri alma ikisini birlikte kapsar) */
  batchId: z.uuid().nullish(),
});

/** İşlem geçmişinin özeti: "+%10 · 5 ₺'ye yukarı · 32 ürün (10'u sitede de); 2 değişmedi" */
function batchLog(note: string, r: BatchResult): string {
  const site = r.applied.filter((a) => a.site).length;
  return [
    note,
    `${r.applied.length} ürün${site ? ` (${numPossessive(site)} sitede de)` : ""}${r.failed.length ? `; ${r.failed.length} değişmedi` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Toplu değişikliği uygular (src/server/prices/batch.ts): bağlı olmayanlar tek işlemde, siteye bağlılar kalem kalem
 * önce siteye. Kuruşu aynı kalanlar gönderilmez. Sonuç: yazılanlar, yazılamayanlar (nedeniyle) ve sitenin kapalı
 * göründüğü; kısmi sonuç hata değildir.
 */
export async function applyBulkPrices(input: z.input<typeof bulkSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = bulkSchema.parse(input);
    const items = data.items.filter((i) => toMinor(i.to) !== toMinor(i.from));
    if (!items.length) throw new UserError("Değişecek fiyat yok");
    const result = await applyPriceBatch(me, items, { source: "bulk", note: data.note, batchId: data.batchId ?? crypto.randomUUID() });
    await logActivity(me, "Toplu fiyat değişikliği", batchLog(data.note, result));
    refresh();
    return result;
  });
}

/**
 * Toplu değişikliği geri alır: yalnız fiyatı hâlâ toplu değişikliğin yazdığı ürünler eski fiyatına döner (süre sınırı
 * yok, sahibin kararı D9); geri alma da toplu bir değişikliktir (kaynak "Geri alındı"), kendisi geri alınmaz.
 */
export async function undoPriceBatch(batchId: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const id = z.uuid("Toplu değişiklik bulunamadı").parse(batchId);
    const rows = await loadBatch(id);
    if (!rows.length) throw new UserError("Toplu değişiklik bulunamadı; sayfayı yenileyin");
    if (rows.some((r) => r.source !== "bulk")) throw new UserError("Geri alma geri alınamaz; fiyatı yeniden değiştirin");
    const plan = undoPlan(
      rows.map((r) => ({ id: r.id, productId: r.productId, label: `${r.name} · ${r.size}`, priceBefore: r.priceBefore, price: r.price, changedAt: r.changedAt.toISOString() })),
      new Map(rows.map((r) => [r.productId, r.current])),
    );
    if (!plan.revert.length) throw new UserError(nothingToUndoText(plan));
    const note = `Geri alındı: ${rows.find((r) => r.note)?.note ?? "toplu değişiklik"}`.slice(0, 200);
    const result = await applyPriceBatch(
      me,
      plan.revert.map((r) => ({ productId: r.productId, from: r.from, to: r.to, undoneAt: rows.findLast((x) => x.productId === r.productId)?.changedAt })),
      { source: "undo", note, batchId: crypto.randomUUID() },
    );
    await logActivity(me, "Toplu fiyat geri alındı", batchLog(note, result));
    refresh();
    return { ...result, skipped: plan.skipped };
  });
}

// ---------------------------------------------------------------- Şube fiyatı

/** Yeni satırın anı: saat dilimiyle (+03:00 ya da Z); geçmişe 5 dakikadan, ileriye 90 günden fazla değil (site de denetler) */
const zEffective = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/, "Geçerlilik tarihini ve saatini seçin")
  .refine((v) => Number.isFinite(Date.parse(v)), "Geçerlilik tarihini ve saatini seçin");
const zSiteMenuId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/, "Kalem bulunamadı");

/**
 * Şube kimliği: açık, fiziksel; `home` verilmezse ana şube (Tuzla) dışı. Tek kalemin "Değiştir"i ve iptali Tuzla'yı da
 * alır (Hemen: taban yazımı; ileri an: sitenin `writes.homeBranchPrice`'ı, src/server/prices/branch-write.ts denetler)
 */
async function branchOf(id: string, opts: { home?: boolean } = {}): Promise<{ id: string; name: string; currency?: string }> {
  const branch = branchPriceTargets(await listBranches(), opts).find((b) => b.id === id);
  if (!branch) throw new UserError("Bu şubeye şube fiyatı yazılmaz; şubeyi seçin");
  return branch;
}

/**
 * Şubelerle sınırlı yönetici (docs/ROLLER.md): ana şubenin fiyatı tabandır, kendi fiyatı olmayan öbür şubeleri de değiştirir. Etkilenen
 * şubelerin hepsi onun değilse yazılmaz (kasanın Uzaktan ucuyla aynı kural, uzaktan-fiyat.ts › kapsamDisiIzleyen)
 */
function izleyenKapisi(me: CurrentUser, izleyenler: readonly { id: string }[]): void {
  if (izleyenler.some((f) => !yoneticiSubeyiGorur(me, f.id))) genelYazimKapisi(me);
}

/**
 * Eylem düzeyinde para birimi denetimi (P10c): şube fiyatı, toplu şube fiyatı ve sabitleme ana para birimindeki şubeye
 * yazılır (src/lib/menu/branches.ts yabanciMenuSubesiHatasi). Ekranın para kapısı (paraAcikOlmali) bugün de reddeder; bu
 * denetim ekran sınıfı değişse de durur
 */
function tabanParasiOlmali(branch: { name: string; currency?: string }): void {
  const yabanci = yabanciMenuSubesiHatasi(branch);
  if (yabanci) throw new UserError(yabanci);
}

/** "Hemen" seçildiğinde an sunucunun saatidir (saniyeye yuvarlı): tabletin saati geri ya da ileriyse kayıt düşmesin, gecikmesin */
const serverNow = () => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();

/**
 * Tuzla'nın yazımından önce: kalem son listede mi, Tuzla onu satıyor mu ve fiyatı değişince değişecek öteki şubeler
 * (kasanın Uzaktan ucuyla aynı kural, src/lib/prices/branch.ts › homeFollowers). Etkilenen şube varken `confirmed`
 * yoksa reddedilir (istemciye güvenilmez; pencere şubeleri adıyla gösterip onay ister)
 */
async function checkHomeWrite(me: CurrentUser, input: { siteMenuId: string; homeName: string; set: { M?: number; L?: number }; at: number; immediate: boolean; confirmed: boolean }): Promise<void> {
  // yönetici-kapsamı: tam-kutuk tabanı izleyen bütün şubeler; onun olmayanın adı metne girmez
  const [snapshot, prices, branches] = await Promise.all([readSiteSnapshot(), readBranchPrices(), listBranchesTam()]);
  const item = snapshot.items.find((i) => i.id === input.siteMenuId);
  if (!item) throw new UserError("Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin.");
  const others = homeOthers(item, prices.rows, branches);
  if (!siteSellsAt(item, HOME_BRANCH_ID)) {
    const sellers = others.filter((b) => yoneticiSubeyiGorur(me, b.id)).map((b) => b.name).join(", ");
    throw new UserError(`${input.homeName} bu ürünü satmıyor; fiyatı ${sellers ? `${sellers} şubesinden` : "satan şubeden"} değiştirin.`);
  }
  const current = input.immediate ? { priceMinor: item.priceMinor, priceMinorL: item.priceMinorL } : branchPriceAt(item, rowsOf(prices.rows, item.id, HOME_BRANCH_ID), input.at);
  const slots = homeChangedSlots(current, input.set);
  const next = { priceMinor: input.set.M !== undefined ? toMinor(input.set.M) : current.priceMinor, priceMinorL: input.set.L !== undefined ? toMinor(input.set.L) : current.priceMinorL };
  const followers = homeFollowers({ base: item, others, slots, at: input.at, next });
  izleyenKapisi(me, followers);
  if (followers.length && !input.confirmed) throw new UserError(homeFollowersText(followers, input.homeName));
}

/** Tuzla'nın bekleyen satırının iptalinden önce: satırın anında tabanı değişecek şubelerin hepsi sınırlı yöneticinin olmalı */
async function checkHomeCancel(me: CurrentUser, input: { siteMenuId: string; at: number }): Promise<void> {
  if (!kapsamliMi(me)) return;
  // yönetici-kapsamı: tam-kutuk tabanı izleyen bütün şubeler; ad gösterilmez
  const [snapshot, prices, branches] = await Promise.all([readSiteSnapshot(), readBranchPrices(), listBranchesTam()]);
  const item = snapshot.items.find((i) => i.id === input.siteMenuId);
  if (!item) throw new UserError("Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin.");
  const rows = rowsOf(prices.rows, item.id, HOME_BRANCH_ID);
  const ile = branchPriceAt(item, rows, input.at);
  const olmadan = branchPriceAt(item, rows.filter((r) => Date.parse(r.effectiveFrom) !== input.at), input.at);
  const slots = homeChangedSlots(olmadan, { M: fromMinor(ile.priceMinor), L: fromMinor(ile.priceMinorL) });
  izleyenKapisi(me, homeFollowers({ base: item, others: homeOthers(item, prices.rows, branches), slots, at: input.at, next: olmadan }));
}

/**
 * Tuzla'nın "Hemen"i (Fiyatlar › Şube fiyatı): Tuzla'nın fiyatı sitenin tabanıdır, satır değil taban yazılır (sitenin
 * sözleşmesi: "Hemen" düz taban yazımıdır). Kalemin boyları panelde bağlı ürünlerin fiyatıyla, toplu değişikliğin yolundan
 * (src/server/prices/batch.ts; geçmişte "Tuzla fiyatı" başlığıyla, geri alınabilir). Görülen fiyat (`expectFrom`,
 * pencerenin gösterdiği) panelin fiyatından farklıysa yazılmaz (bu arada başka biri değiştirdi). Boyu panelde bağlı ürünü
 * yoksa reddedilir. M yazılıp L yazılamazsa yazılan söylenir, kaydedilir ve sayfa yenilenir
 */
async function writeHomeBase(
  me: { name: string },
  siteMenuId: string,
  set: { M?: number; L?: number },
  expectFrom: Partial<SlotPrices> = {},
): Promise<{ before: SlotPrices; after: SlotPrices; name: string; applied: BatchResult["applied"]; failed: BatchResult["failed"] }> {
  const [snapshot, linked] = await Promise.all([
    readSiteSnapshot(),
    getDb()
      .select({ id: s.products.id, price: s.products.price, slot: s.products.siteMenuSlot })
      .from(s.products)
      .where(eq(s.products.siteMenuId, siteMenuId)),
  ]);
  const item = snapshot.items.find((i) => i.id === siteMenuId);
  if (!item) throw new UserError("Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin.");
  if (set.L !== undefined && !(item.priceMinorL > 0)) throw new UserError("Kalem sitede tek boy: L fiyatı yalnız sitede açılır");
  const items: { productId: number; from: number; to: number }[] = [];
  for (const slot of ["M", "L"] as const) {
    const to = set[slot];
    if (to === undefined) continue;
    const p = linked.find((x) => x.slot === slot);
    if (!p) throw new UserError(`${item.name} (${slot}) panelde bir ürüne bağlı değil; Ürünler › Site menüsü'nden bağlayın ya da ileri bir an seçin.`);
    const seen = expectFrom[slot];
    if (seen !== undefined && toMinor(seen) !== toMinor(p.price)) throw new UserError(CHANGED_ERROR);
    if (toMinor(to) !== toMinor(p.price)) items.push({ productId: p.id, from: seen ?? p.price, to });
  }
  if (!items.length) throw new UserError("Tuzla'nın fiyatı zaten bu");
  const before = { M: fromMinor(item.priceMinor), L: fromMinor(item.priceMinorL) };
  const result = await applyPriceBatch(me, items, { source: "bulk", note: `Tuzla fiyatı · ${item.name}`.slice(0, 200), batchId: crypto.randomUUID() });
  const slotOf = (productId: number) => linked.find((x) => x.id === productId)?.slot;
  const after = { ...before };
  for (const a of result.applied) {
    if (slotOf(a.productId) === "M") after.M = a.to;
    else if (slotOf(a.productId) === "L") after.L = a.to;
  }
  return { before, after, name: item.name, applied: result.applied, failed: result.failed };
}

const priceText = (p: SlotPrices) => `${money(p.M)}${p.L > 0 ? ` / ${money(p.L)}` : ""}`;

const zSeen = z.object({ M: zMoney.min(0).optional(), L: zMoney.min(0).optional() });

const branchSetSchema = z.object({
  branch: z.string().max(24),
  siteMenuId: zSiteMenuId,
  effectiveFrom: zEffective,
  /** Boy boy yeni fiyat (verilmeyen boy değişmez) ya da tabana dön */
  M: zMoney.positive("Fiyat 0'dan büyük olmalı").optional(),
  L: zMoney.positive("Fiyat 0'dan büyük olmalı").optional(),
  base: z.boolean().optional(),
  /** Geçerlilik "Hemen" seçildi: an sunucunun saatidir; Tuzla'da satır değil taban yazılır (öteki şubelerde anı şimdi olan satır) */
  immediate: z.boolean().optional(),
  /** Pencerenin gösterdiği fiyat (yalnız değişen boylar): şubenin fiyatı bu arada değiştiyse yazılmaz */
  expectFrom: zSeen.optional(),
  /** Tuzla: kendi fiyatı olmayan şubelerin de değişeceği pencerede onaylandı */
  followersOk: z.boolean().optional(),
});

/** Tek kalemin şube fiyatı (Fiyatlar › Şube fiyatı): bir andan itibaren, siteye yazılır */
export async function setBranchPrice(input: z.input<typeof branchSetSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = branchSetSchema.parse(input);
    kapsamYazimKapisi(data.branch, me);
    const branch = await branchOf(data.branch, { home: true });
    // Şube fiyatı şubenin para biriminde gösterilemiyorsa yazılmaz (P3; src/lib/ekran-para.ts); ekran kapısından bağımsız
    // olarak menünün fiyatı ana para biriminde: yabancı para birimli şubeye şube fiyatı yazılmaz (P10c)
    await paraAcikOlmali("/panel/urunler/fiyatlar", branch.id);
    tabanParasiOlmali(branch);
    const set = data.base ? ({ base: true } as const) : { ...(data.M !== undefined ? { M: data.M } : {}), ...(data.L !== undefined ? { L: data.L } : {}) };
    const effectiveFrom = data.immediate ? serverNow() : data.effectiveFrom;
    const expectFrom = data.expectFrom ?? {};
    if (branch.id === HOME_BRANCH_ID) {
      if ("base" in set) throw new UserError("Tuzla'nın fiyatı tabanın kendisidir; tabana dönülmez, yeni fiyat yazın");
      await checkHomeWrite(me, { siteMenuId: data.siteMenuId, homeName: branch.name, set, at: Date.parse(effectiveFrom), immediate: data.immediate === true, confirmed: data.followersOk === true });
    }
    if (branch.id === HOME_BRANCH_ID && data.immediate && !("base" in set)) {
      const h = await writeHomeBase(me, data.siteMenuId, set, expectFrom);
      const text = `${branch.name} · ${h.name} · hemen ${priceText(h.before)} → ${priceText(h.after)}`;
      if (h.failed.length && h.applied.length) {
        // M yazıldı, L yazılamadı (ya da tersi): yazılan kaydedilir, sayfa yenilenir, kullanıcı ikisini de görür
        await logActivity(me, "Şube fiyatı", `${text} (yalnız bir boy; öteki yazılamadı)`, { branchId: branch.id });
        refresh();
        throw new UserError(`${h.applied.map((a) => a.label).join(", ")} yazıldı; ${h.failed.map((f) => `${f.label} yazılamadı: ${f.reason}`).join("; ")}`);
      }
      if (h.failed.length) throw new UserError(h.failed[0].reason);
      await logActivity(me, "Şube fiyatı", text, { branchId: branch.id });
      refresh();
      return { before: h.before, after: h.after, applied: h.applied };
    }
    const w = await writeBranchPrice(me, { siteMenuId: data.siteMenuId, branch: branch.id, effectiveFrom, set, expectFrom });
    if (w.kind === "none") throw new UserError("Şubenin o andaki fiyatı zaten bu");
    await logActivity(me, "Şube fiyatı", `${branch.name} · ${w.name} · ${data.immediate ? "hemen" : effectiveFromText(effectiveFrom)} ${priceText(w.before)} → ${priceText(w.after)}`, { branchId: branch.id });
    refresh();
    return { before: w.before, after: w.after, applied: [] as BatchResult["applied"] };
  });
}

/** Anı gelmemiş şube fiyatını geri alır (iptal) */
export async function cancelBranchPriceRow(input: { branch: string; siteMenuId: string; effectiveFrom: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = z.object({ branch: z.string().max(24), siteMenuId: zSiteMenuId, effectiveFrom: zEffective }).parse(input);
    kapsamYazimKapisi(data.branch, me);
    const branch = await branchOf(data.branch, { home: true });
    if (branch.id === HOME_BRANCH_ID) await checkHomeCancel(me, { siteMenuId: data.siteMenuId, at: Date.parse(data.effectiveFrom) });
    const r = await cancelBranchPrice(me, { siteMenuId: data.siteMenuId, branch: branch.id, effectiveFrom: data.effectiveFrom });
    await logActivity(me, "Şube fiyatı iptal edildi", `${branch.name} · ${r.name} · ${effectiveText(data.effectiveFrom)}`);
    refresh();
    return null;
  });
}

const branchBulkSchema = z.object({
  branch: z.string().max(24),
  effectiveFrom: zEffective,
  /** Geçerlilik "Hemen": an sunucunun saatidir */
  immediate: z.boolean().optional(),
  items: bulkSchema.shape.items,
  note: z.string().transform((v) => v.trim().slice(0, 200)),
});

/**
 * Toplu değişikliğin şube hâli (Toplu değiştir › Şube): siteye bağlı ürünlerin şubedeki fiyatı bir andan itibaren,
 * kalem kalem siteye (src/server/prices/branch-write.ts). Geri alma yok: anı gelmemiş satır Şube fiyatı'nda iptal edilir.
 */
export async function applyBranchPrices(input: z.input<typeof branchBulkSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = branchBulkSchema.parse(input);
    kapsamYazimKapisi(data.branch, me);
    const branch = await branchOf(data.branch);
    await paraAcikOlmali("/panel/urunler/fiyatlar", branch.id);
    const items = data.items.filter((i) => toMinor(i.to) !== toMinor(i.from));
    tabanParasiOlmali(branch);
    if (!items.length) throw new UserError("Değişecek fiyat yok");
    const effectiveFrom = data.immediate ? serverNow() : data.effectiveFrom;
    const result = await applyBranchPriceBatch(me, { branch: branch.id, effectiveFrom, items });
    await logActivity(
      me,
      "Toplu şube fiyatı",
      [`${branch.name} · ${data.immediate ? "hemen" : effectiveFromText(effectiveFrom)}`, data.note, `${result.applied.length} ürün${result.failed.length ? `; ${result.failed.length} değişmedi` : ""}`]
        .filter(Boolean)
        .join(" · "),
    );
    refresh();
    return result;
  });
}

// ---------------------------------------------------------------- Bugünkü fiyatları şubeye sabitle

const zSeenPrice = { M: zMoney.min(0), L: zMoney.min(0) };
const pinSchema = z.object({
  branch: z.string().max(24),
  /** Önizlemede görülen kalemler ve bugünkü fiyatları: yalnız bunlar yazılır, fiyat bu arada değiştiyse o kalem yazılmaz */
  site: z.array(z.object({ id: zSiteMenuId, ...zSeenPrice })).max(1000),
  panel: z.array(z.object({ saleItemId: zId, ...zSeenPrice })).max(1000),
});

/** İşlem geçmişinin özeti: "42 kalem; 1 yazılamadı; 2 atlandı" */
function pinLog(r: PinResult): string {
  return [`${r.applied.length} kalem`, r.failed.length ? `${r.failed.length} yazılamadı` : "", r.skipped.length ? `${r.skipped.length} atlandı` : ""].filter(Boolean).join("; ");
}

/**
 * Bugünkü fiyatları şubeye sabitle (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme): kendi fiyatı olmayan (Tuzla'yı
 * izleyen) kalemler bugünkü fiyatlarıyla şubenin kendi satırını alır ("Hemen"); fiyat değişmez, Tuzla'nın fiyatı
 * değişince bu şube artık değişmez. Tuzla'da yok (fiyatı tabanın kendisidir). Geri alınır (undoBranchPin)
 */
export async function pinBranch(input: z.input<typeof pinSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = pinSchema.parse(input);
    kapsamYazimKapisi(data.branch, me);
    const branch = await branchOf(data.branch);
    await paraAcikOlmali("/panel/urunler/fiyatlar", branch.id);
    // Sabitleme tabanı (Türk lirası) şubenin kendi fiyatı yapar: yabancı para birimli şubede yok (P10c)
    tabanParasiOlmali(branch);
    if (!data.site.length && !data.panel.length) throw new UserError("Sabitlenecek kalem yok: bütün kalemlerin kendi fiyatı var");
    const result = await pinBranchPrices(me, branch.id, { site: data.site, panel: data.panel });
    if (!result.applied.length && !result.failed.length) throw new UserError("Sabitlenecek kalem kalmadı; sayfayı yenileyin");
    // Hiçbir kalem yazılmadıysa (hepsi bu arada değişti ya da site kapalı) kayıt yok: sonuç ekranda söylenir
    if (result.applied.length) {
      await logActivity(me, "Şube fiyatı sabitlendi", `${branch.name} · Sabitleme: bugünkü fiyatlar şubenin kendi fiyatı oldu (fiyat değişmedi) · ${pinLog(result)}`, {
        branchId: branch.id,
      });
    }
    refresh();
    return result;
  });
}

/** Şubenin son sabitlemesini geri alır: kalemler sabitlemeden önceki hâline döner (arada fiyatı değişen kaleme dokunulmaz) */
export async function undoBranchPin(input: { branch: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = z.object({ branch: z.string().max(24) }).parse(input);
    kapsamYazimKapisi(data.branch, me);
    const branch = await branchOf(data.branch);
    const result = await unpinBranchPrices(me, branch.id);
    if (result.applied.length) {
      await logActivity(me, "Şube fiyatı sabitlemesi geri alındı", `${branch.name} · Sabitleme ${effectiveText(result.record.at)} geri alındı · ${pinLog(result)}`, { branchId: branch.id });
    }
    refresh();
    return { applied: result.applied, failed: result.failed, skipped: result.skipped, siteDown: result.siteDown };
  });
}
