/**
 * Mağaza ve yurt dışı şubelerinin hesap kurallarında söylenen cümleler (magaza-yetkileri.ts). Kabuk da içe aktarır: mağazanın
 * büyük ret kataloğundan (hata-metin.ts) ayrı durur. Türkçesi fırlatılır, İngilizcesini `cozHata` bulur
 */

import { hataTablosu } from "../dil/hata-kalip";
import { katalog } from "../dil/katalog";

export const magazaHesapMetni = katalog("mağaza hesabı kuralları", {
  tr: {
    subesizKalamaz: (ad: string) => `${ad} mağaza ya da yurt dışı şubesi: hesabı şubesiz kalamaz. Başka bir şube seçin ya da hesabı pasif yapın`,
    subesizYeni: "Personelin şubesini seçin: açık şubelerin hepsi mağaza ya da yurt dışı şubesi, şubesiz hesap hiçbirini göremez",
    yazilmaz: (ad: string) => `${ad} mağaza ya da yurt dışı şubesi; hesabınız bu şubeye bağlı değil, yazamazsınız`,
    kayit: (ad: string) => `Bu kayıt ${ad} şubesinin; hesabınız bu şubeye bağlı değil`,
  },
  en: {
    subesizKalamaz: (ad) => `${ad} is a store or a branch abroad: its account can't be left without a branch. Choose another branch or deactivate the account`,
    subesizYeni: "Choose the staff member's branch: every open branch is a store or a branch abroad, and an account with no branch can't see any of them",
    yazilmaz: (ad) => `${ad} is a store or a branch abroad; your account isn't linked to it, so you can't save there`,
    kayit: (ad) => `This record belongs to ${ad}; your account isn't linked to that branch`,
  },
});

hataTablosu(magazaHesapMetni);
