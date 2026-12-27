import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

/** Ayarlar › Ay bazlı değişiklikler (month-history.tsx); satırların metnini sunucu hazırlar (src/server/month-settings-view.ts) */
export const ayDegisiklikleriMetin = katalog("ay bazlı değişiklikler", {
  tr: {
    baslik: "Ay bazlı değişiklikler",
    aciklama:
      "Oranların, yemek kartının, SGK oranlarının, hesap kuralı sürümünün ve şubelerin POS oranının değişiklikleri. Kaldırılan değişikliğin ayları önceki değere döner; kapalı aya dokunan kaldırılamaz.",
    ozet: (n: number) => `${n} değişiklik`,
    ozetYok: "Değişiklik yok",
    subeSecili: (sube: string) => `${sube} seçili: POS oranında yalnız bu şubenin değişiklikleri listede. Öbür şubelerin POS oranı için şube seçicide Tümü'ne geçin.`,
    ileriTarihli: "İleri tarihli",
    kaldirilirsa: (deger: string) => `kaldırılırsa ${deger}`,
    kapaliAyaDokunuyor: (ad: string, ay: string) => `${ad} (${ay}): kapalı aya dokunuyor, önce dönemi açın`,
    kaldirEtiketi: (ad: string, ay: string) => `${ad} değişikliğini kaldır (${ay})`,
    bosBaslik: "Ay bazlı değişiklik yok",
    bosMetin: "Değerler ilk aydan beri aynı.",
    kaldirilsinMi: (ad: string, ay: string, deger: string) => `${ad} değişikliği (${ay}, ${deger}) kaldırılsın mı?`,
    kaldirmaMetni: (deger: string) => `O aydan sonraki değişikliğe kadar ${deger} geçer; o ayların rakamı yeniden hesaplanır.`,
    kaldir: "Değişikliği kaldır",
    kaldirildi: "Değişiklik kaldırıldı",
  },
  en: {
    baslik: "Monthly changes",
    aciklama:
      "Changes to the rates, the meal card, the social security (SGK) rates, the calculation rule version and the branches’ card terminal rate. When you remove a change, its months go back to the previous value; a change that affects a closed month can’t be removed.",
    ozet: (n) => cogul(n, "change", "changes"),
    ozetYok: "No changes",
    subeSecili: (sube) => `${sube} is selected: for the card terminal rate, only this branch’s changes are listed. For the card terminal rate of the other branches, switch to All branches in the branch selector.`,
    ileriTarihli: "Upcoming",
    kaldirilirsa: (deger) => `if removed: ${deger}`,
    kapaliAyaDokunuyor: (ad, ay) => `${ad} (${ay}): it affects a closed month, reopen the period first`,
    kaldirEtiketi: (ad, ay) => `Remove the change: ${ad} (${ay})`,
    bosBaslik: "No monthly changes",
    bosMetin: "The values have been the same since the first month.",
    kaldirilsinMi: (ad, ay, deger) => `Remove the change “${ad}” (${ay}, ${deger})?`,
    kaldirmaMetni: (deger) => `From that month until the next change, the value is ${deger}; the figures of those months are recalculated.`,
    kaldir: "Remove change",
    kaldirildi: "Change removed",
  },
});
