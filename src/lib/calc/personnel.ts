// Personelin çift sayım ve eksik bağlantı uyarıları (Faz 5; saf, testleri tests/personel-yemek-karti.test.ts ve
// tests/personel-part-time.test.ts). Hiçbiri veriyi değiştirmez: yalnız söyler (Genel bakış uyarısı ve Maaşlar).

import { isPartTime, MEAL_CARD_ROW_LABEL, partTimeUnlinkedText, type Model } from "./engine";
import type { FixedExpense, Staff } from "./types";

/** Gelir-gider'in yemek kartı satırının adı (engine.ts MEAL_CARD_ROW_LABEL) */
export const MEAL_CARD_LABEL = MEAL_CARD_ROW_LABEL;

export type StaffWarningKind = "meal-double" | "meal-extras" | "meal-asilpos-unseen" | "parttime-double" | "parttime-unlinked" | "parttime-other-branch";

export interface StaffWarning {
  kind: StaffWarningKind;
  level: "warning" | "info";
  title: string;
  detail: string;
  /** İlgili personel (Maaşlar'da satırın uyarısı) */
  staffIds: number[];
  href: string;
}

/** Türkçe küçük harf, ı → i, aksansız (ad karşılaştırması) */
const fold = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** İşletmenin "Personel yemeği" sabit gideri (seed: günlük 330 × açık gün): adı personel yemeği / yemek kartı */
export function isStaffMealItem(f: Pick<FixedExpense, "name">): boolean {
  const n = fold(f.name);
  return /personel\s*yeme|yemek\s*karti|calisan\s*yeme/.test(n);
}

/**
 * Ek ödeme yemek kartı gibi mi duruyor (yalnız ipucu): günlük tutarın tam katı (15–31 gün) ya da Ayarlar'daki aylık
 * tutar. Ek ödeme brütleştirilmez, yemek kartı da: aynı yemek iki kez sayılırdı
 */
export function extrasLookLikeMealCard(extras: number, st: Pick<Model["settings"], "mealCardDaily" | "mealCardDays">): boolean {
  if (!(extras > 0) || !(st.mealCardDaily > 0)) return false;
  if (Math.abs(extras - st.mealCardDaily * st.mealCardDays) < 0.5) return true;
  const days = extras / st.mealCardDaily;
  return Math.abs(days - Math.round(days)) < 1e-6 && days >= 15 && days <= 31;
}

/**
 * Haftalık / sabit "Part-time çalışan" gideri (seed: haftada 3.000 ₺; Kasım 2026 için kalır, sahibin kararı 12): personel
 * bölümünde, adı part-time / yarı zamanlı (tax/pnl.ts'teki kuralla aynı)
 */
export function isPartTimeItem(f: Pick<FixedExpense, "name" | "section">): boolean {
  return f.section === "personel" && /part.?time|yari zamanli/.test(fold(f.name));
}

const names = (xs: readonly { name: string }[]) => [...new Set(xs.map((x) => x.name))].join(", ");

/**
 * Ayın personel uyarıları (seçili şube kapsamında: model şubenin personeli ve sabit giderleriyle kurulur):
 * - meal-double: yemek kartı işaretli kişi + aynı ayda etkin "Personel yemeği" sabit gideri (işletme geneli ya da kişinin
 *   şubesinin): aynı yemek iki kez sayılabilir;
 * - meal-extras: işaretli kişinin ek ödemesi yemek kartı gibi duruyor (günlük tutarın tam katı);
 * - meal-asilpos-unseen: yemek kartı işaretli tam zamanlı AsilPOS'un şubesinde, ayın AsilPOS günleri çalışanlarıyla geliyor
 *   ama kişinin kimliği hiçbir günde yok (model.asilposUnseenOf, LM-4b): AsilPOS'ta bağlı değil ya da "Devam ettir"den
 *   önceki satıra bağlı; yemek kartı Ayarlar'daki günle sayıldı;
 * - parttime-double: aynı ayda "Part-time çalışan" sabit gideri ve çağrıldığı günü olan günlük part-time satırı (işletme
 *   geneli ya da kişinin şubesinin kalemi): aynı iş iki kez sayılabilir;
 * - parttime-unlinked: Vardiya bağlantısı olmayan part-time: günü bilinmez, ücreti sayılmadı (tahmin yok);
 * - parttime-other-branch: hesabıyla bağlı part-time kişinin, ona bağlı maaş satırı olmayan şubedeki çalışma günleri
 *   (model.strayPartTimeShifts): o günler hiçbir satıra girmiyor ("Tümü"de görülür; şube seçiliyken yalnız o şubenin
 *   vardiyaları okunur).
 */
