/**
 * Depo bölümlerinin metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › Depo bölümleri; kalıp src/lib/perakende/ic-depo-metin.ts).
 * Veri katmanı Türkçe cümle fırlatır (src/lib/perakende/depo-bolumu.ts); ekran onu `depoBolumuHataKodu` ile koda çevirip burada
 * şubenin dilinde yazar. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { ingilizceIletiMi } from "../dil/hata";
import { katalog } from "../dil/katalog";
import {
  BOLUM_ACIK_BELGE,
  BOLUM_AD_AYRILMIS,
  BOLUM_AD_BARKOD,
  BOLUM_AD_BOS,
  BOLUM_AD_UZUN,
  BOLUM_AD_VAR,
  BOLUM_AD_VAR_MAGAZA,
  BOLUM_BU_ARADA,
  BOLUM_NUMARA_VAR,
  BOLUM_ARSIVDE,
  BOLUM_AYNI,
  BOLUM_COK,
  BOLUM_COK_MAGAZA,
  BOLUM_DAGILIM_YOK,
  BOLUM_DOLU,
  BOLUM_ISLEM_FARKLI,
  BOLUM_SAYIMDA,
  BOLUM_SAYILDI,
  BOLUM_SAYIMDA_BOLUM,
  BOLUM_YAZDIRILAMAZ,
  BOLUM_YETKI_YOK,
  BOLUM_YOK,
  type BolumPayi,
} from "./depo-bolumu";
import { magazaHata, magazaIngilizcesi, turkceHata } from "./hata-metin";
import { depoHataKodu, icDepoMetinleri } from "./ic-depo-metin";

export const DEPO_BOLUMU_HATA_KODLARI = [
  "yok",
  "arsivde",
  "ad_var",
  "ad_var_magaza",
  "numara_var",
  "bu_arada",
  "ad_barkod",
  "ad_ayrilmis",
  "ad_bos",
  "ad_uzun",
  "yazdirilamaz",
  "cok",
  "cok_magaza",
  "dolu",
  "acik_belge",
  "yetki_yok",
  "ayni",
  "sayimda",
  "bolum_sayimda",
  "bolum_sayildi",
  "islem_farkli",
  "dagilim_yok",
] as const;
export type DepoBolumuHataKodu = (typeof DEPO_BOLUMU_HATA_KODLARI)[number];

const KOD_BY_METIN: ReadonlyMap<string, DepoBolumuHataKodu> = new Map<string, DepoBolumuHataKodu>([
  [BOLUM_YOK, "yok"],
  [BOLUM_ARSIVDE, "arsivde"],
  [BOLUM_AD_VAR, "ad_var"],
  [BOLUM_AD_VAR_MAGAZA, "ad_var_magaza"],
  [BOLUM_NUMARA_VAR, "numara_var"],
  [BOLUM_BU_ARADA, "bu_arada"],
  [BOLUM_AD_BARKOD, "ad_barkod"],
  [BOLUM_AD_AYRILMIS, "ad_ayrilmis"],
  [BOLUM_AD_BOS, "ad_bos"],
  [BOLUM_AD_UZUN, "ad_uzun"],
  [BOLUM_YAZDIRILAMAZ, "yazdirilamaz"],
  [BOLUM_COK, "cok"],
  [BOLUM_COK_MAGAZA, "cok_magaza"],
  [BOLUM_DOLU, "dolu"],
  [BOLUM_ACIK_BELGE, "acik_belge"],
  [BOLUM_YETKI_YOK, "yetki_yok"],
  [BOLUM_AYNI, "ayni"],
  [BOLUM_SAYIMDA, "sayimda"],
  [BOLUM_SAYIMDA_BOLUM, "bolum_sayimda"],
  [BOLUM_SAYILDI, "bolum_sayildi"],
  [BOLUM_ISLEM_FARKLI, "islem_farkli"],
  [BOLUM_DAGILIM_YOK, "dagilim_yok"],
]);

/** Veri katmanının cümlesi bölüm cümlesiyse kodu, değilse null */
export function depoBolumuHataKodu(metin: string | null | undefined): DepoBolumuHataKodu | null {
  return KOD_BY_METIN.get(turkceHata(metin)) ?? null;
}

/**
 * Bölüm ekranının hata metni, şubenin dilinde: eylem cümleyi isteğin dilinde döndürür, ekran başka dilde olabilir. Bölüm ya da depo
 * cümlesi kendi metniyle, ötekiler (belgenin, oturumun) hata kataloglarından; İngilizce ekranda tanınmayan cümle genel cümledir
 */
export function depoBolumuHatasi(dil: string | null | undefined, metin: string | null | undefined): string {
  const b = depoBolumuHataKodu(metin);
  if (b) return depoBolumuMetinleri(dil).hata[b];
  const d = depoHataKodu(metin);
  if (d) return icDepoMetinleri(dil).hata[d];
  const genel = icDepoMetinleri(dil).genelHata;
  if (!metin) return genel;
  if (dil !== "en") return turkceHata(metin);
  return magazaIngilizcesi(metin) ?? (ingilizceIletiMi(metin) ? metin : genel);
}

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const urunler = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;
const adetler = (n: number) => `${en(n)} ${n === 1 ? "piece" : "pieces"}`;

