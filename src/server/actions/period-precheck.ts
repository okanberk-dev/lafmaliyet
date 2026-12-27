"use server";

import { and, isNull, like, sql } from "drizzle-orm";

import { monthCashOuts, monthTaskFacts, monthTasks, type MonthTask } from "@/app/panel/dashboard-tasks";
import { toplamaSubeleri, type BranchRow } from "@/lib/branches";
import { referenceSalesMonth, resolveCurrentMonth, type MonthState } from "@/lib/calc/insights";
import { kapanisOnKontrolu, type AyKapanisOnKontrolu, type IsletmeFaturalari } from "@/lib/kapanis-oncesi";
import { requireAdmin } from "@/server/auth/dal";
import { sharedShownFor } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState, type CashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s, type DB } from "@/server/db";
import { istekDili } from "@/server/dil";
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
 * okunmaz (ödeme işi pencereye girmez, fatura işi kontrol bekleyen faturayı ve kasa alımlarını söyler). `faturaYok`:
 * şubenin görünümünde ayın faturası, kontrol bekleyeni ve kasa alımı yok (fatura işinin "fatura yok" satırı). Okunamazsa
 * null
 */
async function branchTasks(branch: Pick<BranchRow, "id">, month: string, cash: Promise<CashOutInvoiceState | null>): Promise<{ isler: MonthTask[]; faturaYok: boolean } | null> {
  try {
    const dil = await istekDili();
    const model = await loadModel({ scope: branch.id });
    const current = resolveCurrentMonth(model);
    const state: MonthState = !current || month < current ? "closed" : month === current ? "running" : "future";
    const cashState = await cash;
    const cashOuts = cashState ? monthCashOuts(scopeCashOutInvoiceState(cashState, branch.id), month, dil) : null;
    const facts = monthTaskFacts(model, month, state, referenceSalesMonth(model, month), { payments: null, parasut: null, cashOuts }, dil);
    const faturaYok = !facts.invoices.count && !facts.invoices.review && !cashOuts?.count && !cashOuts?.duplicates;
    return { isler: monthTasks(facts, dil), faturaYok };
  } catch (err) {
    console.error("[dönem] açık işler okunamadı", branch.id, err);
    return null;
  }
}

/**
 * Seçilen ayın hiçbir şubenin görünümüne girmeyen faturaları (src/lib/kapanis-oncesi.ts IsletmeFaturalari): şubesi
 * seçilmemişler ve kontrol bekleyenler; İşletme geneli kayıtlar "Yalnız not" kipindeyse (varsayılan) işletme geneli
 * faturalardan kontrol bekleyenler de ("Tutarla göster" kipinde işletme geneli fatura şubelerin modelindedir, şube
 * satırı onu zaten söyler). Ay, modelin saydığı gün: kapalı dönem kararı (`period_date`) varsa o, yoksa faturanın tarihi
 * (src/lib/closed-period.ts accountDate; kapatılacak ay açık olduğu için bekleyen kayıt yok). Kafe dışı faturalar da
 * sayılır (Genel bakış'ın kontrol sayısı gibi)
 */
async function isletmeFaturalari(db: DB, month: string, sharedShown: boolean): Promise<IsletmeFaturalari> {
  const gun = sql`coalesce(${s.invoices.periodDate}, ${s.invoices.date})`;
  const kontrol = sharedShown
    ? sql<number>`count(*) filter (where ${s.invoices.needsReview} and not ${s.invoices.companyWide})`
    : sql<number>`count(*) filter (where ${s.invoices.needsReview})`;
  const [row] = await db
    .select({ subesiz: sql<number>`count(*) filter (where not ${s.invoices.companyWide})`.mapWith(Number), kontrol: kontrol.mapWith(Number) })
    // para-kapsamı: şubesi boş faturalar (şubesi seçilmemiş ya da işletme geneli) yalnız sayılır, tutar okunmaz; fatura
    // yabancı para birimli şubeye yazılamaz (P3), şubesi boş fatura Türk lirasıdır
    .from(s.invoices)
    .where(and(isNull(s.invoices.branchId), like(gun, `${month}-%`)));
  return { kontrol: row?.kontrol ?? 0, subesiz: row?.subesiz ?? 0 };
}

/**
 * Ayarlar › Dönem kapanışı › "Ayı kapat" penceresinin ön kontrolü (docs/DONEM-KAPANISI.md § 4a): seçilen ayın açık
 * işleri (sayım, satış, açık gün ve ciro, faturalar, aylık harcamalar, su), şube şube; şubelerin görünümüne girmeyen
 * faturalar (şubesi seçilmemiş, işletme geneli) "İşletme geneli" satırında bir kez. Pencere açılınca ve yalnız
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
    // Şubelerin görünümüne girmeyen faturalar bir kez, hafif sayımla (kip bütün ana para birimli şubelerde aynı); okunamaz
    // ya da süresi dolarsa null: not "İşletme geneli faturalar"ı adıyla söyler
    const isletme = capped(
      (branches.length ? sharedShownFor(branches[0].id) : Promise.resolve(true))
        .then((shown) => isletmeFaturalari(db, m, shown))
        .catch((err) => {
          console.error("[dönem] işletme geneli faturalar okunamadı", err);
          return null;
        }),
      MODEL_WAIT_MS,
      null,
    );
    const tasks = await Promise.all(branches.map((b) => capped(branchTasks(b, m, cash), MODEL_WAIT_MS, null)));
    return kapanisOnKontrolu(
      m,
      branches.map((b, i) => ({ sube: { id: b.id, name: b.name }, isler: tasks[i]?.isler ?? null, faturaYok: tasks[i]?.faturaYok })),
      await isletme,
      await istekDili(),
    );
  });
}
