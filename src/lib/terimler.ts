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
}

/** Terim kimliği (küçük harf) → tanım. Kimlik `<Terim ad="…">`'ın değeridir; yazım hatası tip denetiminde düşer */
export const TERIMLER = {
  "geçiş dönemi": {
    ad: "Geçiş dönemi",
    aciklama:
      "Menünün siteden panele taşındığı ara dönemdir. Kasa hem sitedeki ürünleri hem panelden eklediğiniz yeni ürünleri alır; hiçbir şey kaybolmaz ve istediğiniz an eski düzene dönebilirsiniz.",
    bolum: "Menünün kaynağı",
  },
  "geçiş raporu": {
    ad: "Geçiş raporu",
    aciklama:
      "Kasanın “şimdi panele geçsek ne olur?” diye yaptığı deneme karşılaştırmasıdır. Hiçbir şeyi değiştirmez; yalnız panelle kasadaki ürünlerin tuttuğunu ya da tutmadığını gösterir.",
    bolum: "Menünün kaynağı",
  },
  engel: {
    ad: "Engel",
    aciklama: "Menüyü tamamen panele almayı durduran sorundur; örneğin aynı ürünün iki ayrı kayıtta olması. Engel çözülmeden geçiş yapılmaz.",
    bolum: "Menünün kaynağı",
  },
  "hesap kuralı sürümü": {
    ad: "Hesap kuralı sürümü",
    aciklama:
      "Rakamların hangi yöntemle hesaplanacağını ay ay seçtiğiniz numaradır. Sürüm 1 bugünkü yöntemdir; yeni sürüm yalnız seçtiğiniz aydan itibaren geçerli olur, kapanmış aylar değişmez.",
    bolum: "Hesap kuralı",
  },
  "tek kuruş": {
    ad: "Tek kuruş politikası",
    aciklama:
      "Her tutarın kuruşa yuvarlanması ve toplamların bu yuvarlanmış tutarlardan oluşmasıdır. Satırların toplamı ile toplam hep birbirini tutar; ay kârı birkaç kuruş değişebilir.",
    bolum: "Hesap kuralı",
  },
  "yasal bordro": {
    ad: "Yasal bordro",
    aciklama:
      "Personel giderinin, bordrodaki gerçek kesintilerle (SGK, gelir ve damga vergisi) hesaplanmasıdır. Asgari ücretin üstündeki maaşlarda personel gideri bugünkünden yüksek çıkabilir.",
    bolum: "Hesap kuralı",
  },
  "sürekli stok": {
    ad: "Sürekli stok",
    aciklama:
      "Stoğun ay sonu sayımını beklemeden gün gün izlenmesidir: sayımdaki miktara faturayla giren mal eklenir, satılan ürünlerin reçetesine göre düşen çıkarılır. Elinizde ne kaldığını her gün görürsünüz.",
    bolum: "Stok",
  },
  FIFO: {
    ad: "İlk giren ilk çıkar (FIFO)",
    aciklama:
      "Önce alınan malın önce satıldığı varsayılır. Rafta kalan mal en son alınanlardır; değeri de o alımların fatura fiyatıyla hesaplanır.",
    bolum: "Stok",
  },
  "ortalama maliyet": {
    ad: "Ortalama maliyet",
    aciklama:
      "Eldeki malın birim fiyatının, miktara göre ortalamasıdır. Yalnız bilgi içindir: stoktan çıkış yine en eski alımın fiyatıyla hesaplanır.",
    bolum: "Stok",
  },
  "bekleyen girişler": {
    ad: "Bekleyen girişler",
    aciklama:
      "Faturada görünen ama stoğa henüz girmemiş kalemlerdir. Nedeni yanında yazar (ör. hammaddeye bağlı değil); çözülünce kendi gününe girer.",
    bolum: "Stok",
  },
  çarpan: {
    ad: "Çarpan",
    aciklama:
      "Faturadaki 1 birimin kaç hammadde birimi ettiğidir: 1 kg = 1000 gr, 1 L = 1000 ml, 1 koli = 12 adet gibi. Alınan miktar bununla hesaplanır, birim fiyat da buna bölünür.",
    bolum: "Paraşüt",
  },
  "kör sayım": {
    ad: "Kör sayım",
    aciklama:
      "Kasiyer çekmecedeki parayı, “olması gereken” rakamı görmeden önce sayıp kilitler; fark ancak sayım kilitlendikten sonra görünür. Böylece sayım rakama uydurulamaz.",
    bolum: "Kasa raporu",
  },
  yazarkasa: {
    ad: "Yazarkasa",
    aciklama:
      "Vergi için satışı kaydeden resmi (mali) cihazdır. Gün sonunda o günün toplam satışını gösteren Z raporunu basar; Z no, o raporun sıra numarasıdır, fişin numarası değildir.",
    bolum: "Kasa raporu",
  },
  devir: {
    ad: "Devir",
    aciklama: "Önceki günün kapanış nakdinin ertesi günün açılışı olarak aktarılmasıdır. Açılış devirle tutmuyorsa arada kayıtsız para girmiş ya da çıkmış olabilir.",
    bolum: "Kasa raporu",
  },
  "asistan aracılığıyla": {
    ad: "Asistan aracılığıyla",
    aciklama:
      "İşlemi kişi, panel asistanının hazırladığı onay kartında Onayla'ya basarak yaptı. Kayıt yine o kişinin adına yazılır; asistan kendi başına hiçbir şey değiştirmez.",
    bolum: "İşlem geçmişi",
  },
} as const satisfies Record<string, TerimTanimi>;

export type TerimAdi = keyof typeof TERIMLER;

/** Terimin tanımı; bilinmeyen kimlik null (ekran açıklamasız düz metin gösterir) */
export function terimTanimi(ad: string): TerimTanimi | null {
  return Object.hasOwn(TERIMLER, ad) ? TERIMLER[ad as TerimAdi] : null;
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
    parts.push(`## ${bolum}\n\n${items.map((t) => `- **${t.ad}:** ${t.aciklama}`).join("\n")}\n`);
  }
  return parts.join("\n");
}