export interface DepoBolumuMetinleri {
  hata: Record<DepoBolumuHataKodu, string>;
  baslik: string;
  aciklama: string;
  ekle: string;
  ad: string;
  adYerTutucu: string;
  bos: string;
  ilkAdimlar: string;
  kaydet: string;
  vazgec: string;
  duzenle: string;
  arsivle: string;
  geriAl: string;
  arsivde: string;
  arsivdekiler: (n: number) => string;
  depolar: string;
  stokYok: string;
  eklendi: (ad: string) => string;
  kaydedildi: (ad: string) => string;
  arsivlendi: (ad: string) => string;
  geriAlindi: (ad: string) => string;
  /** Depo listesindeki bağlantı */
  baglanti: (n: number) => string;
  sinir: (n: number, enCok: number) => string;
  /** Birden çok bölümü tek seferde açma */
  toplu: {
    ac: string;
    kapat: string;
    adlar: string;
    adlarIpucu: string;
    numarali: string;
    bas: string;
    ilk: string;
    son: string;
    /** "Raf A1 … Raf A10" */
    onizleme: (ilk: string, son: string, n: number) => string;
    listeyeEkle: string;
    var: (adlar: string) => string;
    sigmaz: (bos: number) => string;
    kaydet: (n: number) => string;
    kaydediliyor: string;
    eklendi: (n: number) => string;
    yerlestir: string;
  };
  /** Sayımda yazılmış raf notlarından bölüm */
  notlar: {
    baslik: string;
    aciklama: string;
    urun: (n: number) => string;
    bolumAc: string;
    bolumeTasi: (bolum: string) => string;
    baskaYere: string;
    hepsi: (n: number) => string;
  };
  /** Bölüm satırında: Bölümsüz'deki malı bu bölüme al */
  buraya: string;
  /** Eklenemeyen adlar: hepsini yeniden dene, birini listeden çıkar */
  yenidenDene: string;
  listedenCikar: (ad: string) => string;
  urunAdet: (urun: number, adet: number) => string;
  /** Hiçbir bölümde olmayan */
  bolumsuz: string;
  bolum: string;
  tumu: string;
  /** Eksi Bölümsüz'ün açıklaması */
  eksi: string;
  dagilimYok: string;
  deneme: string;
  secici: {
    sec: string;
    sonlar: string;
    hepsi: string;
    /** Bölüm sayımında yerin öbür bölümleri; basınca sayıma girer */
    sayimdaOlmayan: string;
    kapat: string;
    /** Belge açarken: okutmaların varsayılan bölümü */
    varsayilan: string;
    varsayilanIpucu: string;
    ara: string;
    bulunamadi: string;
  };
  sayim: {
    uyari: string;
    okutulmayan: (adlar: string) => string;
    bosalacak: (ad: string, urun: number, adet: number) => string;
    onayKutusu: string;
  };
  belge: {
    baslik: string;
    birini: string;
    hepsini: string;
    onay: (kaynak: string, urun: number, hedef: string) => string;
    bekleyen: string;
    /** Değişiklik sürerken (önce telefonun bekleyenleri gider) */
    degisiyor: string;
    degisti: (n: number) => string;
    soru: string;
    soruAdet: (adet: number) => string;
    /** Sorunun açıklaması: her ürün yanıtlanır, bilinmiyorsa Bilmiyorum */
    soruAciklama: string;
    bilmiyorum: string;
    /** Yanıtlanmamış ürünlerin hepsine birden Bilmiyorum */
    kalanlariBilmiyorum: (n: number) => string;
    yanitBekleyen: (n: number) => string;
    /** Pencere açıkken yanıtlanmış ya da sorusu kalmamış ürün: bölümü okutma ekranında düzeltilir */
    sorulmuyor: (urunler: string) => string;
    kapat: string;
    genelHata: string;
  };
  tasima: {
    baslik: string;
    aciklama: string;
    /** Bu ekrana giden bağlantılar: başlıklarda ve satırda */
    ac: string;
    satirdan: string;
    hepsini: string;
    duzelt: string;
    depo: string;
    nereden: string;
    nereye: string;
    secin: string;
    ara: string;
    kategori: string;
    butunKategoriler: string;
    burada: (n: number) => string;
    adet: (urun: string) => string;
    tumu: string;
    tumunuSec: (urun: string) => string;
    hepsiniSec: string;
    secimiKaldir: string;
    ilkler: (n: number) => string;
    dahaFazla: (n: number) => string;
    secilen: (urun: number, adet: number) => string;
    tasi: string;
    tasiniyor: string;
    tasindi: (adet: number) => string;
    bosKaynak: string;
    suzgecteYok: string;
    kaynakSec: string;
    bolumluYok: string;
    yukleniyor: string;
    listeHatasi: string;
    gizli: string;
    bekleyen: (n: number) => string;
    bekliyor: string;
    /** Bölümsüz'ü eksiye düşen ürün */
    onarim: (urun: string, adet: number) => string;
    onarimYok: (urun: string) => string;
    /** Bağlantı eskimiş ya da düzeltme yapılmış: fazla görünen adet kalmadı */
    onarimTamam: (urun: string) => string;
    /** Adresteki depo seçilemiyor */
    depoSecilemez: string;
    geriAl: string;
    yalniz: (urun: string) => string;
    hepsiniGoster: string;
    /** Okutma: kaynakta olmayan ürün */
    burdaYok: (urun: string) => string;
    yerleri: (yerler: string) => string;
    stokYok: string;
    transferAc: string;
    /** Seçilemeyen bölümün yanında: "Raf A (sayımda)" */
    sayimda: string;
    acikSayimaGit: string;
    /** Şeritteki düğme: sayım bitti mi, yeniden sorulur */
    sayimiYenile: string;
    /** Bölüm sayımı seçimin yerlerinden birini kapattı: mal taşındıysa sayım onu yeni yerinde bulur, seçim gönderilirse iki kez taşınırdı */
    secimSilindi: string;
    /** Aynısı, sayım uygulandıktan sonra */
    secimSayildi: string;
    geriAlinmadi: string;
    /** Geri bağlantısı: depo transferi listesi */
    transfer: string;
    eklendi: (adet: number) => string;
    hepsiSecili: (urun: string, n: number) => string;
    /** Yanıtı gelmeyen taşıma */
    yanitYok: string;
    okutulamadi: string;
    yanitYokAciklama: string;
    ozet: (kaynak: string, hedef: string, urun: number, adet: number) => string;
    yenidenDene: string;
    /** Her okutmanın seçtiği adet */
    okutma: { baslik: string; hepsi: string; bir: string };
    zatenSecili: (urun: string) => string;
    /** Okutulan ürün deponun başka bölümünde */
    buraya: { baslik: string; al: (bolum: string) => string; hedefSec: string; adet: (urun: string, bolum: string) => string };
    /** Seçim varken Nereden ya da Nereye değişti */
    gecis: { soru: (n: number, kaynak: string, hedef: string) => string; hedefsiz: (n: number) => string; tasi: (yer: string) => string; sil: string; vazgec: string };
    /** Cihazda yarım kalan seçim */
    taslak: { baslik: string; ozet: (kaynak: string, hedef: string | null, n: number) => string; aciklama: string; surdur: string; sil: string; once: string; azaldi: (n: number) => string };
    suz: {
      ac: string;
      kapat: string;
      not: string;
      sayim: string;
      sec: string;
      sayimAdi: (gun: string, kisi: string | null, n: number, id: number) => string;
      notAdi: (ad: string, n: number) => string;
      kaldir: (ad: string) => string;
      sayilaniSec: (n: number) => string;
      cok: string;
      cokAciklama: string;
      kalan: string;
      kalanAciklama: string;
      /** Notsuz okutmaların yeri */
      notsuz: (id: number) => string;
      sayilan: (n: number) => string;
      sigmaz: (kayitli: number, sayilan: number) => string;
      yerlestir: string;
      hangiBolum: (yer: string) => string;
      yerAdedi: (urun: string, yer: string) => string;
      fazla: (n: number) => string;
    };
    gecmis: { baslik: string; aciklama: string; bos: string; hata: string; dahaEski: string; urunler: string; satir: (kaynak: string, hedef: string) => string; toplam: (urun: number, adet: number) => string };
  };
}

