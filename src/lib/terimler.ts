/**
 * Terimler sözlüğü (TERİM-1): panelde sade Türkçeye çevrilemeyen ya da kısa kalması gereken terimlerin açıklaması, TEK
 * KAYNAK. Ekranda `<Terim ad="…">` (src/components/ui/terim.tsx) sözcüğü kesik alt çizgiyle gösterir; üzerine gelince
 * (masaüstü), dokununca (telefon) ya da klavyeyle odaklanınca buradaki açıklama açılır. Panel asistanının bilgi
 * tabanındaki docs/TERIMLER.md bu dosyadan üretilir (`npm run asistan:bilgi`; `terimlerBelgesi`), elle yazılmaz.
 *
 * Yazım kuralı: 1–2 cümle, sade Türkçe, "ne işe yarar, sizin için ne demek". Geliştirici dili (anahtar, alan, kip adı)
 * yok; "lafmaliyet" ve "ladmin" geçmez. Açıklama balonu ve ekran okuyucu aynı metni okur. Terim bir ekranda tekrarlanırsa
 * yalnız ilk geçişi işaretlenir.
 *
 * Saf modül: tarayıcıda da okunur; sunucuya özgü hiçbir şey içe aktarmaz.
 */

/** Sözlükteki bölümler (belgede ve asistanda bu sırayla; ekran adı) */
export const TERIM_BOLUMLERI = ["Menünün kaynağı", "Hesap kuralı", "Stok", "Paraşüt", "Kasa raporu", "İşlem geçmişi"] as const;
export type TerimBolumu = (typeof TERIM_BOLUMLERI)[number];

export interface TerimTanimi {
  /** Terimin yazılışı (belgede başlık; ekranda `<Terim>` çocuğu verilmezse bu görünür) */
  ad: string;
  /** Kısa açıklama: ne işe yarar, sizin için ne demek (1–2 cümle) */
  aciklama: string;
  bolum: TerimBolumu;
  /** İngilizce gören kişiye (docs/DIL.md) */
  en: { ad: string; aciklama: string };
}

