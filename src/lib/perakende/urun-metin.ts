/**
 * Mağazanın Ürünler ve Ürün bul ekranlarının metinleri, şubenin diline göre (KP-23; mağaza ekranları şubenin `dil`iyle konuşur,
 * desen src/lib/perakende/sayim-metin.ts). Her metin iki dilde; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok
 * (tests/magaza-urun.test.ts tarar). Başlıklarda sonda nokta yok. Fiyat şubenin para biriminde ve kesrinde (paraBicimi; KES
 * tam şilin), sayı şubenin yerel biçimiyle.
 *
 * Veri katmanının ret cümleleri Türkçedir (denetim kaydı ve kafe ekranlarıyla aynı dil); İngilizce şubede `hataMetni` bilinen
 * cümleleri çevirir, bilinmeyeni genel bir cümleyle söyler (Türkçe cümle İngilizce ekrana gitmez).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { paraBicimi } from "../format";
import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";
import { KAPSAM_METINLERI } from "../yonetici-kapsami";

import { AZ_ESIGI_HATASI, AZ_VARSAYILAN_HATASI, MAGAZA_AZ_ESIGI_EN_AZ, MAGAZA_AZ_ESIGI_EN_COK, URUN_AZ_ESIGI_EN_AZ, URUN_AZ_ESIGI_EN_COK } from "./az-kalan";
import { ALT_BIRIM, SATIS_BIRIMI_ADLARI, satisBirimiMi } from "./katalog";
import type { AtlamaNedeni, GecmisTuru, ListeDurumu, TopluTuru } from "./urun-ekrani";
import { kdvKoduGosterimi, type KdvGorunumu } from "./vergi";

export interface UrunMetinleri {
  baslik: string;
  urunBul: string;
  yeniUrun: string;
  urunAdi: string;
  listeAciklama: (sube: string, n: number) => string;
  bulAciklama: string;
  tumuSecili: string;
  kafeSubesi: string;
  stokKapali: string;
  /** Ürünler ve Ürün bul kapısının şubesiz kişiye boş durumu (KP-56) */
  subesiz: string;
  urunYok: string;
  // Liste
  araEtiket: string;
  araYerTutucu: string;
  ara: string;
  temizle: string;
  durumEtiket: string;
  durum: Record<ListeDurumu, string>;
  kategoriler: string;
  tumKategoriler: string;
  kategorisiz: string;
  kategoriSec: string;
  siniflandirmaAta: string;
  urunSayisi: (n: number) => string;
  sayfa: (s: number, t: number) => string;
  onceki: string;
  sonraki: string;
  bos: string;
  bosAciklama: string;
  bosKatalog: string;
  bosKatalogAciklama: string;
  sutun: { urun: string; kod: string; fiyat: string; vergi: string; stok: string };
  rozet: { satista: string; satisDisi: string; arsiv: string };
  skuKisa: string;
  barkodKisa: string;
  grupKisa: string;
  // Seçim ve toplu işlem
  sec: (ad: string) => string;
  sayfayiSec: string;
  seciliSayisi: (n: number) => string;
  secimiTemizle: string;
  topluIslem: string;
  topluBaslik: string;
  hedefSecilen: (n: number) => string;
  hedefSuzgec: (n: number) => string;
  hedefKategori: (yol: string) => string;
  topluTur: Record<TopluTuru, string>;
  yeniFiyat: string;
  yuzde: string;
  yuzdeIpucu: string;
  indirimYuzdesi: string;
  indirimIpucu: string;
  indirimKaldirIpucu: string;
  kod: string;
  vergiIpucu: (kodlar: string) => string;
  siniflandirmaIpucu: string;
  /** Toplu işlemde az kalan eşiği (mağazanın eşiği: boş bırakılınca geçen) */
  azEsigiTopluIpucu: (magazaninki: string) => string;
  yuvarlama: (kesir: number, para: string) => string;
  onizle: string;
  onizleniyor: string;
  uygula: (n: number) => string;
  uygulaniyor: string;
  vazgec: string;
  kapat: string;
  onizlemeOzeti: (degisecek: number, toplam: number) => string;
  /** Aranan sözcük adında yalnız başka bir sözcüğün içinde geçen ürünler (önizlemede başta) */
  sozcukIci: (n: number) => string;
  ilkSatirlar: (n: number) => string;
  eskiYeni: string;
  atlanan: string;
  atlamaNedeni: Record<AtlamaNedeni, string>;
  uygulandi: (n: number) => string;
  degisenYok: string;
  degisenler: (adlar: string) => string;
  // Form
  temel: string;
  ad: string;
  barkod: string;
  sku: string;
  grupKodu: string;
  grupIpucu: string;
  nitelikler: string;
  nitelikIpucu: string;
  nitelikAdi: string;
  nitelikDegeri: string;
  nitelikEkle: string;
  nitelikKaldir: (n: number) => string;
  kategoriYolu: string;
  kategoriIpucu: string;
  satisBirimi: string;
  /** Ürünün kendi az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği) */
  azEsigi: string;
  azEsigiIpucu: (magazaninki: string) => string;
  fiyat: string;
  listeFiyati: string;
  listeIpucu: string;
  alisMaliyeti: string;
  maliyetIpucu: string;
  satista: string;
  satistaIpucu: string;
  kra: string;
  kraIpucu: string;
  vergiKodu: string;
  /** Kenya'nın ürün formunda ve toplu işlemde vergi kodunun boş seçeneği (kısa: 320 px'te kutuya sığar; `kdvBosSecenegi`) */
  vergiVarsayilan: (kod: string) => string;
  /** Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1) */
  kdv: {
    baslik: string;
    aciklama: string;
    secim: string;
    /** Şube ayarları kartındaki alan: "<şube>: varsayılan KDV oranı" (kısaltma büyük harfle kalır) */
    subeAlani: (sube: string) => string;
    /** Türkiye'de seçimsiz seçenek */
    secilmedi: string;
    /** Kenya'da seçimsiz seçenek: kasanın varsayılanı geçer */
    ulkeninki: (kod: string) => string;
    /** Önerilen seçeneğin yanında */
    oneri: string;
    /** Türkiye'de oran seçilmemiş: kaç ürün kasaya gitmiyor ve önerilen oran */
    secilmediUyari: (n: number, oneri: string) => string;
    gecersizUyari: (kod: string) => string;
    /**
     * Mağazanın seçimi kasanın kendi varsayılanından farklıyken (Türkiye %10, Kenya B; vergi.ts `kasaNotu`): kasada açılan
     * ürün kasanın varsayılanıyla başlar; seçilen oran kasanın formunda yoksa (Türkiye %1) o ürünler panelde açılır
     */
    kasadaAcilan: (kasaKodu: string, formdaYok: string | null) => string;
    /** Türkiye: yazarkasada her oranın departmanı */
    okc: string;
    kaydedildi: (ad: string) => string;
    /** Seçim kaldırıldı; Kenya'da kasanın varsayılanı (B) geçer (`ulkeninki` kodu), Türkiye'de null */
    kaldirildi: (ulkeninki: string | null) => string;
    kaydediliyor: string;
    /** Ürün formundaki alan (Türkiye) */
    alan: string;
    /**
     * Ürün formunda ve toplu işlemde boş seçenek: mağazanın oranı kısa gösterimiyle ("%20") ya da "seçilmedi". Kısa tutulur:
     * 320 px telefonda kutunun yazı alanına sığar (`kdvBosSecenegi`); oranın adı ve "kasaya gitmez" alanın altındadır
     */
    urunVarsayilan: (kod: string | null) => string;
    /** Ürün formundaki alanın ipucu, mağaza oran seçmişken */
    alanIpucu: string;
    /** Mağaza oran seçmemişken ürün formunda ve toplu işlemde alanın altındaki uyarı: boş kalan ürün kasaya gitmez */
    secilmediAlan: string;
    topluTur: string;
    topluIpucu: (oranlar: string) => string;
    /** Listede kısa etiket ("KDV %20") */
    kisa: string;
  };
  menseUlke: string;
  ambalajBirimi: string;
  miktarBirimi: string;
  siniflandirmaKodu: string;
  kaydet: string;
  kaydediliyor: string;
  kaydedildi: string;
  olusturuldu: string;
  barkodSaglama: (kod: string) => string;
  /** Formdayken okutulan kod Barkod alanına yazıldı (kayıt yapılmadı) */
  okutmaBarkoda: (kod: string) => string;
  zorunlu: string;
  tutarHatasi: (alan: string, para: string, kesir: number) => string;
  // Ürün sayfası
  duzenle: string;
  geri: string;
  arsivle: string;
  arsivdenAl: string;
  arsivSoru: string;
  arsivAciklama: string;
  arsivdenSoru: string;
  arsivdenAciklama: string;
  arsivlendi: string;
  arsivdenAlindi: string;
  arsivde: string;
  arsivdeAciklama: string;
  cesitler: string;
  cesitYok: string;
  grupYok: string;
  gecmis: string;
  gecmisYok: string;
  gecmisTur: Record<GecmisTuru, string>;
  toplu: string;
  /** Geçmiş satırının rozeti ve Ürünler başlığının düğmesi (KP-21 içe aktarma) */
  iceAktar: string;
  iceAktarBaslik: string;
  iceAktarma: string;
  iceAktarmaGeriAlindi: string;
  alanAdi: Record<string, string>;
  liste: string;
  bos_: string;
  // Stok
  stok: string;
  stokAdet: (miktar: string, birim: string) => string;
  kasaBildirdi: (an: string) => string;
  stokGizli: string;
  stokBildirilmedi: string;
  stokOzetteYok: string;
  stokKapaliKisa: string;
  // Ürün bul
  okutEtiket: string;
  okutYerTutucu: string;
  bul: string;
  bulunamadi: string;
  bulunamadiAciklama: (kod: string) => string;
  urunEkle: string;
  // Ürün bul'un ad araması
  adlaAra: string;
  adlaIpucu: string;
  adlaSonuc: (n: number, fazla: boolean) => string;
  adlaYok: string;
  adlaYokAciklama: (q: string) => string;
  adlaSonucaDon: string;
  adlaHatasi: string;
  sonOkutulanlar: string;
  sonOkutulanYok: string;
  bulHatasi: string;
  // Genel
  hataGenel: string;
  degisti: string;
}

