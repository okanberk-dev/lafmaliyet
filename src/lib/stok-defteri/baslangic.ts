/**
 * Başlangıç sayımı (tasarım §6): defter şube başına yöneticinin eylemiyle, şubenin EN SON TAM sayımından açılır; öncesi hiç
 * değişmez. Açılış katmanları Stok sayımı'nın o ay için şube kipinde hesapladığı FIFO katmanlarıdır, böylece açılış değeri
 * şubenin Stok sayımı tutarına eşittir (§6.3). Saf: sayfa, eylem ve testler aynı kuralı kullanır.
 */
import { shiftMonth, type StockSheet } from "@/lib/calc/engine";
import { invoiceLayer } from "@/lib/calc/fifo";

import { monthLabel } from "@/lib/format";

import { countUnitAtCount, unitAtCount } from "./birim";
import type { LedgerLayer, LedgerOpening, OpeningExtra, OpeningLine } from "./turler";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Dönemin ilk iş günü: sayım ayının ertesi ayının 1'i (sayım ay sonu stoğudur) */
export function startsOnFor(countMonth: string): string {
  return `${shiftMonth(countMonth, 1)}-01`;
}

/**
 * Sayımın durumu: listedeki (arşivsiz) kalem sayısı, sayılan ve sayılmayan (boş) kalemler. Tek kural: tam sayım, listedeki
 * her kalemin sayılmış olmasıdır (Stok sayımı'nın kuralı, sayim/logic.ts countStatus)
 */
export function sheetCounts(sheet: Pick<StockSheet, "groups">): { total: number; counted: number; missing: { ingredientId: number; name: string }[] } {
  let total = 0;
  let counted = 0;
  const missing: { ingredientId: number; name: string }[] = [];
  for (const g of sheet.groups)
    for (const l of g.lines) {
      if (l.archived) continue;
      total++;
      if (l.qty !== null) counted++;
      else missing.push({ ingredientId: l.ingredient.id, name: l.ingredient.name });
    }
  return { total, counted, missing };
}

/** Sayım tamam mı: listedeki (arşivsiz) her kalem sayıldı */
export function sheetComplete(sheet: Pick<StockSheet, "groups">): boolean {
  const c = sheetCounts(sheet);
  return c.total > 0 && c.counted >= c.total;
}

/** Eksik sayım (başlatmayı engelleyen): ay, sayılan ve listedeki kalem sayısı */
export interface IncompleteCount {
  month: string;
  counted: number;
  total: number;
}

/** "Kasım sayımı 65 / 109 kalem; kalanlar boş" (başlatma iletisinin ilk yarısı, ekranlar aynı cümleyi kullanır) */
export function incompleteCountText(c: IncompleteCount): string {
  return `${monthLabel(c.month)} sayımı ${c.counted} / ${c.total} kalem; kalanlar boş`;
}

/**
 * Başlatmayı geciktiren eksik sayım: şubenin sayım kaydı olan aylarından, en son tam sayımdan (`latest`; yoksa hepsi) yeni
 * olan ve tam olmayan ay. Geçmiş aylar (bu aydan önce) önce bakılır: bu ay yeni yazılmaya başlanmış sayım, geçen ayın
 * bitmemiş sayımını gölgelemesin. `status`: ayın sayım durumu; ay `upto`'dan ileri olamaz (ileri tarihli deneme sayımı
 * seçilmez)
 */
export function incompleteCountOf(
  months: Iterable<string>,
  status: (month: string) => { counted: number; total: number },
  latest: string | null,
  upto: string,
): IncompleteCount | null {
  const sorted = [...new Set(months)].filter((m) => MONTH.test(m) && m <= upto && (!latest || m > latest)).sort();
  const past = sorted.filter((m) => m < upto).reverse();
  const order = [...past, ...sorted.filter((m) => m >= upto)];
  for (const m of order) {
    const st = status(m);
    if (st.total > 0 && st.counted < st.total) return { month: m, counted: st.counted, total: st.total };
  }
  return null;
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
  /**
   * Başlatmayı geciktiren eksik sayım (en son tam sayımdan yeni, tam olmayan ay; okuyucu bulur). Varsa ve başlatma başka
   * sebeple (en son tam sayımdan başlatılamıyor) kilitliyse ileti kalem sayısını söyler; verilmezse ileti eskisi gibi
   */
  incomplete?: IncompleteCount | null;
}

/**
 * Başlatılamamanın sebebi (başlatılabiliyorsa null). Sıra: şube, açık dönem, tam sayım, yalnız son tam sayım, geri
 * alınamaz (yeni başlangıç yalnız daha yeni bir sayımla), satışlar gün gün AsilPOS'tan
 */
export function startIssue(c: StartCheck): string | null {
  if (!c.isTill) return "Sürekli stok yalnız kasası olan bir şubede açılır.";
  if (c.open) return "Bu şubede sürekli stok zaten açık.";
  const rest = restIssue(c);
  if (!rest) return null;
  // Kilidin asıl sebebi çoğu zaman yeni ayın sayımının yarım kalması: kalem sayısını söyle (kullanıcı "tam sayım" ne demek
  // bilmez, ekranın "N / M" sayacını görmüş olur). Yalnız o sayım tamamlansa kilit gerçekten kalkacaksa (başlangıç günü
  // AsilPOS geçiş gününe yetişiyorsa); yanlış ay seçildiyse ya da geçiş günü zaten geçemiyorsa eski ileti
  if (c.incomplete && rest.fixedByNewer(c.incomplete.month)) {
    return `${incompleteCountText(c.incomplete)}. Sürekli stok tam sayımdan başlar: kalan kalemleri sayın ya da yönetici olarak "Kalan kalemleri 0 say" deyin.`;
  }
  return rest.text;
}

/** Başlatılamamanın öbür sebepleri (şube ve açık dönem denetlendi); `fixedByNewer`: daha yeni bir tam sayım bunu çözer mi */
function restIssue(c: StartCheck): { text: string; fixedByNewer: (newerMonth: string) => boolean } | null {
  const yes = () => true;
  const no = () => false;
  if (!c.latestComplete) return { text: "Şubenin tam bir sayımı yok: sayım listesindeki bütün kalemler sayılınca başlatılabilir.", fixedByNewer: yes };
  if (!MONTH.test(c.month) || c.month !== c.latestComplete) return { text: "Yalnız şubenin en son tam sayımından başlatılır.", fixedByNewer: no };
  if (c.lastOpening && c.month <= c.lastOpening) return { text: "Başlangıç geri alınamaz: yeniden başlatmak için son başlangıçtan daha yeni bir tam sayım gerekir.", fixedByNewer: yes };
  const startsOn = startsOnFor(c.month);
  if (!c.switchDay || c.switchDay > startsOn) {
    const day = c.switchDay;
    return { text: "Bu şubenin satışları başlangıç gününden itibaren AsilPOS'tan gün gün gelmiyor.", fixedByNewer: (m) => day !== null && day <= startsOnFor(m) };
  }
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
