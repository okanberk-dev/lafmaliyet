import type { ParaBicimi } from "@/lib/format";
import { fieldText, sameValue, type PrefillField } from "@/lib/photo-read/kasa";

import type { AsilposDay } from "./prefill";
import { kurus, toKurus } from "../money";
import type { Dil } from "@/lib/dil";
import { asilposKasaMetin } from "./kasa-metin";

/*
 * Gönderilmiş kasa raporu ile AsilPOS'un gün sonu (saf; denetim E-09, docs/ASILPOS.md › Kasa raporu): kayıtlı görünüm,
 * e-posta, WhatsApp, geç rapor ve onay kartı "AsilPOS'tan farklı yazılan"ı buradan alır. Yalnız AsilPOS günlerinde
 * çağrılır (geçiş günü seçili ve gün ondan önce değil; src/lib/asilpos/switch.ts). cash-report.ts de içe aktarır: bu
 * dosya cash-report.ts'i içe aktarmaz (döngü olmasın).
 */


/** Kayıtlı raporun AsilPOS'tan farklı yazılan alanı (denetim E-09): "Sayılan nakit 9.350 ₺ (AsilPOS'ta 9.000 ₺)" */
export interface AsilposDiff {
  /** Formun alanı; `carry` teslim sayımdan sonra yazıldığında devir (sayılan − teslim) */
  field: PrefillField | "carry" | "outflow";
  label: string;
  saved: number | string;
  asilpos: number | string;
}

/** Kayıtlı raporun karşılaştırılan alanları (CashReportFields'ın alt kümesi) */
export interface AsilposSavedFields {
  zNo: string | null;
  receipts: number | null;
  zTotal: number;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  offRevenue: number | null;
  discounts?: number | null;
  openingCash: number;
  cashIn?: number | null;
  cashOut: number;
  countedCash: number;
  handedOver: number;
}

const DIFF_LABELS = (m: typeof asilposKasaMetin.tr): Record<string, string> => ({
  zNo: "Z no",
  receipts: m.diffs.fisSayisi,
  zTotal: m.diffs.toplamSatis,
  cash: m.diffs.nakit,
  card: m.diffs.kart,
  mealCard: m.diffs.yemekKarti,
  online: "Online",
  other: m.diffs.diger,
  offRevenue: m.diffs.odenmezIkram,
  discounts: m.diffs.indirim,
  openingCash: m.diffs.acilis,
  cashIn: m.diffs.gunIcindeGiren,
  cashOut: m.diffs.gunIcindeCikan,
  countedCash: m.diffs.sayilanNakit,
  outflow: m.diffs.gunIcindeCikanTeslim,
  carry: m.diffs.ertesiGuneDevirSayilan,
});

/**
 * Gönderilmiş rapor ile AsilPOS'un gün sonu (denetim E-09; yalnız AsilPOS günlerinde çağrılır): personelin yazdığı ve
 * AsilPOS'tan farklı alanlar. Z alanları, açılış ve gün içinde giren alan alan; boş bırakılan isteğe bağlı alan (Z no,
 * fiş sayısı, ödenmez, indirim) farklı sayılmaz. Kasa: AsilPOS'ta teslim sayımdan önce çıkar (Gün içinde çıkan =
 * harcama + teslim, Teslim edilen 0); personel teslimi sayımdan sonra yazdıysa (Teslim edilen > 0) aynı para iki ayrı
 * biçimde yazılmıştır: o zaman çıkan + teslim AsilPOS'un harcama + teslimiyle, devir (sayılan − teslim) AsilPOS'un
 * sayımıyla karşılaştırılır. AsilPOS'ta sayım yoksa sayılan karşılaştırılmaz. Tutarlar 1 kuruş hassasiyetle.
 */
export function asilposDiffs(saved: AsilposSavedFields, day: Pick<AsilposDay, "prefill" | "till">, dil: Dil = "tr"): AsilposDiff[] {
  const m = asilposKasaMetin(dil);
  const out: AsilposDiff[] = [];
  const v = day.prefill.values;
  const push = (field: AsilposDiff["field"], s: number | string, l: number | string) => out.push({ field, label: DIFF_LABELS(m)[field], saved: s, asilpos: l });
  const cmp = (field: PrefillField, s: number | string | null | undefined) => {
    const l = v[field]?.value;
    if (l === undefined || s === null || s === undefined) return;
    if (!sameValue(field, fieldText(field, s), l)) push(field, s, l);
  };
  for (const f of ["zNo", "receipts", "zTotal", "cash", "card", "mealCard", "online", "other", "offRevenue", "discounts", "openingCash"] as const) cmp(f, saved[f]);
  cmp("cashIn", saved.cashIn ?? 0);
  // Önceki gün nakit iadesi (KP-17a; mağaza kasası) de gün içinde çıkandadır (asilposPrefill); kafede yok
  const asilposOut = kurus(day.till.spent + day.till.handed + (day.till.iade ?? 0));
  const counted = v.countedCash?.value;
  const same = (a: number, b: number) => Math.abs(toKurus(a) - toKurus(b)) <= 1;
  if (saved.handedOver > 0) {
    const outflow = kurus(saved.cashOut + saved.handedOver);
    if (!same(outflow, asilposOut)) push("outflow", outflow, asilposOut);
    const carry = kurus(saved.countedCash - saved.handedOver);
    if (counted !== undefined && !same(carry, Number(counted))) push("carry", carry, Number(counted));
  } else {
    if (!same(saved.cashOut, asilposOut)) push("cashOut", saved.cashOut, asilposOut);
    if (counted !== undefined && !same(saved.countedCash, Number(counted))) push("countedCash", saved.countedCash, Number(counted));
  }
  return out;
}

const diffShown = (d: AsilposDiff, x: number | string, para: ParaBicimi) => (d.field === "zNo" || d.field === "receipts" ? String(x) : para.money(Number(x)));

/** "Sayılan nakit 9.350 ₺ (AsilPOS'ta 9.000 ₺)" */
export function asilposDiffText(d: AsilposDiff, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = asilposKasaMetin(dil);
  // Fark sunucuda Türkçe kurulmuş olabilir: alanın adı okuyanın dilinde yeniden yazılır
  return m.diffs.asilpos(DIFF_LABELS(m)[d.field], diffShown(d, d.saved, para), diffShown(d, d.asilpos, para));
}

/** Rapor metninin satırı: "AsilPOS'tan farklı yazılan: Sayılan nakit 9.350 ₺ (AsilPOS'ta 9.000 ₺)" */
export function asilposDiffsLine(diffs: readonly AsilposDiff[], para: ParaBicimi, dil: Dil = "tr"): string | null {
  const m = asilposKasaMetin(dil);
  return diffs.length ? m.diffs.asilposFarkliYazilan(diffs.map((d) => asilposDiffText(d, para, dil)).join("; ")) : null;
}
