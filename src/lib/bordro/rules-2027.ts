/**
 * 2027 bordro ve stopaj kuralları (30 Kasım 2026'da derlendi). Yürürlükteki kanundan gelen oranlar (SGK payları, işsizlik,
 * ücretin damga oranı, stopajlar) 2027'de de aynıdır ve kaynağıyla burada. Henüz açıklanmamış değerler TAHMİN EDİLMEZ:
 * `ACIKLANAN_2027`'de null kalır, hesap 2026 değeriyle sürer ve panel "2027 değeri henüz girilmedi (2026 ile
 * hesaplanıyor)" uyarısını gösterir (rules.ts pendingRulesNotice).
 *
 * DEĞER AÇIKLANINCA: yalnız aşağıdaki `ACIKLANAN_2027`'ye yazılır (tek yer); PEK sınırları ve asgari ücret istisnası
 * oradan türer. Kaynağını `S`'ye ekleyin ve tests/bordro-2027.test.ts'teki "açıklanmayanlar" listesini güncelleyin.
 */

import type { Bracket, PayrollYearRules, Rule, RuleSource } from "./rules";
import { RULES_2026 } from "./rules-2026";

/**
 * 2027'de açıklanınca girilecek değerler (30 Kasım 2026 itibarıyla hiçbiri açıklanmadı):
 * - asgariBrut: Asgari Ücret Tespit Komisyonu kararı (Resmî Gazete; her yıl Aralık sonunda). PEK alt sınırı bu, üst
 *   sınırı bunun 9 katı (5510 m.82, 7566 s. K.).
 * - tarife: ücretin gelir vergisi tarifesi, Gelir Vergisi Genel Tebliği (Aralık sonu). 2027 yeniden değerleme oranı
 *   %27,83 açıklandı (VUK 298); dilim tutarları tebliğle kesinleşir, buradan türetilmez.
 * - asgariUcretDestegi: kişi başına günlük asgari ücret desteği (5510 geç. m.112 2026 için; 2027 için kanun ya da karar
 *   gerekir).
 */
export const ACIKLANAN_2027: { asgariBrut: number | null; tarife: readonly Bracket[] | null; asgariUcretDestegi: number | null } = {
  asgariBrut: null,
  tarife: null,
  asgariUcretDestegi: null,
};

const S = {
  gvk: { label: "Mevzuat · GVK (193)", url: "https://www.mevzuat.gov.tr/mevzuatmetin/1.4.193.pdf" },
  dvk: { label: "Mevzuat · Damga Vergisi Kanunu (488)", url: "https://www.mevzuat.gov.tr/mevzuatmetin/1.5.488.pdf" },
  sgkKanun: { label: "Mevzuat · 5510 sayılı Kanun", url: "https://www.mevzuat.gov.tr/MevzuatMetin/1.5.5510.pdf" },
  sgkOranlar: {
    label: "SGK · İşveren prim oranları",
    url: "https://www.sgk.gov.tr/Content/Post/c7812ea8-5087-413f-aeb5-d3c1d153e11a/Isveren-Prim-Oranlari-2026-01-13-04-52-38",
  },
  turmob7566: {
    label: "TÜRMOB özeti (MuhasebeTR) · 7566 s. K. prim indirimi",
    url: "https://www.muhasebetr.com/guncelmevzuat/mevzuat_oku.php?mevzuat_id=7071",
  },
  pwc7566: {
    label: "PwC · 7566 s. Kanun sosyal güvenlik düzenlemeleri",
    url: "https://www.pwc.com.tr/tr/hizmetlerimiz/insan-yonetimi-ve-organizasyon-danismanligi/sosyal-guvenlik-hizmetleri/bultenler/2025/7566-sayili-torba-kanundaki-sosyal-guvenlik-duzenlemeleri.html",
  },
  ydo2027: { label: "Ekonomim · 2027 yeniden değerleme oranı %27,83", url: "https://www.ekonomim.com/ekonomi/yeniden-degerleme-orani-2027-icin-2783-haberi-928944" },
  gibSerbest: RULES_2026.stopaj.serbestMeslek.sources[0],
  cbk476: { label: "Muhasebetr · 476 s. CBK", url: "https://www.muhasebetr.com/yazarlarimiz/alidurmaz/005" },
} satisfies Record<string, RuleSource>;

const D = "2027-01-01";
/** PEK üst sınırı: asgari ücretin 9 katı (5510 m.82; 7566 s. K. ile 2026'dan itibaren 7,5 kattan 9 kata) */
const PEK_UST_KAT = 9;

/** Kural kanundan sürüyor: 2026'nın değeri ve dayanağı, 2027'nin kaynaklarıyla */
function continues<T>(r: Rule<T>, sources: readonly RuleSource[], note?: string): Rule<T> {
  return { ...r, sources, appliesFrom: D, confidence: "kesin", ...(note ? { note } : {}) };
}

/** Açıklanmamış kural: 2026'nın değeriyle, `pending` işaretli (hesap sürer, panel uyarır) */
function pending<T>(r: Rule<T>, expected: string): Rule<T> {
  return { ...r, appliesFrom: D, confidence: "belirsiz", pending: { fallbackYear: 2026, expected } };
}

/** Kuruşa yuvarlama, yarım yukarı (rules.ts r2 ile aynı; döngüsel içe aktarım olmasın) */
const r2 = (x: number) => Math.round(x * 100 + 1e-6 * Math.sign(x)) / 100;

