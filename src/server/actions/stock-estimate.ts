"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { cozHata, dilli, ikiDilde } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekDili } from "@/server/dil";
import { stokHata } from "@/lib/stok-hata-metin";
import { currentMonthTR } from "@/lib/calc/engine";
import { monthLabel } from "@/lib/format"; // dil-sabit: işlem geçmişinin ay adı
import { siteBranchOf } from "@/lib/site-sales/calc";
import { displayUnit, parseThresholdInput, stockQty } from "@/lib/stock-estimate";
import { logActivity } from "@/server/actions/log";
import { attempt, UserError, zMonth } from "@/server/actions/util";
import { requireAdmin } from "@/server/auth/dal";
import { azHaberiEskit } from "@/server/az-kalan-durumu";
import { formBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { SITE_SALES_FIRST_MONTH, syncBranchSiteSales } from "@/server/site-sales/sync";
import { ekranAcikOlmali } from "@/server/ekran-tipi";

/**
 * Tahmini stoğun yazımı (docs/STOK-TAHMINI.md): şube başına kritik eşik ve şubenin online siparişlerini siteden yenileme.
 * `branchId` formun gösterdiği şubedir (sunucu doğrular, formBranch: etkin fiziksel şube; şubesine kilitli personelde
 * kendi şubesi): gönderim anındaki seçime değil ona yazılır; şube gelmediyse ve "Tümü"de birden çok kasa açıksa reddedilir. Yalnız
 * yönetici; eşik yalnız kendi tablosuna yazar (stock_thresholds). Eşik önerisi kendiliğinden yazılmaz: yönetici öneriyi
 * alana alır ve Kaydet'e basar (aynı eylem). Stok sayımı, faturalar, FIFO ve mal maliyeti değişmez. Her değişiklik işlem
 * geçmişine düşer. Faturanın geldiği şube faturanın şubesidir (setInvoiceBranch).
 */

const thresholdSchema = z.object({
  ingredientId: z.number().int().positive(),
  /** Sayım biriminde yazılan eşik ("2,5"); boş: eşik silinir */
  value: z.string().max(40),
  /** Kutunun yazıldığı dil; göndermeyen eski sayfanın kutusu hep Türkçe yazımdaydı (kişinin dili ne olursa olsun) */
  yazim: z.enum(["tr", "en"]).default("tr"),
  /** Formun gösterdiği şube */
  branchId: z.string().max(40).nullish(),
});

/** Formun şubesi: sayım şubesiyle aynı doğrulama (etkin fiziksel şube); şubesiz istek "Tümü"de birden çok kasada reddedilir */
async function stockBranch(raw: string | null | undefined): Promise<{ id: string; name: string }> {
  const id = await formBranch(raw, "count", { requireExplicit: true });
  const name = (await listBranches()).find((b) => b.id === id)?.name ?? id;
  return { id, name };
}

/** Asistanın kartının gördüğü eşik (kendi biriminde; yoksa null) ve yazdığı birim; ekran göndermez */
const thresholdSeenSchema = z.object({ qty: z.number().nullable(), birim: z.string() }).optional();

/**
 * Malzemenin şubedeki kritik eşiği (sayım biriminde yazılır, kendi biriminde saklanır). `gorulen` verilirse (asistanın kartı)
 * eşik ya da birim ondan farklıysa yazılmaz; satır kilitlenir
 */
export async function saveStockThreshold(input: z.input<typeof thresholdSchema>, gorulen?: z.input<typeof thresholdSeenSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/tahmini");
    const { ingredientId, value, yazim, branchId } = thresholdSchema.parse(input);
    const gordu = thresholdSeenSchema.parse(gorulen);
    const branch = await stockBranch(branchId);
    const db = getDb();
    const [ing] = await db
      .select({ name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
      .from(s.ingredients)
      .where(eq(s.ingredients.id, ingredientId))
      .limit(1);
    if (!ing) throw new UserError(dilli(stokHata, (m) => m.malzemeBulunamadiSayfayiYenileyin2));
    const unit = displayUnit(ing);
    const parsed = parseThresholdInput(value, unit.factor, yazim);
    if ("error" in parsed)
      throw new UserError(
        ikiDilde((dil) => {
          const p = parseThresholdInput(value, unit.factor, yazim, dil);
          return "error" in p ? p.error : "";
        }),
      );
    const where = and(eq(s.stockThresholds.branchId, branch.id), eq(s.stockThresholds.ingredientId, ingredientId));
    const yeni = parsed.value;
    if (gordu && gordu.birim !== unit.unit) throw new UserError(dilli(stokHata, (m) => m.esikDegisti));
    const yaz = async (tx: Pick<typeof db, "select" | "insert" | "delete">) => {
      const eski = tx.select({ qty: s.stockThresholds.qty }).from(s.stockThresholds).where(where).limit(1);
      const [prev] = await (gordu ? eski.for("update") : eski);
      const before = prev?.qty ?? null;
      if (gordu && before !== gordu.qty) throw new UserError(dilli(stokHata, (m) => m.esikDegisti));
      if (yeni === null) {
        if (before !== null) await tx.delete(s.stockThresholds).where(where);
        return before;
      }
      const ekle = tx.insert(s.stockThresholds).values({ branchId: branch.id, ingredientId, qty: yeni, updatedByName: me.name });
      // Kartın boş gördüğü eşiğe bu arada başkası yazdıysa üstüne yazılmaz
      const yazilan = await (gordu && before === null
        ? ekle.onConflictDoNothing()
        : ekle.onConflictDoUpdate({ target: [s.stockThresholds.branchId, s.stockThresholds.ingredientId], set: { qty: yeni, updatedByName: me.name, updatedAt: new Date() } })
      ).returning({ qty: s.stockThresholds.qty });
      if (!yazilan.length) throw new UserError(dilli(stokHata, (m) => m.esikDegisti));
      return before;
    };
    const before = await (gordu ? db.transaction(yaz) : yaz(db));
    if (before !== parsed.value) {
      await azHaberiEskit(db, [branch.id]);
      const text = (v: number | null) => (v === null ? "yok" : stockQty(v, unit, "tr"));
      await logActivity(me, "Kritik stok eşiği", `${branch.name} · ${ing.name}: ${text(before)} → ${text(parsed.value)}`);
    }
    refresh();
    return { value: parsed.value };
  });
}

const onlineSchema = z.object({ months: z.array(zMonth).min(1).max(6), branchId: z.string().max(40).nullish() });

/**
 * Tahmini stok › "Online siparişleri yenile": formun şubesinin verilen aylarının online siparişlerini siteden yeniden çeker
 * (`&branch=marina`; docs/STOK-TAHMINI.md § 2). Günlük iş ve Gelir-gider'deki "Siteden yenile" bu ayı ve önceki iki ayı
 * zaten çeker; düğme eksik ya da eski ayı hemen getirir. Kâr-zarar, KDV ve tüketim değişmez (ayrı kayıt). Yalnız yönetici.
 */
export async function refreshStockOnline(input: z.input<typeof onlineSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/tahmini");
    const parsed = onlineSchema.parse(input);
    const months = [...new Set(parsed.months)].sort();
    const target = await stockBranch(parsed.branchId);
    if (months.some((m) => m > currentMonthTR())) throw new UserError(dilli(stokHata, (m) => m.ileriBirAyinSiparisiCekilemez));
    if (months.some((m) => m < SITE_SALES_FIRST_MONTH)) throw new UserError(ikiDilde((dil) => stokHata(dil).oncesindeSitedeOnlineSiparisYok(ortakBicim(dil).monthLabel(SITE_SALES_FIRST_MONTH))));
    const branch = siteBranchOf(target.id);
    if (!branch) throw new UserError(dilli(stokHata, (m) => m.tahmininSubesininSitedeKarsiligiYok));
    const r = await syncBranchSiteSales(branch, months);
    if (r.status === "off") throw new UserError(dilli(stokHata, (m) => m.laffogatoNetBaglantisiKurulmamisKaraoke));
    const ok = r.results.filter((x) => x.status === "ok").map((x) => x.month);
    if (ok.length) await logActivity(me, `${target.name} şubesinin online siparişleri çekildi (tahmini stok)`, ok.map((m) => monthLabel(m)).join(", "));
    refresh();
    const failed = r.results.filter((x): x is Extract<typeof x, { status: "error" }> => x.status === "error");
    if (failed.length && !ok.length) throw new UserError(ikiDilde((dil) => failed.map((x) => `${ortakBicim(dil).monthLabel(x.month)}: ${cozHata(x.error, dil)}`).join(" · ")));
    const dil = await istekDili();
    return { ok: ok.map((m) => ortakBicim(dil).monthLabel(m)), failed: failed.map((x) => ({ month: x.month, error: cozHata(x.error, dil) })) };
  });
}

// Faturanın geldiği şube 25 Kasım 2026'dan beri faturanın kendi şubesidir (invoices.branch_id, tek kaynak): Tahmini stok ›
// Marina'ya gelen faturalar seçimi setInvoiceBranch'e yazar (src/server/actions/invoices.ts; docs/SUBE.md › Faturanın şubesi)
