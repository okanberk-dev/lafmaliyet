import { carryCheck, carryDiffText, CASH_TOLERANCE, changesText, computeCash, diffKind, diffText, lastRevision, stampTR, type CashReportFields, type CashRevisionRow } from "@/lib/cash-report";
import { cashOutNoteText } from "./cash-outs";
import { handedToText } from "./teslim";
import { yazarDilinde } from "./asilpos/otomatik-not";
import { anaParaBicimi } from "@/lib/para";
import { kayitliKategori } from "./harcama-kayit-metin";
import { kurus } from "./money";
import { dilYereli, type Dil } from "./dil";
import { bicim } from "@/lib/dil/bicim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Yöneticinin Kasa gün görünümündeki "ladmin" bölümü (saf; docs/arsiv/MODPOS-API.md › Nerede görünür; tests/modpos-kasa.test.ts):
 * panelde yazılan kasa raporunun ayrıntısı, ModPOS bölümünün yanında aynı düzenle okunsun diye. Yalnız raporun
 * kendisinden okur (föyü bilmez); ModPOS bölümü aynı satır türlerini kullanır (src/lib/cash-modpos.ts).
 */

export type DayTone = "warn" | "good";

/** Bölümün üstündeki karo: ad, değer, altında soluk ayrıntı */
export interface DayFact {
  label: string;
  value: string;
  sub?: string | null;
  tone?: DayTone | null;
}

/** Listenin satırı: solda ad (altında ayrıntı), sağda değer; `strong` ara toplam, `wrap` değer metindir (kişi adı: kırılır) */
export interface DayLine {
  label: string;
  value: string;
  sub?: string | null;
  tone?: DayTone | null;
  strong?: boolean;
  wrap?: boolean;
}

/** Bölümün okuduğu rapor alanları (kayıtlı raporun yöneticideki DTO'su) */
export type LadminReport = CashReportFields & {
  revision: number;
  cashDiff: number;
  submittedByName: string;
  /** "Neye çıktı" notu AsilPOS'un yazdığı (CashReportDTO) */
  cashOutNoteAuto?: true;
  countedByName: string | null;
  createdAt: string;
  updatedAt: string;
  emailStatus: "sent" | "failed" | "off" | null;
  emailedAt: string | null;
};

/** Günün kasadan çıkan satırı (cash_outs; yöneticinin görünümü) */
export interface LadminCashOut {
  kind: "harcama" | "teslim";
  amount: number;
  store: string | null;
  description: string | null;
  categoryName: string | null;
  createdByName: string | null;
}

const share = (v: number, total: number, dil: Dil = "tr") => {
  const { pct } = ortakBicim(dil);
  return (total > 0.004 && Math.abs(v) >= 0.01 ? pct(v / total, 0) : null);
};

/** Ödeme satırları (tutar ve ciroya göre payı); boş kanal yazılmaz, nakit ve kart her zaman */
export function paymentLines(p: { cash: number; card: number; mealCard: number; online: number; other: number }, total: number, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const rows: [string, number, boolean][] = [
    [soz.cashLadmin.nakit, p.cash, true],
    [soz.cashLadmin.krediBankaKarti, p.card, true],
    [soz.cashLadmin.yemekKarti, p.mealCard, false],
    ["Online", p.online, false],
    [soz.cashLadmin.diger, p.other, false],
  ];
  return rows.filter(([, v, always]) => always || Math.abs(v) >= 0.01).map(([label, v]) => ({ label, value: money(v), sub: share(v, total, dil) }));
}

/**
 * "Ödemelerin toplamı" satırı: toplamla tutuyorsa `words.same` ("Z toplamıyla aynı"), tutmuyorsa farkı turuncu
 * (`words.from`: "Z toplamından 120 ₺ eksik")
 */
export function paymentsTotalLine(paymentsTotal: number, total: number, words: { same: string; from: string }, tolerance = 0.01, dil: Dil = "tr"): DayLine {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const gap = kurus(paymentsTotal - total);
  const even = Math.abs(gap) < tolerance;
  return {
    label: soz.cashLadmin.odemelerinToplami,
    value: money(paymentsTotal),
    sub: even ? words.same : `${words.from} ${money(Math.abs(gap))} ${gap > 0 ? soz.cashLadmin.fazla : soz.cashLadmin.eksik}`,
    tone: even ? null : "warn",
    strong: true,
  };
}

