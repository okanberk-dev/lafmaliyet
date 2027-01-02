/**
 * Bölüm sayımının ekran metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Bölüm sayımı; kalıp depo-bolumu-metin.ts): sayım
 * açma, okutma, Bitir ve onay. Hata cümleleri hata-metin.ts › belge.bolumSayimi'nde. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import type { BulunamayanCevabi, HesapDisi, KalanCevabi } from "./bolum-sayimi";
import type { AcikSayimDurumu } from "./stok-belgesi";

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const urunler = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;
const adetler = (n: number) => `${en(n)} ${n === 1 ? "piece" : "pieces"}`;
const okutmalar = (n: number) => `${en(n)} ${n === 1 ? "scan" : "scans"}`;
/** Eksi işareti tire değil: −2 */
const trE = (n: number) => (n < 0 ? `−${tr(-n)}` : tr(n));
const enE = (n: number) => (n < 0 ? `−${en(-n)}` : en(n));
/** Farkın yazımı: +3, −2 */
const trF = (n: number) => (n > 0 ? `+${tr(n)}` : trE(n));
const enF = (n: number) => (n > 0 ? `+${en(n)}` : enE(n));

/** Sayanın gördüğü bölüm durumu; `baslanmadi`: sayılacak, okutması yok */
export type GorunenBolumDurumu = "baslanmadi" | "sayiliyor" | "bitti" | "bos" | "sayilmadi";