export const depoBolumuMetinleri = katalog<DepoBolumuMetinleri>("depo bölümü", {
  tr: {
    hata: {
      yok: BOLUM_YOK,
      arsivde: BOLUM_ARSIVDE,
      ad_var: BOLUM_AD_VAR,
      ad_var_magaza: BOLUM_AD_VAR_MAGAZA,
      numara_var: BOLUM_NUMARA_VAR,
      bu_arada: BOLUM_BU_ARADA,
      ad_barkod: BOLUM_AD_BARKOD,
      ad_ayrilmis: BOLUM_AD_AYRILMIS,
      ad_bos: BOLUM_AD_BOS,
      ad_uzun: BOLUM_AD_UZUN,
      yazdirilamaz: BOLUM_YAZDIRILAMAZ,
      cok: BOLUM_COK,
      cok_magaza: BOLUM_COK_MAGAZA,
      dolu: BOLUM_DOLU,
      acik_belge: BOLUM_ACIK_BELGE,
      yetki_yok: BOLUM_YETKI_YOK,
      ayni: BOLUM_AYNI,
      sayimda: BOLUM_SAYIMDA,
      bolum_sayimda: BOLUM_SAYIMDA_BOLUM,
      bolum_sayildi: BOLUM_SAYILDI,
      islem_farkli: BOLUM_ISLEM_FARKLI,
      dagilim_yok: BOLUM_DAGILIM_YOK,
    },
    baslik: "Bölümler",
    aciklama: "Depodaki raf, dolap gibi yerler. Stok bölümlere ayrılır, deponun toplamı değişmez",
    ekle: "Bölüm ekle",
    ad: "Bölüm adı",
    adYerTutucu: "Örn. Raf A1",
    bos: "Henüz bölüm yok",
    ilkAdimlar: "Yeni gelen malı mal kabulde bölümüne okutun. Depoda duran malı Bölümsüz'den bölümüne taşıyın: toplam stok değişmez",
    kaydet: "Kaydet",
    vazgec: "Vazgeç",
    duzenle: "Adını değiştir",
    arsivle: "Arşivle",
    geriAl: "Arşivden çıkar",
    arsivde: "Arşivde",
    arsivdekiler: (n) => `Arşivdekiler (${tr(n)})`,
    depolar: "Depolar",
    stokYok: "Stok yok",
    eklendi: (ad) => `${ad} eklendi`,
    kaydedildi: (ad) => `${ad} kaydedildi`,
    arsivlendi: (ad) => `${ad} arşivlendi`,
    geriAlindi: (ad) => `${ad} arşivden çıkarıldı`,
    baglanti: (n) => `Bölümler (${tr(n)})`,
    sinir: (n, enCok) => `${tr(n)} / ${tr(enCok)} bölüm`,
    toplu: {
      ac: "Birden çok bölüm ekle",
      kapat: "Kapat",
      adlar: "Bölüm adları",
      adlarIpucu: "Her satıra bir ad yazın",
      numarali: "Numaralı ad üret",
      bas: "Adın başı",
      ilk: "İlk sayı",
      son: "Son sayı",
      onizleme: (a, b, n) => (n === 1 ? a : `${a} … ${b}: ${tr(n)} ad`),
      listeyeEkle: "Listeye ekle",
      var: (adlar) => `Zaten var, yeniden açılmaz: ${adlar}`,
      sigmaz: (bos) => `Bu depoda ${tr(bos)} bölümlük yer kaldı`,
      kaydet: (n) => (n ? `${tr(n)} bölüm aç` : "Bölümleri aç"),
      kaydediliyor: "Açılıyor…",
      eklendi: (n) => `${tr(n)} bölüm açıldı`,
      yerlestir: "Ürünleri yerleştir",
    },
    notlar: {
      baslik: "Sayımda yazılan raflar",
      aciklama: "Bölümsüz duran ürünlerin sayımda yazılmış rafları. Taşımadan önce liste açılır, siz onaylarsınız",
      urun: (n) => `${tr(n)} ürün`,
      bolumAc: "Bölüm aç ve yerleştir",
      bolumeTasi: (b) => `Yerleştir: ${b}`,
      baskaYere: "Başka bölüme",
      hepsi: (n) => `Hepsini göster (${tr(n)})`,
    },
    buraya: "Ürün yerleştir",
    yenidenDene: "Yeniden dene",
    listedenCikar: (ad) => (ad ? `${ad} adını listeden çıkar` : "Listeden çıkar"),
    urunAdet: (urun, adet) => `${tr(urun)} ürün, ${tr(adet)} adet`,
    bolumsuz: "Bölümsüz",
    bolum: "Bölüm",
    tumu: "Tümü",
    eksi: "Bölümlerin toplamı depodan fazla: ürünü doğru bölümden Bölümsüz'e taşıyın",
    dagilimYok: "Kasa depo dağılımını henüz bildirmedi",
    deneme: "Deneme stoğu bölümlere ayrılmaz",
    secici: {
      sec: "Bölüm seç",
      sonlar: "Son kullanılanlar",
      hepsi: "Bütün bölümler",
      sayimdaOlmayan: "Bu sayımda olmayan bölümler",
      kapat: "Kapat",
      varsayilan: "Bölüm (isteğe bağlı)",
      varsayilanIpucu: "Okutmalar bu bölümle başlar, okuturken değiştirebilirsiniz",
      ara: "Bölüm ara",
      bulunamadi: "Bu adla bölüm yok",
    },
    sayim: {
      uyari: "Bir bölümde saydığınız ürün, okutmadığınız bölümlerde sıfır sayılır",
      okutulmayan: (adlar) => `Bu sayımda okutulmayan bölümler: ${adlar}`,
      bosalacak: (ad, u, n) => `${ad}: ${tr(u)} ürün, ${tr(n)} adet sıfırlanacak`,
      onayKutusu: "Bu bölümler gerçekten boş",
    },
    belge: {
      baslik: "Bu belgede bölümler",
      birini: "Bölümü değiştir",
      hepsini: "Başka bölüme al",
      onay: (a, n, b) => `Bu belgede ${a} ile okutulan ${tr(n)} ürün ${b} bölümüne alınır`,
      bekleyen: "Önce bekleyen okutmalar gitmeli",
      degisiyor: "Bölüm değiştiriliyor…",
      degisti: (n) => `${tr(n)} okutmanın bölümü değişti`,
      soru: "Hangi bölümden aldınız?",
      soruAdet: (n) => `${tr(n)} adet`,
      soruAciklama: "Her ürünün bölümünü seçin. Bilmiyorsanız Bilmiyorum'a dokunun",
      bilmiyorum: "Bilmiyorum",
      kalanlariBilmiyorum: (n) => `Kalan ${tr(n)} ürün için Bilmiyorum`,
      yanitBekleyen: (n) => `${tr(n)} ürünün bölümü yanıt bekliyor`,
      sorulmuyor: (urunler) => `${urunler}: artık yanıt gerekmiyor. Yazılı bölümü okutma ekranında görebilir, oradan değiştirebilirsiniz`,
      kapat: "Kapat",
      genelHata: "Bölüm değiştirilemedi. Yeniden deneyin",
    },
    tasima: {
      baslik: "Bölümler arası taşıma",
      aciklama: "Deponun içinde yer değiştirir. Mağaza ile depo arası için Depo transferi",
      ac: "Bölümler arası taşı",
      satirdan: "Taşı",
      hepsini: "Hepsini başka bölüme taşı",
      duzelt: "Eksi ürünleri göster",
      depo: "Depo",
      nereden: "Nereden",
      nereye: "Nereye",
      secin: "Seçin",
      ara: "Ürün ara",
      kategori: "Kategori",
      butunKategoriler: "Bütün kategoriler",
      burada: (n) => `Burada ${tr(n)} adet`,
      adet: (urun) => `${urun}: taşınacak adet`,
      tumu: "Tümü",
      tumunuSec: (urun) => `${urun}: tümünü taşı`,
      hepsiniSec: "Görünenlerin hepsini seç",
      secimiKaldir: "Seçimi kaldır",
      ilkler: (n) => `Bir seferde en çok ${tr(n)} ürün taşınır: ilk ${tr(n)} ürün seçildi`,
      dahaFazla: (n) => `Daha fazla göster (${tr(n)})`,
      secilen: (u, n) => `Seçilen: ${tr(u)} ürün, ${tr(n)} adet`,
      tasi: "Taşı",
      tasiniyor: "Taşınıyor…",
      tasindi: (n) => `${tr(n)} adet taşındı`,
      bosKaynak: "Burada taşınacak ürün yok",
      suzgecteYok: "Aramaya uyan ürün yok",
      kaynakSec: "Önce nereden taşıyacağınızı seçin",
      bolumluYok: "Bölümü olan depo yok: önce Depolar'da deponun bölümlerini ekleyin",
      yukleniyor: "Yükleniyor…",
      listeHatasi: "Liste yüklenemedi. Yeniden deneyin",
      gizli: "Sayım sürüyor: sayılan ürünler burada görünmez",
      bekleyen: (n) => `${tr(n)} belge kasayı bekliyor: kasa açıksa en çok 10 dakika, kapalıysa açılınca`,
      bekliyor: "Belgesi kasayı bekliyor",
      onarim: (urun, n) => `${urun}: bölümlerde depodakinden ${tr(n)} adet fazla görünüyor. Hangi bölümden alındı?`,
      onarimYok: (urun) => `${urun} bu deponun hiçbir bölümünde yok`,
      onarimTamam: (urun) => `${urun}: bölümlerin toplamı depodakinden fazla değil, düzeltilecek adet yok`,
      depoSecilemez: "Bağlantıdaki depoda bölümler arasında taşınacak stok yok",
      geriAl: "Geri al",
      yalniz: (urun) => `Yalnız ${urun}`,
      hepsiniGoster: "Bütün ürünleri göster",
      burdaYok: (urun) => `${urun} seçtiğiniz yerde yok`,
      yerleri: (yerler) => `Bulunduğu yer: ${yerler}`,
      stokYok: "Hiçbir yerde stoğu görünmüyor",
      transferAc: "Depo transferi aç",
      sayimda: "sayımda",
      acikSayimaGit: "Açık sayıma git",
      sayimiYenile: "Yenile",
      secimSilindi: "Seçim silindi. Mal hâlâ eski yerindeyse sayım bitince yeniden okutun",
      secimSayildi: "Seçim silindi. Mal hâlâ eski yerindeyse yeniden okutun",
      geriAlinmadi: "Taşıma geri alınmadı",
      transfer: "Depo transferi",
      eklendi: (n) => `Taşınacak: ${tr(n)}`,
      hepsiSecili: (urun, n) => `${urun}: buradaki ${tr(n)} adedin hepsi seçili`,
      yanitYok: "Taşımanın yanıtı gelmedi",
      okutulamadi: "Eklenmedi: ürünü yeniden okutun",
      yanitYokAciklama: "Yeniden deneyin: taşıma yazıldıysa ikinci kez yazılmaz",
      ozet: (a, b, u, n) => `${a} → ${b}: ${tr(u)} ürün, ${tr(n)} adet`,
      yenidenDene: "Yeniden dene",
      okutma: { baslik: "Her okutma", hepsi: "Ürünün hepsi", bir: "1 adet" },
      zatenSecili: (urun) => `${urun}: zaten seçili`,
      buraya: {
        baslik: "Başka bölümde duruyor",
        al: (b) => `Buraya al: ${b}`,
        hedefSec: "Almak için önce Nereye'yi seçin",
        adet: (urun, b) => `${urun}: alınacak adet, ${b}`,
      },
      gecis: {
        soru: (n, a, b) => `Seçili ${tr(n)} ürün taşınsın mı? ${a} → ${b}`,
        hedefsiz: (n) => `Seçili ${tr(n)} ürün henüz taşınmadı`,
        tasi: (yer) => `Taşı ve geç: ${yer}`,
        sil: "Seçimi sil",
        vazgec: "Vazgeç",
      },
      taslak: {
        baslik: "Yarım kalan seçiminiz var",
        ozet: (a, b, n) => `${a} → ${b ?? "Nereye seçilmedi"}: ${tr(n)} ürün`,
        aciklama: "Henüz taşınmadı. Sürdürürseniz burada artık olmayan ürün listeden çıkar",
        surdur: "Sürdür",
        sil: "Seçimi sil",
        once: "Önce yarım kalan seçimi sürdürün ya da silin",
        azaldi: (n) => `${tr(n)} ürün artık burada değil, seçimden çıktı`,
      },
      suz: {
        ac: "Süz",
        kapat: "Süzgeci kapat",
        not: "Raf notu",
        sayim: "Sayım",
        sec: "Hepsi",
        sayimAdi: (gun, kisi, n, id) => `${[gun, kisi, `${tr(n)} ürün`].filter(Boolean).join(" · ")} (Sayım #${id})`,
        notAdi: (ad, n) => `${ad} · ${tr(n)} ürün`,
        kaldir: (ad) => `${ad} süzgecini kaldır`,
        sayilaniSec: (n) => `Sayılanı seç (${tr(n)})`,
        cok: "Birden çok yerde sayıldı",
        cokAciklama: "Her yere ne kadar gideceğini yazın",
        kalan: "Daha önce yerleştirilmiş",
        kalanAciklama: "Bu ürünlerin bir kısmı daha önce bölüme konmuş. Kalanı için adedi yazın",
        notsuz: (id) => `Rafı yazılmamış (Sayım #${id})`,
        sayilan: (n) => `sayılan ${tr(n)}`,
        sigmaz: (k, n) => `Kayıtlı ${tr(k)}, sayılan ${tr(n)}: iki yeri birlikte yeniden sayın`,
        yerlestir: "Yerleştir",
        hangiBolum: (yer) => `${yer}: hangi bölüme`,
        yerAdedi: (urun, yer) => `${urun}, ${yer}: adet`,
        fazla: (n) => `Burada ${tr(n)} adet var: toplamı azaltın`,
      },
      gecmis: {
        baslik: "Geçmiş taşımalar",
        aciklama: "Bu deponun bölümleri arasında yapılanlar, en yenisi üstte",
        bos: "Henüz taşıma yapılmadı",
        hata: "Geçmiş yüklenemedi. Yeniden deneyin",
        dahaEski: "Daha eskiler",
        urunler: "Ürünler",
        satir: (a, b) => `${a} → ${b}`,
        toplam: (u, n) => `${tr(u)} ürün, ${tr(n)} adet`,
      },
    },
  },
  en: {
    hata: {
      yok: magazaHata.en.depoBolumu.yok,
      arsivde: magazaHata.en.depoBolumu.arsivde,
      ad_var: magazaHata.en.depoBolumu.adVar,
      ad_var_magaza: magazaHata.en.depoBolumu.adVarMagaza,
      numara_var: magazaHata.en.depoBolumu.numaraVar,
      bu_arada: magazaHata.en.depoBolumu.buArada,
      ad_barkod: magazaHata.en.depoBolumu.barkod,
      ad_ayrilmis: magazaHata.en.depoBolumu.adAyrilmis,
      ad_bos: magazaHata.en.depoBolumu.adBos,
      ad_uzun: magazaHata.en.depoBolumu.adUzun(40),
      yazdirilamaz: magazaHata.en.depoBolumu.yazdirilamaz,
      cok: magazaHata.en.depoBolumu.cok(200),
      cok_magaza: magazaHata.en.depoBolumu.cokMagaza(200),
      dolu: magazaHata.en.depoBolumu.dolu,
      acik_belge: magazaHata.en.depoBolumu.acikBelge,
      yetki_yok: magazaHata.en.depoBolumu.yetkiYok,
      ayni: magazaHata.en.depoBolumu.ayni,
      sayimda: magazaHata.en.depoBolumu.sayimda,
      bolum_sayimda: magazaHata.en.depoBolumu.bolumSayimda,
      bolum_sayildi: magazaHata.en.depoBolumu.bolumSayildi,
      islem_farkli: magazaHata.en.depoBolumu.islemFarkli,
      dagilim_yok: magazaHata.en.depoBolumu.dagilimYok,
    },
    baslik: "Sections",
    aciklama: "Shelves, racks and other places in the stockroom. Stock is split over them; the stockroom total doesn't change",
    ekle: "Add section",
    ad: "Section name",
    adYerTutucu: "e.g. Shelf A1",
    bos: "No sections yet",
    ilkAdimlar: "Scan new goods into their section when you receive them. Move stock already here from No section into its section: the total stays the same",
    kaydet: "Save",
    vazgec: "Cancel",
    duzenle: "Rename",
    arsivle: "Archive",
    geriAl: "Restore",
    arsivde: "Archived",
    arsivdekiler: (n) => `Archived (${en(n)})`,
    depolar: "Stockrooms",
    stokYok: "No stock",
    eklendi: (ad) => `${ad} added`,
    kaydedildi: (ad) => `${ad} saved`,
    arsivlendi: (ad) => `${ad} archived`,
    geriAlindi: (ad) => `${ad} restored`,
    baglanti: (n) => `Sections (${en(n)})`,
    sinir: (n, enCok) => `${en(n)} / ${en(enCok)} sections`,
    toplu: {
      ac: "Add several sections",
      kapat: "Close",
      adlar: "Section names",
      adlarIpucu: "One name per line",
      numarali: "Make numbered names",
      bas: "Start of the name",
      ilk: "First number",
      son: "Last number",
      onizleme: (a, b, n) => (n === 1 ? a : `${a} … ${b}: ${en(n)} names`),
      listeyeEkle: "Add to the list",
      var: (adlar) => `Already there, not added again: ${adlar}`,
      sigmaz: (bos) => `This stockroom has room for ${en(bos)} more ${bos === 1 ? "section" : "sections"}`,
      kaydet: (n) => (n ? `Add ${en(n)} ${n === 1 ? "section" : "sections"}` : "Add the sections"),
      kaydediliyor: "Adding…",
      eklendi: (n) => `${en(n)} ${n === 1 ? "section" : "sections"} added`,
      yerlestir: "Place products",
    },
    notlar: {
      baslik: "Shelves typed in counts",
      aciklama: "Shelves typed in a count for products that have no section yet. You see the list and confirm before anything moves",
      urun: urunler,
      bolumAc: "Make a section and place",
      bolumeTasi: (b) => `Place in ${b}`,
      baskaYere: "Another section",
      hepsi: (n) => `Show all (${en(n)})`,
    },
    buraya: "Place products",
    yenidenDene: "Try again",
    listedenCikar: (ad) => (ad ? `Remove ${ad} from the list` : "Remove from the list"),
    urunAdet: (urun, adet) => `${urunler(urun)}, ${adetler(adet)}`,
    bolumsuz: "No section",
    bolum: "Section",
    tumu: "All sections",
    eksi: "The sections add up to more than the stockroom: move the product from the right section to No section",
    dagilimYok: "The till hasn't reported stock per stockroom yet",
    deneme: "Training stock isn't split into sections",
    secici: {
      sec: "Choose a section",
      sonlar: "Last used",
      hepsi: "All sections",
      sayimdaOlmayan: "Sections not in this count",
      kapat: "Close",
      varsayilan: "Section (optional)",
      varsayilanIpucu: "Scans start in this section; you can change it while scanning",
      ara: "Search sections",
      bulunamadi: "No section with this name",
    },
    sayim: {
      uyari: "A product counted in one section is set to zero in the sections where you didn't scan it",
      okutulmayan: (adlar) => `Sections not scanned in this count: ${adlar}`,
      bosalacak: (ad, u, n) => `${ad}: ${urunler(u)}, ${adetler(n)} will be set to zero`,
      onayKutusu: "These sections really are empty",
    },
    belge: {
      baslik: "Sections in this document",
      birini: "Change section",
      hepsini: "Move to another section",
      onay: (a, n, b) => `${urunler(n)} scanned into ${a} in this document ${n === 1 ? "goes" : "go"} to ${b}`,
      bekleyen: "Waiting scans have to be sent first",
      degisiyor: "Changing the section…",
      degisti: (n) => `${en(n)} ${n === 1 ? "scan" : "scans"} changed section`,
      soru: "Which section did you take it from?",
      soruAdet: adetler,
      soruAciklama: "Choose the section for each product. If you don't know, tap I don't know",
      bilmiyorum: "I don't know",
      kalanlariBilmiyorum: (n) => `I don't know for the remaining ${urunler(n)}`,
      yanitBekleyen: (n) => `${urunler(n)} still ${n === 1 ? "needs" : "need"} an answer`,
      sorulmuyor: (urunler) => `${urunler}: no answer needed any more. You can see and change the section on the scanning screen`,
      kapat: "Close",
      genelHata: "Couldn't change the section. Try again",
    },
    tasima: {
      baslik: "Move between sections",
      aciklama: "Moves stock inside the stockroom. Between shop floor and stockroom, use Stock transfer",
      ac: "Move between sections",
      satirdan: "Move",
      hepsini: "Move everything to another section",
      duzelt: "Show the negative products",
      depo: "Stockroom",
      nereden: "From",
      nereye: "To",
      secin: "Choose",
      ara: "Search products",
      kategori: "Category",
      butunKategoriler: "All categories",
      burada: (n) => `${en(n)} here`,
      adet: (urun) => `${urun}: quantity to move`,
      tumu: "All",
      tumunuSec: (urun) => `${urun}: move all`,
      hepsiniSec: "Select all shown",
      secimiKaldir: "Clear selection",
      ilkler: (n) => `You can move at most ${en(n)} products at a time: the first ${en(n)} are selected`,
      dahaFazla: (n) => `Show more (${en(n)})`,
      secilen: (u, n) => `Selected: ${urunler(u)}, ${adetler(n)}`,
      tasi: "Move",
      tasiniyor: "Moving…",
      tasindi: (n) => `${en(n)} moved`,
      bosKaynak: "Nothing to move here",
      suzgecteYok: "No products match",
      kaynakSec: "First choose where to move from",
      bolumluYok: "No stockroom has sections: first add them under Stockrooms",
      yukleniyor: "Loading…",
      listeHatasi: "Couldn't load the list. Try again",
      gizli: "A count is open: products being counted aren't shown here",
      bekleyen: (n) => `${en(n)} ${n === 1 ? "document is" : "documents are"} waiting for the till: 10 minutes at most while it is on, otherwise when it is switched on`,
      bekliyor: "Its document is waiting for the till",
      onarim: (urun, n) => `${urun}: the sections show ${en(n)} more than the stockroom has. Which section was it taken from?`,
      onarimYok: (urun) => `${urun} is not in any section of this stockroom`,
      onarimTamam: (urun) => `${urun}: the sections don't add up to more than the stockroom, there is nothing to fix`,
      depoSecilemez: "The stockroom in the link has no stock to move between sections",
      geriAl: "Undo",
      yalniz: (urun) => `Only ${urun}`,
      hepsiniGoster: "Show all products",
      burdaYok: (urun) => `${urun} is not in the place you chose`,
      yerleri: (yerler) => `Where it is: ${yerler}`,
      stokYok: "No stock shown anywhere",
      transferAc: "Open a stock transfer",
      sayimda: "in the count",
      acikSayimaGit: "Go to open count",
      sayimiYenile: "Refresh",
      secimSilindi: "Selection cleared. If the goods are still in the old place, scan them again after the count",
      secimSayildi: "Selection cleared. If the goods are still in the old place, scan them again",
      geriAlinmadi: "The move was not undone",
      transfer: "Stock transfer",
      eklendi: (n) => `To move: ${en(n)}`,
      hepsiSecili: (urun, n) => `${urun}: all ${en(n)} here are already selected`,
      yanitYok: "No answer to the move",
      okutulamadi: "Not added: scan the product again",
      yanitYokAciklama: "Try again: if the move was saved, it isn't saved twice",
      ozet: (a, b, u, n) => `${a} → ${b}: ${urunler(u)}, ${adetler(n)}`,
      yenidenDene: "Try again",
      okutma: { baslik: "Each scan", hepsi: "All of the product", bir: "1 piece" },
      zatenSecili: (urun) => `${urun}: already selected`,
      buraya: {
        baslik: "It is in another section",
        al: (b) => `Bring here from ${b}`,
        hedefSec: "To take it, first choose To",
        adet: (urun, b) => `${urun}: quantity to take from ${b}`,
      },
      gecis: {
        soru: (n, a, b) => `Move the ${urunler(n)} you selected? ${a} → ${b}`,
        hedefsiz: (n) => `${urunler(n)} selected and not moved yet`,
        tasi: (yer) => `Move, then go to ${yer}`,
        sil: "Clear selection",
        vazgec: "Cancel",
      },
      taslak: {
        baslik: "You have an unfinished selection",
        ozet: (a, b, n) => `${a} → ${b ?? "To not chosen"}: ${urunler(n)}`,
        aciklama: "It hasn't been moved yet. If you continue, products no longer here are left out",
        surdur: "Continue",
        sil: "Clear selection",
        once: "First continue or clear the unfinished selection",
        azaldi: (n) => `${urunler(n)} no longer here, left out of the selection`,
      },
      suz: {
        ac: "Filter",
        kapat: "Close the filter",
        not: "Shelf note",
        sayim: "Count",
        sec: "All",
        sayimAdi: (gun, kisi, n, id) => `${[gun, kisi, urunler(n)].filter(Boolean).join(" · ")} (Count #${id})`,
        notAdi: (ad, n) => `${ad} · ${urunler(n)}`,
        kaldir: (ad) => `Remove the filter ${ad}`,
        sayilaniSec: (n) => `Select what was counted (${en(n)})`,
        cok: "Counted in more than one place",
        cokAciklama: "Enter how many go to each place",
        kalan: "Placed before",
        kalanAciklama: "Some of these products were put in a section before. Enter the quantity for what is left",
        notsuz: (id) => `No shelf typed (Count #${id})`,
        sayilan: (n) => `counted ${en(n)}`,
        sigmaz: (k, n) => `${en(k)} on record, ${en(n)} counted: count both places again together`,
        yerlestir: "Place",
        hangiBolum: (yer) => `${yer}: which section`,
        yerAdedi: (urun, yer) => `${urun}, ${yer}: quantity`,
        fazla: (n) => `There are ${en(n)} here: lower the quantities`,
      },
      gecmis: {
        baslik: "Past moves",
        aciklama: "Moves between the sections of this stockroom, newest first",
        bos: "No moves yet",
        hata: "Couldn't load the past moves. Try again",
        dahaEski: "Older moves",
        urunler: "Products",
        satir: (a, b) => `${a} → ${b}`,
        toplam: (u, n) => `${urunler(u)}, ${adetler(n)}`,
      },
    },
  },
});

/** Payın adı: bölümün adı, arşivdeyse "(Arşivde)" ekiyle; Bölümsüz şubenin dilinde */
export function bolumPayiAdi(p: Pick<BolumPayi, "id" | "ad" | "arsiv">, m: DepoBolumuMetinleri): string {
  return p.id === null ? m.bolumsuz : p.arsiv ? `${p.ad} (${m.arsivde})` : p.ad;
}

/** Dağılımın tek satırı: "Raf A1 8, Bölümsüz 4" */
export function bolumDagilimiMetni(paylar: readonly BolumPayi[], m: DepoBolumuMetinleri, sayi: (n: number) => string): string {
  return paylar.map((p) => `${bolumPayiAdi(p, m)} ${sayi(p.miktar)}`).join(", ");
}
