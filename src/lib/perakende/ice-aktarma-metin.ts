/**
 * Toplu içe aktarmanın (KP-21) metinleri, şubenin diline göre (desen src/lib/perakende/urun-metin.ts). Her metin iki dilde,
 * aynı anahtarlarla; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok. Sorunun metni koddan ve
 * değişkenlerinden kurulur; `sema` ve `kural` veri katmanının Türkçe cümlesini taşır, ekran onu `hataMetni` ile çevirir.
 * Ekranın (src/components/magaza/ice-aktarma.tsx) metinleri ve değişikliklerin yazımı (ekran ve rapor dosyası aynı biçimde)
 * da burada. Sayılar dilin biçimiyle, fiyat şubenin para biriminde.
 *
 * İngilizce tekil ve çoğul: ekranın metinleri biçimli sayıyı alır (`cogul`), sorunda `{sayi|tekil|çoğul}` (sayim-dosya-metin.ts).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";

import { ARSIVDE_IZI, BARKOD_SORUNLARI, SUTUN, sutunBasligi, type BarkodSonucu, type BarkodSorunu, type IceAlan, type IceSayilar, type IceSorun, type IceSorunKodu, type SatirDurumu, type SatirIsareti } from "./ice-aktarma";
import { SATIS_BIRIMI_ADLARI, satisBirimiMi } from "./katalog";
import { fiyatMetni, hataMetni } from "./urun-metin";
import { kdvKoduGosterimi, magazaVergisi } from "./vergi";
import { tedarikciBicimi } from "./ice-aktarma-dokum";

/** Onay penceresinin sayıları */
export interface OnaySayilari {
  yeni: string;
  guncel: string;
  arsivden: string;
  h: string;
  sifir: string;
  sicrama: string;
  /** Kayıtlı barkodu başka kodla değişen ürünler */
  barkod: string;
  /** Kayıtlı ürünlerden ilk barkodunu alanlar (yeni ürünler `yeni`de) */
  ilkBarkod: string;
  /** Yazılacak barkodlardan numarası geçersiz görünenler (harfli, hane sayısı ya da son hanesi tutmayan) */
  supheli: string;
}

/** Önizlemenin satır dağılımının sayıları (biçimli); `toplam` = okunan satır + birleşen */
export interface DagilimSayilari {
  toplam: string;
  yeni: string;
  guncel: string;
  arsivden: string;
  degismeyen: string;
  hatali: string;
  birlesen: string;
}

export interface IceAktarmaMetinleri {
  /** Sorun kodunun cümlesi; `{ad}` gibi yerler sorunun değişkenleriyle dolar */
  sorun: Record<IceSorunKodu, string>;
  /** İki ürünlü cümlede arşivdeki ürünün yanına yazılan sözcük (`ARSIVDE_IZI`) */
  /**
   * Barkod numarası olmayan kodun satırda ne olacağı: `sorun` cümlesindeki {sonuc}. Harfli kodun "degistirir" cümlesi yalnız eski
   * raporlarındır: 0.195.1'den beri geçerli barkodun yerine geçmez (`barkod_korundu`)
   */
  barkodSonucu: Record<BarkodSonucu, Record<BarkodSorunu, string>>;
  arsivdeSozu: string;
  // Sayfa ve ilk adım
  baslik: string;
  aciklama: (sube: string) => string;
  katalogIndir: string;
  katalogIpucu: string;
  dosyaSec: string;
  dosyaSecIpucu: string;
  /** Tanınan tedarikçi dökümleri (ice-aktarma-dokum.ts): adlar virgülle */
  tedarikciDokumleri: (adlar: string) => string;
  cokBuyuk: string;
  kural: string;
  okunuyor: string;
  uygulaniyor: string;
  geriAliniyor: string;
  indiriliyor: string;
  dosyaHatasi: string;
  // Önizleme
  onizlemeBaslik: (dosya: string) => string;
  sayac: { yeni: string; guncel: string; arsivden: string; degismeyen: string; hatali: string; uyarili: string };
  alanKirilimi: string;
  temizlenen: (n: string) => string;
  dosyadaOlmayan: (n: string) => string;
  dosyaNotlari: string;
  oncekiUygulama: (at: string, kisi: string) => string;
  hatalarBaslik: string;
  uyarilarBaslik: string;
  degisikliklerBaslik: string;
  ilkler: (gosterilen: string, toplam: string) => string;
  /** Dosyadaki her satırın tam bir sonucu: toplamları dosyanın satır sayısıdır */
  dagilim: (s: DagilimSayilari) => string;
  gruplarBaslik: string;
  /** Grup seçimi yok: bütün listeler */
  grupHepsi: string;
  /** İşaretli grupların sayılma kuralı (bir satır birden çoğunda) */
  isaretKurali: string;
  isaret: Record<SatirIsareti, string>;
  /** Seçili işaretin ne demek olduğu ve satıra ne olacağı */
  isaretAciklama: Record<SatirIsareti, string>;
  /** İşaretli satırın sonucu */
  satirDurumu: Record<SatirDurumu, string>;
  grupBos: string;
  satir: (n: string) => string;
  yeniUrun: string;
  arsivdenDonecek: string;
  uygula: (n: string, h: string) => string;
  uygulanacakYok: string;
  hatalariIndir: string;
  raporIndir: string;
  baskaDosya: string;
  yenidenOnizle: string;
  // Onay ve sonuç
  onayBaslik: string;
  onay: (s: OnaySayilari) => string;
  onayDugme: string;
  vazgec: string;
  kapat: string;
  sonuc: (yeni: string, guncel: string, arsivden: string) => string;
  sonucBaslik: string;
  geriAl: string;
  geriAlBaslik: string;
  geriAlOnay: (n: string, m: string, k: string) => string;
  geriAlDugme: string;
  atlananlar: string;
  atlamaNedeni: { degisti: string; cakisma: string; stok: string };
  geriAlindi: string;
  geriAlinan: (at: string, kisi: string) => string;
  // Son içe aktarmalar
  gecmis: string;
  gecmisBos: string;
  durum: { taslak: string; uygulandi: string; geri_alindi: string };
  ac: string;
  gecmisSayilari: (yeni: string, guncel: string, hatali: string) => string;
  // Değerler
  bos: string;
  evet: string;
  hayir: string;
  nitelikler: string;
  cikisUyarisi: string;
}

