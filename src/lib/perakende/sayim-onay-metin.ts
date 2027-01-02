/**
 * Mağaza sayımının bitiş ve onay ekranlarının metinleri, şubenin diline göre (KP-48b; KP-48a'nın kalıbı:
 * src/lib/perakende/sayim-metin.ts). Ekran okuyucusunun okuduğu ad dahil her metin iki dilde; tanınmayan dil Türkçe. Başlıklarda
 * sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { KASA_MENUYU_YENILE } from "../asilpos/kasa-yollari";
import { degerBilinmez, yonTopla, type DegerYonu } from "./maliyet-tutari";
import { sifirlamaDahilNet, type BilinmeyenHali, type FarkDegeri, type FarkSuzgeci, type GeridekiNeden, type SayimEylemHatasi } from "./sayim-onay";
import type { BelgeTuru } from "./stok-belgesi";
import type { KasaStokDurumu } from "./stok-kasa";
import type { YazilmayanYolMetni } from "./yazilmayan-okutma";
import { fiyatMetni } from "./urun-metin";
import { magazaHata, magazaIngilizcesi } from "./hata-metin";
import { katalog } from "../dil/katalog";

type Sayi = (n: number) => string;

export interface OnayMetinleri {
  // Eylemler
  bitir: string;
  bitirBaslik: string;
  bitirAciklama: string;
  bitirOnay: string;
  bitiriliyor: string;
  cihazlarBaslik: string;
  cihazYok: string;
  okutmaSayisi: Sayi;
  sonTemas: string;
  kuyruktaBekleyen: Sayi;
  kuyrukBildirilmedi: string;
  hepsiGonderildi: string;
  /** Başka cihazın son gönderiminde kuyruğu boştu: bilgi o anındır (çevrimdışı telefon sonra okutmuş olabilir) */
  hepsiGonderildiAn: (saat: string) => string;
  cevrimdisiNotu: string;
  bu: string;
  kasa: string;
  telefon: string;
  /** Dosyadan yüklenen sayımın cihaz satırı (KP-48c) */
  dosya: (ad: string) => string;
  hala: (kisi: string, cihaz: string) => string;
  /** Kişi adı bilinmeyen cihaz (kasada adı gönderilmemiş okutma) */
  halaCihaz: (cihaz: string) => string;
  halaNeden: Record<GeridekiNeden, string>;
  geriKalanNotu: string;
  yerelBekleyen: Sayi;
  /** Bitir ve Tamamla pencerelerinde katalogda olmayan kodlar: ilk birkaçı ve kalanın sayısı */
  bilinmeyenKodlar: (kodlar: string, kalan: number) => string;
  yukleniyor: string;
  vazgec: string;
  kapat: string;
  yenidenYukle: string;
  /** Bağlantı kopunca ya da nedeni bilinmeyen hatada */
  baglantiHatasi: string;
  saymayaDevam: string;
  saymayaDevamBaslik: string;
  saymayaDevamAciklama: string;
  iptal: string;
  iptalBaslik: string;
  iptalAciklama: string;
  geriCek: string;
  geriCekBaslik: string;
  geriCekAciklama: string;
  neden: string;
  nedenYerTutucu: string;
  hazirNedenler: { iptal: string[]; geriCek: string[] };
  incele: string;
  // Durum
  durumBaslik: string;
  durumMetni: { kasada: string; incelemede: string; incelemedeSayan: string; onaylandi: string; uygulandi: string; uygulandiEgitim: string; iptal: string; geri_cekildi: string; sayanBitti: string };
  kasaBekliyor: Record<string, string>;
  kasaStok: Record<Exclude<KasaStokDurumu, "destekliyor">, string>;
  geriCekilemez: string;
  uygulanmayan: Sayi;
  uygulanmayaniGor: string;
  /** Belge kapandıktan sonra gelen, belgeye yazılmayan okutmalar (yalnız yetkili; docs/MAGAZA-STOK.md › Yazılmayan okutmalar) */
  yazilmayan: YazilmayanYolMetni & {
    baslik: string;
    aciklama: string;
    /** Kasa bir gönderimlik okutma yolladıysa */
    kasaDevami: string;
    /** Listedeki satırın işareti */
    var: string;
    taninmayan: string;
    barkodsuz: string;
    geriAlma: string;
    kalem: Sayi;
    /** Okutma ekranında katlı duran listenin özeti */
    goster: Sayi;
  };
  acikSayimaGit: string;
  egitimUyarisi: string;
  nedenSatiri: (neden: string) => string;
  bitirdi: string;
  onaylayan: (ad: string) => string;
  sayimBitti: string;
  // Fark listesi
  farkBaslik: string;
  farkHazirDegil: string;
  suzgec: Record<FarkSuzgeci, string>;
  suzgecAciklama: Partial<Record<FarkSuzgeci, string>>;
  /** Bilinmeyen barkod süzgecinin açıklaması, ürünü eklemenin o sayımda ne yapacağına göre */
  bilinmeyenAciklama: Record<BilinmeyenHali, string>;
  /** Barkodun ürünü sayımdan sonra kataloğa eklenmiş */
  bilinmeyenTaninan: (n: number, hepsi: number) => string;
  bilinmeyenUrunu: (ad: string, arsiv: boolean, adetsiz?: boolean) => string;
  ara: string;
  araYerTutucu: string;
  araDugme: string;
  temizle: string;
  urun: string;
  sayilan: string;
  beklenen: string;
  fark: string;
  barkod: string;
  okutma: string;
  isaret: { sayilmadi: string; ikiKez: string; kasadaYok: string; hareket: string; kapsamDisi: string; uygulanmadi: Record<string, string> };
  bos: string;
  bosArama: string;
  sayfa: (n: number, toplam: number) => string;
  onceki: string;
  sonraki: string;
  satirAraligi: (bas: number, son: number, toplam: number) => string;
  ozet: { farkOlan: string; eksik: string; fazla: string; sayilmayan: string; kasadaYok: string; ikiKez: string; bilinmeyen: string };
  // Onay
  onayBaslik: string;
  karar: string;
  kararAciklama: Sayi;
  degistirme: string;
  degistirmeAciklama: string;
  sifirla: string;
  sifirlaAciklama: Sayi;
  kararSecin: string;
  onayla: string;
  onaylaniyor: string;
  onayPencereBaslik: string;
  onayGeriAlinmaz: string;
  degisecek: Sayi;
  sifirlanacak: Sayi;
  sayilmayanDegismez: Sayi;
  /** Kasaya giden belgenin durum kartında ne kadar süreceği (sayım, mal kabul, çıkış, transfer) */
  kasaSuresi: { olagan: string; uzadi: string; gecikti: string };
  eksikFazla: (eksik: number, fazla: number) => string;
  /**
   * Farkın para değeri (KP-24b; yalnız yöneticide çizilir). Tutarlar biçimlenmiş gelir (şubenin para birimiyle: fiyatMetni ›
   * paraBicimi); metin yalnız cümleyi kurar
   */
  deger: {
    baslik: string;
    not: string;
    eksik: string;
    fazla: string;
    net: string;
    sutun: string;
    satirMaliyetsiz: string;
    maliyetsiz: (urun: number, adet: number) => string;
    /** Tutarın yerine: yöndeki hiçbir ürünün alış maliyeti yok */
    hesaplanamadi: string;
    /** Penceredeki tutarlar; null: hesaplanamadı */
    pencereEksikFazla: (eksik: string | null, fazla: string | null) => string;
    pencereNet: (net: string | null) => string;
    pencereSifirlanacak: (tutar: string | null) => string;
    /** Sıfırla seçiliyken: fazla − eksik − sıfırlanacakların değeri (işlem geçmişinin "net"iyle aynı anlam) */
    pencereSifirlamaDahilNet: (net: string | null) => string;
  };
  // Hatalar
  hata: (h: SayimEylemHatasi) => string;
  tamam: Record<"bitir" | "devam" | "onayla" | "iptal" | "geri_cek", string>;
}

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const cogul = (n: number, tek: string, cok: string) => `${en(n)} ${n === 1 ? tek : cok}`;

