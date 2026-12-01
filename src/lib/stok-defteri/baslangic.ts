/**
 * Başlangıç sayımı (tasarım §6): defter şube başına yöneticinin eylemiyle, şubenin EN SON TAM sayımından açılır; öncesi hiç
 * değişmez. Açılış katmanları Stok sayımı'nın o ay için şube kipinde hesapladığı FIFO katmanlarıdır, böylece açılış değeri
 * şubenin Stok sayımı tutarına eşittir (§6.3). Saf: sayfa, eylem ve testler aynı kuralı kullanır.
 */
import { shiftMonth, type StockSheet } from "@/lib/calc/engine";
import { invoiceLayer } from "@/lib/calc/fifo";

import { countUnitAtCount, unitAtCount } from "./birim";
import type { LedgerLayer, LedgerOpening, OpeningExtra, OpeningLine } from "./turler";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Dönemin ilk iş günü: sayım ayının ertesi ayının 1'i (sayım ay sonu stoğudur) */
export function startsOnFor(countMonth: string): string {
  return `${shiftMonth(countMonth, 1)}-01`;
}

/** Sayım tamam mı: listedeki (arşivsiz) her kalem sayıldı (Stok sayımı'nın kuralı, sayim/logic.ts countStatus) */
export function sheetComplete(sheet: Pick<StockSheet, "groups">): boolean {
  let total = 0;
  let counted = 0;
  for (const g of sheet.groups)
    for (const l of g.lines) {
      if (l.archived) continue;
      total++;
      if (l.qty !== null) counted++;
    }
  return total > 0 && counted >= total;
}

/**
 * Şubenin en son tam sayımı: sayım kaydı olan aylardan (`months`) tam olanların en yenisi, en geç `upto` ayı (bu ay;
 * ileri tarihli deneme sayımı seçilmez). Yoksa null
 */
export function latestCompleteCount(months: Iterable<string>, isComplete: (month: string) => boolean, upto: string): string | null {
  const sorted = [...new Set(months)].filter((m) => MONTH.test(m) && m <= upto).sort();
  for (let i = sorted.length - 1; i >= 0; i--) if (isComplete(sorted[i])) return sorted[i];
  return null;
}

/** Başlatmanın girdileri (sunucu okur, kural burada) */
export interface StartCheck {
  /** Şube kasası olan, açık bir fiziksel şube mi */
  isTill: boolean;
  /** Şubenin açık dönemi var mı */
  open: boolean;
  /** Seçilen sayım ayı (formdan) */
  month: string;
  /** Şubenin en son tam sayımı (latestCompleteCount) */
  latestComplete: string | null;
  /** Şubenin en yeni döneminin başlangıç sayımı (durdurulmuş ya da mühürlü); hiç yoksa null */
  lastOpening: string | null;
  /** Şubenin kasasının AsilPOS'a geçtiği gün; AsilPOS değilse null */
  switchDay: string | null;
}

/**
 * Başlatılamamanın sebebi (başlatılabiliyorsa null). Sıra: şube, açık dönem, tam sayım, yalnız son tam sayım, geri
 * alınamaz (yeni başlangıç yalnız daha yeni bir sayımla), satışlar gün gün AsilPOS'tan
 */
export function startIssue(c: StartCheck): string | null {
  if (!c.isTill) return "Sürekli stok yalnız kasası olan bir şubede açılır.";
  if (c.open) return "Bu şubede sürekli stok zaten açık.";
  if (!c.latestComplete) return "Şubenin tam bir sayımı yok: sayım listesindeki bütün kalemler sayılınca başlatılabilir.";
  if (!MONTH.test(c.month) || c.month !== c.latestComplete) return "Yalnız şubenin en son tam sayımından başlatılır.";
  if (c.lastOpening && c.month <= c.lastOpening) return "Başlangıç geri alınamaz: yeniden başlatmak için son başlangıçtan daha yeni bir tam sayım gerekir.";
  const startsOn = startsOnFor(c.month);
  if (!c.switchDay || c.switchDay > startsOn) return "Bu şubenin satışları başlangıç gününden itibaren AsilPOS'tan gün gün gelmiyor.";
  return null;
}

/**
 * Stok sayımı tablosundan açılış (şube kipinde hesaplanmış `sheet`). Her sayılmış malzeme: FIFO katmanları en eskiden
 * yeniye (sayım tablosu en yeniden eskiye verir; faturası bulunamayan kalan en eski sayılır); ay sonu fiyatıyla değerlenen
 * satırda tek katman. Su ve buz ile "Listede olmayanlar" izlenmez ama değerleri açılışa girer: açılış değeri Stok sayımı
 * tutarının ta kendisidir.
 */
export function openingFromSheet(sheet: StockSheet, startsOn: string = startsOnFor(sheet.month)): LedgerOpening {
  const lines: OpeningLine[] = [];
  const extras: OpeningExtra[] = [];
  for (const g of sheet.groups) {
    for (const l of g.lines) {
      if (l.qty === null) continue;
      const ing = l.ingredient;
      const base = l.qty * l.factor;
      if (ing.priceSource === "water") {
        extras.push({ name: ing.name, unit: l.countUnit, qty: l.qty, value: l.amount, reason: "su" });
        continue;
      }
      let layers: LedgerLayer[];
      if (l.valuation === "fifo" && l.layers.length) {
        layers = [...l.layers].reverse().map((x) => ({
          qty: x.qty,
          unitCost: x.unitCost,
          date: startsOn,
          kind: "baslangic" as const,
          ref: invoiceLayer(x) ? `fatura:${x.invoiceId}` : x.countMonth ? `sayim:${x.countMonth}` : null,
          estimated: x.fallback,
        }));
      } else {
        layers = base > 0 ? [{ qty: base, unitCost: l.amount / base, date: startsOn, kind: "baslangic" as const, ref: null, estimated: false }] : [];
      }
      lines.push({
        ingredientId: ing.id,
        name: ing.name,
        group: g.name,
        // Sayım anındaki birim (sayımın çarpanından): satırın malzemesi bugünkü kayıttır
        unit: unitAtCount(ing.unit, l.factor, l.countUnit),
        // Sayım biriminin adı sayım anınınki; birim ailesi sonradan değiştiyse KG ile LT ayırt edilemez ("KG/LT")
        countUnit: countUnitAtCount(ing, l.factor, l.countUnit),
        factor: l.factor,
        qty: base,
        layers,
        value: l.amount,
        fallbackUnit: l.fallbackUnit,
      });
    }
  }
  for (const e of sheet.extras) extras.push({ name: e.name, unit: e.unit, qty: e.qty, value: e.amount, reason: "listede-yok" });
  return { month: sheet.month, startsOn, lines, extras, value: sheet.total, complete: sheetComplete(sheet) };
}

/**
 * Açılış hep Stok değeri alanının ŞUBE kipiyle okunur (§6.3; src/server/data/stok-defteri.ts branchStockModel). Kişinin
 * Stok sayımı ekranı "Firma geneli" görünümdeyse (iki ya da daha çok şube açıkken) orada başka bir tutar görür: ekran
 * bunu söyler. Tek şube açıkken kip anlamsızdır (iki görünüm aynı), not yok
 */
export function openingViewNote(mode: "sube" | "firma", activeBranches: number): string | null {
  if (mode !== "firma" || activeBranches < 2) return null;
  return "Stok sayımı ekranınız Firma geneli görünümde; defter Yalnız şube görünümüyle açılır, bu yüzden oradaki tutardan farklı olabilir.";
}