const TR: IceAktarmaMetinleri = {
  sorun: {
    tur_desteklenmiyor: ".xlsx ya da .csv dosyası seçin. Eski .xls dosyasını tablo programında açıp .xlsx olarak kaydedin",
    dosya_bos: "Dosya boş",
    veri_yok: "Dosyada ürün satırı yok",
    dosya_cok_buyuk: "Dosya 4 MB'tan büyük: bölün",
    dosya_acilmadi: "Dosya okunamadı: tablo programında açıp .xlsx olarak yeniden kaydedin",
    acilmis_cok_buyuk: "Dosya açılınca çok büyük: kullanılmayan sütunları silin ya da bölün",
    sayfa_yok: "Dosyada dolu sayfa yok",
    baslik_yok: "1. satır sütun adlarını taşımalı (ör. SKU, Barkod, Ürün adı, Fiyat)",
    anahtar_sutun_yok: "SKU, Barkod ya da Panel no sütunu ekleyin",
    cift_sutun: "{sutunlar} sütunlarının ikisi de {alan}",
    cift_nitelik_sutunu: '"{ad}" niteliğinin iki sütunu var',
    nitelik_adi_gecersiz: "Nitelik sütununun adı geçersiz: {ad}",
    para_birimi_sutun: "{sutun} sütunu {birim}; bu mağaza {beklenen} kullanır",
    cok_satir: "En çok 10.000 satır: dosyayı bölün",
    cok_sutun: "En çok 250 sütun",
    tirnak_kapanmadi: "{satir}. satırda açılan tırnak kapanmamış",
    yok_sayilan_sutunlar: "Yok sayılan sütunlar: {adlar}",
    maliyet_yok_sayildi: "Maliyet sütunu yok sayıldı: alış maliyetini yalnız yönetici değiştirir",
    kodlama_1252: "Dosya UTF-8 değildi, Windows-1252 olarak okundu: özel harfleri denetleyin",
    formul_sonucu: "{sayi} formül hücresinin saklı sonucu kullanıldı",
    gizli_satir: "{sayi} gizli satır da okundu (süzgeç satırı çıkarmaz)",
    okunan_sayfa: "Okunan sayfa: {ad}",
    sayi_hucresi_kod: "{sayi} barkod ya da SKU dosyada sayıydı: baştaki sıfırları denetleyin",
    nokta_temizlendi: "{sayi} stok kodunun sonundaki nokta alınmadı: noktalı ve noktasız kod aynı ürün sayılır, yeni ürün noktasız kodla yazılır",
    nokta_kayitli: "{sayi} ürünün kayıtlı stok kodu nokta ile bitiyor: aynı ürün olarak eşleşti, kayıtlı kod bu aktarmada değişmez",
    dokum_tanindi: "Dosya {ad} ürün dökümü olarak tanındı: {okunan}",
    dokum_yinelenen: "Birebir aynı {sayi} satır birleştirildi (aynı ürün birden çok faturada)",
    dokum_kategori: "Kategori Madde Kodu'nun önekinden yalnız yeni ürüne yazılır, var olan ürünün kategorisi değişmez: {bulunan} satırda bulundu, {bulunmayan} satır kategorisiz",
    sema: "Değer geçersiz",
    kural: "Ürün kuralına uymuyor",
    tarih_hucresi: "Tablo programı bu hücreyi tarihe çevirmiş ({deger}): sütunu Metin yapıp yeniden yazın",
    hata_hucresi: "Hücrede hata var ({deger})",
    formul_sonucsuz: "Değeri olmayan formül: dosyayı tablo programında açıp kaydedin",
    sayi_kod: "Tablo programı bu kodu sayı olarak saklamış, bozulmuş olabilir: sütunu Metin yapıp yeniden yazın",
    bilimsel_gosterim: "Tablo programı bu kodu {deger} diye kısaltmış, son rakamları kayıp: sütunu Metin yapıp kodu yeniden yazın",
    tutar_gecersiz: "Tutar okunamadı: {deger}",
    tutar_eksi: "Tutar eksi olamaz",
    birim_gecersiz: "Birim Adet, Çift, Takım, Paket, Metre ya da Kilogram olmalı",
    evet_hayir: "Evet ya da Hayır yazın",
    dogru_yanlis_yeri: "DOĞRU/YANLIŞ yalnız Satışta sütununda",
    temizlenemez: "{alan} buradan silinemez",
    hucre_cok_uzun: "Hücre 1.000 karakterden uzun",
    panel_no_gecersiz: "Panel no geçersiz",
    panel_no_yok: "{panelNo} numaralı ürün bu mağazada yok",
    anahtar_yok: "Her satırda SKU ya da barkod olmalı",
    iki_urun: "Barkod {barkodUrun} ürününün, SKU {skuUrun} ürününün",
    anahtar_baska_urunde: "Bu {alan} {urun} ürününde (kodlar tek dosyada yer değiştiremez)",
    stok_kodu_iki_urunde: "Bu stok kodu iki ayrı üründe, yalnız sondaki noktası farklı: {urunler}. Doğru ürünü göstermek için satıra o ürünün barkodunu ya da Panel no'sunu yazın",
    arsivde: "{urun} arşivde: ürün sayfasından geri alın ya da satırı silin",
    arsivde_ikiz: "{kopya} geri alınan içe aktarmadan kalan bir kopya; aynı stok kodlu ürün zaten var: {urun}. Kopya arşivden alınmaz: satıra doğru ürünün Panel no'sunu yazın",
    arsiv_kopyasinda:
      "Barkod {kopya} kaydında: geri alınan içe aktarmadan kalan bir kopya. Aynı stok kodlu {urun} ürününün kendi barkodu var; doğrusu oysa hücreye onu yazın. Dosyadaki doğruysa {urun} ürününün barkodunu ürün sayfasından silin, sonra aynı dosyayı yeniden yükleyin: barkod kopyadan ona kendiliğinden geçer",
    ayni_urun: "{satirlar}. satırlar aynı ürün",
    dosyada_cift: "Aynı {alan} {satirlar}. satırda da var",
    yeni_urun_eksik: "Yeni ürünün adı ve fiyatı olmalı",
    barkod_saglama: "Barkodun son hanesi (sağlama hanesi) öbür rakamlarla tutmuyor ({bicim}), bir rakam yanlış olabilir. {sonuc}",
    barkod_rakam_degil: "Barkod numarası değil: barkod yalnız rakamdan oluşur, burada harf ya da işaret var (tedarikçinin iç kodu olabilir). {sonuc}",
    barkod_hane: "{hane} haneli: barkod numarası 8, 12, 13 ya da 14 hanelidir, rakam eksik ya da fazla olabilir (tablo programı baştaki sıfırı siler). {sonuc}",
    sifir_farki: "Baştaki sıfırlar farklı: {saklanan} korundu",
    fiyat_sifir: "Fiyat 0",
    fiyat_sicrama: "Fiyat yarıdan fazla değişiyor: {eski} → {yeni}",
    barkod_degisti: "Barkod değişiyor: {eski} → {yeni}",
    barkod_korundu:
      "Barkod hücresinde barkod numarası değil bir kod var: harf ya da işaret içeriyor, tedarikçinin iç kodu olabilir. Kod yazılmaz, ürünün kayıtlı geçerli barkodu {saklanan} yerinde kalır; satırın öbür hücreleri uygulanır. Barkod gerçekten bu kodsa ürün sayfasından değiştirin",
    barkod_devralindi: "Barkod {barkod} bu ürüne geçiyor: geri alınan içe aktarmadan kalan arşivdeki kopyadaydı. Kopya barkodsuz arşivde kalır",
    arsivden_ikiz: "Aynı stok kodlu başka bir ürün de bu dosyayla satışa dönüyor: {urun}. İki kod yalnız sondaki noktayla ayrılıyor; biri fazlaysa aktarmadan sonra onu ürün sayfasından arşivleyin",
    dokum_eski_fatura: "Fiyat faturadan faturaya farklı: en yeni faturanın ({yeniTarih}) fiyatı {yeniFiyat}, liste fiyatı {yeniListe} alındı; {eskiSatir}. satırdaki {eskiTarih} faturasında {eskiFiyat}, liste fiyatı {eskiListe}",
    dokum_birlesen: "Aynı ürünün {sayi} satırı daha var, bununla birleştirildi: {satirlar}",
  },
  barkodSonucu: {
    yazilir: {
      barkod_saglama: "Satır bu yüzden atlanmaz: etiketle karşılaştırın",
      barkod_rakam_degil:
        "Satır bu yüzden atlanmaz, kod olduğu gibi barkod olarak yazılır; ürün ancak etiketinde bu kod basılıysa okutulunca bulunur. Etikette rakamlı barkod varsa hücreye onu yazın",
      barkod_hane: "Satır bu yüzden atlanmaz, kod olduğu gibi yazılır: etiketle karşılaştırın",
    },
    degistirir: {
      barkod_saglama:
        "Satır bu yüzden atlanmaz, kod ürünün kayıtlı geçerli barkodunun yerine geçer: eski barkod okutulunca ürün artık bulunmaz. Etiketle karşılaştırın. Kayıtlı barkod kalsın istiyorsanız hücreyi boşaltın",
      barkod_rakam_degil:
        "Satır bu yüzden atlanmaz, kod ürünün kayıtlı geçerli barkodunun yerine geçer: eski barkod okutulunca ürün artık bulunmaz, bu kod da ancak etikette basılıysa bulunur. Kayıtlı barkod kalsın istiyorsanız hücreyi boşaltın",
      barkod_hane:
        "Satır bu yüzden atlanmaz, kod ürünün kayıtlı geçerli barkodunun yerine geçer: eski barkod okutulunca ürün artık bulunmaz. Etiketle karşılaştırın. Kayıtlı barkod kalsın istiyorsanız hücreyi boşaltın",
    },
    kayitli: {
      barkod_saglama: "Ürünün kayıtlı barkodu da bu: etiketle karşılaştırın",
      barkod_rakam_degil: "Ürünün kayıtlı barkodu da bu. Etikette rakamlı barkod varsa hücreye onu yazın",
      barkod_hane: "Ürünün kayıtlı barkodu da bu: etiketle karşılaştırın",
    },
    uygulanmaz: {
      barkod_saglama: "Etiketle karşılaştırın",
      barkod_rakam_degil: "Etikette rakamlı barkod varsa hücreye onu yazın",
      barkod_hane: "Etiketle karşılaştırın",
    },
  },
  arsivdeSozu: "arşivde",
  baslik: "Ürünleri içe aktar",
  aciklama: (sube) => `${sube} kataloğuna tablo dosyasıyla (.xlsx ya da .csv) toplu ürün ekleyin ve güncelleyin`,
  katalogIndir: "Kataloğu indir (.xlsx)",
  katalogIpucu: "Bugünkü ürünler: düzenleyip geri yükleyin",
  dosyaSec: "Dosya seç (.xlsx, .csv)",
  dosyaSecIpucu: "Önce neyin değişeceği gösterilir; onaylamadan hiçbir şey yazılmaz",
  tedarikciDokumleri: (adlar) => `${adlar} ürün dökümü (barkod listesi) de olduğu gibi yüklenebilir: sütunları tanınır`,
  cokBuyuk: "Dosya 4 MB'tan büyük: bölün",
  kural: "Boş hücre değeri değiştirmez. Silmek için - yazın.",
  okunuyor: "Dosya okunuyor…",
  uygulaniyor: "Uygulanıyor…",
  geriAliniyor: "Geri alınıyor…",
  indiriliyor: "İndiriliyor…",
  dosyaHatasi: "Dosya içe aktarılamadı",
  onizlemeBaslik: (dosya) => `Önizleme: ${dosya}`,
  sayac: { yeni: "Yeni", guncel: "Değişecek", arsivden: "Arşivden dönecek", degismeyen: "Değişmeyen", hatali: "Uygulanmayacak", uyarili: "Uyarılı" },
  alanKirilimi: "Değişen alanlar",
  temizlenen: (n) => `${n} değer silinecek`,
  dosyadaOlmayan: (n) => `Dosyada olmayan ${n} ürün olduğu gibi kalır`,
  dosyaNotlari: "Dosya hakkında",
  oncekiUygulama: (at, kisi) => `Bu dosya ${at} tarihinde ${kisi} tarafından uygulandı`,
  hatalarBaslik: "Uygulanmayacak satırlar",
  uyarilarBaslik: "Uyarılar",
  degisikliklerBaslik: "Değişiklikler",
  ilkler: (g, t) => `${t} satırın ilk ${g} tanesi; hepsi tam raporda`,
  dagilim: (s) =>
    `Dosyada ${s.toplam} satır var: ${s.yeni} yeni, ${s.guncel} değişen, ${s.arsivden} arşivden dönen, ${s.degismeyen} değişmeyen, ${s.hatali} uygulanmayan${s.birlesen === "0" ? "" : `, ${s.birlesen} aynı ürünün satırıyla birleşti`}. Her satır tek yerde sayılır.`,
  gruplarBaslik: "Satırları grup grup göster",
  grupHepsi: "Hepsi",
  isaretKurali: "Tekrar eden, geçersiz barkod, fiyatsız ve kategorisiz ayrıca sayılır: aynı satır birden çoğunda olabilir, toplamları satır sayısını vermez.",
  isaret: { tekrar: "Tekrar eden", barkod: "Geçersiz barkod", fiyatsiz: "Fiyatsız", kategorisiz: "Kategorisiz" },
  isaretAciklama: {
    tekrar: "Aynı barkod, stok kodu ya da ürün dosyanın birden çok satırında. Hangisinin doğru olduğu bilinmiyorsa satırlar uygulanmaz: birini bırakıp yeniden yükleyin. Tedarikçi dökümünde birebir aynı satırlar tek satırda birleşir; yalnız fiyat ayrılıyor ve fatura tarihleri farklıysa en yeni faturanın fiyatı alınır.",
    barkod: "Barkod hücresi okunamadı, yazan kod barkod numarası değil ya da son hanesi tutmuyor.",
    fiyatsiz: "Aktarmadan sonra fiyatı olmayacak ürünler: yeni üründe fiyat boş ya da okunamadı (ürün eklenmez) ya da fiyat 0. Kayıtlı ürünün boş fiyat hücresi eski fiyatını korur, burada sayılmaz.",
    kategorisiz: "Aktarmadan sonra kategorisi olmayacak ürünler. Satır bu yüzden atlanmaz: kategoriyi dosyaya ya da ürünün sayfasına yazın.",
  },
  satirDurumu: { yeni: "Yeni ürün", degisen: "Değişecek", arsivden: "Arşivden döner", degismeyen: "Değişmiyor", uygulanmayan: "Uygulanmayacak" },
  grupBos: "Bu grupta satır yok",
  satir: (n) => `${n}. satır`,
  yeniUrun: "Yeni ürün",
  arsivdenDonecek: "Arşivden döner",
  uygula: (n, h) => (h === "0" ? `${n} satırı uygula` : `${n} satırı uygula (${h} hatalı satır atlanır)`),
  uygulanacakYok: "Değişecek bir şey yok",
  hatalariIndir: "Hatalı satırları indir (.xlsx)",
  raporIndir: "Tam raporu indir (.xlsx)",
  baskaDosya: "Başka dosya seç",
  yenidenOnizle: "Yeniden önizle",
  onayBaslik: "İçe aktarma uygulansın mı",
  onay: (s) =>
    `${s.yeni} ürün eklenecek, ${s.guncel} ürün değişecek${s.arsivden === "0" ? "" : `, ${s.arsivden} ürün arşivden dönecek`}, ${s.h} satır atlanacak. ${s.sifir} ürünün fiyatı 0, ${s.sicrama} fiyat yarıdan fazla değişiyor, ${s.barkod} ürünün kayıtlı barkodu değişiyor${s.ilkBarkod === "0" ? "" : `, ${s.ilkBarkod} ürüne ilk kez barkod yazılıyor`}.${s.supheli === "0" ? "" : ` ${s.supheli} barkod geçersiz görünüyor, olduğu gibi yazılacak.`} Devam edilsin mi?`,
  onayDugme: "Uygula",
  vazgec: "Vazgeç",
  kapat: "Kapat",
  sonuc: (yeni, guncel, arsivden) => `${yeni} ürün eklendi, ${guncel} ürün güncellendi, ${arsivden} ürün arşivden döndü`,
  sonucBaslik: "İçe aktarma uygulandı",
  geriAl: "Bu içe aktarmayı geri al",
  geriAlBaslik: "İçe aktarma geri alınsın mı",
  geriAlOnay: (n, m, k) => `${n} ürün önceki değerine döner, ${m} ürün arşive kalkar, ${k} ürün sonradan değiştiği ya da kullanıldığı için olduğu gibi kalır.`,
  geriAlDugme: "Geri al",
  atlananlar: "Olduğu gibi kalacaklar",
  atlamaNedeni: { degisti: "sonradan değişti", cakisma: "eski kodu başka üründe", stok: "stok belgesinde" },
  geriAlindi: "İçe aktarma geri alındı",
  geriAlinan: (at, kisi) => `${at} tarihinde ${kisi} geri aldı`,
  gecmis: "Son içe aktarmalar",
  gecmisBos: "Henüz içe aktarma yok",
  durum: { taslak: "Önizlendi", uygulandi: "Uygulandı", geri_alindi: "Geri alındı" },
  ac: "Aç",
  gecmisSayilari: (yeni, guncel, hatali) => `${yeni} yeni, ${guncel} değişen, ${hatali} uygulanmayan`,
  bos: "(boş)",
  evet: "Evet",
  hayir: "Hayır",
  nitelikler: "Nitelikler",
  cikisUyarisi: "İşlem sürüyor: sayfadan çıkılsın mı?",
};