const TR: UrunMetinleri = {
  baslik: "Ürünler",
  urunBul: "Ürün bul",
  yeniUrun: "Yeni ürün",
  urunAdi: "Ürün",
  listeAciklama: (sube, n) => `${sube} · ${n.toLocaleString("tr-TR")} ürün`,
  bulAciklama: "Raftaki ürünü okutun ya da adıyla arayın: fiyatı, öbür renk ve ebatları, son bilinen stoğu",
  tumuSecili: "Ürünler tek mağazada açılır: üstten mağazayı seçin.",
  kafeSubesi: "Bu şube kafe: ürün kataloğu yalnız mağazada tutulur.",
  stokKapali: "Bu mağazada stok kapalı: ürün ekranları stokla birlikte açılır.",
  subesiz: "Hesabınızda şube yok: ürün ekranları yalnız şubesi seçilmiş hesapla açılır. Yöneticiden şubenizi seçmesini isteyin.",
  urunYok: "Ürün bu mağazanın kataloğunda yok",
  araEtiket: "Ara ya da okut",
  araYerTutucu: "Ad, barkod, stok kodu ya da grup kodu",
  ara: "Ara",
  temizle: "Aramayı temizle",
  durumEtiket: "Durum",
  durum: { acik: "Açık", satista: "Satışta", satis_disi: "Satış dışı", arsiv: "Arşiv", hepsi: "Hepsi" },
  kategoriler: "Kategoriler",
  tumKategoriler: "Tüm kategoriler",
  kategorisiz: "Kategorisiz",
  kategoriSec: "Kategori",
  siniflandirmaAta: "Bu kategoriye sınıflandırma kodu ata",
  urunSayisi: (n) => `${n.toLocaleString("tr-TR")} ürün`,
  sayfa: (s, t) => `Sayfa ${s.toLocaleString("tr-TR")} / ${t.toLocaleString("tr-TR")}`,
  onceki: "Önceki",
  sonraki: "Sonraki",
  bos: "Bu süzgeçte ürün yok",
  bosAciklama: "Aramayı ya da kategoriyi değiştirin, ya da durum süzgecinde Hepsi'ni seçin.",
  bosKatalog: "Katalog boş",
  bosKatalogAciklama: "İlk ürünü Yeni ürün ile ekleyin.",
  sutun: { urun: "Ürün", kod: "Kodlar", fiyat: "Fiyat", vergi: "Vergi", stok: "Stok" },
  rozet: { satista: "Satışta", satisDisi: "Satış dışı", arsiv: "Arşivde" },
  skuKisa: "SKU",
  barkodKisa: "Barkod",
  grupKisa: "Grup",
  sec: (ad) => `${ad} ürününü seç`,
  sayfayiSec: "Bu sayfadakileri seç",
  seciliSayisi: (n) => `${n.toLocaleString("tr-TR")} ürün seçili`,
  secimiTemizle: "Seçimi temizle",
  topluIslem: "Toplu işlem",
  topluBaslik: "Toplu işlem",
  hedefSecilen: (n) => `Seçilen ${n.toLocaleString("tr-TR")} ürün`,
  hedefSuzgec: (n) => `Süzgecin tamamı (${n.toLocaleString("tr-TR")} ürün)`,
  hedefKategori: (yol) => `${yol} kategorisi ve altı`,
  topluTur: {
    fiyat: "Fiyat ata",
    yuzde: "Yüzdeyle artır ya da azalt",
    indirim: "İndirim yap",
    indirim_kaldir: "İndirimi kaldır",
    vergi: "Vergi kodu ata",
    siniflandirma: "Sınıflandırma kodu ata",
    az_esigi: "Az kalan eşiği ver",
  },
  yeniFiyat: "Yeni fiyat",
  yuzde: "Yüzde",
  yuzdeIpucu: "Artış için 10, azalış için -10 yazın",
  indirimYuzdesi: "İndirim yüzdesi",
  indirimIpucu: "Liste fiyatı korunur, satış fiyatı liste fiyatının bu yüzde eksiği olur; liste fiyatı yoksa bugünkü fiyat liste fiyatı olur",
  indirimKaldirIpucu: "Satış fiyatı liste fiyatına döner, liste fiyatı boşalır",
  kod: "Kod",
  vergiIpucu: (kodlar) => `${kodlar}; boş bırakılırsa şubenin varsayılanı`,
  siniflandirmaIpucu: "KRA'nın ürün sınıflandırma kodu; boş bırakılırsa silinir",
  azEsigiTopluIpucu: (magazaninki) => `Ürün stokta bu kadar ya da daha az kalınca az kalan sayılır; 0 yazılırsa hiç sayılmaz, boş bırakılırsa mağazanın eşiği (${magazaninki}) geçer`,
  yuvarlama: (kesir, para) => (kesir === 0 ? `Fiyat en yakın tam ${para} tutarına yuvarlanır; tam yarıda yukarı` : "Fiyat en yakın kuruşa yuvarlanır; tam yarıda yukarı"),
  onizle: "Önizle",
  onizleniyor: "Önizleniyor",
  uygula: (n) => `${n.toLocaleString("tr-TR")} ürüne uygula`,
  uygulaniyor: "Uygulanıyor",
  vazgec: "Vazgeç",
  kapat: "Kapat",
  onizlemeOzeti: (d, t) => `${t.toLocaleString("tr-TR")} üründen ${d.toLocaleString("tr-TR")} ürün değişecek`,
  sozcukIci: (n) => `${n.toLocaleString("tr-TR")} üründe aradığınız yalnız başka bir sözcüğün içinde geçiyor. Listenin başındalar: uygulamadan önce bakın`,
  ilkSatirlar: (n) => `İlk ${n.toLocaleString("tr-TR")} ürün`,
  eskiYeni: "Eski → yeni",
  atlanan: "Atlanacaklar",
  atlamaNedeni: {
    arsiv: "Arşivde",
    liste_kucuk: "Liste fiyatı satış fiyatından küçük kalırdı",
    degismeyen: "Değişmeyen",
    indirim_yok: "Fiyat çok küçük: indirim yuvarlamada kayboluyor",
    kural: "Kurala uymuyor",
    degisti: "Önizlemeden sonra değişti",
    yok: "Artık katalogda yok",
  },
  uygulandi: (n) => `${n.toLocaleString("tr-TR")} ürün güncellendi`,
  degisenYok: "Değişen ürün yok",
  degisenler: (adlar) => `Önizlemeden sonra değiştiği için atlananlar: ${adlar}`,
  temel: "Ürün",
  ad: "Ad",
  barkod: "Barkod",
  sku: "Stok kodu (SKU)",
  grupKodu: "Grup kodu",
  grupIpucu: "Aynı ürünün renk ve ebatları aynı grup kodunu taşır",
  nitelikler: "Nitelikler",
  nitelikIpucu: "Renk, ebat gibi; en çok 8",
  nitelikAdi: "Nitelik",
  nitelikDegeri: "Değer",
  nitelikEkle: "Nitelik ekle",
  nitelikKaldir: (n) => `${n}. niteliği kaldır`,
  kategoriYolu: "Kategori yolu",
  kategoriIpucu: "Seviyeler > ile: Yatak odası > Ev tekstili > Nevresim takımı",
  satisBirimi: "Satış birimi",
  azEsigi: "Az kalan eşiği",
  azEsigiIpucu: (magazaninki) => `Stokta bu kadar ya da daha az kalınca Stok özetinde az kalan sayılır. Boşsa mağazanın eşiği (${magazaninki}); 0 yazılırsa hiç sayılmaz`,
  fiyat: "Fiyat",
  listeFiyati: "Liste fiyatı",
  listeIpucu: "İndirimdeyse indirimsiz fiyat; boşsa indirim yok",
  alisMaliyeti: "Alış maliyeti",
  maliyetIpucu: "Yalnız yönetici görür",
  satista: "Satışta",
  satistaIpucu: "Kapalıysa kasa ürünü satmaz",
  kra: "Vergi dairesi (KRA) alanları",
  kraIpucu: "Kasanın vergi bildirimi için; bilinmiyorsa boş kalabilir",
  vergiKodu: "Vergi kodu",
  vergiVarsayilan: (kod) => `Şubenin varsayılanı (${kod})`,
  kdv: {
    baslik: "Mağazanın KDV'si",
    aciklama: "Kendi oranı seçilmemiş ürünler kasaya bu oranla gider. Ürünün formunda ürüne ayrı oran seçebilirsiniz.",
    secim: "Varsayılan KDV oranı",
    subeAlani: (sube) => `${sube}: varsayılan KDV oranı`,
    secilmedi: "Seçilmedi",
    ulkeninki: (kod) => `Seçilmedi: kasanın varsayılanı (${kod})`,
    oneri: "ev ve yaşam ürünlerinde genellikle bu",
    secilmediUyari: (n, oneri) =>
      `KDV oranı seçilmedi: kendi oranı olmayan ${n > 0 ? `${n.toLocaleString("tr-TR")} ürün` : "ürünler"} kasaya gönderilmiyor. Ev ve yaşam ürünlerinde genellikle ${oneri} kullanılır.`,
    gecersizUyari: (kod) => `Kayıtlı oran (${kod}) bu ülkenin oranlarından biri değil ve kullanılmıyor: yeniden seçin.`,
    kasadaAcilan: (kod, yok) =>
      `Kasada doğrudan açılan ürünler yine kasanın varsayılanıyla (${kod}) başlar; onların oranını kasada seçin.${yok ? ` Kasanın ürün formunda ${yok} seçeneği yok: bu orandaki ürünleri panelde açın.` : ""}`,
    okc: "Yazarkasada (ÖKC) kullandığınız her KDV oranı için bir departman tanımlı olmalı (özellikle %1); bu, kasa tarafında kurulur.",
    kaydedildi: (ad) => `Mağazanın KDV'si: ${ad}`,
    kaldirildi: (kod) => (kod ? `Mağazanın KDV seçimi kaldırıldı; kasanın varsayılanı (${kod}) geçer` : "Mağazanın KDV seçimi kaldırıldı"),
    kaydediliyor: "Kaydediliyor…",
    alan: "KDV oranı",
    urunVarsayilan: (kod) => (kod ? `Mağaza oranı (${kod})` : "Mağaza oranı (seçilmedi)"),
    alanIpucu: "Boş bırakırsanız mağazanın oranı geçer",
    secilmediAlan: "Mağazanın KDV oranı seçilmedi: KDV oranı boş kalan ürün kasaya gitmez.",
    topluTur: "KDV oranı ata",
    topluIpucu: (oranlar) => `${oranlar}; boş bırakılırsa mağazanın oranı`,
    kisa: "KDV",
  },
  menseUlke: "Menşe ülke",
  ambalajBirimi: "Ambalaj birimi",
  miktarBirimi: "Miktar birimi",
  siniflandirmaKodu: "Sınıflandırma kodu",
  kaydet: "Kaydet",
  kaydediliyor: "Kaydediliyor",
  kaydedildi: "Kaydedildi",
  olusturuldu: "Ürün eklendi",
  barkodSaglama: (kod) => `${kod} barkodunun sağlama hanesi tutmuyor: yanlış yazılmış olabilir, etiketiyle karşılaştırın. Kayıt yine de yapılır.`,
  okutmaBarkoda: (kod) => `Okutulan ${kod} Barkod alanına yazıldı. Kaydetmeden önce denetleyin.`,
  zorunlu: "Ürünün adını ve fiyatını yazın",
  tutarHatasi: (alan, para, kesir) => (kesir === 0 ? `${alan} tam ${para} olmalı` : `${alan} en çok iki ondalıklı olmalı`),
  duzenle: "Düzenle",
  geri: "Ürünlere dön",
  arsivle: "Arşivle",
  arsivdenAl: "Arşivden al",
  arsivSoru: "Ürün arşivlensin mi?",
  arsivAciklama: "Arşivdeki ürün kasada satılmaz ve listede görünmez. Kaydı silinmez: Arşiv süzgecinden geri alınır.",
  arsivdenSoru: "Ürün arşivden alınsın mı?",
  arsivdenAciklama: "Ürün listeye döner; satış durumu arşivlenmeden önceki gibi kalır.",
  arsivlendi: "Ürün arşivlendi",
  arsivdenAlindi: "Ürün arşivden alındı",
  arsivde: "Arşivde",
  arsivdeAciklama: "Bu ürün arşivde: kasada satılmaz.",
  cesitler: "Aynı gruptaki çeşitler",
  cesitYok: "Bu grupta başka ürün yok",
  grupYok: "Grup kodu yok: çeşitler grup koduyla bağlanır",
  gecmis: "Ürünün geçmişi",
  gecmisYok: "Henüz kayıt yok",
  gecmisTur: { eklendi: "Eklendi", fiyat: "Fiyat değişti", guncellendi: "Güncellendi", arsivlendi: "Arşivlendi", arsivden_alindi: "Arşivden alındı" },
  toplu: "toplu işlem",
  iceAktar: "İçe aktar",
  iceAktarBaslik: "Ürünleri içe aktar",
  iceAktarma: "içe aktarma",
  iceAktarmaGeriAlindi: "içe aktarma geri alındı",
  alanAdi: {
    ad: "ad",
    barkod: "barkod",
    sku: "stok kodu",
    grupKodu: "grup kodu",
    nitelikler: "nitelikler",
    kategoriYolu: "kategori",
    satisBirimi: "satış birimi",
    vergiKodu: "vergi kodu",
    alisMaliyeti: "alış maliyeti",
    azEsigi: "az kalan eşiği",
    menseUlke: "menşe ülke",
    ambalajBirimi: "ambalaj birimi",
    miktarBirimi: "miktar birimi",
    siniflandirmaKodu: "sınıflandırma kodu",
    aktif: "satış durumu",
  },
  liste: "liste",
  bos_: "yok",
  stok: "Stok",
  stokAdet: (miktar, birim) => `${miktar} ${birim}`,
  kasaBildirdi: (an) => `Kasanın bildirdiği: ${an}`,
  stokGizli: "Sayım sürüyor: stok gizli",
  stokBildirilmedi: "Kasa henüz stok bildirmedi",
  stokOzetteYok: "Kasanın stok bildiriminde yok",
  stokKapaliKisa: "Stok kapalı",
  okutEtiket: "Okut ya da kodu yaz",
  okutYerTutucu: "Barkod ya da stok kodu",
  bul: "Bul",
  bulunamadi: "Bu barkod kataloğda yok",
  bulunamadiAciklama: (kod) => `${kod} bu mağazanın kataloğunda yok.`,
  urunEkle: "Ürün ekle",
  adlaAra: "Adıyla ara",
  adlaIpucu: "Ürün adı ya da rengi, en az 2 harf",
  adlaSonuc: (n, fazla) => (fazla ? `İlk ${n} ürün gösteriliyor: adı biraz daha yazın` : `${n} ürün`),
  adlaYok: "Bu adla ürün yok",
  adlaYokAciklama: (q) => `"${q}" yazan ürün bulunamadı: daha kısa yazın ya da ürünü okutun.`,
  adlaSonucaDon: "Sonuçlara dön",
  adlaHatasi: "Arama yapılamadı: bağlantıyı denetleyip yeniden deneyin",
  sonOkutulanlar: "Son okutulanlar",
  sonOkutulanYok: "Okuttuğunuz ürünler burada görünür (bu oturumda, en çok 10).",
  bulHatasi: "Ürün okunamadı: bağlantıyı denetleyip yeniden okutun",
  hataGenel: "İşlem yapılamadı: yeniden deneyin",
  degisti: "Ürün siz düzenlerken değişti: yeniden yükleyin",
};

