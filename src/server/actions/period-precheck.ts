"use server";

import { monthCashOuts, monthTaskFacts, monthTasks, type MonthTask } from "@/app/panel/dashboard-tasks";
import { toplamaSubeleri, type BranchRow } from "@/lib/branches";
import { referenceSalesMonth, resolveCurrentMonth, type MonthState } from "@/lib/calc/insights";
import { kapanisOnKontrolu, type AyKapanisOnKontrolu } from "@/lib/kapanis-oncesi";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState, type CashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadModel } from "@/server/data/dataset";
import { getDb } from "@/server/db";
import { capped } from "@/server/jobs/capped";

import { attempt, zMonth } from "./util";

/**
 * Bir şubenin modelini okumak en çok bu kadar bekler (İçgörüler'in "Tümü" yükleyicisiyle aynı sınır,
 * src/server/data/icgoruler.ts); dolarsa o şube "okunamadı" sayılır, öbürleri yine gösterilir
 */
const MODEL_WAIT_MS = 8_000;

/**
 * Bir şubenin seçilen aydaki işleri, Genel bakış'ta o şube seçiliyken görünen kuralla (src/app/panel/page.tsx ›
 * tasksOf): şubenin modeli, ayın durumu ve referans satış ayı dashboard()'unkiyle aynı (src/lib/calc/insights.ts),
 * kasadan faturalı alımlar şubenin kasasından. Ödemeler ve Paraşüt'ün son eşitlemesi bugüne aittir, ayın işi değildir:
 * okunmaz (ödeme işi pencereye girmez, fatura işi kontrol bekleyen faturayı ve kasa alımlarını söyler). Okunamazsa null
 */
async function branchTasks(branch: Pick<BranchRow, "id">, month: string, cash: Promise<CashOutInvoiceState | null>): Promise<MonthTask[] | null> {
  try {
    const model = await loadModel({ scope: branch.id });
    const current = resolveCurrentMonth(model);
    const state: MonthState = !current || month < current ? "closed" : month === current ? "running" : "future";
    const cashState = await cash;
    const cashOuts = cashState ? monthCashOuts(scopeCashOutInvoiceState(cashState, branch.id), month) : null;
    return monthTasks(monthTaskFacts(model, month, state, referenceSalesMonth(model, month), { payments: null, parasut: null, cashOuts }));
  } catch (err) {
    console.error("[dönem] açık işler okunamadı", branch.id, err);
    return null;
  }
}

/**
 * Ayarlar › Dönem kapanışı › "Ayı kapat" penceresinin ön kontrolü (docs/DONEM-KAPANISI.md § 4a): seçilen ayın açık
 * işleri (sayım, satış, açık gün ve ciro, faturalar, aylık harcamalar, su), şube şube. Pencere açılınca ve yalnız
 * seçilen ay için istenir (Ayarlar'ın açılışında model okunmaz). Her açık, ana para birimli fiziksel şubenin modeli
 * ayrı okunur (yabancı para birimli şube ve online kanal girmez); her biri `MODEL_WAIT_MS` ile sınırlı, okunamayan şube
 * adıyla döner. Yalnız yönetici. Yalnız okur: kapanışı engellemez, hiçbir şey yazmaz, işlem geçmişine yazmaz.
 */
export async function periodPrecheck(month: string) {
  return attempt(async (): Promise<AyKapanisOnKontrolu> => {
    await requireAdmin();
    const m = zMonth.parse(month);
    const db = getDb();
    const branches = toplamaSubeleri(await listBranches(db));
    // Kasadan faturalı alımlar bir kez okunur, şube şube süzülür (Genel bakış'ın şube görünümüyle aynı); okunamazsa onsuz
    const cash = loadCashOutInvoiceState(db).catch(() => null);
    const tasks = await Promise.all(branches.map((b) => capped(branchTasks(b, m, cash), MODEL_WAIT_MS, null)));
    return kapanisOnKontrolu(
      m,
      branches.map((b, i) => ({ sube: { id: b.id, name: b.name }, isler: tasks[i] })),
    );
  });
}
