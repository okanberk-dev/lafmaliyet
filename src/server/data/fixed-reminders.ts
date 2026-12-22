import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { ALL_BRANCHES, type BranchRow, type BranchScope, tumuDisindakiSubeIdleri, tumuMu, kapsamIcerir } from "@/lib/branches";
import { activeFromRange } from "@/lib/calc/engine";
import { paidFixedRatesOf } from "@/lib/cash-plan";
import { paraKutugu, sharedShownFor } from "@/server/branch-scope";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";

/**
 * Ödemeler'in sabit gider verisi (denetim E-46, E-62): bütün sabit giderler, sürümleri ve her ay girilen harcama
 * kategorilerinin adları; "Sabit giderlerden ekle"
 * adayları bitiş ayına göre süzülür (saklı `active` sütunu bayatlayabilir: aylık girişe çevirme ya da ileri tarihli bitiş
 * ayı onu güncellemez). Bütün kalemler ve sürümler hatırlatıcı tutarının sabit giderle karşılaştırılmasına gider
 * (src/lib/cash-plan.ts fixedReminderDrifts). Stopajlı kalemin (saklı stopaj profili) `withholdingRate`'i bu yılın
 * kuralından: hatırlatıcının tutarı bankadan çıkan nettir (stopajı muhasebeci muhtasarla öder); yurt dışı hizmette KDV
 * oranı 0; kira kaleminde ev sahibi türü KDV'yi ve stopajı belirler (paidFixedRatesOf, nakit planıyla aynı kural). `scope`: "Sabit giderlerden ekle" adayları tek şube seçiliyken o şubenin kalemleri (işletme geneli kalemler yalnız İşletme geneli kayıtlar "Tutarla göster" kipindeyse)
 * (şube kapsamı C P1-3; öbür şubenin kirası Marina'nın ödemelerine önerilmez); tutar karşılaştırması bütün kalemlerle.
 */
export async function loadFixedForReminders(db: DB, currentMonth: string, scope: BranchScope = ALL_BRANCHES, shared?: boolean, known?: readonly BranchRow[]) {
  // İşletme geneli kalemler aday olur mu: İşletme geneli kayıtlar alanının kipiyle (şube ayrımı 2; seçime değil kipe bakar)
  const withShared = kapsamIcerir(scope, null) || (shared ?? (await sharedShownFor(scope)));
  // "Tümü"nün adayları ana para birimindeki şubelerin ve işletme genelinin kalemleri (P4: Nairobi'nin şilin kirası Ödemeler'e
  // önerilmez). Kütük yalnız "Tümü"de gerekir, öbür okumalarla birlikte (çağıranınki ya da istekteki; tek şubede okunmaz)
  const [kutuk, rows, versions, monthly] = await Promise.all([
    paraKutugu(scope, known),
    db
      .select({
        id: s.fixedExpenses.id,
        name: s.fixedExpenses.name,
        amount: s.fixedExpenses.amount,
        period: s.fixedExpenses.period,
        section: s.fixedExpenses.section,
        vatRate: s.fixedExpenses.vatRate,
        taxWithholding: s.fixedExpenses.taxWithholding,
        officialAmount: s.fixedExpenses.officialAmount,
        officialBasis: s.fixedExpenses.officialBasis,
        landlordType: s.fixedExpenses.landlordType,
        startMonth: s.fixedExpenses.startMonth,
        endMonth: s.fixedExpenses.endMonth,
        branchId: s.fixedExpenses.branchId,
      })
      // para-kapsamı: sabit giderler küçük tablo, hepsi okunur, adaylar aşağıda kapsamla süzülür (Tümü'de yabancı para birimli şubeninki düşer)
      .from(s.fixedExpenses)
      .orderBy(asc(s.fixedExpenses.sortOrder), asc(s.fixedExpenses.id))
      .then((xs) => xs.map((x) => paidFixedRatesOf(x, Number(currentMonth.slice(0, 4))))),
    db
      .select({ fixedExpenseId: s.fixedExpenseVersions.fixedExpenseId, fromMonth: s.fixedExpenseVersions.fromMonth, period: s.fixedExpenseVersions.period, amount: s.fixedExpenseVersions.amount })
      // para-kapsamı: sabit giderin sürümleri, kalemle eşlenir
      .from(s.fixedExpenseVersions),
    db
      .select({ name: s.expenseCategories.name })
      .from(s.expenseCategories)
      .where(and(eq(s.expenseCategories.monthly, true), eq(s.expenseCategories.active, true))),
  ]);
  const yabanci = new Set(tumuDisindakiSubeIdleri(kutuk));
  return {
    // Hatırlatıcılarla ada göre eşlenen kalemler (fixedReminderDrifts): hatırlatıcı Türk lirası, yabancı para birimli şubenin
    // kalemi (P10b) aynı adı taşısa da eşleşmez (şilin tutarı liraya karşılaştırılmaz)
    // Şubelerle sınırlı yöneticide yalnız gördüğü kalemler (kütüğü süzülmüştür: öbür şube yabancı görünmez)
    // yönetici-kapsamı: isletme şubesiz kalem yalnız işletme geneli onunsa (satirGorunur)
    all: rows.filter((r) => satirGorunur(r.branchId) && (r.branchId === null || !yabanci.has(r.branchId))),
    /** "Sabit giderlerden ekle" adayları: bitmemiş (bitiş ayı yok ya da bu ay ve sonrası) kalemler, Giderler'deki kuralla */
    // yönetici-kapsamı: isletme şubesiz kalem sharedShownFor ile (sınırlı yöneticide anaIsletme)
    candidates: rows.filter((r) => activeFromRange(r.endMonth, currentMonth) && (r.branchId === null ? withShared : kapsamIcerir(scope, r.branchId) && !(tumuMu(scope) && yabanci.has(r.branchId)))),
    versions,
    /** Her ay girilen harcama kategorileri: aylık girişe çevrilmiş gider "bitti" diye uyarılmaz (fixedReminderDrifts) */
    monthlyExpenseNames: monthly.map((c) => c.name),
  };
}
