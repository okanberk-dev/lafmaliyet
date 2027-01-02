/**
 * Mağaza sayımı ekranlarının metinleri, şubenin diline göre (KP-48a; mağaza ekranları şubenin `dil`iyle konuşur, okuyucu
 * katmanının deseni src/lib/barkod/metin.ts). Ekran okuyucusunun okuduğu ad dahil her metin iki dilde; tanınmayan dil
 * Türkçe. Başlıklarda sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { YerinAcikSayimi } from "./birlikte-sayim";
import type { BelgeDurumu } from "./stok-belgesi";
import { katalog } from "../dil/katalog";

export interface SayimMetinleri {
  baslik: string;
  listeAciklama: string;
  belgeAdi: (id: number) => string;
  sayimAc: string;
  sayimaDevam: string;
  /** Birden çok kişinin aynı anda sayması (docs/MAGAZA-STOK.md › Birlikte sayım); `ad`: kişi adları */
  birlikte: {
    katil: (yer: string) => string;
    /** `bolumlu`: yerin bölümleri var, herkes bölümünü seçip okutur */
    yerdeSuruyor: (yer: string, id: number, tur: YerinAcikSayimi["tur"], bolumlu: boolean) => string;
    yerdeBekliyor: (yer: string, id: number) => string;
    bekleyeneGit: string;
    yerNotu: string;
    sayiyor: (ad: string) => string;
    ayniBolum: (ad: string) => string;
    ayniYer: (ad: string) => string;
    birlikte: (ad: string) => string;
  };
  bos: string;
  bosAciklama: string;
  tam: string;
  bolum: string;
  acilis: string;
  acan: (ad: string) => string;
  acildi: string;
  sayilanUrun: (n: number) => string;
  durum: Record<BelgeDurumu, string>;
  sayimlar: string;
  tumuSecili: string;
  kafeSubesi: string;
  stokKapali: string;
  /** Mağaza kapısının şubesiz kişiye boş durumu (KP-56): sayım, mal kabul, stok çıkışı ve dosyadan açılış sayımı */
  subesiz: string;
  belgeYok: string;
  // Sayım aç
  kapsamSoru: string;
  tamAciklama: string;
  bolumAciklama: string;
  kategoriler: string;
  kategoriYok: string;
  urunSayisi: (n: number) => string;
  acilisAciklama: string;
  ac: string;
  aciliyor: string;
  kategoriSecin: string;
  acmaHatasi: Record<string, string>;
  /** İç depolar: sayılan yer (yalnız depo seçilebilirken çizilir), varsayılan yerin adı, açılış sayımında kilit notu */
  sayilanYer: string;
  magaza: string;
  acilisMagazada: string;
  /** Mağazada uygulanmış sayım yokken açılış sayımı olmayan sayım: uyarı (açarken, sayarken, onayda) ve çevirme */
  acilisDegil: {
    uyari: string;
    /** Sayım aç: yetkiliye ne yapacağı, sayana kimin açacağı */
    isaretle: string;
    /** Başka sayım açıkken: açılış sayımı seçilemez */
    acikVar: string;
    yetkiliAcar: string;
    cevir: string;
    cevriliyor: string;
    baslik: string;
    aciklama: string;
  };
  /** Açılış sayımı olmayan mağazada uygulanmış ilk tam sayım: yalnız yönetici işaretler */
  acilisIsareti: { uyari: string; cevir: string; cevriliyor: string; baslik: string; aciklama: string };
  // Sayım ekranı
  okutmayaKapali: string;
  bolumEtiket: string;
  bolumYerTutucu: string;
  /** Raf notunun altındaki ipucu: not ürünün son bilinen yeri olur (src/lib/perakende/raf-yeri.ts) */
  bolumIpucu: string;
  /** Raf notu kutusunun silme düğmesi ve altındaki son raflar */
  rafSil: string;
  sonRaflar: string;
  /** Uygulanmış sayımda yanlış yazılmış rafı değiştirmek (yalnız yetkili) */
  rafNotu: { baslik: string; ipucu: string; eski: string; sec: string; yeni: string; degistir: string; yok: string; secenek: (raf: string, n: number) => string; degisti: (n: number) => string };
  /** Büyük sayacın altındaki ad, sayıya uyar; sayının yanına `durumSatiri` yazılır */
  farkliUrun: (n: number) => string;
  sayacAdedi: (n: number) => string;
  adet: string;
  /** Kamera penceresinin durum satırı: okutulan farklı ürün ve adet */
  durumSatiri: (urun: number, adet: number) => string;
  kapsamUrun: (n: number) => string;
  sonOkutmalar: string;
  bosOkutma: string;
  bilinmeyen: string;
  bilinmeyenAciklama: string;
  toplam: (n: number) => string;
  geriAlindi: string;
  geriAlma: string;
  sonuGeriAl: string;
  adetDuzelt: string;
  adetDuzeltBaslik: (ad: string) => string;
  yeniAdet: string;
  adetSifirNotu: string;
  kaydet: string;
  vazgec: string;
  adetGecersiz: string;
  kesirli: (ad: string) => string;
  sayildi: (ad: string) => string;
  bekleyen: (n: number) => string;
  hepsiGitti: string;
  cevrimdisi: string;
  gonderilemedi: (neden: string) => string;
  yenidenDenenecek: string;
  oturumKapandi: string;
  simdiGonder: string;
  gonderiliyor: string;
  bekliyor: string;
  reddedilenler: string;
  listedenKaldir: string;
  redNedeni: Record<string, string>;
  redBilinmeyen: string;
  sunucuHatasi: string;
  sayilanlar: string;
  dahaFazla: (n: number) => string;
  sozlukYukleniyor: string;
  sozlukYok: string;
  yukleniyor: string;
  okuyucuKapali: string;
  /** Okutma kutusunun altında: barkodu olmayan ürün stok koduyla sayılır */
  stokKoduIpucu: string;
  /** Adı bilinmeyen ürün (sözlükte ve yanıtta yok) */
  urunAdsiz: (id: number) => string;
  // Telefonda bekleyen başka kuyruklar (başka sayım, başka hesap) ve çıkış uyarısı
  telefondaBaslik: string;
  telefondaBekliyor: (belgeAdi: string, n: number) => string;
  telefondaGonderilemedi: (belgeAdi: string, n: number) => string;
  telefondaBaskaMagaza: string;
  telefondaAc: string;
  baskaHesabin: (n: number) => string;
  cikisUyarisi: (n: number) => string;
}

