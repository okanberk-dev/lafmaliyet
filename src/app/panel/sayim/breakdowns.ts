/**
 * Sayım sayfasındaki "Toplam stok" kartının dökümü (karta dokununca açılan pencere). Saf fonksiyon: form yazılan
 * miktarlarla her an yeniden kurar. Kural `liveTotals` ile aynı (lineAmount: FIFO ya da miktar × birim fiyat, KDV hariç; ek kalemler
 * miktar × fiyat), döküm kartın rakamını kuruşu kuruşuna tutar.
 */
import type { BreakdownGroup, BreakdownRow } from "@/lib/breakdown";

import { listHref as hammaddeHref } from "../hammaddeler/breakdowns";

import { isFifoLine, lineAmount, type CountLineValue } from "./logic";
import type { Dil } from "@/lib/dil";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { bicim } from "@/lib/dil/bicim";
import { sayimFormMetin } from "./form-metin";

export interface StockBreakdownLine extends CountLineValue {
  name: string;
  /** Kayıtlı sayımın birimi (sayılmamış satırda bugünkü sayım birimi) */
  countUnit: string;
  /** Bugünkü sayım birimi; null = Hammaddeler'de "Sayılmaz" */
  unitNow: string | null;
}

export interface StockBreakdownExtra {
  name: string;
  unit: string;
  qty: number | null;
  unitPrice: number | null;
}

/** Satırın birimi, fiyatıyla aynı kural: kayıtlı miktar aynı kaldıkça (ya da arşivde) sayıldığı birim, değilse bugünkü */
export function lineUnit(line: StockBreakdownLine, value: number | null): string {
  if (line.archived || (line.qty !== null && value === line.qty)) return line.countUnit;
  return line.unitNow ?? line.countUnit;
}

/** "2,5 KG × 412,30 ₺" */
const qtyPrice = (qty: number, unit: string, price: number, dil: Dil = "tr") => {
  const { num, tl } = bicim(dil);
  return `${miktarBirimi(num(qty, 3), unit, dil)} × ${tl(price, 2)}`;
};

/**
 * Toplam stok (KDV hariç) grup grup, malzeme malzeme; "Listede olmayanlar" ayrı bölüm. Sayılıp birim fiyatı olmayan
 * kalemler (toplama 0 ₺ girer) toplama girmeyen ayrı bölümde, malzemenin fiyatı için Hammaddeler'e bağlantıyla.
 * Miktarı 0 ya da boş kalem dökümde yer almaz.
 */
export function stockBreakdown(
  groups: { name: string; lines: StockBreakdownLine[] }[],
  valueOf: (line: StockBreakdownLine) => number | null,
  extras: StockBreakdownExtra[],
  dil: Dil = "tr",
): BreakdownGroup[] {
  const m = sayimFormMetin(dil);
  const { num } = ortakBicim(dil);
  const unpriced: BreakdownRow[] = [];
  const out: BreakdownGroup[] = groups.map((g) => {
    const rows: BreakdownRow[] = [];
    for (const l of g.lines) {
      // liveTotals gibi: arşiv satırı kayıtlı miktarıyla, diğerleri formdaki değerle
      const v = l.archived ? l.qty : valueOf(l);
      if (v === null || !Number.isFinite(v) || v === 0) continue;
      // Tutar kartla aynı kuralla (FIFO satırında katmanların toplamı); gösterilen birim fiyat tutar ÷ miktar
      const amount = lineAmount(l, v);
      const price = amount / v;
      const unit = lineUnit(l, v);
      if (!price) {
        unpriced.push({
          key: `l${l.id}`,
          label: l.name,
          sub: `${miktarBirimi(num(v, 3), unit, dil)} · ${g.name}`,
          amount: 0,
          display: m.dokum.fiyatYok,
          tone: "warn",
          // Hammaddeler'de süzülmüş listeye iner (çapa: liste kartların altında)
          href: hammaddeHref({ ara: l.name }),
        });
        continue;
      }
      rows.push({ key: `l${l.id}`, label: l.name, sub: `${qtyPrice(v, unit, price, dil)}${isFifoLine(l) ? m.dokum.fifo : ""}${l.archived ? m.dokum.arsivKalemi : ""}`, amount });
    }
    return { key: `g:${g.name}`, label: g.name, rows };
  });

  const extraRows: BreakdownRow[] = [];
  extras.forEach((e, i) => {
    const q = e.qty ?? 0;
    if (!Number.isFinite(q) || q === 0) return;
    const price = e.unitPrice ?? 0;
    const label = e.name.trim() || m.dokum.adiYazilmamisKalem;
    const unit = e.unit.trim() || "ADET"; // dil-sabit: birimin kaydı, ekrana birimAdi yazar
    if (!price) {
      unpriced.push({ key: `e${i}`, label, sub: m.dokum.listedeOlmayanlar(num(q, 3), birimAdi(unit, dil, num(q, 3))), amount: 0, display: m.dokum.fiyatYok, tone: "warn" });
      return;
    }
    extraRows.push({ key: `e${i}`, label, sub: qtyPrice(q, unit, price, dil), amount: q * price });
  });
  out.push({ key: "ek", label: m.dokum.listedeOlmayanlar2, rows: extraRows });

  out.push({
    key: "fiyatsiz",
    label: m.dokum.birimFiyatiOlmayanlar,
    note: m.dokum.sayildiAmaBirimFiyati,
    apart: true,
    noSubtotal: true,
    rows: unpriced,
  });
  return out;
}