export interface BolumSayimiMetinleri {
  ad: string;
  /** Belge başlığı ve listeler: "Bölüm sayımı: Raf A, Raf B" */
  adli: (adlar: string) => string;
  ac: {
    aciklama: string;
    bolumler: string;
    hepsi: string;
    hicbiri: string;
    not: string;
    /** Malı çıkmış, belgesi tamamlanmamış transfer sayımdan sonra bir kez daha düşer */
    transfer: string;
    secin: string;
    /** Depo seçiliyken her kapsamın altında */
    kapsam: { tam: string; kategori: string; bolum: string };
    tamNotu: string;
    buBolumuSay: string;
  };
  /** Bölümde sayılan adet; null: bölüm sayılmadı */
  bolumAdedi: (ad: string, adet: number | null) => string;
  adetToplami: (adet: number) => string;
  /** Açık sayım varken yenisi açılamaz: hangi adım bekleniyor. `sayim`: sayımın adı, kendi sayfasında `buSayim` */
  acikVar: Record<AcikSayimDurumu, (sayim: string) => string>;
  buSayim: string;
  /** Ardından: süren sayımda birlikte sayma, öbürlerinde bölümün ne zaman seçileceği */
  birlikte: string;
  bolumAcarken: string;
  okut: {
    soru: string;
    soruAciklama: string;
    /** Bölüm seçilmeden okutuldu: yazılmadı */
    once: string;
    /** Uzun aradan sonra yeniden sorulur */
    aradan: string;
    bolumEkle: string;
    bolumEkleAciklama: string;
    baslik: string;
    aciklama: string;
    durum: Record<GorunenBolumDurumu, string>;
    bitti: string;
    yenidenSay: string;
    /** Düğmenin erişilebilir adı */
    bittiAd: (ad: string) => string;
    bolumsuzOkutma: (n: number) => string;
    disOkutma: (ad: string, n: number) => string;
    bolumunuSec: string;
    sayimaEkle: string;
  };
  yeniden: {
    baslik: string;
    aciklama: string;
    okutuldu: string;
    yok: string;
    yokDenildi: string;
    geriAl: string;
    yokAd: (ad: string) => string;
  };
  bitir: {
    baslik: string;
    aciklama: string;
    bos: string;
    sayilmadi: string;
    yanitlayin: string;
    yenidenBekliyor: string;
    /** Bitirmek iki adımdır: ilki yazıldı, ikincisi düştü (uyarının önüne yazılır) */
    yanitlarYazildi: string;
  };
  onay: {
    aciklama: string;
    bolumDurumu: Record<"bos" | "sayilmadi", string>;
    toplam: {
      yerlesen: string;
      fazla: string;
      eksik: string;
      kalan: string;
      /** Yalnız Mağaza'da: hangi bölümden çıktığı bilinmeyen mal */
      cikis: string;
      deger: (urun: number, adet: number) => string;
      yok: string;
      kalanGor: string;
      otekiler: string;
    };
    yeniden: {
      baslik: (n: number) => string;
      aciklama: string;
      bastanSay: string;
      cikar: string;
      hepsiniSec: string;
      eskiOkutma: (n: number) => string;
      sorBaslik: (n: number) => string;
      sorAciklama: string;
      cikarBaslik: (n: number) => string;
      cikarAciklama: string;
    };
    bulunamayan: {
      baslik: (urun: number, adet: number) => string;
      aciklama: string;
      cevap: Record<BulunamayanCevabi, string>;
      oneri: string;
      /** Sıfırla'nın ve öbürlerinin deponun toplamına etkisi, seçimden önce */
      etki: (fark: number) => string;
      etkisiz: string;
      satir: (ad: string, adet: number) => string;
      /** Yalnız Mağaza'da: bölümün adedi bölümsüz bir sayımdan eski, orada daha az okutuldu */
      azOkutuldu: (ad: string, kayitli: number, sayilan: number) => string;
      gelen: (n: number) => string;
      /** Ürün başına yanıt: genel yanıta uyar */
      genel: string;
      urunBasina: string;
      urunYaniti: (ad: string) => string;
    };
    kalan: {
      baslik: string;
      aciklama: (urun: number, adet: number) => string;
      cevap: Record<KalanCevabi, string>;
      cevapAciklama: Record<KalanCevabi, string>;
    };
    baska: {
      baslik: (n: number) => string;
      aciklama: string;
      satir: (fark: number, ad: string, kayitli: number) => string;
      bolumuEkle: (ad: string) => string;
      oradaSay: (ad: string) => string;
      isaret: (n: number) => string;
      sorAciklama: string;
      /** Sayım okutmaya açıldı, ardından bölüm eklenemedi (bildirimin başlığı) */
      acildiEklenemedi: string;
    };
    satirlar: {
      baslik: string;
      bolum: (kayitli: number, sayilan: number) => string;
      /** Okutmadan sonra mal girip çıktıysa: sayılanın hesabın anındaki karşılığı */
      simdi: (n: number) => string;
      bulunamadi: (kayitli: number) => string;
      birakildi: (kayitli: number) => string;
      cikmis: (n: number) => string;
      bolumsuzden: (n: number) => string;
      bolumsuzEksi: (n: number) => string;
      degismez: string;
      degisir: (once: number, sonra: number, fark: number) => string;
      bolumsuzKalan: (n: number) => string;
      /** Yalnız Mağaza'da: birkaç bölüm sayılırken kasada hareket gördü */
      hareket: string;
      degismeyen: (n: number) => string;
      sigmayan: (n: number) => string;
      daha: (n: number) => string;
      hepsiniGoster: string;
      yanitBekliyor: string;
      bastanSayilmali: string;
      gorunenYok: string;
    };
    disarida: Record<HesapDisi, string>;
    /** Okutulup hesap dışı kalan ürünler: onaydan önce bakılır */
    girmeyen: { baslik: (n: number) => string; aciklama: string; isaret: (n: number) => string };
    kasadaYok: string;
    kasaYanitsiz: string;
    cikarilan: { baslik: (n: number) => string; aciklama: string; geriAl: string; geriAlAd: (ad: string) => string };
    engel: { yeniden: string; bulunamayan: string; kalan: string };
    isaretleyin: string;
    pencere: {
      yerlesen: (urun: number, adet: number) => string;
      fark: (eksik: number, fazla: number) => string;
      kalan: (urun: number, adet: number) => string;
      oteki: string;
    };
  };
}