export const SAYIM_METINLERI = katalog<SayimMetinleri>("mağaza sayımı", {
  tr: {
    baslik: "Sayım",
    listeAciklama: "Barkod okutarak sayın; internet kesilse de okutmalar telefonda bekler, bağlantı gelince gönderilir.",
    belgeAdi: (id) => `Sayım #${id}`,
    sayimAc: "Sayım aç",
    sayimaDevam: "Sayıma devam",
    birlikte: {
      katil: (yer) => `Sayıma katıl: ${yer}`,
      yerdeSuruyor: (yer, id, tur, bolumlu) =>
        `${yer}: ${{ tam: "tam sayım", kategori: "kategori sayımı", bolum: "bölüm sayımı" }[tur]} #${id} sürüyor. Aynı yere ikincisi açılmaz; katılıp ${bolumlu ? "kendi bölümünüzü" : "siz de"} okutun.`,
      yerdeBekliyor: (yer, id) => `${yer}: sayım #${id} daha sonuçlanmadı. Yenisi, o onaylanıp kasada uygulanınca açılır.`,
      bekleyeneGit: "Sayımı aç",
      yerNotu: "sayımı sürüyor",
      sayiyor: (ad) => `Şu an sayan: ${ad}`,
      ayniBolum: (ad) => `Bu bölümü şu an başkası da sayıyor: ${ad}. Aynı rafı ikiniz de okutursanız iki kez sayılır; rafları paylaşın ya da başka bölüm seçin`,
      ayniYer: (ad) => `Bu sayımda şu an başkası da okutuyor: ${ad}. Aynı rafı ikiniz de okutursanız iki kez sayılır; rafları paylaşın`,
      birlikte: (ad) => `Birlikte sayıyorsunuz: ${ad}`,
    },
    bos: "Henüz sayım yok",
    bosAciklama: "Tam sayım bütün mağazayı, kategori sayımı seçtiğiniz kategorileri sayar.",
    tam: "Tam sayım",
    bolum: "Kategori sayımı",
    acilis: "Açılış sayımı",
    acan: (ad) => `Açan: ${ad}`,
    acildi: "Açıldı",
    sayilanUrun: (n) => `${n.toLocaleString("tr-TR")} ürün sayıldı`,
    durum: {
      sayiliyor: "Sayılıyor",
      taslak: "Taslak",
      kasada: "Kasada",
      incelemede: "İncelemede",
      onaylandi: "Onaylandı",
      uygulandi: "Uygulandı",
      iptal: "İptal edildi",
      geri_cekildi: "Geri çekildi",
    },
    sayimlar: "Sayımlar",
    tumuSecili: "Sayım tek mağazada yapılır: üstten mağazayı seçin.",
    kafeSubesi: "Bu şube mağaza değil: sayım yalnız mağaza şubesinde barkodla yapılır.",
    stokKapali: "Bu mağazada stok kapalı: şube ayarlarında Stok özelliğini açın.",
    subesiz: "Hesabınızda şube yok: mağaza ekranları yalnız şubesi seçilmiş hesapla açılır. Yöneticiden şubenizi seçmesini isteyin.",
    belgeYok: "Sayım bulunamadı",
    kapsamSoru: "Neyi sayacaksınız?",
    tamAciklama: "Mağazadaki bütün ürünler",
    bolumAciklama: "Seçtiğiniz kategoriler ve altındakiler",
    kategoriler: "Kategoriler",
    kategoriYok: "Katalogda kategorisi olan ürün yok: tam sayım açın.",
    urunSayisi: (n) => `${n.toLocaleString("tr-TR")} ürün`,
    acilisAciklama: "Mağazanın ilk sayımı: kasanın stoğu bu sayımla kurulur.",
    ac: "Sayımı aç",
    aciliyor: "Açılıyor…",
    kategoriSecin: "En az bir kategori seçin",
    acmaHatasi: {
      acik_sayim_var: "Burada açık bir sayım var: ona katılın.",
      acilis_yetki: "Açılış sayımını yalnız yönetici ve müdür açar.",
      acilis_uygulanmis: "Bu mağazada uygulanmış bir sayım var: açılış sayımı yalnız ilk sayımdır.",
      acilis_tek: "Açılış sayımı tek başına yapılır: önce açık sayımı bitirip onaylayın ya da iptal edin.",
      sube_kapali: "Kapalı şubede sayım açılmaz.",
      genel: "Sayım açılamadı. Yeniden deneyin.",
    },
    sayilanYer: "Sayılan yer",
    magaza: "Mağaza",
    acilisMagazada: "Açılış sayımı yalnız Mağaza'da yapılır",
    acilisDegil: {
      uyari: "Bu açılış sayımı değil. Onaylanınca açılış sayımı ve dosyadan yükleme kapanır.",
      isaretle: "Mağazanın ilk sayımıysa Tam sayım'ı seçip Açılış sayımı'nı işaretleyin.",
      acikVar: "Mağazanın ilk sayımıysa önce açık sayımı iptal edin: açılış sayımı tek başına yapılır.",
      yetkiliAcar: "Mağazanın ilk sayımıysa açılış sayımını yönetici ya da müdür açar.",
      cevir: "Açılış sayımına çevir",
      cevriliyor: "Çevriliyor…",
      baslik: "Açılış sayımına çevrilsin mi?",
      aciklama: "Okutulanlar kalır. Kasanın stoğu bu sayımla kurulur, farkı kayıp sayılmaz; sayım sürerken dosyadan da yüklenebilir. Geri çevrilemez.",
    },
    acilisIsareti: {
      uyari: "Bu mağazanın açılış sayımı yok. Bu, uygulanmış ilk tam sayım: stok bu sayımla kurulduysa açılış sayımı olarak işaretleyin.",
      cevir: "Açılış sayımı olarak işaretle",
      cevriliyor: "İşaretleniyor…",
      baslik: "Açılış sayımı olarak işaretlensin mi?",
      aciklama: "Stok ve sayılanlar değişmez. Bu sayımın farkı kayıp raporundan çıkar. Geri alınamaz.",
    },
    okutmayaKapali: "Bu sayım okutmaya kapalı: yeni okutma yazılmaz.",
    bolumEtiket: "Raf notu",
    bolumYerTutucu: "Örn. Raf 3",
    bolumIpucu: "Sayım onaylanıp kasada uygulanınca ürünün yeri olarak görünür. Başka rafa geçince değiştirin",
    rafSil: "Raf notunu sil",
    sonRaflar: "Son raflar",
    rafNotu: {
      baslik: "Yanlış raf notunu değiştir",
      ipucu: "Yalnız yeri bu sayımdan bilinen ürünler listelenir. Stok ve sayım değişmez",
      eski: "Yanlış yazılan raf",
      sec: "Rafı seçin",
      yeni: "Doğru raf",
      degistir: "Değiştir",
      yok: "Değiştirilecek raf notu yok",
      secenek: (raf, n) => `${raf} (${n.toLocaleString("tr-TR")} ürün)`,
      degisti: (n) => `${n.toLocaleString("tr-TR")} ürünün raf notu değişti`,
    },
    farkliUrun: () => "farklı ürün",
    sayacAdedi: () => "adet",
    adet: "adet",
    durumSatiri: (urun, adet) => `${urun.toLocaleString("tr-TR")} farklı ürün · ${adet.toLocaleString("tr-TR")} adet`,
    kapsamUrun: (n) => `Seçilen kategorilerde ${n.toLocaleString("tr-TR")} ürün`,
    sonOkutmalar: "Son okutmalar",
    bosOkutma: "Okutmaya başlayın: her okutma bir adet sayar.",
    bilinmeyen: "Bilinmeyen barkod",
    bilinmeyenAciklama: "Katalogda yok, yine de sayıldı; ürün eklenince kendiliğinden eşleşir",
    toplam: (n) => `Toplam ${n.toLocaleString("tr-TR")}`,
    geriAlindi: "Geri alındı",
    geriAlma: "Geri alma",
    sonuGeriAl: "Son okutmayı geri al",
    adetDuzelt: "Adedi düzelt",
    adetDuzeltBaslik: (ad) => `${ad}: adedi düzelt`,
    yeniAdet: "Adet",
    adetSifirNotu: "0 yazarsanız okutma geri alınır.",
    kaydet: "Kaydet",
    vazgec: "Vazgeç",
    adetGecersiz: "Sıfır ya da artı tam sayı yazın",
    kesirli: (ad) => `${ad} adetle sayılmıyor (metre ya da kilo): sayıma okutulmaz.`,
    sayildi: (ad) => `${ad} sayıldı`,
    bekleyen: (n) => `${n.toLocaleString("tr-TR")} okutma gönderilmeyi bekliyor`,
    hepsiGitti: "Bütün okutmalar gönderildi",
    cevrimdisi: "İnternet yok: okutmalar telefonda bekliyor",
    gonderilemedi: (neden) => `Gönderilemedi: ${neden}`,
    yenidenDenenecek: "Kendiliğinden yeniden denenecek.",
    oturumKapandi: "Oturum kapandı: yeniden giriş yapın, okutmalar telefonda bekliyor",
    simdiGonder: "Şimdi gönder",
    gonderiliyor: "Gönderiliyor…",
    bekliyor: "Bekliyor",
    reddedilenler: "Yazılmayan okutmalar",
    listedenKaldir: "Listeden kaldır",
    redNedeni: {
      adetle_sayilmiyor: "Bu ürün adetle sayılmıyor (metre ya da kilo)",
      urun_yok: "Ürün bu mağazanın kataloğunda yok",
      geri_alinan_yok: "Geri alınan okutma bu sayımda yok",
      geri_alinan_tutmuyor: "Geri alma okutmanın adediyle tutmuyor",
      zaten_geri_alindi: "Bu okutma zaten geri alındı",
      geri_alma_geri_alinmaz: "Geri alma geri alınmaz: ürünü yeniden okutun",
      barkod_uzun: "Barkod çok uzun",
      toplam_cok: "Bu ürünün toplamı çok büyük",
      okutma_bolundu: "Okutma ikiye bölündü: adedi yeni satırlarında düzeltin",
      belge_kapali: "Sayım kapandı (onaylandı ya da iptal edildi)",
      kimlik_gecersiz: "Okutma okunamadı",
      barkod_yok: "Barkod yok",
      adet_gecersiz: "Adet geçersiz",
      bolum_uzun: "Raf notu çok uzun",
      zaman_gecersiz: "Okutmanın saati okunamadı",
      gecersiz: "Okutma okunamadı",
      belge_yok: "Sayım bulunamadı",
      cok_buyuk: "Gönderim çok büyük",
      baska_kullanici: "Okutmalar başka bir hesabın",
      perakende_degil: "Şube mağaza değil",
      stok_kapali: "Mağazada stok kapalı",
      sube_kapali: "Şube kapalı",
      sube_yok: "Şube seçilmedi",
      yetki_yok: "Sayım yetkiniz yok",
      oturum_yok: "Oturum kapandı",
      sunucu: "sunucu yanıt vermedi",
      ag: "bağlantı yok",
    },
    redBilinmeyen: "Yazılmadı",
    sunucuHatasi: "sunucu yanıt vermedi",
    sayilanlar: "Sayılan ürünler",
    dahaFazla: (n) => `${n.toLocaleString("tr-TR")} ürün daha`,
    sozlukYukleniyor: "Ürün listesi yükleniyor…",
    sozlukYok: "Ürün listesi alınamadı: okutmalar yine sayılır, adlar sonra görünür.",
    yukleniyor: "Yükleniyor…",
    okuyucuKapali: "Bu şubede barkod okuyucu kapalı: barkodu kutuya yazıp Enter'a basın.",
    stokKoduIpucu: "Barkodu olmayan ürünün stok kodunu yazın",
    urunAdsiz: (id) => `Ürün #${id}`,
    telefondaBaslik: "Bu telefonda bekleyen okutmalar",
    telefondaBekliyor: (ad, n) => `${ad}: ${n.toLocaleString("tr-TR")} okutma gönderilmeyi bekliyor`,
    telefondaGonderilemedi: (ad, n) => `${ad}: ${n.toLocaleString("tr-TR")} okutma yazılamadı`,
    telefondaBaskaMagaza: "başka mağazanın sayımı: o mağazayı seçin",
    telefondaAc: "Sayımı aç",
    baskaHesabin: (n) => `Bu telefonda başka bir hesabın ${n.toLocaleString("tr-TR")} okutması gönderilmeyi bekliyor: o hesapla girip sayımı açın.`,
    cikisUyarisi: (n) =>
      `Bu telefonda ${n.toLocaleString("tr-TR")} sayım okutmanız gönderilmeyi bekliyor. Çıkarsanız telefonda kalır ve bu hesapla yeniden girip sayımı açınca gönderilir. Yine de çıkılsın mı?`,
  },
  en: {
    baslik: "Stock count",
    listeAciklama: "Count by scanning barcodes. If the connection drops, scans wait on the phone and send when it's back.",
    belgeAdi: (id) => `Count #${id}`,
    sayimAc: "Start a count",
    sayimaDevam: "Continue counting",
    birlikte: {
      katil: (yer) => `Join count: ${yer}`,
      yerdeSuruyor: (yer, id, tur, bolumlu) =>
        `${yer}: ${{ tam: "full count", kategori: "category count", bolum: "section count" }[tur]} #${id} is in progress. Join it and ${bolumlu ? "scan your own section" : "scan along"} instead of starting a new one.`,
      yerdeBekliyor: (yer, id) => `${yer}: count #${id} isn't settled yet. You can start a new one once it's approved and applied at the till.`,
      bekleyeneGit: "Open count",
      yerNotu: "count in progress",
      sayiyor: (ad) => `Counting now: ${ad}`,
      ayniBolum: (ad) => `Someone else is counting this section now: ${ad}. A shelf scanned by both of you is counted twice; split the shelves or pick another section`,
      ayniYer: (ad) => `Someone else is scanning in this count now: ${ad}. A shelf scanned by both of you is counted twice; split the shelves`,
      birlikte: (ad) => `Counting with you: ${ad}`,
    },
    bos: "No counts yet",
    bosAciklama: "A full count covers the whole store; a category count covers the categories you choose.",
    tam: "Full count",
    bolum: "Category count",
    acilis: "Opening count",
    acan: (ad) => `Opened by ${ad}`,
    acildi: "Opened",
    sayilanUrun: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"} counted`,
    durum: {
      sayiliyor: "Counting",
      taslak: "Draft",
      kasada: "At the till",
      incelemede: "In review",
      onaylandi: "Approved",
      uygulandi: "Applied",
      iptal: "Cancelled",
      geri_cekildi: "Withdrawn",
    },
    sayimlar: "Stock counts",
    tumuSecili: "Counts are done one store at a time: choose the store at the top.",
    kafeSubesi: "This branch isn't a store: barcode counts are only for store branches.",
    stokKapali: "Stock is turned off for this store: turn on Stock in the branch settings.",
    subesiz: "Your account has no branch: store screens open only for an account with a branch. Ask an administrator to set your branch.",
    belgeYok: "Count not found",
    kapsamSoru: "What will you count?",
    tamAciklama: "Every product in the store",
    bolumAciklama: "The categories you choose and everything under them",
    kategoriler: "Categories",
    kategoriYok: "No products have a category yet: start a full count.",
    urunSayisi: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
    acilisAciklama: "The store's first count: the till's stock is set from it.",
    ac: "Start count",
    aciliyor: "Starting…",
    kategoriSecin: "Choose at least one category",
    acmaHatasi: {
      acik_sayim_var: "This location already has an open count: join that one.",
      acilis_yetki: "Only admins and managers can start an opening count.",
      acilis_uygulanmis: "This store already has an applied count: an opening count can only be the first one.",
      acilis_tek: "An opening count is done on its own: first finish and approve the open count, or cancel it.",
      sube_kapali: "Counts can't be started in a closed branch.",
      genel: "Couldn't start the count. Try again.",
    },
    sayilanYer: "Location to count",
    magaza: "Shop floor",
    acilisMagazada: "An opening count is only done on the shop floor",
    acilisDegil: {
      uyari: "This is not the opening count. Once it is approved, the opening count and loading from a file are closed.",
      isaretle: "If this is the store's first count, choose Full count and tick Opening count.",
      acikVar: "If this is the store's first count, cancel the open count first: an opening count is done on its own.",
      yetkiliAcar: "If this is the store's first count, an admin or a manager starts the opening count.",
      cevir: "Make it the opening count",
      cevriliyor: "Changing…",
      baslik: "Make this the opening count?",
      aciklama: "Everything scanned stays. The till's stock is set from this count and its differences aren't treated as losses; while counting you can also load counts from a file. This can't be undone.",
    },
    acilisIsareti: {
      uyari: "This store has no opening count. This is its first applied full count: if the stock was set from it, mark it as the opening count.",
      cevir: "Mark as the opening count",
      cevriliyor: "Marking…",
      baslik: "Mark this as the opening count?",
      aciklama: "Stock and counted quantities don't change. This count's differences leave the shrinkage report. This can't be undone.",
    },
    okutmayaKapali: "This count is closed: new scans aren't recorded.",
    bolumEtiket: "Shelf note",
    bolumYerTutucu: "e.g. Shelf 3",
    bolumIpucu: "Shown as the product's location once the count is approved and applied. Change it when you move to another shelf",
    rafSil: "Clear shelf note",
    sonRaflar: "Recent shelves",
    rafNotu: {
      baslik: "Change a wrong shelf note",
      ipucu: "Lists only products whose location comes from this count. Stock and the count don't change",
      eski: "Wrong shelf",
      sec: "Choose the shelf",
      yeni: "Right shelf",
      degistir: "Change",
      yok: "No shelf note to change",
      secenek: (raf, n) => `${raf} (${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"})`,
      degisti: (n) => `Shelf note changed for ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
    },
    farkliUrun: (n) => (n === 1 ? "product" : "products"),
    sayacAdedi: (n) => (n === 1 ? "unit" : "units"),
    adet: "units",
    durumSatiri: (urun, adet) => `${urun.toLocaleString("en-GB")} ${urun === 1 ? "product" : "products"} · ${adet.toLocaleString("en-GB")} ${adet === 1 ? "unit" : "units"}`,
    kapsamUrun: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"} in the chosen categories`,
    sonOkutmalar: "Recent scans",
    bosOkutma: "Start scanning: each scan counts one unit.",
    bilinmeyen: "Unknown barcode",
    bilinmeyenAciklama: "Not in the catalogue, counted anyway; matched automatically once the product is added",
    toplam: (n) => `Total ${n.toLocaleString("en-GB")}`,
    geriAlindi: "Undone",
    geriAlma: "Undo",
    sonuGeriAl: "Undo last scan",
    adetDuzelt: "Change quantity",
    adetDuzeltBaslik: (ad) => `${ad}: change quantity`,
    yeniAdet: "Quantity",
    adetSifirNotu: "Enter 0 to undo the scan.",
    kaydet: "Save",
    vazgec: "Cancel",
    adetGecersiz: "Enter zero or a whole number",
    kesirli: (ad) => `${ad} isn't counted in units (metres or kilos), so it can't be scanned into the count.`,
    sayildi: (ad) => `${ad} counted`,
    bekleyen: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "scan" : "scans"} waiting to send`,
    hepsiGitti: "All scans sent",
    cevrimdisi: "Offline: scans are saved on this phone",
    gonderilemedi: (neden) => `Couldn't send: ${neden}`,
    yenidenDenenecek: "It will retry automatically.",
    oturumKapandi: "You're signed out: sign in again. Your scans are saved on this phone",
    simdiGonder: "Send now",
    gonderiliyor: "Sending…",
    bekliyor: "Waiting",
    reddedilenler: "Scans that weren't recorded",
    listedenKaldir: "Clear list",
    redNedeni: {
      adetle_sayilmiyor: "This product isn't counted in units (metres or kilos)",
      urun_yok: "The product isn't in this store's catalogue",
      geri_alinan_yok: "The scan being undone isn't in this count",
      geri_alinan_tutmuyor: "The undo doesn't match the scan's quantity",
      zaten_geri_alindi: "This scan was already undone",
      geri_alma_geri_alinmaz: "An undo can't be undone: scan the product again",
      barkod_uzun: "The barcode is too long",
      toplam_cok: "This product's total is too large",
      okutma_bolundu: "The scan was split: correct the quantity on its new lines",
      belge_kapali: "The count is closed (approved or cancelled)",
      kimlik_gecersiz: "The scan couldn't be read",
      barkod_yok: "No barcode",
      adet_gecersiz: "Invalid quantity",
      bolum_uzun: "The shelf note is too long",
      zaman_gecersiz: "The scan's time couldn't be read",
      gecersiz: "The scan couldn't be read",
      belge_yok: "Count not found",
      cok_buyuk: "Too many scans in one send",
      baska_kullanici: "These scans belong to another account",
      perakende_degil: "This branch isn't a store",
      stok_kapali: "Stock is turned off for this store",
      sube_kapali: "The branch is closed",
      sube_yok: "No branch selected",
      yetki_yok: "You don't have permission to count",
      oturum_yok: "You're signed out",
      sunucu: "the server didn't respond",
      ag: "no connection",
    },
    redBilinmeyen: "Not recorded",
    sunucuHatasi: "the server didn't respond",
    sayilanlar: "Counted products",
    dahaFazla: (n) => `${n.toLocaleString("en-GB")} more ${n === 1 ? "product" : "products"}`,
    sozlukYukleniyor: "Loading the product list…",
    sozlukYok: "Couldn't load the product list: scans still count and names appear later.",
    yukleniyor: "Loading…",
    okuyucuKapali: "The barcode scanner is off for this branch: type the barcode in the box and press Enter.",
    stokKoduIpucu: "For an item without a barcode, type its stock code",
    urunAdsiz: (id) => `Product #${id}`,
    telefondaBaslik: "Scans waiting on this phone",
    telefondaBekliyor: (ad, n) => `${ad}: ${n.toLocaleString("en-GB")} ${n === 1 ? "scan" : "scans"} waiting to be sent`,
    telefondaGonderilemedi: (ad, n) => `${ad}: ${n.toLocaleString("en-GB")} ${n === 1 ? "scan" : "scans"} not recorded`,
    telefondaBaskaMagaza: "another store's count: select that store",
    telefondaAc: "Open count",
    baskaHesabin: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "scan" : "scans"} from another account ${n === 1 ? "is" : "are"} waiting on this phone: sign in with that account and open the count.`,
    cikisUyarisi: (n) =>
      `${n.toLocaleString("en-GB")} of your count ${n === 1 ? "scan is" : "scans are"} still waiting on this phone. If you sign out they stay here and are sent when you sign in again with this account and open the count. Sign out anyway?`,
  },
});

/** Dilin metinleri; tanınmayan dil Türkçe */
export function sayimMetinleri(dil: string | null | undefined): SayimMetinleri {
  return dil === "en" ? SAYIM_METINLERI.en : SAYIM_METINLERI.tr;
}

/** Reddin şubenin dilindeki nedeni (tanınmayan kod: "Yazılmadı") */
export function redMetni(kod: string | null | undefined, dil: string | null | undefined): string {
  const m = sayimMetinleri(dil);
  return (kod && m.redNedeni[kod]) || m.redBilinmeyen;
}

/**
 * Mağaza sayımı sayfalarının sekme başlığı (belge adı; ekran okuyucusu da okur), seçili şubenin dilinde: Sayımlar, Sayım aç ya
 * da sayımın adı. Şube yoksa ("Tümü") ya da dili Türkçeyse Türkçe. Telefonun üst çubuğu ve alt menüsü panelin ortak menü
 * adlarını kullanır (Türkçe; docs/MAGAZA-STOK.md › Telefonun sayım ekranları)
 */
export function sayimSayfaBasligi(sube: { locale?: string | null } | null | undefined, sayfa: "liste" | "yeni" | string): string {
  const m = sayimMetinleri(sube?.locale === "en" ? "en" : "tr");
  if (sayfa === "liste") return m.baslik;
  if (sayfa === "yeni") return m.sayimAc;
  return /^\d{1,10}$/.test(sayfa) ? m.belgeAdi(Number(sayfa)) : m.baslik;
}
