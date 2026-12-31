// Modelin bölümü: ayın kart payı ve banka POS komisyonu (şube şube).

import { kurus, sumKurus } from "../../money";
import { branchPosRateAt } from "../../month-settings";
import type { Month, TillMonth } from "../types";
import type { PosCommission, PosCommissionPart } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";

export type PosKomisyonuBolumu = ReturnType<typeof posKomisyonuBolumu>;

/** Kartlı satış oranı, banka kartı payı, şubenin POS oranı ve ayın banka POS komisyonu. Önbelleği yok */
export function posKomisyonuBolumu({ stOf, tekKurus }: AyKurallari, { ds, monthInfo }: TemelBolumu) {
  /**
   * Ayın kartlı satış oranı: elle yazılan ya da o ayın kasa raporlarından (kart + yemek kartı ÷ Z toplamı); yoksa
   * Ayarlar › kartlı satış oranı. POS komisyonu bununla hesaplanır; ürün fiyatı hesabı Ayarlar'daki oranla kalır.
   */
  function cardShareOf(month: string): { rate: number; source: "manual" | "kasa" | "ayar" } {
    return cardShareOfInfo(monthInfo.get(month), month);
  }
  /**
   * Sürüm 2: kasadan türeyen pay tutarlardan türetilir (Σ tutar ÷ Σ ciro, en çok 1); kasa kaydındaki 4 ondalıklı pay yalnız
   * gösterim içindir ve tutar hesabına girmez (cash-month.ts üretmeye devam eder). Tutar yoksa (eski kayıt) kayıtlı pay
   */
  const exactTillShare = (till: TillMonth, kind: "card" | "bank"): number | null => {
    const stored = kind === "card" ? till.cardShare : (till.bankShare ?? null);
    if (typeof till.card !== "number" || !(till.posRevenue > 0)) return stored;
    return Math.min(1, (kind === "bank" ? till.card : till.card + (till.mealCard ?? 0)) / till.posRevenue);
  };
  function cardShareOfInfo(info: Month | undefined, month: string): { rate: number; source: "manual" | "kasa" | "ayar" } {
    const v = info?.cardShare ?? null;
    if (v === null) return { rate: stOf(month).kartOrani, source: "ayar" };
    const fromKasa = info?.sources?.cardShare === "kasa";
    // Elle yazılan oran olduğu gibi kalır; kasadan gelen pay sürüm 2'de tutardan türer
    const exact = tekKurus(month) && fromKasa && info?.kasa ? exactTillShare(info.kasa.till, "card") : null;
    return { rate: exact ?? v, source: fromKasa ? "kasa" : "manual" };
  }
  /**
   * Banka POS komisyonunun kart payı (Gelir-gider `commission:pos`; denetim E-43, vergi planı K12a): yalnız banka kartı.
   * Yemek kartlarının komisyonu kendi faturalarıyla (Pluxee, Multinet …) Komisyon giderlerinde zaten sayılır; kartlı
   * satış oranı (kart + yemek kartı) kullanılsaydı yemek kartı satışına bir de banka oranı uygulanırdı.
   * - Ayın kasa raporu varsa: kart ÷ Z toplamı. Kartlı oran elle yazıldıysa ondan kasa raporlarındaki yemek kartı payı
   *   düşülür (elle yazılan oran yemek kartını da içerir).
   * - Yoksa kartlı satış oranı (elle ya da Ayarlar'daki): yemek kartı payı ayrılamaz (`split: false`).
   * `meal`: düşülen yemek kartı payı (ayrılamadıysa null)
   */
  function bankShareOf(month: string): { rate: number; source: "manual" | "kasa" | "ayar"; split: boolean; meal: number | null } {
    return bankShareOfInfo(monthInfo.get(month), month);
  }
  function bankShareOfInfo(info: Month | undefined, month: string): { rate: number; source: "manual" | "kasa" | "ayar"; split: boolean; meal: number | null } {
    const base = cardShareOfInfo(info, month);
    const till = info?.kasa?.till;
    const bank = till?.bankShare ?? null;
    if (tekKurus(month) && till) {
      // Sürüm 2: banka ve yemek kartı payı tutarlardan (Σ banka ÷ Σ ciro); 4 ondalığa yuvarlanmaz, elle oran aynen
      const exactBank = exactTillShare(till, "bank");
      if (exactBank === null || base.source === "ayar") return { ...base, split: false, meal: null };
      const exactMeal = Math.max(0, (exactTillShare(till, "card") ?? exactBank) - exactBank);
      if (base.source === "kasa") return { rate: exactBank, source: "kasa", split: true, meal: exactMeal };
      return { rate: Math.max(0, base.rate - exactMeal), source: "manual", split: true, meal: exactMeal };
    }
    // Sürüm 1: bugünkü yol (pay 4 ondalığa yuvarlanmış)
    if (!till || bank === null || base.source === "ayar") return { ...base, split: false, meal: null };
    const meal = Math.max(0, Math.round(((till.cardShare ?? bank) - bank) * 10_000) / 10_000);
    if (base.source === "kasa") return { rate: bank, source: "kasa", split: true, meal };
    return { rate: Math.max(0, Math.round((base.rate - meal) * 10_000) / 10_000), source: "manual", split: true, meal };
  }
  /**
   * Şubenin banka POS oranı (Şubeler › POS oranı; sahibin kararı 23 Kasım 2026: iki şube %2). Kütükte olmayan şube
   * (testler, ilk aktarımın verisi) Ayarlar'daki eski genel oranla (`komisyon`)
   */
  const branchRateById = new Map((ds.branchRates ?? []).map((b) => [b.id, b]));
  /** Ayda geçerli oran (Şubeler › POS oranı "şu aydan itibaren", src/lib/month-settings.ts): şubenin sürümü, yoksa sütunu */
  const posRateOf = (branchId: string | null, month: string): number => {
    const b = branchId !== null ? branchRateById.get(branchId) : undefined;
    return b ? branchPosRateAt(ds.settingVersions, b.id, b.posRate, month) : stOf(month).komisyon;
  };
  /**
   * Ayın kasadan gelen banka kartı (yemek kartı hariç): ciro kasadan geliyor ve kartlı oran elle yazılmamışsa; yoksa null
   * (elle yazılan ciro ya da oran geçerlidir: o ay kartsız ay formülüyle)
   */
  const kasaCardOf = (m: Month): number | null =>
    m.sources?.posRevenue === "kasa" && m.sources.cardShare !== "manual" && typeof m.kasa?.till.card === "number" ? m.kasa.till.card : null;
  /**
   * Kartsız ay formülü: kasa kartı olmayan şube-ayının banka POS komisyonu = ciro × Ayarlar'daki komisyon oranı × o ayın
   * banka kartı payı. Sürüm 1 aylarda kuruşa yuvarlanmaz: kapalı ay ve beyan edilmiş rakamlar ile tests/hesap-uyumu-faz1
   * bu tutara bağlı ("sürüm 1" dalı, silinmez). Sürüm 2'de (tekKurus) şube-ay parçası kuruşa yuvarlanır. Ölçüt ayın yaşı
   * değil kasa kartının yokluğudur (elle yazılmış ciro ya da oran dahil). Tek şube görünümünün tutarı da budur
   */
  const kartsizAyPosOf = (m: Month | undefined, month: string): number => {
    const raw = (m?.posRevenue ?? 0) * stOf(month).komisyon * bankShareOfInfo(m, month).rate;
    // Sürüm 2: şube-ay parçası kuruşa yuvarlanır (kart yolundaki kuralla aynı); sürüm 1 ham kalır
    return tekKurus(month) ? kurus(raw) : raw;
  };
  /**
   * Banka POS komisyonu, tek fonksiyon (hesap sözleşmesi §10; 23 Kasım 2026): Σ şube (banka kartı × şubenin POS oranı).
   * Yemek kartının komisyonu kendi faturasıyla (Komisyon giderleri), banka kartına girmez. Gelir-gider'in
   * `commission:pos` hücresi bu tutardır, Satışlar onu satırlara ciro payıyla dağıtır: iki sayfa aynı rakamı gösterir.
   *
   * "Tümü" şube görünümlerinin TOPLAMIDIR (denetim 28 Kasım 2026; tests/kart-komisyonu-tumu.test.ts): şube şube
   * (Month.byBranch), her şube kendi görünümündeki tutarla. Kasa kartı olan şube kart × kendi oranı (kuruşa yuvarlanır);
   * kasa kartı olmayan şube (elle yazılmış ciro) kartsız ay formülüyle (`kartsizAyPosOf`): kendi görünümünde de öyle
   * okunur. Önceden kartsız şube "Tümü"de şubenin oranıyla, kendi görünümünde Ayarlar'daki oranla sayılıyordu: iki tutar
   * tutmuyordu. Toplam, sürüm 1'de: kuruşa yuvarlanmış kart tutarları + yuvarlanmamış kartsız ay tutarları; sürüm 2'de her
   * parça kuruştur ve toplam tamsayı kuruşta (`sumKurus`), yani "Tümü" şubelerin kuruşlarının tam toplamıdır.
   *
   * Ayın hiçbir şubesinde kasa kartı yoksa null: kartsız ay formülü (Satışlar satır × komisyon × kartlı oran; Gelir-gider
   * `kartsizAyPos`: "Tümü"de yine şube şube)
   */
  function posCommission(month: string): PosCommission | null {
    const info = monthInfo.get(month);
    if (!info) return null;
    const entries: [string | null, Month][] = info.byBranch ? Object.entries(info.byBranch) : [[ds.branchView?.id ?? null, info]];
    if (!entries.some(([, m]) => kasaCardOf(m) !== null)) return null;
    const parts = entries.flatMap(([branchId, m]): PosCommissionPart[] => {
      const card = kasaCardOf(m);
      if (card !== null) {
        const rate = posRateOf(branchId, month);
        return [{ branchId, card, rate, amount: kurus(card * rate) }];
      }
      if (!((m.posRevenue ?? 0) > 0)) return [];
      return [{ branchId, card: null, rate: stOf(month).komisyon, amount: kartsizAyPosOf(m, month) }];
    });
    // Sürüm 2: her parça kuruş; toplam tamsayı kuruşta (Σ şube, kuruşu kuruşuna)
    if (tekKurus(month)) return { amount: sumKurus(parts.map((p) => p.amount)), parts };
    const sum = (list: PosCommissionPart[]) => list.reduce((a, p) => a + p.amount, 0);
    const cards = kurus(sum(parts.filter((p) => p.card !== null)));
    const legacy = parts.filter((p) => p.card === null);
    return { amount: legacy.length ? cards + sum(legacy) : cards, parts };
  }
  /**
   * Kasa kartı hiçbir şubede olmayan ayın Gelir-gider tutarı (kartsız ay formülü). "Tümü"de şube şube toplanır: her şubenin
   * cirosu kendi banka kartı payıyla. Önceden toplam ciroya tek pay uygulanıyordu (ciro ağırlıklı ortalama; kartlı oranı
   * yalnız bir şube yazdıysa onunki): Tümü şubelerin toplamını vermiyordu. Şube kırılımı olmayan veride (tek şube
   * görünümü, ilk aktarım) ayın kendi cirosu ve payı
   */
  function kartsizAyPos(month: string): number {
    const info = monthInfo.get(month);
    // Sürüm 2: Σ yuvarlanmış şube, tamsayı kuruşta ("Tümü" = Σ şube); sürüm 1 ham toplam
    if (tekKurus(month) && info?.byBranch) return sumKurus(Object.values(info.byBranch).map((m) => kartsizAyPosOf(m, month)));
    return info?.byBranch ? Object.values(info.byBranch).reduce((a, m) => a + kartsizAyPosOf(m, month), 0) : kartsizAyPosOf(info, month);
  }
  /** Şubenin adı (komisyonun açıklaması); kütükte yoksa kimliği */
  const branchNameOf = (id: string | null) => (id === null ? null : (branchRateById.get(id)?.name ?? (ds.branchView?.id === id ? ds.branchView.name : id)));

  return { cardShareOf, bankShareOf, posRateOf, posCommission, kartsizAyPos, branchNameOf };
}