function incomeTax(base: number, brackets: readonly Bracket[]): number {
  let tax = 0;
  let lo = 0;
  for (const b of brackets) {
    if (base <= lo) break;
    const hi = b.upTo ?? Number.POSITIVE_INFINITY;
    tax += (Math.min(base, hi) - lo) * b.rate;
    lo = hi;
  }
  return Math.round(tax * 1e6) / 1e6;
}

/** Asgari ücret gelir vergisi istisnası ay ay (GVK 23/18; payroll.ts minWageExemption'ın aynısı, test eşitliği denetler) */
function exemptionByMonth(minGross: number, isci: number, issizlik: number, brackets: readonly Bracket[]): number[] {
  const base = r2(minGross - r2(minGross * isci) - r2(minGross * issizlik));
  return Array.from({ length: 12 }, (_, i) => r2(incomeTax(base * (i + 1), brackets) - incomeTax(base * i, brackets)));
}

function build(a: typeof ACIKLANAN_2027): PayrollYearRules {
  const u = RULES_2026.ucret;
  const g = RULES_2026.sgk;
  const isciOran = continues(g.isciOran, [S.sgkOranlar, S.sgkKanun]);
  const isciIssizlik = continues(g.isciIssizlik, [S.sgkOranlar]);
  const asgariBrut: Rule<number> =
    a.asgariBrut !== null
      ? { ...u.asgariBrut, value: a.asgariBrut, appliesFrom: D, basis: "Asgari Ücret Tespit Komisyonu kararı (2027)", note: undefined }
      : pending(u.asgariBrut, "Asgari Ücret Tespit Komisyonu kararı, Aralık 2026 sonu");
  const tarife: Rule<readonly Bracket[]> =
    a.tarife !== null
      ? { ...u.tarife, value: a.tarife, appliesFrom: D, basis: "GVK m.103; 2027 Gelir Vergisi Genel Tebliği", note: undefined }
      : pending(u.tarife, "Gelir Vergisi Genel Tebliği, Aralık 2026 sonu (yeniden değerleme oranı %27,83)");
  if (a.tarife === null) tarife.sources = [...u.tarife.sources, S.ydo2027];
  const known = a.asgariBrut !== null && a.tarife !== null;
  const asgariIstisna: Rule<readonly number[]> = known
    ? { ...u.asgariIstisna, appliesFrom: D, value: exemptionByMonth(asgariBrut.value, isciOran.value, isciIssizlik.value, tarife.value) }
    : pending(u.asgariIstisna, "asgari ücret ve gelir vergisi tarifesi açıklanınca türer");
  const pek: Rule<{ alt: number; ust: number }> =
    a.asgariBrut !== null
      ? { ...g.pek, appliesFrom: D, value: { alt: a.asgariBrut, ust: r2(a.asgariBrut * PEK_UST_KAT) }, sources: [S.sgkKanun, S.pwc7566] }
      : pending(g.pek, "asgari ücret açıklanınca türer (alt sınır asgari ücret, üst sınır 9 katı)");
  const asgariUcretDestegi: Rule<number> =
    a.asgariUcretDestegi !== null
      ? { ...g.asgariUcretDestegi, value: a.asgariUcretDestegi, appliesFrom: D, confidence: "kesin" }
      : pending(g.asgariUcretDestegi, "2027 için kanun ya da karar (5510 geç. m.112 2026 içindi)");
  return {
    year: 2027,
    ucret: {
      asgariBrut,
      tarife,
      damgaOrani: continues(u.damgaOrani, [S.dvk], "Oran kanunda (binde 7,59); asgari ücrete isabet eden kısmın istisnası asgari ücretle değişir."),
      asgariIstisna,
    },
    sgk: {
      pek,
      isciOran,
      isciIssizlik,
      isverenOran: continues(
        g.isverenOran,
        [S.sgkOranlar, S.turmob7566, S.sgkKanun],
        "%21,75 − imalat dışı işyerinde 2 puan Hazine indirimi (5510 m.81/1-ı, 7566 s. K.). 2 puanlık indirimin bitiş tarihi yok; 31.12.2026 sonu ve Cumhurbaşkanının 2027'ye uzatma yetkisi yalnız imalattaki 5 puan için. İndirim primler süresinde ödenir ve vadesi geçmiş borç yoksa uygulanır.",
      ),
      isverenIssizlik: continues(g.isverenIssizlik, [S.sgkOranlar]),
      asgariUcretDestegi,
    },
    stopaj: {
      kira: continues(RULES_2026.stopaj.kira, [S.gvk], "Brüt kira üzerinden (BKK 2009/14592; 30 Kasım 2026'ya kadar değişiklik yok). Konut kirası ve şirkete ödenen kira kesintisizdir."),
      serbestMeslek: continues(RULES_2026.stopaj.serbestMeslek, [S.gibSerbest, S.gvk]),
      internetReklam: { ...RULES_2026.stopaj.internetReklam, appliesFrom: D, sources: [S.cbk476] },
    },
  };
}

export const RULES_2027: PayrollYearRules = build(ACIKLANAN_2027);
/** Testler: açıklanmış değerlerle kurulan tablo (girişin tek yerden yapıldığını kanıtlar) */
export const rules2027With = build;
