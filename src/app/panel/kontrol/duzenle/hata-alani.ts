import { listeMetin } from "@/lib/checklists-metin";

import type { TemplateDraft } from "./template-fields";

/**
 * Sunucunun ret metninden formun alanı (hata alanın altında görünsün). Ret, isteyenin dilinde gelir: metinler sunucunun
 * kullandığı katalogla (listeMetin) iki dilde karşılaştırılır; yeni bir ret yazılınca burada ayrıca metin yazılmaz.
 */
type Soz = typeof listeMetin.tr;
const IKI_DIL: readonly Soz[] = [listeMetin.tr, listeMetin.en];
const biri = (metin: string, sec: (m: Soz) => string) => IKI_DIL.some((m) => metin.startsWith(sec(m)));

/** Listenin alanı */
export function fieldOf(error: string): keyof TemplateDraft | null {
  // "Liste adı gerekli", "Checklist name is too long": alanın adıyla başlar
  if (biri(error, (m) => m.listeAdi) || biri(error, (m) => m.buAddaBirListe)) return "name";
  if (biri(error, (m) => m.sonSaatBaslangictanSonra) || biri(error, (m) => m.aralikEnAz15)) return "dueAt";
  if (biri(error, (m) => m.saati0800Biciminde)) return "opensAt";
  if (biri(error, (m) => m.enAzBirGun)) return "weekdays";
  if (biri(error, (m) => m.subeBulunamadiYaDa)) return "branchId";
  return null;
}

/** Maddenin alanı */
export type ItemField = "label" | "min" | "max" | "range";

/** Maddenin alanı. Sınırın aralık hatası hangi sınır olduğunu söylemez: -100 – 1000 dışındaki "En az" ise o, değilse "En çok" */
export function itemFieldOf(text: string, lo: number | null): ItemField | null {
  if (biri(text, (m) => m.maddeAdi)) return "label";
  if (biri(text, (m) => m.enAzEnCoktan)) return "range";
  if (biri(text, (m) => m.sinir100Ile1000) || biri(text, (m) => m.sayiYazin)) return lo !== null && (lo < -100 || lo > 1000) ? "min" : "max";
  return null;
}
