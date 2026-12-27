import "server-only";

import { inArray } from "drizzle-orm";

import { DEFAULT_PAYROLL_SETTINGS, payrollEngineChanged, type PayrollSettings } from "@/lib/bordro/settings";
import { ALL_BRANCHES } from "@/lib/branches";
import { firstChangedMonth, legalLockMessage, legalMonthKey, payrollSettingsLockMessage, type LegalBasis, type StaffState } from "@/lib/calc/legal-lock";
import { ikiDilde } from "@/lib/dil/hata";
import { loadClosedPeriods } from "@/server/closed-period";
import { loadModel } from "@/server/data/dataset";
import { schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/*
 * Kapanmış sürüm 3 ayının personel koruması (EX1 PR 10-b; kurallar src/lib/calc/legal-lock.ts). Maaşlar'ın yazan
 * eylemleri (saveStaff, endStaff, deleteStaffVersion; src/server/actions/costs.ts) işlemin başında kişilerin hâlini alır,
 * yazdıktan sonra aynı işlemde karşılaştırır: kapanmış bir hesap kuralı sürümü 3 ayının personel rakamı değişecekse
 * UserError (işlem geri alınır). Kapalı ay yoksa hiçbir şey okunmaz; kapalı ayların hiçbiri sürüm 3 değilse kayıt bugünkü
 * gibi geçer (sürüm 1 ve 2 aylarının davranışı değişmez).
 *
 * Bordro ayarları (Ayarlar › Personel bordrosu; `tax.settings`, src/lib/bordro/settings.ts) da aynı kilitten geçer:
 * `assertPayrollSettingsKeepClosed` kayıttan önce, aynı işlemde, her kişinin kapanmış sürüm 3 aylarındaki maliyet anahtarını
 * eski ve yeni ayarla karşılaştırır.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface LegalLockSnapshot {
  /** Dönem kapanışı'ndaki aylar (sıralı) */
  closed: string[];
  /** Kişilerin kayıttan önceki hâli */
  before: Map<number, StaffState>;
}

/** Kişilerin kaydı ve maaş sürümleri, işlemin içinden (motorun veri kümesiyle aynı biçimde; dataset.ts staff) */
async function staffStates(tx: Tx, ids: readonly number[]): Promise<Map<number, StaffState>> {
  const out = new Map<number, StaffState>();
  const list = [...new Set(ids)];
  if (!list.length) return out;
  const [rows, versions] = await Promise.all([
    tx.select().from(s.staff).where(inArray(s.staff.id, list)),
    tx.select().from(s.staffVersions).where(inArray(s.staffVersions.staffId, list)),
  ]);
  for (const x of rows) {
    out.set(x.id, {
      row: {
        id: x.id,
        name: x.name,
        netSalary: x.netSalary,
        extras: x.extras,
        mealCard: x.mealCard,
        kind: x.kind,
        dailyWage: x.dailyWage,
        userId: x.userId,
        personRef: x.personRef,
        active: x.active,
        startMonth: x.startMonth,
        endMonth: x.endMonth,
        branchId: x.branchId,
      },
      versions: versions
        .filter((v) => v.staffId === x.id)
        .map((v) => ({ id: v.id, staffId: v.staffId, fromMonth: v.fromMonth, netSalary: v.netSalary, extras: v.extras, mealCard: v.mealCard, dailyWage: v.dailyWage })),
    });
  }
  return out;
}

/** Kayıttan önce (işlemin içinde): kapalı aylar ve kişilerin hâli. Kapalı ay yoksa null: denetim yok */
export async function legalLockBefore(tx: Tx, ids: readonly number[]): Promise<LegalLockSnapshot | null> {
  const closed = Object.keys((await loadClosedPeriods(tx)).months).sort();
  if (!closed.length) return null;
  return { closed, before: await staffStates(tx, ids) };
}

/**
 * Kayıttan sonra (aynı işlemde): kişilerin yeni hâli kapanmış bir sürüm 3 ayının personel girdisini değiştiriyorsa
 * UserError. Önce kaba ön eleme (motorsuz): hiçbir kapalı ayın girdisi değişmediyse biter (adı, sırası, bu aydan itibaren
 * maaşı değişen kayıt). Değiştiyse motor yüklenir: kapalı ayların sürümü, şubenin ilk satış ayı ve bordronun hesap
 * dönemi motorun kendisinden (sürüm kuralı tek yerde, engine.ts yasalBordroAt)
 */
