"use server";

import { and, eq, gte, inArray, isNull, lte, max, ne, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { daysInMonth } from "@/lib/calc/engine";
import { createPosMappingIndex, isSummaryRow, posMatchKey, samePosName } from "@/lib/calc/pos-paste";
import { monthRowEmpty } from "@/lib/cash-month";
import { cleanName, nameKey } from "@/lib/count-item";
import { zMetin } from "@/lib/dil/hata";
import { ayBilgisiHata } from "@/app/panel/satislar/ay-bilgisi-metin";
import { pendingProposalIssue } from "@/lib/recipe-change";
import { SITE_MENU_ID } from "@/lib/site-menu/schema";
import { monthLabel, num, tl } from "@/lib/format";
import { buildSaleItemIndex, saleItemProduct } from "@/lib/asilpos/day";
import { modposImportRule } from "@/lib/asilpos/sales";
import { monthSource } from "@/lib/asilpos/switch";
import { todayTR } from "@/lib/reminders";
import { zFormBranch } from "@/lib/branches";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { isTuruOf } from "@/lib/sube-tipi";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { requireAdmin } from "@/server/auth/dal";
import { hasTillRowsIn } from "@/server/data/cash-reports";
import { insertProduct } from "@/server/data/product-create";
import { lockNewProducts, pendingNewProposalRows } from "@/server/data/recipe-requests";
import { andWhere, currentBranchScope, currentParaBranchWhere, formBranch, withBranchScope } from "@/server/branch-scope";
import { getBranch } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { yabanciHaric, yabanciOlan, yabanciSatirReddi, yabanciSubeler, yalnizYabancidaGecen } from "@/server/asilpos/ad-esleme";
import { loadBranchSwitchDay } from "@/server/asilpos/branch";
import { writePosMapping } from "@/server/asilpos/pos-mapping";
import { rematchPosSalesByName } from "@/server/asilpos/rematch";
import { kapsamKayitlariKapisi } from "@/server/kapsam-kosulu";
import { kayitParasi, paraKaydiKilidi } from "@/server/para";
import { createLinkedProducts } from "@/server/site-menu/link";
import { lockMenu } from "@/server/site-menu/sync";
import { writeCoverage } from "@/server/sales-coverage";

import { logActivity } from "./log";
import { attempt, UserError, zMoney, zMonth, zOptText, zText } from "./util";
import { assertMonthOpen } from "@/server/closed-period";

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Şubenin ay satırını açar; alanları boş (indirim ve ödenmez dahil): boş alan kasa raporlarından dolar (src/lib/cash-month.ts) */

/**
 * Satışlar'ın yazımının şubesi (docs/SUBE.md › Yazarken hangi şube): formun gösterdiği şube (`formBranch(raw, "sales")`).
 * Etkin fiziksel şube olmalı: online kanalın kasa satışı yok, kanal seçiliyken ay ve liste "online" şubesine inmesin.
 * "Tümü"de birden çok kasa açıkken şubeyi göndermeyen form reddedilir (sessizce Tuzla'ya inmez)
 */
const salesBranch = (raw: unknown) => formBranch(zFormBranch.parse(raw), "sales", { requireExplicit: true });

/**
 * Ay satırı tamamen boşsa (ciro, açık gün, indirim, ödenmez, kartlı oran, not yok) ve o aya bağlı satış satırı ya da
 * Gelir-gider girişi kalmadıysa satırı siler; böylece yanlışlıkla açılan ay (ör. deneme ayı) ay seçicide kalmaz.
 * Hiçbir değer kaybolmaz: yalnızca içi boş kayıt kalkar (kasa raporu olan ay kasadan yine görünür). İndirim ve
 * ödenmezin 0'ı yalnız ayın kasa raporu yoksa boş sayılır (src/lib/cash-month.ts monthRowEmpty).
 */
async function dropEmptyMonth(db: Db | Tx, month: string, sube: string): Promise<boolean> {
  // Ay satırının anahtarı (ay, şube): şubesiz silme başka şubenin ayını düşürürdü. Kasa raporu o şubenin
  return withBranchScope(sube, () => dropEmptyBranchMonth(db, month, sube));
}

async function dropEmptyBranchMonth(db: Db | Tx, month: string, sube: string): Promise<boolean> {
  const ayinSatiri = and(eq(s.months.month, month), eq(s.months.branchId, sube));
  const satirlar = and(eq(s.salesLines.month, month), eq(s.salesLines.branchId, sube));
  const [row] = await db.select().from(s.months).where(ayinSatiri);
  if (!row) return false;
  const zeros = row.discounts === 0 || row.offRevenue === 0;
  if (!monthRowEmpty(row, zeros && (await hasTillRowsIn(month, db)))) return false;
  const [lines] = await db.select({ n: sql<number>`count(*)::int` }).from(s.salesLines).where(satirlar);
  const [pnl] = await db.select({ n: sql<number>`count(*)::int` }).from(s.pnlEntries).where(eq(s.pnlEntries.month, month));
  if ((lines?.n ?? 0) > 0 || (pnl?.n ?? 0) > 0) return false;
  await db.delete(s.months).where(ayinSatiri);
  return true;
}

/** Ay bilgisinin ret cümleleri: değeri Türkçesi, İngilizcesi kayıt defterinde (docs/DIL.md › Hata iletileri) */
const H = (f: (m: (typeof ayBilgisiHata)["tr"]) => string) => zMetin(ayBilgisiHata, f);

const monthInfoSchema = z
  .object({
    month: zMonth,
    openDays: z.number().int(H((m) => m.gunTamSayi)).min(0, H((m) => m.gunNegatif)).nullable(),
    posRevenue: z.number().finite().min(0, H((m) => m.ciroNegatif)).nullable(),
    // Boş (null): kasa raporlarından; 0 elle yazılmış sıfırdır
    discounts: z.number().finite().min(0, H((m) => m.indirimNegatif)).nullable(),
    offRevenue: z.number().finite().min(0, H((m) => m.odenmezNegatif)).nullable(),
    cardShare: z.number().finite().min(0, "Oran negatif olamaz").max(1, "Oran en fazla %100").nullable().default(null),
    note: zOptText(1000),
    /** Formun gösterdiği şube (salesBranch); göndermeyen eski sekmede seçili şube */
    branchId: zFormBranch,
  })
  .superRefine((d, ctx) => {
    // Açık gün en fazla ayın gün sayısı (Eylül 30, Şubat 28/29); fazlası sabit giderleri %100'ün üstüne taşır
    const dim = daysInMonth(d.month);
    if (d.openDays !== null && d.openDays > dim) {
      ctx.addIssue({ code: "custom", path: ["openDays"], message: `En fazla ${dim} gün (${monthLabel(d.month)} ${dim} gün çeker)` });
    }
  });

export async function saveMonthInfo(input: z.input<typeof monthInfoSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { branchId, ...data } = monthInfoSchema.parse(input);
    // Formun şubesinin ay satırı; kasa raporu okumaları (hasTillRowsIn) da o şubenin
    const sube = await salesBranch(branchId);
    // Satışlar P10a'dan beri yabancı para birimli şubede de açık ("hazir"; src/lib/ekran-para.ts, P3'ün para kapısı yok):
    // ciro, indirim ve ödenmez o şubenin kendi ay satırına, kendi para biriminde yazılır (Türk lirası değeri değil);
    // kuruşsuz para biriminde (KES) küsurat reddedilir
    const para = await kayitParasi(sube);
    if ([data.posRevenue, data.discounts, data.offRevenue].some((v) => v !== null && kesirAsar(v, para))) throw new UserError(KESIRSIZ_TUTAR);
    return withBranchScope(sube, async () => {
      const { removed, kasa } = await getDb().transaction(async (tx) => {
        await paraKaydiKilidi(tx, para.birim, sube); // K-05: şube satırı kilitli, para birimi yazılan tutarınki
        // Kapalı ayın cirosu panelden değişmez (L7); kilit yazımla aynı işlemde
        await assertMonthOpen(tx, data.month);
        await tx
          .insert(s.months)
          .values({ ...data, branchId: sube, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [s.months.month, s.months.branchId],
            set: {
              openDays: data.openDays,
              posRevenue: data.posRevenue,
              discounts: data.discounts,
              offRevenue: data.offRevenue,
              cardShare: data.cardShare,
              note: data.note,
              updatedAt: new Date(),
            },
          });
        // Bütün alanlar boşaltıldıysa ve ayda başka kayıt yoksa boş ay satırı kalmasın
        const removed = await dropEmptyMonth(tx, data.month, sube);
        // Boş alan, ayın kasa raporu varsa oradan gelir: işlem geçmişi ve ekrandaki bildirim bunu söyler ("boşaltıldı" değil)
        return { removed, kasa: await hasTillRowsIn(data.month, tx) };
      });
      const empty = kasa ? "kasadan" : "boş";
      await logActivity(
        me,
        "Ay bilgisi",
        removed
          ? `${monthLabel(data.month)}: ${kasa ? "elle yazılanlar boşaltıldı, bilgiler kasa raporlarından" : "bilgiler boşaltıldı"}`
          : `${monthLabel(data.month)}: ciro ${data.posRevenue === null ? empty : para.tl(data.posRevenue)}, açık gün ${data.openDays ?? empty}`,
      );
      refresh();
      return { removed, kasa };
    });
  });
}

