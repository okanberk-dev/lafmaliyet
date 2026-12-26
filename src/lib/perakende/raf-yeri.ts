/**
 * Ürünün son bilinen yeri, saf kural (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer): uygulanmış sayımların raf notundan ve
 * bölümünden ürünün hangi rafta olduğu. Okuma src/server/perakende/raf-yeri.ts'te; Ürün bul'un kartı ve kasaya giden menü
 * kalemi aynı kuralı kullanır.
 *
 * - Yer: sayımın deposu (null: Mağaza). Her yerde en son sayımın söylediği geçer; bir yerin sayımı öbürünü değiştirmez.
 * - Bir sayımda birden çok raf varsa hepsi yazılır, ada göre: miktara göre sıra stoğu ele verirdi.
 * - Miktar bu dosyaya hiç girmez; yanıtta ve kasanın metninde yalnız adlar ve sayımın günü vardır.
 *
 * Saf: DOM'a, Next'e ve veritabanına bağlı değil.
 */

import { bolumleriSirala } from "./depo-bolumu";
import { bolumAnahtari } from "./sayim-onay";
import type { StokGorunumu } from "./urun-ekrani";

/** Kartta bir yerin en çok bu kadar rafı yazılır, gerisi "+2" */
export const RAF_KARTTA_EN_COK = 3;
/** Kasaya giden metnin sınırı (menü kaleminin `raf` alanı) */
export const KASA_RAF_EN_COK = 120;

/** Bir sayımda bir ürünün okutulduğu raf ya da bölüm */
export interface RafKaydi {
  urunId: number;
  /** Sayılan yer; null: Mağaza */
  depoId: number | null;
  /** Deponun bugünkü adı (Mağaza'da null) */
  depoAdi: string | null;
  belgeId: number;
  /** Raf notu; bölümle okutulduysa bölümün bugünkü adı */
  raf: string | null;
  /** Bölüm arşivde: yazılmaz, ama sayımın sözü yine en sondur */
  arsiv: boolean;
  /** Bu rafta son okutma (ms) */
  an: number;
}

/** Ürünün bir yerdeki rafları */
export interface RafYeri {
  /** null: Mağaza; ekranda yer adı yazılmaz (iç depo açılmadan sayılan ürün arka odada da olabilir) */
  depoId: number | null;
  depoAdi: string | null;
  raflar: string[];
  /** Sayımda ürünün son notlu okutması (ISO) */
  an: string;
}

/** Harfle sayının arasındaki boşluk, nokta ve tire */
const HARF_SAYI_ARASI = /(?<=\p{L})[\s.\p{Pd}]+(?=\d)|(?<=\d)[\s.\p{Pd}]+(?=\p{L})/gu;

/**
 * Rafın karşılaştırılan hali: bölüm etiketinin anahtarı (`bolumAnahtari`), ayrıca harfle sayının arasındaki boşluk, nokta ve
 * tire yok sayılır (R1 = "r 1" = R-1). "Raf 1" ile "R1" ayrı kalır. `bolumAnahtari`'nın kendisi değişmez: "iki kez sayılmış
 * olabilir" denetimi onu kullanır
 */
export function rafAnahtari(raf: string | null | undefined): string | null {
  return bolumAnahtari(raf)?.replace(HARF_SAYI_ARASI, "") ?? null;
}

