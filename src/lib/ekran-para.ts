/**
 * Ekranların para birimi boyutu (P3; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md › Şube tipine
 * göre ekranlar › Para birimi). Panel bugün her tutarı Türk lirasıyla yazar (src/lib/format.ts `tl`, `tl2`, `tlUnit`,
 * `money` ve elle yazılmış "₺"). Para birimi Türk lirası olmayan bir şube açıldığında ekranlar biçimleyiciye kademeli
 * geçecek (P5, P8, P10); geçiş sürerken o şubede HİÇBİR ekran şubenin tutarını "₺" ile göstermesin diye her panel ekranı
 * bu kayıtta üç sınıftan birindedir:
 *
 *   parasiz  Tutar göstermez ve yazmaz (vardiya, kontrol listeleri, kullanıcılar). Her şubede açık.
 *   para     Tutar gösterir ya da yazar ve henüz biçimleyiciye geçmedi. Yabancı para birimli şubede KAPALI: menüde
 *            yok, adresle açılırsa "Bu ekran bu şubenin para biriminde henüz gösterilmiyor" der, yazan eylemleri
 *            reddedilir (src/server/ekran-tipi.ts paraAcikOlmali, ekranAcikOlmali).
 *   hazir    Biçimleyiciye geçti; yabancı şubede açık. Kasa raporu (P8a), Onaylar ve Teslim defteri, kafede Bugün (P8),
 *            Genel bakış, Satışlar ve Gelir-gider (P10a), Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme (P10b) ile mağazanın
 *            Ürünler, Ürün bul (KP-23), Stok özeti (KP-24a) ve sayım (KP-24b: farkın değeri) ekranları (PARA_HAZIR).
 *            Ekranı biçimleyiciye geçiren iş onu buraya taşır ve sekme çubuğuna seçili şubenin para birimini verir.
 *            "hazir" ekranın eylemi para birimi kapısından geçer (paraAcikOlmali reddetmez): Türk lirası değeri yazan
 *            eylem yabancı şubeyi kendisi reddeder (P10a: ürün açma, Gelir-gider hücresi, kâr hedefi), kayıt yazan
 *            eylem kaydın şubesinin para birimine bakar (P10b: src/server/para.ts ayniParaKaydi).
 *
 * Bu, şube tipine göre ekranların (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR) ÜSTÜNE gelen ikinci boyuttur: ikisi aynı
 * yerlerde uygulanır (menü ağacı, alt menü, komut paleti ve kayıt araması, bölüm sekmeleri, sayfanın sunucu kapısı
 * tipKapisi, eylemler, kapalı ekranın şube düğmeleri). Bir ekran hem tipçe hem para birimince kapalıysa tipin metni
 * gelir. "Tümü", online kanal ve ana para birimli şubeler (Tuzla, Marina) seçiliyken bu boyut hiçbir şeyi değiştirmez.
 *
 * Sınıf kod okunarak verildi: ekranın ve kullandığı yerel kodun (simge düzeyinde içe aktarma ağacı) tl ailesine ulaşıp
 * ulaşmadığı ya da "₺" / " TL" yazıp yazmadığı (tests/ekran-para.test.ts aynı taramayı her "parasiz" ekranda koşar).
 * Emin olunamayan ekran "para"dır; kayıtta olmayan adres yabancı şubede kapalı sayılır (fail-closed).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { Dil } from "./dil";
import { ekranParaMetin } from "./ekran-para-metin";
import { kararHata } from "./karar-hata-metin";
import { ANA_PARA_BIRIMI, isTuruOf, tipliEkran, type SubeTipi } from "./sube-tipi";

export type EkranParaSinifi = "parasiz" | "para" | "hazir";

export interface EkranParaKaydi {
  /** Eylemin ret metnindeki ad ("Aylık harcamalar bu şubenin para biriminde henüz kullanılamıyor") */
  ad: string;
  sinif: EkranParaSinifi;
  /**
   * İşletme geneli (şubesiz) kayıtların ekranı: cari, tedarikçi, ödemeler ve alış faturaları. Bu kayıtlar Türk lirası
   * sayılır ve bir şubenin para birimine çevrilmez; ekran sınıfından bağımsız olarak yabancı para birimli şubede KAPALI
   * kalır. "hazir"a geçmesi yetmez: açılması ayrı karar ister (işletme geneli kaydın yabancı şubedeki karşılığı)
   */
  isletmeGeneli?: true;
  /**
   * Mağaza şubesindeki (perakende) sınıfı, kafeninkinden başkaysa (KP-56): Bugün mağazada parasız içerikle çizilir (para
   * biçimleyen kartı yok; src/app/panel/bugun/page.tsx › bugunKartlari), yabancı para birimli mağazada da açık. Kaçak raporu
   * mağazada hazır (PN13: mağazanın sayımlarından, şubenin para biriminde), kafede "para". Yalnız şubenin tipi verilince
   * (`ekranParadaAcik`'in üçüncü bağımsız değişkeni) geçerli; tip bilinmiyorsa `sinif`
   */
  perakende?: EkranParaSinifi;
}

