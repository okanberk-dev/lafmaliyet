/** Ayarlar › Asistan görüşmeleri sayfası (docs/DIL.md). Döküm, araç adları ve ses hizmetinin hatası kayıttaki gibi; an ve sayılar biçimlenmiş gelir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const gorusmeMetin = katalog("asistan görüşmeleri", {
  tr: {
    sayfa: {
      baslik: "Asistan görüşmeleri",
      aciklama: (gun: number) => `Sesli ve yazılı asistanla yapılan görüşmeler; ${gun} gün saklanır.`,
      ayrinti: "Kişi, kanal, süre, çağrılan araçlar ve ses hizmetinin bildirdiği tutar. İş süresi, sözünüzün bitişinden panelin yanıtına kadar geçen ortalama süredir. Dökümde yalnız yazılan ya da söylenen metin ve araçlar durur; ses kaydı saklanmaz.",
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
    sutun: { tarih: "Tarih", kisi: "Kişi", kanal: "Kanal", sure: "Süre", arac: "Araç", isSuresi: "İş süresi", kredi: "Kredi", tutar: "Tutar", durum: "Durum" },
    /** "1,2 sn · 3 iş · 1 hata" */
    isler: (sn: string, kac: string, hata: string | null) => [`${sn} sn`, `${kac} iş`, hata ? `${hata} hata` : null].filter(Boolean).join(" · "),
    bos: "Henüz görüşme yok. Asistan açılıp kullanıldıkça görüşmeler burada görünür (Ayarlar › Asistan).",
  },
  en: {
    sayfa: {
      baslik: "Assistant conversations",
      aciklama: (gun) => `Voice and text conversations with the assistant; kept for ${cogul(gun, "day", "days")}.`,
      ayrinti: "Person, channel, length, the tools it used and the amount the voice service reports. Job time is the average time from the end of what you said to the panel’s reply. The transcript holds only the text that was typed or said and the tools; no audio is kept.",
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
    sutun: { tarih: "Date", kisi: "Person", kanal: "Channel", sure: "Length", arac: "Tools", isSuresi: "Job time", kredi: "Credits", tutar: "Cost", durum: "Status" },
    isler: (sn, kac, hata) => [`${sn} sec`, cogul(kac, "job", "jobs"), hata ? cogul(hata, "error", "errors") : null].filter(Boolean).join(" · "),
    bos: "No conversations yet. They appear here once the assistant is turned on and used (Settings › Assistant).",
  },
});