const EN: UrunMetinleri = {
  baslik: "Products",
  urunBul: "Find product",
  yeniUrun: "New product",
  urunAdi: "Product",
  listeAciklama: (sube, n) => `${sube} · ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  bulAciklama: "Scan an item on the shelf or search by name: its price, other colours and sizes, and last known stock",
  tumuSecili: "Products open in one store: choose the store at the top.",
  kafeSubesi: "This branch is a cafe: the product catalogue is kept only in a store.",
  stokKapali: "Stock is off in this store: the product screens open together with stock.",
  subesiz: "Your account has no branch: the product screens open only for an account with a branch. Ask an administrator to set your branch.",
  urunYok: "This product is not in this store's catalogue",
  araEtiket: "Search or scan",
  araYerTutucu: "Name, barcode, SKU or group code",
  ara: "Search",
  temizle: "Clear search",
  durumEtiket: "Status",
  durum: { acik: "Open", satista: "Active", satis_disi: "Inactive", arsiv: "Archive", hepsi: "All" },
  kategoriler: "Categories",
  tumKategoriler: "All categories",
  kategorisiz: "No category",
  kategoriSec: "Category",
  siniflandirmaAta: "Set a classification code for this category",
  urunSayisi: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  sayfa: (s, t) => `Page ${s.toLocaleString("en-GB")} of ${t.toLocaleString("en-GB")}`,
  onceki: "Previous",
  sonraki: "Next",
  bos: "No products in this filter",
  bosAciklama: "Change the search or the category, or choose All in the status filter.",
  bosKatalog: "The catalogue is empty",
  bosKatalogAciklama: "Add the first product with New product.",
  sutun: { urun: "Product", kod: "Codes", fiyat: "Price", vergi: "Tax", stok: "Stock" },
  rozet: { satista: "Active", satisDisi: "Inactive", arsiv: "Archived" },
  skuKisa: "SKU",
  barkodKisa: "Barcode",
  grupKisa: "Group",
  sec: (ad) => `Select ${ad}`,
  sayfayiSec: "Select this page",
  seciliSayisi: (n) => `${n.toLocaleString("en-GB")} selected`,
  secimiTemizle: "Clear selection",
  topluIslem: "Bulk change",
  topluBaslik: "Bulk change",
  hedefSecilen: (n) => `The ${n.toLocaleString("en-GB")} selected ${n === 1 ? "product" : "products"}`,
  hedefSuzgec: (n) => `The whole filter (${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"})`,
  hedefKategori: (yol) => `${yol} and below`,
  topluTur: {
    fiyat: "Set the price",
    yuzde: "Raise or lower by a percentage",
    indirim: "Discount",
    indirim_kaldir: "Remove the discount",
    vergi: "Set the tax code",
    siniflandirma: "Set the classification code",
    az_esigi: "Set the low-stock threshold",
  },
  yeniFiyat: "New price",
  yuzde: "Percentage",
  yuzdeIpucu: "Type 10 to raise, -10 to lower",
  indirimYuzdesi: "Discount percentage",
  indirimIpucu: "The list price stays; the sale price becomes the list price less this percentage. Without a list price, today's price becomes the list price",
  indirimKaldirIpucu: "The sale price goes back to the list price and the list price is cleared",
  kod: "Code",
  vergiIpucu: (kodlar) => `${kodlar}; left empty, the branch default`,
  siniflandirmaIpucu: "The KRA item classification code; left empty, it is cleared",
  azEsigiTopluIpucu: (magazaninki) => `The product counts as low stock at this many left or fewer; 0 means never, left empty the store's threshold (${magazaninki}) applies`,
  yuvarlama: (kesir, para) => (kesir === 0 ? `Prices are rounded to the nearest whole ${para}, halves up` : "Prices are rounded to the nearest cent, halves up"),
  onizle: "Preview",
  onizleniyor: "Previewing",
  uygula: (n) => `Apply to ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  uygulaniyor: "Applying",
  vazgec: "Cancel",
  kapat: "Close",
  onizlemeOzeti: (d, t) => `${d.toLocaleString("en-GB")} of ${t.toLocaleString("en-GB")} ${t === 1 ? "product" : "products"} will change`,
  sozcukIci: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product matches" : "products match"} only inside a longer word. They are listed first: check them before you apply`,
  ilkSatirlar: (n) => `First ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  eskiYeni: "Old → new",
  atlanan: "Skipped",
  atlamaNedeni: {
    arsiv: "Archived",
    liste_kucuk: "The list price would be below the sale price",
    degismeyen: "Unchanged",
    indirim_yok: "Price too low: the discount is lost in rounding",
    kural: "Breaks a catalogue rule",
    degisti: "Changed after the preview",
    yok: "No longer in the catalogue",
  },
  uygulandi: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"} updated`,
  degisenYok: "No product changed",
  degisenler: (adlar) => `Skipped because they changed after the preview: ${adlar}`,
  temel: "Product",
  ad: "Name",
  barkod: "Barcode",
  sku: "SKU",
  grupKodu: "Group code",
  grupIpucu: "Colours and sizes of the same item share one group code",
  nitelikler: "Attributes",
  nitelikIpucu: "Such as colour and size; at most 8",
  nitelikAdi: "Attribute",
  nitelikDegeri: "Value",
  nitelikEkle: "Add attribute",
  nitelikKaldir: (n) => `Remove attribute ${n}`,
  kategoriYolu: "Category path",
  kategoriIpucu: "Levels separated by >: Bedroom > Bed Linen > Duvet Covers",
  satisBirimi: "Sold by",
  azEsigi: "Low-stock threshold",
  azEsigiIpucu: (magazaninki) => `Counts as low stock in the Stock summary at this many left or fewer. Empty means the store's threshold (${magazaninki}); 0 means never`,
  fiyat: "Price",
  listeFiyati: "List price",
  listeIpucu: "The price before the discount; empty means no discount",
  alisMaliyeti: "Purchase cost",
  maliyetIpucu: "Only the owner sees this",
  satista: "Active",
  satistaIpucu: "When off, the till does not sell the item",
  kra: "Tax authority (KRA) fields",
  kraIpucu: "For the till's tax reporting; may stay empty if not known",
  vergiKodu: "Tax code",
  vergiVarsayilan: (kod) => `Branch default (${kod})`,
  kdv: {
    baslik: "Store VAT",
    aciklama: "Products without their own rate go to the till with this rate. You can choose a separate rate on a product's form.",
    secim: "Default VAT rate",
    subeAlani: (sube) => `${sube}: default VAT rate`,
    secilmedi: "Not chosen",
    ulkeninki: (kod) => `Not chosen: the till default (${kod})`,
    oneri: "usual for home and living products",
    secilmediUyari: (n, oneri) =>
      `No VAT rate chosen: ${n === 1 ? "1 product without its own rate is" : n > 1 ? `${n.toLocaleString("en-GB")} products without their own rate are` : "products without their own rate are"} not sent to the till. Home and living products usually use the ${oneri}.`,
    gecersizUyari: (kod) => `The saved rate (${kod}) is not one of this country's rates and is not used: choose again.`,
    kasadaAcilan: (kod, yok) =>
      `Products created directly on the till still start with the till default (${kod}); set their rate on the till.${yok ? ` The till's product form has no ${yok} option: add products at this rate here in the panel.` : ""}`,
    okc: "The fiscal till needs a department for each VAT rate you use (especially 1%); this is set up on the till.",
    kaydedildi: (ad) => `Store VAT: ${ad}`,
    kaldirildi: (kod) => (kod ? `Store VAT choice cleared; the till default (${kod}) applies` : "Store VAT choice cleared"),
    kaydediliyor: "Saving…",
    alan: "VAT rate",
    urunVarsayilan: (kod) => (kod ? `Store rate (${kod})` : "Store rate (not chosen)"),
    alanIpucu: "Left empty, the store rate applies",
    secilmediAlan: "The store has no VAT rate chosen: a product with no VAT rate is not sent to the till.",
    topluTur: "Set the VAT rate",
    topluIpucu: (oranlar) => `${oranlar}; left empty, the store rate`,
    kisa: "VAT",
  },
  menseUlke: "Country of origin",
  ambalajBirimi: "Packaging unit",
  miktarBirimi: "Quantity unit",
  siniflandirmaKodu: "Classification code",
  kaydet: "Save",
  kaydediliyor: "Saving",
  kaydedildi: "Saved",
  olusturuldu: "Product added",
  barkodSaglama: (kod) => `The check digit of barcode ${kod} does not match: it may be mistyped, compare it with the label. You can still save.`,
  okutmaBarkoda: (kod) => `Scanned ${kod} was put in the Barcode field. Check it before saving.`,
  zorunlu: "Enter the product name and price",
  tutarHatasi: (alan, para, kesir) => (kesir === 0 ? `${alan} must be a whole ${para} amount` : `${alan} takes at most two decimals`),
  duzenle: "Edit",
  geri: "Back to products",
  arsivle: "Archive",
  arsivdenAl: "Unarchive",
  arsivSoru: "Archive this product?",
  arsivAciklama: "An archived product is not sold at the till and leaves the list. It is not deleted: bring it back from the Archive filter.",
  arsivdenSoru: "Bring this product back from the archive?",
  arsivdenAciklama: "The product returns to the list; its sale status stays as it was before archiving.",
  arsivlendi: "Product archived",
  arsivdenAlindi: "Product back from the archive",
  arsivde: "Archived",
  arsivdeAciklama: "This product is archived: the till does not sell it.",
  cesitler: "Variants in the same group",
  cesitYok: "No other products in this group",
  grupYok: "No group code: variants are linked by group code",
  gecmis: "Product history",
  gecmisYok: "Nothing recorded yet",
  gecmisTur: { eklendi: "Added", fiyat: "Price changed", guncellendi: "Updated", arsivlendi: "Archived", arsivden_alindi: "Unarchived" },
  toplu: "bulk change",
  iceAktar: "Import",
  iceAktarBaslik: "Import products",
  iceAktarma: "import",
  iceAktarmaGeriAlindi: "import undone",
  alanAdi: {
    ad: "name",
    barkod: "barcode",
    sku: "SKU",
    grupKodu: "group code",
    nitelikler: "attributes",
    kategoriYolu: "category",
    satisBirimi: "unit",
    vergiKodu: "tax code",
    alisMaliyeti: "purchase cost",
    azEsigi: "low-stock threshold",
    menseUlke: "country of origin",
    ambalajBirimi: "packaging unit",
    miktarBirimi: "quantity unit",
    siniflandirmaKodu: "classification code",
    aktif: "sale status",
  },
  liste: "list",
  bos_: "none",
  stok: "Stock",
  stokAdet: (miktar, birim) => `${miktar} ${birim}`,
  kasaBildirdi: (an) => `Reported by the till: ${an}`,
  stokGizli: "Count in progress: stock hidden",
  stokBildirilmedi: "The till has not reported stock yet",
  stokOzetteYok: "Not in the till's stock report",
  stokKapaliKisa: "Stock off",
  okutEtiket: "Scan or type the code",
  okutYerTutucu: "Barcode or SKU",
  bul: "Find",
  bulunamadi: "This barcode is not in the catalogue",
  bulunamadiAciklama: (kod) => `${kod} is not in this store's catalogue.`,
  urunEkle: "Add product",
  adlaAra: "Search by name",
  adlaIpucu: "Product name or colour, at least 2 letters",
  adlaSonuc: (n, fazla) => (fazla ? `Showing the first ${n} products: type more of the name` : `${n} ${n === 1 ? "product" : "products"}`),
  adlaYok: "No product with this name",
  adlaYokAciklama: (q) => `Nothing found for "${q}": type less of the name or scan the item.`,
  adlaSonucaDon: "Back to results",
  adlaHatasi: "The search did not work: check the connection and try again",
  sonOkutulanlar: "Recently scanned",
  sonOkutulanYok: "Items you scan appear here (this session, up to 10).",
  bulHatasi: "The product could not be read: check the connection and scan again",
  hataGenel: "That did not work: try again",
  degisti: "The product changed while you were editing: reload",
};

export const urunMetin = katalog<UrunMetinleri>("mağaza ürünleri", { tr: TR, en: EN });

/** Dilin metinleri; tanınmayan dil Türkçe */
export function urunMetinleri(dil: string | null | undefined): UrunMetinleri {
  return urunMetin(dil);
}

/**
 * Ürün formunda ve toplu işlemde KDV oranının (Kenya'da vergi kodunun) boş seçeneği: Türkiye'de mağazanın oranı kısa
 * gösterimiyle ("Mağaza oranı (%20)") ya da "Mağaza oranı (seçilmedi)", Kenya'da şubenin varsayılan kodu. Seçim kutusu
 * yazıyı sarmaz: 320 px telefonda kutunun yazı alanı ≈ 199 px (Geist 16 px; "Mağazanın oranı (seçilmedi)" 203 px ile 3 px
 * taşıyordu, oranın adıyla "Mağazanın oranı (%20 genel oran)" 248 px). Oranın adı seçeneklerde, "kasaya gitmez" alanın
 * altındaki uyarıdadır
 */
export function kdvBosSecenegi(vergi: Pick<KdvGorunumu, "kodlu" | "varsayilan">, dil: string | null | undefined): string {
  const m = urunMetinleri(dil);
  if (vergi.kodlu) return m.vergiVarsayilan(vergi.varsayilan ?? "");
  return m.kdv.urunVarsayilan(vergi.varsayilan ? kdvKoduGosterimi(vergi.varsayilan, false, dil) : null);
}

/** Sekme başlığı (seçili şubenin dilinde): Ürünler, Yeni ürün, Ürün bul, içe aktarma ya da ürünün kendisi ("Ürün") */
export function urunSayfaBasligi(sube: { locale?: string | null } | null | undefined, sayfa: "liste" | "yeni" | "bul" | "ice_aktar" | string): string {
  const m = urunMetinleri(sube?.locale === "en" ? "en" : "tr");
  if (sayfa === "liste") return m.baslik;
  if (sayfa === "yeni") return m.yeniUrun;
  if (sayfa === "bul") return m.urunBul;
  if (sayfa === "ice_aktar") return m.iceAktarBaslik;
  return m.urunAdi;
}

/** Satış biriminin adı şubenin dilinde (tanınmayan kod olduğu gibi) */
export function birimAdi(birim: string, dil: SubeDili, kisa = false): string {
  if (!satisBirimiMi(birim)) return birim;
  if (kisa && birim === "adet") return dil === "en" ? "pcs" : "adet";
  const ad = SATIS_BIRIMI_ADLARI[birim][dil];
  return kisa ? ad.toLocaleLowerCase(dil === "en" ? "en-GB" : "tr-TR") : ad;
}

/**
 * Fiyat şubenin para biriminde ve yerel biçiminde: alt birimdeki tutar (100 = 1 şilin) şubenin kesriyle (KES tam şilin):
 * "1,250 KES" (en-KE), "1.250,00 ₺" (tr-TR). Tanınmayan para birimi "–" (paraBicimi'nin kuralı)
 */
export function fiyatMetni(altBirim: number | null | undefined, currency: string | null | undefined, yerel: string): string {
  const b = paraBicimi(currency);
  if (altBirim == null || !Number.isFinite(altBirim) || !b.bilinen) return "–";
  const sayi = (altBirim / ALT_BIRIM).toLocaleString(yerel, { minimumFractionDigits: b.kesir, maximumFractionDigits: b.kesir });
  return `${sayi} ${b.simge}`;
}

/**
 * Formdaki fiyat metnini alt birime çevirir (şubenin kesriyle): boş null, geçersiz NaN. Tam sayı ("1250"), binlik ayıracıyla
 * ("1,250" ya da "1.250") ya da sıfır ondalıkla ("1250.00") yazılabilir; kesirli para biriminde en çok iki ondalık
 */
export function fiyatOku(metin: string, kesir: number): number | null {
  const t = metin.replace(/[\s\u00a0]/g, "");
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t) * ALT_BIRIM;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t) && (kesir === 0 || /^\d{1,3}([.]\d{3}){2,}$|^\d{1,3}(,\d{3})+$/.test(t))) return Number(t.replace(/[.,]/g, "")) * ALT_BIRIM;
  const m = /^(\d+)[.,](\d{1,2})$/.exec(t);
  if (!m) return NaN;
  const kurus = Number(m[2].padEnd(2, "0"));
  if (kesir === 0 && kurus !== 0) return NaN;
  return Number(m[1]) * ALT_BIRIM + kurus;
}