/**
 * Panelin her ekranı (src/app/panel altındaki her sayfa; anahtar Next'in yol kalıbı, `[id]` tek bölüm). Menüdeki ve
 * paletteki her hedef bu kalıplardan birine düşer (tests/ekran-para.test.ts). Yönetim konsolu (/yonetim) şube seçmez,
 * kapsam dışı
 */
export const EKRAN_PARA_SINIFI: Readonly<Record<string, EkranParaKaydi>> = {
  // Genel
  // Genel bakış (P10a): Türkiye'de bugünkü gibi; yabancı para birimli şubede sade görünüm (POS cirosu, günlük ortalama,
  // kasa ve harcama artışı içgörüleri, günlük ciro; şubenin para biriminde). Türk KDV'si, bordro ve işletme geneli Türk lirası kayıtlarıyla
  // kurulan kartlar (net satış, kâr, ay sonu, ödemeler, nakit planı, uyarılar) orada çizilmez (src/lib/yabanci-rapor.ts)
  "/panel": { ad: "Genel bakış", sinif: "hazir" },
  // Kafede para birimine hazır (P8): şubelerin günü, içgörüler ve kasa satırları şubenin para biriminde; ödemeler kartı
  // (işletme geneli Türk lirası) yabancı şubede çizilmez, kapalı ekrana götüren iş satırı düşer (bugun/logic.ts
  // bugunKartlari, acikIsler). Mağazada (perakende şube) parasız (KP-56; docs/BUGUN.md › Mağaza şubesinde): yabancı para
  // birimli mağazada para biçimleyen kart çizilmez; mağaza kartı yalnız sayı ve bağlantı
  "/panel/bugun": { ad: "Bugün", sinif: "hazir", perakende: "parasiz" },
  // Onaylar: her kart isteğin şubesinin para biriminde (`birim`; "Tümü"de yan yana, toplanmaz). Reçete, fiyat önerisi ve
  // karaoke menünün Türk lirası fiyatıyladır: yabancı para birimli şubede o bölümler çizilmez (onaylar/page.tsx)
  "/panel/onaylar": { ad: "Onaylar", sinif: "hazir" },
  // Kasa raporu (P8a): tutarlar kasanın şubesinin para biriminde (SayfaParasi, seciliPara; KES tam şilin), tl ailesi yok.
  // ModPOS, site satırı ve AsilPOS fotoğraf okuması Türkiye'nin (satır içi para-ağacı istisnaları)
  "/panel/kasa": { ad: "Kasa raporu", sinif: "hazir" },
  // Teslim defteri: satır kendi şubesinin, toplam para biriminin (teslim.ts ledgerByCurrency; lira ile şilin toplanmaz)
  "/panel/kasa/teslim": { ad: "Teslim defteri", sinif: "hazir" },
  "/panel/kasa/fiyatlar": { ad: "Kasadaki fiyatlar", sinif: "para" },
  "/panel/vardiya": { ad: "Vardiya", sinif: "parasiz" },
  // Kafe
  "/panel/siparisler": { ad: "Siparişler", sinif: "para" },
  "/panel/karaoke": { ad: "Karaoke", sinif: "para" },
  "/panel/karaoke/doluluk": { ad: "Karaoke doluluğu", sinif: "para" },
  "/panel/kontrol": { ad: "Kontrol listeleri", sinif: "parasiz" },
  "/panel/kontrol/[id]": { ad: "Kontrol listesi", sinif: "parasiz" },
  "/panel/kontrol/gecmis": { ad: "Kontrol geçmişi", sinif: "parasiz" },
  "/panel/kontrol/duzenle": { ad: "Kontrol listelerini düzenle", sinif: "parasiz" },
  "/panel/kontrol/duzenle/[id]": { ad: "Kontrol listesini düzenle", sinif: "parasiz" },
  "/panel/hatirlaticilarim": { ad: "Hatırlatıcılarım", sinif: "parasiz" },
  // Eski adres: Kasa raporu'nun kapalı günlerine yönlenir (kapı oradadır)
  "/panel/ozel-gunler": { ad: "Özel günler", sinif: "parasiz" },
  // Menü
  "/panel/urunler": { ad: "Ürünler & kârlılık", sinif: "para" },
  "/panel/urunler/[id]": { ad: "Ürün kartı", sinif: "para" },
  "/panel/urunler/fiyatlar": { ad: "Fiyatlar", sinif: "para" },
  "/panel/urunler/kasada": { ad: "Kasada var, panelde yok", sinif: "para" },
  "/panel/urunler/site": { ad: "Site menüsü", sinif: "para" },
  "/panel/hammaddeler": { ad: "Hammaddeler", sinif: "para" },
  "/panel/receteler": { ad: "Reçete defteri", sinif: "para" },
  // Stok
  "/panel/sayim": { ad: "Stok sayımı", sinif: "para" },
  "/panel/sayim/eldeki": { ad: "Eldeki stok", sinif: "para" },
  "/panel/sayim/gecmis-donem": { ad: "Geçmiş dönem sayımı", sinif: "para" },
  "/panel/sayim/mal-girisi": { ad: "Mal girişi", sinif: "para" },
  "/panel/sayim/tahmini": { ad: "Tahmini stok", sinif: "parasiz" },
  // Mağazanın sayımı (KP-48a): tutar göstermez (kör sayım; yalnız sayılan adet)
  "/panel/magaza/sayim": { ad: "Sayım", sinif: "parasiz" },
  "/panel/magaza/sayim/yeni": { ad: "Sayım aç", sinif: "parasiz" },
  // Önceki sayımları toplama: yalnız ürün ve adet
  "/panel/magaza/sayim/topla": { ad: "Önceki sayımları topla", sinif: "parasiz" },
  // Sayım ekranı (KP-24b): yöneticiye farkın para değeri şubenin para biriminde (degerYaz › fiyatMetni › paraBicimi; KES tam
  // şilin), tl ailesi yok. Sayan ve müdür tutar görmez. Yabancı para birimli mağazada da açık (sayım orada da yapılır)
  "/panel/magaza/sayim/[id]": { ad: "Sayım", sinif: "hazir" },
  // Dosyadan açılış sayımı (KP-48c): yalnız satır, adet ve an (kör sayım)
  "/panel/magaza/sayim/[id]/dosya": { ad: "Dosyadan sayım", sinif: "parasiz" },
  // Mal kabul ve stok çıkışı (KP-49): yalnız okutulan adet; fiyat, maliyet ve stok bakiyesi yok
  "/panel/magaza/mal-kabul": { ad: "Mal kabul", sinif: "parasiz" },
  "/panel/magaza/mal-kabul/yeni": { ad: "Mal kabul aç", sinif: "parasiz" },
  "/panel/magaza/mal-kabul/[id]": { ad: "Mal kabul", sinif: "parasiz" },
  "/panel/magaza/mal-kabul/[id]/dosya": { ad: "Mal kabule dosyadan ekle", sinif: "parasiz" },
  "/panel/magaza/stok-cikisi": { ad: "Stok çıkışı", sinif: "parasiz" },
  "/panel/magaza/stok-cikisi/yeni": { ad: "Stok çıkışı aç", sinif: "parasiz" },
  "/panel/magaza/stok-cikisi/[id]": { ad: "Stok çıkışı", sinif: "parasiz" },
  // İç depolar ve depo transferi: depo adları, okutulan adet ve (yetkiliye) depodaki ürün ve adet sayısı; para yok
  "/panel/magaza/depolar": { ad: "Depolar", sinif: "parasiz" },
  "/panel/magaza/depolar/[id]": { ad: "Deponun bölümleri", sinif: "parasiz" },
  "/panel/magaza/bolumler": { ad: "Mağazanın bölümleri", sinif: "parasiz" },
  "/panel/magaza/bolumler-arasi": { ad: "Bölümler arası taşıma", sinif: "parasiz" },
  "/panel/magaza/depo-transferi": { ad: "Depo transferi", sinif: "parasiz" },
  "/panel/magaza/depo-transferi/yeni": { ad: "Transfer aç", sinif: "parasiz" },
  "/panel/magaza/depo-transferi/[id]": { ad: "Depo transferi", sinif: "parasiz" },
  // Mağazanın kataloğu (KP-23): fiyatlar şubenin para biriminde (paraBicimi; KES tam şilin), tl ailesi yok
  "/panel/magaza/urunler": { ad: "Ürünler", sinif: "hazir" },
  "/panel/magaza/urunler/yeni": { ad: "Yeni ürün", sinif: "hazir" },
  "/panel/magaza/urunler/[id]": { ad: "Ürün", sinif: "hazir" },
  // Toplu içe aktarma (KP-21): fiyatlar şubenin para biriminde (fiyatMetni), dosyalar sunucuda yazılır
  "/panel/magaza/urunler/ice-aktar": { ad: "İçe aktar", sinif: "hazir" },
  "/panel/magaza/urun-bul": { ad: "Ürün bul", sinif: "hazir" },
  "/panel/magaza/etiket": { ad: "Etiketler", sinif: "hazir" },
  // Stok özeti (KP-24a): miktarlar ve (yalnız yöneticide) stoğun değeri şubenin para biriminde (fiyatMetni › paraBicimi; KES
  // tam şilin), tl ailesi yok. Yabancı para birimli mağazada da açık: değer kartı biçimleyiciyle çizilir (Ürünler'in kuralı)
  "/panel/magaza/stok": { ad: "Stok özeti", sinif: "hazir" },
  // Zayi & ikram (P10b): kayıtlar adetle (tutar yok), günlük pano her şubede aynı. Yabancı para birimli kafede aylık
  // özetin malzeme maliyeti ve ikramın menü değeri (Türk lirası reçete ve ürün fiyatı) çizilmez, kasanın ödenmez tutarı
  // şubenin para biriminde; geç kayıt ve silme isteği Onaylar'a gider. Mağazada tipçe kapalı
  "/panel/zayi": { ad: "Zayi & ikram", sinif: "hazir" },
  "/panel/tutarlilik": { ad: "Tutarlılık", sinif: "para" },
  // Satış
  // Satışlar (P10a): yabancı şubede ay bilgisi ve elle satış satırları şubenin para biriminde; ürün eşleştirme, maliyet,
  // komisyon ve kâr çizilmez (Türk lirası fiyatlı katalog; P7). Ürün açan eylem yabancı şubeyi kendisi reddeder
  "/panel/satislar": { ad: "Satışlar", sinif: "hazir" },
  "/panel/komisyonlar": { ad: "Komisyon & hakediş", sinif: "para" },
  "/panel/analiz": { ad: "Analiz & senaryo", sinif: "para" },
  // Alış & gider
  "/panel/faturalar": { ad: "Faturalar", sinif: "para", isletmeGeneli: true },
  "/panel/tedarikciler": { ad: "Tedarikçiler", sinif: "para", isletmeGeneli: true },
  "/panel/tedarikciler/[cari]": { ad: "Cari hesap", sinif: "para", isletmeGeneli: true },
  // Sabit giderler (P10b): yabancı para birimli şubede yalnız şubenin kendi sabit giderleri ve yatırımları, şubenin para
  // biriminde (girildiği gibi; KES tam şilin). Maaşlar (Türkiye bordrosu), kira stopajı, başabaş (brüt marj Türk lirası
  // mal maliyetinden) ve işletme geneli giderler orada çizilmez; kirada ev sahibi, resmi kira, KDV ve stopaj alanları sorulmaz.
  // Eylemler kaydın şubesinin para birimine bakar (src/server/para.ts ayniParaKaydi)
  "/panel/giderler": { ad: "Sabit giderler", sinif: "hazir" },
  // Aylık harcamalar (P10b): yabancı para birimli şubede yalnız şubenin kendi harcamaları, şubenin para biriminde. Faturalar,
  // cari borçlar ve işletme geneli harcamalar (Türk lirası) orada çizilmez; eylemler kaydın şubesinin para birimine bakar
  "/panel/harcamalar": { ad: "Aylık harcamalar", sinif: "hazir" },
  "/panel/personel": { ad: "Maaşlar", sinif: "para" },
  "/panel/personel/avans": { ad: "Personel avansları", sinif: "para" },
  "/panel/personel/belgeler": { ad: "Personel belgeleri", sinif: "parasiz" },
  // Kâr & ödemeler
  // Gelir-gider (P10a, P11): yabancı şubede salt okunur tablo (ciro KDV dahil ve hariç, açık gün, şubenin kendi sabit gider
  // ve harcamaları, kayıtlı giderlerle kâr); mal maliyeti, bordro, stopaj ve komisyon çizilmez. Elle hücre (setPnlCell)
  // yabancı şubede reddedilir
  "/panel/gelir-gider": { ad: "Gelir-gider", sinif: "hazir" },
  "/panel/hatirlaticilar": { ad: "Ödemeler", sinif: "para", isletmeGeneli: true },
  "/panel/hatirlaticilar/nakit": { ad: "Nakit planı", sinif: "para" },
  // Sade Vergi (14 Aralık 2026): firma geneli Türk lirası vergisi; yurt dışı şubenin vergisi değil (docs/VERGI.md)
  "/panel/vergi": { ad: "Vergi", sinif: "para", isletmeGeneli: true },
  // Raporlar
  // Şube karşılaştırma (P10b'de "para" kaldı): Türkiye şubelerini yan yana koyar (KDV hariç ciro, Türk lirası reçete
  // maliyeti, bordro payı); yabancı para birimli şube bu karşılaştırmaya girmez (P4), tek sütunlu tablo anlamsız; lira ile
  // şilin aynı tabloda toplanmaz (P11'de de "para"da kaldı)
  "/panel/raporlar": { ad: "Şube karşılaştırma", sinif: "para" },
  // İşçilik / ciro (P10b'de "para" kaldı): personel maliyeti Türkiye bordrosuyla (SGK, gelir vergisi; Maaşlar "para"),
  // ciro KDV hariç. Yabancı şubenin işçilik maliyeti hesaplanmıyor (ülkeye göre bordro yok; P11'de de "para"da kaldı)
  "/panel/raporlar/iscilik": { ad: "İşçilik / ciro", sinif: "para" },
  // Kaçak raporu: kafede "para" (P10b'de kaldı): Türk lirası reçete ve hammadde maliyetiyle stok sayımı (Stok sayımı
  // "para") ve kasa satış kalemleri (P12). Mağazada hazır (PN13, K-13): rapor mağazanın sayımlarından (kasanın beklenen
  // stoğuyla fark, ürünün alış maliyetiyle), şubenin para biriminde (raporlar/kacak/magaza.tsx; KES tam şilin), tl ailesi yok
  "/panel/raporlar/kacak": { ad: "Kaçak raporu", sinif: "para", perakende: "hazir" },
  // Kayıp önleme (P10b): kasa farkı, kör sayım, ikram ve indirim şubenin kasa raporlarından, şubenin para biriminde.
  // Yabancı para birimli şubede zayi ve ikram kayıtlarının malzeme maliyeti (Türk lirası reçete) çizilmez; kayıt sayısı kalır
  "/panel/raporlar/kayip": { ad: "Kayıp önleme", sinif: "hazir" },
  // Ayarlar ve hesap
  "/panel/ayarlar": { ad: "Ayarlar", sinif: "para" },
  // Asistanın kayıtlı yanıtları: tutarlar asistanın yazdığı gibi "₺" ile (asistan yabancı şubede tutar yazmaz: P6 kapısı,
  // src/lib/cikti-para.ts; tutar metinlerinin biçimleyiciye geçişi P8)
  "/panel/ayarlar/asistan-gorusmeleri": { ad: "Asistan görüşmeleri", sinif: "para" },
  "/panel/kullanicilar": { ad: "Kullanıcılar & roller", sinif: "parasiz" },
  "/panel/subeler": { ad: "Şubeler", sinif: "parasiz" },
  // Şube ayarları: para gösteren kartı yok; kasa raporu alıcıları kartının deneme e-postası yabancı şubede çizilmez
  "/panel/subeler/[id]": { ad: "Şube ayarları", sinif: "parasiz" },
  "/panel/sube-ekleme": { ad: "Şube ekleme", sinif: "parasiz" },
  "/panel/parasut": { ad: "Paraşüt", sinif: "para" },
  "/panel/yardim": { ad: "Yardım", sinif: "parasiz" },
  "/panel/yardim/personel": { ad: "Yardım", sinif: "parasiz" },
  "/panel/hesap": { ad: "Hesabım", sinif: "parasiz" },
  "/panel/kapsam-disi": { ad: "Ekran kapalı", sinif: "parasiz" },
};

