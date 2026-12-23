/**
 * Fotoğraftan okunanların ortak saf yardımcıları (tests/fotograf-okuma.test.ts): yazılan tutarın yeniden okunması,
 * metin temizliği, tarih, iş günü, belge adları ve fotoğrafın sorunlarının Türkçe metinleri.
 */

import { parseNumberTR } from "@/lib/calc/expr";
import { addDays, isCalendarDate } from "@/lib/reminders";

import type { AmountRaw, IssueRaw } from "./schemas";
import type { Dil } from "@/lib/dil";
import { fotoMetin } from "./foto-metin";

export type Confidence = "high" | "medium" | "low";
const RANK: Record<Confidence, number> = { high: 2, medium: 1, low: 0 };

/** İki güvenden düşüğü */
export function lowest(a: Confidence, b: Confidence): Confidence {
  return RANK[a] <= RANK[b] ? a : b;
}

/**
 * Fişte yazan tutar: modelin yazdığı metin (`*12.975,50`, `8.915,00 TL`, banka fişinin `12,975.50`'si) bizim kodumuzla
 * yeniden okunur. Metin okunur ve modelin sayısından 0,005'ten fazla ayrılırsa metindeki geçer, güven "low" olur
 * (`mismatch`). Yalnız basamak kayması (biri ötekinin yüzde birinden küçük; ayraç yanlış okunmuş) varsa modelin sayısı
 * kalır, yine "low": alan turuncu olur, kullanıcı fişle karşılaştırır. Sıfır basamak kayması değildir: model 0 yazdıysa
 * metindeki tutar geçer. Metin yoksa modelin sayısı (yazılmamış rakam null'dır).
 */
export function printedAmount(a: AmountRaw): { value: number | null; confidence: Confidence; mismatch: boolean } {
  const parsed = a.text === null ? null : parseNumberTR(a.text.replace(/\*/g, ""));
  if (parsed !== null && a.value !== null && Math.abs(parsed - a.value) >= 0.005) {
    const small = Math.min(Math.abs(parsed), Math.abs(a.value));
    const big = Math.max(Math.abs(parsed), Math.abs(a.value));
    const shifted = small > 0 && small / big < 0.01;
    return { value: round2(shifted ? a.value : parsed), confidence: "low", mismatch: true };
  }
  const value = parsed ?? a.value;
  if (value === null || !Number.isFinite(value)) return { value: null, confidence: "low", mismatch: false };
  return { value: round2(value), confidence: a.confidence, mismatch: false };
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Denetim karakterleri çıkar, boşluklar teke iner, en çok `max` karakter; boş kalırsa null */
export function clean(s: string | null | undefined, max: number): string | null {
  if (!s) return null;
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Takvimde gerçek bir gün mü (YYYY-MM-DD) */
export function validDay(s: string | null | undefined): s is string {
  return typeof s === "string" && isCalendarDate(s);
}

/** Fişin iş günü: 05:00'ten önce basılan fiş bir önceki güne aittir (kafe gece yarısından sonra kapanabilir) */
export function businessDayOf(date: string | null, time: string | null): string | null {
  if (!validDay(date)) return null;
  const m = time ? /^(\d{1,2})[:.](\d{2})/.exec(time.trim()) : null;
  return m && Number(m[1]) < 5 ? addDays(date, -1) : date;
}

/** Belge türünün adı ("Bu bir … gibi görünüyor") */
export const docNames = (dil: Dil = "tr"): Record<string, string> => {
  const soz = fotoMetin(dil);
  return {
    bank_pos_end_of_day: soz.common.bankaPosGunSonu,
    z_report: soz.common.zRaporu,
    fiscal_z_report: soz.common.yazarkasaBankaPosZ,
    x_report: soz.common.xRaporuGunIci,
    period_report: soz.common.maliHafizaDonemRaporu,
    batch_slip: soz.common.bankaGunSonuFisi,
    software_z: soz.common.eskiKasaZRaporu,
    purchase_receipt: soz.common.alisverisFisi,
    invoice: soz.common.fatura,
    e_archive_invoice: soz.common.eArsivFatura,
    other: soz.common.baskaBirBelge,
  };
};
export const DOC_NAMES = docNames();

/** Fotoğrafın sorunları (not_a_document okunamadı sayılır, ayrı metni var) */
export const issueText = (dil: Dil = "tr"): Record<Exclude<IssueRaw, "not_a_document">, string> => {
  const soz = fotoMetin(dil);
  return {
    cut_off: soz.common.fisinBirKismiFotografa,
    blurry: soz.common.fotografBulanikTuruncuAlanlari,
    glare: soz.common.fisteParlamaVarTuruncu,
    faded: soz.common.baskiSilikTuruncuAlanlari,
    multiple_documents: soz.common.fotograftaBirdenFazlaFis,
    handwritten_changes: soz.common.fisteElleYapilmisDuzeltme,
    contains_instructions: soz.common.fisteAlisilmadikYazilarVar,
  };
};
export const ISSUE_TEXT = issueText();

/** Görüntü sorunları: güveni "high" olmayan alanlara bağlanır (o alanlar turuncu olur) */
export const IMAGE_ISSUES: readonly IssueRaw[] = ["faded", "blurry", "glare"];

export const unreadableText = (dil: Dil = "tr") => fotoMetin(dil).common.fotografOkunamadiRakamlar;
export const UNREADABLE_TEXT = unreadableText();

/** Şirket adındaki ekler: aynı mağazanın farklı yazılışı ("MİGROS TİCARET A.Ş." / "Migros") aynı sayılsın */
const COMPANY_WORDS = new Set(["a", "s", "as", "ltd", "sti", "tic", "ticaret", "san", "sanayi", "ve", "anonim", "limited", "sirketi"]);

/** Mağaza adının karşılaştırma biçimi: küçük harf, aksansız, şirket ekleri atılmış */
export function foldName(s: string | null | undefined): string {
  return (s ?? "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !COMPANY_WORDS.has(w))
    .join(" ");
}

/** Ünvanın sonundaki şirket ekleri, sade biçimde ("TİCARET A.Ş.", "LTD. ŞTİ.", "SAN. VE TİC.") */
const STORE_SUFFIX = new Set(["a", "s", "as", "ltd", "sti", "limited", "sirketi", "sirket", "tic", "ticaret", "san", "sanayi", "ve", "paz", "pazarlama"]);
const plainWord = (w: string) =>
  w
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Listede ve notta okunur mağaza adı: "MİGROS TİCARET A.Ş." → "Migros", "BÜFE ÇİÇEK" → "Büfe Çiçek". Sondaki şirket
 * ekleri atılır, tamamı büyük harfle basılmış ad Türkçe kurala göre yalnız baş harfleri büyük yazılır; ekler atınca bir
 * şey kalmazsa ad olduğu gibi kalır.
 */
export function tidyStore(s: string | null): string | null {
  if (!s) return null;
  const words = s.trim().split(/\s+/);
  let n = words.length;
  while (n > 1 && STORE_SUFFIX.has(plainWord(words[n - 1]))) n--;
  let t = words.slice(0, n).join(" ");
  if (STORE_SUFFIX.has(plainWord(t))) return s.trim();
  if (t.toLocaleUpperCase("tr-TR") === t && /\p{L}/u.test(t)) {
    t = t
      .toLocaleLowerCase("tr-TR")
      .split(" ")
      .map((w) => (w ? w[0].toLocaleUpperCase("tr-TR") + w.slice(1) : w))
      .join(" ");
  }
  return t;
}
