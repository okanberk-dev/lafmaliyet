import "server-only";

import { and, eq, gte, inArray, lte, or } from "drizzle-orm";

import { kapsamParaBirimi } from "@/lib/branch-features";
import { ALL_BRANCHES, kapsamKasalari } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { lossSummary, staffPersonKey, type LossCashReport, type LossCount, type LossDay, type LossPerson, type LossSummary, type LossWasteEntry } from "@/lib/kayip-onleme";
import { isAsilposAutoBy } from "@/lib/asilpos/gun-sonu";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { hasModposDaysFrom } from "@/lib/modpos/kapsam";
import { switchDayFor } from "@/lib/pos/tills";
import { addDays, shiftMonth } from "@/lib/reminders";
import { monthDays } from "@/lib/sube-karsilastirma";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, currentBranchWhere, currentParaBranchWhere } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";
import { loadSwitchDays } from "@/server/pos/tills";

export interface LossData {
  months: string[];
  from: string;
  to: string;
  branches: { id: string; name: string; asilpos: boolean }[];
  /** Dönemde en az bir şubenin ModPOS günü var (src/lib/modpos/kapsam.ts): ekranın "ModPOS iptal göndermez" notu yalnız o zaman */
  modpos: boolean;
  summary: LossSummary;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
/** Kimliği silinmiş kişi (hesap silindi, ad kaldı): adıyla */
const nameKey = (name: string) => `x:${name.trim().toLocaleLowerCase("tr-TR")}`;

/**
 * Kişi bazında kayıp önleme özeti (docs/RAPORLAR.md › Kayıp önleme; hesap src/lib/kayip-onleme.ts). Yalnız yönetici.
 * "Tümü"de açık fiziksel şubeler; tek şube seçiliyken yalnız o şube (şube ayrımı, 27 Kasım 2026: her okuma seçimle
 * süzülür, önceden rapor seçiciden bağımsızdı ve Marina seçiliyken Tuzla'nın kişileri de görünüyordu). Online kanal
 * seçiliyken kasası olmadığı için null. Kişi bilgisi panelde olanlardan: kasa raporunun sayanı, kör sayımı
 * kilitleyen ve değiştiren (cash_counts), zayi / ikram kaydını giren, o gün çalışanlar (AsilPOS'un listesi, yoksa Vardiya).
 * Yalnız okur; AsilPOS'un göndermediği alan (iptal eden, ikram eden, indirim yapan, AsilPOS'ta kasayı sayan) uydurulmaz:
 * ekran bunu yazar.
 */
export async function loadLossSummary(lastMonth: string, span: number, now: Date = new Date()): Promise<LossData | null> {
  await requireAdmin("sube");
  const db = getDb();
  const today = businessDate(now);
  const current = today.slice(0, 7);
  const last = lastMonth > current ? current : lastMonth;
  const months = Array.from({ length: span }, (_, i) => shiftMonth(last, i - span + 1));
  const from = `${months[0]}-01`;
  const monthEnd = addDays(`${shiftMonth(last, 1)}-01`, -1);
  const to = monthEnd < today ? monthEnd : today;

  const [all, scope] = await Promise.all([listBranches(db), currentBranchScope()]);
  // "Tümü"de ana para birimindeki kasalar (P4: yabancı para birimli şubenin kasası, zayisi ve sayımı Tümü'ye girmez)
  const branches = kapsamKasalari(scope, all);
  if (!branches.length) return null;
  // Yabancı para birimli şube seçiliyken (P10b): zayi ve ikramın malzeme maliyeti Türk lirası reçeteyle hesaplanır, o şubede
  // sıfır sayılır (ekran maliyet ve pay sütununu çizmez, kayıt sayısı kalır). Model yüklenmez
  const yabanci = yabanciParada(kapsamParaBirimi(scope, all));

  const posP = db
    .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, z: s.posDayReports.z, ikram: s.posDayReports.ikram, iptal: s.posDayReports.iptal, workedStaff: s.posDayReports.workedStaff })
    .from(s.posDayReports)
    .where(and(gte(s.posDayReports.date, from), lte(s.posDayReports.date, to), await currentParaBranchWhere(s.posDayReports.branchId)));
  const [cash, counts, waste, posDays, shifts, staff, users, switchDay, model] = await Promise.all([
    db
      .select({
        branchId: s.cashReports.branchId,
        date: s.cashReports.date,
        cashDiff: s.cashReports.cashDiff,
        discounts: s.cashReports.discounts,
        offRevenue: s.cashReports.offRevenue,
        countedBy: s.cashReports.countedBy,
        countedByName: s.cashReports.countedByName,
        submittedBy: s.cashReports.submittedBy,
        submittedByName: s.cashReports.submittedByName,
      })
      .from(s.cashReports)
      .where(and(gte(s.cashReports.date, from), lte(s.cashReports.date, to), await currentParaBranchWhere(s.cashReports.branchId))),
    // Kör sayım (Tuzla; docs/KASA-RAPORU.md › Kör sayım): günün ilk satırı kilit, sonrakiler değişiklik
    db
      .select({
        id: s.cashCounts.id,
        branchId: s.cashCounts.branchId,
        date: s.cashCounts.date,
        amount: s.cashCounts.amount,
        userId: s.cashCounts.userId,
        userName: s.cashCounts.userName,
        createdAt: s.cashCounts.createdAt,
      })
      .from(s.cashCounts)
      .where(and(gte(s.cashCounts.date, from), lte(s.cashCounts.date, to), await currentParaBranchWhere(s.cashCounts.branchId))),
    db
      .select({
        branchId: s.wasteEntries.branchId,
        date: s.wasteEntries.date,
        kind: s.wasteEntries.kind,
        productId: s.wasteEntries.productId,
        ingredientId: s.wasteEntries.ingredientId,
        qty: s.wasteEntries.qty,
        factor: s.wasteEntries.factor,
        createdBy: s.wasteEntries.createdBy,
        createdByName: s.wasteEntries.createdByName,
      })
      .from(s.wasteEntries)
      .where(and(gte(s.wasteEntries.date, from), lte(s.wasteEntries.date, to), await currentParaBranchWhere(s.wasteEntries.branchId))),
    posP,
    db
      .select({ branchId: s.shifts.branchId, date: s.shifts.date, personRef: s.shifts.personRef, personName: s.shifts.personName })
      .from(s.shifts)
      .where(and(eq(s.shifts.kind, "work"), gte(s.shifts.date, from), lte(s.shifts.date, to), await currentBranchWhere(s.shifts.branchId))),
    // Personel: seçili şubenin kişileri ve AsilPOS'a göre o şubede çalışmış başka şubenin kişileri (adıyla görünsün)
    posP.then(async (pos) => {
      const worked = [...new Set(pos.flatMap((p) => (p.workedStaff ?? []).map((ref) => Number(ref.slice(2))).filter((id) => Number.isInteger(id) && id > 0)))];
      return db
        .select({ id: s.staff.id, name: s.staff.name, userId: s.staff.userId, personRef: s.staff.personRef })
        .from(s.staff)
        // yönetici-kapsamı: sube genel "Tümü"; kapsamlı yöneticinin kümesi currentBranchWhere ile
        .where(scope === ALL_BRANCHES ? undefined : or(await currentBranchWhere(s.staff.branchId), worked.length ? inArray(s.staff.id, worked) : undefined));
    }),
    db.select({ id: s.users.id, name: s.users.name }).from(s.users),
    loadSwitchDays(db),
    // Zayi / ikramın maliyeti seçili görünümün modeliyle ("Tümü"de işletmenin)
    // para-ağacı: modelden yalnız zayi ve ikramın malzeme maliyeti okunur; yabancı para birimli şubede model yüklenmez
    yabanci ? null : loadModel(),
  ]);

  // Adlar: hesap adı önce, sonra personel ve Vardiya'daki ad
  const names = new Map<string, string>();
  for (const x of shifts) if (!names.has(x.personRef)) names.set(x.personRef, x.personName);
  for (const x of staff) names.set(staffPersonKey(x), x.name);
  for (const u of users) names.set(`u:${u.id}`, u.name);
  const staffById = new Map(staff.map((x) => [x.id, x]));
  const person = (id: number | null, name: string | null): LossPerson | null => {
    if (id) return { key: `u:${id}`, name: names.get(`u:${id}`) ?? name ?? `#${id}` };
    return name ? { key: nameKey(name), name } : null;
  };

  const cashReports: LossCashReport[] = cash.map((r) => ({
    branchId: r.branchId,
    date: r.date,
    cashDiff: r.cashDiff,
    // Sayan; eski raporda gönderen. AsilPOS'un otomatik raporunda ikisi de yok (AsilPOS kasayı sayanı göndermiyor)
    person: r.countedBy || r.countedByName ? person(r.countedBy, r.countedByName) : isAsilposAutoBy(r.submittedByName) ? null : person(r.submittedBy, r.submittedByName),
  }));
  const countRows: LossCount[] = counts.map((c) => ({
    branchId: c.branchId,
    date: c.date,
    amount: c.amount,
    at: c.createdAt.toISOString(),
    seq: c.id,
    person: person(c.userId, c.userName || null),
  }));
  const wasteEntries: LossWasteEntry[] = waste.map((w) => ({
    branchId: w.branchId,
    date: w.date,
    kind: w.kind as "zayi" | "ikram",
    cost: model ? r2(model.wasteCost(w)) : 0,
    person: person(w.createdBy, w.createdByName || null),
  }));

  const reportOf = new Map(cash.map((r) => [`${r.branchId}|${r.date}`, r]));
  const posOf = new Map(posDays.map((p) => [`${p.branchId}|${p.date}`, p]));
  const shiftWorkers = new Map<string, string[]>();
  for (const x of shifts) {
    const k = `${x.branchId}|${x.date}`;
    shiftWorkers.set(k, [...(shiftWorkers.get(k) ?? []), x.personRef]);
  }
  const days: LossDay[] = [];
  for (const b of branches) {
    const switchOf = switchDayFor(switchDay, b.id);
    for (const m of months) {
      for (const date of monthDays(m, to)) {
        const k = `${b.id}|${date}`;
        const report = reportOf.get(k);
        // AsilPOS'un geçiş gününden önceki gün sonları deneme günüdür: hiçbir hesaba girmez (Kıyas'la aynı)
        const pos = posOf.get(k);
        const asilpos = pos && isAsilposDay(date, switchOf) ? pos : null;
        if (!report && !asilpos) continue;
        const values: LossDay["values"] = { cashDiff: report ? report.cashDiff : null };
        if (asilpos) {
          values.iptal = asilpos.iptal ? r2(asilpos.iptal.reduce((a, x) => a + x.listValue, 0)) : null;
          values.ikram = r2(asilpos.ikram.filter((x) => x.kind !== "zayi").reduce((a, x) => a + x.menuValue, 0));
          values.discount = asilpos.z.discounts;
        } else if (report) {
          values.iptal = null;
          values.ikram = report.offRevenue;
          values.discount = report.discounts;
        }
        const fromAsilpos = asilpos?.workedStaff ?? null;
        const planned = shiftWorkers.get(k);
        const workers = fromAsilpos
          ? [...new Set(fromAsilpos.map((ref) => {
              const id = Number(ref.slice(2));
              const row = staffById.get(id);
              return row ? staffPersonKey(row) : ref;
            }))]
          : planned?.length
            ? [...new Set(planned)]
            : null;
        days.push({ branchId: b.id, date, workers, workersFrom: fromAsilpos ? "asilpos" : planned?.length ? "vardiya" : undefined, values });
      }
    }
  }

  const ids = new Set(branches.map((b) => b.id));
  return {
    months,
    from,
    to,
    branches: branches.map((b) => ({ id: b.id, name: b.name, asilpos: switchDayFor(switchDay, b.id) !== null })),
    modpos: hasModposDaysFrom(branches, switchDay, from),
    summary: lossSummary({
      cash: cashReports.filter((r) => ids.has(r.branchId)),
      counts: countRows.filter((c) => ids.has(c.branchId)),
      waste: wasteEntries.filter((w) => ids.has(w.branchId)),
      days,
      names,
    }),
  };
}
