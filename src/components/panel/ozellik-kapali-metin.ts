/** Seçili şubede kullanılmayan ekranın kartı (feature-off.tsx); başlığı ve nedeni çağıran verir */

import { katalog } from "@/lib/dil/katalog";

export const ozellikKapaliMetin = katalog("özellik kapalı", {
  tr: {
    acikSubeler: (adlar: string, n: number, kilitli: boolean) => `${adlar} ${n > 1 ? "şubelerinde" : "şubesinde"} açık.${kilitli ? "" : " O şubeyi seçince burada görünür."}`,
    hicbiriYonetici: "Hiçbir şubede açık değil. Şubeler › Şube ayarları › Özellikler'den açılır.",
    hicbiri: "Hiçbir şubede açık değil.",
    subeler: "Şubeler",
  },
  en: {
    acikSubeler: (adlar, n, kilitli) => `Open in ${adlar}.${kilitli ? "" : ` Choose ${n > 1 ? "one of those branches" : "that branch"} to see it here.`}`,
    hicbiriYonetici: "Not open in any branch. Turn it on in Branches › Branch settings › Features.",
    hicbiri: "Not open in any branch.",
    subeler: "Branches",
  },
});