/** Formdaki fiyat alanının ilk değeri (alt birimden; şubenin kesriyle, binlik ayıracısız) */
export function fiyatAlani(altBirim: number | null | undefined, kesir: number): string {
  if (altBirim == null) return "";
  return kesir === 0 ? String(Math.round(altBirim / ALT_BIRIM)) : (altBirim / ALT_BIRIM).toFixed(2);
}

// ---------------------------------------------------------------- Veri katmanının cümleleri

/** Tam eşleşen cümleler (veri katmanı ve şema) */
const CEVIRI: Readonly<Record<string, string>> = {
  "Perakende kataloğunu yalnız yönetici ve müdür açabilir": "Only the owner and the store manager can open the catalogue",
  "Ürün bulmayı yalnız mağazanın çalışanları açabilir": "Only the store's team can find products",
  "Perakende kataloğu tek mağazada açılır: önce şubeyi seçin": "The catalogue opens in one store: choose the store first",
  "Hesabınızda şube yok: mağazanın ürünleri yalnız şubesi seçilmiş hesapla açılır": "Your account has no branch: the store's products open only for an account with a branch",
  "Bu şube perakende şubesi değil: perakende kataloğu yalnız mağazada tutulur": "This branch is not a store: the catalogue is kept only in a store",
  "Kapalı şubenin kataloğu değiştirilemez": "The catalogue of a closed branch cannot be changed",
  "Ürün bu şubenin kataloğunda yok": "This product is not in this store's catalogue",
  "Ürün siz düzenlerken değişti: yeniden yükleyin": "The product changed while you were editing: reload",
  "Bu oran mağazanın ülkesinin KDV oranlarından biri değil: listeden seçin": "This rate is not one of the store country's VAT rates: choose from the list",
  "Vergi dairesi (KRA) alanları yalnız Kenya mağazasında kullanılır": "The tax authority (KRA) fields are used only in a Kenya store",
  "Sınıflandırma kodu yalnız Kenya mağazasında kullanılır": "The classification code is used only in a Kenya store",
  "Şube bulunamadı": "Branch not found",
  [AZ_ESIGI_HATASI]: `The low-stock threshold must be a whole number from ${URUN_AZ_ESIGI_EN_AZ} to ${URUN_AZ_ESIGI_EN_COK}`,
  [AZ_VARSAYILAN_HATASI]: `The store's low-stock threshold must be a whole number from ${MAGAZA_AZ_ESIGI_EN_AZ} to ${MAGAZA_AZ_ESIGI_EN_COK}`,
  // Etiket (src/server/perakende/etiket.ts)
  "Bu mağazada etiket basma kapalı: şubenin özelliklerinden açılır": "Label printing is off in this store: turn it on in the branch features",
  "Etiketi basılacak ürün yok": "There is no product to print a label for",
  "Mağaza içi kod kalmadı": "There are no in-store codes left",
  "Etiket isteği geçersiz": "The label request is not valid",
  "Oturum kapandı: yeniden giriş yapın": "You were signed out: sign in again",
  "PDF hazırlanamadı; biraz sonra yeniden deneyin": "Couldn't prepare the PDF: try again in a moment",
  // Şubelerle sınırlı yönetici kendi şubeleri dışındaki mağazada
  [KAPSAM_METINLERI.tr.KAYIT]: KAPSAM_METINLERI.en.KAYIT,
  [KAPSAM_METINLERI.tr.YAZIM]: KAPSAM_METINLERI.en.YAZIM,
  "Ürün arşivde: önce arşivden geri alın": "The product is archived: unarchive it first",
  "Alış maliyetini yalnız yönetici yazar": "Only the owner writes the purchase cost",
  "Liste fiyatı satış fiyatından küçük olamaz": "The list price cannot be below the sale price",
  "Ürünün adını yazın": "Enter the product name",
  "Değiştirilecek bir alan yok": "Nothing to change",
  "Toplu işlem için ürün seçin": "Select products for the bulk change",
  "Uygulanacak ürün yok: önce önizleyin": "Nothing to apply: preview first",
  "Toplu işlemin türünü seçin": "Choose the kind of bulk change",
  "Yüzde sıfırdan farklı ve en çok iki ondalıklı olmalı": "The percentage must not be zero and takes at most two decimals",
  "Yüzde en çok iki ondalıklı olmalı": "The percentage takes at most two decimals",
  "Bilinmeyen durum süzgeci": "Unknown status filter",
  "Kategori yolunda boş seviye var": "The category path has an empty level",
  "Kategori adında > işareti olamaz (seviyeleri ayırır)": "A category name cannot contain > (it separates the levels)",
  "Vergi kodu en çok 4 harf ya da rakam olur (ör. B)": "A tax code is at most 4 letters or digits (e.g. B)",
  "Sınıflandırma kodu en çok 20 harf ya da rakam olur": "A classification code is at most 20 letters or digits",
  "Menşe ülke iki harfli ülke kodu olmalı (ör. TR)": "Country of origin must be a two-letter country code (e.g. KE)",
  "Ambalaj birimi kodu en çok 5 harf ya da rakam olur": "A packaging unit code is at most 5 letters or digits",
  "Miktar birimi kodu en çok 5 harf ya da rakam olur": "A quantity unit code is at most 5 letters or digits",
  "Fiyat çok büyük": "The price is too large",
  "Nitelikte yazdırılamayan karakter var": "An attribute has a non-printing character",
  "Niteliğin adını yazın (ör. Renk)": "Enter the attribute name (e.g. Colour)",
  "Ürün adında yazdırılamayan karakter var": "The product name has a non-printing character",
  "Kategori adında yazdırılamayan karakter var": "A category name has a non-printing character",
  "Niteliğin adını yazın": "Enter the attribute name",
  "Niteliğin değerini yazın": "Enter the attribute value",
  "Nitelikler ad ve değer çiftlerinin listesi olmalı": "Attributes must be a list of name and value pairs",
  "Kategori yolu metin olmalı": "The category path must be text",
  "Satış durumu evet ya da hayır olmalı": "Active must be yes or no",
  "Ürün bilgisi geçersiz": "The product details are not valid",
  // Toplu içe aktarma (KP-21; src/server/perakende/ice-aktarma.ts)
  "İçe aktarma bulunamadı: dosyayı yeniden seçin": "Import not found: choose the file again",
  "Önizlemenin süresi doldu: dosyayı yeniden seçin": "This preview has expired: choose the file again",
  "Bu önizlemeyi başka biri açtı: dosyayı kendiniz yükleyin": "Someone else opened this preview: upload the file yourself",
  "Katalog önizlemeden sonra değişti: yeniden önizleyin": "The catalogue changed after the preview: preview again",
  "Bir barkod ya da stok kodu bu sırada başka bir üründe kullanıldı: yeniden önizleyin": "A barcode or SKU was just used on another product: preview again",
  "Katalogda başka bir yazım sürüyor: biraz sonra yeniden deneyin": "Another change to the catalogue is running: try again in a moment",
  "Uygulanacak satır yok": "There is nothing to apply",
  "Bu içe aktarma uygulanmadı": "This import was not applied",
  "Bu içe aktarma zaten geri alındı": "This import was already undone",
  "Yalnız son içe aktarma geri alınır": "Only the latest import can be undone",
  "İçe aktarma 7 günden eski: geri alınamaz": "This import is more than 7 days old: it cannot be undone",
  "Alış maliyeti yazan içe aktarmayı yalnız yönetici geri alır": "Only the owner can undo an import that wrote purchase costs",
  "İçe aktarılacak dosyayı seçin": "Choose the file to import",
  "Bu içe aktarmanın raporu artık saklanmıyor": "The report of this import is no longer kept",
};

