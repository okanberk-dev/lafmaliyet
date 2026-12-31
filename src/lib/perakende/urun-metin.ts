/**
 * Mağazanın Ürünler ve Ürün bul ekranlarının metinleri, şubenin diline göre (KP-23; mağaza ekranları şubenin `dil`iyle konuşur,
 * desen src/lib/perakende/sayim-metin.ts). Her metin iki dilde; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok
 * (tests/magaza-urun.test.ts tarar). Başlıklarda sonda nokta yok. Fiyat şubenin para biriminde ve kesrinde (paraBicimi; KES
 * tam şilin), sayı şubenin yerel biçimiyle.
 *
 * Veri katmanının ret cümleleri Türkçedir (denetim kaydı ve kafe ekranlarıyla aynı dil); İngilizce şubede `hataMetni` onları
 * hata kataloğundan üretilen tablodan çevirir (hata-metin.ts), bilinmeyeni genel bir cümleyle söyler (Türkçe cümle İngilizce
 * ekrana gitmez).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { KASA_MENUYU_YENILE } from "../asilpos/kasa-yollari";
import { paraBicimi } from "../format";
import { ingilizceIletiMi } from "../dil/hata";
import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";
// Şubelerle sınırlı yöneticinin ret cümleleri kayıt defterine bu modülle yazılır (magazaIngilizcesi oradan da bakar)
import "../yonetici-kapsami";

import { magazaIngilizcesi } from "./hata-metin";
import "./magaza-yetkileri-metin";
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
  yuzdeYok: string;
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
  yenidenYukle: string;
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
  nitelikOrnegi: string;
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
  /** Fiyat düşürülünce, liste fiyatı boşken: eski fiyatı liste fiyatına yazan düğme (kaydetmez) */
  eskiFiyatiGoster: (tutar: string) => string;
  /** Fiyatı 0 olan ürün kasa menüsüne girmez (kasa-menu.ts › fiyat_sifir) */
  fiyatSifir: string;
  /** Ürün ya da fiyat kaydedilince: kasaya ne zaman gider */
  kasayaSuresi: string;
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
  /** Kasa denemedeyken adedin yanındaki rozet */
  denemeStogu: string;
  /** Son bilinen yer (src/lib/perakende/raf-yeri.ts) */
  sonYer: string;
  sonBilgi: (an: string) => string;
  yer: {
    duzelt: string;
    yaz: string;
    baslik: string;
    depo: string;
    raf: string;
    ekle: string;
    ipucu: string;
  };
  /** Raf notlarının toplu işlerindeki ürün listesi (src/components/magaza/raf-notu-listesi.tsx) */
  rafListesi: {
    okunuyor: string;
    tumu: string;
    dahaFazla: (n: number) => string;
    fazla: (n: number) => string;
  };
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
  /** Yeni ürünün kaydına yanıt gelmedi */
  listeyeBakin: string;
  degisti: string;
}

const TR: UrunMetinleri = {
  baslik: "Ürünler",
  urunBul: "Ürün bul",
  yeniUrun: "Yeni ürün",
  urunAdi: "Ürün",
  listeAciklama: (sube, n) => `${sube} · ${n.toLocaleString("tr-TR")} ürün`,
  bulAciklama: "Raftaki ürünü okutun ya da adıyla arayın: fiyatı, öbür renk ve ebatları, son bilinen stoğu ve yeri",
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
  yuzdeYok: "Yüzdeyi yazın",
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
  yenidenYukle: "Yeniden yükle",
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
    daha_ucuz: "Zaten daha ucuza satılıyor: fiyat artardı",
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
  nitelikOrnegi: "Renk",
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
  eskiFiyatiGoster: (tutar) => `Eski fiyatı (${tutar}) üstü çizili göster`,
  fiyatSifir: "Fiyatı 0 olan ürün kasaya gitmez, satılamaz",
  kasayaSuresi: `Kasaya kendiliğinden gider: gün açıkken ya da ürünü bekleyen bir belge varken 10 dakika içinde, yoksa gün açılınca. Acele varsa kasada ${KASA_MENUYU_YENILE}'ye basın`,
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
  denemeStogu: "Deneme stoğu",
  sonYer: "Son bilinen yeri",
  sonBilgi: (an) => `son bilgi: ${an}`,
  yer: {
    duzelt: "Düzelt",
    yaz: "Yer yaz",
    baslik: "Ürünün yeri",
    depo: "Depo",
    raf: "Raf",
    ekle: "Raf ekle",
    ipucu: "Boş bırakırsanız yer gösterilmez. Stok değişmez",
  },
  rafListesi: {
    okunuyor: "Yükleniyor…",
    tumu: "Hepsini seç",
    dahaFazla: (n) => `${n.toLocaleString("tr-TR")} ürün daha göster`,
    fazla: (n) => `En çok ${n} raf yazılır, en yenileri kalır`,
  },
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
  listeyeBakin: "Yeniden denemeden önce ürünlere bakın: ürün eklenmiş olabilir",
  degisti: "Ürün siz düzenlerken değişti: yeniden yükleyin",
};