/** İngilizce tekil ve çoğul: sayı hazır biçimli gelir */
const cogul = (n: string, tek: string, cok: string) => `${n} ${n === "1" ? tek : cok}`;

const EN: IceAktarmaMetinleri = {
  sorun: {
    tur_desteklenmiyor: "Choose an .xlsx or .csv file. For an old .xls file, open it in a spreadsheet app and save it as .xlsx",
    dosya_bos: "The file is empty",
    veri_yok: "The file has no product rows",
    dosya_cok_buyuk: "The file is larger than 4 MB: split it",
    dosya_acilmadi: "The file could not be read: open it in a spreadsheet app and save it as .xlsx again",
    acilmis_cok_buyuk: "The file is too large when unpacked: delete unused columns or split it",
    sayfa_yok: "The file has no sheet with data",
    baslik_yok: "Row 1 must hold the column names (e.g. SKU, Barcode, Name, Price)",
    anahtar_sutun_yok: "Add a SKU, Barcode or Panel ID column",
    cift_sutun: "Columns {sutunlar} are both {alan}",
    cift_nitelik_sutunu: 'Attribute "{ad}" has two columns',
    nitelik_adi_gecersiz: "Attribute column name is not valid: {ad}",
    para_birimi_sutun: "Column {sutun} is in {birim}; this store uses {beklenen}",
    cok_satir: "At most 10,000 rows: split the file",
    cok_sutun: "At most 250 columns",
    tirnak_kapanmadi: "A quote opened on row {satir} is never closed",
    yok_sayilan_sutunlar: "Ignored columns: {adlar}",
    maliyet_yok_sayildi: "Cost column ignored: only an administrator can change the purchase cost",
    kodlama_1252: "The file was not UTF-8 and was read as Windows-1252: check special characters",
    formul_sonucu: "{sayi|formula cell: its saved result was|formula cells: their saved results were} used",
    gizli_satir: "{sayi|hidden row was|hidden rows were} read too (a filter does not remove rows)",
    okunan_sayfa: "Sheet read: {ad}",
    sayi_hucresi_kod: "{sayi|barcode or SKU was a number|barcodes or SKUs were numbers} in the file: check leading zeros",
    nokta_temizlendi: "The dot at the end of {sayi|SKU|SKUs} was left out: a code with and without the dot is the same product, and a new product is saved without it",
    nokta_kayitli: "{sayi|product has a saved SKU|products have a saved SKU} ending in a dot: matched as the same product, and this import does not change the saved code",
    dokum_tanindi: "The file was recognised as a {ad} product list: {okunan}",
    dokum_yinelenen: "{sayi|identical row was|identical rows were} merged (the same product on more than one invoice)",
    dokum_kategori: "The category comes from the item code prefix and is written to new products only; an existing product keeps its category: found for {bulunan|row|rows}, {bulunmayan|row has|rows have} none",
    sema: "The value is not valid",
    kural: "The product rules are not met",
    tarih_hucresi: "The spreadsheet app turned this cell into a date ({deger}): format the column as Text and type it again",
    hata_hucresi: "The cell shows an error ({deger})",
    formul_sonucsuz: "Formula without a value: open and save the file in a spreadsheet app",
    sayi_kod: "The spreadsheet app stored this code as a number and may have changed it: format the column as Text and type it again",
    bilimsel_gosterim: "The spreadsheet app shortened this code to {deger} and its last digits are lost: format the column as Text and type the code again",
    tutar_gecersiz: "This amount cannot be read: {deger}",
    tutar_eksi: "The amount cannot be negative",
    birim_gecersiz: "Unit must be Piece, Pair, Set, Pack, Metre or Kilogram",
    evet_hayir: "Write Yes or No",
    dogru_yanlis_yeri: "TRUE/FALSE is only for On sale",
    temizlenemez: "{alan} cannot be removed here",
    hucre_cok_uzun: "The cell is longer than 1,000 characters",
    panel_no_gecersiz: "Panel ID is not valid",
    panel_no_yok: "Panel ID {panelNo} is not in this store",
    anahtar_yok: "Each row needs a SKU or a barcode",
    iki_urun: "The barcode belongs to {barkodUrun}, the SKU to {skuUrun}",
    anahtar_baska_urunde: "This {alan} is already on {urun} (codes cannot be swapped in one file)",
    stok_kodu_iki_urunde: "This SKU is on two products that differ only by a dot at the end: {urunler}. Add the barcode or the Panel ID of the right product to the row",
    arsivde: "{urun} is archived: restore it on its page or delete the row",
    arsivde_ikiz: "{kopya} is a copy left by an import that was undone, and there is already a product with the same SKU: {urun}. The copy is not restored: write the Panel ID of the right product in the row",
    arsiv_kopyasinda:
      "The barcode is on {kopya}, a copy left by an import that was undone. The product with the same SKU, {urun}, has its own barcode; if that one is right, type it in the cell. If the one in the file is right, remove the barcode of {urun} on its page, then upload the same file again: the barcode moves from the copy to it by itself",
    ayni_urun: "Rows {satirlar} are the same product",
    dosyada_cift: "The same {alan} is also on row(s) {satirlar}",
    yeni_urun_eksik: "A new product needs Name and Price",
    barkod_saglama: "The last digit of the barcode (check digit) does not fit the others ({bicim}), so a digit may be wrong. {sonuc}",
    barkod_rakam_degil: "Not a barcode number: a barcode has digits only, and this has letters or symbols (it may be the supplier's own item code). {sonuc}",
    barkod_hane: "{hane|digit|digits} long: a barcode number has 8, 12, 13 or 14 digits, so one may be missing or extra (spreadsheet apps drop leading zeros). {sonuc}",
    sifir_farki: "Leading zeros differ: kept {saklanan}",
    fiyat_sifir: "Price is 0",
    fiyat_sicrama: "Price changes by more than half: {eski} → {yeni}",
    barkod_degisti: "Barcode changes: {eski} → {yeni}",
    barkod_korundu:
      "The barcode cell has a code, not a barcode number: it has letters or symbols and may be the supplier's own item code. The code is not saved, and the product keeps its valid saved barcode {saklanan}; the other cells of the row still apply. If this code really is the barcode, change it on the product page",
    barkod_devralindi: "Barcode {barkod} moves to this product: it was on an archived copy left by an import that was undone. The copy stays archived without it",
    arsivden_ikiz: "Another product with the same SKU also goes back on sale with this file: {urun}. The two SKUs differ only by a dot at the end; if one of them is extra, archive it on its page after the import",
    dokum_eski_fatura: "The price differs between invoices: the newest invoice ({yeniTarih}) was used, price {yeniFiyat}, list price {yeniListe}; the {eskiTarih} invoice on row {eskiSatir} had {eskiFiyat}, list price {eskiListe}",
    dokum_birlesen: "{sayi|more row of the same product was|more rows of the same product were} merged into this one: {satirlar}",
  },
  barkodSonucu: {
    yazilir: {
      barkod_saglama: "The row is not skipped for this: compare with the label",
      barkod_rakam_degil:
        "The row is not skipped for this and the code is saved as the barcode; scanning finds the product only if this code is printed on its label. If the label has a numeric barcode, type that instead",
      barkod_hane: "The row is not skipped for this and the code is saved as it is: compare with the label",
    },
    degistirir: {
      barkod_saglama:
        "The row is not skipped for this and the code replaces the valid barcode saved on the product: scanning the old barcode no longer finds it. Compare with the label. To keep the saved barcode, empty the cell",
      barkod_rakam_degil:
        "The row is not skipped for this and the code replaces the valid barcode saved on the product: scanning the old barcode no longer finds it, and this code works only if it is printed on the label. To keep the saved barcode, empty the cell",
      barkod_hane:
        "The row is not skipped for this and the code replaces the valid barcode saved on the product: scanning the old barcode no longer finds it. Compare with the label. To keep the saved barcode, empty the cell",
    },
    kayitli: {
      barkod_saglama: "This is already the saved barcode of the product: compare with the label",
      barkod_rakam_degil: "This is already the saved barcode of the product. If the label has a numeric barcode, type that instead",
      barkod_hane: "This is already the saved barcode of the product: compare with the label",
    },
    uygulanmaz: {
      barkod_saglama: "Compare with the label",
      barkod_rakam_degil: "If the label has a numeric barcode, type that instead",
      barkod_hane: "Compare with the label",
    },
  },
  arsivdeSozu: "archived",
  baslik: "Import products",
  aciklama: (sube) => `Add and update ${sube} products in bulk from a spreadsheet file (.xlsx or .csv)`,
  katalogIndir: "Download catalogue (.xlsx)",
  katalogIpucu: "Today's products: edit them and upload the file again",
  dosyaSec: "Choose file (.xlsx, .csv)",
  dosyaSecIpucu: "You see what changes first; nothing is written until you confirm",
  tedarikciDokumleri: (adlar) => `A ${adlar} product list (barcode list) can also be uploaded as it is: its columns are recognised`,
  cokBuyuk: "The file is larger than 4 MB: split it",
  kural: "An empty cell keeps the value. Type - to remove it.",
  okunuyor: "Reading the file…",
  uygulaniyor: "Applying…",
  geriAliniyor: "Undoing…",
  indiriliyor: "Downloading…",
  dosyaHatasi: "The file could not be imported",
  onizlemeBaslik: (dosya) => `Preview: ${dosya}`,
  sayac: { yeni: "New", guncel: "Updated", arsivden: "Restored", degismeyen: "Unchanged", hatali: "Not applied", uyarili: "Warnings" },
  alanKirilimi: "Changed fields",
  temizlenen: (n) => `${cogul(n, "value", "values")} removed`,
  dosyadaOlmayan: (n) => `${cogul(n, "product that is not in the file stays as it is", "products that are not in the file stay as they are")}`,
  dosyaNotlari: "About the file",
  oncekiUygulama: (at, kisi) => `This file was applied on ${at} by ${kisi}`,
  hatalarBaslik: "Rows that will not be applied",
  uyarilarBaslik: "Warnings",
  degisikliklerBaslik: "Changes",
  ilkler: (g, t) => `First ${g} of ${t}; the full report has all of them`,
  dagilim: (s) =>
    `The file has ${cogul(s.toplam, "row", "rows")}: ${s.yeni} new, ${s.guncel} updated, ${s.arsivden} restored, ${s.degismeyen} unchanged, ${s.hatali} not applied${s.birlesen === "0" ? "" : `, ${s.birlesen} merged into another row of the same product`}. Each row is counted once.`,
  gruplarBaslik: "Show the rows by group",
  grupHepsi: "All",
  isaretKurali: "Repeated, invalid barcode, no price and no category are counted on top of that: a row can be in more than one of them, so they do not add up to the number of rows.",
  isaret: { tekrar: "Repeated", barkod: "Invalid barcode", fiyatsiz: "No price", kategorisiz: "No category" },
  isaretAciklama: {
    tekrar: "The same barcode, SKU or product is on more than one row. When it is not known which row is right, the rows are not applied: keep one and upload the file again. In a supplier list, identical rows are merged into one; when only the price differs and the invoice dates differ, the newest invoice is used.",
    barkod: "The barcode cell could not be read, the code in it is not a barcode number, or its last digit does not fit.",
    fiyatsiz: "Products that would have no price after the import: the price of a new product is empty or cannot be read (the product is not added), or the price is 0. An empty price cell keeps the price of a saved product and is not counted here.",
    kategorisiz: "Products that would have no category after the import. The row is not skipped for this: add the category in the file or on the product's page.",
  },
  satirDurumu: { yeni: "New product", degisen: "Updated", arsivden: "Restored", degismeyen: "Unchanged", uygulanmayan: "Not applied" },
  grupBos: "No rows in this group",
  satir: (n) => `Row ${n}`,
  yeniUrun: "New product",
  arsivdenDonecek: "Restored from the archive",
  uygula: (n, h) => (h === "0" ? `Apply ${cogul(n, "row", "rows")}` : `Apply ${cogul(n, "row", "rows")} (${cogul(h, "row with errors is", "rows with errors are")} skipped)`),
  uygulanacakYok: "Nothing to change",
  hatalariIndir: "Download rows with errors (.xlsx)",
  raporIndir: "Download full report (.xlsx)",
  baskaDosya: "Choose another file",
  yenidenOnizle: "Preview again",
  onayBaslik: "Apply this import",
  onay: (s) =>
    `This adds ${cogul(s.yeni, "product", "products")}, changes ${s.guncel}${s.arsivden === "0" ? "" : `, restores ${s.arsivden}`} and skips ${cogul(s.h, "row", "rows")}. ${cogul(s.sifir, "product costs", "products cost")} 0, ${cogul(s.sicrama, "price changes", "prices change")} by more than half, ${cogul(s.barkod, "saved barcode is", "saved barcodes are")} replaced${s.ilkBarkod === "0" ? "" : `, ${cogul(s.ilkBarkod, "product gets its first barcode", "products get their first barcode")}`}.${s.supheli === "0" ? "" : ` ${cogul(s.supheli, "barcode looks invalid and is saved as it is", "barcodes look invalid and are saved as they are")}.`} Continue?`,
  onayDugme: "Apply",
  vazgec: "Cancel",
  kapat: "Close",
  sonuc: (yeni, guncel, arsivden) => `${cogul(yeni, "product", "products")} added, ${guncel} updated, ${arsivden} restored`,
  sonucBaslik: "The import was applied",
  geriAl: "Undo this import",
  geriAlBaslik: "Undo this import",
  geriAlOnay: (n, m, k) => `${cogul(n, "product goes back to its previous values", "products go back to their previous values")}, ${cogul(m, "product is", "products are")} archived, ${cogul(k, "product changed since or is in use and stays as it is", "products changed since or are in use and stay as they are")}.`,
  geriAlDugme: "Undo",
  atlananlar: "Staying as they are",
  atlamaNedeni: { degisti: "changed since", cakisma: "old code is on another product", stok: "in a stock document" },
  geriAlindi: "The import was undone",
  geriAlinan: (at, kisi) => `Undone on ${at} by ${kisi}`,
  gecmis: "Recent imports",
  gecmisBos: "No imports yet",
  durum: { taslak: "Previewed", uygulandi: "Applied", geri_alindi: "Undone" },
  ac: "Open",
  gecmisSayilari: (yeni, guncel, hatali) => `${yeni} new, ${guncel} updated, ${hatali} not applied`,
  bos: "(empty)",
  evet: "Yes",
  hayir: "No",
  nitelikler: "Attributes",
  cikisUyarisi: "The import is still running: leave the page?",
};

