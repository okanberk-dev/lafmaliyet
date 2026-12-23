
import type { ModposZ } from "./z";
import { kurus, toKurus } from "../money";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { kasaRaporuMetin } from "@/lib/kasa-raporu-metin";

/**
 * Kasa raporu ile ModPOS kasa föyü (saf; yöneticinin Kasa görünümü, zil ve Bugün aynı kuralı okur;
 * tests/modpos-foy.test.ts). Yalnız ModPOS günlerinde çağrılır (AsilPOS geçiş gününden önce ya da geçiş günü boşken).
 *
 * - **Farklı yazılan** (uyarı): Z alanları (Z no, fiş sayısı, toplam satış, nakit, kart, yemek kartı, online, diğer,
 *   ödenmez / ikram) ve sayılan nakit. Personel bunları ModPOS'un Z raporundan yazar; föy aynı Z'nin rakamıdır,
 *   1 kuruştan büyük fark yanlış yazım ya da kapanıştan sonraki bir düzeltmedir. Raporda boş bırakılan isteğe bağlı
 *   alan (Z no, fiş sayısı, ödenmez) farklı sayılmaz. Sayılan nakit yalnız ModPOS'ta Z raporuna dayanan sayım varsa.
 * - **Açılış ModPOS'ta yok** (sahibin kararı, 4 Kasım 2026): kafede ModPOS'a başlangıç nakdi girilmez, açılış önceki
 *   günün devridir (panel onu raporun kendi denetimiyle karşılaştırır: "Açılış ≠ devir"). Açılış ModPOS'la
 *   karşılaştırılmaz; ModPOS'un beklenen nakdi ve kasa farkı tabloda raporun açılışı eklenerek gösterilir
 *   (modposOpening).
 * - **ModPOS'ta girilmemiş sayım** (bilgi, uyarı değil): sayım girilmeden Z'si alınan günde ModPOS sayılanı 0 gönderir;
 *   0 yalnız ModPOS'un beklenen nakdi de 0'sa gerçek sayımdır ve karşılaştırılır (modposNotEntered).
 * - **Bilgi** (uyarı değil): gün içinde çıkan ↔ ModPOS'un gideri, gün içinde giren ↔ nakit cari tahsilat, olması
 *   gereken nakit ve kasa farkı. Kasadan çıkanların kaynağı paneldir (teslim de oradadır; ModPOS'ta yalnız gider),
 *   ikisinin farklı olması olağan olabilir.
 */

/** Karşılaştırılan rapor alanları (CashReportFields'ın alt kümesi; kayıtlı rapor ya da DTO) */
export interface ModposSavedFields {
  zNo: string | null;
  receipts: number | null;
  zTotal: number;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  offRevenue: number | null;
  openingCash: number;
  cashIn?: number | null;
  cashOut: number;
  countedCash: number;
}

export type ModposDiffField = "zNo" | "receipts" | "zTotal" | "cash" | "card" | "mealCard" | "online" | "other" | "offRevenue" | "openingCash" | "countedCash";

export interface ModposDiff {
  field: ModposDiffField;
  label: string;
  saved: number | string;
  modpos: number | string;
}

const LABELS = (soz: typeof kasaRaporuMetin.tr): Record<ModposDiffField, string> => ({
  zNo: "Z no",
  receipts: soz.compare.fisSayisi,
  zTotal: soz.compare.toplamSatis,
  cash: soz.compare.nakit,
  card: soz.compare.kart,
  mealCard: soz.compare.yemekKarti,
  online: "Online",
  other: soz.compare.diger,
  offRevenue: soz.compare.odenmezIkram,
  openingCash: soz.compare.acilis,
  countedCash: soz.compare.sayilanNakit,
});

const sameMoney = (a: number, b: number) => Math.abs(toKurus(a) - toKurus(b)) <= 1;
/** Z no baştaki sıfırlar olmadan karşılaştırılır ("0312" = "312") */
const zKey = (v: string) => v.trim().replace(/^0+(?=\d)/, "");

/** ModPOS'ta girilmediği için karşılaştırılmayan alan: beklenen nakit 0 değilken 0 gelen sayım */
export function modposNotEntered(z: ModposZ): Set<"countedCash"> {
  const out = new Set<"countedCash">();
  if (z.countedCash !== null && toKurus(z.countedCash) === 0 && !(z.expectedCash !== null && toKurus(z.expectedCash) === 0)) out.add("countedCash");
  return out;
}