const lineSchema = z.object({
  posName: zText("Ürün adı", 160),
  qty: z.number().finite(),
  revenue: z.number().finite(),
});

/**
 * Bir satırı ürünle (ya da HİZMET ile) eşleştirir, aynı aydaki aynı adlı eşleşmemiş satırlara uygular ve
 * POS adını hatırlar. Hafıza anahtarı posMatchKey'dir (büyük/küçük harf ve I/İ farkı yok); aynı anahtara
 * düşen eski kayıtlar (ör. "LATTE MEDİUM" ile "LATTE MEDIUM") tek kayıtta birleşir. Para birimi ana para birimi olmayan
 * şubenin satırı eşleştirilmez (P7; src/lib/ad-esleme.ts): UserError, hiçbir şey yazılmaz (hafıza da)
 */
async function writeMatch(
  tx: Tx,
  line: { id: number; month: string; branchId: string; posName: string },
  productId: number | null,
  isService: boolean,
  applyToSameName: boolean,
  storedNames: string[],
): Promise<number> {
  yabanciSatirReddi(await yabanciSubeler(tx), [line.branchId]);
  await tx.update(s.salesLines).set({ productId, isService }).where(eq(s.salesLines.id, line.id));
  let others = 0;
  if (applyToSameName) {
    const candidates = await tx
      .select({ id: s.salesLines.id, posName: s.salesLines.posName })
      .from(s.salesLines)
      .where(and(eq(s.salesLines.month, line.month), eq(s.salesLines.branchId, line.branchId), isNull(s.salesLines.productId), eq(s.salesLines.isService, false)));
    const ids = candidates.filter((o) => o.id !== line.id && samePosName(o.posName, line.posName)).map((o) => o.id);
    if (ids.length) await tx.update(s.salesLines).set({ productId, isService }).where(inArray(s.salesLines.id, ids));
    others = ids.length;
  }
  await writeMapping(tx, line.posName, productId, isService, storedNames);
  // Aynı adla gelmiş ürünsüz AsilPOS satırları da bağlanır (denetim E-33; yalnız ürünsüzler, ekranda sayılmaz)
  await rematchPosSalesByName(tx, line.posName, { productId, isService });
  return others;
}

/** POS adı hafızası: src/server/asilpos/pos-mapping.ts (Ürünler › Kasada var, panelde yok da yazar) */
const writeMapping = writePosMapping;

/** Satırı bir ürünle (ya da HİZMET ile) eşleştirir ve POS adını hatırlar. productId null + isService false = eşleşmeyi ve hafızayı kaldırır. */
export async function setLineMatch(lineId: number, productId: number | null, isService: boolean, applyToSameName = true) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const db = getDb();
    const [line] = await db.select().from(s.salesLines).where(eq(s.salesLines.id, z.number().int().parse(lineId)));
    if (!line) throw new UserError("Satır bulunamadı");
    const pid = isService ? null : productId === null ? null : z.number().int().parse(productId);
    if (pid) {
      const [p] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.id, pid));
      if (!p) throw new UserError("Ürün bulunamadı");
    }
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    const others = await db.transaction(async (tx) => {
      // Kapalı ayın satırı eşleştirilmez (L7; maliyeti değişirdi); kilit yazımla aynı işlemde
      await assertMonthOpen(tx, line.month);
      return writeMatch(tx, line, pid, isService, applyToSameName, index.storedNames(line.posName));
    });
    await logActivity(
      me,
      "POS eşleştirmesi",
      `${line.posName} → ${isService ? "HİZMET" : pid ? `ürün #${pid}` : "eşleşmedi (hafızadan silindi)"}${others ? ` · aynı adlı ${others} satır daha` : ""}`,
    );
    refresh();
    return { others };
  });
}

