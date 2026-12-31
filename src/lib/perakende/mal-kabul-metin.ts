/**
 * Mağazada mal kabul ve stok çıkışı ekranlarının metinleri, şubenin diline göre (KP-49; KP-48a/48b'nin kalıbı:
 * src/lib/perakende/sayim-metin.ts, sayim-onay-metin.ts). Okutma ekranı sayımınkiyle aynı bileşendir: burada yalnız fişe
 * özgü metinler ve okutma ekranının değişen cümleleri. Ekran okuyucusunun okuduğu ad dahil her metin iki dilde; tanınmayan dil
 * Türkçe. Başlıklarda sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { magazaIngilizcesi } from "./hata-metin";
import { fisTuruMu, type FisAcmaHatasi, type FisDurumu, type FisEylemHatasi, type FisTuru, type TamamlamaEngeli } from "./mal-kabul";
import { redMetni, sayimMetinleri, type SayimMetinleri } from "./sayim-metin";
import type { BelgeDurumu, CikisNedeni, KaynakTuru } from "./stok-belgesi";
import { katalog, type Katalog } from "../dil/katalog";
import type { SubeDili, Ulke } from "../sube-tipi";

type Sayi = (n: number) => string;

/** Türe özgü metinler */
export interface FisTuruMetinleri {
  baslik: string;
  listeAciklama: string;
  belgeAdi: Sayi;
  yeni: string;
  ac: string;
  aciliyor: string;
  bos: string;
  bosAciklama: string;
  belgeYok: string;
  tumuSecili: string;
  kafeSubesi: string;
  tamamlaBaslik: string;
  tamamlaAciklama: string;
  tamamlaOnay: string;
  /** İptal düğmesi (listede, belgede ve pencerede) */
  iptal: string;
  iptalBaslik: string;
  iptalAciklama: string;
  geriCekBaslik: string;
  geriCekAciklama: string;
  hazirNedenler: { iptal: string[]; geriCek: string[] };
  telefondaAc: string;
  /** Kapanmış belgeye telefondan gelen okutmanın nedeni (`belge_kapali`; sayımın cümlesi "sayım kapandı" der) */
  belgeKapali: string;
  /** Okutma ekranının bu türde değişen cümleleri (sayımın metinlerinin üstüne) */
  okutma: Partial<SayimMetinleri>;
}

export interface FisMetinleri {
  tur: Record<FisTuru, FisTuruMetinleri>;
  durum: Record<FisDurumu, string>;
  durumMetni: Record<FisDurumu, string>;
  kaynak: Record<KaynakTuru, string>;
  kaynakAciklama: Record<KaynakTuru, string>;
  neden: Record<CikisNedeni, string>;
  nedenAciklama: Record<CikisNedeni, string>;
  /** Kasa `numune`'u bilmiyorken (sözleşme seviyesi 2'den küçük) tamamlanmış numune çıkışının sayfasında */
  numuneKasaEski: string;
  /** Kasa `numune`'u bilmiyorken açma formunda: seçilecek çıkış için değil, yalnız numunenin seçilemeyişi için */
  numuneFormNotu: string;
  // Form
  kaynakSoru: string;
  nedenSoru: string;
  belgeNo: Record<"ithalat" | "tedarikci", string>;
  /**
   * Belge numarasının örneği şubenin ÜLKESİNE göre (arayüz diline göre değil; İngilizce dilli Türkiye mağazası da Türkiye
   * örneğini görür): Türkiye'de gümrük beyannamesinin tescil numarası ve e-Fatura numarası biçimi, Kenya'da bugünkü örnekler.
   * Yalnız yer tutucu: sunucu belge numarasının biçimini denetlemez
   */
  belgeNoYerTutucu: Record<Ulke, Record<"ithalat" | "tedarikci", string>>;
  tedarikci: string;
  tedarikciIstegeBagli: string;
  tedarikciYerTutucu: string;
  not: string;
  notIstegeBagli: string;
  notZorunlu: Record<"duzeltme" | "kayip" | "diger", string>;
  notYerTutucu: Record<"duzeltme" | "kayip" | "diger" | "genel", string>;
  formHatasi: (h: FisAcmaHatasi | "kaynak_sec" | "neden_sec") => string;
  ayniBelgeNo: (no: string, belgeler: string) => string;
  ayniBelgeNoAciklama: string;
  yineDeAc: string;
  /** Açma isteğinin yanıtı gelmedi: listenin bağlantısı */
  listeyeBakin: string;
  vazgec: string;
  // Liste ve belge
  belgeNoSatiri: (no: string) => string;
  tedarikciSatiri: (ad: string) => string;
  notSatiri: (not: string) => string;
  acan: (ad: string) => string;
  acildi: string;
  tamamlayan: (ad: string) => string;
  tamamlandi: string;
  uygulandi: string;
  urunAdet: (urun: number, adet: number) => string;
  okutmaYok: string;
  bilinmeyenVar: (kod: number, adet: number) => string;
  urunler: string;
  urun: string;
  nitelik: string;
  adet: string;
  bilinmeyenler: string;
  bilinmeyenAciklama: string;
  okutma: Sayi;
  uygulanmayanlar: string;
  /** Uzun belgede listenin sonu: gösterilmeyen ürün sayısı */
  dahaFazla: Sayi;
  uygulanmadi: Record<string, string>;
  durumBaslik: string;
  // Tamamla
  tamamla: string;
  tamamlaniyor: string;
  ozet: (urun: number, adet: number) => string;
  engelBaslik: string;
  engel: (e: TamamlamaEngeli) => string;
  /** Okutma ekranı kaç okutma olduğunu bilmez, katalogda olmayan kaç farklı barkod kaldığını söyler */
  engelBarkod: (barkod: number) => string;
  arsivde: string;
  yetkiliTamamlar: string;
  onayBekliyorNotu: string;
  kasaUyarisi: string;
  /** Pencerede gönderilmemiş okutma varken: tamamlanınca yazılmaz (sayımın "geç gelen yazılır" notunun yerine) */
  gecKalanNotu: string;
  gecKalanOnay: string;
  /** Altbilgide, kutu işaretlenmediği için Tamamla kapalıyken (dokununca kutuya gider) */
  gecKalanOnayBekliyor: string;
  /** Eğitimde uygulanan belgenin notu (durum kartı) */
  egitimNotu: string;
  // İç depolar (yer seçimi yalnız İç depolar açık, kasa depoları biliyor ve en az bir depo varken)
  /** Mal kabulde giriş yeri, çıkışta çıkış yeri; transferde Nereden ve Nereye */
  yerSoru: { mal_kabul: string; cikis: string; nereden: string; nereye: string };
  /** Varsayılan yer (satış alanı) */
  magaza: string;
  /** Transferin yerleri: "Kaynak → Hedef" */
  kaynakHedef: (kaynak: string, hedef: string) => string;
  /** Transfer açılırken etkin depo yokken */
  depoYok: string;
  depolaraGit: string;
  /** Tamamla penceresi (yalnız yetkili): kaynakta kasanın son bildirdiğinden fazlası aktarılıyor; engel değil. `bekleyen`: bilinen adede kasanın uygulamadığı belgeler de girdi */
  kaynakUyarisi: (n: number, an: string, bekleyen?: boolean) => string;
  /** Uyarının altındaki katlı ürün listesi */
  kaynakUrunleri: (n: number) => string;
  kaynakUyarisiSatiri: (aktarilan: number, bilinen: number) => string;
  /** Aynı uyarının personele gideni: ürün, sayı ve miktar yok (kör sayım) */
  kaynagaBak: string;
  /** Tamamla penceresi: belgenin `n` ürünü, belge açıldıktan sonra aynı yerde sayıldı. `sayimlar`: "Sayım #6, Sayım #7" */
  sayildi: { cumle: (n: number, yer: string, sayimlar: string, yon: "giris" | "cikis") => string; oneri: string; urunler: (n: number) => string };
  /** Uygulanmış transfer geri çekilemez: düzeltmesi ters yönde transferdir (sayım ya da stok çıkışı toplamı bozardı) */
  transferUygulandi: string;
  /** Uygulanmış transferde raf notlarını malla birlikte taşımak (yalnız yetkili) */
  rafNotlari: { dugme: (n: number) => string; baslik: string; ipucu: string; kaynaktaStok: string; tasi: string; tasindi: (n: number) => string };
  // Hatalar
  hata: (h: FisEylemHatasi, tur: FisTuru) => string;
}

