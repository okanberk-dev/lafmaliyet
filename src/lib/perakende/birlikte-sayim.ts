/**
 * Birden çok kişinin aynı anda sayması (docs/MAGAZA-STOK.md › Birlikte sayım): yer başına tek açık sayım, sayımda şu an okutan
 * öbür kişiler ve seçili bölümün çakışması. Saf: istemci de içe aktarır.
 */
import type { AcikSayimDurumu } from "./stok-belgesi";

/** Son okutması bu kadar yeni olan cihaz "şu an sayıyor" */
export const SAYAN_TAZE_MS = 10 * 60_000;
/**
 * Okutma ekranının "kim sayıyor" sorusunun arası: son okutmadan (ya da ekrana dönüşten) beri ilk beş dakika 10 sn, yarım saate
 * kadar 1 dk, sonra hiç (null). Açık unutulan ekran veritabanını uyanık tutmaz; okutunca ya da ekrana dönünce yeniden başlar
 */
export function sayanlarArasi(duran: number): number | null {
  return duran < 5 * 60_000 ? 10_000 : duran < 30 * 60_000 ? 60_000 : null;
}

/** Sayımda okutan öbür cihaz; ürün ve adet yok (kör sayım) */
export interface BirlikteSayan {
  cihaz: string;
  kisi: string | null;
  cihazAdi: string | null;
  /** Son okuttuğu bölüm; null: bölümsüz */
  bolum: number | null;
}

/** Yerin açık sayımı; `yer` null: Mağaza */
export interface YerinAcikSayimi {
  id: number;
  yer: number | null;
  yerAdi: string | null;
  durum: AcikSayimDurumu;
  tur: "tam" | "kategori" | "bolum";
  /** Açılış sayımı tek başına yapılır: sürerken hiçbir yerde başka sayım açılmaz */
  acilis: boolean;
}

/** Şimdiki bölümü sayanlar (`ayni`) ve başka yerdekiler. Bölümsüz sayımda herkes aynı yerdedir; bölüm seçilmemişken kimse değildir */
export function sayanlariAyir(sayanlar: readonly BirlikteSayan[], secili: number | null | undefined): { ayni: BirlikteSayan[]; oteki: BirlikteSayan[] } {
  const ayniMi = (x: BirlikteSayan) => secili !== undefined && x.bolum === secili;
  return { ayni: sayanlar.filter(ayniMi), oteki: sayanlar.filter((x) => !ayniMi(x)) };
}
