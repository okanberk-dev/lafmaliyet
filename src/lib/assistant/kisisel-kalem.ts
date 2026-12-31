/*
 * Bir kişinin ücretini gösterebilecek kalemler (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici), saf. Asistan bir kişinin ücretini
 * şubelerle sınırlı yöneticiye söylemez: ödeme listesinde ve kasadan çıkanlarda böyle kalem TOPLAMLARDAN ÖNCE düşer (toplam farkı da
 * söylemesin) ve yanıt bunu her zaman aynı cümleyle yazar. Kuşkulu ad elenir (kisiKategorisi'nin kuralı): eksik satır, sızan maaştan
 * iyidir. `adlar`: kişinin kendi şubelerinin personeli ve hesapları; başka şubenin personeli yanıtı değiştirmez
 */

import { kisiKategorisi } from "@/lib/calc/gider-artisi";
import type { CashOutKind } from "@/lib/cash-outs";
import { foldName } from "@/lib/mcp/answers/common";
import { reminderCategory, type UpcomingItem } from "@/lib/reminders";

export const KISISEL_ODEME_NOTU = "Personel ödemeleri ve adı bir çalışanı ya da ücreti çağrıştıran kalemler bu listede ve toplamlarda yoktur; tam liste Ödemeler ekranında.";
export const KISISEL_CIKIS_NOTU = "Personele verilen ve adı ya da açıklaması bir çalışanı veya ücreti çağrıştıran satırlar burada ve toplamlarda yoktur; tam liste Kasa ekranında.";

/** Kişinin yazdığı söz ücret, görev ya da çalışan adı taşıyor mu */
const kisiSozu = (soz: string | null, adlar: readonly string[]) => !!soz && kisiKategorisi({ name: soz, section: "genel", panelGroup: "diger" }, adlar);

const parcalar = (ad: string) => foldName(ad).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Yerin ya da tedarikçinin adı: ücret sözü taşıyan ya da çalışanın bütün adını içeren ("Derya Yılmaz"). Tek ad yetmez: "Güneş Süt" tedarikçidir */
function kisiYeri(yer: string | null, adlar: readonly string[]): boolean {
  if (!yer) return false;
  const p = new Set(parcalar(yer));
  return kisiSozu(yer, []) || adlar.some((a) => foldName(a) === foldName(yer) || (parcalar(a).length > 1 && parcalar(a).every((x) => p.has(x))));
}

/** Ödeme kalemi bir kişinin ücretiyle ilgili olabilir mi: maaş ve SGK hatırlatıcısı, muhtasar (ücret stopajı), adında ücret ya da çalışan geçen */
export function kisiselOdeme(i: Pick<UpcomingItem, "source" | "kind" | "title">, adlar: readonly string[]): boolean {
  if (i.source !== "reminder") return kisiYeri(i.title, adlar);
  return i.kind === "maas" || ["maas", "sgk"].includes(reminderCategory(i.kind, i.title)) || /muhtasar|stopaj/.test(foldName(i.title)) || kisiSozu(i.title, adlar);
}

export interface KasaCikisi {
  kind: CashOutKind;
  store: string | null;
  description: string | null;
  categoryId?: number | null;
  categoryName?: string | null;
}

/** Kasadan çıkan satır bir kişinin ücreti olabilir mi: personel kategorisi, açıklaması ya da (teslimde) verildiği kişi. `personel`: personel bölümündeki kategoriler */
export function kisiselCikis(r: KasaCikisi, adlar: readonly string[], personel: ReadonlySet<number>): boolean {
  if (r.categoryId != null && personel.has(r.categoryId)) return true;
  return kisiSozu(r.categoryName ?? null, adlar) || kisiSozu(r.description, adlar) || (r.kind === "teslim" ? kisiSozu(r.store, adlar) : kisiYeri(r.store, adlar));
}