export function staffWarnings(
  model: Pick<Model, "personnelFor" | "fixedInMonth" | "settings"> & Partial<Pick<Model, "strayPartTimeShifts" | "asilposUnseenOf" | "settingsAt">>,
  month: string,
): StaffWarning[] {
  const out: StaffWarning[] = [];
  const rows = model.personnelFor(month).rows;
  const flagged: Staff[] = rows.filter((r) => r.mealCard > 0 || (r.staff.mealCard && isPartTime(r.staff))).map((r) => r.staff);
  if (flagged.length) {
    const meals = model.fixedInMonth(month).filter(isStaffMealItem);
    const hits = flagged.filter((s) => meals.some((f) => (f.branchId ?? null) === null || f.branchId === s.branchId));
    const items = meals.filter((f) => hits.some((s) => (f.branchId ?? null) === null || f.branchId === s.branchId));
    if (hits.length) {
      out.push({
        kind: "meal-double",
        level: "warning",
        title: "Personel yemeği iki kez sayılabilir: yemek kartı ve sabit gider",
        detail: `${names(hits)} yemek kartı işaretli (Maaşlar); bu ay "${names(items)}" sabit gideri de sayılıyor. Yemek kartıyla ödenen yemek sabit giderde de duruyorsa sabit gideri bitirin ya da tutarını düşürün. Tutarlar kendiliğinden değişmez.`,
        staffIds: hits.map((s) => s.id),
        href: "/panel/personel",
      });
    }
    const extras = flagged.filter((s) => extrasLookLikeMealCard(s.extras, model.settingsAt?.(month) ?? model.settings));
    if (extras.length) {
      out.push({
        kind: "meal-extras",
        level: "info",
        title: "Ek ödemede yemek kartı olabilir",
        detail: `${names(extras)}: yemek kartı işaretli ve "Yemek / yol / prim" tutarı yemek kartı gibi duruyor. Yemek kartı artık kendi alanında; ekte de yazılıysa iki kez sayılır, ekten düşün.`,
        staffIds: extras.map((s) => s.id),
        href: "/panel/personel",
      });
    }
  }
  const unseen = rows.filter((r) => r.mealCard > 0 && !isPartTime(r.staff) && (model.asilposUnseenOf?.(r.staff, month) ?? false)).map((r) => r.staff);
  if (unseen.length) {
    out.push({
      kind: "meal-asilpos-unseen",
      level: "warning",
      title: "Yemek kartı işaretli kişi AsilPOS'ta görünmüyor",
      detail: `${names(unseen)}: bu ayın AsilPOS gün sonları çalışanlarıyla geliyor ama bu kişi hiçbir günde yok. AsilPOS'ta kullanıcısı bu maaş satırına bağlı değil ya da "Devam ettir"den önceki satıra bağlı. Yemek kartı Ayarlar'daki günle sayıldı; AsilPOS'ta Personel bağlantısından doğru satıra bağlayın.`,
      staffIds: unseen.map((s) => s.id),
      href: "/panel/personel",
    });
  }
  const part = rows.filter((r) => isPartTime(r.staff));
  const called = part.filter((r) => (r.calledDays ?? 0) > 0).map((r) => r.staff);
  if (called.length) {
    const weekly = model.fixedInMonth(month).filter(isPartTimeItem);
    const hits = called.filter((s) => weekly.some((f) => (f.branchId ?? null) === null || f.branchId === s.branchId));
    const items = weekly.filter((f) => hits.some((s) => (f.branchId ?? null) === null || f.branchId === s.branchId));
    if (hits.length) {
      out.push({
        kind: "parttime-double",
        level: "warning",
        title: "Part-time iki kez sayılabilir: sabit gider ve günlük ücret",
        detail: `Bu ay "${names(items)}" sabit gideri sayılıyor ve ${names(hits)} günlük part-time olarak Vardiya'daki günleriyle de sayılıyor. Günlük modele geçildiyse sabit giderin son ayını girin (Giderler › Sabit giderler). Tutarlar kendiliğinden değişmez.`,
        staffIds: hits.map((s) => s.id),
        href: "/panel/giderler",
      });
    }
  }
  const unlinked = part.filter((r) => r.calledDays === null).map((r) => r.staff);
  if (unlinked.length) {
    out.push({
      kind: "parttime-unlinked",
      level: "warning",
      title: "Part-time personelin Vardiya bağlantısı yok",
      detail: partTimeUnlinkedText(unlinked),
      staffIds: unlinked.map((s) => s.id),
      href: "/panel/personel",
    });
  }
  const stray = model.strayPartTimeShifts?.(month) ?? [];
  if (stray.length) {
    out.push({
      kind: "parttime-other-branch",
      level: "warning",
      title: "Part-time'ın başka şubedeki günleri sayılmıyor",
      detail: `${stray.map((x) => `${x.staff.name}: ${x.branchName} şubesinde ${x.days} gün`).join(", ")}. Part-time ücreti maaş satırının şubesindeki vardiyalardan sayılır; o şubede bu kişiye bağlı bir part-time satırı yok, günler hiçbir yere girmiyor. Maaşlar'da o şube için bir part-time satırı açıp aynı hesaba bağlayın. Tutarlar kendiliğinden değişmez.`,
      staffIds: [...new Set(stray.map((x) => x.staff.id))],
      href: "/panel/personel",
    });
  }
  return out;
}