/** Açılış ModPOS'ta tutulmaz: karşılaştırma tablosunun açılış satırındaki not */
export const modposNoOpening = (dil: Dil = "tr") => kasaRaporuMetin(dil).compare.eskiKasadaYokOnceki;
export const MODPOS_NO_OPENING = modposNoOpening();

/**
 * ModPOS'un hesabındaki açılış: kafede başlangıç nakdi ModPOS'a girilmez (0); öyleyse beklenen nakit ve kasa farkı
 * raporun açılışıyla tamamlanır (ModPOS'ta yazılıysa o)
 */
export function modposOpening(z: ModposZ, reportOpening: number | null | undefined): number {
  return toKurus(z.openingCash) === 0 ? (reportOpening ?? 0) : z.openingCash;
}

/** "ModPOS'ta girilmedi" (karşılaştırma tablosunun fark hücresi) */
export const modposNotEnteredText = (dil: Dil = "tr") => kasaRaporuMetin(dil).compare.eskiKasadaGirilmedi;
export const MODPOS_NOT_ENTERED = modposNotEnteredText();

/** Raporda farklı yazılan alanlar (yoksa boş) */
export function modposDiffs(saved: ModposSavedFields, z: ModposZ, dil: Dil = "tr"): ModposDiff[] {
  const soz = kasaRaporuMetin(dil);
  const out: ModposDiff[] = [];
  const skip = modposNotEntered(z);
  const push = (field: ModposDiffField, s: number | string, m: number | string) => out.push({ field, label: LABELS(soz)[field], saved: s, modpos: m });
  if (saved.zNo && z.zNo && zKey(saved.zNo) !== zKey(z.zNo)) push("zNo", saved.zNo, z.zNo);
  // Kasasız (föysüz) günde Z no ve fiş sayısı ModPOS'ta yok; tutarlar yine karşılaştırılır
  if (saved.receipts !== null && saved.receipts !== undefined && !z.foysuz && saved.receipts !== z.receipts) push("receipts", saved.receipts, z.receipts);
  for (const f of ["zTotal", "cash", "card", "mealCard", "online", "other"] as const) if (!sameMoney(saved[f], z[f])) push(f, saved[f], z[f]);
  if (saved.offRevenue !== null && saved.offRevenue !== undefined && !sameMoney(saved.offRevenue, z.offRevenue)) push("offRevenue", saved.offRevenue, z.offRevenue);
  if (z.countedCash !== null && !skip.has("countedCash") && !sameMoney(saved.countedCash, z.countedCash)) push("countedCash", saved.countedCash, z.countedCash);
  return out;
}

const shown = (d: ModposDiff, v: number | string, dil: Dil = "tr") => {
  const { money } = bicim(dil);
  return (d.field === "zNo" || d.field === "receipts" ? String(v) : money(Number(v)));
};

/** "Nakit 8.190 ₺ (ModPOS föyünde 8.210 ₺)" */
export function modposDiffText(d: ModposDiff, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  return soz.compare.eskiKasaKaydinda(d.label, shown(d, d.saved, dil), shown(d, d.modpos, dil));
}

/** "ModPOS API'den farklı: Nakit 8.190 ₺ (ModPOS API'de 8.210 ₺); …" */
export function modposDiffsLine(diffs: readonly ModposDiff[], dil: Dil = "tr"): string | null {
  const soz = kasaRaporuMetin(dil);
  return diffs.length ? soz.compare.eskiKasaKaydindanFarkli(diffs.map((d) => modposDiffText(d, dil)).join("; ")) : null;
}

export type CompareTone = "same" | "diff" | "info" | "none";

/** Karşılaştırma tablosunun satırı: rapor ve föy yan yana */
export interface ModposCompareRow {
  key: string;
  label: string;
  /** Raporda (rapor yoksa null) */
  report: number | string | null;
  modpos: number | string | null;
  /** Föy − rapor (tutarlarda; yoksa null) */
  diff: number | null;
  tone: CompareTone;
  /** Tutar mı (para biçimi) yoksa sayı / metin mi */
  money: boolean;
  /** Fark yerine yazılan not (ModPOS'ta girilmemiş alan: MODPOS_NOT_ENTERED) */
  note?: string;
}

/**
 * Yöneticinin gün görünümündeki tablo: önce Z alanları, sonra kasa. Rapor yoksa yalnız föyün sütunu dolu (tone "none").
 * `expected`: raporun olması gereken nakdi (computeCash), varsa
 */