/**
 * Önerilen eşleşmeleri tek seferde uygular (Satış satırları > "Önerileri uygula"). Her biri tek tek
 * eşleştirmeyle aynıdır: satır, aynı adlı satırlar ve hafıza güncellenir.
 */
export async function applyLineMatches(month: string, items: { lineId: number; productId: number }[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const m = zMonth.parse(month);
    const list = z
      .array(z.object({ lineId: z.number().int(), productId: z.number().int() }))
      .min(1, "Uygulanacak öneri yok")
      .max(500)
      .parse(items);
    const db = getDb();
    const lines = await db
      .select()
      .from(s.salesLines)
      .where(and(eq(s.salesLines.month, m), inArray(s.salesLines.id, list.map((i) => i.lineId))));
    const byId = new Map(lines.map((l) => [l.id, l]));
    const productIds = [...new Set(list.map((i) => i.productId))];
    const known = new Set((await db.select({ id: s.products.id }).from(s.products).where(inArray(s.products.id, productIds))).map((p) => p.id));
    const mappings = await db.select().from(s.posMappings);
    const index = createPosMappingIndex(mappings);
    let applied = 0;
    let others = 0;
    await db.transaction(async (tx) => {
      await assertMonthOpen(tx, m);
      for (const it of list) {
        const line = byId.get(it.lineId);
        // Bu arada eşleştirilmiş ya da silinmiş satır atlanır (başka sekmede değişmiş olabilir)
        if (!line || line.productId || line.isService || !known.has(it.productId)) continue;
        others += await writeMatch(tx, line, it.productId, false, true, index.storedNames(line.posName));
        applied++;
      }
    });
    if (!applied) throw new UserError("Öneriler uygulanamadı; satırlar değişmiş olabilir. Sayfayı yenileyin.");
    await logActivity(me, "POS eşleştirmesi", `${monthLabel(m)}: ${applied} öneri uygulandı${others ? ` (aynı adlı ${others} satır daha)` : ""}`);
    refresh();
    return { applied, skipped: list.length - applied };
  });
}

const asilposMatchSchema = z.object({
  /** Satışlar'ın ayı: o ayın satırı (current) ve aynı adlı ürünsüz satırları seçilene geçer; null (Ayarlar › AsilPOS) yalnız ürünsüzler */
  month: zMonth.nullable(),
  posName: zText("Ürün adı", 160),
  productId: z.number().int().positive().nullable(),
  isService: z.boolean(),
  /** Satışlar'daki ay toplamı satırının şimdiki eşleşmesi (satır ad + ürün + hizmet başınadır); verilmezse yalnız ürünsüzler */
  current: z.object({ productId: z.number().int().positive().nullable(), isService: z.boolean() }).nullish(),
});

/**
 * Gün sonu satırı her yazışta (sonraki gün, düzeltme gönderimi) önce AsilPOS'un hizmet işaretiyle, sonra panelin satış
 * kalemi ve boyuyla (POS-KİMLİK, `pos_daily_sales.sale_item_id`), sonra sitenin kalemi ve boyuyla, en son POS adı
 * eşleştirmesiyle bulunur (src/lib/asilpos/day.ts resolvePosLine). Hizmet işaretli, panelin kalemiyle ya da sitenin bağlı
 * kalemiyle gelen satırı Satışlar'da başka ürüne bağlamak kalıcı olmaz: sonraki gün sonu (Pavo sonucuyla gelen yeniden
 * gönderim dahil) eski ürüne yazar, ad hafızası da aynı adlı ürünsüz satırları yeni ürüne bağlardı. Bu yüzden reddedilir,
 * düzeltmenin yeri söylenir (denetim B08 incelemesi). Siteye bağsız kalem satırını HİZMET yapmak kalıcıdır (adın HİZMET
 * eşleştirmesi kalem adımını atlatır), reddedilmez
 */
async function refuseUnstableMatch(
  tx: Tx,
  posName: string,
  rows: readonly { siteMenuId: string | null; slot: "M" | "L" | null; asilposService: boolean; saleItemId: number | null }[],
  productId: number | null,
  isService: boolean,
) {
  if (!isService && rows.some((x) => x.asilposService)) {
    throw new UserError(
      `“${posName}” AsilPOS'tan hizmet (karaoke) olarak geliyor; gün sonları onu hep HİZMET yazar, burada ürüne bağlanamaz. Değiştirmek için kalemin hizmet işaretini AsilPOS'ta kaldırın.`,
    );
  }
  const itemIds = [...new Set(rows.flatMap((x) => (x.saleItemId ? [x.saleItemId] : [])))];
  if (itemIds.length) {
    const itemRows = await tx
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, saleItemId: s.products.saleItemId })
      .from(s.products)
      .where(inArray(s.products.saleItemId, itemIds));
    const bySaleItem = buildSaleItemIndex(itemRows);
    for (const x of rows) {
      const id = saleItemProduct(bySaleItem, x);
      if (id === undefined || (isService && x.siteMenuId === null) || (!isService && id === productId)) continue;
      const p = itemRows.find((r) => r.id === id)!;
      throw new UserError(
        `“${posName}” kasadan panelin satış kalemiyle geliyor ve ${p.name} · ${p.size} ürününe bağlı; gün sonları onu hep bu ürüne yazar. Kalıcı değiştirmek için Ürünler'de kalemin satırını (boyunu ya da kalemini) düzeltin.`,
      );
    }
  }
  const keys = new Set(rows.flatMap((x) => (x.siteMenuId && x.slot ? [`${x.siteMenuId}|${x.slot}`] : [])));
  if (!keys.size) return;
  const linked = await tx
    .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, slot: s.products.siteMenuSlot })
    .from(s.products)
    .where(inArray(s.products.siteMenuId, [...new Set([...keys].map((k) => k.split("|")[0]))]));
  const site = linked.find((p) => keys.has(`${p.siteMenuId}|${p.slot}`) && (isService || p.id !== productId));
  if (site) {
    throw new UserError(
      `“${posName}” AsilPOS'tan sitenin kalemiyle geliyor ve ${site.name} · ${site.size} ürününe bağlı; gün sonları onu hep bu ürüne yazar. Kalıcı değiştirmek için kalemin bağlantısını Ürünler › Site menüsü'nden düzeltin.`,
    );
  }
}

/**
 * AsilPOS ay toplamı satırının eşleştirmesinin çekirdeği (matchAsilposName ve Satışlar'ın "Yeni ürün aç"ı, aynı işlemde):
 * `month` verilirse tıklanan ay toplamının günleri (`current` eşleşmesi) ve o ayın aynı adlı ürünsüz günleri seçilene geçer,
 * ad hafızaya yazılır ve başka aylardaki ürünsüz satırlar bağlanır. Ürün seçilmez ve hizmet değilse (`clearing`) tıklanan
 * satırlar ürünsüz kalır, ad (eski ürün işareti dahil) hafızadan silinir
 */
