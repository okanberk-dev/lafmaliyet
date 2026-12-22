import "server-only";

import type { SayimDosyaHataKodu } from "@/lib/perakende/sayim-dosya";
import { UserError } from "@/server/user-error";

import {
  MAL_KABUL_DOSYA_DEGISTI,
  MAL_KABUL_DOSYA_KAPALI,
  MAL_KABUL_DOSYA_YOK,
  SAYIM_DOSYA_ACILIS_DEGIL,
  SAYIM_DOSYA_ATLA,
  SAYIM_DOSYA_DEGISTI,
  SAYIM_DOSYA_KAPALI,
  SAYIM_DOSYA_SECIN,
  SAYIM_DOSYA_YAZILACAK_YOK,
  SAYIM_DOSYA_YOK,
} from "./sayim-dosya";
import { BELGE_YOK, STOK_BASKA_SUBE, STOK_ONAY_YOK, STOK_SUBESIZ, STOK_TUMU, STOK_YETKI_YOK } from "./stok-belgesi";

/**
 * Belgeye dosyadan ekleyen eylemlerin (açılış sayımı: src/server/actions/magaza-sayim-dosya.ts, mal kabul:
 * src/server/actions/magaza-mal-kabul-dosya.ts) ortak yanıtı ve girdi okuması: veri katmanının cümlesi ekranın koduna çevrilir,
 * ekran metni koddan ve şubenin dilinde seçer
 */

export type DosyaEylemHatasi = { ok: false; kod: SayimDosyaHataKodu; metin: string };
export type DosyaSonucu<T> = { ok: true; deger: T } | DosyaEylemHatasi;

const KODLAR: ReadonlyMap<string, SayimDosyaHataKodu> = new Map([
  [SAYIM_DOSYA_DEGISTI, "degisti"],
  [MAL_KABUL_DOSYA_DEGISTI, "degisti"],
  [SAYIM_DOSYA_ATLA, "atla"],
  [SAYIM_DOSYA_KAPALI, "kapali"],
  [MAL_KABUL_DOSYA_KAPALI, "kapali"],
  [SAYIM_DOSYA_ACILIS_DEGIL, "acilis_degil"],
  [SAYIM_DOSYA_YOK, "dosya_yok"],
  [MAL_KABUL_DOSYA_YOK, "dosya_yok"],
  [SAYIM_DOSYA_SECIN, "dosya_secin"],
  [SAYIM_DOSYA_YAZILACAK_YOK, "yazilacak_yok"],
  [STOK_ONAY_YOK, "yetki_yok"],
  [STOK_YETKI_YOK, "yetki_yok"],
  [STOK_SUBESIZ, "yetki_yok"],
  [STOK_BASKA_SUBE, "yetki_yok"],
  [BELGE_YOK, "belge_yok"],
  [STOK_TUMU, "belge_yok"],
]);

/** Veri katmanının cümlesi ret koduna çevrilir; `UserError` dışındaki hata yukarı fırlar (Next'in hata sınırı) */
export async function dosyaSonucu<T>(f: () => Promise<T>): Promise<DosyaSonucu<T>> {
  try {
    return { ok: true, deger: await f() };
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return dosyaHatasi(KODLAR.get(e.message) ?? "genel", e.message);
  }
}

export const dosyaHatasi = (kod: SayimDosyaHataKodu, metin: string): DosyaEylemHatasi => ({ ok: false, kod, metin });

/** Belge kimliği şeklinde mi (pozitif, tam, integer sütuna sığan) */
export const belgeKimligiMi = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;

/** FormData'nın "dosya" alanı: yoksa ya da boşsa null */
export function formDosyasi(form: unknown): File | null {
  if (!(form instanceof FormData)) return null;
  const f = form.get("dosya");
  return f instanceof File && f.size > 0 ? f : null;
}
