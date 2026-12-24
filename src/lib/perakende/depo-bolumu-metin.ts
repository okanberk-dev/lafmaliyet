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
  BOLUM_AD_BOS,
  BOLUM_AD_UZUN,
  BOLUM_AD_VAR,
  BOLUM_ARSIVDE,
  BOLUM_COK,
  BOLUM_DOLU,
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
  "ad_ayrilmis",
  "ad_bos",
  "ad_uzun",
  "yazdirilamaz",
  "cok",
  "dolu",
  "acik_belge",
  "yetki_yok",
] as const;
export type DepoBolumuHataKodu = (typeof DEPO_BOLUMU_HATA_KODLARI)[number];

const KOD_BY_METIN: ReadonlyMap<string, DepoBolumuHataKodu> = new Map<string, DepoBolumuHataKodu>([
  [BOLUM_YOK, "yok"],
  [BOLUM_ARSIVDE, "arsivde"],
  [BOLUM_AD_VAR, "ad_var"],
  [BOLUM_AD_AYRILMIS, "ad_ayrilmis"],
  [BOLUM_AD_BOS, "ad_bos"],
  [BOLUM_AD_UZUN, "ad_uzun"],
  [BOLUM_YAZDIRILAMAZ, "yazdirilamaz"],
  [BOLUM_COK, "cok"],
  [BOLUM_DOLU, "dolu"],
  [BOLUM_ACIK_BELGE, "acik_belge"],
  [BOLUM_YETKI_YOK, "yetki_yok"],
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
    atla: string;
    kapat: string;
    genelHata: string;
  };
}

export const depoBolumuMetinleri = katalog<DepoBolumuMetinleri>("depo bölümü", {
  tr: {
    hata: {
      yok: BOLUM_YOK,
      arsivde: BOLUM_ARSIVDE,
      ad_var: BOLUM_AD_VAR,
      ad_ayrilmis: BOLUM_AD_AYRILMIS,
      ad_bos: BOLUM_AD_BOS,
      ad_uzun: BOLUM_AD_UZUN,
      yazdirilamaz: BOLUM_YAZDIRILAMAZ,
      cok: BOLUM_COK,
      dolu: BOLUM_DOLU,
      acik_belge: BOLUM_ACIK_BELGE,
      yetki_yok: BOLUM_YETKI_YOK,
    },
    baslik: "Bölümler",
    aciklama: "Depodaki raf, dolap gibi yerler. Stok bölümlere ayrılır, deponun toplamı değişmez",
    ekle: "Bölüm ekle",
    ad: "Bölüm adı",
    adYerTutucu: "Örn. Raf A1",
    bos: "Henüz bölüm yok",
    ilkAdimlar: "Yeni gelen malı mal kabulde bölümüne okutun. Depoda duran malı yerleştirmek için depoyu bölüm bölüm sayın",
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
    yenidenDene: "Yeniden dene",
    listedenCikar: (ad) => (ad ? `${ad} adını listeden çıkar` : "Listeden çıkar"),
    urunAdet: (urun, adet) => `${tr(urun)} ürün, ${tr(adet)} adet`,
    bolumsuz: "Bölümsüz",
    bolum: "Bölüm",
    tumu: "Tümü",
    eksi: "Bölümlerin toplamı depodan fazla: depoyu sayın",
    dagilimYok: "Kasa depo dağılımını henüz bildirmedi",
    deneme: "Deneme stoğu bölümlere ayrılmaz",
    secici: {
      sec: "Bölüm seç",
      sonlar: "Son kullanılanlar",
      hepsi: "Bütün bölümler",
      kapat: "Kapat",
      varsayilan: "Bölüm (isteğe bağlı)",
      varsayilanIpucu: "Okutmalar bu bölümle başlar, okuturken değiştirebilirsiniz",
      ara: "Bölüm ara",
      bulunamadi: "Bu adla bölüm yok",
    },
    sayim: {
      uyari: "Bir bölümde saydığınız ürün, okutmadığınız bölümlerde sıfır sayılır",
      okutulmayan: (adlar) => `Hiç okutulmayan bölümler: ${adlar}`,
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
      atla: "Bilmiyorsanız geçebilirsiniz",
      kapat: "Kapat",
      genelHata: "Bölüm değiştirilemedi. Yeniden deneyin",
    },
  },
  en: {
    hata: {
      yok: magazaHata.en.depoBolumu.yok,
      arsivde: magazaHata.en.depoBolumu.arsivde,
      ad_var: magazaHata.en.depoBolumu.adVar,
      ad_ayrilmis: magazaHata.en.depoBolumu.adAyrilmis,
      ad_bos: magazaHata.en.depoBolumu.adBos,
      ad_uzun: magazaHata.en.depoBolumu.adUzun(40),
      yazdirilamaz: magazaHata.en.depoBolumu.yazdirilamaz,
      cok: magazaHata.en.depoBolumu.cok(200),
      dolu: magazaHata.en.depoBolumu.dolu,
      acik_belge: magazaHata.en.depoBolumu.acikBelge,
      yetki_yok: magazaHata.en.depoBolumu.yetkiYok,
    },
    baslik: "Sections",
    aciklama: "Shelves, racks and other places in the stockroom. Stock is split over them; the stockroom total doesn't change",
    ekle: "Add section",
    ad: "Section name",
    adYerTutucu: "e.g. Shelf A1",
    bos: "No sections yet",
    ilkAdimlar: "Scan new goods into their section when you receive them. To place stock already here, count this stockroom section by section",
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
    yenidenDene: "Try again",
    listedenCikar: (ad) => (ad ? `Remove ${ad} from the list` : "Remove from the list"),
    urunAdet: (urun, adet) => `${urunler(urun)}, ${adetler(adet)}`,
    bolumsuz: "No section",
    bolum: "Section",
    tumu: "All sections",
    eksi: "The sections add up to more than the stockroom: count the stockroom",
    dagilimYok: "The till hasn't reported stock per stockroom yet",
    deneme: "Trial stock isn't split into sections",
    secici: {
      sec: "Choose a section",
      sonlar: "Last used",
      hepsi: "All sections",
      kapat: "Close",
      varsayilan: "Section (optional)",
      varsayilanIpucu: "Scans start in this section; you can change it while scanning",
      ara: "Search sections",
      bulunamadi: "No section with this name",
    },
    sayim: {
      uyari: "A product counted in one section is set to zero in the sections where you didn't scan it",
      okutulmayan: (adlar) => `Sections nobody scanned: ${adlar}`,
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
      atla: "You can skip this if you don't know",
      kapat: "Close",
      genelHata: "Couldn't change the section. Try again",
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
