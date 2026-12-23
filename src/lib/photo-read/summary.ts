/**
 * Fotoğrafta okunanın kısa dökümü (saf; tests/foto-ozet.test.ts): yöneticinin e-postası "fotoğrafta ne okundu" sorusunu
 * karşılaştırmadan bağımsız yanıtlasın (sahibin isteği, 25 Kasım 2026: "z raporu yükleyince mail gelmedi, rapor ve z
 * raporları okunmuyor"). Yalnız fişte basılı olup okunan rakamlar yazılır; okunmayan satır yazılmaz, hiçbir rakam
 * uydurulmaz. Güveni düşük rakamın yanına "(belirsiz)" eklenir. Kümülatif (KÜM.) satırlar günün rakamı değildir, yazılmaz.
 */

import type { ParaBicimi } from "@/lib/format";

import { printedAmount } from "./common";
import { isAsilposPaper, okcPaperView } from "./okc";
import type { AmountRaw, KasaOkc } from "./schemas";
import type { Dil } from "@/lib/dil";
import { fotoMetin } from "./foto-metin";

const DOC_LABEL = (m: typeof fotoMetin.tr): Record<KasaOkc["documentType"], string> => ({
  z_report: m.summary.zRaporu,
  x_report: m.summary.xRaporuGunIci,
  period_report: m.summary.donemMaliHafizaRaporu,
  batch_slip: m.summary.bankaGunSonuFisi,
  software_z: m.summary.kasaProgramininRaporuMali,
  other: m.summary.taninmayanBelge,
});

const PAY_LABEL = (m: typeof fotoMetin.tr): Record<KasaOkc["payments"][number]["kind"], string> => ({
  cash: m.summary.nakit,
  card: m.summary.kart,
  meal_card: m.summary.yemekKarti,
  other: m.summary.diger,
  bank_subline: m.summary.banka,
  drawer: m.summary.cekmece,
  unknown: m.summary.diger,
});

/** Basılı ve okunmuş tutar, şubenin para biriminde: "9.350 ₺", güveni düşükse "9.350 ₺ (belirsiz)"; okunmadıysa null */
function amountText(a: AmountRaw, para: ParaBicimi, dil: Dil = "tr"): string | null {
  const m = fotoMetin(dil);
  const p = printedAmount(a);
  if (p.value === null) return null;
  return `${para.money(p.value)}${p.confidence === "low" || p.mismatch ? m.summary.belirsiz : ""}`;
}

/** Belgenin türü: Pavo'nun detaylı Z'si (Z + banka gün sonu tek fişte) ayrıca adlandırılır */
export function okcDocumentLabel(raw: KasaOkc, dil: Dil = "tr"): string {
  const m = fotoMetin(dil);
  if (isAsilposPaper(raw)) return raw.batches.length ? m.summary.asilposGunSonuKagidi : m.summary.asilposGunSonuKagidi2;
  if (raw.documentType === "z_report" && raw.batches.length) return m.summary.zRaporuVeBanka;
  return DOC_LABEL(m)[raw.documentType];
}

/**
 * Yazarkasa / banka gün sonu fotoğrafının okunanı satır satır: belge, tarih, Z no, fiş sayısı, günün toplamı, ödemeler,
 * KDV dökümü, toplam KDV, batch'ler. AsilPOS'un kendi kâğıdında yalnız banka kısmı (Z'si mali değildir; okcPaperView).
 * Tutarlar şubenin para biriminde (`para`; P8)
 */
export function okcReadRows(read: KasaOkc, para: ParaBicimi, dil: Dil = "tr"): [string, string][] {
  const m = fotoMetin(dil);
  const raw = okcPaperView(read);
  const rows: [string, string][] = [[m.summary.belge, okcDocumentLabel(read, dil)]];
  if (!raw.readable) rows.push([m.summary.durum, m.summary.rakamlarSecilmediBulanikKesik]);
  if (raw.date) rows.push([m.summary.tarih, `${raw.date.split("-").reverse().join(".")}${raw.time ? ` ${raw.time}` : ""}`]);
  const zNo = raw.zNo.text ?? (raw.zNo.value !== null ? String(raw.zNo.value) : null);
  if (zNo) rows.push(["Z no", `${zNo}${raw.zNo.confidence === "low" ? m.summary.belirsiz : ""}`]);
  const receipts = raw.receiptCount.value ?? (raw.receiptCount.text ? Number(raw.receiptCount.text) : null);
  if (receipts !== null && Number.isFinite(receipts)) rows.push([m.summary.fisSayisi, String(receipts)]);
  const total = amountText(raw.dailyTotal, para, dil);
  if (total) rows.push([m.summary.gununToplami, total]);
  for (const p of raw.payments) {
    if (p.kind === "drawer") continue;
    const v = amountText(p.amount, para, dil);
    if (v) rows.push([`${PAY_LABEL(m)[p.kind]}${p.label && PAY_LABEL(m)[p.kind] === m.summary.diger ? ` (${p.label})` : ""}`, v]);
  }
  for (const g of raw.kdvGroups) {
    const t = amountText(g.total, para, dil);
    const v = amountText(g.vat, para, dil);
    if (t || v) rows.push([m.summary.kdv(g.rate), [t ? m.summary.toplam(t) : null, v ? m.summary.kdv2(v) : null].filter(Boolean).join(" · ")]);
  }
  const vat = amountText(raw.totalVat, para, dil);
  if (vat) rows.push([m.summary.toplamKdv, vat]);
  for (const b of raw.batches) {
    const net = amountText(b.netTotal, para, dil) ?? amountText(b.salesTotal, para, dil);
    const name = [b.batchNo ? `Batch ${b.batchNo}` : "Batch", b.bank].filter(Boolean).join(" · ");
    rows.push([name, net ?? m.summary.tutarOkunamadi]);
  }
  return rows;
}