/** Hata cümlelerinde belgenin adı (cümle başı) */
const FIS_TURU_ADI: Readonly<Record<SubeDili, Record<FisTuru, string>>> = {
  tr: { mal_kabul: "Mal kabul", cikis: "Stok çıkışı", transfer: "Depo transferi" },
  en: { mal_kabul: "The goods receipt", cikis: "The stock removal", transfer: "The stock transfer" },
};

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const cogul = (n: number, tek: string, cok: string) => `${en(n)} ${n === 1 ? tek : cok}`;

export const FIS_METINLERI: Katalog<FisMetinleri> = katalog<FisMetinleri>("mal kabul", {
  tr: {
    tur: {
      mal_kabul: {
        baslik: "Mal kabul",
        listeAciklama: "Gelen ürünü telefonla ya da el terminaliyle okutun; tamamlanınca kasaya gider ve stoğa girer.",
        belgeAdi: (id) => `Mal kabul #${id}`,
        yeni: "Mal kabul aç",
        ac: "Mal kabulü aç",
        aciliyor: "Açılıyor…",
        bos: "Henüz mal kabul yok",
        bosAciklama: "İthalat beyanıyla, tedarikçi faturasıyla ya da düzeltme olarak gelen ürünü okutarak kaydedin.",
        belgeYok: "Mal kabul bulunamadı",
        tumuSecili: "Mal kabul tek mağazada yapılır: üstten mağazayı seçin.",
        kafeSubesi: "Bu şube mağaza değil: mal kabul yalnız mağaza şubesinde barkodla yapılır.",
        tamamlaBaslik: "Mal kabul tamamlansın mı?",
        tamamlaAciklama: "Tamamlanan mal kabul kasaya gider; kasa uygulamadan önce yetkili geri çekebilir.",
        tamamlaOnay: "Mal kabulü tamamla",
        iptal: "Mal kabulü iptal et",
        iptalBaslik: "Mal kabul iptal edilsin mi?",
        iptalAciklama: "Stok değişmez, okutmalar kayıtta kalır. İptal geri alınmaz.",
        geriCekBaslik: "Mal kabul geri çekilsin mi?",
        geriCekAciklama: "Kasa henüz uygulamadıysa stok değişmez. Kasa geri çekmeden önce uyguladıysa uygulama geçerli kalır.",
        hazirNedenler: { iptal: ["Yanlış açıldı", "Ürün gelmedi", "Yeniden okutulacak"], geriCek: ["Adet hatalı", "Yanlış belge", "Yeniden okutulacak"] },
        telefondaAc: "Mal kabulü aç",
        belgeKapali: "Mal kabul kapandı (tamamlandı ya da iptal edildi): okutma belgeye yazılmadı",
        okutma: {
          okutmayaKapali: "Bu mal kabul okutmaya kapalı: yeni okutma yazılmaz.",
          bosOkutma: "Gelen ürünü okutmaya başlayın: her okutma bir adet ekler.",
          bilinmeyenAciklama: "Katalogda yok: Tamamla'yı durdurur",
          sayildi: (ad) => `${ad} eklendi`,
          sayilanlar: "Okutulan ürünler",
          kesirli: (ad) => `${ad} adetle sayılmıyor (metre ya da kilo): mal kabule okutulmaz.`,
          telefondaAc: "Mal kabulü aç",
        },
      },
      cikis: {
        baslik: "Stok çıkışı",
        listeAciklama: "Hasarlı, kayıp, tedarikçiye dönen ya da mağazada kullanılan ürünü okutun; yetkili tamamlayınca kasaya gider.",
        belgeAdi: (id) => `Stok çıkışı #${id}`,
        yeni: "Stok çıkışı aç",
        ac: "Stok çıkışını aç",
        aciliyor: "Açılıyor…",
        bos: "Henüz stok çıkışı yok",
        bosAciklama: "Satış dışında mağazadan çıkan ürünü nedeniyle okutun.",
        belgeYok: "Stok çıkışı bulunamadı",
        tumuSecili: "Stok çıkışı tek mağazada yapılır: üstten mağazayı seçin.",
        kafeSubesi: "Bu şube mağaza değil: stok çıkışı yalnız mağaza şubesinde barkodla yapılır.",
        tamamlaBaslik: "Stok çıkışı tamamlansın mı?",
        tamamlaAciklama: "Tamamlanan stok çıkışı kasaya gider; kasa uygulamadan önce yetkili geri çekebilir.",
        tamamlaOnay: "Stok çıkışını tamamla",
        iptal: "Çıkışı iptal et",
        iptalBaslik: "Stok çıkışı iptal edilsin mi?",
        iptalAciklama: "Stok değişmez, okutmalar kayıtta kalır. İptal geri alınmaz.",
        geriCekBaslik: "Stok çıkışı geri çekilsin mi?",
        geriCekAciklama: "Kasa henüz uygulamadıysa stok değişmez. Kasa geri çekmeden önce uyguladıysa uygulama geçerli kalır.",
        hazirNedenler: { iptal: ["Yanlış açıldı", "Ürün bulundu", "Yeniden okutulacak"], geriCek: ["Adet hatalı", "Ürün bulundu", "Yanlış neden"] },
        telefondaAc: "Stok çıkışını aç",
        belgeKapali: "Stok çıkışı kapandı (tamamlandı ya da iptal edildi): okutma belgeye yazılmadı",
        okutma: {
          okutmayaKapali: "Bu stok çıkışı okutmaya kapalı: yeni okutma yazılmaz.",
          bosOkutma: "Çıkan ürünü okutmaya başlayın: her okutma bir adet ekler.",
          bilinmeyenAciklama: "Katalogda yok: Tamamla'yı durdurur",
          sayildi: (ad) => `${ad} eklendi`,
          sayilanlar: "Okutulan ürünler",
          kesirli: (ad) => `${ad} adetle sayılmıyor (metre ya da kilo): stok çıkışına okutulmaz.`,
          telefondaAc: "Stok çıkışını aç",
        },
      },
      transfer: {
        baslik: "Depo transferi",
        listeAciklama: "Ürünü Mağaza ile depolar arasında okutarak taşıyın; tamamlanınca kasaya gider, toplam stok değişmez.",
        belgeAdi: (id) => `Depo transferi #${id}`,
        yeni: "Transfer aç",
        ac: "Transferi aç",
        aciliyor: "Açılıyor…",
        bos: "Henüz depo transferi yok",
        bosAciklama: "Nereden ve Nereye'yi seçip taşınan ürünü okutun.",
        belgeYok: "Depo transferi bulunamadı",
        tumuSecili: "Depo transferi tek mağazada yapılır: üstten mağazayı seçin.",
        kafeSubesi: "Bu şube mağaza değil: depo transferi yalnız mağaza şubesinde barkodla yapılır.",
        tamamlaBaslik: "Transfer tamamlansın mı?",
        tamamlaAciklama: "Tamamlanan transfer kasaya gider; kasa uygulamadan önce yetkili geri çekebilir.",
        tamamlaOnay: "Transferi tamamla",
        iptal: "Transferi iptal et",
        iptalBaslik: "Depo transferi iptal edilsin mi?",
        iptalAciklama: "Stok değişmez, okutmalar kayıtta kalır. İptal geri alınmaz.",
        geriCekBaslik: "Depo transferi geri çekilsin mi?",
        geriCekAciklama: "Kasa henüz uygulamadıysa stok değişmez. Kasa geri çekmeden önce uyguladıysa uygulama geçerli kalır: malı ters yönde yeni bir transferle geri taşıyın.",
        hazirNedenler: { iptal: ["Yanlış açıldı", "Ürün taşınmadı", "Yeniden okutulacak"], geriCek: ["Adet hatalı", "Yanlış yer", "Yeniden okutulacak"] },
        telefondaAc: "Transferi aç",
        belgeKapali: "Depo transferi kapandı (tamamlandı ya da iptal edildi): okutma belgeye yazılmadı",
        okutma: {
          okutmayaKapali: "Bu depo transferi okutmaya kapalı: yeni okutma yazılmaz.",
          bosOkutma: "Taşınan ürünü okutmaya başlayın: her okutma bir adet ekler.",
          bilinmeyenAciklama: "Katalogda yok: Tamamla'yı durdurur",
          sayildi: (ad) => `${ad} eklendi`,
          sayilanlar: "Okutulan ürünler",
          kesirli: (ad) => `${ad} adetle sayılmıyor (metre ya da kilo): depo transferine okutulmaz.`,
          telefondaAc: "Transferi aç",
        },
      },
    },
    durum: {
      okutuluyor: "Okutuluyor",
      onay_bekliyor: "Onay bekliyor",
      hazirlaniyor: "Hazırlanıyor",
      kasaya_gidiyor: "Kasaya gidiyor",
      uygulandi: "Uygulandı",
      uygulandi_egitim: "Eğitimde uygulandı",
      iptal: "İptal edildi",
      geri_cekildi: "Geri çekildi",
    },
    durumMetni: {
      okutuluyor: "Okutuluyor: bitince Tamamla'ya basın",
      onay_bekliyor: "Personel hazırladı: kontrol edip tamamlayın",
      hazirlaniyor: "Okutmayı bitirince yetkiliye haber verin: stok çıkışını yetkili tamamlar",
      kasaya_gidiyor: "Tamamlandı, kasaya gidiyor",
      uygulandi: "Kasa uyguladı: stok güncellendi",
      uygulandi_egitim: "Kasa eğitimde uyguladı: gerçek stok değişmedi",
      iptal: "İptal edildi: stok değişmedi",
      geri_cekildi: "Geri çekildi: stok değişmedi",
    },
    kaynak: { ithalat: "İthalat", tedarikci: "Tedarikçi", duzeltme: "Düzeltme" },
    kaynakAciklama: {
      ithalat: "Gümrükten gelen ürün: beyan numarasıyla",
      tedarikci: "Yerel tedarikçiden gelen ürün: fatura numarasıyla",
      duzeltme: "Belgesiz giriş: nedeni nota yazılır",
    },
    neden: { hasar: "Hasar", kayip: "Kayıp", tedarikciye_iade: "Tedarikçiye iade", ic_kullanim: "Mağaza kullanımı", numune: "Numune", diger: "Diğer" },
    nedenAciklama: {
      hasar: "Kırık, lekeli ya da satılamayacak ürün",
      kayip: "Bulunamayan ürün: ne olduğu nota yazılır",
      tedarikciye_iade: "Tedarikçiye geri gönderilen ürün",
      ic_kullanim: "Vitrinde ya da mağazada kullanılan ürün",
      numune: "Müşteriye ya da iş ortağına numune verilen ürün",
      diger: "Başka bir neden: nota yazılır",
    },
    numuneKasaEski: "Kasa numuneyi henüz tanımıyor: kasa güncellenince numune seçilebilir ve kasa bu çıkışı alır",
    numuneFormNotu: "Numune, kasa güncellenince seçilebilir",
    kaynakSoru: "Ürün nereden geldi?",
    nedenSoru: "Ürün neden çıkıyor?",
    belgeNo: { ithalat: "Beyan numarası", tedarikci: "Fatura numarası" },
    belgeNoYerTutucu: {
      TR: { ithalat: "Örn. 26341300IM000123", tedarikci: "Örn. ABC2026000000042" },
      KE: { ithalat: "Örn. 24KE0001234", tedarikci: "Örn. INV-0042" },
    },
    tedarikci: "Tedarikçi",
    tedarikciIstegeBagli: "Tedarikçi (isteğe bağlı)",
    tedarikciYerTutucu: "Tedarikçinin adı",
    not: "Not",
    notIstegeBagli: "Not (isteğe bağlı)",
    notZorunlu: { duzeltme: "Düzeltmenin nedeni", kayip: "Ne kayboldu, nerede?", diger: "Çıkışın nedeni" },
    notYerTutucu: { duzeltme: "Örn. açılış sayımında unutulan koli", kayip: "Örn. depoda 2 koli bulunamadı", diger: "Kısaca yazın", genel: "Kısaca yazın" },
    formHatasi: (h) => {
      switch (h) {
        case "kaynak_sec":
          return "Ürünün nereden geldiğini seçin";
        case "neden_sec":
          return "Çıkışın nedenini seçin";
        case "ithalat_no":
          return "İthalat beyanının numarasını yazın";
        case "fatura_no":
          return "Tedarikçi faturasının numarasını yazın";
        case "tedarikci":
          return "Tedarikçinin adını yazın";
        case "duzeltme_notu":
          return "Düzeltmenin nedenini nota yazın";
        case "kayip_notu":
          return "Kaybın ne olduğunu nota yazın";
        case "diger_notu":
          return "Çıkışın nedenini nota yazın";
        case "sube_kapali":
          return "Kapalı şubede belge açılmaz";
        case "yetki_yok":
          return "Bu belgeyi yalnız yönetici, müdür ve personel açar";
        case "numune_kasa":
          return "Kasa numuneyi henüz tanımıyor: kasa güncellenince seçilebilir";
        case "genel":
          return "Belge açılamadı. Yeniden deneyin.";
      }
    },
    ayniBelgeNo: (no, belgeler) => `${no} numarasıyla bu mağazada başka mal kabul var: ${belgeler}`,
    ayniBelgeNoAciklama: "Aynı faturanın iki kez girilmediğinden emin olun. Kolileri ayrı gelen fatura için yine de açabilirsiniz.",
    yineDeAc: "Yine de aç",
    listeyeBakin: "Yeniden denemeden önce listeye bakın: belge açılmış olabilir",
    vazgec: "Vazgeç",
    belgeNoSatiri: (no) => `Belge no: ${no}`,
    tedarikciSatiri: (ad) => `Tedarikçi: ${ad}`,
    notSatiri: (not) => `Not: ${not}`,
    acan: (ad) => `Açan: ${ad}`,
    acildi: "Açıldı",
    tamamlayan: (ad) => `Tamamlayan: ${ad}`,
    tamamlandi: "Tamamlandı",
    uygulandi: "Kasa uyguladı",
    urunAdet: (u, a) => `${tr(u)} ürün, ${tr(a)} adet`,
    okutmaYok: "Henüz okutma yok",
    bilinmeyenVar: (n, a) => `${tr(n)} bilinmeyen barkod (${tr(a)} adet)`,
    urunler: "Ürünler",
    urun: "Ürün",
    nitelik: "Nitelik",
    adet: "Adet",
    bilinmeyenler: "Bilinmeyen barkodlar",
    bilinmeyenAciklama: "Katalogda olmayan barkodlar stoğa giremez. Belge açıkken ürünü kataloğa ekleyin ya da barkodunu tanıtın: okutma kendiliğinden eşleşir, yeniden okutmak gerekmez. Kapanmış belge değişmez.",
    okutma: (n) => `${tr(n)} okutma`,
    uygulanmayanlar: "Kasanın uygulamadığı satırlar",
    dahaFazla: (n) => `ve ${tr(n)} ürün daha`,
    uygulanmadi: { urun_yok: "Kasada karşılığı yok", hizmet: "Hizmet ürünü: stoğu tutulmaz", ortak_kod: "Kasada başka bir ürünle aynı" },
    durumBaslik: "Durum",
    tamamla: "Tamamla",
    tamamlaniyor: "Tamamlanıyor…",
    ozet: (u, a) => `${tr(u)} ürün, toplam ${tr(a)} adet`,
    engelBaslik: "Tamamlanamaz",
    arsivde: "Arşivde: Tamamla'yı durdurur",
    engelBarkod: (n) => `${tr(n)} barkod katalogda yok: ürünü kataloğa ekleyin ya da barkodunu tanıtın, okutması kendiliğinden eşleşir; yanlış okutulduysa “Barkodu düzelt” ile doğru ürüne geçirin; ürün adetle satılmıyorsa (metre, kilo) geri alın`,
    engel: (e) => {
      switch (e.kod) {
        case "bilinmeyen":
          return `${tr(e.sayi)} okutma katalogda olmayan barkodla: ürünü kataloğa ekleyin ya da barkodunu tanıtın, okutma kendiliğinden eşleşir; yanlış okutulduysa “Barkodu düzelt” ile doğru ürüne geçirin; ürün adetle satılmıyorsa (metre, kilo) geri alın`;
        case "bos":
          return "Henüz okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin";
        case "cok_satir":
          return "Belge 12.000 ürünü aşıyor: iki belgeye bölün";
        case "arsiv":
          return `Arşivdeki ürün var (${e.ad}): ürünü arşivden geri alın ya da okutmayı geri alın`;
        case "kesirli":
          return `Adetle sayılmayan ürün var (${e.ad}): okutmasını geri alın`;
      }
    },
    yetkiliTamamlar: "Stok çıkışını yönetici ya da müdür tamamlar",
    onayBekliyorNotu: "Okutmalar yetkilinin onayını bekliyor",
    kasaUyarisi: "Belge yine de kaydedildi.",
    gecKalanNotu: "Tamamlarsanız henüz gönderilmemiş okutmalar bu belgeye yazılmaz: önce okutanların bitirmesini bekleyin.",
    gecKalanOnay: "Gönderilmemiş okutmaların yazılmayacağını biliyorum",
    gecKalanOnayBekliyor: "Tamamlamak için gönderilmemiş okutmaların yazılmayacağını onaylayın",
    egitimNotu: "Kasa deneme kipindeydi: deneme bitince bu belgenin etkisi silinir. Gerçek stok için kasa gerçek kullanıma geçince yeni belgeyle kaydedin.",
    yerSoru: { mal_kabul: "Giriş yeri", cikis: "Çıkış yeri", nereden: "Nereden", nereye: "Nereye" },
    magaza: "Mağaza",
    kaynakHedef: (k, h) => `${k} → ${h}`,
    depoYok: "Önce Depolar'dan bir depo açın",
    depolaraGit: "Depolar'a git",
    kaynakUyarisi: (n, an, bekleyen) =>
      `Kaynakta bilinen adetten fazlası aktarılıyor (${tr(n)} ürün). Kasanın ${an} tarihli bildirimine${bekleyen ? " ve henüz uygulamadığı belgelere" : ""} göre; transfer yine de tamamlanabilir`,
    kaynakUrunleri: (n) => `${tr(n)} ürünü göster`,
    kaynakUyarisiSatiri: (a, b) => `aktarılan ${tr(a)} · bilinen ${tr(b)}`,
    transferUygulandi: "Kasa uyguladı: geri çekilemez. Malı geri taşımak için ters yönde yeni bir transfer açın",
    rafNotlari: {
      dugme: (n) => `Raf notlarını da taşı (${tr(n)} ürün)`,
      baslik: "Raf notlarını da taşı",
      ipucu: "Yalnız mal yerinden oynamadıysa kullanın. Stok değişmez",
      kaynaktaStok: "Çıktığı yerde hâlâ stok var",
      tasi: "Taşı",
      tasindi: (n) => `${tr(n)} ürünün raf notu taşındı`,
    },
    sayildi: {
      cumle: (n, yer, sayimlar, yon) =>
        `Belgedeki ${tr(n)} ürün, belge açıldıktan sonra sayıldı (${yer}: ${sayimlar}). ${yon === "giris" ? "Mal sayılırken oradaydıysa tamamlayınca stoğa iki kez girer" : "Mal sayılmadan önce oradan alındıysa tamamlayınca stoktan iki kez düşer"}.`,
      oneri: "Öyleyse tamamladıktan sonra bu ürünleri orada yeniden sayın. Değilse tamamlayabilirsiniz.",
      urunler: (n) => `${tr(n)} ürünü göster`,
    },
    kaynagaBak: "Tamamlamadan önce kaynağı kontrol edin: okuttuklarınız gerçekten aldığınız yerden mi, adetleri doğru mu? Doğruysa transferi tamamlayabilirsiniz",
    hata: (h, tur) => {
      const ad = FIS_TURU_ADI.tr[tur];
      switch (h.kod) {
        case "belge_degisti":
          return "Belge değişti, yeniden yükleyin";
        case "bilinmeyen":
          return `${tr(h.sayi)} okutma katalogda olmayan barkodla: ürünü kataloğa ekleyin ya da barkodunu tanıtın, okutma kendiliğinden eşleşir; yanlış okutulduysa “Barkodu düzelt” ile doğru ürüne geçirin; ürün adetle satılmıyorsa (metre, kilo) geri alın`;
        case "arsiv":
          return `Arşivdeki ürün var (${h.ad}): ürünü arşivden geri alın ya da okutmayı geri alın`;
        case "bos":
        case "okutma_yok":
          return "Henüz okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin";
        case "bolum_yanitsiz":
          return "Hangi bölümden aldığınızı söylemediğiniz ürün var: bölümünü seçin, bilmiyorsanız Bilmiyorum'a dokunun";
        case "cok_satir":
          return "Belge 12.000 ürünü aşıyor: iki belgeye bölün";
        case "kesirli":
          return `Adetle sayılmayan ürün var (${h.ad}): okutmasını geri alın`;
        case "kasaya_sigmaz":
          return "Belge kasaya tek parça gidemeyecek kadar büyük: iki belgeye bölün";
        case "zaten_tamamlandi":
        case "zaten_onaylandi":
        case "zaten_bitti":
          return `${ad} zaten tamamlandı`;
        case "tamamlanmadi":
        case "kasada_hesaplaniyor":
          return `${ad} henüz tamamlanmadı: geri çekmek yerine iptal edin`;
        case "uygulandi":
          return tur === "transfer" ? FIS_METINLERI.tr.transferUygulandi : "Kasa uyguladı: geri çekilemez, düzeltmeyi yeni belgeyle yapın";
        case "iptal_edilmis":
          return `${ad} iptal edilmiş`;
        case "geri_cekilmis":
          return `${ad} geri çekilmiş`;
        case "neden_kisa":
          return "Nedenini yazın (en az 3 karakter)";
        case "neden_uzun":
          return "Neden en çok 300 karakter";
        case "yetki_yok":
          return "Bu işlemi yalnız yönetici ve müdür yapar";
        case "belge_yok":
          return FIS_METINLERI.tr.tur[tur].belgeYok;
        case "sube_kapali":
          return "Kapalı şubede belge değişmez";
        case "karar_yok":
        case "sifirla_olmaz":
        case "bakilmadi":
        case "belge_yaniti":
        case "belge_kasada":
        case "hareket_degisti":
        case "acilis_olmaz":
        case "acilis_duze_dondu":
        case "genel":
          return ("metin" in h && h.metin) || "İşlem tamamlanamadı. Yeniden deneyin.";
      }
    },
  },
  en: {
    tur: {
      mal_kabul: {
        baslik: "Goods receipt",
        listeAciklama: "Scan incoming stock with a phone or a handheld scanner. Once completed it goes to the till and into stock.",
        belgeAdi: (id) => `Receipt #${id}`,
        yeni: "New goods receipt",
        ac: "Start receipt",
        aciliyor: "Starting…",
        bos: "No goods receipts yet",
        bosAciklama: "Record stock that arrives on an import declaration, a supplier invoice or as a correction by scanning it.",
        belgeYok: "Goods receipt not found",
        tumuSecili: "Goods receipts are done one store at a time: choose the store at the top.",
        kafeSubesi: "This branch isn't a store: goods receipts are only for store branches.",
        tamamlaBaslik: "Complete this goods receipt?",
        tamamlaAciklama: "A completed goods receipt goes to the till. A manager can withdraw it until the till applies it.",
        tamamlaOnay: "Complete receipt",
        iptal: "Cancel receipt",
        iptalBaslik: "Cancel this goods receipt?",
        iptalAciklama: "Stock doesn't change and the scans stay on record. A cancellation can't be undone.",
        geriCekBaslik: "Withdraw this goods receipt?",
        geriCekAciklama: "If the till hasn't applied it yet, stock doesn't change. If the till applied it before the withdrawal, it stays applied.",
        hazirNedenler: { iptal: ["Opened by mistake", "Goods didn't arrive", "Will rescan"], geriCek: ["Wrong quantity", "Wrong document", "Will rescan"] },
        telefondaAc: "Open receipt",
        belgeKapali: "The goods receipt is closed (completed or cancelled): the scan wasn't added",
        okutma: {
          okutmayaKapali: "This goods receipt is closed: new scans aren't recorded.",
          bosOkutma: "Start scanning the delivery: each scan adds one unit.",
          bilinmeyenAciklama: "Not in the catalogue: blocks Complete",
          sayildi: (ad) => `${ad} added`,
          sayilanlar: "Scanned products",
          kesirli: (ad) => `${ad} isn't counted in units (metres or kilos), so it can't be scanned into a receipt.`,
          telefondaAc: "Open receipt",
        },
      },
      cikis: {
        baslik: "Stock removal",
        listeAciklama: "Scan stock that is damaged, lost, returned to the supplier or used in the store. It goes to the till once a manager completes it.",
        belgeAdi: (id) => `Removal #${id}`,
        yeni: "New stock removal",
        ac: "Start removal",
        aciliyor: "Starting…",
        bos: "No stock removals yet",
        bosAciklama: "Scan stock that leaves the store other than through a sale, with the reason.",
        belgeYok: "Stock removal not found",
        tumuSecili: "Stock removals are done one store at a time: choose the store at the top.",
        kafeSubesi: "This branch isn't a store: stock removals are only for store branches.",
        tamamlaBaslik: "Complete this stock removal?",
        tamamlaAciklama: "A completed stock removal goes to the till. A manager can withdraw it until the till applies it.",
        tamamlaOnay: "Complete removal",
        iptal: "Cancel removal",
        iptalBaslik: "Cancel this stock removal?",
        iptalAciklama: "Stock doesn't change and the scans stay on record. A cancellation can't be undone.",
        geriCekBaslik: "Withdraw this stock removal?",
        geriCekAciklama: "If the till hasn't applied it yet, stock doesn't change. If the till applied it before the withdrawal, it stays applied.",
        hazirNedenler: { iptal: ["Opened by mistake", "Item was found", "Will rescan"], geriCek: ["Wrong quantity", "Item was found", "Wrong reason"] },
        telefondaAc: "Open removal",
        belgeKapali: "The stock removal is closed (completed or cancelled): the scan wasn't added",
        okutma: {
          okutmayaKapali: "This stock removal is closed: new scans aren't recorded.",
          bosOkutma: "Start scanning the items going out: each scan adds one unit.",
          bilinmeyenAciklama: "Not in the catalogue: blocks Complete",
          sayildi: (ad) => `${ad} added`,
          sayilanlar: "Scanned products",
          kesirli: (ad) => `${ad} isn't counted in units (metres or kilos), so it can't be scanned into a removal.`,
          telefondaAc: "Open removal",
        },
      },
      transfer: {
        baslik: "Stock transfer",
        listeAciklama: "Move stock between the shop floor and stockrooms by scanning it. Once completed it goes to the till; total stock doesn't change.",
        belgeAdi: (id) => `Transfer #${id}`,
        yeni: "Start transfer",
        ac: "Start transfer",
        aciliyor: "Starting…",
        bos: "No stock transfers yet",
        bosAciklama: "Choose From and To, then scan the stock you move.",
        belgeYok: "Stock transfer not found",
        tumuSecili: "Stock transfers are done one store at a time: choose the store at the top.",
        kafeSubesi: "This branch isn't a store: stock transfers are only for store branches.",
        tamamlaBaslik: "Complete this transfer?",
        tamamlaAciklama: "A completed transfer goes to the till. A manager can withdraw it until the till applies it.",
        tamamlaOnay: "Complete transfer",
        iptal: "Cancel transfer",
        iptalBaslik: "Cancel this stock transfer?",
        iptalAciklama: "Stock doesn't change and the scans stay on record. A cancellation can't be undone.",
        geriCekBaslik: "Withdraw this stock transfer?",
        geriCekAciklama: "If the till hasn't applied it yet, stock doesn't change. If the till applied it before the withdrawal, it stays applied: move the stock back with a new transfer in the opposite direction.",
        hazirNedenler: { iptal: ["Opened by mistake", "Stock wasn't moved", "Will rescan"], geriCek: ["Wrong quantity", "Wrong location", "Will rescan"] },
        telefondaAc: "Open transfer",
        belgeKapali: "The stock transfer is closed (completed or cancelled): the scan wasn't added",
        okutma: {
          okutmayaKapali: "This stock transfer is closed: new scans aren't recorded.",
          bosOkutma: "Start scanning the stock you move: each scan adds one unit.",
          bilinmeyenAciklama: "Not in the catalogue: blocks Complete",
          sayildi: (ad) => `${ad} added`,
          sayilanlar: "Scanned products",
          kesirli: (ad) => `${ad} isn't counted in units (metres or kilos), so it can't be scanned into a transfer.`,
          telefondaAc: "Open transfer",
        },
      },
    },
    durum: {
      okutuluyor: "Scanning",
      onay_bekliyor: "Awaiting approval",
      hazirlaniyor: "Being prepared",
      kasaya_gidiyor: "Going to the till",
      uygulandi: "Applied",
      uygulandi_egitim: "Applied in training",
      iptal: "Cancelled",
      geri_cekildi: "Withdrawn",
    },
    durumMetni: {
      okutuluyor: "Scanning: press Complete when you're done",
      onay_bekliyor: "Prepared by staff: check it and complete it",
      hazirlaniyor: "Tell a manager when you've finished scanning: a manager completes stock removals",
      kasaya_gidiyor: "Completed and on its way to the till",
      uygulandi: "The till applied it: stock is updated",
      uygulandi_egitim: "The till applied it in training mode: real stock didn't change",
      iptal: "Cancelled: stock didn't change",
      geri_cekildi: "Withdrawn: stock didn't change",
    },
    kaynak: { ithalat: "Import", tedarikci: "Supplier", duzeltme: "Correction" },
    kaynakAciklama: {
      ithalat: "Stock cleared through customs, with the declaration number",
      tedarikci: "Stock from a local supplier, with the invoice number",
      duzeltme: "Stock without a document: write the reason in the note",
    },
    neden: { hasar: "Damaged", kayip: "Lost", tedarikciye_iade: "Returned to supplier", ic_kullanim: "Store use", numune: "Sample", diger: "Other" },
    nedenAciklama: {
      hasar: "Broken, stained or otherwise unsellable",
      kayip: "Can't be found: write what is missing in the note",
      tedarikciye_iade: "Sent back to the supplier",
      ic_kullanim: "Used in the store or on display",
      numune: "Given to a customer or business partner as a sample",
      diger: "Another reason: write it in the note",
    },
    numuneKasaEski: "The till doesn't support samples yet: once the till is updated you can choose Sample and the till takes this removal",
    numuneFormNotu: "Sample can be chosen once the till is updated",
    kaynakSoru: "Where did the stock come from?",
    nedenSoru: "Why is the stock going out?",
    belgeNo: { ithalat: "Declaration number", tedarikci: "Invoice number" },
    belgeNoYerTutucu: {
      TR: { ithalat: "e.g. 26341300IM000123", tedarikci: "e.g. ABC2026000000042" },
      KE: { ithalat: "e.g. 24KE0001234", tedarikci: "e.g. INV-0042" },
    },
    tedarikci: "Supplier",
    tedarikciIstegeBagli: "Supplier (optional)",
    tedarikciYerTutucu: "Supplier name",
    not: "Note",
    notIstegeBagli: "Note (optional)",
    notZorunlu: { duzeltme: "Reason for the correction", kayip: "What is missing, and where?", diger: "Reason for the removal" },
    notYerTutucu: { duzeltme: "e.g. box missed in the opening count", kayip: "e.g. 2 boxes missing from the stockroom", diger: "Briefly describe", genel: "Briefly describe" },
    formHatasi: (h) => {
      switch (h) {
        case "kaynak_sec":
          return "Choose where the stock came from";
        case "neden_sec":
          return "Choose why the stock is going out";
        case "ithalat_no":
          return "Enter the import declaration number";
        case "fatura_no":
          return "Enter the supplier invoice number";
        case "tedarikci":
          return "Enter the supplier's name";
        case "duzeltme_notu":
          return "Write the reason for the correction in the note";
        case "kayip_notu":
          return "Write what is missing in the note";
        case "diger_notu":
          return "Write the reason for the removal in the note";
        case "sube_kapali":
          return "Documents can't be started in a closed branch";
        case "yetki_yok":
          return "Only admins, managers and staff can start this";
        case "numune_kasa":
          return "The till doesn't support samples yet: update the till to choose it";
        case "genel":
          return "Couldn't start it. Try again.";
      }
    },
    ayniBelgeNo: (no, belgeler) => `This store already has a goods receipt with number ${no}: ${belgeler}`,
    ayniBelgeNoAciklama: "Make sure the same invoice isn't entered twice. If the boxes of one invoice arrived separately, you can still start it.",
    yineDeAc: "Start anyway",
    listeyeBakin: "Check the list before you try again: the document may already be there",
    vazgec: "Cancel",
    belgeNoSatiri: (no) => `Document no: ${no}`,
    tedarikciSatiri: (ad) => `Supplier: ${ad}`,
    notSatiri: (not) => `Note: ${not}`,
    acan: (ad) => `Opened by ${ad}`,
    acildi: "Opened",
    tamamlayan: (ad) => `Completed by ${ad}`,
    tamamlandi: "Completed",
    uygulandi: "Applied by the till",
    urunAdet: (u, a) => `${cogul(u, "product", "products")}, ${cogul(a, "unit", "units")}`,
    okutmaYok: "No scans yet",
    bilinmeyenVar: (n, a) => `${cogul(n, "unknown barcode", "unknown barcodes")} (${cogul(a, "unit", "units")})`,
    urunler: "Products",
    urun: "Product",
    nitelik: "Details",
    adet: "Qty",
    bilinmeyenler: "Unknown barcodes",
    bilinmeyenAciklama: "Barcodes that aren't in the catalogue can't go into stock. While the document is open, add the product to the catalogue or give it this barcode: the scan is matched automatically, no need to scan again. A closed document doesn't change.",
    okutma: (n) => cogul(n, "scan", "scans"),
    uygulanmayanlar: "Lines the till didn't apply",
    dahaFazla: (n) => `and ${cogul(n, "more product", "more products")}`,
    uygulanmadi: { urun_yok: "Not on the till", hizmet: "Service item: no stock kept", ortak_kod: "Same as another product on the till" },
    durumBaslik: "Status",
    tamamla: "Complete",
    tamamlaniyor: "Completing…",
    ozet: (u, a) => `${cogul(u, "product", "products")}, ${cogul(a, "unit", "units")} in total`,
    engelBaslik: "Can't be completed",
    arsivde: "Archived: blocks Complete",
    engelBarkod: (n) => `${cogul(n, "barcode isn't", "barcodes aren't")} in the catalogue: add the product or give it the barcode and its scans are matched automatically; if the wrong barcode was scanned, use “Correct barcode” to move them to the right product; undo them if the product isn't sold by the piece (metre, kilo)`,
    engel: (e) => {
      switch (e.kod) {
        case "bilinmeyen":
          return `${cogul(e.sayi, "scan has", "scans have")} a barcode that isn't in the catalogue: add the product or give it this barcode and the scan is matched automatically; if the wrong barcode was scanned, use “Correct barcode” to move it to the right product; undo it if the product isn't sold by the piece (metre, kilo)`;
        case "bos":
          return "Nothing has been scanned yet: scan first, or cancel the document";
        case "cok_satir":
          return "The document has more than 12,000 products: split it in two";
        case "arsiv":
          return `An archived product is included (${e.ad}): restore it from the archive or undo the scan`;
        case "kesirli":
          return `A product isn't counted in units (${e.ad}): undo its scan`;
      }
    },
    yetkiliTamamlar: "An admin or manager completes stock removals",
    onayBekliyorNotu: "The scans are waiting for a manager's approval",
    kasaUyarisi: "The document was saved anyway.",
    gecKalanNotu: "If you complete now, scans that haven't been sent yet won't be added to this document: wait for everyone to finish first.",
    gecKalanOnay: "I understand unsent scans won't be added",
    gecKalanOnayBekliyor: "To complete, confirm that unsent scans won't be added",
    egitimNotu: "The till was in training mode: this document's effect is cleared when training ends. Record it again with a new document once the till is in real use.",
    yerSoru: { mal_kabul: "Receive into", cikis: "Take from", nereden: "From", nereye: "To" },
    magaza: "Shop floor",
    kaynakHedef: (k, h) => `${k} → ${h}`,
    depoYok: "Open a stockroom in Stockrooms first",
    depolaraGit: "Go to Stockrooms",
    kaynakUyarisi: (n, an, bekleyen) =>
      `More than the last known quantity at the source is being moved (${cogul(n, "product", "products")}). Based on the till's report from ${an}${bekleyen ? " and the documents it hasn't applied yet" : ""}; you can still complete the transfer`,
    kaynakUrunleri: (n) => `Show ${cogul(n, "product", "products")}`,
    kaynakUyarisiSatiri: (a, b) => `moving ${en(a)} · known ${en(b)}`,
    transferUygulandi: "The till applied it: it can't be withdrawn. To move the stock back, start a new transfer in the opposite direction",
    rafNotlari: {
      dugme: (n) => `Move the shelf notes too (${cogul(n, "product", "products")})`,
      baslik: "Move the shelf notes too",
      ipucu: "Use this only if the goods stayed where they were. Stock doesn't change",
      kaynaktaStok: "Still in stock at the source",
      tasi: "Move",
      tasindi: (n) => `Shelf notes moved for ${cogul(n, "product", "products")}`,
    },
    sayildi: {
      cumle: (n, yer, sayimlar, yon) =>
        `${cogul(n, "product", "products")} on this document ${n === 1 ? "was" : "were"} counted after it was opened (${yer}: ${sayimlar}). ${yon === "giris" ? "If the goods were already there when they were counted, completing adds them to stock twice" : "If the goods had already been taken from there before the count, completing takes them off stock twice"}.`,
      oneri: "If so, count these products there again after you complete. If not, you can complete.",
      urunler: (n) => `Show ${cogul(n, "product", "products")}`,
    },
    kaynagaBak: "Check the source before you complete: did the items you scanned really come from there, and are the quantities right? If so, you can complete the transfer",
    hata: (h, tur) => {
      const ad = FIS_TURU_ADI.en[tur];
      switch (h.kod) {
        case "belge_degisti":
          return "The document has changed: reload the page";
        case "bilinmeyen":
          return `${cogul(h.sayi, "scan has", "scans have")} a barcode that isn't in the catalogue: add the product or give it this barcode and the scan is matched automatically; if the wrong barcode was scanned, use “Correct barcode” to move it to the right product; undo it if the product isn't sold by the piece (metre, kilo)`;
        case "arsiv":
          return `An archived product is included (${h.ad}): restore it from the archive or undo the scan`;
        case "bos":
        case "okutma_yok":
          return "Nothing has been scanned yet: scan first, or cancel the document";
        case "bolum_yanitsiz":
          return "You haven't said which section some products came from: choose the section, or tap I don't know";
        case "cok_satir":
          return "The document has more than 12,000 products: split it in two";
        case "kesirli":
          return `A product isn't counted in units (${h.ad}): undo its scan`;
        case "kasaya_sigmaz":
          return "The document is too large to send to the till in one piece: split it in two";
        case "zaten_tamamlandi":
        case "zaten_onaylandi":
        case "zaten_bitti":
          return `${ad} is already completed`;
        case "tamamlanmadi":
        case "kasada_hesaplaniyor":
          return `${ad} isn't completed yet: cancel it instead of withdrawing`;
        case "uygulandi":
          return tur === "transfer" ? FIS_METINLERI.en.transferUygulandi : "The till already applied it: it can't be withdrawn. Correct it with a new document";
        case "iptal_edilmis":
          return `${ad} was cancelled`;
        case "geri_cekilmis":
          return `${ad} was withdrawn`;
        case "neden_kisa":
          return "Write a reason (at least 3 characters)";
        case "neden_uzun":
          return "The reason can be at most 300 characters";
        case "yetki_yok":
          return "Only admins and managers can do this";
        case "belge_yok":
          return FIS_METINLERI.en.tur[tur].belgeYok;
        case "sube_kapali":
          return "Documents can't be changed in a closed branch";
        case "karar_yok":
        case "sifirla_olmaz":
        case "bakilmadi":
        case "belge_yaniti":
        case "belge_kasada":
        case "hareket_degisti":
        case "acilis_olmaz":
        case "acilis_duze_dondu":
          return "Couldn't complete this. Reload and try again.";
        case "genel":
          return magazaIngilizcesi(h.metin) ?? "Couldn't complete this. Reload and try again.";
      }
    },
  },
});

