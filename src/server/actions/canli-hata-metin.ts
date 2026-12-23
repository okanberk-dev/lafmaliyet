/**
 * Çevrilmiş ortak parçaların çağırdığı eylemlerin iletileri (docs/DIL.md › Hata iletileri): bu cihazda uyarılar kartı
 * (push.ts), şube görünümü (branch-view.ts), süren karaoke uyarısının düğmeleri (karaoke.ts) ve şube seçici (branches.ts)
 */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const canliEylemMetin = katalog("canlı eylemler", {
  tr: {
    bildirim: {
      anahtar: "Geçersiz anahtar",
      servisTaninmadi: "Bu tarayıcının bildirim servisi tanınmadı",
      kullaniciYok: "Kullanıcı bulunamadı",
      cihazKayitliDegil: "Bu cihaz bildirimlere kayıtlı değil; önce bildirimleri açın",
      gonderilemedi: "Bildirim gönderilemedi; birazdan yeniden deneyin",
      cihazYok: "Kayıtlı cihaz yok; önce bu cihazda bildirimleri açın",
    },
    gorunum: {
      ekran: "Bilinmeyen ekran",
      gorunum: "Bilinmeyen görünüm",
      secim: "Bilinmeyen seçim",
      hesaptaYok: "Bu ekran hesabınızda yok",
    },
  },
  en: {
    bildirim: {
      anahtar: "Invalid key",
      servisTaninmadi: "This browser’s notification service isn’t recognised",
      kullaniciYok: "User not found",
      cihazKayitliDegil: "This device isn’t registered for notifications; turn on notifications first",
      gonderilemedi: "The notification couldn’t be sent; try again in a little while",
      cihazYok: "No device is registered; turn on notifications on this device first",
    },
    gorunum: {
      ekran: "Unknown screen",
      gorunum: "Unknown view",
      secim: "Unknown choice",
      hesaptaYok: "Your account doesn’t have this screen",
    },
  },
});

/** Türkçesi eylemin kendi yerinde sabit duran iletiler (tests/dil-auth.test.ts ikisinin aynı kaldığını denetler) */
export const canliHata = katalog("canlı eylem hataları", {
  tr: {
    karaoke: {
      oturumYok: "Oturum bulunamadı; sayfayı yenileyin",
      iptal: "İptal edilmiş rezervasyon uzatılamaz",
      cokUzun: "En fazla 12 saat uzatılabilir",
      kapatilanSaat: "Kapatılan saatler uzatılmaz; açmak için satırdaki “Kaldır”ı kullanın",
      baskaSube: "Karaoke bu şubede kullanılmıyor",
    },
    subeKilitli: "Şubeniz yönetici tarafından belirlendi; başka şubeye geçemezsiniz",
  },
  en: {
    karaoke: {
      oturumYok: "The session wasn’t found; reload the page",
      iptal: "A cancelled booking can’t be extended",
      cokUzun: "It can be extended by at most 12 hours",
      kapatilanSaat: "Closed hours can’t be extended; to open them use “Remove” on their row",
      baskaSube: "Karaoke isn’t used at this branch",
    },
    subeKilitli: "Your branch was set by an admin; you can’t switch to another branch",
  },
});

hatalariKaydet(canliHata);