export const bolumSayimiMetinleri = katalog<BolumSayimiMetinleri>("bölüm sayımı", {
  tr: {
    ad: "Bölüm sayımı",
    adli: (adlar) => `Bölüm sayımı: ${adlar}`,
    ac: {
      aciklama: "Deponun yalnız seçtiğiniz raflarını sayın; öteki raflar olduğu gibi kalır",
      bolumler: "Sayılacak bölümler",
      hepsi: "Hepsini seç",
      hicbiri: "Seçimi kaldır",
      not: "Bugün sayacağınız bütün bölümleri işaretleyin; bu sayım kasaya işlenmeden yenisi açılamaz",
      transfer: "Önce açık transferleri tamamlayın: sayım onaylandıktan sonra tamamlanan transferin malı stoktan iki kez düşebilir",
      secin: "Sayılacak en az bir bölüm seçin",
      kapsam: { tam: "Deponun bütün rafları", kategori: "Bu kategorilerin bütün bölümleri", bolum: "Yalnız seçtiğiniz bölümler, öteki bölümler değişmez" },
      tamNotu: "Aynı ürün iki raftaysa ikisini de bu sayımda okutun; sonraki sayım bu yerdeki adedin yerine geçer",
      buBolumuSay: "Bu bölümü say",
    },
    bolumAdedi: (ad, adet) => (adet === null ? `${ad}: sayılmadı` : `${ad}: ${tr(adet)} adet`),
    adetToplami: (adet) => `Toplam: ${tr(adet)} adet`,
    acikVar: {
      sayiliyor: (sayim) => `Aynı yere ikinci sayım açılmaz: ${sayim} sürüyor, ona katılın`,
      kasada: (sayim) => `Aynı yere yeni sayım açılamaz: ${sayim} kasada, farkı hesaplanıyor`,
      incelemede: (sayim) => `Aynı yere yeni sayım açılamaz: ${sayim} yetkilinin onayını bekliyor`,
      onaylandi: (sayim) => `Aynı yere yeni sayım açılamaz: ${sayim} onaylandı, kasanın uygulaması bekleniyor`,
    },
    buSayim: "bu sayım",
    birlikte: "Herkes kendi telefonuyla kendi bölümünü okutur",
    bolumAcarken: "Bölüm, yeni sayımı açarken seçilir",
    okut: {
      soru: "Hangi bölümü sayıyorsunuz?",
      soruAciklama: "Okuttuğunuz her ürün seçtiğiniz bölüme yazılır",
      once: "Yazılmadı: önce saydığınız bölümü seçin",
      aradan: "Son okutmanızın üzerinden yarım saat geçti: hâlâ aynı bölümde misiniz?",
      bolumEkle: "Bölüm ekle",
      bolumEkleAciklama: "Sayıma eklenecek bölümü seçin",
      baslik: "Sayılan bölümler",
      aciklama: "Yalnız bu bölümler değişir; deponun öteki bölümlerine dokunulmaz",
      durum: { baslanmadi: "başlanmadı", sayiliyor: "sayılıyor", bitti: "bitti", bos: "boş", sayilmadi: "sayılmadı" },
      bitti: "Bitti",
      yenidenSay: "Saymaya devam et",
      bittiAd: (ad) => `${ad} bitti`,
      bolumsuzOkutma: (n) => `Bölümü yazılmamış ${tr(n)} adet var: hangi bölümde sayıldığını seçin`,
      disOkutma: (ad, n) => `${ad} bu sayımda yok ama orada ${tr(n)} adet okutuldu: bölümü sayıma ekleyin ya da okutmaları başka bölüme alın`,
      bolumunuSec: "Bölümünü seç",
      sayimaEkle: "Sayıma ekle",
    },
    yeniden: {
      baslik: "Baştan sayılacak ürünler",
      aciklama: "Önceki okutmaları sayılmaz: bu sayımın bütün bölümlerinde yeniden okutun",
      okutuldu: "yeniden okutuldu",
      yok: "Hiçbirinde yok",
      yokDenildi: "hiçbirinde yok",
      geriAl: "Geri al",
      yokAd: (ad) => `${ad}: hiçbir bölümde yok`,
    },
    bitir: {
      baslik: "Boş mu, sayılmadı mı?",
      aciklama: "Bu bölümlerde hiç okutma yok. Sayılmadı derseniz bölüm olduğu gibi kalır",
      bos: "Boş",
      sayilmadi: "Sayılmadı",
      yanitlayin: "Bitirmek için okutma olmayan her bölümü yanıtlayın",
      yenidenBekliyor: "Baştan sayılacak ürünleri yeniden okutun ya da hiçbirinde olmadığını söyleyin",
      yanitlarYazildi: "Bölüm yanıtları kaydedildi, sayım bitirilirken sorun çıktı",
    },
    onay: {
      aciklama: "Yalnız sayılan bölümler değişir. Bölümü yazılmamış ürün önce sayıldığı bölüme yerleşir, deponun toplamı ancak artan ya da eksik çıkan kadar değişir",
      bolumDurumu: { bos: "boş", sayilmadi: "sayılmadı, değişmez" },
      toplam: {
        yerlesen: "Bölümsüz'den yerleşen",
        fazla: "Fazla çıkan",
        eksik: "Eksik çıkan",
        kalan: "Bölümsüz'de kalan",
        cikis: "Bölümü bilinmeyen çıkış",
        deger: (u, n) => `${tr(u)} ürün, ${trE(n)} adet`,
        yok: "Yok",
        kalanGor: "Bölümsüz'de kalan ürünler",
        otekiler: "Öteki bölümler sayılınca netleşir",
      },
      yeniden: {
        baslik: (n) => `${tr(n)} ürün baştan sayılmalı`,
        aciklama: "Sayım sürerken bu ürünlerin malı bölümü yazılmadan girdi ya da çıktı; doğru rakam çıkarılamıyor",
        bastanSay: "Baştan say",
        cikar: "Bu sayımdan çıkar",
        hepsiniSec: "Hepsini seç",
        eskiOkutma: (n) => `Baştan sayma istendikten sonra ${tr(n)} eski okutma geldi, sayılmadı`,
        sorBaslik: (n) => `${tr(n)} ürün baştan sayılsın mı?`,
        sorAciklama: "Bu ürünlerin bu sayımdaki bütün okutmaları geri alınır ve sayım yeniden okutmaya açılır; öteki ürünlerin okutmaları kalır",
        cikarBaslik: (n) => `${tr(n)} ürün sayımdan çıkarılsın mı?`,
        cikarAciklama: "Bu ürünlerin stoğu ve bölümleri olduğu gibi kalır; geri alabilirsiniz",
      },
      bulunamayan: {
        baslik: (u, n) => `Kayıtlı ama bulunamadı: ${tr(u)} ürün, ${tr(n)} adet`,
        aciklama: "Bu ürünler sayılan bölümde kayıtlı, orada okutulmadı",
        cevap: { bolumsuz: "Burada yok, Bölümsüz'e al", birak: "Olduğu gibi bırak", sifirla: "Yalnız bu bölümlerde sıfırla" },
        oneri: "Önerilen",
        etki: (f) => `Deponun toplamı ${trF(f)} adet değişir`,
        etkisiz: "Deponun toplamı değişmez",
        satir: (ad, n) => `${ad}: ${tr(n)} adet kayıtlı, bulunamadı`,
        azOkutuldu: (ad, k, n) => `${ad}: önceki bölüm sayımında ${tr(k)}, şimdi ${tr(n)}. Arada bölüm yazılmadan sayım yapıldı: eksik, o sayımdan önce çıkmış olabilir`,
        gelen: (n) => `sayım sürerken gelen: ${tr(n)}`,
        genel: "Yukarıdaki seçim",
        urunBasina: "Ürün ürün seç",
        urunYaniti: (ad) => `${ad} için seçim`,
      },
      kalan: {
        baslik: "Bütün bölümler sayıldı: Bölümsüz'de kalanlar eksik mi?",
        aciklama: (u, n) => `${tr(u)} ürünün ${tr(n)} adedi hiçbir bölümde bulunmadı`,
        cevap: { eksik: "Eksik say", birak: "Bölümsüz'de bırak" },
        cevapAciklama: { eksik: "Deponun toplamından düşer", birak: "Deponun toplamı değişmez, ürün Bölümsüz'de görünür" },
      },
      baska: {
        baslik: (n) => `${tr(n)} ürün başka bölümde de kayıtlı`,
        aciklama: "Bu ürünlerin toplamı artıyor. Mal öteki bölümden taşınmış olabilir; o zaman iki kez sayılır",
        satir: (f, ad, n) => `${trF(f)} adet; ${ad} bölümünde ${tr(n)} adet kayıtlı`,
        bolumuEkle: (ad) => `${ad} bölümünü bu sayıma ekle`,
        oradaSay: (ad) => `${ad} bölümünde de say`,
        isaret: (n) => (n === 1 ? "Baktım: bu üründe artış gerçek" : `Baktım: bu ${tr(n)} üründe artış gerçek`),
        sorAciklama: "Sayım yeniden okutmaya açılır, şimdiye kadarki okutmalar kalır. O bölümdeki malı da okutup sayımı yeniden bitirin",
        acildiEklenemedi: "Sayım yeniden okutmaya açıldı, bölüm eklenirken sorun çıktı",
      },
      satirlar: {
        baslik: "Ürünler",
        bolum: (k, n) => `kayıtlı ${tr(k)}, sayılan ${tr(n)}`,
        simdi: (n) => `sonraki giriş ve çıkışla ${tr(n)}`,
        bulunamadi: (k) => `kayıtlı ${tr(k)}, bulunamadı`,
        birakildi: (k) => `kayıtlı ${tr(k)}, olduğu gibi kalır`,
        cikmis: (n) => `${tr(n)} adet sayılmadan önce çıkmış`,
        bolumsuzden: (n) => `Bölümsüz'den ${tr(n)} adet yerleşir`,
        bolumsuzEksi: (n) => `Bölümsüz'deki eksiden ${tr(n)} adet kapanır`,
        degismez: "depo toplamı değişmez",
        degisir: (o, s, f) => `depo toplamı ${tr(o)} → ${tr(s)} (${trF(f)})`,
        bolumsuzKalan: (n) => `Bölümsüz'de ${trE(n)} adet kalır`,
        hareket: "Sayılırken satıldı: eksik şimdi düşülmedi, sıradaki sayım kesinleştirir",
        degismeyen: (n) => `${tr(n)} ürün kayıtlı olduğu gibi çıktı`,
        sigmayan: (n) => `${tr(n)} ürün belge sınırına sığmadığı için bu sayıma girmedi; kayıtları değişmez`,
        daha: (n) => `${tr(n)} ürün daha göster`,
        hepsiniGoster: "Bütün ürünleri göster",
        yanitBekliyor: "seçim bekliyor",
        bastanSayilmali: "baştan sayılmalı",
        gorunenYok: "Değişen ürün yok",
      },
      disarida: {
        kasada_ortak: "Kasada başka bir ürünle aynı ürün: bölüm sayımına girmez, tam sayımda sayın",
        adetsiz: "Adetle sayılmıyor: bölüm sayımına girmez",
      },
      girmeyen: {
        baslik: (n) => `Okutulan ${tr(n)} ürün bu sayıma girmiyor`,
        aciklama: "Okutulan adetleri yazılmaz, stokları ve bölümleri olduğu gibi kalır",
        isaret: (n) => (n === 1 ? "Baktım: bu ürün yazılmadan onayla" : `Baktım: bu ${tr(n)} ürün yazılmadan onayla`),
      },
      kasadaYok: "Kasada henüz yok: adedi yazılmaz",
      kasaYanitsiz: "Kasa bu ürüne yanıt vermedi: adedi yazılmaz",
      cikarilan: { baslik: (n) => `Sayımdan çıkarılan ${tr(n)} ürün`, aciklama: "Stokları ve bölümleri değişmez", geriAl: "Sayıma geri al", geriAlAd: (ad) => `${ad}: sayıma geri al` },
      engel: { yeniden: "Önce baştan sayılacak ürünler için bir yol seçin", bulunamayan: "Bulunamayan ürünler için seçim yapın", kalan: "Bölümsüz'de kalanlar için seçim yapın" },
      isaretleyin: "Onaylamak için kutuları işaretleyin",
      pencere: {
        yerlesen: (u, n) => `${tr(u)} ürünün ${tr(n)} adedi Bölümsüz'den sayıldığı bölüme yerleşir`,
        fark: (e, f) => `Deponun toplamından ${tr(e)} adet düşer, ${tr(f)} adet eklenir`,
        kalan: (u, n) => `Bölümsüz'de ${tr(u)} ürün, ${trE(n)} adet kalır`,
        oteki: "Sayılmayan bölümler değişmez",
      },
    },
  },
  en: {
    ad: "Section count",
    adli: (adlar) => `Section count: ${adlar}`,
    ac: {
      aciklama: "Count only the shelves you choose in the stockroom; the other shelves stay as they are",
      bolumler: "Sections to count",
      hepsi: "Select all",
      hicbiri: "Clear selection",
      not: "Tick every section you'll count today; a new count can't start until the till has applied this one",
      transfer: "Complete open transfers first: goods on a transfer completed after the count is approved can be deducted twice",
      secin: "Choose at least one section to count",
      kapsam: { tam: "Every shelf in the stockroom", kategori: "Every section of these categories", bolum: "Only the sections you choose, the others don't change" },
      tamNotu: "If a product is on two shelves, scan both in this count; the next count replaces the quantity in this place",
      buBolumuSay: "Count this section",
    },
    bolumAdedi: (ad, adet) => (adet === null ? `${ad}: not counted` : `${ad}: ${adetler(adet)}`),
    adetToplami: (adet) => `Total: ${adetler(adet)}`,
    acikVar: {
      sayiliyor: (sayim) => `You can't start a second count in the same location: ${sayim} is still going, join it`,
      kasada: (sayim) => `You can't start a new count in the same location: the till is working out the difference for ${sayim}`,
      incelemede: (sayim) => `You can't start a new count in the same location: ${sayim} is waiting for approval`,
      onaylandi: (sayim) => `You can't start a new count in the same location: ${sayim} is approved and waiting for the till to apply it`,
    },
    buSayim: "this one",
    birlikte: "Everyone scans their own section on their own phone",
    bolumAcarken: "You choose the section when you start the new count",
    okut: {
      soru: "Which section are you counting?",
      soruAciklama: "Every product you scan goes into the section you choose",
      once: "Not recorded: choose the section you're counting first",
      aradan: "It's been half an hour since your last scan: are you still in the same section?",
      bolumEkle: "Add a section",
      bolumEkleAciklama: "Choose the section to add to this count",
      baslik: "Sections in this count",
      aciklama: "Only these sections change; the other sections of the stockroom stay as they are",
      durum: { baslanmadi: "not started", sayiliyor: "counting", bitti: "done", bos: "empty", sayilmadi: "not counted" },
      bitti: "Done",
      yenidenSay: "Keep counting",
      bittiAd: (ad) => `${ad} is done`,
      bolumsuzOkutma: (n) => `${adetler(n)} scanned without a section: choose where ${n === 1 ? "it was" : "they were"} counted`,
      disOkutma: (ad, n) => `${ad} isn't in this count, but ${adetler(n)} ${n === 1 ? "was" : "were"} scanned there: add the section to the count or move the scans to another section`,
      bolumunuSec: "Choose the section",
      sayimaEkle: "Add to the count",
    },
    yeniden: {
      baslik: "Products to count again from zero",
      aciklama: "Earlier scans don't count: scan them again in all sections of this count",
      okutuldu: "scanned again",
      yok: "Not found in any",
      yokDenildi: "not found in any",
      geriAl: "Undo",
      yokAd: (ad) => `${ad}: not found in any section`,
    },
    bitir: {
      baslik: "Empty or not counted?",
      aciklama: "Nothing was scanned in these sections. If you say not counted, the section stays as it is",
      bos: "Empty",
      sayilmadi: "Not counted",
      yanitlayin: "To finish, answer for every section without scans",
      yenidenBekliyor: "Scan the products that must be counted again, or say they weren't found in any section",
      yanitlarYazildi: "The section answers were saved; something failed while finishing the count",
    },
    onay: {
      aciklama: "Only the counted sections change. Stock without a section is first placed in the section where it was counted, so the stockroom total only changes by what is really extra or missing",
      bolumDurumu: { bos: "empty", sayilmadi: "not counted, no change" },
      toplam: {
        yerlesen: "Placed from No section",
        fazla: "Extra",
        eksik: "Missing",
        kalan: "Left in No section",
        cikis: "Left, section not known",
        deger: (u, n) => `${urunler(u)}, ${enE(n)} ${Math.abs(n) === 1 ? "piece" : "pieces"}`,
        yok: "None",
        kalanGor: "Products left in No section",
        otekiler: "This becomes clear once the other sections are counted",
      },
      yeniden: {
        baslik: (n) => `${urunler(n)} must be counted again`,
        aciklama: "Goods came in or went out without a section while these products were being counted, so the right figure can't be worked out",
        bastanSay: "Count again",
        cikar: "Leave out of this count",
        hepsiniSec: "Select all",
        eskiOkutma: (n) => `${okutmalar(n)} made before the restart arrived later and ${n === 1 ? "wasn't" : "weren't"} counted`,
        sorBaslik: (n) => `Count ${urunler(n)} again?`,
        sorAciklama: "Every scan of these products in this count is undone and the count opens for scanning again; scans of other products stay",
        cikarBaslik: (n) => `Leave ${urunler(n)} out of the count?`,
        cikarAciklama: "The stock and sections of these products stay as they are; you can put them back",
      },
      bulunamayan: {
        baslik: (u, n) => `On record but not found: ${urunler(u)}, ${adetler(n)}`,
        aciklama: "These products are on record in a counted section but weren't scanned there",
        cevap: { bolumsuz: "Not here, move to No section", birak: "Leave as it is", sifirla: "Set to zero in these sections only" },
        oneri: "Recommended",
        etki: (f) => `The stockroom total changes by ${enF(f)}`,
        etkisiz: "The stockroom total doesn't change",
        satir: (ad, n) => `${ad}: ${adetler(n)} on record, not found`,
        azOkutuldu: (ad, k, n) => `${ad}: ${en(k)} at the last section count, ${en(n)} now. A count without sections was made in between: the missing stock may have left before that count`,
        gelen: (n) => `arrived during the count: ${en(n)}`,
        genel: "Same as above",
        urunBasina: "Choose product by product",
        urunYaniti: (ad) => `Choice for ${ad}`,
      },
      kalan: {
        baslik: "All sections were counted: is what's left in No section missing?",
        aciklama: (u, n) => `${adetler(n)} of ${urunler(u)} ${n === 1 ? "wasn't" : "weren't"} found in any section`,
        cevap: { eksik: "Count as missing", birak: "Leave in No section" },
        cevapAciklama: { eksik: "Taken off the stockroom total", birak: "The stockroom total doesn't change, the product shows under No section" },
      },
      baska: {
        baslik: (n) => `${urunler(n)} also on record in another section`,
        aciklama: "The total of these products goes up. If the goods were moved from the other section, they would be counted twice",
        satir: (f, ad, n) => `${enF(f)}; ${adetler(n)} on record in ${ad}`,
        bolumuEkle: (ad) => `Add ${ad} to this count`,
        oradaSay: (ad) => `Count in ${ad} too`,
        isaret: (n) => (n === 1 ? "I checked: the increase for this product is real" : `I checked: the increase for these ${en(n)} products is real`),
        sorAciklama: "The count opens for scanning again and the scans so far stay. Scan the goods in that section too, then finish the count again",
        acildiEklenemedi: "The count is open for scanning again; something failed while adding the section",
      },
      satirlar: {
        baslik: "Products",
        bolum: (k, n) => `on record ${en(k)}, counted ${en(n)}`,
        simdi: (n) => `${en(n)} after later movements`,
        bulunamadi: (k) => `on record ${en(k)}, not found`,
        birakildi: (k) => `on record ${en(k)}, stays as it is`,
        cikmis: (n) => `${en(n)} left before the count`,
        bolumsuzden: (n) => `${adetler(n)} placed from No section`,
        bolumsuzEksi: (n) => `${adetler(n)} of the minus in No section closed`,
        degismez: "stockroom total doesn't change",
        degisir: (o, s, f) => `stockroom total ${en(o)} → ${en(s)} (${enF(f)})`,
        bolumsuzKalan: (n) => `${enE(n)} left in No section`,
        hareket: "Sold while being counted: what is missing isn't deducted now, the next count settles it",
        degismeyen: (n) => `${urunler(n)} matched the record`,
        sigmayan: (n) => `${urunler(n)} didn't fit in this count; the record doesn't change`,
        daha: (n) => `Show ${en(n)} more`,
        hepsiniGoster: "Show all products",
        yanitBekliyor: "needs a choice",
        bastanSayilmali: "must be counted again",
        gorunenYok: "No product changes",
      },
      disarida: {
        kasada_ortak: "The till treats this and another product as the same one: not part of a section count, count it in a full count",
        adetsiz: "Not counted in pieces: not part of a section count",
      },
      girmeyen: {
        baslik: (n) => `${urunler(n)} scanned but not part of this count`,
        aciklama: "The quantities you scanned aren't recorded; stock and sections stay as they are",
        isaret: (n) => (n === 1 ? "I checked: approve without this product" : `I checked: approve without these ${en(n)} products`),
      },
      kasadaYok: "Not on the till yet: its quantity isn't recorded",
      kasaYanitsiz: "The till gave no figure for this product: its quantity isn't recorded",
      cikarilan: { baslik: (n) => `${urunler(n)} left out of the count`, aciklama: "Their stock and sections don't change", geriAl: "Put back in the count", geriAlAd: (ad) => `${ad}: put back in the count` },
      engel: { yeniden: "First choose what to do with the products to count again", bulunamayan: "Choose what to do with the products that weren't found", kalan: "Choose what to do with the stock left in No section" },
      isaretleyin: "Tick the boxes to approve",
      pencere: {
        yerlesen: (u, n) => `${adetler(n)} of ${urunler(u)} placed from No section into the section where ${n === 1 ? "it was" : "they were"} counted`,
        fark: (e, f) => `The stockroom total goes down by ${en(e)} and up by ${en(f)}`,
        kalan: (u, n) => `${urunler(u)}, ${enE(n)} ${Math.abs(n) === 1 ? "piece" : "pieces"} left in No section`,
        oteki: "Sections that weren't counted don't change",
      },
    },
  },
});