/** Değişken parçalı cümleler: kalıp → İngilizcesi */
const KALIPLAR: readonly [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Bu barkod bu şubede başka bir üründe(?:: (.+))?$/, (m) => `This barcode is already on another product in this store${m[1] ? `: ${m[1]}` : ""}`],
  [/^Bu stok kodu \(SKU\) bu şubede başka bir üründe(?:: (.+))?$/, (m) => `This SKU is already on another product in this store${m[1] ? `: ${m[1]}` : ""}`],
  [/^Bir dosyada en çok [\d.]+ etiket olur/, () => "One file holds at most 5,000 labels: choose fewer products or copies"],
  [/^Bir seferde en çok (\d+) ürüne kod verilir$/, (m) => `At most ${m[1]} products are given a code at a time`],
  [/^Toplu işlem en çok [\d.]+ ürüne uygulanır/, () => "A bulk change covers at most 5,000 products: narrow the filter"],
  [/^Bu katalog (.+) şubesinin; hesabınız (.+) şubesinde$/, (m) => `This catalogue belongs to ${m[1]}; your account is at ${m[2]}`],
  [/^Fiyat tam (\w+) olmalı/, (m) => `The price must be a whole ${m[1]} amount (no cents in this currency)`],
  [/^Liste fiyatı tam (\w+) olmalı/, (m) => `The list price must be a whole ${m[1]} amount (no cents in this currency)`],
  [/^Vergi kodu (.+) kodlarından biri olmalı \(boşsa şubenin varsayılanı (\w+)\)$/, (m) => `The tax code must be one of ${m[1]} (empty means the branch default ${m[2]})`],
  [/^KDV oranı (.+) olmalı$/, (m) => `The VAT rate must be ${m[1].replace(/%(\d+)/g, "$1%").replace(" ya da ", " or ")}`],
  [/^Bir üründe en çok (\d+) nitelik olur$/, (m) => `A product has at most ${m[1]} attributes`],
  [/^"(.+)" niteliğinin değerini yazın$/, (m) => `Enter a value for "${m[1]}"`],
  [/^"(.+)" niteliği iki kez yazılmış$/, (m) => `"${m[1]}" is written twice`],
  [/^Nitelik adı en çok (\d+) karakter$/, (m) => `An attribute name is at most ${m[1]} characters`],
  [/^Nitelik değeri en çok (\d+) karakter$/, (m) => `An attribute value is at most ${m[1]} characters`],
  [/^Kategori yolu en çok (\d+) seviye olur$/, (m) => `A category path has at most ${m[1]} levels`],
  [/^Kategori adı en çok (\d+) karakter$/, (m) => `A category name is at most ${m[1]} characters`],
  [/^Ürün adı en çok (\d+) karakter$/, (m) => `A product name is at most ${m[1]} characters`],
  [/^(Barkod|Stok kodu|Grup kodu)/, (m) => `${m[1] === "Barkod" ? "The barcode" : m[1] === "Stok kodu" ? "The SKU" : "The group code"} is not valid: check it and type it again`],
  [/^Tanınmayan alan: (.+)$/, (m) => `Unknown field: ${m[1]}`],
  [/(Fiyat|Liste fiyatı|Alış maliyeti)/, (m) => `${m[1] === "Fiyat" ? "The price" : m[1] === "Liste fiyatı" ? "The list price" : "The purchase cost"} is not valid`],
];