/**
 * Biçimleyiciye geçmiş ekranların kalıpları: mağazanın Ürünler, Ürün bul (KP-23), Stok özeti (KP-24a) ve sayım (KP-24b)
 * ekranları, Bugün (P8), Kasa raporu (P8a), Onaylar ve Teslim defteri, Genel bakış, Satışlar ve Gelir-gider (P10a), Sabit giderler, Aylık harcamalar,
 * Zayi & ikram ve Kayıp önleme (P10b)
 */
export const PARA_HAZIR: readonly string[] = Object.entries(EKRAN_PARA_SINIFI)
  .filter(([, k]) => k.sinif === "hazir")
  .map(([kalip]) => kalip);

const KALIPLAR = Object.keys(EKRAN_PARA_SINIFI).map((kalip) => ({ kalip, bolumler: kalip.split("/") }));

/** Adresin yol kalıbı (sorgu, kare ve sondaki eğik çizgi atılır; `[id]` tek bölüme uyar); kayıtta yoksa undefined */
export function ekranKalibi(href: string): string | undefined {
  const path = href.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");
  const bolumler = path.split("/");
  const uyan = KALIPLAR.filter((k) => k.bolumler.length === bolumler.length && k.bolumler.every((b, i) => b === bolumler[i] || (b.startsWith("[") && b.endsWith("]") && bolumler[i] !== "")));
  // Sabit bölüm kalıbı önce: /panel/kontrol/gecmis, /panel/kontrol/[id]'ye düşmez
  return uyan.sort((a, b) => a.bolumler.filter((x) => x.startsWith("[")).length - b.bolumler.filter((x) => x.startsWith("[")).length)[0]?.kalip;
}