const EN: UrunMetinleri = {
  baslik: "Products",
  urunBul: "Find product",
  yeniUrun: "New product",
  urunAdi: "Product",
  listeAciklama: (sube, n) => `${sube} · ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  bulAciklama: "Scan an item on the shelf or search by name: its price, other colours and sizes, last known stock and location",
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
  yuzdeYok: "Enter a percentage",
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
  yenidenYukle: "Reload",
  kapat: "Close",
  onizlemeOzeti: (d, t) => `${d.toLocaleString("en-GB")} of ${t.toLocaleString("en-GB")} ${t === 1 ? "product" : "products"} will change`,
  sozcukIci: (n) => `${n.toLocaleString("en-GB")} ${n === 1 ? "product matches" : "products match"} only inside a longer word. ${n === 1 ? "It is" : "They are"} listed first: check ${n === 1 ? "it" : "them"} before you apply`,
  ilkSatirlar: (n) => `First ${n.toLocaleString("en-GB")} ${n === 1 ? "product" : "products"}`,
  eskiYeni: "Old → new",
  atlanan: "Skipped",
  atlamaNedeni: {
    arsiv: "Archived",
    liste_kucuk: "The list price would be below the sale price",
    degismeyen: "Unchanged",
    indirim_yok: "Price too low: the discount is lost in rounding",
    daha_ucuz: "Already sold for less: the price would go up",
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
  nitelikOrnegi: "Colour",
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
  eskiFiyatiGoster: (tutar) => `Show the old price (${tutar}) struck through`,
  fiyatSifir: "A product priced 0 is not sent to the till and cannot be sold",
  kasayaSuresi: "Reaches the till by itself: within 10 minutes while the day is open there or a document is waiting for the product, otherwise when the day is opened. If you are in a hurry, tap Admin › Products › Refresh products on the till",
  alisMaliyeti: "Purchase cost",
  maliyetIpucu: "Only administrators see this",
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
  denemeStogu: "Training stock",
  sonYer: "Last known location",
  sonBilgi: (an) => `last noted: ${an}`,
  yer: {
    duzelt: "Change",
    yaz: "Add location",
    baslik: "Product location",
    depo: "Stockroom",
    raf: "Shelf",
    ekle: "Add shelf",
    ipucu: "Leave empty to show no location. Stock doesn't change",
  },
  rafListesi: {
    okunuyor: "Loading…",
    tumu: "Select all",
    dahaFazla: (n) => `Show ${n.toLocaleString("en-GB")} more`,
    fazla: (n) => `Up to ${n} shelves are kept, the latest ones stay`,
  },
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
  listeyeBakin: "Check the products before you try again: this one may already be there",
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

/**
 * Satış biriminin adı şubenin dilinde (tanınmayan kod olduğu gibi). Kısa ad miktarın yanında yazılıyorsa `miktar` verilir:
 * İngilizcede ona uyar ("1 pc", "2 pcs", "3 pairs"); Türkçede sayıdan sonra ek gelmez
 */
export function birimAdi(birim: string, dil: SubeDili, kisa = false, miktar?: number): string {
  if (!satisBirimiMi(birim)) return birim;
  if (kisa && birim === "adet") return dil === "en" ? (cogulMu(miktar ?? 2) ? "pcs" : "pc") : "adet";
  const ad = SATIS_BIRIMI_ADLARI[birim][dil];
  if (!kisa) return ad;
  return `${ad.toLocaleLowerCase(dil === "en" ? "en-GB" : "tr-TR")}${dil === "en" && miktar !== undefined && cogulMu(miktar) ? "s" : ""}`;
}

/** İngilizcede miktarın adı çoğul mu (yalnız 1 ve -1 tekil) */
const cogulMu = (miktar: number) => Math.abs(miktar) !== 1;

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

/**
 * Veri katmanının ret cümlesi şubenin dilinde: Türkçede olduğu gibi; İngilizcede hata kataloglarından üretilen tablodan
 * (hata-metin.ts › magazaHata), hiçbirinde olmayan cümle genel cümle
 */
export function hataMetni(metin: string, dil: SubeDili | string | null | undefined): string {
  return dil === "en" ? (magazaIngilizcesi(metin) ?? EN.hataGenel) : metin;
}

/**
 * Eylemin ret cümlesi mağaza ekranında: eylem cümleyi isteğin dilinde döndürür (docs/DIL.md › Hatalar), ekran şubenin
 * dilinde olabilir. İki dil ayrıysa (dil seçmemiş kişi, İngilizce mağaza) `hataMetni`; ikisi de İngilizceyse cümle çoğunlukla
 * İngilizce gelmiştir: kataloglardan biriyse olduğu gibi, Türkçe geldiyse çevrilir, tanınmıyorsa genel cümle
 */
export function hataGoster(metin: string, magazaDil: SubeDili | string | null | undefined, istekDil: string): string {
  if (magazaDil !== "en" || istekDil !== "en") return hataMetni(metin, magazaDil);
  return magazaIngilizcesi(metin) ?? (ingilizceIletiMi(metin) ? metin : EN.hataGenel);
}