export const iceAktarmaMetin = katalog<IceAktarmaMetinleri>("mağaza içe aktarma", { tr: TR, en: EN });

/** Şubenin dilindeki metinler; tanınmayan dil Türkçe */
export function iceAktarmaMetinleri(dil: SubeDili | string | null | undefined): IceAktarmaMetinleri {
  return iceAktarmaMetin(dil);
}

/**
 * Sütunun şubenin dilindeki adı: alan sütununun şablon başlığı (şubenin ülkesinde: Türkiye'de vergi kodu "KDV oranı" /
 * "VAT rate"), nitelikte niteliğin adı
 */
export function sutunAdi(sutun: string, dil: SubeDili | string | null | undefined, country: string | null | undefined): string {
  if (sutun.startsWith("nitelik:")) return sutun.slice("nitelik:".length);
  const s = Object.hasOwn(SUTUN, sutun) ? SUTUN[sutun as IceAlan] : undefined;
  if (!s) return sutun;
  return sutunBasligi(s.anahtar, dil, country);
}

/**
 * Sorunun şubenin dilindeki cümlesi. `sema` ve `kural` veri katmanının cümlesini `hataMetni`'nden geçirir; öbür kodlar
 * sözlükten, değişkenler yerine konarak: `{alan}` sütunun adıyla, fiyat sıçramasının tutarları şubenin para biriminde,
 * sayılar dilin biçimiyle; `{deger}` değişkende yoksa hücrenin metni
 */
