// Yabancı şubenin çalışma kitabının sınama girdisi (docs/DIL.md › İndirilen dosyalar): uydurma şubenin günleri, giderleri ve
// satırları, veritabanısız. Özetler gerçek üreticiden (yabanciAySummary, yabanciYilSummary) gelir; kitap iki dilde aynı
// rakamlarla kurulur.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type ExcelJS from "exceljs";

import type { YabanciKitapGirdisi } from "../../src/app/api/export/yabanci-kitap";
import { createModel, type Model } from "../../src/lib/calc/engine";
import type { Dataset, ExpenseCategory, ExpenseEntry, FixedExpense } from "../../src/lib/calc/types";
import { resolveMonths, tillMonths, type TillRow } from "../../src/lib/cash-month";
import { datasetFromSeed, type SeedData } from "../fixtures/baslangic";

export const AY = "2026-11";
export const EKIM = "2026-10";
export const BOS_AY = "2026-08";
const SUBE = "nairobi";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "../fixtures/baslangic/veri.json"), "utf8"));
type Vat = NonNullable<TillRow["vat"]>;
const gun = (date: string, zTotal: number, vat?: Vat, iade?: TillRow["iade"]): TillRow => ({ date, zTotal, card: 0, mealCard: 0, discounts: 0, offRevenue: 0, branchId: SUBE, ...(vat ? { vat } : {}), ...(iade ? { iade } : {}) });

const SABIT: FixedExpense = { id: 9101, name: "Shop rent", section: "kira", period: "aylik", amount: 30_000, note: null, active: true, startMonth: null, endMonth: null, sortOrder: 1, branchId: SUBE };
const KATEGORI: ExpenseCategory = { id: 9201, name: "Cleaning", section: "genel", panelGroup: "temizlik", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 };
const harcama = (id: number, date: string, amount: number): ExpenseEntry => ({ id, date, categoryId: KATEGORI.id, description: null, amount, paymentMethod: "nakit", note: null, branchId: SUBE });

export interface KenyaSecenek {
  iadeli?: boolean;
  oran?: number | null;
  ekimHarcamasi?: boolean;
  /** Kasa raporu hiç yok: yalnız giderler */
  gunsuz?: boolean;
  /** Elle yazılmış ay bilgisi */
  elle?: boolean;
  bos?: boolean;
}

/** Uydurma şubenin veri kümesi: üç kasa günü (dökümlü, dökümsüz, dökümü tutmayan), kira ve harcama */
export function kenyaModeli(o: KenyaSecenek = {}): Model {
  const base = datasetFromSeed(seed);
  const rows = [
    gun(`${AY}-01`, 11_600, [{ rate: 16, base: 8_620.69, vat: 1_379.31 }, { rate: 0, base: 1_600, vat: 0 }], o.iadeli ? { count: 2, total: 1_160, vat: [{ rate: 16, base: 1_000, vat: 160 }] } : undefined),
    gun(`${AY}-02`, 5_000),
    gun(`${AY}-03`, 7_000, [{ rate: 16, base: 5_000, vat: 800 }]),
  ];
  const tills = o.gunsuz || o.bos ? [] : tillMonths(rows, rows.at(-1)!.date, rows[0].date, [], [], rows[0].date, null, undefined, { froms: null, tills: [SUBE] });
  const elle = o.elle ? [{ month: AY, openDays: 20, posRevenue: 23_200, discounts: null, offRevenue: null, cardShare: null, note: null }] : [];
  const ds: Dataset = {
    ...base,
    currentMonth: "2026-12",
    months: resolveMonths(elle, tills),
    salesLines: [],
    invoices: [],
    staff: [],
    purchaseQuantities: [],
    fixedExpenses: o.bos ? [] : [SABIT],
    expenseCategories: [KATEGORI],
    expenseEntries: o.bos ? [] : [...(o.ekimHarcamasi ? [harcama(9302, `${EKIM}-10`, 8_000)] : []), harcama(9301, `${AY}-10`, 12_500)],
    branchView: { id: SUBE, name: "Nairobi", kind: "fiziksel" },
    yabanciKdv: { oran: o.oran === undefined ? 0.16 : o.oran },
  };
  return createModel(ds);
}

/** Kitabın satırları (kişinin yazdığı metinler Türkçe harfli de olabilir: çevrilmez) */
export const SATIRLAR: Pick<YabanciKitapGirdisi["satis"], "satirlar"> & { yatirimlar: YabanciKitapGirdisi["sabit"]["yatirimlar"] } = {
  satirlar: [
    { ad: "Cotton scarf", adet: 10, ciro: 2_000, not: null, asilposGun: null },
    { ad: "İpek şal", adet: 5.5, ciro: 1_500.25, not: "akşam satışı", asilposGun: 3 },
    { ad: "Hair band", adet: 1_250, ciro: 1_250_000, not: null, asilposGun: 1 },
  ],
  yatirimlar: [
    { ad: "Shelving", tutar: 777_777, tarih: `${AY}-02`, not: null },
    { ad: "Signboard", tutar: 1_000, tarih: null, not: "çift yüzlü" },
  ],
};

/** Kitabın tam dökümü: her hücre değeri, biçimi, yazı tipi ve dolgusuyla; sekme adları, sütun genişlikleri ve kitabın özellikleri */
export function tamDokum(wb: ExcelJS.Workbook): unknown {
  return {
    ozellikler: { creator: wb.creator, title: wb.title ?? null, created: wb.created, views: wb.views },
    sekmeler: wb.worksheets.map((ws) => {
      const hucreler: unknown[] = [];
      ws.eachRow((r, ri) => r.eachCell((c, ci) => hucreler.push([`${ri}:${ci}`, c.value, c.numFmt ?? null, c.font ?? null, c.fill ?? null])));
      return { ad: ws.name, satir: ws.rowCount, genislikler: ws.columns.map((c) => c.width), hucreler };
    }),
  };
}