async function matchAsilposRows(
  tx: Tx,
  o: {
    month: string | null;
    current: { productId: number | null; isService: boolean } | null;
    posName: string;
    pid: number | null;
    isService: boolean;
    clearing: boolean;
    index: ReturnType<typeof createPosMappingIndex<typeof s.posMappings.$inferSelect>>;
  },
) {
  const { posName, pid, isService, clearing } = o;
  const t = s.posDailySales;
  let month: { date: string }[] = [];
  if (o.month) {
    const cur = o.current;
    const unmatched = and(isNull(t.productId), eq(t.isService, false));
    const same = cur ? and(cur.productId === null ? isNull(t.productId) : eq(t.productId, cur.productId), eq(t.isService, cur.isService)) : undefined;
    // P7: yabancı para birimli şubenin günü seçilmez (hiçbir ürüne geçmez); böyle şube yokken koşul yok. Perakende kimliği
    // taşıyan mağaza satırı (KP-20b; kataloğa bağlı, reddedilen ya da bağı düşmüş) da seçilmez: panelin ürününe bağlanmaz
    const yabanci = await yabanciSubeler(tx);
    const ay = and(gte(t.date, `${o.month}-01`), lte(t.date, `${o.month}-31`), same ? or(same, unmatched) : unmatched);
    const rows = await tx
      .select({ id: t.id, posName: t.posName, productId: t.productId, isService: t.isService, siteMenuId: t.siteMenuId, slot: t.slot, asilposService: t.asilposService, saleItemId: t.saleItemId })
      .from(t)
      .where(and(ay, isNull(t.perakendeKimligi), yabanciHaric(t.branchId, yabanci)));
    const key = posMatchKey(posName);
    type Satir = { posName: string; productId: number | null; isService: boolean };
    // Tıklanan satır: bu ad ve şimdiki eşleşme; ürünsüzler adın anahtarıyla (eşleşme kaldırılırken yalnız tıklanan)
    const clicked = (x: Satir) => cur !== null && x.posName.replace(/\s+/g, " ").trim() === posName && x.productId === cur.productId && x.isService === cur.isService;
    const open = (x: Satir) => !clearing && x.productId === null && !x.isService && posMatchKey(x.posName) === key;
    const chosen = rows.filter((x) => clicked(x) || open(x));
    if (!rows.some((x) => (cur ? clicked(x) : open(x)))) {
      // Tıklanan satır yalnız yabancı şubede: o şubenin satırı elle de bağlanmaz (ekranı P3'te kapalı; bu sunucu kapısı)
      if (yabanci.length) {
        const disarida = await tx
          .select({ branchId: t.branchId, posName: t.posName, productId: t.productId, isService: t.isService })
          .from(t)
          .where(and(ay, inArray(t.branchId, yabanci.map((b) => b.id))));
        yabanciSatirReddi(yabanci, disarida.filter((x) => (cur ? clicked(x) : open(x))).map((x) => x.branchId));
      }
      throw new UserError("Bu AsilPOS satırı bu arada değişmiş; sayfayı yenileyin.");
    }
    await refuseUnstableMatch(tx, posName, chosen, pid, isService);
    const ids = chosen.map((x) => x.id);
    month = await tx.update(t).set({ productId: pid, isService }).where(inArray(t.id, ids)).returning({ date: t.date });
  } else {
    // Ay vermeden (Ayarlar › AsilPOS): yalnız yabancı para birimli şubede geçen ad (ürünsüz gün sonu satırı, ikram ya da
    // iptal satırı) oradan bağlanmaz (P7; ad hafızaya da yazılmaz): eşleme o şubenin satırını bağlamaz, ad listede kalırdı.
    // Türk lirası şubesinde de geçen ya da hiç geçmeyen ad bugünkü gibi
    const yabanci = await yabanciSubeler(tx);
    const disarida = await yalnizYabancidaGecen(tx, yabanci, posName);
    if (disarida) yabanciSatirReddi(yabanci, [disarida.id]);
  }
  await writeMapping(tx, posName, pid, isService, o.index.storedNames(posName));
  const others = await rematchPosSalesByName(tx, posName, { productId: pid, isService });
  return { days: new Set(month.map((x) => x.date)).size, others };
}

/**
 * AsilPOS satırını (ay toplamı ya da kartın eşleşmeyen adı) bir ürüne ya da HİZMET'e bağlar (docs/ASILPOS.md › Günlük
 * satış; denetim E-33). POS adı hafızaya yazılır (ModPOS satırının eşleştirmesiyle aynı hafıza, anahtar posMatchKey) ve
 * adı aynı anahtara düşen ürünsüz AsilPOS satırları her ayda, yeniden gönderim olmadan bağlanır. `month` verilirse
 * (Satışlar) ModPOS satırındaki gibi: tıklanan ay toplamının satırları (bu ad, `current` eşleşmesi; bağlıysa da) ve o ayın
 * aynı adlı ürünsüz satırları seçilene geçer; aynı adın başka ürüne bağlı satırı (ör. sitenin öteki boyu) değişmez. Ürün
 * seçilmez ve hizmet değilse tıklanan satırlar ürünsüz kalır, ad hafızadan silinir. AsilPOS'un hizmet işaretli, panelin
 * satış kalemiyle ya da sitenin bağlı kalemiyle gelen satırı başka ürüne geçmez (refuseUnstableMatch): sonraki gün sonu
 * geri alırdı.
 */
export async function matchAsilposName(input: z.input<typeof asilposMatchSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = asilposMatchSchema.parse(input);
    const posName = data.posName.replace(/\s+/g, " ");
    const pid = data.isService ? null : data.productId;
    const clearing = pid === null && !data.isService;
    // Eşleşmeyi kaldırmak yalnız Satışlar'daki bir ay toplamı satırında olur (ay ve şimdiki eşleşmesiyle)
    if (clearing && !(data.month && data.current)) throw new UserError("Bir ürün ya da HİZMET seçin");
    const db = getDb();
    if (pid) {
      const [p] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.id, pid));
      if (!p) throw new UserError("Ürün bulunamadı");
    }
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    const r = await db.transaction(async (tx) => {
      await assertMonthOpen(tx, data.month);
      return matchAsilposRows(tx, { month: data.month, current: data.current ?? null, posName, pid, isService: data.isService, clearing, index });
    });
    const target = data.isService ? "HİZMET" : pid ? `ürün #${pid}` : "eşleşmedi (hafızadan silindi)";
    await logActivity(
      me,
      "POS eşleştirmesi",
      `${posName} (AsilPOS) → ${target}${data.month ? ` · ${monthLabel(data.month)}: ${r.days} gün` : ""}${r.others ? ` · ürünsüz ${r.others} satır daha` : ""}`,
    );
    refresh();
    return r;
  });
}