export function modposCompare(saved: (ModposSavedFields & { expectedCash?: number | null; cashDiff?: number | null }) | null, z: ModposZ, dil: Dil = "tr"): ModposCompareRow[] {
  const soz = kasaRaporuMetin(dil);
  const diffs = saved ? new Set(modposDiffs(saved, z, dil).map((d) => d.field)) : new Set<string>();
  const notEntered: ReadonlySet<string> = modposNotEntered(z);
  const rows: ModposCompareRow[] = [];
  const row = (key: string, label: string, report: number | string | null, modpos: number | string | null, isMoney: boolean, kind: "check" | "info") => {
    const diff = isMoney && typeof report === "number" && typeof modpos === "number" ? kurus(modpos - report) : null;
    // ModPOS'ta girilmemiş alan: rapor da 0 değilse fark değil not (bilgi)
    const missing = notEntered.has(key) && diff !== null && Math.abs(diff) >= 0.01;
    const tone: CompareTone =
      !saved || report === null || modpos === null ? "none" : missing ? "info" : kind === "check" ? (diffs.has(key) ? "diff" : "same") : diff !== null && Math.abs(diff) >= 0.01 ? "info" : "same";
    rows.push({ key, label, report, modpos, diff: diff === 0 ? 0 : diff, tone, money: isMoney, ...(missing && saved ? { note: modposNotEnteredText(dil) } : {}) });
  };
  row("zNo", "Z no", saved?.zNo ?? null, z.zNo, false, "check");
  row("receipts", soz.compare.fisAdisyonSayisi, saved?.receipts ?? null, z.foysuz ? null : z.receipts, false, "check");
  row("zTotal", soz.compare.toplamSatisCiro, saved?.zTotal ?? null, z.zTotal, true, "check");
  row("cash", soz.compare.nakit, saved?.cash ?? null, z.cash, true, "check");
  row("card", soz.compare.krediBankaKarti, saved?.card ?? null, z.card, true, "check");
  row("mealCard", soz.compare.yemekKarti, saved?.mealCard ?? null, z.mealCard, true, "check");
  row("online", "Online", saved?.online ?? null, z.online, true, "check");
  row("other", soz.compare.diger, saved?.other ?? null, z.other, true, "check");
  row("offRevenue", soz.compare.odenmezIkramCiroDisi, saved?.offRevenue ?? null, z.offRevenue, true, "check");
  if (!z.foysuz) {
    // Açılış ModPOS'ta tutulmaz (önceki günün devri): karşılaştırılmaz; ModPOS'ta yazılmışsa yalnız bilgi
    const noOpening = toKurus(z.openingCash) === 0;
    if (noOpening) rows.push({ key: "openingCash", label: soz.compare.acilis, report: saved?.openingCash ?? null, modpos: null, diff: null, tone: "none", money: true, ...(saved ? { note: modposNoOpening(dil) } : {}) });
    else row("openingCash", soz.compare.acilis, saved?.openingCash ?? null, z.openingCash, true, "info");
    row("cashOut", soz.compare.gunIcindeCikanEski, saved?.cashOut ?? null, z.cashOut, true, "info");
    row("cashIn", soz.compare.gunIcindeGirenNakit, saved ? (saved.cashIn ?? 0) : null, z.cashIn, true, "info");
    // ModPOS'un beklenen nakdi ve kasa farkı açılışsızdır: raporun açılışı eklenir (modposOpening)
    const add = noOpening ? (saved?.openingCash ?? 0) : 0;
    const expected = z.expectedCash !== null ? kurus(z.expectedCash + add) : null;
    row("expectedCash", noOpening && add ? soz.compare.olmasiGerekenNakitEski : soz.compare.olmasiGerekenNakit, saved?.expectedCash ?? null, expected, true, "info");
    row("countedCash", soz.compare.sayilanNakit, saved?.countedCash ?? null, z.countedCash, true, "check");
    const counted = z.countedCash !== null && !notEntered.has("countedCash");
    const modposDiff = counted && expected !== null ? kurus(z.countedCash! - expected) : z.cashDiff;
    row("cashDiff", soz.compare.kasaFarki, saved?.cashDiff ?? null, noOpening && add ? (counted && expected !== null ? modposDiff : null) : z.cashDiff, true, "info");
  }
  return rows;
}