export const ONAY_METINLERI = katalog<OnayMetinleri>("sayım onayı", {
  tr: {
    bitir: "Bitir",
    bitirBaslik: "Sayım bitsin mi?",
    bitirAciklama: "Sayım kasaya gider, fark kasada hesaplanır ve yetkili onaylar. Bitirdikten sonra gelen okutma da yazılır; sayım yeniden kasaya gider.",
    bitirOnay: "Sayımı bitir",
    bitiriliyor: "Bitiriliyor…",
    cihazlarBaslik: "Okutan cihazlar",
    cihazYok: "Henüz okutma yok",
    okutmaSayisi: (n) => `${tr(n)} okutma`,
    sonTemas: "Son gönderim",
    kuyruktaBekleyen: (n) => `Telefonda ${tr(n)} okutma bekliyor`,
    kuyrukBildirilmedi: "Bekleyen bilinmiyor",
    hepsiGonderildi: "Hepsi gönderildi",
    hepsiGonderildiAn: (saat) => `Son gönderimde (${saat}) hepsi gönderilmişti`,
    cevrimdisiNotu: "Çevrimdışı telefondaki okutmalar burada görünmez; bitirmeden önce okutanlara sorun.",
    bu: "bu cihaz",
    kasa: "Kasa",
    telefon: "Telefon",
    dosya: (ad) => `Dosya: ${ad}`,
    hala: (kisi, cihaz) => `${kisi} (${cihaz}) hâlâ okutuyor olabilir`,
    halaCihaz: (cihaz) => `${cihaz} hâlâ okutuyor olabilir`,
    halaNeden: { bekleyen: "telefonunda gönderilmemiş okutma var", yeni: "son birkaç dakikada okuttu" },
    geriKalanNotu: "Yine de bitirebilirsiniz: geç gelen okutma yazılır ve sayım yeniden kasaya gider.",
    yerelBekleyen: (n) => `Bu telefonda ${tr(n)} okutma henüz gönderilmedi`,
    bilinmeyenKodlar: (kodlar, kalan) => `Bilinmeyen kodlar (stoğa girmez): ${kodlar}${kalan > 0 ? ` ve ${kalan.toLocaleString("tr-TR")} kod daha` : ""}`,
    yukleniyor: "Yükleniyor…",
    vazgec: "Vazgeç",
    kapat: "Kapat",
    yenidenYukle: "Yeniden yükle",
    baglantiHatasi: "Tamamlanamadı. Bağlantıyı denetleyip yeniden deneyin.",
    saymayaDevam: "Saymaya devam",
    saymayaDevamBaslik: "Sayım yeniden açılsın mı?",
    saymayaDevamAciklama: "Kasanın farkı silinir, telefonlar yeniden okutabilir. Sayım bitince fark yeniden hesaplanır.",
    iptal: "İptal et",
    iptalBaslik: "Sayım iptal edilsin mi?",
    iptalAciklama: "Stok değişmez, okutmalar kayıtta kalır. İptal geri alınmaz: yeniden saymak için yeni sayım açılır.",
    geriCek: "Geri çek",
    geriCekBaslik: "Onaylı sayım geri çekilsin mi?",
    geriCekAciklama: "Kasa henüz uygulamadıysa stok değişmez. Kasa geri çekmeden önce uyguladıysa uygulama geçerli kalır.",
    neden: "Neden",
    nedenYerTutucu: "Kısaca yazın",
    hazirNedenler: { iptal: ["Yanlış açıldı", "Yeniden sayılacak", "Deneme sayımı"], geriCek: ["Fark hatalı", "Yeniden sayılacak", "Kasa bekletiyor"] },
    incele: "İncele ve onayla",
    durumBaslik: "Durum",
    durumMetni: {
      kasada: "Kasa farkı hesaplıyor",
      incelemede: "Fark hazır: inceleyip onaylayın",
      incelemedeSayan: "Fark hazır, yetkili onaylayacak",
      onaylandi: "Onaylandı, kasaya gidiyor",
      uygulandi: "Kasa uyguladı",
      uygulandiEgitim: "Kasa eğitimde uyguladı (gerçek stok değişmedi)",
      iptal: "İptal edildi",
      geri_cekildi: "Geri çekildi",
      sayanBitti: "Sayım bitti, yetkili onaylayacak",
    },
    kasaBekliyor: {
      urun_yok: `Kasa bekliyor: bir ürün kasada yok. Ürün kendiliğinden gelir, acele varsa kasada ${KASA_MENUYU_YENILE}'ye basın`,
      depo_yok: "Kasa belgedeki depoyu tanımıyor: kasanın Stok ekranı açılınca ya da 'Panelden belgeleri al' denince düzelir",
      onceki_belge: "Kasa önce bekleyen mal kabul, stok çıkışı ya da depo transferini işleyecek, sonra bu sayımı kendiliğinden alır",
      seviye: "Kasa bekliyor: kasanın sürümü bu belgeyi bilmiyor, güncellenince alır",
      bicim: "Kasa bekliyor: belge okunamadı",
      yeniden_hesap: "Kasa farkı yeniden hesaplıyor: yetkili yeniden onaylayacak",
      egitim_degisti: "Kasanın eğitim kipi değişti: fark yeniden hesaplanıyor",
    },
    kasaStok: {
      desteklemiyor: "Kasanın sürümü stok belgesini desteklemiyor; kasa güncellenince kendiliğinden alır",
      kapali: "Kasada stok kapalı (şube profili kasaya henüz ulaşmadı)",
      bilinmiyor: "Kasa panele henüz bağlanmadı: belgeyi kasa bağlanınca alır",
    },
    geriCekilemez: "Kasa uyguladı: geri çekilemez",
    uygulanmayan: (n) => `Kasa ${tr(n)} satırı uygulamadı`,
    uygulanmayaniGor: "Uygulanmayanları gör",
    yazilmayan: {
      baslik: "Belgeye yazılmayan okutmalar",
      aciklama: "Bu okutmalar belge kapandıktan sonra geldi, adetleri belgeye ve stoğa girmedi.",
      yapilacak: {
        sayim: "Rafı kontrol edin; stok tutmuyorsa yeni sayımla düzeltin.",
        mal_kabul: "Mal gerçekten geldiyse yeni mal kabulle girin.",
        cikis: "Mal gerçekten çıktıysa yeni stok çıkışıyla düşün.",
        transfer: "Mal gerçekten taşındıysa aynı yönde yeni transferle girin.",
      },
      eksi: {
        sayim: "Eksi adet yazılmayan geri almadır: sayımda o kadar fazla kayıtlı. Rafı kontrol edin, stok tutmuyorsa yeni sayımla düzeltin.",
        mal_kabul: "Eksi adet yazılmayan geri almadır: belgede o kadar fazla giriş var. Fazlasını yeni stok çıkışıyla düşün.",
        cikis: "Eksi adet yazılmayan geri almadır: belgede o kadar fazla çıkış var. Fazlasını Düzeltme türünde yeni mal kabulle geri girin.",
        transfer: "Eksi adet yazılmayan geri almadır: belgede o kadar fazla taşınmış. Fazlasını ters yönde yeni transferle geri taşıyın.",
      },
      sayimAcik: {
        yapilacak: "Sayım yeniden açık: rafı kontrol edin, eksik ürünleri şimdi bu sayıma okutun. Okuttukça bu liste değişmez.",
        eksi: "Eksi adet yazılmayan geri almadır: sayımda o kadar fazla kayıtlı, fazla okutmayı şimdi geri alın.",
      },
      sayimOnaysiz: {
        yapilacak: "Rafı kontrol edin; eksik varsa onaydan önce Saymaya devam'a dokunup okutun.",
        eksi: "Eksi adet yazılmayan geri almadır: sayımda o kadar fazla kayıtlı. Onaydan önce Saymaya devam'a dokunup fazla okutmayı geri alın.",
      },
      eksiEtkisiz: "Eksi adet yazılmayan geri almadır. Bu belge stoğa girmedi: eksi satır için bir şey yapmayın.",
      kasaDevami: "Kasadaki okutmaların devamı buraya gelmemiş olabilir: kasanın Denetim kaydında yazılmayan okutma sayısına bakın.",
      var: "Yazılmayan okutma var",
      taninmayan: "Bilinmeyen barkod",
      barkodsuz: "Barkodu yok",
      geriAlma: "Geri alma yazılmadı",
      kalem: (n) => `${n.toLocaleString("tr-TR")} barkod`,
      goster: (n) => `${n.toLocaleString("tr-TR")} barkodu göster`,
    },
    acikSayimaGit: "Açık sayıma git",
    egitimUyarisi: "Kasa eğitim kipinde: bu sayım gerçek stoğa uygulanmaz",
    nedenSatiri: (n) => `Neden: ${n}`,
    bitirdi: "Bitirildi",
    onaylayan: (ad) => `Onaylayan: ${ad}`,
    sayimBitti: "Sayım bitti: okutma kapandı",
    farkBaslik: "Fark listesi",
    farkHazirDegil: "Fark kasada hesaplanınca burada görünür.",
    suzgec: { hepsi: "Hepsi", fark: "Fark olan", azalan: "Stok azalıyor", artan: "Önce sayılmış, artıyor", hesapsiz: "Kasa hesaplamadı", karisik: "Sayılırken hareket olmuş", sayilmayan: "Sayılmayan", iki_kez: "İki kez sayılmış olabilir", bilinmeyen: "Bilinmeyen barkod", kasada_yok: "Kasada yok", uygulanmadi: "Uygulanmayan" },
    suzgecAciklama: {
      sayilmayan: "Kapsamda olup bu sayımda okutulmayan ürünler: onayda Değiştirme ya da Sıfırla seçilir.",
      iki_kez: "Aynı bölümde aynı ürün iki ayrı cihazdan okutulmuş: iki kişi aynı rafı saymış olabilir.",
      kasada_yok: "Kasada karşılığı olmayan ürünler: kasa bu satırları uygulamaz.",
      uygulanmadi: "Kasanın uygulamadığı satırlar ve nedeni. “Kasada başka bir ürünle aynı” yazıyorsa kasadaki tek ürün iki ürünün kodunu taşıyordur: kasadaki ürünün barkoduna ve stok koduna bakın, yanlış olanı düzeltin, sonra iki ürünü yeniden sayın.",
    },
    bilinmeyenAciklama: {
      acik: "Katalogda olmayan barkodlar: stoğa girmez. Onaydan önce ürünü kataloğa ekleyin ya da barkodunu tanıtın: okutma kendiliğinden eşleşir, sayım yeniden kasaya gider. Yeniden okutmak gerekmez.",
      toplanir: "Bu barkodlar okutulurken ürünlerde yoktu, sayım onaylandığı için stoğa girmedi. Ürünü şimdi eklemek bu sayımı değiştirmez. Adedi stoğa almak için önce ürünü ekleyin, sonra sayım listesinden “Sayımları topla”yı açın (en az iki sayım gerekir) ya da ürünü yeniden sayın.",
      yazildi: "Bu barkodlar okutulurken ürünlerde yoktu, sayım onaylandığı için stoğa girmedi. Ürünü şimdi eklemek bu sayımı değiştirmez: ekledikten sonra ürünü yeniden sayın.",
      stoksuz_toplanir: "Bu barkodlar okutulurken ürünlerde yoktu ve bu sayım stoğa yazılmadı. Ürünü şimdi eklemek bunu değiştirmez. Adedi stoğa almak için önce ürünü ekleyin, sonra sayım listesinden “Sayımları topla”yı açıp bu sayımı da seçin (en az iki sayım gerekir) ya da ürünü yeniden sayın.",
      stoksuz: "Bu barkodlar okutulurken ürünlerde yoktu. Bu sayım stoğa yazılmadı; ürünü şimdi eklemek bunu değiştirmez.",
    },
    bilinmeyenTaninan: (n, hepsi) => `${hepsi.toLocaleString("tr-TR")} barkoddan ${n.toLocaleString("tr-TR")} tanesi artık ürünlerde`,
    bilinmeyenUrunu: (ad, arsiv, adetsiz) => `${arsiv ? "Arşivdeki ürün" : "Artık ürünlerde"}: ${ad}${adetsiz ? ". Adetle satılmıyor, sayıma girmez" : ""}`,
    ara: "Ara",
    araYerTutucu: "Ürün adı ya da barkod",
    araDugme: "Ara",
    temizle: "Temizle",
    urun: "Ürün",
    sayilan: "Sayılan",
    beklenen: "Beklenen",
    fark: "Fark",
    barkod: "Barkod",
    okutma: "Okutma",
    isaret: {
      sayilmadi: "Sayılmadı",
      ikiKez: "İki kez sayılmış olabilir",
      kasadaYok: "Kasada yok",
      hareket: "Sayım sırasında satış ya da hareket",
      kapsamDisi: "Kategorilerin dışında",
      uygulanmadi: { urun_yok: "Uygulanmadı: kasada karşılığı yok", hizmet: "Uygulanmadı: hizmet ürünü", ortak_kod: "Uygulanmadı: kasada başka bir ürünle aynı" },
    },
    bos: "Bu süzgeçte ürün yok",
    bosArama: "Aramayla eşleşen ürün yok",
    sayfa: (n, t) => `Sayfa ${tr(n)} / ${tr(t)}`,
    onceki: "Önceki",
    sonraki: "Sonraki",
    satirAraligi: (b, s, t) => `${tr(b)}–${tr(s)} / ${tr(t)}`,
    ozet: { farkOlan: "fark olan ürün", eksik: "eksik adet", fazla: "fazla adet", sayilmayan: "sayılmayan ürün", kasadaYok: "kasada yok", ikiKez: "iki kez sayılmış olabilir", bilinmeyen: "bilinmeyen barkod" },
    onayBaslik: "Onay",
    karar: "Sayılmayan ürünler",
    kararAciklama: (n) => `Kasa ${tr(n)} ürünün sayılmadığını bildirdi. Ne olsun? Seçmeden onaylanmaz.`,
    degistirme: "Değiştirme",
    degistirmeAciklama: "Bu sayımda okutulmayan ürünlerin stoğu olduğu gibi kalır. Mağazayı birkaç sayımda sayıyorsanız güvenli seçim budur.",
    sifirla: "Sıfırla",
    sifirlaAciklama: (n) => (n ? `Sayılmayanların stoğu sıfırlanır (${tr(n)} adet düşer): rafta yoklar.` : "Sayılmayanların stoğu sıfırlanır: rafta yoklar. Düşecek adet yok."),
    kararSecin: "Sayılmayan ürünler için seçim yapın",
    onayla: "Onayla",
    onaylaniyor: "Onaylanıyor…",
    onayPencereBaslik: "Sayım onaylansın mı?",
    onayGeriAlinmaz: "Onay geri alınmaz; kasa uygulamadan önce geri çekebilirsiniz.",
    degisecek: (n) => `${tr(n)} ürünün stoğu değişecek`,
    sifirlanacak: (n) => (n ? `${tr(n)} sayılmayan ürün sıfırlanacak` : "Sayılmayan ürünlerin stoğu değişmez"),
    kasaSuresi: { olagan: "Kasa açıksa birkaç saniye sürer, sayfa kendiliğinden yenilenir", uzadi: "Kasadan henüz yanıt gelmedi. Kasa açıksa en çok 10 dakika sürer, sayfa kendiliğinden yenilenir", gecikti: "Kasa bilgisayarı kapalı ya da çevrimdışı olabilir" },
    sayilmayanDegismez: (n) => `${tr(n)} sayılmayan ürün değişmeyecek`,
    eksikFazla: (e, f) => `${tr(e)} adet eksik, ${tr(f)} adet fazla`,
    deger: {
      baslik: "Farkın değeri",
      not: "Bugünkü alış maliyetiyle. Yalnız yönetici görür.",
      eksik: "eksiğin değeri",
      fazla: "fazlanın değeri",
      net: "net değer",
      sutun: "Değer",
      satirMaliyetsiz: "Maliyet yok",
      maliyetsiz: (n, adet) => `${tr(n)} ürünün (${tr(adet)} adet) alış maliyeti yok, değere katılmadı.`,
      hesaplanamadi: "hesaplanamadı",
      pencereEksikFazla: (e, f) => `Değeri: ${e === null ? "eksik hesaplanamadı" : `${e} eksik`}, ${f === null ? "fazla hesaplanamadı" : `${f} fazla`}`,
      pencereNet: (n) => (n === null ? "Net değer hesaplanamadı" : `Net değer: ${n} (bugünkü alış maliyetiyle)`),
      pencereSifirlanacak: (t) => (t === null ? "Sıfırlanacakların değeri hesaplanamadı" : `Sıfırlanacakların değeri: ${t} düşer`),
      pencereSifirlamaDahilNet: (n) => (n === null ? "Sıfırlama dahil net değer hesaplanamadı" : `Sıfırlama dahil net değer: ${n}`),
    },
    hata: (h) => {
      switch (h.kod) {
        case "belge_degisti":
          return "Belge değişti, yeniden yükleyin";
        case "okutma_yok":
          return "Sayımda okutulmuş ürün yok: önce okutun ya da sayımı iptal edin";
        case "cok_satir":
          return "Sayım 12.000 ürünü aşıyor: bölüm bölüm sayın";
        case "kesirli":
          return `Sayımda adetle sayılmayan ürün var (${h.ad}): okutmasını geri alın`;
        case "kasaya_sigmaz":
          return "Sayım kasaya tek parça gidemeyecek kadar büyük: bölüm bölüm sayın";
        case "karar_yok":
          return "Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla";
        case "sifirla_olmaz":
          return "Sıfırla seçilemez: belge çok büyük; bölüm bölüm sayın ya da Değiştirme'yi seçin";
        case "bakilmadi":
          return magazaHata.tr.belge.onay.bakilmadi;
        case "belge_yaniti":
          return magazaHata.tr.belge.onay.belgeYaniti;
        case "belge_kasada":
          return magazaHata.tr.belge.onay.belgeKasada;
        case "hareket_degisti":
          return magazaHata.tr.belge.onay.hareketDegisti;
        case "zaten_bitti":
          return "Sayım zaten bitirildi ya da sürüyor: sayfayı yeniden yükleyin";
        case "zaten_onaylandi":
          return "Sayım zaten onaylandı";
        case "kasada_hesaplaniyor":
          return "Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın";
        case "uygulandi":
          return "Kasa uyguladı: geri çekilemez, düzeltmeyi yeni sayımla yapın";
        case "iptal_edilmis":
          return "Sayım iptal edilmiş";
        case "geri_cekilmis":
          return "Sayım geri çekilmiş";
        case "neden_kisa":
          return "Nedenini yazın (en az 3 karakter)";
        case "neden_uzun":
          return "Neden en çok 300 karakter";
        case "yetki_yok":
          return "Bu işlemi yalnız yönetici ve müdür yapar";
        case "belge_yok":
          return "Sayım bulunamadı";
        case "sube_kapali":
          return "Kapalı şubede sayım değişmez";
        case "acilis_olmaz":
          return "Bu sayım açılış sayımına çevrilemez: sayfayı yeniden yükleyin";
        case "acilis_duze_dondu":
          return "Mağazada uygulanmış bir sayım var. Bu sayım artık açılış sayımı değil, düz sayım: farkı kayıp sayılır. Onaylanmadı; sayfayı yeniden yükleyip yeniden onaylayın.";
        case "genel":
          return h.metin || "İşlem tamamlanamadı. Yeniden deneyin.";
      }
    },
    tamam: { bitir: "Sayım bitti, kasaya gitti", devam: "Sayım yeniden okutmaya açıldı", onayla: "Sayım onaylandı, kasaya gidiyor", iptal: "Sayım iptal edildi", geri_cek: "Sayım geri çekildi" },
  },
  en: {
    bitir: "Finish",
    bitirBaslik: "Finish this count?",
    bitirAciklama: "The count goes to the till, the till works out the difference and a manager approves it. Scans that arrive after you finish are still recorded and the count goes back to the till.",
    bitirOnay: "Finish count",
    bitiriliyor: "Finishing…",
    cihazlarBaslik: "Devices that scanned",
    cihazYok: "No scans yet",
    okutmaSayisi: (n) => cogul(n, "scan", "scans"),
    sonTemas: "Last sent",
    kuyruktaBekleyen: (n) => `${cogul(n, "scan", "scans")} waiting on the phone`,
    kuyrukBildirilmedi: "Waiting scans unknown",
    hepsiGonderildi: "All sent",
    hepsiGonderildiAn: (saat) => `All sent as of ${saat}`,
    cevrimdisiNotu: "Scans waiting on an offline phone don't show here; check with the people scanning before you finish.",
    bu: "this device",
    kasa: "Till",
    telefon: "Phone",
    dosya: (ad) => `File: ${ad}`,
    hala: (kisi, cihaz) => `${kisi} (${cihaz}) may still be scanning`,
    halaCihaz: (cihaz) => `${cihaz} may still be scanning`,
    halaNeden: { bekleyen: "their phone has scans that haven't been sent", yeni: "they scanned in the last few minutes" },
    geriKalanNotu: "You can still finish: late scans are recorded and the count goes back to the till.",
    yerelBekleyen: (n) => `${cogul(n, "scan", "scans")} on this phone ${n === 1 ? "hasn't" : "haven't"} been sent yet`,
    bilinmeyenKodlar: (kodlar, kalan) => `Unknown codes (not added to stock): ${kodlar}${kalan > 0 ? ` and ${kalan.toLocaleString("en-GB")} more` : ""}`,
    yukleniyor: "Loading…",
    vazgec: "Not now",
    kapat: "Close",
    yenidenYukle: "Reload",
    baglantiHatasi: "Couldn't finish. Check the connection and try again.",
    saymayaDevam: "Reopen count",
    saymayaDevamBaslik: "Reopen this count?",
    saymayaDevamAciklama: "The till's difference is cleared and phones can scan again. The difference is worked out again when the count is finished.",
    iptal: "Cancel count",
    iptalBaslik: "Cancel this count?",
    iptalAciklama: "Stock doesn't change and the scans stay on record. This can't be undone: start a new count to count again.",
    geriCek: "Withdraw",
    geriCekBaslik: "Withdraw the approved count?",
    geriCekAciklama: "If the till hasn't applied it yet, stock doesn't change. If the till applied it before the withdrawal, the change stays.",
    neden: "Reason",
    nedenYerTutucu: "A short note",
    hazirNedenler: { iptal: ["Opened by mistake", "Will count again", "Practice count"], geriCek: ["Difference is wrong", "Will count again", "Till is holding it"] },
    incele: "Review and approve",
    durumBaslik: "Status",
    durumMetni: {
      kasada: "The till is working out the difference",
      incelemede: "Difference ready: review and approve",
      incelemedeSayan: "Difference ready, a manager will approve it",
      onaylandi: "Approved, on its way to the till",
      uygulandi: "Applied at the till",
      uygulandiEgitim: "Applied at the till in training mode (real stock didn't change)",
      iptal: "Cancelled",
      geri_cekildi: "Withdrawn",
      sayanBitti: "The count is finished, a manager will approve it",
    },
    kasaBekliyor: {
      urun_yok: "The till is waiting: a product is not on the till. It arrives by itself; if you are in a hurry, tap Admin › Products › Refresh products on the till",
      depo_yok: "The till does not know the stockroom on this document: it resolves when the Stock screen is opened on the till or documents are fetched again",
      onceki_belge: "The till will first apply the waiting goods receipt, stock removal or stock transfer, then take this count by itself",
      seviye: "The till is waiting: its version doesn't know this document yet and will pick it up after updating",
      bicim: "The till is waiting: it couldn't read the document",
      yeniden_hesap: "The till is working out the difference again: a manager will approve it again",
      egitim_degisti: "The till's training mode changed: the difference is being worked out again",
    },
    kasaStok: {
      desteklemiyor: "The till's version doesn't support stock documents yet; it will pick this up after it updates",
      kapali: "Stock is off at the till (the branch profile hasn't reached the till yet)",
      bilinmiyor: "The till hasn't connected to the panel yet: it will pick this up when it connects",
    },
    geriCekilemez: "Applied at the till: it can't be withdrawn",
    uygulanmayan: (n) => `The till didn't apply ${cogul(n, "line", "lines")}`,
    uygulanmayaniGor: "See lines not applied",
    yazilmayan: {
      baslik: "Scans not added to this document",
      aciklama: "These scans arrived after the document was closed. Their quantities are not in the document or in the stock.",
      yapilacak: {
        sayim: "Check the shelf. If the stock is wrong, correct it with a new count.",
        mal_kabul: "If the goods really arrived, enter them with a new goods receipt.",
        cikis: "If the goods really left, enter them with a new stock removal.",
        transfer: "If the goods really moved, enter them with a new transfer in the same direction.",
      },
      eksi: {
        sayim: "A minus is an undo that was not added: the count has that many units too many. Check the shelf. If the stock is wrong, correct it with a new count.",
        mal_kabul: "A minus is an undo that was not added: the document has that many units too many. Take them out with a new stock removal.",
        cikis: "A minus is an undo that was not added: the document took out that many units too many. Put them back with a new goods receipt of type Correction.",
        transfer: "A minus is an undo that was not added: the document moved that many units too many. Move them back with a new transfer in the opposite direction.",
      },
      sayimAcik: {
        yapilacak: "The count is open again: check the shelf and scan what is missing into this count now. This list does not change as you scan.",
        eksi: "A minus is an undo that was not added: the count has that many units too many. Undo the extra scan now.",
      },
      sayimOnaysiz: {
        yapilacak: "Check the shelf. If something is missing, tap Reopen count before you approve it, and scan it.",
        eksi: "A minus is an undo that was not added: the count has that many units too many. Tap Reopen count before you approve it, and undo the extra scan.",
      },
      eksiEtkisiz: "A minus is an undo that was not added. This document did not go into the stock, so there is nothing to do for it.",
      kasaDevami: "More scans from the till may be missing here. Check the number of scans not added in the till's Audit log.",
      var: "Some scans not added",
      taninmayan: "Unknown barcode",
      barkodsuz: "No barcode",
      geriAlma: "Undo not added",
      kalem: (n) => (n === 1 ? "1 barcode" : `${n.toLocaleString("en-GB")} barcodes`),
      goster: (n) => (n === 1 ? "Show 1 barcode" : `Show ${n.toLocaleString("en-GB")} barcodes`),
    },
    acikSayimaGit: "Go to open count",
    egitimUyarisi: "The till is in training mode: this count won't be applied to real stock",
    nedenSatiri: (n) => `Reason: ${n}`,
    bitirdi: "Finished",
    onaylayan: (ad) => `Approved by ${ad}`,
    sayimBitti: "The count is finished: scanning is closed",
    farkBaslik: "Differences",
    farkHazirDegil: "The difference appears here once the till has worked it out.",
    suzgec: { hepsi: "All", fark: "With a difference", azalan: "Stock goes down", artan: "Counted before, goes up", hesapsiz: "No figure from the till", karisik: "Moved while counting", sayilmayan: "Not counted", iki_kez: "May be counted twice", bilinmeyen: "Unknown barcodes", kasada_yok: "Not at the till", uygulanmadi: "Not applied" },
    suzgecAciklama: {
      sayilmayan: "Products in scope that were not scanned in this count: choose Keep or Set to zero when approving.",
      iki_kez: "The same product was scanned in the same section from two devices: two people may have counted the same shelf.",
      kasada_yok: "Products with no match at the till: the till won't apply these lines.",
      uygulanmadi: "Lines the till didn't apply, with the reason. “Same as another product on the till” means one product on the till carries the codes of two: check the barcode and SKU of the product on the till, correct the wrong one, then count both products again.",
    },
    bilinmeyenAciklama: {
      acik: "Barcodes that aren't in the catalogue: they don't go into stock. Before approving, add the product to the catalogue or give it this barcode: the scan is matched automatically and the count goes back to the till. No need to scan again.",
      toplanir: "These barcodes weren't in the catalogue when they were scanned, and the count is approved, so they didn't go into stock. Adding the product now doesn't change this count. To get the units into stock, add the product first, then open “Add up counts” in the counts list (it needs at least two counts), or count the product again.",
      yazildi: "These barcodes weren't in the catalogue when they were scanned, and the count is approved, so they didn't go into stock. Adding the product now doesn't change this count: add it, then count it again.",
      stoksuz_toplanir: "These barcodes weren't in the catalogue when they were scanned, and this count wasn't written to stock. Adding the product now doesn't change that. To get the units into stock, add the product first, then open “Add up counts” in the counts list and select this count too (it needs at least two counts), or count the product again.",
      stoksuz: "These barcodes weren't in the catalogue when they were scanned. This count wasn't written to stock, and adding the product now doesn't change that.",
    },
    bilinmeyenTaninan: (n, hepsi) => `${n.toLocaleString("en-GB")} of ${hepsi.toLocaleString("en-GB")} ${hepsi === 1 ? "barcode" : "barcodes"} ${n === 1 ? "is" : "are"} now in the catalogue`,
    bilinmeyenUrunu: (ad, arsiv, adetsiz) => `${arsiv ? "Archived product" : "Now in the catalogue"}: ${ad}${adetsiz ? ". Not sold by the piece, so it isn't counted" : ""}`,
    ara: "Search",
    araYerTutucu: "Product name or barcode",
    araDugme: "Search",
    temizle: "Clear",
    urun: "Product",
    sayilan: "Counted",
    beklenen: "Expected",
    fark: "Difference",
    barkod: "Barcode",
    okutma: "Scans",
    isaret: {
      sayilmadi: "Not counted",
      ikiKez: "May be counted twice",
      kasadaYok: "Not at the till",
      hareket: "Sold or moved during the count",
      kapsamDisi: "Outside the categories",
      uygulanmadi: { urun_yok: "Not applied: no match at the till", hizmet: "Not applied: service item", ortak_kod: "Not applied: same as another product on the till" },
    },
    bos: "No products in this filter",
    bosArama: "No products match your search",
    sayfa: (n, t) => `Page ${en(n)} of ${en(t)}`,
    onceki: "Previous",
    sonraki: "Next",
    satirAraligi: (b, s, t) => `${en(b)}–${en(s)} of ${en(t)}`,
    ozet: { farkOlan: "with a difference", eksik: "units short", fazla: "units over", sayilmayan: "not counted", kasadaYok: "not at the till", ikiKez: "may be counted twice", bilinmeyen: "unknown barcodes" },
    onayBaslik: "Approval",
    karar: "Products not counted",
    kararAciklama: (n) => `The till reports ${cogul(n, "product", "products")} that ${n === 1 ? "wasn't" : "weren't"} counted. What should happen to ${n === 1 ? "it" : "them"}? You must choose before approving.`,
    degistirme: "Keep",
    degistirmeAciklama: "Products not scanned in this count keep their stock. The safe choice when you count the store in several counts.",
    sifirla: "Set to zero",
    sifirlaAciklama: (n) => (n ? `Stock is set to zero (${cogul(n, "unit", "units")} removed): nothing is on the shelf.` : "Stock is set to zero: nothing is on the shelf. There are no units to remove."),
    kararSecin: "Choose what happens to the products that weren't counted",
    onayla: "Approve",
    onaylaniyor: "Approving…",
    onayPencereBaslik: "Approve this count?",
    onayGeriAlinmaz: "Approval can't be undone; you can withdraw it until the till applies it.",
    degisecek: (n) => `Stock will change for ${cogul(n, "product", "products")}`,
    sifirlanacak: (n) => (n ? `${cogul(n, "product", "products")} not counted will be set to zero` : "Stock won't change for the products not counted"),
    kasaSuresi: { olagan: "Takes a few seconds while the till is on. This page updates by itself", uzadi: "No answer from the till yet. 10 minutes at most while it is on. This page updates by itself", gecikti: "The till may be off or offline" },
    sayilmayanDegismez: (n) => `${cogul(n, "product", "products")} not counted will stay as ${n === 1 ? "it is" : "they are"}`,
    eksikFazla: (e, f) => `${cogul(e, "unit", "units")} short, ${cogul(f, "unit", "units")} over`,
    deger: {
      baslik: "Value of the difference",
      not: "At today's purchase cost. Only administrators see this.",
      eksik: "value short",
      fazla: "value over",
      net: "net value",
      sutun: "Value",
      satirMaliyetsiz: "No cost",
      maliyetsiz: (n, adet) => `${cogul(n, "product", "products")} (${cogul(adet, "unit", "units")}) ${n === 1 ? "has no purchase cost and isn't" : "have no purchase cost and aren't"} in the value.`,
      hesaplanamadi: "can't be worked out",
      pencereEksikFazla: (e, f) => `Value: ${e === null ? "shortage can't be worked out" : `${e} short`}, ${f === null ? "surplus can't be worked out" : `${f} over`}`,
      pencereNet: (n) => (n === null ? "Net value can't be worked out" : `Net value: ${n} (at today's purchase cost)`),
      pencereSifirlanacak: (t) => (t === null ? "Value of products set to zero can't be worked out" : `Value of products set to zero: ${t} removed`),
      pencereSifirlamaDahilNet: (n) => (n === null ? "Net value including products set to zero can't be worked out" : `Net value including products set to zero: ${n}`),
    },
    hata: (h) => {
      switch (h.kod) {
        case "belge_degisti":
          return "This count has changed. Reload and try again.";
        case "okutma_yok":
          return "Nothing has been scanned yet: scan first, or cancel the count";
        case "cok_satir":
          return "The count has more than 12,000 products: count section by section";
        case "kesirli":
          return `The count has a product that isn't counted in units (${h.ad}): undo its scans`;
        case "kasaya_sigmaz":
          return "The count is too large to send to the till in one piece: count section by section";
        case "karar_yok":
          return "Choose what happens to the products that weren't counted: Keep or Set to zero";
        case "sifirla_olmaz":
          return "Set to zero isn't possible: the count is too large. Count section by section or choose Keep";
        case "bakilmadi":
          return magazaHata.en.belge.onay.bakilmadi;
        case "belge_yaniti":
          return magazaHata.en.belge.onay.belgeYaniti;
        case "belge_kasada":
          return magazaHata.en.belge.onay.belgeKasada;
        case "hareket_degisti":
          return magazaHata.en.belge.onay.hareketDegisti;
        case "zaten_bitti":
          return "The count was already finished or reopened: reload the page";
        case "zaten_onaylandi":
          return "The count was already approved";
        case "kasada_hesaplaniyor":
          return "The till is still working out the difference: approve once it arrives";
        case "uygulandi":
          return "Applied at the till: it can't be withdrawn. Correct it with a new count";
        case "iptal_edilmis":
          return "The count was cancelled";
        case "geri_cekilmis":
          return "The count was withdrawn";
        case "neden_kisa":
          return "Write a reason (at least 3 characters)";
        case "neden_uzun":
          return "The reason can be at most 300 characters";
        case "yetki_yok":
          return "Only admins and managers can do this";
        case "belge_yok":
          return "Count not found";
        case "sube_kapali":
          return "Counts can't be changed in a closed branch";
        case "acilis_olmaz":
          return "This count can't be made the opening count: reload the page";
        case "acilis_duze_dondu":
          return "Another count has already been applied in this store. This one is now a normal count, not the opening count: its differences are treated as losses. It wasn't approved; reload the page and approve it again.";
        case "genel":
          return magazaIngilizcesi(h.metin) ?? "Couldn't complete this. Reload and try again.";
      }
    },
    tamam: { bitir: "Count finished and sent to the till", devam: "Count reopened for scanning", onayla: "Count approved, on its way to the till", iptal: "Count cancelled", geri_cek: "Count withdrawn" },
  },
});