/** Terim kimliği (küçük harf) → tanım. Kimlik `<Terim ad="…">`'ın değeridir; yazım hatası tip denetiminde düşer */
export const TERIMLER = {
  "geçiş dönemi": {
    ad: "Geçiş dönemi",
    aciklama:
      "Menünün siteden panele taşındığı ara dönemdir. Kasa hem sitedeki ürünleri hem panelden eklediğiniz yeni ürünleri alır; hiçbir şey kaybolmaz ve istediğiniz an eski düzene dönebilirsiniz.",
    bolum: "Menünün kaynağı",
    en: {
      ad: "Transition period",
      aciklama:
        "The period while the menu moves from the website to the panel. The till takes both the products on the website and the new ones you add in the panel; nothing is lost and you can go back whenever you like.",
    },
  },
  "geçiş raporu": {
    ad: "Geçiş raporu",
    aciklama:
      "Kasanın “şimdi panele geçsek ne olur?” diye yaptığı deneme karşılaştırmasıdır. Hiçbir şeyi değiştirmez; yalnız panelle kasadaki ürünlerin tuttuğunu ya da tutmadığını gösterir.",
    bolum: "Menünün kaynağı",
    en: {
      ad: "Transition report",
      aciklama:
        "The till’s trial comparison: “what would happen if we switched to the panel now?” It changes nothing; it only shows which products match between the panel and the till.",
    },
  },
  engel: {
    ad: "Engel",
    aciklama: "Menüyü tamamen panele almayı durduran sorundur; örneğin aynı ürünün iki ayrı kayıtta olması. Engel çözülmeden geçiş yapılmaz.",
    bolum: "Menünün kaynağı",
    en: {
      ad: "Blocker",
      aciklama:
        "A problem that stops the menu from moving to the panel completely, such as the same product in two records. The switch waits until it is solved.",
    },
  },
  "hesap kuralı sürümü": {
    ad: "Hesap kuralı sürümü",
    aciklama:
      "Rakamların hangi yöntemle hesaplanacağını ay ay seçtiğiniz numaradır. Sürüm 1 bugünkü yöntemdir; yeni sürüm yalnız seçtiğiniz aydan itibaren geçerli olur, kapanmış aylar değişmez.",
    bolum: "Hesap kuralı",
    en: {
      ad: "Calculation rule version",
      aciklama:
        "The number that sets, month by month, how the figures are calculated. Version 1 is today’s method; a new version applies only from the month you choose, and closed months do not change.",
    },
  },
  "tek kuruş": {
    ad: "Tek kuruş politikası",
    aciklama:
      "Her tutarın kuruşa yuvarlanması ve toplamların bu yuvarlanmış tutarlardan oluşmasıdır. Satırların toplamı ile toplam hep birbirini tutar; ay kârı birkaç kuruş değişebilir.",
    bolum: "Hesap kuralı",
    en: {
      ad: "Single rounding policy",
      aciklama:
        "Every amount is rounded to the kuruş and totals are the sum of the rounded amounts. Lines and totals always agree; a month’s profit may change by a few kuruş.",
    },
  },
  "yasal bordro": {
    ad: "Yasal bordro",
    aciklama:
      "Personel giderinin, bordrodaki gerçek kesintilerle (SGK, gelir ve damga vergisi) hesaplanmasıdır. Asgari ücretin üstündeki maaşlarda personel gideri bugünkünden yüksek çıkabilir.",
    bolum: "Hesap kuralı",
    en: {
      ad: "Statutory payroll",
      aciklama:
        "Staff cost calculated with the real payroll deductions (social security, income tax and stamp duty). For salaries above the minimum wage, staff cost may be higher than today.",
    },
  },
  "sürekli stok": {
    ad: "Sürekli stok",
    aciklama:
      "Stoğun ay sonu sayımını beklemeden gün gün izlenmesidir: sayımdaki miktara faturayla giren mal eklenir, satılan ürünlerin reçetesine göre düşen çıkarılır. Elinizde ne kaldığını her gün görürsünüz.",
    bolum: "Stok",
    en: {
      ad: "Perpetual stock",
      aciklama:
        "Stock followed day by day without waiting for the month-end count: goods received on invoices are added to the count, and what recipes use for each sale is taken off. You see what is left every day.",
    },
  },
  FIFO: {
    ad: "İlk giren ilk çıkar (FIFO)",
    aciklama:
      "Önce alınan malın önce satıldığı varsayılır. Rafta kalan mal en son alınanlardır; değeri de o alımların fatura fiyatıyla hesaplanır.",
    bolum: "Stok",
    en: {
      ad: "First in, first out (FIFO)",
      aciklama:
        "Goods bought first are assumed to be sold first. What is left on the shelf is the latest purchases, valued at the price on their invoices.",
    },
  },
  "ortalama maliyet": {
    ad: "Ortalama maliyet",
    aciklama:
      "Eldeki malın birim fiyatının, miktara göre ortalamasıdır. Yalnız bilgi içindir: stoktan çıkış yine en eski alımın fiyatıyla hesaplanır.",
    bolum: "Stok",
    en: {
      ad: "Average cost",
      aciklama:
        "The average unit price of the goods in stock, weighted by quantity. For information only: stock still leaves at the price of the oldest purchase.",
    },
  },
  "bekleyen girişler": {
    ad: "Bekleyen girişler",
    aciklama:
      "Faturada görünen ama stoğa henüz girmemiş kalemlerdir. Nedeni yanında yazar (ör. hammaddeye bağlı değil); çözülünce kendi gününe girer.",
    bolum: "Stok",
    en: {
      ad: "Pending receipts",
      aciklama:
        "Items that are on an invoice but not yet in stock. The reason is shown next to each one (e.g. not linked to an ingredient); once solved, it enters stock on its own day.",
    },
  },
  çarpan: {
    ad: "Çarpan",
    aciklama:
      "Faturadaki 1 birimin kaç hammadde birimi ettiğidir: 1 kg = 1000 gr, 1 L = 1000 ml, 1 koli = 12 adet gibi. Alınan miktar bununla hesaplanır, birim fiyat da buna bölünür.",
    bolum: "Paraşüt",
    en: {
      ad: "Multiplier",
      aciklama:
        "How many ingredient units 1 unit on the invoice makes: 1 kg = 1000 g, 1 L = 1000 ml, 1 case = 12 pieces. The quantity bought is worked out with it, and the unit price is divided by it.",
    },
  },
  "kör sayım": {
    ad: "Kör sayım",
    aciklama:
      "Kasiyer çekmecedeki parayı, “olması gereken” rakamı görmeden önce sayıp kilitler; fark ancak sayım kilitlendikten sonra görünür. Böylece sayım rakama uydurulamaz.",
    bolum: "Kasa raporu",
    en: {
      ad: "Blind count",
      aciklama:
        "The cashier counts the cash in the drawer and locks the count before seeing the expected figure; the difference shows only after that. The count cannot be adjusted to fit the figure.",
    },
  },
  yazarkasa: {
    ad: "Yazarkasa",
    aciklama:
      "Vergi için satışı kaydeden resmi (mali) cihazdır. Gün sonunda o günün toplam satışını gösteren Z raporunu basar; Z no, o raporun sıra numarasıdır, fişin numarası değildir.",
    bolum: "Kasa raporu",
    en: {
      ad: "Cash register (ÖKC)",
      aciklama:
        "The official fiscal device that records sales for tax. At the end of the day it prints the Z report with the day’s total sales; the Z number is that report’s number, not a receipt number.",
    },
  },
  devir: {
    ad: "Devir",
    aciklama: "Önceki günün kapanış nakdinin ertesi günün açılışı olarak aktarılmasıdır. Açılış devirle tutmuyorsa arada kayıtsız para girmiş ya da çıkmış olabilir.",
    bolum: "Kasa raporu",
    en: {
      ad: "Carry-over",
      aciklama:
        "The previous day’s closing cash becomes the next day’s opening cash. If the opening does not match, money may have gone in or out without a record.",
    },
  },
  "asistan aracılığıyla": {
    ad: "Asistan aracılığıyla",
    aciklama:
      "İşlemi kişi, panel asistanının hazırladığı kartla yaptı; kaç kez sorulduğu yanında yazar (sorulmadan, bir onayla, iki onayla). Kayıt yine o kişinin adına yazılır; asistan kendi başına hiçbir şey değiştirmez.",
    bolum: "İşlem geçmişi",
    en: {
      ad: "Via the assistant",
      aciklama:
        "The person did this with a card prepared by the panel assistant; the line also says how many times they were asked (without asking, confirmed once, confirmed twice). The record is still in that person’s name; the assistant changes nothing on its own.",
    },
  },
} as const satisfies Record<string, TerimTanimi>;