/**
 * AsilPOS satırları için önerilen eşleşmeler tek seferde (Satışlar › "Önerileri uygula"; ModPOS satırları
 * applyLineMatches'le): her biri matchAsilposName gibi, ama yalnız o ayın hâlâ ürünsüz satırlarına (bu arada eşleştirilen ad
 * atlanır). Ad hafızaya yazılır, başka aylardaki ürünsüz satırlar da bağlanır. Para birimi ana para birimi olmayan şubenin
 * satırı bağlanmaz (P7); yalnız onda kalan ad atlanır.
 */
export async function applyAsilposMatches(month: string, items: { posName: string; productId: number }[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const m = zMonth.parse(month);
    const list = z
      .array(z.object({ posName: zText("Ürün adı", 160), productId: z.number().int().positive() }))
      .min(1, "Uygulanacak öneri yok")
      .max(500)
      .parse(items);
    const db = getDb();
    const productIds = [...new Set(list.map((i) => i.productId))];
    const known = new Set((await db.select({ id: s.products.id }).from(s.products).where(inArray(s.products.id, productIds))).map((p) => p.id));
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    const t = s.posDailySales;
    let applied = 0;
    let others = 0;
    await db.transaction(async (tx) => {
      await assertMonthOpen(tx, m);
      const yabanci = yabanciHaric(t.branchId, await yabanciSubeler(tx));
      for (const it of list) {
        if (!known.has(it.productId)) continue;
        const posName = it.posName.replace(/\s+/g, " ");
        const done = await tx
          .update(t)
          .set({ productId: it.productId, isService: false })
          .where(and(eq(t.posName, posName), gte(t.date, `${m}-01`), lte(t.date, `${m}-31`), isNull(t.productId), eq(t.isService, false), isNull(t.perakendeKimligi), yabanci))
          .returning({ id: t.id });
        if (!done.length) continue;
        await writeMapping(tx, posName, it.productId, false, index.storedNames(posName));
        others += await rematchPosSalesByName(tx, posName, { productId: it.productId, isService: false });
        applied++;
      }
    });
    if (!applied) throw new UserError("Öneriler uygulanamadı; satırlar değişmiş olabilir. Sayfayı yenileyin.");
    await logActivity(me, "POS eşleştirmesi", `${monthLabel(m)}: AsilPOS'ta ${applied} öneri uygulandı${others ? ` (ürünsüz ${others} satır daha)` : ""}`);
    refresh();
    return { applied, skipped: list.length - applied };
  });
}

/**
 * Eşleşmemiş satırın hâlâ eşleşmemiş olduğunu doğrular (başka sekmede ya da başka yöneticide eşleştirilmiş olabilir):
 * ModPOS satırı kimliğiyle, AsilPOS ay toplamı adıyla (o ayın ürünsüz günleri). "Eski ürün" ve "Yeni ürün aç" yalnız
 * eşleşmemiş (ya da zaten eski ürün işaretli) satırda çalışır; eşleşmiş satır önce "Eşleşmeyi kaldır"la açılır. Para
 * birimi ana para birimi olmayan şubenin satırı açık sayılmaz: yalnız onda kalan satır UserError (P7; ürün açılmaz, ad
 * hafızaya yazılmaz)
 */
async function assertOpenRow(tx: Tx, o: { month: string; posName: string; lineId: number | null }) {
  const stale = "Satır bu arada değişmiş; sayfayı yenileyin.";
  const yabanci = await yabanciSubeler(tx);
  if (o.lineId !== null) {
    const [line] = await tx.select().from(s.salesLines).where(eq(s.salesLines.id, o.lineId));
    if (!line || line.month !== o.month) throw new UserError("Satır bulunamadı");
    yabanciSatirReddi(yabanci, [line.branchId]);
    if (line.productId || line.isService) throw new UserError(stale);
    return line;
  }
  const d = s.posDailySales;
  const acik = and(gte(d.date, `${o.month}-01`), lte(d.date, `${o.month}-31`), isNull(d.productId), eq(d.isService, false), isNull(d.perakendeKimligi));
  const rows = await tx
    .select({ posName: d.posName })
    .from(d)
    .where(and(acik, yabanciHaric(d.branchId, yabanci)));
  const key = posMatchKey(o.posName);
  if (!rows.some((r) => posMatchKey(r.posName) === key)) {
    if (yabanci.length) {
      const disarida = await tx.select({ posName: d.posName, branchId: d.branchId }).from(d).where(and(acik, inArray(d.branchId, yabanci.map((b) => b.id))));
      yabanciSatirReddi(yabanci, disarida.filter((r) => posMatchKey(r.posName) === key).map((r) => r.branchId));
    }
    throw new UserError(stale);
  }
  return null;
}

const legacySchema = z.object({
  month: zMonth,
  posName: zText("Ürün adı", 160),
  /** ModPOS satırının kimliği; AsilPOS ay toplamında null */
  lineId: z.number().int().positive().nullable(),
});

/**
 * "Eski ürün: tahmini maliyetle bırak" (Satışlar › Ürünle eşleştir): ModPOS'ta kalmış, menüde artık olmayan ürünün satırı.
 * Ad ürünsüz ve hizmetsiz "eski ürün" olarak hatırlanır (pos_mappings.legacy): satır eşleşmeyen sayısından düşer, maliyeti
 * ortalama oranla tahmini kalır, aynı ad sonraki aylarda da böyle gelir. "Eşleşmeyi kaldır" geri alır (kaydı siler). Satış
 * satırlarına ve AsilPOS günlerine dokunulmaz (ciro, adet ve ürün bağı olduğu gibi)
 */