/** Adresin kaydı (kayıtta olmayan adres: undefined) */
export function ekranParaKaydi(href: string): EkranParaKaydi | undefined {
  const k = ekranKalibi(href);
  return k ? EKRAN_PARA_SINIFI[k] : undefined;
}

/** Para birimi ana para birimi mi (yoksa ya da tanınmıyorsa "Tümü", online kanal, eski satır: ana para birimi sayılır) */
export function anaParaBiriminde(para: string | null | undefined): boolean {
  return !para || para === ANA_PARA_BIRIMI;
}

/**
 * Kaydın şubenin tipindeki sınıfı: mağaza şubesinde (perakende) `perakende` sınıfı varsa o (KP-56: Bugün), yoksa ve tip
 * bilinmiyorsa `sinif`
 */
export function ekranParaSinifi(k: EkranParaKaydi, tip?: SubeTipi | null): EkranParaSinifi {
  return k.perakende && tip && isTuruOf(tip.businessType) === "perakende" ? k.perakende : k.sinif;
}

/**
 * Ekran şubenin para biriminde açık mı. `para` seçili tek şubenin para birimi (src/lib/branch-features.ts
 * kapsamParaBirimi); "Tümü"de, online kanalda ve ana para birimli şubede (Tuzla, Marina) null ya da TRY: her ekran açık.
 * Yabancı para birimli şubede yalnız "parasiz" ve işletme geneli olmayan "hazir" ekran açık; kayıtta olmayan adres kapalı.
 * `tip` verilirse (seçili şubenin tipi) mağaza şubesinin sınıfı geçerli (`ekranParaSinifi`; KP-56: Bugün yabancı para
 * birimli mağazada parasız açık; P8: kafede hazır); verilmezse kafenin sınıfı
 */