export function iceSorunMetni(s: IceSorun, dil: SubeDili | string | null | undefined, country: string | null | undefined): string {
  if ((s.kod === "sema" || s.kod === "kural") && s.metin) return hataMetni(s.metin, dil);
  const yerel = dil === "en" ? "en-GB" : "tr-TR";
  const p = s.param ?? {};
  const para = typeof p.para === "string" ? p.para : null;
  return iceAktarmaMetinleri(dil).sorun[s.kod].replace(/\{(\w+)(?:\|([^|}]*)\|([^|}]*))?\}/g, (_, k: string, tek?: string, cok?: string) => {
    const v = p[k];
    if (k === "deger" && v === undefined) return s.deger ?? "";
    if (k === "sonuc" && barkodKodu(s.kod)) return iceAktarmaMetinleri(dil).barkodSonucu[(v as BarkodSonucu | undefined) ?? "yazilir"][s.kod];
    if (s.kod === "dokum_tanindi" && k === "okunan") return dokumAciklamasi(p, dil);
    if (s.kod === "dokum_eski_fatura") {
      if (DOKUM_TUTARLARI.has(k)) return typeof v === "number" ? fiyatMetni(v, para, yerel) : iceAktarmaMetinleri(dil).bos;
      if ((k === "eskiTarih" || k === "yeniTarih") && typeof v === "string") return gunMetni(v, dil);
    }
    if (v === undefined) return "";
    if (tek !== undefined && cok !== undefined) return cogul(v.toLocaleString(yerel), tek, cok);
    if (k === "alan") return sutunAdi(String(v), dil, country);
    if (s.kod === "fiyat_sicrama" && (k === "eski" || k === "yeni") && typeof v === "number") return fiyatMetni(v, typeof p.para === "string" ? p.para : null, yerel);
    if (k === "sayi" && typeof v === "number") return v.toLocaleString(yerel);
    return String(v).replaceAll(ARSIVDE_IZI, iceAktarmaMetinleri(dil).arsivdeSozu);
  });
}