/** Ortalama: toplam / adet (adet yoksa ya da 0'sa null) */
export function perUnit(total: number, count: number | null, dil: Dil = "tr"): string | null {
  const { money } = bicim(dil);
  return count && count > 0 ? money(kurus(total / count)) : null;
}

/** Üstteki karolar: Z toplamı, fiş sayısı (ortalamasıyla), ödenmez / ikram, indirim, kasa farkı, ertesi güne devreden */
export function ladminFacts(r: LadminReport, dil: Dil = "tr"): DayFact[] {
  const soz = kasaRaporuMetin(dil);
  const { money, num } = bicim(dil);
  const c = computeCash(r);
  const avg = perUnit(r.zTotal, r.receipts, dil);
  const kind = diffKind(r.cashDiff);
  return [
    { label: soz.cashLadmin.toplamSatisZ, value: money(r.zTotal), sub: r.zNo ? soz.cashLadmin.zNo(r.zNo) : soz.cashLadmin.zNoYazilmadi },
    { label: soz.cashLadmin.fisSayisi, value: r.receipts !== null ? num(r.receipts) : "–", sub: avg ? soz.cashLadmin.ortalamaFis(avg) : null },
    // Ödenmez Z toplamının içindeyse ayın cirosuna girmeyen tutar burada söylenir (docs/KASA-RAPORU.md › Ciro ve ödenmez)
    {
      label: soz.cashLadmin.odenmezIkram,
      value: r.offRevenue !== null ? money(r.offRevenue) : "–",
      sub: r.offRevenue === null ? soz.cashLadmin.girilmedi : c.offInZTotal ? soz.cashLadmin.ciroyaGirmezCiro(money(c.revenue)) : soz.cashLadmin.ciroyaGirmez,
    },
    { label: soz.cashLadmin.indirim, value: r.discounts !== null && r.discounts !== undefined ? money(r.discounts) : "–", sub: r.discounts !== null && r.discounts !== undefined ? null : soz.cashLadmin.girilmedi },
    { label: soz.cashLadmin.kasaFarki, value: diffText(r.cashDiff, anaParaBicimi(dil), dil), sub: soz.cashLadmin.sayilanOlmasiGereken, tone: kind === "even" ? "good" : "warn" },
    { label: soz.cashLadmin.ertesiGuneDevreden, value: money(c.carryOver), sub: r.handedOver ? soz.cashLadmin.sayimdanSonraTeslim(money(r.handedOver)) : null },
  ];
}

/** Ödeme satırları ve toplamı (Z'ye göre pay) */
export function ladminPayments(r: LadminReport, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const c = computeCash(r);
  // Paylar ve toplam ciroya göre: ödenmez / ikram ödeme türü değil, Z toplamının içindeyse cirodan çıkar
  const words = c.offInZTotal ? { same: soz.cashLadmin.ciroylaAyni, from: soz.cashLadmin.cirodan } : { same: soz.cashLadmin.zToplamiylaAyni, from: soz.cashLadmin.zToplamindan };
  // Formun, dökümün ve e-postanın kuralı: 1 ₺'tan küçük fark (bozuk para) tutuyor sayılır
  return [...paymentLines(r, c.revenue, dil), paymentsTotalLine(c.paymentsTotal, c.revenue, words, CASH_TOLERANCE, dil)];
}

/**
 * Nakit kasanın hesabı: açılış (dünkü devirle tutuyor mu) + nakit satış + gün içinde giren − kasadan çıkan = olması
 * gereken; sayılan, fark, teslim ve devreden; ertesi günün açılışı bu devirle tutuyor mu
 */