/** Dilin metinleri; tanınmayan dil Türkçe */
export function onayMetinleri(dil: string | null | undefined): OnayMetinleri {
  return dil === "en" ? ONAY_METINLERI.en : ONAY_METINLERI.tr;
}

/** Sayının şubenin yerel biçimi */
export function sayiYaz(n: number, dil: string | null | undefined): string {
  return dil === "en" ? en(n) : tr(n);
}

/**
 * Bitir'in cihaz satırındaki kuyruk bilgisi. Bu cihazın kuyruğu tarayıcıdan okunur (şimdiki hali); başka cihazınki son
 * gönderiminde bildirdiğidir: boşsa o anla söylenir, çünkü çevrimdışı telefon sonra okutmuş ve gönderememiş olabilir
 */
export function kuyrukMetni(om: OnayMetinleri, c: { kuyruk: number | null; bu: boolean; saat: string | null }): string {
  if (c.kuyruk == null) return om.kuyrukBildirilmedi;
  if (c.kuyruk > 0) return om.kuyruktaBekleyen(c.kuyruk);
  return c.bu || !c.saat ? om.hepsiGonderildi : om.hepsiGonderildiAn(c.saat);
}

/** Şubenin para birimi ve yerel biçimi (farkın değerinin metni; yalnız yöneticinin ekranına verilir) */
export interface DegerParasi {
  currency: string;
  yerel: string;
}