/** Onay penceresinin sayıları (biçimli): uyarılar yalnız yazılacak satırlarınkidir */
export function onaySayilari(s: IceSayilar, sayi: (n: number) => string): OnaySayilari {
  const u = s.uyariKodlari;
  return {
    yeni: sayi(s.yeni),
    guncel: sayi(s.guncel),
    arsivden: sayi(s.arsivden),
    h: sayi(s.hatali),
    sifir: sayi(u.fiyat_sifir ?? 0),
    sicrama: sayi(u.fiyat_sicrama ?? 0),
    barkod: sayi(u.barkod_degisti ?? 0),
    // İçe aktarma barkodu silmez ve sıfır farkını yazmaz: barkodu yazılan kayıtlı ürün ya değiştirir ya da ilk kez alır
    ilkBarkod: sayi(Math.max(0, (s.alanlar.barkod ?? 0) - (u.barkod_degisti ?? 0))),
    supheli: sayi(BARKOD_SORUNLARI.reduce((n, k) => n + (u[k] ?? 0), 0)),
  };
}

const barkodKodu = (k: IceSorunKodu): k is BarkodSorunu => (BARKOD_SORUNLARI as readonly string[]).includes(k);
const DOKUM_TUTARLARI = new Set(["eskiFiyat", "yeniFiyat", "eskiListe", "yeniListe"]);

