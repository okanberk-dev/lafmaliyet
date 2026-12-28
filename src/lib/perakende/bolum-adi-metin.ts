/**
 * Yeni bölüm adının metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Bölüm adları): sayım açarken, sayarken ve kamera
 * penceresinde aynı alan. Adın hata cümleleri ./depo-bolumu-metin.ts'tedir. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";

export interface BolumAdiMetinleri {
  /** Listenin ilk seçeneği */
  yeni: string;
  ad: string;
  ornek: string;
  ekleVeSec: string;
  ekleniyor: string;
  vazgec: string;
  oneriler: string;
  /** Yazılan ad kayıtlı bir bölüm */
  zatenVar: (ad: string) => string;
  arsivde: (ad: string) => string;
  geriAlSec: string;
  benzer: (ad: string) => string;
  evet: (ad: string) => string;
  ayri: (ad: string) => string;
  eklendi: (ad: string) => string;
  /** Ad alanı açıkken okutuldu */
  okutulmadi: string;
  /** Okutma yapılmayan sayfada (sayım açma, bölümler, toplama) ad kutusunda okutuldu */
  kodAlinmadi: string;
  /** "Sayımı aç" denirken yazılı ad bitmedi; adın kendisi eklenmiş olabilir, nedeni ad kutusunun altındadır */
  adYarim: string;
  /** Yazılı ad eklendi, ardından sayım açılamadı; nedeni arkasına yazılır */
  adEklendi: string;
  /** Bağlantı yok ya da yanıt gelmedi; ad okutmalarla gider */
  sonraGider: (ad: string) => string;
  /** Sayarken kalemle ad düzeltme */
  adiDuzelt: (ad: string) => string;
  yeniAdi: string;
  kaydet: string;
}

export const bolumAdiMetinleri = katalog<BolumAdiMetinleri>("bölüm adı", {
  tr: {
    yeni: "Yeni bölüm",
    ad: "Bölümün adı",
    ornek: "Koridor 1",
    ekleVeSec: "Ekle ve seç",
    ekleniyor: "Ekleniyor",
    vazgec: "Vazgeç",
    oneriler: "Önceki raf notlarından",
    zatenVar: (ad) => `“${ad}” zaten var, seçildi`,
    arsivde: (ad) => `“${ad}” arşivde. Geri alıp seçelim mi?`,
    geriAlSec: "Geri al ve seç",
    benzer: (ad) => `Bunu mu demek istediniz: “${ad}”?`,
    evet: (ad) => `Evet, “${ad}”`,
    ayri: (ad) => `Hayır, “${ad}” ayrı bölüm`,
    eklendi: (ad) => `“${ad}” eklendi ve seçildi`,
    okutulmadi: "Yazılmadı: önce bölümün adını kaydedin, sonra yeniden okutun",
    kodAlinmadi: "Okutulan barkod ada yazılmadı",
    adYarim: "Sayım açılmadı: önce yukarıdaki bölüm adını bitirin",
    adEklendi: "Bölüm eklendi, sayım açılırken sorun çıktı",
    sonraGider: (ad) => `“${ad}” seçildi, bağlantı gelince kaydedilir; okutmaya devam edebilirsiniz`,
    adiDuzelt: (ad) => `${ad}: adını değiştir`,
    yeniAdi: "Yeni adı",
    kaydet: "Kaydet",
  },
  en: {
    yeni: "New section",
    ad: "Section name",
    ornek: "Aisle 1",
    ekleVeSec: "Add and select",
    ekleniyor: "Adding",
    vazgec: "Cancel",
    oneriler: "From earlier shelf notes",
    zatenVar: (ad) => `“${ad}” already exists, selected`,
    arsivde: (ad) => `“${ad}” is archived. Restore and select it?`,
    geriAlSec: "Restore and select",
    benzer: (ad) => `Did you mean “${ad}”?`,
    evet: (ad) => `Yes, “${ad}”`,
    ayri: (ad) => `No, “${ad}” is a separate section`,
    eklendi: (ad) => `“${ad}” added and selected`,
    okutulmadi: "Not recorded: save the section name first, then scan again",
    kodAlinmadi: "The scanned barcode was not added to the name",
    adYarim: "The count was not opened: finish the section name above first",
    adEklendi: "The section was added; something failed while opening the count",
    sonraGider: (ad) => `“${ad}” is selected and will be saved when the connection is back; you can keep scanning`,
    adiDuzelt: (ad) => `${ad}: rename`,
    yeniAdi: "New name",
    kaydet: "Save",
  },
});