const oncekiMi = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Aynı rafın yazımlarından en son yazılanı; ada göre (R2, R10'dan önce). Sonuç girdinin sırasına bağlı değildir */
function raflariTopla(l: readonly RafKaydi[], dil: string | null | undefined): string[] {
  const m = new Map<string, { ad: string; an: number }>();
  for (const x of l) {
    const anahtar = x.arsiv ? null : rafAnahtari(x.raf);
    if (anahtar === null) continue;
    const ad = x.raf!.replace(/\s+/g, " ").trim();
    const eski = m.get(anahtar);
    if (!eski || x.an > eski.an || (x.an === eski.an && ad < eski.ad)) m.set(anahtar, { ad, an: x.an });
  }
  const adlar = [...m.values()].map((x) => x.ad).sort(oncekiMi);
  return bolumleriSirala(adlar.map((ad, id) => ({ id, ad })), dil).map((x) => x.ad);
}

/**
 * Ürün başına son bilinen yerler: her yerde son notlu okutması en yeni olan sayım (eşitse kimliği büyük olan). Önce Mağaza, sonra
 * depolar ada göre. Yazılacak rafı kalmayan yer ve ürün sonuçta yoktur; arşivdeki bölümün yerine daha eski not dönmez
 */
export function rafYeriSec(kayitlar: readonly RafKaydi[], dil: string | null | undefined): Map<number, RafYeri[]> {
  type Sayim = { belgeId: number; an: number; kayitlar: RafKaydi[] };
  const urunler = new Map<number, Map<number | null, Map<number, Sayim>>>();
  for (const x of kayitlar) {
    const yerler = urunler.get(x.urunId) ?? new Map<number | null, Map<number, Sayim>>();
    const sayimlar = yerler.get(x.depoId) ?? new Map<number, Sayim>();
    const s = sayimlar.get(x.belgeId) ?? { belgeId: x.belgeId, an: x.an, kayitlar: [] };
    s.an = Math.max(s.an, x.an);
    s.kayitlar.push(x);
    urunler.set(x.urunId, yerler.set(x.depoId, sayimlar.set(x.belgeId, s)));
  }
  const out = new Map<number, RafYeri[]>();
  for (const [urunId, yerler] of urunler) {
    const l: RafYeri[] = [];
    for (const [depoId, sayimlar] of yerler) {
      const son = [...sayimlar.values()].reduce((a, b) => (b.an > a.an || (b.an === a.an && b.belgeId > a.belgeId) ? b : a));
      const raflar = raflariTopla(son.kayitlar, dil);
      if (raflar.length) l.push({ depoId, depoAdi: depoId === null ? null : son.kayitlar[0].depoAdi, raflar, an: new Date(son.an).toISOString() });
    }
    const magaza = l.filter((y) => y.depoId === null);
    const depolar = bolumleriSirala(l.filter((y) => y.depoId !== null).map((y) => ({ id: y.depoId!, ad: y.depoAdi ?? "", y })), dil).map((x) => x.y);
    if (l.length) out.set(urunId, [...magaza, ...depolar]);
  }
  return out;
}

/**
 * Karttaki yerler: stoğun dağılımında deponun adlı bir bölümü zaten yazıyorsa o deponun yeri tekrarlanmaz (bugünkü bölüm daha
 * doğrudur). Yalnız Bölümsüz yazıyorsa, stok gizliyse ya da deneme stoğuysa (bölümlere ayrılmaz) yer kalır
 */
export function kartYerleri(yerler: readonly RafYeri[] | undefined, stok: StokGorunumu): RafYeri[] {
  const depolar = stok.durum === "adet" ? (stok.dagilim?.depolar ?? []) : [];
  const adli = new Set(depolar.filter((d) => d.bolumler?.some((b) => b.id !== null)).map((d) => d.id));
  return (yerler ?? []).filter((y) => y.depoId === null || !adli.has(y.depoId));
}

/** Bir yerin kartta yazılan rafları ve yazılmayanların sayısı */
export function kartRaflari(raflar: readonly string[]): { gorunen: string[]; fazla: number } {
  return { gorunen: raflar.slice(0, RAF_KARTTA_EN_COK), fazla: Math.max(0, raflar.length - RAF_KARTTA_EN_COK) };
}

/** Yerin günü, şubenin saat diliminde: "24 Ara"; bu yılın değilse yılıyla (yerin süresi dolmaz, eskisi yeni sanılmasın) */
export function rafTarihi(iso: string, yerel: string, saatDilimi: string, simdi: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const yil = (x: Date) => x.toLocaleDateString("en", { year: "numeric", timeZone: saatDilimi });
  return d.toLocaleDateString(yerel, { day: "numeric", month: "short", ...(yil(d) === yil(simdi) ? {} : { year: "numeric" }), timeZone: saatDilimi });
}

/** En çok `n` harf; yarım kalan vekil karakter atılır */
function kes(s: string, n: number): string {
  return s.slice(0, Math.max(0, n)).replace(/[\ud800-\udbff]$/, "").trimEnd();
}

const KISALTMA = "…";

/**
 * Kasaya giden metin: "Raf 3 · Arka depo: R1, R4". Yalnız adlar: miktar, tarih ve çevrilen söz yok. 120 harfe sığmazsa son yerin
 * sonundan raflar, rafı kalmayan yer ve öyle sürer, sona "…" eklenir; ilk yerin ilk rafı hep kalır, onunla da sığmıyorsa deponun
 * adı kısalır. Yer yoksa null
 */
export function kasaRafMetni(yerler: readonly Pick<RafYeri, "depoAdi" | "raflar">[]): string | null {
  const l = yerler.filter((y) => y.raflar.length).map((y) => ({ depoAdi: y.depoAdi, raflar: [...y.raflar] }));
  if (!l.length) return null;
  const yaz = () => l.map((y) => `${y.depoAdi === null ? "" : `${y.depoAdi}: `}${y.raflar.join(", ")}`).join(" · ");
  let metin = yaz();
  if (metin.length <= KASA_RAF_EN_COK) return metin;
  const son = ` ${KISALTMA}`;
  while (l.length > 1 || l[0].raflar.length > 1) {
    const y = l[l.length - 1];
    y.raflar.pop();
    if (!y.raflar.length) l.pop();
    metin = yaz() + son;
    if (metin.length <= KASA_RAF_EN_COK) return metin;
  }
  const { depoAdi, raflar } = l[0];
  // Tek raf kaldı ve deponun adıyla sığmıyor: "…" adın sonundadır
  const ad = depoAdi === null ? "" : kes(depoAdi, KASA_RAF_EN_COK - raflar[0].length - KISALTMA.length - 2);
  return ad ? `${ad}${KISALTMA}: ${raflar[0]}` : raflar[0].length <= KASA_RAF_EN_COK ? raflar[0] : `${kes(raflar[0], KASA_RAF_EN_COK - 1)}${KISALTMA}`;
}