/** ISO günün dildeki yazımı: Türkçede 31.01.2026, İngilizcede 31/01/2026 (biçimi tutmazsa olduğu gibi) */
function gunMetni(iso: string, dil: SubeDili | string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return dil === "en" ? `${m[3]}/${m[2]}/${m[1]}` : `${m[3]}.${m[2]}.${m[1]}`;
}

/** Tedarikçi dökümünün okunan-sütun açıklaması (kütükteki kaydın metni, nitelik adları ve para birimiyle) */
function dokumAciklamasi(p: Record<string, string | number>, dil: SubeDili | string | null | undefined): string {
  const b = tedarikciBicimi(typeof p.bicim === "string" ? p.bicim : null);
  if (!b) return "";
  return b.aciklama[dil === "en" ? "en" : "tr"].replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? ""));
}

/** Dilin sayı biçimi ("en-GB" / "tr-TR") */
export function iceYerel(dil: SubeDili | string | null | undefined): string {
  return dil === "en" ? "en-GB" : "tr-TR";
}

/** Değişikliğin alanının şubenin dilindeki adı: sütunun şablon başlığı (şubenin ülkesinde); nitelikler "Attributes" */
export function alanEtiketi(alan: string, dil: SubeDili | string | null | undefined, country: string | null | undefined): string {
  return alan === "nitelikler" ? iceAktarmaMetinleri(dil).nitelikler : sutunAdi(alan, dil, country);
}