/** Dilin metinleri; tanınmayan dil Türkçe */
export function fisMetinleri(dil: string | null | undefined): FisMetinleri {
  return dil === "en" ? FIS_METINLERI.en : FIS_METINLERI.tr;
}

/**
 * Sayımın durum sözü (liste, sayımın sayfası, dosya sayfası): denemede uygulanan sayım öbür belgelerin sözüyle, yalnız
 * yetkiliye (eğitim kör sayımda sayana söylenmez). Deneme bitip gerçek olunca `egitim` kalkar, "Uygulandı" yazar
 */
export function sayimDurumSozu(dil: string | null | undefined, durum: BelgeDurumu, o: { yetkili: boolean; egitim: boolean | null | undefined }): { metin: string; egitimde: boolean } {
  const egitimde = o.yetkili && durum === "uygulandi" && o.egitim === true;
  return { metin: egitimde ? fisMetinleri(dil).durum.uygulandi_egitim : sayimMetinleri(dil).durum[durum], egitimde };
}

/**
 * Fiş sayfalarının sekme başlığı, seçili şubenin dilinde: listenin adı, yeni belge ya da belgenin adı. Şube yoksa ("Tümü") ya
 * da dili Türkçeyse Türkçe
 */
export function fisSayfaBasligi(sube: { locale?: string | null } | null | undefined, tur: FisTuru, sayfa: "liste" | "yeni" | string): string {
  const m = fisMetinleri(sube?.locale === "en" ? "en" : "tr").tur[tur];
  if (sayfa === "liste") return m.baslik;
  if (sayfa === "yeni") return m.yeni;
  return /^\d{1,10}$/.test(sayfa) ? m.belgeAdi(Number(sayfa)) : m.baslik;
}

/**
 * Telefondan gönderilip yazılmayan okutmanın nedeni, belgenin türüne göre: kapanmış mal kabul ve çıkışta "mal kabul kapandı"
 * (sayımın cümlesi "sayım kapandı" der); öbür kodlar sayımınkiyle aynı
 */
export function kuyrukRedMetni(kod: string | null | undefined, dil: string | null | undefined, tur: "sayim" | FisTuru | null | undefined): string {
  if (kod === "belge_kapali" && fisTuruMu(tur)) return fisMetinleri(dil).tur[tur].belgeKapali;
  return redMetni(kod, dil);
}
