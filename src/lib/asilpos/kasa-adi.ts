import type { Dil } from "@/lib/dil";
import { asilposKasaMetin } from "./kasa-metin";

/**
 * Kasanın panelde görünen adı (MK4-b1; docs/planlar/modpos-veri-aktarimi.md §5.1): eski kasa programı kullanıcıya adıyla
 * değil "Eski kasa" diye görünür. Tek tanım burasıdır; `kasaName`, `monthKasa`, `tillScope` ve metinler bu değeri taşır.
 *
 * Bu değer yalnız GÖSTERİM etiketidir. Veritabanına yazılmaz, kasaya (AsilPOS, AsilPOS Uzaktan), siteye ya da mobil
 * uygulamaya giden hiçbir yanıtta yoktur; e-posta, WhatsApp, dışa aktarım ve asistan metinlerine yalnız okunacak metin
 * olarak girer. Saklanan ve sistemler arası giden değerler değişmez: `branches.pos_source = 'modpos'`, kaynak türü
 * "modpos" (`monthSource`, `TillRow.source`), `kaynak` değerleri (kasa_raporu | foy | ice_aktarim) ve tablo adları.
 * Dependency-free: istemci bileşenleri de alabilir.
 */
export const ESKI_KASA = "Eski kasa" as const;

/** Bir günün kasasının adı */
export type KasaName = typeof ESKI_KASA | "AsilPOS";

/** Cümle ortasında kasa adı: "Eski kasa" → "eski kasa"; AsilPOS (ve geçiş ayının "Kasa" adı) aynen */
export function kasaIc(kasa: string, dil: Dil = "tr"): string {
  return kasa === ESKI_KASA ? asilposKasaMetin(dil).kasaAdi.eskiKasa : kasa;
}

/** Ayın kasası (`monthKasa().short`) cümle ortasında: geçiş ayının "Kasa"sı İngilizcede "the till"; Türkçesi `kasaIc` */
export const kasaCumlede = (kasa: string, dil: Dil): string => (dil === "en" && kasa === "Kasa" ? `the ${asilposKasaMetin(dil).kasaAdi.kasa.toLowerCase()}` : kasaIc(kasa, dil));

/** Kasanın adı etiket olarak: "Eski kasa" İngilizcede "Old till", geçiş ayının "Kasa"sı "Till"; AsilPOS aynen */
export function kasaAdi(kasa: string, dil: Dil = "tr"): string {
  const m = asilposKasaMetin(dil).kasaAdi;
  return dil === "tr" ? kasa : kasa.replaceAll(ESKI_KASA, m.etiket).replace(/^Kasa(?= |$)/, m.kasa);
}

/** Kasa adına eklenebilen Türkçe hâl ekleri */
export type KasaHal = "ta" | "tan" | "taki" | "takinden" | "un" | "u" | "a" | "la";

const ESKI_EKLER: Record<KasaHal, string> = { ta: "da", tan: "dan", taki: "daki", takinden: "dakinden", un: "nın", u: "yı", a: "ya", la: "yla" };

/**
 * Kasa adı hâl ekiyle: "Eski kasa" → "eski kasada", "eski kasadan", "eski kasanın"; AsilPOS → "AsilPOS'ta", "AsilPOS'tan",
 * "AsilPOS'un" (kesme işaretiyle). `cumleBasi` verilirse ilk harf büyük ("Eski kasanın ödenmez tutarı…").
 */
export function kasaHal(kasa: string, hal: KasaHal, cumleBasi = false, dil: Dil = "tr"): string {
  // İngilizcede ek yok: "the old till", "AsilPOS"; edat cümlenin kendisindedir
  if (dil === "en") return kasa !== ESKI_KASA ? kasa : cumleBasi ? kasaIc(kasa, dil).replace(/^t/, "T") : kasaIc(kasa, dil);
  if (kasa !== ESKI_KASA) return `${kasa}'${hal}`;
  const s = `${kasaIc(kasa, dil)}${ESKI_EKLER[hal]}`;
  return cumleBasi ? s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1) : s;
}