export function ladminCash(r: LadminReport, prev: { date: string; amount: number } | null, next: { date: string; openingCash: number } | null, dil: Dil = "tr", outs: readonly LadminCashOut[] = []): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const c = computeCash(r);
  const carry = carryCheck(r.date, r.openingCash, prev);
  const after = next ? carryCheck(next.date, next.openingCash, { date: r.date, amount: c.carryOver }) : null;
  const lines: DayLine[] = [
    {
      label: soz.cashLadmin.acilisDevir,
      value: money(r.openingCash),
      sub: carry ? soz.cashLadmin.oncekiRaporunDevriAcilis(money(carry.carry), carryDiffText(carry, anaParaBicimi(dil), dil)) : prev ? soz.cashLadmin.oncekiRaporunDevriyleAyni : null,
      tone: carry ? "warn" : null,
    },
    { label: soz.cashLadmin.nakitSatis, value: money(r.cash) },
    { label: soz.cashLadmin.gunIcindeGiren, value: money(r.cashIn ?? 0), sub: soz.cashLadmin.bozukParaNakitTahsilat },
    { label: soz.cashLadmin.kasadanCikan, value: money(r.cashOut), sub: r.cashOutNote && cashOutNoteText(r.cashOutNote, dil, { otomatik: r.cashOutNoteAuto, lines: outs }) },
    { label: soz.cashLadmin.olmasiGereken, value: money(c.expectedCash), strong: true },
    { label: soz.cashLadmin.sayilan, value: money(r.countedCash), sub: soz.cashLadmin.sayan(yazarDilinde(r.countedByName ?? r.submittedByName, dil)) },
    { label: soz.cashLadmin.fark, value: diffText(c.cashDiff, anaParaBicimi(dil), dil), tone: c.kind === "even" ? "good" : "warn", strong: true },
  ];
  if (r.handedOver) lines.push({ label: soz.cashLadmin.sayimdanSonraTeslim2, value: money(r.handedOver) });
  lines.push({
    label: soz.cashLadmin.ertesiGuneDevreden,
    value: money(c.carryOver),
    sub: after ? soz.cashLadmin.ertesiRaporunAcilisi(money(after.opening), carryDiffText(after, anaParaBicimi(dil), dil)) : next ? soz.cashLadmin.ertesiRaporunAcilisiylaAyni : null,
    tone: after ? "warn" : null,
  });
  return lines;
}

/** Kartın kanıtı: Z'nin kartı, banka POS gün sonu, yazarkasanın kartı ve kart farkı */
export function ladminCard(r: LadminReport, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  const c = computeCash(r);
  const lines: DayLine[] = [{ label: soz.cashLadmin.kartZRaporu, value: money(r.card) }];
  lines.push({ label: soz.cashLadmin.bankaPosGunSonu, value: r.bankPos !== null ? money(r.bankPos) : "–", sub: r.bankPos !== null ? null : soz.cashLadmin.girilmedi });
  if (r.okcCard !== null && r.okcCard !== undefined) lines.push({ label: soz.cashLadmin.yazarkasaKarti, value: money(r.okcCard) });
  if (c.cardDiff !== null) {
    const off = Math.abs(c.cardDiff) >= 1;
    lines.push({
      label: soz.cashLadmin.kartFarki,
      value: off ? `${money(Math.abs(c.cardDiff))} ${c.cardDiff > 0 ? soz.cashLadmin.fazla : soz.cashLadmin.eksik}` : soz.cashLadmin.tutuyor,
      sub: c.cardSource === "okc" ? soz.cashLadmin.yazarkasaKartiZKarti : soz.cashLadmin.bankaPosZKarti,
      tone: off ? "warn" : "good",
      strong: true,
    });
  }
  return lines;
}

/** Yazarkasanın (banka POS) mali Z'si; bölüm girilmediyse boş */
export function ladminOkc(r: LadminReport, dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money, num } = bicim(dil);
  if (!r.okcZNo && r.okcTotal == null && r.okcReceipts == null) return [];
  const m = (label: string, v: number | null | undefined): DayLine | null => (v === null || v === undefined ? null : { label, value: money(v) });
  return [
    { label: soz.cashLadmin.yazarkasaZNo, value: r.okcZNo ?? "–", sub: r.okcReceipts != null ? soz.cashLadmin.fis(num(r.okcReceipts)) : null },
    m(soz.cashLadmin.toplam, r.okcTotal),
    m(soz.cashLadmin.kdv, r.okcVatTotal),
    m(soz.cashLadmin.nakit, r.okcCash),
    m(soz.cashLadmin.kart, r.okcCard),
    m(soz.cashLadmin.yemekKarti, r.okcMealCard),
    m(soz.cashLadmin.diger, r.okcOther),
  ].filter((l): l is DayLine => l !== null);
}