export async function setLegacyMatch(input: z.input<typeof legacySchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = legacySchema.parse(input);
    const posName = data.posName.replace(/\s+/g, " ");
    const db = getDb();
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    await db.transaction(async (tx) => {
      await assertMonthOpen(tx, data.month);
      const line = await assertOpenRow(tx, { month: data.month, posName, lineId: data.lineId });
      // Hafızaya istekteki ad yazılır; eski kasa satırının adından farklı olabilir (bayat sayfa: Tuzla ve Marina'da bugünkü
      // gibi kabul edilir). Yalnız yabancı para birimli şubede geçen ad Türkiye satırının kimliğiyle "eski ürün" yapılmaz
      // (P7). Yabancı şube yokken burada hiçbir şey okunmaz
      if (line && posMatchKey(line.posName) !== posMatchKey(posName)) {
        const yabanci = await yabanciSubeler(tx);
        const disarida = await yalnizYabancidaGecen(tx, yabanci, posName);
        if (disarida) yabanciSatirReddi(yabanci, [disarida.id]);
      }
      await writeMapping(tx, posName, null, false, index.storedNames(posName), true);
    });
    await logActivity(me, "POS eşleştirmesi", `${posName} → eski ürün (tahmini maliyetle bırakıldı) · ${monthLabel(data.month)}`);
    refresh();
    return null;
  });
}

/**
 * "Yeni ürün aç" yeni boyu açarken satış kalemi eşitlemesi (syncSaleItems) aynı adın bağsız öbür boyunun kalemine ekleyebilir.
 * O kalem bir şubenin menüsündeyse yeni boy o şubenin kasa menüsüne girerdi; "Yeni ürün aç" menüye dokunmaz, bu yüzden işlem
 * geri alınır (çağıranın işlemi) ve yeri söylenir: Ürünler › Yeni ürün (menüye girişi orada görülür ve şube seçilir)
 */
async function refuseJoinedMenuItem(tx: Tx, productId: number, name: string, size: string) {
  const [me] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId));
  if (!me?.saleItemId) return;
  const [mate] = await tx
    .select({ name: s.products.name, size: s.products.size })
    .from(s.products)
    .where(and(eq(s.products.saleItemId, me.saleItemId), ne(s.products.id, productId)))
    .limit(1);
  if (!mate) return;
  const [live] = await tx
    .select({ branchId: s.saleItemBranches.branchId })
    .from(s.saleItemBranches)
    .where(and(eq(s.saleItemBranches.saleItemId, me.saleItemId), or(eq(s.saleItemBranches.onMenu, true), eq(s.saleItemBranches.customerMenu, true))))
    .limit(1);
  if (live) {
    throw new UserError(
      `“${mate.name} · ${mate.size}” bir şubenin menüsünde; “${name} ${size}” aynı kalemin öbür boyu olarak o menüye girer. Kasa menüsü burada değişmez: ürünü Ürünler › Yeni ürün'den açın (şubesini orada seçersiniz), sonra buradan eşleştirin.`,
    );
  }
}

const newForLineSchema = z.object({
  month: zMonth,
  posName: zText("Ürün adı", 160),
  lineId: z.number().int().positive().nullable(),
  name: zText("Ürün adı", 120),
  size: z.enum(["M", "L", "Tek"], { message: "Boy seçin" }),
  categoryId: z.number({ message: "Kategori seçin" }).int().positive("Kategori seçin"),
  /** Satış fiyatı (KDV dahil) */
  price: zMoney.min(0, "Fiyat negatif olamaz"),
});

/**
 * "Yeni ürün aç" (Satışlar › Ürünle eşleştir; her şubede, siteye bağlı olmasa da): POS adı menüde olmayan bir ürünse
 * panelde ürün açılır (Ürünler › Yeni ürün'ün kuralıyla: aynı ad + boy ve bekleyen öneri denetimi, kategoriden zayi oranı,
 * fiyat geçmişinin ilk satırı) ve satır ona eşlenir, ad hatırlanır; hepsi tek işlemde. Reçete boş açılır: ürünün maliyeti
 * reçete girilene dek ortalama oranla tahmini görünür (sıfır maliyetle %100 marj gösterilmez). Ürün şubesiz açılır, kasadaki
 * menü değişmez; şubeyi Ürünler'de seçersiniz. Aynı adın öbür boyu bir şubenin menüsündeyse yeni boy o kaleme girip menüyü
 * oynatacağından açılmaz (refuseJoinedMenuItem): önce Ürünler › Yeni ürün'den.
 */
export async function createProductForSalesLine(input: z.input<typeof newForLineSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = newForLineSchema.parse(input);
    const name = cleanName(data.name);
    if (name.length < 2) throw new UserError("Ürün adı en az 2 harf olmalı");
    const posName = data.posName.replace(/\s+/g, " ");
    // Denetim bütün şubelerin önerisine bakar (menü ortak); öbür şubenin önerisi önerenin adı olmadan (şube ayrımı)
    const scope = await currentBranchScope();
    const db = getDb();
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    const result = await db.transaction(async (tx) => {
      // Ürünün fiyatı Türk lirasıdır (ürün kataloğu): yabancı para birimli şube seçiliyken ürün açılmaz (P7). Satışlar o
      // şubede P10a'dan beri açık ("hazir"), ekranın para kapısı artık reddetmez; bu kapı eylemin kendisinde. Satırın
      // şubesi ayrıca writeMatch'te denetlenir ("Tümü"de yabancı şubenin satırı)
      yabanciSatirReddi(await yabanciSubeler(tx), [scope]);
      // Ayın satırına ürün bağlar: kapalı ayın maliyeti değişmesin (öteki eşleştirme yolları gibi); ürün de açılmaz
      await assertMonthOpen(tx, data.month);
      // Kilit sırası (src/server/menu/sale-items.ts): önce menü kilidi, sonra yeni ürün önerisinin kilidi
      await lockMenu(tx);
      await lockNewProducts(tx);
      const [category] = await tx.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, data.categoryId)).limit(1);
      if (!category) throw new UserError("Kategori bulunamadı; sayfayı yenileyin");
      // Aynı ad + boy büyük/küçük harf ve boşluk farkı gözetmeden (insertProduct yalnız birebir aynı adı yakalar)
      const same = (await tx.select({ name: s.products.name, size: s.products.size }).from(s.products)).find((p) => p.size === data.size && nameKey(p.name) === nameKey(name));
      if (same) throw new UserError(`“${same.name} · ${same.size}” panelde zaten var; yenisini açmak yerine listeden seçin`);
      const pending = pendingProposalIssue(name, [data.size], await pendingNewProposalRows(tx, scope, "adsiz"), "önce Onaylar'da onaylayın ya da reddedin");
      if (pending) throw new UserError(pending);
      const line = await assertOpenRow(tx, { month: data.month, posName, lineId: data.lineId });
      const created = await insertProduct(tx, { name, size: data.size, categoryId: data.categoryId, price: data.price }, { changedBy: me.name, changedById: me.id });
      await refuseJoinedMenuItem(tx, created.id, name, data.size);
      let others = 0;
      if (line) others = await writeMatch(tx, line, created.id, false, true, index.storedNames(line.posName));
      else {
        const r = await matchAsilposRows(tx, { month: data.month, current: { productId: null, isService: false }, posName, pid: created.id, isService: false, clearing: false, index });
        others = r.others;
      }
      return { productId: created.id, others };
    });
    await logActivity(me, "Yeni ürün (Satışlar'dan)", `${name} ${data.size} · ${tl(data.price)} → “${posName}” satırına eşlendi (${monthLabel(data.month)}; reçete boş, menüde şubesiz)`);
    refresh();
    return result;
  });
}

