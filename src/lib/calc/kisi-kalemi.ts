/*
 * Kalemin adı bir kişiyi ya da ücreti anıyor mu, saf. Asistanın bütün şubeleri görene tutarını söylemediği hatırlatıcılar
 * (src/server/data/kisiye-bagli-hatirlatici.ts) ile şubelerle sınırlı yöneticiye hiç göstermediği kalemler
 * (src/lib/assistant/kisisel-kalem.ts) aynı sözcükleri buradan okur. Ücret ve görev sözcükleri: ./gider-artisi.ts
 */

import { aramaKatla } from "@/lib/islem-gecmisi";
import type { ReminderKind } from "@/lib/reminders";

import { KISI_ODEMESI, kisiKategorisi } from "./gider-artisi";

/** Türü bunlardan biri seçilmiş hatırlatıcı ücret değildir: adına bakılmaz (dükkân sahibi bir çalışanın adaşı olabilir) */
const UCRET_DISI_TURLER: readonly ReminderKind[] = ["kira", "vergi"];
/** Hizmetin sözcükleri (katlanmış): "Muhasebe ücreti" bir hizmetin bedelidir; "Muhasebeci ücreti" kişinindir */
const HIZMET = /^(muhasebe|musavirlik|yazilim|lisans|abonelik|danismanlik|internet|telefon|elektrik|dogalgaz|sigorta|reklam|ilaclama|kargo|banka)(?!c[iu])/;
/** Vardiyanın serbest ad alanına kişi yerine yazılan iş ve düzen sözcükleri (katlanmış): "Temizlik", "Yedek", "Yeni eleman". "Gündüz" ve "Sabah" ad da olur, listede yok */
const VARDIYA_SOZU = /^(temizlik|kasa|yedek|yeni|eleman|personel|calisan|ekip|depo|mutfak|servis|bar|part|time|full|ek|gece|ogle|aksam|hafta|sonu|ici|gunluk|haftalik|aylik)$/;

export const sozcukleri = (metin: string): string[] => aramaKatla(metin).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Vardiyaya elle yazılmış adların kişi olabilecek hâli (katlanmış): şubenin adı ("Ayşe (Marina)"), sayı, iki harfli söz ("Su") ve iş
 * sözcüğü düşer, kalan sözcükler tek ad olarak durur; hiçbiri kalmayan ("Temizlik") listede yoktur
 */
export function vardiyaAdlari(adlar: readonly string[], subeler: readonly string[]): string[] {
  const sube = new Set(subeler.flatMap(sozcukleri));
  return adlar.map((ad) => sozcukleri(ad).filter((x) => x.length > 2 && !/\d/.test(x) && !sube.has(x) && !VARDIYA_SOZU.test(x)).join(" ")).filter(Boolean);
}

/** Adların kalemde aranacak sözcükleri: "Muhasebe" adlı hesap kişi adı sayılmaz */
export const kisiSozcukleri = (adlar: readonly string[]): string[] => adlar.flatMap(sozcukleri).filter((x) => !HIZMET.test(x));

/** Hizmet geçiyorsa "ücret" sözcüğü yetmez: söz onsuz okunur */
function hizmetsiz(soz: string): string {
  const hepsi = sozcukleri(soz);
  return (hepsi.some((x) => HIZMET.test(x)) ? hepsi.filter((x) => !x.startsWith("ucret")) : hepsi).join(" ");
}

/** Kişinin yazdığı söz ücreti, görevi ya da `kisiler`den birini anıyor mu (kisiKategorisi; kuşkulu ad gizlenir) */
export const kisiSozu = (soz: string, kisiler: readonly string[]): boolean => kisiKategorisi({ name: hizmetsiz(soz), section: "genel", panelGroup: "diger" }, kisiler);

/** Hatırlatıcının adı kişinin mi: kira ve vergide hiç, türü fatura olanda yalnız açıkça kişi ödemesi yazıyorsa */
export function hatirlaticiKisinin(h: { title: string; kind: ReminderKind }, kisiler: readonly string[]): boolean {
  if (UCRET_DISI_TURLER.includes(h.kind)) return false;
  return h.kind === "fatura" ? KISI_ODEMESI.test(hizmetsiz(h.title)) : kisiSozu(h.title, kisiler);
}
