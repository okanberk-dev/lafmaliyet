"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { countLogDetail, planAdminExtras, planHatasi, staffCountIssue } from "@/app/panel/sayim/logic";
import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { countFactor } from "@/lib/calc/engine";
import { zFormBranch } from "@/lib/branches";
import { monthRowEmpty } from "@/lib/cash-month";
import { isCountable } from "@/lib/ingredient-usage";
import { adminActor } from "@/lib/roles";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { hasTillRowsIn } from "@/server/data/cash-reports";
import { activeProductsUsing } from "@/server/data/ingredient-usage";
import { lockExtras } from "@/server/data/stock-extras";
import { formCountBranch, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";

import { logActivity } from "./log";
import { attempt, UserError, zMonth, zText } from "./util";
import { assertMonthOpen } from "@/server/closed-period";
import { lockLedgerForCount, staffSealedCountIssue } from "@/server/stok-defteri-muhurlu";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { ekranAcikOlmali, paraAcikOlmali } from "@/server/ekran-tipi";
import { paraKaydiKilidi } from "@/server/para";

/**
 * Sayım sonuçlarını kaydeder. Personel de kullanabilir (bu ay; geçen ay yalnız ayın ilk 10 gününde: staffCountIssue; şubenin
 * mühürlü stok dönemini kapatan ay hiç: staffSealedCountIssue).
 * qty = null olan satırlar silinir.
 * Her sayımla o anki birim çarpanı (KG/LT = 1000, ADET/DİLİM = 1) saklanır: malzemenin sayım birimi sonradan
 * değişse ya da malzeme pasif yapılsa da geçmiş ayın stok değeri değişmez.
 *
 * `base`: kişinin formu açtığında gördüğü kayıtlı miktar. Arada başkası o satırı kaydettiyse (iki kişi aynı anda
 * sayıyor) üzerine yazılmaz, hata döner ve sayfa yenilenir; kişi yeni değeri görüp isterse yeniden kaydeder.
 *
 * `branchId`: formun gösterdiği şube. Sayım ona yazılır, gönderim anındaki seçime değil (formCountBranch): çerez sekmeler
 * arasında ortaktır, başka sekmede seçici değişince açık kalan sayım öbür şubeye inerdi.
 */
export async function saveStockCounts(month: string, entries: { ingredientId: number; qty: number | null; base?: number | null }[], branchId?: string | null) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await ekranAcikOlmali("/panel/sayim", branchId ?? null);
    const m = zMonth.parse(month);
    // Personel bu ayı, geçen ayı yalnız ayın ilk 10 gününde değiştirir (sayim/logic.ts staffCountIssue)
    if (staffCountIssue(me.role, m, undefined, "tr")) throw new UserError(ikiDilde((dil) => staffCountIssue(me.role, m, undefined, dil)!));
    const data = z
      .array(
        z.object({
          ingredientId: z.number().int().positive(),
          qty: z.number().finite().min(0, zMetin(stokHata, (m) => m.miktarNegatifOlamaz)).nullable(),
          base: z.number().finite().nullable().optional(),
        }),
      )
      .max(1000)
      .parse(entries);
    // Sayım şube başına (docs/SUBE.md): formun gösterdiği şubeye yazılır (formCountBranch), gönderim anındaki seçime
    // değil; şubeyi göndermeyen eski sekmede seçili fiziksel şube ("Tümü" ya da online kanal seçiliyken birden çok kasa açıksa ret). Yazım o
    // şubenin kapsamında (ay satırının kasa denetimi de o şubenin). Anahtar (ay, şube, malzeme): şubesiz okuma ya da
    // silme başka şubenin sayımına dokunurdu
    const sube = await formCountBranch(zFormBranch.parse(branchId));
    return withBranchScope(sube, async () => {
      const db = getDb();
      const buSube = eq(s.stockCounts.branchId, sube);
      const filled = data.filter((x) => x.qty !== null);
      const removed = await db.transaction(async (tx) => {
        // Şubenin defter kilidi, paylaşımlı (ST1-6 dilim 6-3a): aynı şubede iki kişinin sayımı birbirini beklemez, mühür
        // açık sayım yazımını bekler. İşlemin ilk ifadesi; mühür yazılırken en çok birkaç saniye bekler, dolarsa hiçbir şey
        // yazmadan "yeniden kaydedin" (src/server/stok-defteri-muhurlu.ts lockLedgerForCount)
        await lockLedgerForCount(tx, [sube]);
        // Kapalı aya sayım yazılmaz (L7; dönem Ayarlar › Dönem kapanışı'ndan açılır); kilit yazımla aynı işlemde
        await assertMonthOpen(tx, m);
        // Personel, şubenin mühürlü stok dönemini kapatan ayın sayımını değiştiremez (yönetici elle mühürlediyse 10'una dek açık
        // pencere de kapanır; ST1-6 dilim 2a, plan §10.1); denetim yazımla aynı işlemde ve defter kilidinden SONRA (mühür bu
        // arada yazıldıysa burada görülür)
        const sealedIssue = await staffSealedCountIssue(tx, me.role, m, sube);
        if (sealedIssue) throw new UserError(sealedIssue);
        // Ay satırı yalnızca gerçekten sayım yazılınca açılır: yalnızca silen bir kayıt boş ay bırakmasın
        if (filled.length) await tx.insert(s.months).values({ month: m, branchId: sube }).onConflictDoNothing();
        const checked = data.filter((e) => e.base !== undefined);
        if (checked.length) {
          const current = new Map(
            (
              await tx
                .select({ id: s.stockCounts.ingredientId, qty: s.stockCounts.qty })
                .from(s.stockCounts)
                .where(and(eq(s.stockCounts.month, m), buSube, inArray(s.stockCounts.ingredientId, checked.map((e) => e.ingredientId))))
            ).map((r) => [r.id, r.qty]),
          );
          const stale = checked.filter((e) => {
            const now = current.get(e.ingredientId) ?? null;
            return now !== e.base && now !== e.qty;
          });
          if (stale.length) {
            const names = (
              await tx
                .select({ name: s.ingredients.name })
                .from(s.ingredients)
                .where(inArray(s.ingredients.id, stale.map((e) => e.ingredientId)))
            ).map((r) => r.name);
            // Form yeni değerleri alsın: dokunulmayan satırlar güncellenir, çakışanlar işaretlenir
            refresh();
            throw new UserError(
              dilli(stokHata, (m) => m.buAradaBaskasiTarafindanKaydedildi(names.slice(0, 3).join(", "), names.length > 3 ? m.veKalemDaha(names.length - 3) : "")),
            );
          }
        }
        const clear = data.filter((e) => e.qty === null).map((e) => e.ingredientId);
        const deleted = clear.length
          ? (
              await tx
                .delete(s.stockCounts)
                .where(and(eq(s.stockCounts.month, m), buSube, inArray(s.stockCounts.ingredientId, clear)))
                .returning({ id: s.stockCounts.ingredientId })
            ).length
          : 0;
        if (!filled.length) {
          if (deleted) await dropEmptyStockMonth(tx, m, sube);
          return deleted;
        }
        const ids = filled.map((e) => e.ingredientId);
        const ings = new Map(
          (
            await tx
              .select({ id: s.ingredients.id, name: s.ingredients.name, countUnit: s.ingredients.countUnit, active: s.ingredients.active })
              .from(s.ingredients)
              .where(inArray(s.ingredients.id, ids))
          ).map((i) => [i.id, i]),
        );
        const existing = new Map(
          (
            await tx
              .select({ ingredientId: s.stockCounts.ingredientId, qty: s.stockCounts.qty, factor: s.stockCounts.factor })
              .from(s.stockCounts)
              .where(and(eq(s.stockCounts.month, m), buSube, inArray(s.stockCounts.ingredientId, ids)))
          ).map((c) => [c.ingredientId, c]),
        );
        // Pasif ama aktif bir ürünün reçetesinde geçen malzeme listede kalır (engine.ts countable ile aynı kural)
        const inUse = await activeProductsUsing(
          tx,
          [...ings.values()].filter((i) => !i.active && i.countUnit).map((i) => i.id),
        );
        for (const e of filled) {
          const ing = ings.get(e.ingredientId);
          if (!ing) throw new UserError(dilli(stokHata, (m) => m.malzemeBulunamadiSayfayiYenileyin));
          const prev = existing.get(e.ingredientId);
          const countable = isCountable(ing, inUse.has(ing.id));
          if (!countable && !prev) throw new UserError(dilli(stokHata, (m) => m.sayimListesindeDegilPasifYa(ing.name)));
          // Pasif / sayılmaz malzemenin eski sayımı ve değişmeyen miktar eski birimiyle kalır; yeni girilen miktar bugünkü birimle
          const factor =
            !countable || (prev && prev.qty === e.qty) ? (prev?.factor ?? countFactor(ing.countUnit)) : countFactor(ing.countUnit);
          await tx
            .insert(s.stockCounts)
            .values({ month: m, branchId: sube, ingredientId: e.ingredientId, qty: e.qty!, factor, countedBy: me.name })
            .onConflictDoUpdate({
              // Benzersiz dizin (ay, şube, malzeme): şubesiz hedef çalışma anında düşer ("no unique or exclusion constraint")
              target: [s.stockCounts.month, s.stockCounts.branchId, s.stockCounts.ingredientId],
              set: { qty: e.qty!, factor, countedBy: me.name, updatedAt: new Date() },
            });
        }
        return deleted;
      });
      // İşlem geçmişi silinen sayımları da söyler ("2 sayım silindi"); hiçbir şey değişmediyse kayıt yazılmaz
      const parts = [filled.length ? `${filled.length} kalem` : "", removed ? `${removed} sayım silindi` : ""].filter(Boolean); // dil-sabit: işlem geçmişi
      if (parts.length) await logActivity(me, "Stok sayımı", countLogDetail(m, parts.join(", "), await branchName(sube)));
      refresh();
      return { saved: filled.length, removed };
    });
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Sayımın şubesinin adı (işlem geçmişinin ayrıntısı, `countLogDetail`) */
async function branchName(id: string): Promise<string> {
  return (await listBranches()).find((b) => b.id === id)?.name ?? id;
}

/**
 * Sayımı silinen ayda başka hiçbir kayıt kalmadıysa (ay bilgisi, satış, gelir-gider, sayım, ek kalem) içi boş ay
 * satırını kaldırır; deneme için açılmış ay ay seçicide kalmaz. Değer taşıyan hiçbir kayıt silinmez (kasa raporu
 * olan ayda elle yazılmış 0 da değerdir: src/lib/cash-month.ts monthRowEmpty).
 */
async function dropEmptyStockMonth(tx: Tx, month: string, sube: string) {
  // Ay satırının anahtarı (ay, şube): şubesiz okuma ya da silme başka şubenin ayını düşürürdü
  const [row] = await tx.select().from(s.months).where(and(eq(s.months.month, month), eq(s.months.branchId, sube)));
  if (!row) return;
  const zeros = row.discounts === 0 || row.offRevenue === 0;
  if (!monthRowEmpty(row, zeros && (await hasTillRowsIn(month, tx)))) return;
  const [counts, extras, lines, pnl] = await Promise.all([
    tx.select({ n: sql<number>`count(*)::int` }).from(s.stockCounts).where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, sube))),
    tx.select({ n: sql<number>`count(*)::int` }).from(s.stockExtras).where(and(eq(s.stockExtras.month, month), eq(s.stockExtras.branchId, sube))),
    tx.select({ n: sql<number>`count(*)::int` }).from(s.salesLines).where(and(eq(s.salesLines.month, month), eq(s.salesLines.branchId, sube))),
    tx.select({ n: sql<number>`count(*)::int` }).from(s.pnlEntries).where(eq(s.pnlEntries.month, month)),
  ]);
  if ([counts, extras, lines, pnl].some((r) => (r[0]?.n ?? 0) > 0)) return;
  await tx.delete(s.months).where(and(eq(s.months.month, month), eq(s.months.branchId, sube)));
}