/** Günün kasadan çıkan satırları (tutar, kategori, yeri, giren) ve toplamı; satır yoksa boş */
export function ladminOuts(outs: readonly LadminCashOut[], dil: Dil = "tr"): DayLine[] {
  const soz = kasaRaporuMetin(dil);
  const { money } = bicim(dil);
  if (!outs.length) return [];
  // Teslimin "Banka"sı okuyanın dilinde; harcamanın yeri yazıldığı gibi
  const yer = (o: LadminCashOut) => (o.kind === "teslim" && o.store ? handedToText(o.store, dil) : o.store);
  const kategori = (o: LadminCashOut) => o.categoryName && kayitliKategori(o.categoryName, dil);
  const lines: DayLine[] = outs.map((o) => ({
    label: o.description || yer(o) || kategori(o) || (o.kind === "teslim" ? soz.cashLadmin.teslim2 : soz.cashLadmin.harcama),
    value: money(o.amount),
    sub: [o.kind === "teslim" ? soz.cashLadmin.teslim3 : (kategori(o) ?? soz.cashLadmin.kategorisiz), o.description && o.store ? yer(o) : null, o.createdByName].filter(Boolean).join(" · ") || null,
  }));
  lines.push({ label: soz.cashLadmin.toplamSatir(outs.length), value: money(kurus(outs.reduce((a, o) => a + o.amount, 0))), strong: true });
  return lines;
}

const EMAIL_TEXT = (soz: typeof kasaRaporuMetin.tr) => ({ sent: soz.cashLadmin.ePostaGonderildi, failed: soz.cashLadmin.ePostaGonderilemedi, off: soz.cashLadmin.ePostaKapali } as const);

/**
 * Raporun künyesi (bölümün altında): kasayı sayan (gönderenden farklıysa), sürüm (son değişiklik ve değişen alanlar),
 * fotoğraf sayısı ve e-postanın durumu. Gönderen ve anı başlık satırındadır (ladminHeadline)
 */
export function ladminMeta(r: LadminReport, o: { photos: number; revisions: CashRevisionRow[] }, dil: Dil = "tr"): string[] {
  const soz = kasaRaporuMetin(dil);
  const lines: string[] = [];
  if (r.countedByName && r.countedByName !== r.submittedByName) lines.push(soz.cashLadmin.kasayiSayan(yazarDilinde(r.countedByName, dil)));
  if (r.revision > 1) {
    const last = lastRevision(r, o.revisions, anaParaBicimi(dil), dil);
    lines.push(soz.cashLadmin.surumSonDegisiklik(r.revision, stampTR(r.updatedAt, dil), last?.changes.length ? `: ${changesText(last.changes, dil)}` : ""));
  }
  const extras = [o.photos ? soz.cashLadmin.fotograf(o.photos) : soz.cashLadmin.fotografYok, r.emailStatus ? `${EMAIL_TEXT(soz)[r.emailStatus]}${r.emailStatus === "sent" && r.emailedAt ? ` (${stampTR(r.emailedAt, dil)})` : ""}` : null].filter(Boolean);
  lines.push(extras.join(" · ").replace(/^./, (ch) => ch.toLocaleUpperCase(dilYereli(dil))));
  return lines;
}

/** Kartın başlık satırı: "Z 0312 · Gönderen Ayşe · 2 Kasım 00:41" (sürüm 1'den büyükse eklenir) */
export function ladminHeadline(r: Pick<LadminReport, "zNo" | "submittedByName" | "createdAt" | "revision">, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  return [r.zNo ? `Z ${r.zNo}` : null, soz.cashLadmin.gonderen(yazarDilinde(r.submittedByName, dil)), stampTR(r.createdAt, dil), r.revision > 1 ? soz.cashLadmin.surum(r.revision) : null].filter(Boolean).join(" · ");
}
