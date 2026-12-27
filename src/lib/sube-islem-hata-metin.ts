/**
 * Yönetim konsolunun şube işlemlerinin retleri iki dilde (src/server/actions/branches.ts: düzenleme, kasa kurma, ilk personel,
 * kasayı serbest bırakma, silme). Eylem Türkçesini fırlatır, İngilizcesi kayıt defterinden okunur (docs/DIL.md › Hatalar);
 * işlem geçmişi Türkçe kalır. Şube açmanın retleri sube-acma-metin.ts'te, şube ayarınınkiler sube-ayar-hata-metin.ts'te
 */

import { asilposDurumMetin } from "./asilpos/durum-metin";
import { hataTablosu } from "./dil/hata-kalip";
import { katalog } from "./dil/katalog";
import { POS_OFF_CONFIRM_PREFIX, posOffConfirmText } from "./pos/tills";

export const subeIslemHata = katalog("şube işlemi retleri", {
  tr: {
    profil: {
      yalnizFiziksel: "Ülke, iş türü, dil ve sahiplik yalnız fiziksel şubede",
      siteli: "Siteye bağlı şubenin ülkesi ve iş türü değişmez",
      kasaKullanimda: "Şubenin kasası kullanımda: ülke, para birimi ve iş türü değişmez",
      kimlikGerekli: "Önce şubenin işletme adını ve fiş başlığını yazın (Şube ayarları › İşletme adı ve fiş)",
      paraKaydi: "Şubede para kaydı var: ülke ve para birimi değişmez",
      katalog: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez",
      stokBelgesi: "Şubede mağaza stok belgesi var: ülke, para birimi ve iş türü değişmez",
      kasaKurulu: "Şubede kurulu kasa var: ülke ve para birimi değişmez (önce kasayı serbest bırakın)",
      kasaKuruluTip: "Şubede kurulu kasa var: iş türü değişmez (önce kasayı serbest bırakın)",
    },
    kasa: {
      kurulumYeri: "AsilPOS kurulumu yalnız açık fiziksel şubede",
      epostaGerekli: "Şubenin e-postasını yazın",
      gonderilemedi: "gönderilemedi",
      epostaKurulmamis: "E-posta gönderimi kurulu değil (RESEND_API_KEY)",
      personelYeri: "İlk personel yalnız açık fiziksel şubede ayarlanır",
      yalnizFiziksel: "Kasa yalnız fiziksel şubede olur",
      kuruluDegil: "Bu şubede kurulu kasa yok; serbest bırakılacak bir şey yok",
      adTam: "Onay için şubenin adını tam yazın",
      /** posOffConfirmText'in önekten sonrası (önek sunucunun işaretidir, ekranda görünmez) */
      asilpostanCikis: (sube: string) => posOffConfirmText(sube).slice(POS_OFF_CONFIRM_PREFIX.length).trim(),
    },
    silme: {
      onceKapatin: "Önce şubeyi kapatın",
      zatenSilinenlerde: (sube: string) => `${sube} zaten Silinenler'de`,
    },
  },
  en: {
    profil: {
      yalnizFiziksel: "Only a physical branch has a country, business type, language and ownership",
      siteli: "The country and business type of a branch linked to the website can’t be changed",
      kasaKullanimda: "The branch’s till is in use: the country, currency and business type can’t be changed",
      kimlikGerekli: "First enter the branch’s business name and receipt header (Branch settings › Business name and receipt)",
      paraKaydi: "The branch has money records: the country and currency can’t be changed",
      katalog: "The branch’s retail catalogue has products: the country, currency and business type can’t be changed",
      stokBelgesi: "The branch has shop stock documents: the country, currency and business type can’t be changed",
      kasaKurulu: "The branch has a till set up: the country and currency can’t be changed (release the till first)",
      kasaKuruluTip: "The branch has a till set up: the business type can’t be changed (release the till first)",
    },
    kasa: {
      kurulumYeri: "AsilPOS can be set up only in an open physical branch",
      epostaGerekli: "Enter the branch’s email",
      gonderilemedi: "it couldn’t be sent",
      epostaKurulmamis: "Email sending isn’t set up (RESEND_API_KEY)",
      personelYeri: "First staff can be set up only in an open physical branch",
      yalnizFiziksel: "Only a physical branch has a till",
      kuruluDegil: "This branch has no till set up; there is nothing to release",
      adTam: "Type the branch’s full name to confirm",
      asilpostanCikis: (sube) =>
        `${sube} has AsilPOS days or a switch-over day. Saving deletes the branch’s switch-over day, and the days that came from AsilPOS become a trial: their product sales aren’t counted. ${asilposDurumMetin.en.raporKalir} The figures of closed months may change.`,
    },
    silme: {
      onceKapatin: "Close the branch first",
      zatenSilinenlerde: (sube) => `${sube} is already in Deleted branches`,
    },
  },
});
hataTablosu(subeIslemHata);
