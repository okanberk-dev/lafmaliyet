/** Ayarlar › Asistan görüşmeleri sayfası (docs/DIL.md). Döküm, araç adları ve ses hizmetinin hatası kayıttaki gibi; an ve sayılar biçimlenmiş gelir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const gorusmeMetin = katalog("asistan görüşmeleri", {
  tr: {
    sayfa: {
      baslik: "Asistan görüşmeleri",
      aciklama: (gun: number) => `Sesli ve yazılı asistanla yapılan görüşmeler; ${gun} gün saklanır.`,
      ayrinti: "Kişi, kanal, süre, çağrılan araçlar ve ses hizmetinin kredisi. Dökümde yalnız yazılan ya da söylenen metin ve araçlar durur; ses kaydı saklanmaz.",
    },
    kanal: { sesli: "Sesli", yazili: "Yazılı" },
    sure: (dk: number, sn: number) => (dk ? `${dk} dk ${sn} sn` : `${sn} sn`),
    durum: { hata: "Hata", tamam: "Tamam" },
    gorusme: (an: string) => `Görüşme · ${an}`,
    kisiBilinmiyor: "Kişi bilinmiyor",
    kapat: "Kapat",
    hata: (neden: string) => `Hata: ${neden}`,
    kisi: "Kişi",
    asistan: "Asistan",
    araclar: (adlar: string) => `Araç: ${adlar}`,
    dokumYok: "Döküm yok.",
    liste: { baslik: "Görüşmeler", son: (n: string) => `Son ${n} görüşme` },
    sutun: { tarih: "Tarih", kisi: "Kişi", kanal: "Kanal", sure: "Süre", arac: "Araç", kredi: "Kredi", durum: "Durum" },
    bos: "Henüz görüşme yok. Asistan açılıp kullanıldıkça görüşmeler burada görünür (Ayarlar › Asistan).",
  },
  en: {
    sayfa: {
      baslik: "Assistant conversations",
      aciklama: (gun) => `Voice and text conversations with the assistant; kept for ${cogul(gun, "day", "days")}.`,
      ayrinti: "Person, channel, length, the tools it used and the voice service’s credits. The transcript holds only the text that was typed or said and the tools; no audio is kept.",
    },
    kanal: { sesli: "Voice", yazili: "Text" },
    sure: (dk, sn) => (dk ? `${dk} min ${sn} sec` : `${sn} sec`),
    durum: { hata: "Error", tamam: "Done" },
    gorusme: (an) => `Conversation · ${an}`,
    kisiBilinmiyor: "Unknown person",
    kapat: "Close",
    hata: (neden) => `Error: ${neden}`,
    kisi: "Person",
    asistan: "Assistant",
    araclar: (adlar) => `Tools: ${adlar}`,
    dokumYok: "No transcript.",
    liste: { baslik: "Conversations", son: (n) => `Last ${cogul(n, "conversation", "conversations")}` },
    sutun: { tarih: "Date", kisi: "Person", kanal: "Channel", sure: "Length", arac: "Tools", kredi: "Credits", durum: "Status" },
    bos: "No conversations yet. They appear here once the assistant is turned on and used (Settings › Assistant).",
  },
});