const openSiteForLineSchema = z.object({
  month: zMonth,
  posName: zText("Ürün adı", 160),
  /** Satırın sitedeki fiyatı (boyu): M ya da L; bilinmiyorsa null */
  slot: z.enum(["M", "L"]).nullable(),
  siteMenuId: z.string().regex(SITE_MENU_ID, "Geçersiz kalem"),
  name: z
    .string({ message: "Ürün adını yazın" })
    .transform(cleanName)
    .pipe(z.string().min(2, "Ürün adı en az 2 harf olmalı").max(120, "Ürün adı çok uzun")),
  categoryId: z.number({ message: "Kategori seçin" }).int().positive("Kategori seçin"),
  rows: z
    .array(z.object({ slot: z.enum(["M", "L"], { message: "Fiyat seçin (M ya da L)" }), size: z.enum(["M", "L", "Tek"], { message: "Boy seçin" }) }))
    .min(1, "En az bir boy seçin")
    .max(2, "Bir kalemin en çok iki fiyatı var")
    .refine((rows) => new Set(rows.map((r) => r.slot)).size === rows.length, "Aynı fiyat iki kez seçildi")
    .refine((rows) => new Set(rows.map((r) => r.size)).size === rows.length, "İki fiyata aynı boy seçildi"),
});

/**
 * "Panelde ürün aç (siteden)" (Satışlar › Ürünle eşleştir; yalnız siteye bağlı şubede): satır sitenin menü kaleminden
 * geliyorsa ürün Ürünler › Site menüsü'ndeki "Panelde aç ve bağla"nın çekirdeğiyle (createLinkedProducts) sitenin adı,
 * fiyatı ve menü durumuyla açılır, kaleme bağlanır ve o kalemle gelmiş ürünsüz AsilPOS satırları ürüne geçer (kalemin kimliği
 * ve boyuyla; ad değişse de). Ek olarak satırın POS adı o ürüne hatırlanır (kimliksiz eski günler ve o ayın ModPOS satırları da bağlansın; başka aylar ModPOS içe aktarmasında hafızadan). Satır bu arada eşleştirilmişse ürün açılmaz.
 * Reçete boş açılır: maliyet reçete girilene dek tahmini görünür. Ürün açılıp ad hatırlanamazsa bile satır kalemin kimliğiyle
 * bağlıdır; hata ürünü geri almaz (ürün açıldı, ad hafızası sonraki eşleştirmede yazılır)
 */
export async function openSiteProductForSalesLine(input: z.input<typeof openSiteForLineSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = openSiteForLineSchema.parse(input);
    const posName = data.posName.replace(/\s+/g, " ");
    const scope = await currentBranchScope();
    // Ay açık ve satır hâlâ eşleşmemiş mi (kapalı ayda ya da başka sekmede eşleştirilmişse ürün açılmaz, ad hafızası da
    // ezilmez). Ürün kendi işleminde açılır (createLinkedProducts); satırı bağlayan işlem ay kilidini yeniden alır. Yabancı
    // para birimli şube seçiliyken ürün açılmaz (P7; o şubenin satırı bağlanmaz, ekranı P3'te kapalı)
    await getDb().transaction(async (tx) => {
      await assertMonthOpen(tx, data.month);
      yabanciSatirReddi(await yabanciSubeler(tx), [scope]);
      await assertOpenRow(tx, { month: data.month, posName, lineId: null });
    });
    const r = await createLinkedProducts(me, { siteMenuId: data.siteMenuId, name: data.name, categoryId: data.categoryId, rows: data.rows });
    const mine = data.slot ? r.created.find((c) => c.slot === data.slot) : r.created.length === 1 ? r.created[0] : undefined;
    let productId: number | null = null;
    if (mine) {
      const db = getDb();
      const index = createPosMappingIndex(await db.select().from(s.posMappings));
      await db
        .transaction(async (tx) => {
          await assertMonthOpen(tx, data.month);
          await writeMapping(tx, posName, mine.productId, false, index.storedNames(posName));
          await rematchPosSalesByName(tx, posName, { productId: mine.productId, isService: false });
          // Ad hatırlanırken aynı ayın aynı adlı ürünsüz eski kasa satırları da bağlanır (writeMatch ile aynı sınır: ay ve seçili
          // şube; "Tümü"de ana para birimindeki şubeler, yabancı para birimli şubenin satırı bağlanmaz: P7)
          const open = await tx
            .select({ id: s.salesLines.id, posName: s.salesLines.posName })
            .from(s.salesLines)
            .where(andWhere(eq(s.salesLines.month, data.month), isNull(s.salesLines.productId), eq(s.salesLines.isService, false), await currentParaBranchWhere(s.salesLines.branchId)));
          const ids = open.filter((l) => samePosName(l.posName, posName)).map((l) => l.id);
          if (ids.length) await tx.update(s.salesLines).set({ productId: mine.productId }).where(inArray(s.salesLines.id, ids));
        })
        .catch((e: unknown) => {
          // Ay bu arada kapandıysa ürün açılmış kalır (kendi işleminde), satır bağlanmaz: kişi neyin olduğunu bilsin
          if (e instanceof UserError) throw new UserError(`${data.name} panelde açıldı; satır bağlanmadı: ${e.message}`);
          throw e;
        });
      productId = mine.productId;
    }
    await logActivity(me, "POS eşleştirmesi", `${posName} → ${data.name} (siteden açıldı)${productId ? "" : " · satır bu boya bağlanmadı"} · ${monthLabel(data.month)}`);
    refresh();
    return { ...r, productId };
  });
}

/**
 * Satış satırını ekler ya da düzeltir. Yeni satır formun gösterdiği şubenin listesine (`branchId`, salesBranch: "Tümü"de
 * birden çok kasa açıkken pencere şubeyi sorar); düzeltilen satır kendi şubesinde kalır.
 */
