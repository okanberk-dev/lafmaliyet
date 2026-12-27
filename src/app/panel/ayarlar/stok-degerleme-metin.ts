import { katalog } from "@/lib/dil/katalog";

/** Ayarlar › Stok değerleme (stock-valuation.tsx): ilk giren ilk çıkar (FIFO) başlangıç ayı ve önizleme tablosu */
export const stokDegerlemeMetin = katalog("stok değerleme bölümü", {
  tr: {
    baslik: "Stok değerleme",
    ozet: (ay: string) => `FIFO · ${ay} ayından`,
    kapali: "Ay sonu fiyatı (FIFO kapalı)",
    aciklama: (ay: string) =>
      `Stok değerleme: İlk giren ilk çıkar (FIFO), ${ay} ayından itibaren. Önceki aylar ay sonu fiyatıyla kalır; başlangıcı geriye almak kapanmış ayların stok değerini ve kârını değiştirir.`,
    aciklamaKapali: "Stok değerleme: her ay ay sonu fiyatı (FIFO kapalı). Sayılan miktar ayın sonunda geçerli fiyatla değerlenir.",
    bilgi:
      "FIFO'da rafta kalan mal en son alınandır: sayılan miktar en yeni Paraşüt faturasından geriye doğru, her parça kendi faturasının birim fiyatıyla (KDV hariç) değerlenir; faturası bulunamayan kısım ay sonu fiyatıyla. Reçete ve menü maliyeti değişmez: son alış fiyatıyla kalır (yenileme maliyeti). Vergi: VUK m.274 FIFO'yu ve ağırlıklı ortalamayı kabul eder; resmi defterler muhasebecinin yöntemini izler.",
    subeNotu: (sube: string) =>
      `Önizleme ${sube} görünümü: şubenin sayımları ve şubeye seçilmiş faturalarıyla (işletme geneli faturalar İşletme geneli kayıtlar alanına göre). Yöntem firmanın ayarıdır, bütün şubelere uygulanır.`,
    alan: "Yöntem ve başlangıç ayı",
    ipucu: "Seçince önce / sonra aşağıda hemen görünür; Kaydet'e basınca kâr-zarar, sayım ve dışa aktarım bu yöntemle hesaplanır.",
    secenek: (ay: string) => `İlk giren ilk çıkar (FIFO), ${ay} ayından`,

    tablo: "Ay sonu stoğu: kayıtlı yöntem ve seçilen yöntem",
    ay: "Ay",
    simdi: "Şimdi",
    secilenle: "Seçilenle",
    karEtkisi: "Kâr etkisi",
    karEtkisiBilgi: "Kapanış stoğu artarsa o ayın mal maliyeti düşer, kâr artar; sonraki ayın açılışı da aynı kadar artar ve o ayın kârı düşer.",
    faturadan: "Faturadan",
    fifo: "FIFO",
    elle: "Elle",
    elleGirildi: "elle girildi",
    sayimYok: "Henüz sayım girilmiş ay yok; yöntem ilk sayımdan itibaren uygulanır.",

    degisenAy: (aylar: string[]) => `Değişen ay: ${aylar.join(", ")}.`,
    degismiyor: "Sayımı olan aylarda değer değişmiyor.",
    acilis: (ay: string, fark: string, kar: string) => `${ay} açılışı ${fark} (sayımı yok; o ayın kârı ${kar}).`,
    faturadanNotu: "Faturadan: FIFO tutarının Paraşüt faturalarıyla karşılanan kısmı; kalan ay sonu fiyatıyla.",

    degisiklikYok: "Değişiklik yok",
    vazgec: "Vazgeç",
    kaydet: "Kaydet",
    kaydediliyor: "Kaydediliyor…",
  },
  en: {
    baslik: "Stock valuation",
    ozet: (ay) => `FIFO · from ${ay}`,
    kapali: "Month-end price (FIFO is off)",
    aciklama: (ay) =>
      `Stock valuation: first in first out (FIFO), from ${ay}. Earlier months stay at the month-end price; moving the start back changes the stock value and profit of closed months.`,
    aciklamaKapali: "Stock valuation: the month-end price every month (FIFO is off). The counted quantity is valued at the price that applies at the end of the month.",
    bilgi:
      "With FIFO, what is left on the shelf was bought last: the counted quantity is valued back from the latest Paraşüt invoice, each part at its own invoice’s unit price (VAT excluded); any part without an invoice is valued at the month-end price. Recipe and menu costs don’t change: they stay at the last purchase price (replacement cost). Tax: article 274 of the Turkish tax procedure law (VUK) accepts FIFO and the weighted average; the official books follow your accountant’s method.",
    subeNotu: (sube) =>
      `This preview is for ${sube}: it uses the branch’s stock counts and the invoices assigned to it (business-wide invoices follow the Company-wide records setting). The method is a setting of the company and applies to all branches.`,
    alan: "Method and start month",
    ipucu: "The figures before and after show below as soon as you choose; after you press Save, profit and loss, the stock count and the export use this method.",
    secenek: (ay) => `First in first out (FIFO), from ${ay}`,

    tablo: "Month-end stock: the saved method and the chosen method",
    ay: "Month",
    simdi: "Now",
    secilenle: "With your choice",
    karEtkisi: "Effect on profit",
    karEtkisiBilgi: "If closing stock goes up, that month’s cost of goods goes down and its profit goes up; the next month’s opening stock goes up by the same amount and that month’s profit goes down.",
    faturadan: "From invoices",
    fifo: "FIFO",
    elle: "Typed in",
    elleGirildi: "typed in",
    sayimYok: "No month has a stock count yet; the method applies from the first count.",

    degisenAy: (aylar) => `${aylar.length === 1 ? "Month that changes" : "Months that change"}: ${aylar.join(", ")}.`,
    degismiyor: "The value doesn’t change in the months that have a stock count.",
    acilis: (ay, fark, kar) => `Opening stock of ${ay}: ${fark} (no stock count; that month’s profit: ${kar}).`,
    faturadanNotu: "From invoices: the part of the FIFO amount covered by Paraşüt invoices; the rest is at the month-end price.",

    degisiklikYok: "No changes",
    vazgec: "Cancel",
    kaydet: "Save",
    kaydediliyor: "Saving…",
  },
});