export function ekranParadaAcik(href: string, para: string | null | undefined, tip?: SubeTipi | null): boolean {
  if (anaParaBiriminde(para)) return true;
  const k = ekranParaKaydi(href);
  if (!k || k.isletmeGeneli) return false;
  return ekranParaSinifi(k, tip) !== "para";
}

/** Para birimince kapalı ekranın başlığı (sayfa; FeatureOff) */
export const PARA_KAPALI_BASLIK = ekranParaMetin.tr.baslik;

/** Kapalı ekranın, açık olduğu şube kalmadığında (yalnız yabancı şubeler varken) açıklaması; `dil` kişinin dili */
export function paraKapaliNedeni(href: string, dil: Dil = "tr"): string {
  const m = ekranParaMetin(dil);
  return ekranParaKaydi(href)?.isletmeGeneli ? m.isletmeGeneli : m.lirayla;
}

/** Para birimince kapalı ekranın eylem reddi ("Aylık harcamalar bu şubenin para biriminde henüz kullanılamıyor") */
/** `dil` "en": ekranın kendi İngilizce adı, yoksa "This screen" (eylemlerin reddi menüdeki adı da bilir: src/server/ekran-tipi.ts) */
export function paraKapaliHatasiMetni(href: string, dil: Dil = "tr"): string {
  if (dil === "en") return kararHata.en.ekranParadaKapali(tipliEkran(href)?.en ?? kararHata.en.buEkran);
  return kararHata.tr.ekranParadaKapali(ekranParaKaydi(href)?.ad ?? kararHata.tr.buEkran);
}