export async function saveLine(input: { id: number | null; month: string; posName: string; qty: number; revenue: number; note?: string | null; branchId?: string | null }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const data = lineSchema.parse(input);
    const month = zMonth.parse(input.month);
    // Şubelerle sınırlı yönetici: düzeltilen satır onun şubelerinden birinin (yeni satırın şubesi salesBranch'te)
    if (input.id) await kapsamKayitlariKapisi(getDb(), s.salesLines, [z.number().int().parse(input.id)], me);
    // Ayın tamamı AsilPOS'tansa elle ModPOS satırı sayılmaz (docs/ASILPOS.md › Günlük satış). Satırın şubesine göre
    // (düzeltilen satırın kendi şubesi, yeni satırda formun şubesi): ModPOS'ta kalan şubenin satırı her ay yazılır
    const lineBranch = input.id
      ? (await getDb().select({ b: s.salesLines.branchId }).from(s.salesLines).where(eq(s.salesLines.id, z.number().int().parse(input.id))))[0]?.b
      : await salesBranch(input.branchId);
    // Ciro satırın şubesinin para biriminde yazılır (P10a: Satışlar "hazir", Kenya şubesinde KES); kuruşsuz para biriminde
    // küsurat reddedilir. Türkiye ürününe bağlanma ve ad hafızası yabancı şubede aşağıda (P7) reddedilir
    const para = lineBranch ? await kayitParasi(lineBranch) : null;
    if (para && kesirAsar(data.revenue, para)) throw new UserError(KESIRSIZ_TUTAR);
    // Yurt dışı mağazasına yeni elle satır yazılmaz, geçiş günü boşken ve ondan önceki ayda da: satışların kaynağı kasanın gün
    // sonlarıdır, ekran satır eklemeyi sunmaz (açık kalmış eski sekme burada durur). Önceden yazılmış satır
    // sayılmaya devam eder: geçiş gününden önceki ayda tek kaynaktır, iki kez sayılma yalnız geçiş ayında (elleSatirNotu)
    if (!input.id && lineBranch && para && yabanciParada(para.birim)) {
      const sube = await getBranch(getDb(), lineBranch);
      if (isTuruOf(sube?.businessType) === "perakende") throw new UserError(magazaSatisMetinleri(sube?.locale).elleEklenmez);
    }
    const switchDay = await loadBranchSwitchDay(lineBranch);
    if (monthSource(month, switchDay) === "asilpos") {
      throw new UserError(`${monthLabel(month)} AsilPOS'tan geliyor; satırlar her gün sonunda AsilPOS'tan gelir, elle eski kasa satırı eklenmez.`);
    }
    const note = zOptText(300).parse(input.note);
    if (isSummaryRow(data.posName)) {
      throw new UserError(`“${data.posName}” bir toplam satırı; ürün satırı olarak eklenirse ciro iki kez sayılır`);
    }
    const posName = data.posName.replace(/\s+/g, " ");
    const db = getDb();
    const index = createPosMappingIndex(await db.select().from(s.posMappings));
    // Para birimi ana para birimi olmayan şubenin satırına hafızadaki eşleşme uygulanmaz (P7; satır ürünsüz kalır). P10a'dan
    // beri o şubenin satırı yazılır (para kapısı açık): hafıza Türkiye ürünlerine bağladığı için bu kural geçerli
    const mp = yabanciOlan(await yabanciSubeler(db), [lineBranch]) ? undefined : index.get(posName);
    let linked = false;
    if (input.id) {
      const [old] = await db.select().from(s.salesLines).where(eq(s.salesLines.id, z.number().int().parse(input.id)));
      if (!old) throw new UserError("Satır bulunamadı");
      // Eşleşmemiş satırın adı düzeltilince hafızadaki eşleşme uygulanır; eşleşmiş satırın seçimi korunur
      const relink = !old.productId && !old.isService && mp && (mp.productId || mp.isService);
      linked = !!relink;
      await db.transaction(async (tx) => {
        // Kapalı aya satır yazılmaz (L7); kilit yazımla aynı işlemde. Satır ayını değiştirmez (yalnız kendi ayında düzeltilir)
        await assertMonthOpen(tx, old.month);
        await tx
          .update(s.salesLines)
          .set({ ...data, posName, note, ...(relink ? { productId: mp.productId, isService: mp.isService } : {}) })
          .where(eq(s.salesLines.id, old.id));
      });
    } else {
      const sube = lineBranch!;
      linked = !!(mp && (mp.productId || mp.isService));
      await db.transaction(async (tx) => {
        await paraKaydiKilidi(tx, para?.birim ?? null, sube); // K-05: şube satırı kilitli, para birimi yazılan tutarınki
        await assertMonthOpen(tx, month);
        await tx.insert(s.months).values({ month, branchId: sube }).onConflictDoNothing();
        const [{ m, n }] = await tx
          .select({ m: max(s.salesLines.sortOrder), n: sql<number>`count(*)::int` })
          .from(s.salesLines)
          .where(and(eq(s.salesLines.month, month), eq(s.salesLines.branchId, sube)));
        await tx.insert(s.salesLines).values({
          month,
          branchId: sube,
          ...data,
          posName,
          note,
          productId: mp?.productId ?? null,
          isService: mp?.isService ?? false,
          sortOrder: (m ?? 0) + 1,
        });
        // Geçiş ayının ilk elle satırı ModPOS listesini başlatır: kapsamı içe aktarmadaki gibi en çok geçiş gününden
        // önceki gün (src/lib/asilpos/sales.ts modposImportRule). Kayıt yazılmazsa liste ayın tamamı sayılır ve AsilPOS'un o
        // ayki bütün günleri hesaptan düşer (denetim B08 incelemesi)
        if (n === 0 && monthSource(month, switchDay) === "gecis") {
          const rule = modposImportRule(month, switchDay, todayTR(), null);
          if (rule.ok) await writeCoverage(tx, sube, month, rule.through);
        }
      });
    }
    await logActivity(me, input.id ? "Satış satırı düzenlendi" : "Satış satırı eklendi", `${posName}: ${num(data.qty)} adet, ${para ? para.tl(data.revenue) : num(data.revenue)}`);
    refresh();
    return { linked };
  });
}

export async function deleteLine(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const lineId = z.number().int().parse(id);
    await kapsamKayitlariKapisi(getDb(), s.salesLines, [lineId], me);
    const l = await getDb().transaction(async (tx) => {
      const [cur] = await tx.select({ month: s.salesLines.month }).from(s.salesLines).where(eq(s.salesLines.id, lineId)).for("update");
      await assertMonthOpen(tx, cur?.month);
      return (await tx.delete(s.salesLines).where(eq(s.salesLines.id, lineId)).returning())[0];
    });
    if (l) await logActivity(me, "Satış satırı silindi", `${l.posName} (${monthLabel(l.month)})`);
    refresh();
    return null;
  });
}