export type TerimAdi = keyof typeof TERIMLER;

/** Terimin tanımı; bilinmeyen kimlik null (ekran açıklamasız düz metin gösterir) */
export function terimTanimi(ad: string): TerimTanimi | null {
  return Object.hasOwn(TERIMLER, ad) ? TERIMLER[ad as TerimAdi] : null;
}

/** Terimin dildeki yazılışı ve açıklaması; bilinmeyen kimlik null */
export function terimMetni(ad: string, dil: string | null | undefined): { ad: string; aciklama: string } | null {
  const t = terimTanimi(ad);
  return t && dil === "en" ? t.en : t;
}

/** docs/TERIMLER.md'nin ilk bölümü ve kullanımı (belgenin başlığından önce asistana okunur) */
const BELGE_BASI = `# Terimler (panelde üzerine gelince açılan açıklamalar)

Panelde sade Türkçeye çevrilemeyen ya da kısa kalması gereken sözcükler kesik alt çizgiyle yazılır. Üzerine gelince (bilgisayarda), dokununca (telefonda) ya da klavyeyle odaklanınca kısa açıklaması açılır; Esc kapatır. Aşağıda hepsi ekran bölümüne göre sıralıdır. Bu belge \`src/lib/terimler.ts\`'den üretilir (\`npm run asistan:bilgi\`), elle değiştirilmez; açıklamayı değiştirmek için o dosya düzenlenir.
`;

/**
 * docs/TERIMLER.md'nin tam metni (bölüm başına `##`, terim başına madde). `scripts/asistan-bilgi.ts` yazar,
 * tests/terimler.test.ts dosyanın güncelliğini sınar
 */
export function terimlerBelgesi(): string {
  const parts = [BELGE_BASI];
  for (const bolum of TERIM_BOLUMLERI) {
    const items = Object.values(TERIMLER as Record<string, TerimTanimi>).filter((t) => t.bolum === bolum);
    if (!items.length) continue;
    parts.push(`## ${bolum}\n\n${items.map((t) => `- **${t.ad}:** ${t.aciklama} (İngilizce ekranda: ${t.en.ad})`).join("\n")}\n`);
  }
  return parts.join("\n");
}