/**
 * "Listede olmayanlar", yönetici için (fiyatıyla). Ayı silip yeniden yazmaz: kalemler ad + birimle eşlenir, yalnız
 * yöneticinin formdan kaldırdığı satır silinir (planAdminExtras); arada başkasının kaydettiği liste üzerine yazılmaz.
 * Liste sayım gibi şube başına: formun gösterdiği şubenin listesi okunur, eşlenir ve yazılır (`branchId`,
 * formCountBranch; göndermeyen eski sekmede seçili fiziksel şube); öbür şubenin aynı adlı kalemi güncellenmez, silinmez
 * (21 Kasım denetimi #19/#24).
 */
export async function saveStockExtras(
  month: string,
  extras: { name: string; unit: string; qty: number; unitPrice: number }[],
  base?: string,
  branchId?: string | null,
) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim");
    const m = zMonth.parse(month);
    const data = z
      .array(z.object({ name: zText(dilli(stokHata, (k) => k.ad), 120), unit: zText(dilli(stokHata, (k) => k.birim), 20), qty: z.number().finite().min(0), unitPrice: z.number().finite().min(0) }))
      .max(100)
      .parse(extras);
    const b = z.string().max(20_000).optional().parse(base);
    // Formun gösterdiği şubenin listesi (formCountBranch; sayımla aynı kural)
    const sube = await formCountBranch(zFormBranch.parse(branchId));
    return withBranchScope(sube, async () => {
      const db = getDb();
      const buSube = and(eq(s.stockExtras.month, m), eq(s.stockExtras.branchId, sube));
      // Birim fiyat yazar: formun şubesinin para birimi de açık olmalı (P3; kapı seçili kapsama yukarıda bakar)
      await paraAcikOlmali("/panel/sayim", sube);
      const changed = await db.transaction(async (tx) => {
        // Listede olmayanlar da sayımdır (mührün açılışına girer): şubenin defter kilidi, paylaşımlı (saveStockCounts gibi)
        await lockLedgerForCount(tx, [sube]);
        // Birim fiyatlı kalem şubenin para kaydıdır: şube satırı kilitli (K-05; Stok sayımı yalnız Türk lirası şubede açık)
        await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, sube);
        await assertMonthOpen(tx, m);
        const existing = await lockExtras(tx, m, sube, b);
        const res = planAdminExtras(existing, data, "tr");
        if (!res.ok) throw new UserError(ikiDilde((dil) => planHatasi(planAdminExtras(existing, data, dil))));
        const { updates, deletes, inserts } = res.plan;
        if (inserts.length) await tx.insert(s.months).values({ month: m, branchId: sube }).onConflictDoNothing();
        for (const u of updates)
          await tx
            .update(s.stockExtras)
            .set({ name: u.name, unit: u.unit, qty: u.qty, unitPrice: u.unitPrice })
            .where(and(eq(s.stockExtras.id, u.id), buSube));
        if (deletes.length) await tx.delete(s.stockExtras).where(and(buSube, inArray(s.stockExtras.id, deletes)));
        if (inserts.length) await tx.insert(s.stockExtras).values(inserts.map((d) => ({ ...d, month: m, branchId: sube })));
        if (!data.length) await dropEmptyStockMonth(tx, m, sube);
        return updates.length + deletes.length + inserts.length;
      });
      // "N kalem" değişen satır sayısı (personelin kaydıyla aynı anlam); değişiklik yoksa kayıt yazılmaz
      if (changed) await logActivity(me, "Sayım ek kalemleri", countLogDetail(m, `${changed} kalem`, await branchName(sube)));
      refresh();
      return null;
    });
  });
}