/**
 * Farkın değerinin metni (alt birimde): şubenin para birimiyle (fiyatMetni › paraBicimi; Türk lirası "1.234,50 ₺", KES
 * "1,235 KES"). `isaretli` verilirse artıda "+", eksikte "−" (fark sütunuyla aynı işaret); verilmezse mutlak değer
 */
export function degerYaz(altBirim: number, para: DegerParasi, isaretli = false): string {
  const metin = fiyatMetni(Math.abs(altBirim), para.currency, para.yerel);
  if (!isaretli || altBirim === 0 || metin === "–") return metin;
  return `${altBirim < 0 ? "\u2212" : "+"}${metin}`;
}

/** Değerin yazılışı; `bilinmez`: hiçbir ürünün alış maliyeti yok, tutar yerine "hesaplanamadı" (0 yazılmaz) */
export interface DegerMetni {
  metin: string;
  bilinmez: boolean;
}

/** Farkın bütün değerleri (fark özeti ve onay penceresi aynı kuralla). Bir bölümünün maliyeti varsa bilinen tutar yazılır */
export function farkDegeriniYaz(d: FarkDegeri, para: DegerParasi, m: Pick<OnayMetinleri["deger"], "hesaplanamadi">): Record<"eksik" | "fazla" | "net" | "sifirlanacak" | "sifirlamaDahilNet", DegerMetni> {
  const y = d.yonler;
  const yaz = (altBirim: number, yon: DegerYonu, isaretli = false): DegerMetni => {
    const bilinmez = degerBilinmez(yon);
    return { metin: bilinmez ? m.hesaplanamadi : degerYaz(altBirim, para, isaretli), bilinmez };
  };
  const fark = yonTopla(y.eksik, y.fazla);
  return {
    eksik: yaz(d.eksik, y.eksik),
    fazla: yaz(d.fazla, y.fazla),
    net: yaz(d.net, fark, true),
    sifirlanacak: yaz(d.sifirlanacak, y.sifirlanacak),
    sifirlamaDahilNet: yaz(sifirlamaDahilNet(d), yonTopla(fark, y.sifirlanacak), true),
  };
}