export async function assertLegalClosedKept(tx: Tx, snap: LegalLockSnapshot | null, ids: readonly number[]): Promise<void> {
  if (!snap) return;
  const after = await staffStates(tx, ids);
  const all = [...new Set([...snap.before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const suspects = all.filter((id) => firstChangedMonth(snap.before.get(id) ?? null, after.get(id) ?? null, snap.closed, null) !== null);
  if (!suspects.length) return;
  // Kayıtla aynı işlemde değil: motor kaydedilmiş veriyi okur (aylar, satışlar, ay ayarları); kişi satırları kullanılmaz.
  // Şube seçiminden bağımsız: koruma bütünlük denetimidir, veri olarak gösterilmez
  // şube-ayrımı: costs.kapaliAySurum3
  const model = await loadModel({ scope: ALL_BRANCHES });
  const months = snap.closed.filter((m) => model.yasalBordroAt(m));
  if (!months.length) return;
  const payroll = model.ds.payrollSettings ?? DEFAULT_PAYROLL_SETTINGS;
  const basis = { periodMonth: payroll.periodStart.slice(0, 7), firstSalesMonthOf: model.firstSalesMonthOf, overrides: payroll.overrides };
  for (const id of suspects) {
    const before = snap.before.get(id) ?? null;
    const now = after.get(id) ?? null;
    const month = firstChangedMonth(before, now, months, basis);
    if (month) throw new UserError(ikiDilde((dil) => legalLockMessage((now ?? before)!.row.name, month, months, dil)));
  }
}

/**
 * Bordro ayarı (hesap döneminin başı, SGK işveren payının elle değeri) kapanmış bir sürüm 3 ayının personel rakamını
 * değiştirecekse UserError (kayıttan önce, yazımla aynı işlemde çağrılır; işlem geri alınır). Ayar işletme genelidir: bütün
 * şubelerin kişileri (Tuzla ve Marina) denetlenir. Motor bu iki değeri yalnız sürüm 3 ayında okur (engine.ts legalInputOf;
 * sürüm 1 ve 2 aylarında null): kapalı sürüm 1/2 ayları değişmez, denetlenmez. Asgari ücret desteği motora hiç girmez
 * (yalnız nakit planı): yalnız o değişiyorsa hiçbir şey okunmaz. Her kişinin her kapanmış sürüm 3 ayındaki maliyet anahtarı
 * (legalMonthKey: brüt, işveren SGK ve işsizlik, maliyet; motorla aynı matrah başlangıcı) eski ve yeni ayarla karşılaştırılır
 */
export async function assertPayrollSettingsKeepClosed(tx: Tx, before: PayrollSettings, after: PayrollSettings): Promise<void> {
  if (!payrollEngineChanged(before, after)) return;
  const closed = Object.keys((await loadClosedPeriods(tx)).months).sort();
  if (!closed.length) return;
  // Kişiler ve aylar kaydedilmiş veriden (staff-legal-lock'un öbür yolu gibi); ayarın eski ve yeni değeri dışarıdan verilir
  // şube-ayrımı: costs.kapaliAySurum3
  const model = await loadModel({ scope: ALL_BRANCHES });
  const months = closed.filter((m) => model.yasalBordroAt(m));
  if (!months.length) return;
  const basisOf = (p: PayrollSettings): LegalBasis => ({ periodMonth: p.periodStart.slice(0, 7), firstSalesMonthOf: model.firstSalesMonthOf, overrides: p.overrides });
  const was = basisOf(before);
  const now = basisOf(after);
  const states: StaffState[] = model.ds.staff.map((row) => ({ row, versions: (model.ds.staffVersions ?? []).filter((v) => v.staffId === row.id) }));
  for (const month of months) {
    for (const st of states) {
      if (legalMonthKey(st, month, was) !== legalMonthKey(st, month, now)) throw new UserError(ikiDilde((dil) => payrollSettingsLockMessage(st.row.name, month, dil)));
    }
  }
}
