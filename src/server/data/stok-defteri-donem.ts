import "server-only";

import { and, eq, gte, lte } from "drizzle-orm";

import { PACKAGING_CATEGORY } from "@/lib/constants";
import { datasetCountGroups } from "@/lib/ingredient-lists";
import type { NamedList } from "@/lib/named-list";
import type { Unit } from "@/lib/calc/types";
import { monthEnd } from "@/lib/reminders";
import { shiftMonth } from "@/lib/calc/engine";
import { siteBagli } from "@/lib/branch-features";
import { businessDate } from "@/lib/cash-report";
import { recipeQty } from "@/lib/stock-estimate";
import {
  buildPeriodReport,
  consumptionMoves,
  invoiceIdOfRef,
  invoiceMoves,
  mergeMoves,
  monthConsumption,
  periodOpening,
  periodPairs,
  sheetComplete,
  startsOnFor,
  type PeriodReport,
} from "@/lib/stok-defteri";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { siteLinkSecret } from "@/server/site-link";

import { branchStockModel } from "./stok-defteri";
import { queryLotRows } from "./purchase-lots-query";
import { loadEntryMoves } from "./stok-girisleri";

/**
 * Geçmiş dönem defter raporunun okuyucusu (docs/STOK-DEFTERI.md › Geçmiş dönem raporu; saf kural
 * src/lib/stok-defteri/donem.ts). Yalnız OKUR: sayımlar, şubenin faturaları, ay satış listesi (modelin ay satışı: eski kasa
 * ayında sales_lines, AsilPOS günlerinde o günlerin ay toplamı), reçeteler, zayi ve ikram; hiçbir tabloya yazmaz, Gelir-gider ve
 * kapalı aylar bu okumadan etkilenmez. Faturayla giren, ayarı ne olursa olsun şubenin bütün eşlenmiş kalemleridir (geçmişi
 * yeniden yazmaz: "Faturayla stok girişi" ayarı yalnız açık dönemin defterindedir).
 */

/** Raporun görünümü: seçilebilen sayım çiftleri, seçilen çift ve rapor */
export interface PeriodReportView {
  /** Şubenin ardışık iki tam sayım çiftleri, eskiden yeniye */
  pairs: { from: string; to: string }[];
  pick: { from: string; to: string } | null;
  /** Dönemin ilk ve son günü (açılış sayımının ertesi ayının 1'i, kapanış sayımının ayının son günü) */
  startsOn: string | null;
  endsOn: string | null;
  report: PeriodReport | null;
  /** Sayım gruplarının ekrandaki adları (Ayarlar): satırdaki `group` kayıttaki değerdir, countGroupName ile gösterilir */
  countGroups: NamedList;
  /**
   * Şube siteye bağlı: kasadan geçmeyen online siparişlerin tüketimi bu raporda DÜŞÜLMEZ (Eldeki stok defteri düşer); ekran
   * bunu söyler, beklenen miktar bu kadar fazla çıkabilir
   */
  onlineNotDeducted: boolean;
}

/**
 * Şubenin geçmiş dönem raporu: `to` kapanış sayımının ayı (verilmezse en yeni çift). Şubenin iki tam sayımı yoksa çift ve rapor
 * boş. `now`: en geç bu aya kadarki sayımlar (ileri tarihli deneme sayımı seçilmez)
 */
export async function loadPeriodReport(branchId: string, to: string | null = null, now: Date = new Date(), db: DB = getDb()): Promise<PeriodReportView> {
  const model = await branchStockModel(branchId);
  const months = model.ds.stockCounts.filter((c) => c.branchId === branchId).map((c) => c.month);
  const pairs = periodPairs(months, (m) => sheetComplete(model.stockSheet(m)), businessDate(now).slice(0, 7));
  const pick = pairs.find((p) => p.to === to) ?? pairs.at(-1) ?? null;
  const countGroups = datasetCountGroups(model.ds);
  if (!pick) return { pairs, pick: null, startsOn: null, endsOn: null, report: null, countGroups, onlineNotDeducted: false };

  const startsOn = startsOnFor(pick.from);
  const endsOn = monthEnd(`${pick.to}-01`);
  const inv = s.invoices;
  const rows = await queryLotRows(db, and(eq(inv.branchId, branchId), gte(inv.date, startsOn), lte(inv.date, endsOn)));

  // Her ayın tüketimi: ay satışı × reçete (fire payıyla), zayi ve ikram; ayın ayarıyla (formül, fire)
  const { ds } = model;
  const byProduct = new Map<number, typeof ds.recipeItems>();
  for (const it of ds.recipeItems) {
    const list = byProduct.get(it.productId);
    if (list) list.push(it);
    else byProduct.set(it.productId, [it]);
  }
  const fireOverride = new Map(ds.products.map((p) => [p.id, p.fireOverride]));
  const packaging = new Set(ds.ingredients.filter((i) => i.category === PACKAGING_CATEGORY).map((i) => i.id));
  const consumption = [];
  for (let m = shiftMonth(pick.from, 1); m <= pick.to; m = shiftMonth(m, 1)) {
    const st = model.settingsAt(m);
    consumption.push(
      monthConsumption({
        month: m,
        sold: model.soldByProduct(m),
        perUnit: (productId) => {
          const out = new Map<number, number>();
          for (const it of byProduct.get(productId) ?? []) out.set(it.ingredientId, (out.get(it.ingredientId) ?? 0) + recipeQty(it, st));
          return out;
        },
        fireRate: (productId, ingredientId) => {
          if (st.fireExcludesPackaging && packaging.has(ingredientId)) return 0;
          const own = fireOverride.get(productId);
          return own !== null && own !== undefined ? own : st.fire;
        },
        waste: model.recordedUsage(m),
      }),
    );
  }

  // ST1-4: dönemde elle girilen mal girişleri, düzeltmeler ve transferler de deftere girer. Kalemleri girmiş faturaya bağlı mal
  // girişi yok sayılır (§8.4); gelen transfer bu raporda son alış fiyatıyla (tahmini) değerlenir, miktar aynıdır
  const invoiced = invoiceMoves(rows);
  const lineInvoices = new Set<number>();
  for (const list of invoiced.moves.values()) for (const m of list) {
    const id = invoiceIdOfRef(m.ref);
    if (id !== null) lineInvoices.add(id);
  }
  const moves = mergeMoves(invoiced.moves, consumptionMoves(consumption, endsOn), await loadEntryMoves(branchId, startsOn, endsOn, db, { lineInvoices }));
  const units = new Map<number, Unit>(ds.ingredients.map((i) => [i.id, i.unit]));
  const report = buildPeriodReport({
    opening: periodOpening(model.stockSheet(pick.from), model.stockSheet(pick.to), startsOn),
    after: model.stockSheet(pick.to),
    moves,
    to: endsOn,
    currentUnit: (id) => units.get(id),
  });
  const branch = (await listBranches()).find((b) => b.id === branchId) ?? null;
  const onlineNotDeducted = branch !== null && siteBagli(branch) && Boolean(siteLinkSecret());
  return { pairs, pick, startsOn, endsOn, report, countGroups, onlineNotDeducted };
}
