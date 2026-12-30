/** Bağlantı yokken açılan okutma sayfasının sözleri (docs/MAGAZA-STOK.md › Bağlantı yokken açılış) */

import { katalog } from "../dil/katalog";

interface OkutmaKabuguMetinleri {
  cevrimdisi: string;
  /** Belgede daha önce okutulanlar neden görünmüyor */
  oncekiler: string;
  geldi: string;
  /** Bitir, Tamamla ve öbür düğmeler yalnız tam sayfada */
  geldiAciklama: string;
  ac: string;
  yok: string;
  yeniden: string;
  /** Belgenin toplamı bilinmezken satırdaki adet */
  buTelefonda: (n: number) => string;
  /** Sayfanın kendi adresi yazılarak açıldı */
  dogrudan: string;
  panel: string;
  /** Bildirimin düğmesi */
  gor: string;
}

export const okutmaKabuguMetin = katalog<OkutmaKabuguMetinleri>("bağlantı yokken okutma sayfası", {
  tr: {
    cevrimdisi: "Bağlantı yok, okutmaya devam edebilirsiniz: okutmalar bu telefonda saklanır, bağlantı gelince kendiliğinden gider",
    oncekiler: "Belgede daha önce okutulanlar ve toplamlar bağlantı gelince görünür",
    geldi: "Bağlantı geldi",
    geldiAciklama: "Bitirmek ve öbür işlemler için sayfanın tamamını açın",
    ac: "Sayfanın tamamını aç",
    yok: "Bağlantı yok ve bu belge bu telefonda daha önce açılmamış. Bağlantı gelince yeniden deneyin",
    yeniden: "Yeniden dene",
    buTelefonda: (n) => `Bu telefonda ${n.toLocaleString("tr-TR")}`,
    dogrudan: "Bu sayfa, okutma sırasında bağlantı kesilirse kendiliğinden açılır",
    panel: "Panele git",
    gor: "Gör",
  },
  en: {
    cevrimdisi: "You are offline and can keep scanning: scans are saved on this phone and sent once you are back online",
    oncekiler: "Earlier scans and totals will show once you are back online",
    geldi: "You are back online",
    geldiAciklama: "Open the full page to finish and for everything else",
    ac: "Open full page",
    yok: "You are offline and this document has not been opened on this phone before. Try again once you are back online",
    yeniden: "Try again",
    buTelefonda: (n) => `${n.toLocaleString("en-GB")} on this phone`,
    dogrudan: "This page opens by itself if the connection drops while scanning",
    panel: "Go to the panel",
    gor: "View",
  },
});