/** Veri katmanının ret cümlesi şubenin dilinde: Türkçede olduğu gibi; İngilizcede bilinen cümle çevrilir, bilinmeyen genel cümle */
export function hataMetni(metin: string, dil: SubeDili | string | null | undefined): string {
  return dil === "en" ? (cevrilen(metin) ?? EN.hataGenel) : metin;
}

function cevrilen(metin: string): string | null {
  const tam = CEVIRI[metin];
  if (tam) return tam;
  for (const [k, f] of KALIPLAR) {
    const m = k.exec(metin);
    if (m) return f(m);
  }
  return null;
}

/**
 * Eylemin ret cümlesi mağaza ekranında: eylem cümleyi isteğin dilinde döndürür (docs/DIL.md › Hatalar), ekran şubenin
 * dilinde olabilir. İki dil ayrıysa (dil seçmemiş kişi, İngilizce mağaza) `hataMetni`; ikisi de İngilizceyse cümle çoğunlukla
 * İngilizce gelmiştir, henüz anahtarsız Türkçe cümle yine çevrilir
 */
export function hataGoster(metin: string, magazaDil: SubeDili | string | null | undefined, istekDil: string): string {
  if (magazaDil !== "en" || istekDil !== "en") return hataMetni(metin, magazaDil);
  return cevrilen(metin) ?? (/[çğıöşüÇĞİÖŞÜ]/.test(metin) ? EN.hataGenel : metin);
}