const TUTAR_ALANLARI = new Set(["fiyat", "listeFiyati", "alisMaliyeti"]);

/**
 * Değişikliğin bir değerinin yazımı (ekran ve rapor dosyası): boş "(empty)", tutar şubenin para biriminde, Satışta Yes/No,
 * birim şubenin dilindeki adıyla, nitelikler "Colour: Navy, Size: L"; Türkiye'de vergi kodu KDV oranı olarak ("%20", İngilizcede
 * "20%"), Kenya'da kodun kendisi ("B")
 */
export function alanDegeriMetni(
  alan: string,
  v: unknown,
  o: { dil: SubeDili | string | null | undefined; currency: string | null | undefined; country: string | null | undefined; yerel?: string },
): string {
  const m = iceAktarmaMetinleri(o.dil);
  if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return m.bos;
  if (alan === "vergiKodu" && typeof v === "string" && !magazaVergisi(o.country).kodGider) return kdvKoduGosterimi(v, false, o.dil);
  if (TUTAR_ALANLARI.has(alan) && typeof v === "number") return fiyatMetni(v, o.currency ?? null, o.yerel ?? iceYerel(o.dil));
  if (alan === "aktif" && typeof v === "boolean") return v ? m.evet : m.hayir;
  if (alan === "satisBirimi" && typeof v === "string" && satisBirimiMi(v)) return SATIS_BIRIMI_ADLARI[v][o.dil === "en" ? "en" : "tr"];
  if (alan === "nitelikler" && Array.isArray(v)) return v.map((n: { name?: unknown; value?: unknown }) => `${String(n?.name ?? "")}: ${String(n?.value ?? "")}`).join(", ");
  return String(v);
}

/** Alan kırılımının satırı: "Price 120, List price 40, Category 12" (alan sırası sabit; sıfırlar yazılmaz) */
export function alanKirilimiMetni(alanlar: IceSayilar["alanlar"], dil: SubeDili | string | null | undefined, country: string | null | undefined): string {
  const yerel = iceYerel(dil);
  return Object.entries(alanlar)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([a, n]) => `${alanEtiketi(a, dil, country)} ${(n ?? 0).toLocaleString(yerel)}`)
    .join(", ");
}
