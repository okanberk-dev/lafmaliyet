/**
 * Mağazanın Yardım'ı (docs/MAGAZA-STOK.md › Mağazanın Yardım'ı): `/panel/yardim` ve `/panel/yardim/personel` seçili ya da
 * okuyanın şubesi mağaza (perakende) iken kafenin soruları yerine bunları gösterir, şubenin dilinde (Türkçe, İngilizce).
 * Kafe şubesinde ve "Tümü"de bu dosya hiç kullanılmaz.
 *
 * Saf: veritabanına, Next'e ve React'e bağlı değil. Hangi sorunun kime, hangi ekran ve özellik açıkken çıktığı tek yerde
 * (`YARDIM_GRUPLARI`, `YARDIM_ADIMLARI`), metin iki dilde aynı anahtarlarla: dilin biri eksik kalırsa tip denetimi durur.
 *
 * Metin yazımı: `**Düğme**` ekrandaki ad (tests/yardim-magaza.test.ts adın ekranın kendi metninde ya da kasada geçtiğini
 * denetler: ekranın adı değişince buradaki de değişir). Yazısı görünmeyen düğme simgesiyle söylenir: "klavye simgesine
 * (**Klavyeyle yaz**) dokunun". `{yol:/panel/...}` okuyanın kendi menüsündeki yol. Personelin
 * gördüğü cevapta maliyet, beklenen miktar ve sayım farkı anlatılmaz.
 */

import { DAY_TURN_HOUR } from "../cash-report";
import { ANSWER_GRACE_MIN, STAFF_HISTORY_DAYS } from "../checklists";
import type { SubeDili, Ulke } from "../sube-tipi";
import { ICE_AKTARMA_EN_COK, ICE_DOSYA_EN_COK, ICE_GERI_ALMA_GUN } from "./ice-aktarma-dosya";
import { NITELIK_EN_COK } from "./katalog";
import {
  MAGAZA_BOLUMLER_ARASI_YOLU,
  MAGAZA_BOLUMLER_YOLU,
  MAGAZA_DEPO_TRANSFERI_YOLU,
  MAGAZA_DEPOLAR_YOLU,
  MAGAZA_ICE_AKTAR_YOLU,
  MAGAZA_MAL_KABUL_YOLU,
  MAGAZA_SAYIM_YOLU,
  MAGAZA_STOK_CIKISI_YOLU,
  MAGAZA_STOK_YOLU,
  MAGAZA_URUN_BUL_YOLU,
  MAGAZA_ETIKET_YOLU,
  MAGAZA_URUNLER_YOLU,
} from "./magaza-ekranlari";
import { SAYIM_DOSYA_SATIR_EN_COK } from "./sayim-dosya";
import { STOK_AZ_ESIGI } from "./az-kalan";
import { SON_OKUTULANLAR_EN_COK } from "./urun-ekrani";

// ---------------------------------------------------------------- Kime, ne zaman

/** Kime: herkes (personel, müdür, yönetici); yetkili (müdür, yönetici); yonetici */
export type YardimKitlesi = "herkes" | "yetkili" | "yonetici";

interface Kosul {
  /** Bu ekran okuyana kapalıysa çıkmaz (menüyle aynı kural); yoksa her mağazada */
  ekran?: string;
  /** Bu şube özelliği kapalıysa çıkmaz */
  ozellik?: "iade" | "mobilpara" | "etiket";
  /** Yalnız bu ülkenin mağazasında */
  ulke?: Ulke;
  /** Yalnız menüsü ekranın dilinden başka dilde olan mağazada (dil seçmemiş yönetici İngilizce mağazada: menü Türkçe) */
  dil?: SubeDili;
}

export interface YardimSorusu extends Kosul {
  id: SoruKimligi;
  /** `personel`: ekranı personelde başka çizilen iş; müdüre ve yöneticiye kendi sorusu çıkar */
  kime: YardimKitlesi | "personel";
  /** Cevabın altındaki bağlantılar; adları `ekranAdi`ndan. Okuyana kapalı olan çizilmez */
  bag?: readonly EkranYolu[];
}

export const YARDIM_EKRANLARI = [
  "/panel/bugun",
  "/panel/kasa",
  "/panel/onaylar",
  "/panel/vardiya",
  "/panel/kontrol",
  "/panel/kontrol/gecmis",
  "/panel/kontrol/duzenle",
  "/panel/hatirlaticilarim",
  "/panel/hesap",
  "/panel/kullanicilar",
  "/panel/subeler",
  "/panel/raporlar/kacak",
  "/panel/raporlar/kayip",
  "/panel",
  "/panel/satislar",
  "/panel/giderler",
  "/panel/gelir-gider",
  MAGAZA_SAYIM_YOLU,
  MAGAZA_MAL_KABUL_YOLU,
  MAGAZA_STOK_CIKISI_YOLU,
  MAGAZA_DEPO_TRANSFERI_YOLU,
  MAGAZA_BOLUMLER_YOLU,
  MAGAZA_DEPOLAR_YOLU,
  MAGAZA_URUNLER_YOLU,
  MAGAZA_URUN_BUL_YOLU,
  MAGAZA_ETIKET_YOLU,
  MAGAZA_ICE_AKTAR_YOLU,
  MAGAZA_STOK_YOLU,
] as const;
export type EkranYolu = (typeof YARDIM_EKRANLARI)[number];

export type GrupKimligi = "kasada" | "okutma" | "stok" | "yonetim" | "urunler" | "gunluk";
export type SoruKimligi =
  | "gun-ac"
  | "satis"
  | "mpesa"
  | "satis-beklet"
  | "iade"
  | "kasa-hareketi"
  | "kasa-devri"
  | "gun-sonu"
  | "okutma"
  | "kamera"
  | "bilinmeyen-barkod"
  | "urun-duzelt"
  | "internet"
  | "urun-bul"
  | "urun-yeri"
  | "sayim"
  | "sayim-bitir"
  | "magaza-bolumleri"
  | "magaza-bolum-adlari"
  | "bolumler"
  | "sayim-topla"
  | "mal-kabul"
  | "mal-kabul-dosya"
  | "stok-cikisi"
  | "depo-transferi"
  | "acilis-sayimi"
  | "sayim-dosya"
  | "sayim-onay"
  | "istek-onay"
  | "raf-notlari"
  | "sayim-sil"
  | "belge-durumu"
  | "cikis-tamamla"
  | "stok-ozeti"
  | "depolar"
  | "depo-bolumleri"
  | "bolum-sec"
  | "bolum-tasi"
  | "bolum-sayimi"
  | "bolum-sayimi-onay"
  | "kacak"
  | "urunler"
  | "cesitler"
  | "toplu-fiyat"
  | "etiket"
  | "etiket-boyu"
  | "kdv-kenya"
  | "kdv-turkiye"
  | "ice-aktar"
  | "bugun"
  | "liste-doldur"
  | "liste-gecmis"
  | "liste-duzenle"
  | "vardiya"
  | "vardiya-yaz"
  | "hatirlaticilarim"
  | "hesap-ac"
  | "hesabim"
  | "menu-adlari";

export const YARDIM_GRUPLARI: readonly { id: GrupKimligi; sorular: readonly YardimSorusu[] }[] = [
  {
    id: "kasada",
    sorular: [
      { id: "gun-ac", kime: "herkes" },
      { id: "satis", kime: "herkes" },
      { id: "mpesa", kime: "herkes", ozellik: "mobilpara", ulke: "KE" },
      { id: "satis-beklet", kime: "herkes" },
      { id: "iade", kime: "herkes", ozellik: "iade" },
      { id: "kasa-hareketi", kime: "herkes" },
      { id: "kasa-devri", kime: "herkes" },
      { id: "gun-sonu", kime: "herkes", ekran: "/panel/kasa", bag: ["/panel/kasa"] },
    ],
  },
  {
    id: "okutma",
    sorular: [
      { id: "okutma", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "kamera", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "bilinmeyen-barkod", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "urun-duzelt", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "internet", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "urun-bul", kime: "herkes", ekran: MAGAZA_URUN_BUL_YOLU, bag: [MAGAZA_URUN_BUL_YOLU] },
      { id: "urun-yeri", kime: "herkes", ekran: MAGAZA_URUN_BUL_YOLU },
    ],
  },
  {
    id: "stok",
    sorular: [
      { id: "sayim", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU, bag: [MAGAZA_SAYIM_YOLU] },
      { id: "magaza-bolumleri", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "sayim-bitir", kime: "herkes", ekran: MAGAZA_SAYIM_YOLU },
      { id: "mal-kabul", kime: "herkes", ekran: MAGAZA_MAL_KABUL_YOLU, bag: [MAGAZA_MAL_KABUL_YOLU] },
      { id: "mal-kabul-dosya", kime: "herkes", ekran: MAGAZA_MAL_KABUL_YOLU },
      { id: "stok-cikisi", kime: "herkes", ekran: MAGAZA_STOK_CIKISI_YOLU, bag: [MAGAZA_STOK_CIKISI_YOLU] },
      { id: "depo-transferi", kime: "herkes", ekran: MAGAZA_DEPO_TRANSFERI_YOLU, bag: [MAGAZA_DEPO_TRANSFERI_YOLU] },
      { id: "bolum-sec", kime: "herkes", ekran: MAGAZA_DEPO_TRANSFERI_YOLU },
      { id: "bolum-tasi", kime: "herkes", ekran: MAGAZA_BOLUMLER_ARASI_YOLU },
      { id: "bolum-sayimi", kime: "herkes", ekran: MAGAZA_DEPO_TRANSFERI_YOLU },
    ],
  },
  {
    id: "yonetim",
    sorular: [
      { id: "acilis-sayimi", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU, bag: [MAGAZA_SAYIM_YOLU] },
      { id: "sayim-dosya", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU },
      { id: "sayim-onay", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU, bag: [MAGAZA_SAYIM_YOLU] },
      { id: "bolumler", kime: "yetkili", ekran: MAGAZA_BOLUMLER_YOLU, bag: [MAGAZA_BOLUMLER_YOLU] },
      { id: "magaza-bolum-adlari", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU },
      { id: "sayim-topla", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU },
      { id: "sayim-sil", kime: "yonetici", ekran: MAGAZA_SAYIM_YOLU },
      { id: "raf-notlari", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU },
      { id: "istek-onay", kime: "yetkili", ekran: "/panel/onaylar", bag: ["/panel/onaylar"] },
      { id: "cikis-tamamla", kime: "yetkili", ekran: MAGAZA_STOK_CIKISI_YOLU, bag: [MAGAZA_STOK_CIKISI_YOLU] },
      { id: "belge-durumu", kime: "yetkili", ekran: MAGAZA_SAYIM_YOLU },
      { id: "stok-ozeti", kime: "yetkili", ekran: MAGAZA_STOK_YOLU, bag: [MAGAZA_STOK_YOLU] },
      { id: "depolar", kime: "yetkili", ekran: MAGAZA_DEPOLAR_YOLU, bag: [MAGAZA_DEPOLAR_YOLU] },
      { id: "depo-bolumleri", kime: "yetkili", ekran: MAGAZA_DEPOLAR_YOLU },
      { id: "bolum-sayimi-onay", kime: "yetkili", ekran: MAGAZA_DEPOLAR_YOLU },
      { id: "kacak", kime: "yonetici", ekran: "/panel/raporlar/kacak", bag: ["/panel/raporlar/kacak"] },
    ],
  },
  {
    id: "urunler",
    sorular: [
      { id: "urunler", kime: "yetkili", ekran: MAGAZA_URUNLER_YOLU, bag: [MAGAZA_URUNLER_YOLU] },
      { id: "cesitler", kime: "yetkili", ekran: MAGAZA_URUNLER_YOLU },
      { id: "toplu-fiyat", kime: "yetkili", ekran: MAGAZA_URUNLER_YOLU, bag: [MAGAZA_URUNLER_YOLU] },
      { id: "etiket", kime: "yetkili", ekran: MAGAZA_ETIKET_YOLU, ozellik: "etiket", bag: [MAGAZA_ETIKET_YOLU, MAGAZA_URUNLER_YOLU] },
      { id: "etiket-boyu", kime: "yetkili", ekran: MAGAZA_ETIKET_YOLU, ozellik: "etiket" },
      { id: "kdv-kenya", kime: "yetkili", ekran: MAGAZA_URUNLER_YOLU, ulke: "KE", bag: [MAGAZA_URUNLER_YOLU] },
      { id: "kdv-turkiye", kime: "yetkili", ekran: MAGAZA_URUNLER_YOLU, ulke: "TR", bag: [MAGAZA_URUNLER_YOLU] },
      { id: "ice-aktar", kime: "yetkili", ekran: MAGAZA_ICE_AKTAR_YOLU, bag: [MAGAZA_ICE_AKTAR_YOLU] },
    ],
  },
  {
    id: "gunluk",
    sorular: [
      { id: "bugun", kime: "herkes", ekran: "/panel/bugun", bag: ["/panel/bugun"] },
      { id: "liste-doldur", kime: "herkes", ekran: "/panel/kontrol", bag: ["/panel/kontrol"] },
      { id: "liste-gecmis", kime: "herkes", ekran: "/panel/kontrol/gecmis", bag: ["/panel/kontrol/gecmis"] },
      { id: "liste-duzenle", kime: "yonetici", ekran: "/panel/kontrol/duzenle", bag: ["/panel/kontrol/duzenle"] },
      { id: "vardiya", kime: "personel", ekran: "/panel/vardiya", bag: ["/panel/vardiya"] },
      { id: "vardiya-yaz", kime: "yetkili", ekran: "/panel/vardiya", bag: ["/panel/vardiya"] },
      { id: "hatirlaticilarim", kime: "herkes", ekran: "/panel/hatirlaticilarim", bag: ["/panel/hatirlaticilarim"] },
      { id: "hesap-ac", kime: "yonetici", ekran: "/panel/kullanicilar", bag: ["/panel/kullanicilar"] },
      { id: "hesabim", kime: "herkes", ekran: "/panel/hesap", bag: ["/panel/hesap"] },
      { id: "menu-adlari", kime: "herkes", dil: "en" },
    ],
  },
];

export type AdimKimligi = "acilis" | "gun-ici" | "gelen" | "cikan" | "gun-sonu" | "kapanis";
/** Mağazanın günü: her adım bir ekranı açar; ekranı kapalı adım çıkmaz */
export const YARDIM_ADIMLARI: readonly { id: AdimKimligi; yol: EkranYolu }[] = [
  { id: "acilis", yol: "/panel/kontrol" },
  { id: "gun-ici", yol: MAGAZA_URUN_BUL_YOLU },
  { id: "gelen", yol: MAGAZA_MAL_KABUL_YOLU },
  { id: "cikan", yol: MAGAZA_STOK_CIKISI_YOLU },
  { id: "gun-sonu", yol: "/panel/kasa" },
  { id: "kapanis", yol: "/panel/bugun" },
];

/** Okuyan: mağazası, rolü ve ona açık ekranlar */
export interface YardimOkuyani {
  dil: SubeDili;
  ulke: Ulke;
  kime: YardimKitlesi;
  ozellikler: readonly string[];
  acik: (href: string) => boolean;
}

const SIRA: readonly YardimKitlesi[] = ["herkes", "yetkili", "yonetici"];

/** Okuyana çıkan adımlar ve gruplar; sorusu kalmayan grup düşer, kapalı ekranın bağlantısı çizilmez */
export function yardimSuz(o: YardimOkuyani): { adimlar: AdimKimligi[]; gruplar: { id: GrupKimligi; sorular: YardimSorusu[] }[] } {
  const cikar = (s: YardimSorusu) =>
    (s.kime === "personel" ? o.kime === "herkes" : SIRA.indexOf(s.kime) <= SIRA.indexOf(o.kime)) &&
    (!s.ekran || o.acik(s.ekran)) &&
    (!s.ozellik || o.ozellikler.includes(s.ozellik)) &&
    (!s.ulke || s.ulke === o.ulke) &&
    (!s.dil || s.dil === o.dil);
  return {
    adimlar: YARDIM_ADIMLARI.filter((a) => o.acik(a.yol)).map((a) => a.id),
    gruplar: YARDIM_GRUPLARI.map((g) => ({ id: g.id, sorular: g.sorular.filter(cikar).map((s) => ({ ...s, bag: s.bag?.filter(o.acik) })) })).filter((g) => g.sorular.length > 0),
  };
}

// ---------------------------------------------------------------- Metin

export interface MagazaYardimMetinleri {
  /** Sayfanın başlığı (sekmede de) ve açıklaması; `personelinki`: yöneticinin sayfasından personelinkine düğme */
  sayfa: { baslik: string; aciklama: string; yoneticiAciklama: string; personelinki: string };
  /** Yöneticinin sayfasındaki menü kartı; adlar menününkiler */
  ekranlar: { baslik: string; aciklama: string; sayfalari: (ad: string) => string; sekmeleri: (ad: string) => string; profil: string };
  baslik: string;
  aciklama: string;
  gunBaslik: string;
  gunAciklama: string;
  soruBaslik: string;
  soruAciklama: string;
  /** Yöneticinin genel sorularından mağazada da geçerli olanların başlığı (cevapları Türkçe) */
  isletmeGeneli: string;
  /** Öbür şubelerin yardımının nerede olduğu (yönetici) */
  oburSubeNotu: string;
  arama: { yerTutucu: string; ad: string; birim: string; bosBaslik: string; bosAciklama: string; temizle: string; aramayiTemizle: string; suzgeciTemizle: string };
  adimDugmesi: { goster: string; gizle: string };
  grup: Readonly<Record<GrupKimligi, string>>;
  adim: Readonly<Record<AdimKimligi, { baslik: string; metin: string }>>;
  soru: Readonly<Record<SoruKimligi, { s: string; c: string }>>;
  ekranAdi: Readonly<Record<EkranYolu, string>>;
}

const saat = (h: number, dk = 0) => `${String(h).padStart(2, "0")}:${String(dk).padStart(2, "0")}`;
const GUN_DONER = saat(DAY_TURN_HOUR);
const LISTE_BITER = saat(DAY_TURN_HOUR, ANSWER_GRACE_MIN);
const DOSYA_MB = ICE_DOSYA_EN_COK / (1024 * 1024);
const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");

export const MAGAZA_YARDIM_METINLERI: Readonly<Record<SubeDili, MagazaYardimMetinleri>> = {
  tr: {
    sayfa: {
      baslik: "Yardım",
      aciklama: "Ekranlarınızda ne yapılır, adım adım",
      yoneticiAciklama: "Ne zaman ne yapılır, sık sorular, formüller ve menüdeki ekranlar.",
      personelinki: "Personelin Yardım'ı",
    },
    ekranlar: {
      baslik: "Ekranlar",
      aciklama: "Menüdeki her ekran ve sekmeleri; adına dokununca açılır.",
      sayfalari: (ad) => `${ad} sayfaları`,
      sekmeleri: (ad) => `${ad} sekmeleri`,
      profil: "Profil menüsü",
    },
    baslik: "Mağazanın yardımı",
    aciklama: "Mağazanın günü, sayım, mal kabul, ürünler ve kasa, adım adım.",
    gunBaslik: "Mağazanın günü",
    gunAciklama: "Açılıştan gün sonuna; her adım ilgili ekranı açar.",
    soruBaslik: "Nasıl yapılır?",
    soruAciklama: "Kasada ve panelde mağazanın işleri",
    isletmeGeneli: "İşletme geneli",
    oburSubeNotu: "Öbür şubelerin yardımı, şube seçicide o şube ya da Tümü seçiliyken açılır.",
    arama: {
      yerTutucu: "Soru ya da konu ara",
      ad: "Yardımda ara",
      birim: "soru",
      bosBaslik: "Bu konuda soru bulunamadı",
      bosAciklama: "Başka bir sözcük deneyin.",
      temizle: "Temizle",
      aramayiTemizle: "Aramayı temizle",
      suzgeciTemizle: "Süzgeci temizle",
    },
    adimDugmesi: { goster: "Adımların açıklamasını göster", gizle: "Açıklamaları gizle" },
    grup: {
      kasada: "Kasada",
      okutma: "Barkod okutmak",
      stok: "Sayım, mal kabul ve stok çıkışı",
      yonetim: "Onay ve stok (yetkili)",
      urunler: "Ürünler, fiyat ve KDV",
      gunluk: "Günlük işler ve hesap",
    },
    adim: {
      acilis: {
        baslik: "Açılış",
        metin: "Kasada **Kasa** ekranında çekmeceyi sayın, **Açılış nakdi**'ni yazıp **Günü aç**'a basın. Sonra açılış listesini doldurun: {yol:/panel/kontrol}.",
      },
      "gun-ici": {
        baslik: "Gün içinde okutun",
        metin: "Kasada ürünü okutarak satın. Raftaki ürünün fiyatı, öbür renkleri ya da stoğu sorulursa telefonda {yol:/panel/magaza/urun-bul} ekranını açıp okutun.",
      },
      gelen: {
        baslik: "Mal gelince",
        metin: "Rafa koymadan önce {yol:/panel/magaza/mal-kabul} ekranında okutun ve **Tamamla**'ya basın. Okutulmayan ürün stokta görünmez.",
      },
      cikan: {
        baslik: "Kırılan, kaybolan ürün",
        metin: "Satış dışında çıkan ürünü aynı gün {yol:/panel/magaza/stok-cikisi} ekranında nedeniyle okutun; yönetici ya da müdür tamamlar.",
      },
      "gun-sonu": {
        baslik: "Gün sonu, kasada",
        metin: "**Kasa** ekranında **Gün sonu (Z)**: kasayı sayın, yarına kalan nakdi seçin, **Günü kapat**'a basın. Rapor panele kendiliğinden gelir: {yol:/panel/kasa}.",
      },
      kapanis: {
        baslik: "Çıkmadan önce",
        metin: `{yol:/panel/bugun} ekranında açık iş kalmasın: kapanış listesi, yarım sayım, taslak mal kabul. Gün gece ${GUN_DONER}'te döner.`,
      },
    },
    soru: {
      "gun-ac": {
        s: "Kasada gün nasıl açılır?",
        c: "Kasa programında **Kasa** ekranını açın, çekmecedeki parayı sayıp **Açılış nakdi**'ne yazın ve **Günü aç**'a basın. Tutar dün akşam bırakılandan farklıysa **Farkın nedeni** istenir. Dünkü gün hâlâ açıksa önce onun gün sonu yapılır. Günü kasiyer, müdür ya da patron açar.",
      },
      satis: {
        s: "Kasada satış",
        c: "Ürünü okutun; aynı ürünü yeniden okutmak adedi artırır. Bitince **Ödeme al**'a basıp ödeme türünü seçin. Okutulan ürünün başka rengi ya da ebadı istenirse satıra dokunup **Öbür renk ve ebatlar**'ı açın. Barkod bulunamıyorsa ürünü adıyla arayın ve müdüre söyleyin.",
      },
      mpesa: {
        s: "M-Pesa ile ödeme",
        c: "Kasa **M-Pesa kodu** isterse müşterinin mesajındaki 10 harf ve rakamı yazın (ör. SLK4H7Q2XY). Kod elle yazılır: paranın geldiğini telefondan ya da işletme hesabından siz denetlersiniz. Aynı kod ikinci kez yalnız müdür onayıyla yazılır.",
      },
      "satis-beklet": {
        s: "Müşteri bir şey unuttu: satışı bekletmek",
        c: "Satış ekranında **İşlemler** › **Beklet**: satış bekler, sıradaki müşteriye yeni satış açılır. Geri almak için üstteki **Bekleyen satışlar**'ı (duraklatma simgesi) açıp satışın yanındaki **Geri çağır**'a basın; ekrandaki satışta ürün varsa o beklemeye geçer. Ödemesi alınmaya başlanmış satış bekletilmez: ekranda öyle bir satış varsa önce onu bitirin.",
      },
      iade: {
        s: "İade almak",
        c: "Önceki günlerin fişi için satış ekranında **İşlemler** › **İade**: fişteki kodu okutun ya da fiş numarasını yazın, dönen ürünleri ve nedeni seçin, paranın nasıl iade edileceğini belirtin. Bugünün satışı Siparişler ekranındaki kapanan satışlardan iade alınır. Yetkiniz yoksa kasa müdürün onayını ister.",
      },
      "kasa-hareketi": {
        s: "Kasadan para çıkınca ya da girince",
        c: "Kasa programında **Kasa** ekranında yazın: kasadan ödenen gider **Harcama**, müdüre, patrona ya da bankaya verilen para **Teslim**, sonradan eklenen bozuk para **Kasaya giriş**. O an yazılmayan para gün sonunda fark olarak çıkar. Panele ayrıca yazmayın.",
      },
      "kasa-devri": {
        s: "Kasiyer değişince",
        c: "Kasa programında **Kasa** ekranında **Kasayı devret**: çekmeceyi sayıp yazın, devralanı seçin, o da PIN'ini girer. Bu gün sonu değildir, satış sürer.",
      },
      "gun-sonu": {
        s: "Gün sonu nasıl yapılır?",
        c: "Açık satışları kapatın, kasa programında **Kasa** ekranında **Gün sonu (Z)**'ye basın. Üç adım var: **Kasayı say** (çekmecedeki bütün nakit), **Devredecek nakit** (yarına kalan; gerisi teslim edilir), **Günü kapat**. Kapattıktan sonra satış gerekirse **Günü yeniden aç** müdürün onayını ister. Günün raporu panele kendiliğinden gelir: {yol:/panel/kasa}. Ertesi sabah orada yoksa yöneticiye haber verin.",
      },
      okutma: {
        s: "Telefonla ya da el terminaliyle okutmak",
        c: "Sayım, mal kabul ve stok çıkışında her okutma bir adettir. El terminalinde ekranı açıp doğrudan okutun. Telefonda kamera simgesine (**Kamerayla okut**) dokunun. Barkod okunmuyorsa klavye simgesine (**Klavyeyle yaz**) dokunup rakamları yazın, Enter'a basın. Yanlış okuttuğunuzu **Son okutmayı geri al** ile silin; adet çoksa **Adedi düzelt** ile sayıyı yazın. Kamera penceresinde satıra dokunun: − bir azaltır, sayıya dokununca adet yazılır.",
      },
      kamera: {
        s: "Kamera açılmıyor ya da yanlış barkodu okuyor",
        c: "Yalnız çerçevenin içindeki barkod okunur: telefonu yaklaştırın, küçük etikette yakınlaştırın, karanlıkta fener simgesine (**Feneri aç**) dokunun. Rafta dolaşırken **Duraklat**'a basın. Kameraya izin verilmediyse tarayıcının site ayarlarından açın. **Bu cihazda kamerayla okut** seçiliyken okutma ekranlarında kamera kendiliğinden açılır.",
      },
      "bilinmeyen-barkod": {
        s: "“Bilinmeyen barkod” çıktı",
        c: "Barkod mağazanın ürünlerinde yok. Koli ya da kargo etiketini okuttuysanız **Barkodu düzelt**'e basıp doğru ürünü okutun ya da adıyla seçin: o kodla okutulanların hepsi o ürüne geçer, ürünün kendi barkodu değişmez. Yanlış ürünü seçtiyseniz **Düzeltmeyi geri al**'a basın. Ürün gerçekten yoksa bir kenara ayırıp yöneticiye ya da müdüre gösterin; yeniden okutmanız gerekmez. Ürün eklenince ya da barkodu ürüne yazılınca okutma kendiliğinden eşleşir. Sayımda okutma yine sayılır; mal kabulde, stok çıkışında ve transferde bilinmeyen barkod **Tamamla**'yı durdurur.",
      },
      "urun-duzelt": {
        s: "Yanlış ürünü okuttum",
        c: "Son okuttuğunuz yanlışsa **Son okutmayı geri al**. Eskiyse belgede o ürünün yanındaki **Ürünü düzelt**'e basıp doğru ürünü okutun ya da adıyla seçin: hepsi ya da yazdığınız kadarı (10'un 4'ü gibi) doğru ürüne geçer, belgenin toplam adedi değişmez. Bir kısmını geçiriyorsanız ve ürün birden çok bölümde okutulduysa hangi bölümden geçeceği sorulur. Yanlış düzelttiyseniz **Düzeltmeyi geri al**. Belge açıkken yapılır: bitmiş ama onaylanmamış sayımda önce yönetici ya da müdür **Saymaya devam**'a basar.",
      },
      internet: {
        s: "Okuturken internet kesildi",
        c: "Okutmaya devam edin: okutmalar telefonda bekler, bağlantı gelince gönderilir. Belgeyi o telefonda bir kez internet varken açtıysanız okutma sayfası internet yokken de açılır ve yenilenir. Sayfa internet yokken açıldıysa, bağlantı gelince toplam ve bitirme düğmesi için **Sayfanın tamamını aç**'a basın. Tarayıcının verisini silmeyin, başka hesapla girmeyin. Bitirmeden önce ekranda **Bütün okutmalar gönderildi** yazdığını görün ya da **Şimdi gönder**'e basın: sayım onaylandıktan, mal kabul, stok çıkışı ya da transfer tamamlandıktan sonra gelen okutma yazılmaz.",
      },
      "urun-bul": {
        s: "Raftaki ürünün fiyatı ve stoğu",
        c: `{yol:/panel/magaza/urun-bul} ekranında ürünü okutun. Okunmuyorsa klavye simgesine (**Klavyeyle yaz**) dokunun, barkodunu ya da stok kodunu yazıp Enter'a basın; ya da **Adıyla ara** kutusuna adını ya da rengini yazıp (en az 2 harf) **Ara**'ya basın. Fiyatı, öbür renk ve ebatları, kasanın son bildirdiği stok (o andan sonraki satışları saymaz; denemede **Deneme stoğu** yazar) ve **Son bilinen yeri** çıkar: kasada uygulanan son sayımdaki raf notu ya da bölüm, günüyle. İç depolar açıksa mağazanın ve depoların adedi ayrı yazar; mağazanınki satış alanı sayılınca doğrudur, o güne dek 0 ya da eksi olabilir. Sayım sürerken sayılan ürünün stoğu personele gösterilmez, yeri gösterilir. Son ${tr(SON_OKUTULANLAR_EN_COK)} ürün altta durur.`,
      },
      "urun-yeri": {
        s: "Ürünün yeri yanlış ya da hiç yazmıyor",
        c: "{yol:/panel/magaza/urun-bul} ekranında ürünü açın. Yerin yanındaki **Düzelt**'e basın: ürünün o yerdeki bütün rafları gelir, yanlışı değiştirin ya da silin, **Raf ekle** ile yenisini yazın. Yer hiç yazmıyorsa **Yer yaz**; mağazanın deposu varsa önce yeri seçersiniz. Kutuları boş bırakırsanız yer gösterilmez. Stok ve sayım değişmez, sayım sürerken de yapabilirsiniz. Malı bölümden bölüme taşıdığınızda yer kendiliğinden değişir.",
      },
      sayim: {
        s: "Sayım yapmak",
        c: "{yol:/panel/magaza/sayim} ekranında **Sayım aç**'a basın: **Tam sayım** bütün mağazayı, **Kategori sayımı** seçtiğiniz kategorileri, **Bölüm sayımı** seçtiğiniz bölümleri sayar ve seçili gelir. Açık sayım varsa **Sayıma devam** aynı sayıma götürür; birkaç kişi birlikte okutabilir. **Raf notu** kutusuna rafın adını yazın, başka rafa geçince değiştirin: son raflar kutunun altında düğmedir, yarım saatten uzun aradan sonra kutu boş açılır. Aynı rafı iki kişi sayarsa belli olur, sayım onaylanıp kasada uygulanınca da ürünün yeri olarak Ürün bul'da görünür. Kasadan okutulan ürüne raf yazılmaz. Mağazanın bölümleri varsa kutunun yerinde bölüm düğmesi durur. Rafta duran her parçayı bir kez okutun.",
      },
      "magaza-bolumleri": {
        s: "Mağazayı bölüm bölüm saymak",
        c: "İki tam sayım toplanmaz, sonuncusu geçerlidir. Mağazayı parça parça sayacaksanız {yol:/panel/magaza/sayim} ekranında **Sayım aç**, sonra **Bölüm sayımı**. Bölüm yazılmaz, listeden seçilir: hiç bölüm yoksa **1. bölüm**, **2. bölüm**, **3. bölüm** hazır gelir; varsa altlarında **Yeni bölüm ekle: 4. bölüm** gibi tek düğme durur. Bir numarayı hep aynı yer için kullanın. Farklı bölümler toplanır (5 ve 4, toplam 9); aynı bölümü yeniden saymak yalnız o bölümün adedini değiştirir, saymadıklarınız olduğu gibi kalır. Okuturken seçili bölüm ekranda yazar; başka rafa geçince ona dokunup değiştirin ya da yenisini ekleyin. Liste açıkken okutulan ürün yazılmaz. İnternet yokken de bölüm eklenir.",
      },
      "sayim-bitir": {
        s: "Sayımı bitirmek",
        c: "Herkes okutmasını bitirince **Bitir**, sonra **Sayımı bitir**. Pencere hangi cihazın okuttuğunu ve bekleyen okutması olup olmadığını gösterir. Sonra sayım kasaya gider, yönetici ya da müdür onaylar; stok ancak onaydan sonra değişir. Geç gelen okutma sayım onaylanana dek yazılır, onaydan sonra yazılmaz: önce her telefonda **Bütün okutmalar gönderildi** yazdığını görün.",
      },
      "mal-kabul": {
        s: "Gelen malı stoğa almak",
        c: "{yol:/panel/magaza/mal-kabul} ekranında **Mal kabul aç**. Nereden geldiğini seçin: **İthalat** beyan numarasını, **Tedarikçi** fatura numarasını ve adı, **Düzeltme** nedenini ister. **Mal kabulü aç**'a basıp her parçayı okutun, bitince **Tamamla**. Kasa uygulayınca durum **Uygulandı** olur ve stok artar. Aynı numara daha önce girildiyse uyarı çıkar; kolileri ayrı gelen faturada **Yine de aç**.",
      },
      "mal-kabul-dosya": {
        s: "Çeki listesini dosyadan eklemek",
        c: "Açık mal kabulün okutma ekranında **Dosyadan ekle**: **Şablonu indir**, barkodu (ya da stok kodunu) ve adedi yazın, **Dosya seç**. Önce önizleme çıkar, sorunlu satır nedeniyle listelenir. Dosyadaki adetler alınmış sayılır: aynı ürünleri yeniden okutmayın, okutulan üstüne eklenir. Eksik geldiyse **Bu dosyayı geri al**, adedi düzeltip yeniden ekleyin. Dosya yalnız mal kabul açıkken eklenir ve geri alınır.",
      },
      "stok-cikisi": {
        s: "Kırılan, kaybolan ya da geri giden ürün",
        c: "{yol:/panel/magaza/stok-cikisi} ekranında **Stok çıkışı aç**, nedeni seçin: **Hasar**, **Kayıp**, **Tedarikçiye iade**, **Mağaza kullanımı**, **Numune** ya da **Diğer**. Kayıpta ve Diğer'de not zorunludur. Ürünleri okutun ve yöneticiye ya da müdüre haber verin: çıkışı onlar tamamlar. Satılan ürün için çıkış açmayın, kasa stoğu kendisi düşer.",
      },
      "depo-transferi": {
        s: "Depodan mağazaya ürün taşımak",
        c: "{yol:/panel/magaza/depo-transferi} ekranında **Transfer aç**, **Nereden** ve **Nereye**'yi seçip taşıdığınız ürünü okutun, sonra **Tamamla**. Toplam stok değişmez, yalnız yeri değişir. Satış her zaman Mağaza'dan düşer: depodan rafa çıkan ürünü transferle yazın.",
      },
      "acilis-sayimi": {
        s: "Mağazanın ilk sayımı (açılış sayımı)",
        c: "İlk sayımda **Tam sayım**'ı seçip **Açılış sayımı**'nı işaretleyin; bunu yönetici ya da müdür yapar. Kasanın stoğu bu sayımla kurulur, farkı kayıp sayılmaz. Bir kez yapılır ve yalnız Mağaza'da. Yanlışlıkla düz sayım açtıysanız onaylamadan **Açılış sayımına çevir**. İlk onaylanan sayım açılış sayımı değilse bu seçenek ve dosyadan yükleme kapanır.",
      },
      "sayim-dosya": {
        s: "Açılış sayımını dosyadan yüklemek",
        c: `Açılış sayımı sürerken **Dosyadan sayım yükle**: **Şablonu indir**, doldurun, **Dosya seç**. Her satırda barkod ya da stok kodu, adet ve sayım zamanı bulunur. Önce önizleme çıkar, sorunlu satır nedeniyle listelenir. En çok ${DOSYA_MB} MB ve ${tr(SAYIM_DOSYA_SATIR_EN_COK)} satır. Yanlış dosya, sayım sürerken **Bu dosyayı geri al** ile geri alınır.`,
      },
      "sayim-onay": {
        s: "Sayımı onaylamak",
        c: "Fark hazır olunca {yol:/panel/magaza/sayim} ekranında **İncele ve onayla**. Önce **Fark olan** ve **İki kez sayılmış olabilir** süzgeçlerine bakın, gerekirse **Saymaya devam** ile yeniden okutturun. Okutulduktan sonra tamamlanan mal kabul, stok çıkışı ya da transfer varsa “Bu mal sayılan adetlerin içinde mi?” diye sorulur; her yanıtın yanında kaç adet kalacağı yazar. Sayılmayan ürünler için seçim zorunludur: **Değiştirme** stoklarını korur, **Sıfırla** sıfıra indirir. **Onayla** stoğu kasada değiştirir; kasa uygulayana dek **Geri çek** açıktır. Farkın para değerini yalnız yönetici görür.",
      },
      bolumler: {
        s: "Rafları üç boyutlu görmek ve bölüm seçmek",
        c: "{yol:/panel/magaza/bolumler} ekranında mağazanın ve depoların bölümleri birlikte durur: üstten yeri seçin, görünümde bir rafa ya da adına dokunun. Yanında (telefonda altında) o bölümün son sayımı, adedi, **Bu bölümü say**, **Adını değiştir** ve **İçindeki ürünler** açılır. Koliler adedi gösterir: en dolu bölümün rafı tam doludur. Yerdeki palet, bölümü belli olmayan maldır. Yana sürükleyince görünüm döner, düğmelerle yakınlaşır. Rafların yeri adlarının sırasıyla dizilir, mağazadaki gerçek yeri değildir.",
      },
      "magaza-bolum-adlari": {
        s: "Mağazanın bölümleri: adlar ve onay",
        c: "Adı {yol:/panel/magaza/bolumler} ekranından değiştirin (1. bölüm yerine Koridor 1): sayılanlar yerinde kalır, yeni ad her yerde görünür. Kullanılmayan bölümü orada **Arşivle**; stok değişmez. Onayda yalnız sayılan bölümler değişir ve mağazanın toplamı bölümlerin toplamıdır: son sayımdan bu yana satılan ve gelen mal hesaba katılır. Satışın açıklamadığı eksik için **Eksik say**, **Başka yerde olabilir, toplam değişmesin** ya da **Bu bölümün eski adedi kalsın** deyin. Satış bölümünü söylemez: satılan üründe kaç adedin bölümünün bilinmediği yazar, bölüm yeniden sayılınca düzelir. Hiçbir bölümde bulunmayan ürünün kalan ya da eksiye düşmüş stoğu, bölümler tek tek sayılınca sıfırlanmaz: bütün bölümleri tek sayımda sayın ya da tam sayımın onayında **Sıfırla** deyin.",
      },
      "sayim-topla": {
        s: "Ayrı ayrı yapılmış tam sayımları toplamak",
        c: "Kasa iki tam sayımdan yalnız sonuncusunu bilir. {yol:/panel/magaza/sayim} ekranında **Sayımları topla**'ya basın: aynı yerin sayımları işaretli gelir, her biri bir bölüm olur. Bölüm listeden seçilir. Bir yeri iki kez saydıysanız iki sayıma aynı bölümü seçin ya da **Aynı yer: yenisi geçerli** deyin. Önizlemede toplam ve fark yazar; **Stoğu topla** deyince kasa uygular. Arada satılan düşülmüştür. Sonradan gelen ya da çıkan mal sorulur; yanıtı farklı olan ürünleri altındaki listede işaretleyin. Kesin olmayanlar listelenir. Yeniden toplamak stoğu artırmaz. Kasa uygulayana dek **İptal et** ya da **Geri çek** açıktır; sonra yanlış sayımı çıkarıp yeniden toplayın ya da o bölümü sayın. Belgede **Yazılmadı** varsa ya da toplama kendiliğinden kapandıysa nedenini okuyup yeniden toplayın.",
      },
      "sayim-sil": {
        s: "Sayımı silmek ve geri almak",
        c: "Yalnız asıl yönetici yapar. {yol:/panel/magaza/sayim} ekranında biten sayımın yanında **Sil**'e basın. Süren sayımı önce iptal edin, kasayı bekleyeni önce geri çekin. Silinen sayım listeden ve **Sayımları topla**'dan kalkar; 30 gün boyunca listenin altındaki **Silinenler**'den **Geri al** ile döner. Silmek stoğu değiştirmez: kasanın o sayımla yazdığı adetler yerinde kalır. Stok yanlışsa yeni sayım açın. Adetleri **Sayımları topla** ile stoğa yazılmış sayım silinmez: önce orada işaretini kaldırıp yeniden toplayın.",
      },
      "raf-notlari": {
        s: "Raf notlarını toplu düzeltmek ya da transferden sonra taşımak",
        c: "Sayımda raf yanlış yazıldıysa {yol:/panel/magaza/sayim} ekranında uygulanmış o sayımı açıp **Yanlış raf notunu değiştir**'e basın: yanlış rafı seçin, doğrusunu yazın. Yalnız yeri hâlâ o sayımdan bilinen ürünler listelenir. Mal yerinden oynamadan yalnız depoya aktarıldıysa, kasa uygulayınca transferi açıp **Raf notlarını da taşı**'ya basın: yazılmış raflar depoya geçer. Çıktığı yerde hâlâ stoğu olan ürün işaretsiz gelir. Önce sayımı düzeltin, sonra notları taşıyın. Stok ve sayım değişmez.",
      },
      "istek-onay": {
        s: "Personelin isteklerini onaylamak",
        c: "Personelin kasa raporuyla ilgili istekleri (düzeltme, geç rapor, kasadan çıkan, kapalı gün) {yol:/panel/onaylar} ekranında bekler; tutarlar mağazanın para birimindedir. Kartı okuyun, **Onayla** ya da **Reddet**. Geç raporda tutar yanlışsa **Düzeltip onayla**.",
      },
      "belge-durumu": {
        s: "Belge kasada bekliyor",
        c: "Tamamlanan belge **Kasaya gidiyor** durumundadır, kasa uygulayınca **Uygulandı** olur. Uzun sürerse kasa bilgisayarının açık ve internete bağlı olduğuna bakın; satırda bekleme nedeni yazar. Bir ürün kasada yoksa belge hangileri olduğunu gösterir: ürünler gün kapalıyken de kendiliğinden gelir, belge kendiliğinden işlenir. Acele varsa kasada **Yönetim**, **Ürünler**, **Menüyü yenile** yolunu izleyin. Fiyatı olmayan ya da satışta olmayan ürün kasaya gitmez, önce Ürünler ekranında düzeltin. Kasa uygulamadan önce **Geri çek** ile vazgeçilir, uygulandıktan sonra düzeltme yeni belgeyle yapılır. Kasa deneme kipindeyken uygulanan belgenin sayfası, deneme bitince ne olacağını yazar.",
      },
      "cikis-tamamla": {
        s: "Stok çıkışını tamamlamak",
        c: "Personelin hazırladığı çıkış {yol:/panel/magaza/stok-cikisi} ekranında **Onay bekliyor** diye durur. Açıp ürünleri, adetleri ve nedeni denetleyin, **Tamamla**. Yanlış açıldıysa **Çıkışı iptal et**; iptal stoğu değiştirmez.",
      },
      "stok-ozeti": {
        s: "Ne kaldı, ne tükendi?",
        c: `{yol:/panel/magaza/stok} kasanın son bildirdiği stoktur: kasa gün sonunda ve bir belge uyguladığında gönderir, bugünün satışları henüz içinde olmayabilir. **Az kalan** eşiğine inen ürünü (mağaza değiştirmediyse ${tr(STOK_AZ_ESIGI)} ve altı), **Tükenen** biteni, **Eksiye düşen** stoğu sıfırın altına ineni gösterir (çoğu kez okutulmamış mal kabul). Eşiği ürünün sayfasında **Az kalan eşiği** alanından, çok üründe Ürünler ekranındaki **Toplu işlem** › **Az kalan eşiği ver** ile, bütün mağaza için **Az kalan** süzgecindeyken **Mağazanın az kalan eşiği** kutusundan değiştirin; ürüne 0 yazarsanız hiç az kalan sayılmaz. **Listeyi indir** aynı listeyi dosyaya verir. **Deneme kipi** sekmesi gerçek stok değildir. Stoğun değerini yalnız yönetici görür.`,
      },
      depolar: {
        s: "Arka depoyu ayrı izlemek",
        c: "{yol:/panel/magaza/depolar} ekranında **Yeni depo** ile yeri ekleyin. Bundan sonra mal kabulde **Giriş yeri**, stok çıkışında **Çıkış yeri**, sayımda **Sayılan yer** sorulur. Satış her zaman Mağaza'dan düşer; depodan rafa çıkan ürünü transferle taşıyın. Stoğu ya da açık belgesi olan depo arşivlenmez. Ekran, şube ayarlarında İç depolar özelliği açıkken görünür.",
      },
      "bolum-sec": {
        s: "Okuturken raf ya da bölüm seçmek",
        c: "Depo bölümlere ayrıldıysa okutma ekranında ve kamera penceresinde **Bölüm** düğmesi görünür. Malı koyduğunuz ya da aldığınız bölümü seçip okutun; başka rafa geçince önce bölümü değiştirin. Yanlış bölümde okuttuysanız belge açıkken satırda **Bölümü değiştir**, hepsi için **Başka bölüme al**. Bölümü bilmiyorsanız **Bölümsüz** bırakın: adet yine doğru yazılır. Hiç bölümü olmayan depoya mal kabulde de **1. bölüm** gibi hazır bir bölüm seçebilirsiniz.",
      },
      "bolum-tasi": {
        s: "Depoda malı bölümden bölüme almak",
        c: "Depo transferi'ndeki **Bölümler arası taşı** ile ya da Ürün bul'dan açılır. **Nereden** ve **Nereye**'yi seçip ürünü okutun: Bölümsüz'den alırken ürünün hepsi seçilir, tek tek için **1 adet** deyin. **Süz** ile sayımda yazdığınız raftakiler seçili gelir. Yarım kalan seçim sonraki açılışta sorulur. Yapılanlar altta **Geçmiş taşımalar**'dadır. **Taşı** deyince yalnız bölümler değişir: deponun toplamı ve kasa etkilenmez. Yanıt gelmezse **Yeniden dene** deyin, ikinci kez yazılmaz. Sayım sürerken ya da ürünün belgesi kasayı beklerken taşınmaz; bölüm sayımında yetkili, sayımda olmayan iki bölüm arasında taşıyabilir. Bölümler depodan fazla görünüyorsa aynı ekranda ürünü doğru bölümden **Bölümsüz**'e taşıyın.",
      },
      "bolum-sayimi": {
        s: "Deponun yalnız bazı bölümlerini saymak",
        c: "{yol:/panel/magaza/sayim} ekranında **Sayım aç**, sonra **Bölüm sayımı**: bugün sayacağınız bölümleri işaretleyin, öteki bölümler değişmez. Deponun hiç bölümü yoksa ilk üçü hazır gelir. Açık transferleri önce tamamlayın. Okutmadan önce **Hangi bölümü sayıyorsunuz?** sorusunu yanıtlayın, başka rafa geçince bölümü değiştirin. Rafı bitince **Bitti**, unutulan raf için **Bölüm ekle**. Hiç okutma olmayan bölüm için bitirirken **Boş** ya da **Sayılmadı** deyin: sayılmayan bölüm olduğu gibi kalır. **Baştan sayılacak ürünler** çıkarsa onları bu sayımın bütün bölümlerinde yeniden okutun. Sayım sürerken giren ve çıkan malı hep bölümünü seçerek okutun. Yetkili bu sırada öteki bölümler arasında mal taşıyabilir.",
      },
      "bolum-sayimi-onay": {
        s: "Bölüm sayımını onaylamak",
        c: "Bölümü yazılmamış mal önce sayıldığı bölüme yerleşir; toplam yalnız **Fazla çıkan** ve **Eksik çıkan** kadar değişir. Bulunamayan ürün için **Burada yok, Bölümsüz'e al** önerilir: başka bölümde çıkabilir. Başka bölümde de kayıtlı ürün artıyorsa o bölümü sayıma ekleyin ya da baktığınızı işaretleyin. Okutulduktan sonra mal geldiyse ya da çıktıysa sayımdan önce mi olduğu sorulur; yanıtın yanında kaç adet kalacağı yazar. Yanıt yetmezse ürünü **Baştan say** ya da **Bu sayımdan çıkar**. Bütün bölümler sayıldıysa Bölümsüz'de kalanı **Eksik say** ya da **Bölümsüz'de bırak**. Sayılmayan bölümler değişmez.",
      },
      "depo-bolumleri": {
        s: "Depoyu raflara, bölümlere ayırmak",
        c: "{yol:/panel/magaza/bolumler} ekranında üstten depoyu seçip adları yazın; çok raf için **Birden çok bölüm ekle**. Depoda duran malı bölümün **Ürün yerleştir** düğmesiyle ya da **Sayımda yazılan raflar**'dan yerleştirin: toplam stok değişmez. İlk gün sırası: önce açılış sayımında yalnız satış alanında duranı sayın; sonra her depoyu, önce bölümü seçerek sayın; sayım bitmeden o depodan mal çıkarmayın. Depodaki malı satış alanıyla birlikte saydıysanız yeniden saymayın, iki kat olur: depo transferiyle bölümüne taşıyın. Sonraki mal, mal kabulde bölümüne okutulur. Bir bölümde saydığınız ürün, okutmadığınız bölümlerde sıfırlanır; onaydan önce panel bunları yazar. Ürün bul ve Stok özeti ürünün hangi bölümde kaç adet olduğunu gösterir.",
      },
      kacak: {
        s: "Kaybolan ürünün raporu",
        c: "{yol:/panel/raporlar/kacak} onaylanmış sayımlarda kasanın beklediği stokla sayılan arasındaki farkı ürünün alış maliyetiyle gösterir. Eksik çıkan kayıptır, fazla çıkan çoğu kez okutulmamış mal kabuldür. Açılış sayımı ve deneme sürerken yapılan sayım girmez; deneme bitip sayım gerçek stok olunca, yapıldığı ayda girer. Alış maliyeti yazılmamış ürünün farkı değere çevrilmez.",
      },
      urunler: {
        s: "Ürün eklemek ve düzeltmek",
        c: "{yol:/panel/magaza/urunler} ekranında **Yeni ürün**: ad ve fiyat zorunludur; barkodu da yazın, kasada okutulsun. **Liste fiyatı** indirimden önceki fiyattır, boşsa indirim yoktur. **Satışta** kapalıyken kasa ürünü satmaz. Artık satılmayan ürünü **Arşivle**: kaydı silinmez, **Arşivden al** geri getirir. Alış maliyetini yalnız yönetici görür ve yazar.",
      },
      cesitler: {
        s: "Renk ve ebat",
        c: `Her renk ve ebat ayrı bir üründür: kendi barkodu, fiyatı ve stoğu olur. Onları birbirine bağlayan **Grup kodu**'dur; aynı modelin bütün çeşitlerine aynı kodu yazın. Rengi ve ebadı **Nitelikler**'e yazın (en çok ${tr(NITELIK_EN_COK)}). Ürünün sayfasındaki **Aynı gruptaki çeşitler**, Ürün bul ve kasadaki **Öbür renk ve ebatlar** bu koda bakar.`,
      },
      "toplu-fiyat": {
        s: "Birçok ürünün fiyatını değiştirmek",
        c: "{yol:/panel/magaza/urunler} ekranında ürünleri süzüp seçin, **Toplu işlem**: **Fiyat ata**, **Yüzdeyle artır ya da azalt**, **İndirim yap** ya da **İndirimi kaldır**. İndirimde liste fiyatı korunur, satış fiyatı düşer. **Önizle** eski ve yeni fiyatı gösterir; onaylamadan hiçbir şey değişmez. Yeni fiyat kasaya kendiliğinden gider.",
      },
      etiket: {
        s: "Raf ve ürün etiketi basmak",
        c: "{yol:/panel/magaza/etiket} ekranında ürünleri okutun ya da adıyla bulun, kaç etiket istediğinizi yazıp basın. Çok ürün için {yol:/panel/magaza/urunler} ekranında ürünleri seçin (seçmezseniz listedekilerin hepsi) ve **Etiket bas**'a basın; ürünün kendi sayfasında ve tamamlanan mal kabulde de vardır, mal kabulde **Kabul edilen adet kadar bas** seçilebilir. Barkodu olmayan ürünler pencerede yazar: altındaki düğme onlara mağaza içi kod verir, kasa ve telefon bu kodu okur. Fiyatı 0 olan ürünün etiketi basılmaz. İndirimdeki ürünlerde **Eski fiyatı üstü çizili yaz** çıkar; eski fiyat, liste fiyatıdır. Fiyat değişince etiketi yeniden basın; kasa ürünleri yenilemeden rafa koymayın.",
      },
      "etiket-boyu": {
        s: "Etiketin boyu ve etiket yazıcısının rulosu",
        c: "**Etiket boyu**'nda A4 etiket kâğıdını ya da etiket yazıcınızın rulosunu seçin; rulonuz listede yoksa **Kendi ölçünüz**'e enini ve boyunu milimetre yazın. **Ürün başına kopya**'yı yazın; yarım kalan A4 kâğıdında **İlk boş etiket**'i yazın. **PDF'i indir**'e basın ve %100 ölçekle yazdırın. Ruloda yazıcı penceresinde kâğıt boyu olarak rulonun ölçüsünü seçin. Önce düz kâğıda ya da tek etikete basıp barkodunu okutun.",
      },
      "kdv-kenya": {
        s: "Mağazanın KDV'si",
        c: "{yol:/panel/magaza/urunler} ekranının üstünde **Mağazanın KDV'si** kutusunda **Varsayılan KDV oranı**'nı seçin; seçince kaydedilir. Seçilmezse kasanın varsayılanı geçer (B, %16). Oranı farklı ürünün formunda **Vergi dairesi (KRA) alanları**'nı açıp **Vergi kodu** seçin: B genel oran, C sıfır oranlı, A muaf. Hangi ürünün hangi oranda olduğunu mali müşavirinize sorun.",
      },
      "kdv-turkiye": {
        s: "Mağazanın KDV'si",
        c: "{yol:/panel/magaza/urunler} ekranının üstünde **Mağazanın KDV'si** kutusunda **Varsayılan KDV oranı**'nı seçin; seçince kaydedilir. Seçilene dek kendi oranı olmayan ürün kasaya gitmez. Oranı farklı ürünün formunda **KDV oranı** seçin. Hangi ürünün hangi oranda olduğunu mali müşavirinize sorun.",
      },
      "ice-aktar": {
        s: "Ürünleri dosyadan yüklemek",
        c: `Ürünler ekranında **İçe aktar**. En kolayı **Kataloğu indir (.xlsx)**, dosyada düzeltmek ve geri yüklemektir. Her satırda stok kodu ya da barkod olmalı, yeni ürün ad ve fiyat ister. Boş hücre değeri değiştirmez, silmek için - yazın. Önce ne değişeceği gösterilir; **Uygula** demeden yazılmaz. Dosyada olmayan ürün olduğu gibi kalır. En çok ${DOSYA_MB} MB ve ${tr(ICE_AKTARMA_EN_COK)} satır. **Bu içe aktarmayı geri al** yalnız son yüklemeyi, ${tr(ICE_GERI_ALMA_GUN)} gün içinde geri alır; sonradan değişen ürün ve stok belgesine girmiş yeni ürün olduğu gibi kalır. Alış maliyeti yazan yüklemeyi yalnız yönetici geri alır.`,
      },
      bugun: {
        s: "Bugün ekranında ne var?",
        c: "{yol:/panel/bugun} ekranı menüden açılır, personelde ve müdürde girişte kendiliğinden gelir: günün listeleri, hatırlatıcılarınız ve **Bugün mağazada** kartı. Kart süren sayımı ve taslak mal kabulleri gösterir; yönetici ve müdürde onay bekleyen sayım ve stok çıkışı da vardır. Satıra dokununca belge açılır.",
      },
      "liste-doldur": {
        s: "Açılış ve kapanış listesi",
        c: `{yol:/panel/kontrol} ekranında maddeyi işaretleyin, istenen yerde fotoğraf çekin; her dokunuş hemen kaydedilir. Sorun varsa notunu yazın, yönetici görür. Fotoğrafta müşteri ya da ekipten kimse görünmesin. Gün ${GUN_DONER}'te döner; başlamış liste ${LISTE_BITER}'a kadar bitirilir, geçmiş gün sonradan doldurulmaz.`,
      },
      "liste-gecmis": {
        s: "Dünkü listede ne eksikti?",
        c: `{yol:/panel/kontrol} ekranının **Geçmiş** sekmesi personele son ${tr(STAFF_HISTORY_DAYS)} günü gösterir: listeyi kim, ne zaman doldurdu, hangi madde eksik. Salt okunurdur.`,
      },
      "liste-duzenle": {
        s: "Mağazanın kendi listesini yazmak",
        c: "{yol:/panel/kontrol} › **Listeler** › **Yeni liste**: şube olarak mağazayı seçin, maddeleri, saatleri ve günleri yazın. Mağaza kafelerin ortak listesini almaz: kendi listesi yazılana dek ekranı boştur.",
      },
      vardiya: {
        s: "Bu hafta hangi gün, kaçta vardiyam var?",
        c: "{yol:/panel/vardiya} ekranında bütün ekibin planı var; haftanız yazılınca üstte **Benim haftam** çıkar. **Önceki** ve **Sonraki** ile hafta değişir, **PDF** planı telefona indirir. Değişmesi gereken günü yöneticiye ya da müdüre söyleyin.",
      },
      "vardiya-yaz": {
        s: "Vardiya planını yazmak",
        c: "{yol:/panel/vardiya} ekranında kişi tabloda yoksa **Bu hafta yazılmayanlar** altında (telefonda o günün yazılmayanlarında) adına dokunun. Kutularda S, A ve İ düğmeleri varsa harfi seçin ya da **Elle yaz**'a geçin. Elle yazarken kişinin gününe saatleri (“10-18”), izin için “izin” yazın. **Geçen haftayı kopyala** boş kutuları doldurur, **Kişi ekle** hesabı olmayan çalışanı ekler. **Kaydet** bütün haftayı yazar; personel ancak o zaman görür.",
      },
      hatirlaticilarim: {
        s: "Kendime hatırlatıcı kurmak",
        c: "{yol:/panel/hatirlaticilarim} ekranına notunuzu yazın; yalnız siz görürsünüz. Saat verirseniz panel açıkken saatinde sesli uyarır.",
      },
      "hesap-ac": {
        s: "Mağazaya müdür ya da personel eklemek",
        c: "{yol:/panel/kullanicilar} ekranında **Kullanıcı ekle**, rolü seçin ve şube olarak mağazayı işaretleyin: şubesiz hesap mağaza ekranlarını açamaz. Personel sayar, mal kabul eder, stok çıkışı hazırlar ve ürün bulur. Müdür ayrıca sayımı onaylar, ürün ve fiyat yönetir. Alış maliyetini ve stoğun değerini ikisi de görmez. Kasadaki PIN ayrıdır, kasa programında verilir.",
      },
      hesabim: {
        s: "Parolamı değiştirmek",
        c: "Adınıza dokunup {yol:/panel/hesap} ekranını açın. Adınız menünün altındadır; yöneticide bilgisayarda sayfanın sağ üstünde. Orada parolanızı değiştirir, isterseniz iki adımlı doğrulamayı açarsınız.",
      },
      "menu-adlari": { s: "Menüdeki adlar", c: "" },
    },
    ekranAdi: {
      "/panel/bugun": "Bugün",
      "/panel/kasa": "Kasa raporu",
      "/panel/onaylar": "Onaylar",
      "/panel/vardiya": "Vardiya",
      "/panel/kontrol": "Kontrol listeleri",
      "/panel/kontrol/gecmis": "Kontrol listeleri › Geçmiş",
      "/panel/kontrol/duzenle": "Kontrol listeleri › Listeler",
      "/panel/hatirlaticilarim": "Hatırlatıcılarım",
      "/panel/hesap": "Hesabım",
      "/panel/kullanicilar": "Kullanıcılar & roller",
      "/panel/subeler": "Şubeler",
      "/panel/raporlar/kacak": "Kaçak raporu",
      "/panel/raporlar/kayip": "Kayıp önleme",
      "/panel": "Genel bakış",
      "/panel/satislar": "Satışlar",
      "/panel/giderler": "Giderler",
      "/panel/gelir-gider": "Gelir-gider",
      [MAGAZA_SAYIM_YOLU]: "Sayım",
      [MAGAZA_MAL_KABUL_YOLU]: "Mal kabul",
      [MAGAZA_STOK_CIKISI_YOLU]: "Stok çıkışı",
      [MAGAZA_DEPO_TRANSFERI_YOLU]: "Depo transferi",
      [MAGAZA_BOLUMLER_YOLU]: "Bölümler",
      [MAGAZA_DEPOLAR_YOLU]: "Depolar",
      [MAGAZA_URUNLER_YOLU]: "Ürünler",
      [MAGAZA_URUN_BUL_YOLU]: "Ürün bul",
      [MAGAZA_ETIKET_YOLU]: "Etiketler",
      [MAGAZA_ICE_AKTAR_YOLU]: "Ürünleri içe aktar",
      [MAGAZA_STOK_YOLU]: "Stok özeti",
    },
  },
  en: {
    sayfa: {
      baslik: "Help",
      aciklama: "What to do on your screens, step by step",
      yoneticiAciklama: "What to do when, common questions and the screens in the menu.",
      personelinki: "Staff help",
    },
    ekranlar: {
      baslik: "Screens",
      aciklama: "Every screen in the menu and its tabs; tap a name to open it.",
      sayfalari: (ad) => `${ad} pages`,
      sekmeleri: (ad) => `${ad} tabs`,
      profil: "Profile menu",
    },
    baslik: "Store help",
    aciklama: "The store's day, counting, deliveries, products and the till, step by step.",
    gunBaslik: "The store's day",
    gunAciklama: "From opening to end of day; each step opens its screen.",
    soruBaslik: "How do I…?",
    soruAciklama: "Everyday jobs at the till and in the panel",
    isletmeGeneli: "Whole business",
    oburSubeNotu: "To read the help for another branch, choose that branch or Tümü (all) in the branch menu.",
    arama: {
      yerTutucu: "Search questions",
      ad: "Search help",
      birim: "questions",
      bosBaslik: "No questions found",
      bosAciklama: "Try another word.",
      temizle: "Clear",
      aramayiTemizle: "Clear search",
      suzgeciTemizle: "Clear search",
    },
    adimDugmesi: { goster: "Show what to do in each step", gizle: "Hide the details" },
    grup: {
      kasada: "At the till",
      okutma: "Scanning barcodes",
      stok: "Counts, deliveries and removals",
      yonetim: "Approvals and stock (managers)",
      urunler: "Products, prices and VAT",
      gunluk: "Daily tasks and your account",
    },
    adim: {
      acilis: {
        baslik: "Opening",
        metin: "On the till, open the **Till** screen, count the drawer, type the **Opening cash** and press **Open the day**. Then fill in the opening checklist: {yol:/panel/kontrol} in the menu.",
      },
      "gun-ici": {
        baslik: "Scan during the day",
        metin: "Sell by scanning at the till. If a customer asks for a price, another colour or stock, open **Find product** on your phone and scan the item.",
      },
      gelen: {
        baslik: "When a delivery arrives",
        metin: "Scan it in **Goods receipt** before it goes on the shelf, then press **Complete**. Stock that isn't scanned in doesn't show.",
      },
      cikan: {
        baslik: "Damaged or missing items",
        metin: "Scan anything that leaves other than through a sale in **Stock removal** the same day, with the reason. An admin or manager completes it.",
      },
      "gun-sonu": {
        baslik: "End of day at the till",
        metin: "On the **Till** screen press **End of day (Z)**: count the till, choose the cash that stays for tomorrow, press **Close day**. The report reaches the panel by itself.",
      },
      kapanis: {
        baslik: "Before you leave",
        metin: `Check the Today screen ({yol:/panel/bugun}) for anything still open: the closing checklist, an unfinished count, a goods receipt in draft. The day changes at ${GUN_DONER} at night.`,
      },
    },
    soru: {
      "gun-ac": {
        s: "How do I open the day at the till?",
        c: "In the till program open the **Till** screen, count the cash in the drawer, type it in **Opening cash** and press **Open the day**. If it differs from what was left last night, the till asks for the **Reason for the difference**. If yesterday is still open, run its end of day first. A cashier, manager or the owner opens the day.",
      },
      satis: {
        s: "Making a sale",
        c: "Scan the item; scanning the same item again adds one more. When everything is in, press **Take payment** and choose how the customer pays. If they want another colour or size, tap the line and open **Other colours and sizes**. If the barcode isn't found, search for the product by name and tell your manager.",
      },
      mpesa: {
        s: "Taking an M-Pesa payment",
        c: "When the till asks for the **M-Pesa code**, type the 10 letters and digits from the payment message (e.g. SLK4H7Q2XY). The code is typed by hand: check yourself that the money has arrived, on the business phone or account. The same code can be used again only with a manager's approval.",
      },
      "satis-beklet": {
        s: "The customer forgot something: holding a sale",
        c: "On the sale screen choose **Actions** › **Hold sale**: the sale waits and a new one opens for the next customer. To bring it back, open **Held sales** at the top (the pause icon) and press **Recall** next to it; if the sale on screen has items in it, that one goes on hold. A sale with a payment on it can't be held: if one is on screen, finish it first.",
      },
      iade: {
        s: "Taking a return",
        c: "For a receipt from an earlier day choose **Actions** › **Return** on the sale screen: scan the code on the receipt or type its number, pick the items and the reason, and choose how the money goes back. Today's sales are returned from the closed sales on the Orders screen. If you don't have permission, the till asks for a manager's approval.",
      },
      "kasa-hareketi": {
        s: "Money taken out of or put into the drawer",
        c: "Record it on the **Till** screen of the till program: **Expense** for something paid from the drawer, **Cash drop** for money given to a manager, the owner or the bank, **Cash in** for change added later. Anything you don't record shows up as a difference at end of day. Don't enter it in the panel as well.",
      },
      "kasa-devri": {
        s: "When the cashier changes",
        c: "On the **Till** screen of the till program choose **Hand over till**: count the drawer, type the amount and choose who is taking over; they enter their PIN. This is not end of day, sales continue.",
      },
      "gun-sonu": {
        s: "How do I run end of day?",
        c: "Close any open sales, then press **End of day (Z)** on the **Till** screen of the till program. There are three steps: **Count the till** (all the cash in the drawer), **Carry-over cash** (what stays for tomorrow; the rest is handed over) and **Close the day**. If you must sell after closing, **Reopen the day** needs a manager's approval. The day's report reaches the panel by itself: {yol:/panel/kasa} in the menu. If it isn't there the next morning, tell an administrator.",
      },
      okutma: {
        s: "Scanning with a phone or a handheld scanner",
        c: "In a count, a goods receipt or a stock removal each scan is one unit. On a handheld scanner open the screen and just scan. On a phone tap the camera icon (**Scan with camera**). If a barcode won't scan, tap the keyboard icon (**Type with keyboard**), type the digits and press Enter. Remove a wrong scan with **Undo last scan**; for many units use **Change quantity** and type the number. In the camera window tap the line: − takes one off, and tapping the number lets you type it.",
      },
      kamera: {
        s: "The camera doesn't open or reads the wrong barcode",
        c: "Only the barcode inside the frame is read: move closer, zoom in on small labels and tap the torch icon (**Turn on the torch**) in the dark. Press **Pause** while you walk along the shelf. If the camera isn't allowed, allow it in the browser's site settings. With **Scan with the camera on this device** ticked, the camera opens by itself on scanning screens.",
      },
      "bilinmeyen-barkod": {
        s: "It says “Unknown barcode”",
        c: "The barcode isn't in the store's products. If you scanned a box or courier label, press **Correct barcode** and scan the right product or pick it by name: every scan of that code moves to that product, and the product's own barcode doesn't change. If you picked the wrong product, press **Undo correction**. If the product really is missing, put the item aside and show it to an admin or manager; you don't need to scan it again. Once the product is added, or the barcode is written on its product, the scan is matched by itself. In a count the scan still counts; in a goods receipt, stock removal or stock transfer an unknown barcode blocks **Complete**.",
      },
      "urun-duzelt": {
        s: "I scanned the wrong product",
        c: "If it was your last scan, press **Undo last scan**. If it was earlier, press **Correct product** next to that product in the document and scan the right one or pick it by name: all of them, or as many as you enter (4 out of 10, for example), move to the right product and the document's total doesn't change. If you move only some and the product was scanned in several sections, you are asked which section to take them from. Made a mistake? Press **Undo correction**. The document must be open: if a count is finished but not approved yet, an admin or manager presses **Reopen count** first.",
      },
      internet: {
        s: "The internet dropped while I was scanning",
        c: "Keep scanning: scans wait on the phone and are sent when the connection is back. If you opened the document on that phone once while online, the scanning page also opens and reloads without internet. If the page was opened without internet, press **Open full page** when the connection is back to see the total and the finish button. Don't clear the browser's data and don't sign in with another account. Before you finish, make sure the screen says **All scans sent**, or press **Send now**: scans that arrive after a count is approved, or after a goods receipt, stock removal or transfer is completed, are refused.",
      },
      "urun-bul": {
        s: "Checking the price and stock of an item",
        c: `Open **Find product** and scan the item. If it won't scan, tap the keyboard icon (**Type with keyboard**), type its barcode or SKU and press Enter; or type its name or colour in **Search by name** (at least 2 letters; English words work too) and press **Search**. You see its price, its other colours and sizes, the stock the till last reported (later sales aren't in it; **Training stock** during the trial) and its **Last known location**: the shelf note or section from the last count applied at the till, with its date. With stockrooms on, each place has its own number; the shop floor's is right once it is counted, until then it can be 0 or negative. While a count is running, staff don't see the stock of the products being counted, only their location. Your last ${en(SON_OKUTULANLAR_EN_COK)} items stay at the bottom.`,
      },
      "urun-yeri": {
        s: "The product's location is wrong or missing",
        c: "Open the product in **Find product**. Press **Change** next to the location: all shelves of the product in that place are filled in. Correct or clear the wrong one, or press **Add shelf**. If there is no location, press **Add location**; if the store has stockrooms, choose the place first. If you leave the boxes empty, no location is shown. Stock and counts don't change, and you can do it while a count is running. When you move goods between sections, the location changes by itself.",
      },
      sayim: {
        s: "Doing a stock count",
        c: "Open **Stock count** and press **Start a count**: a **Full count** covers the whole store, a **Category count** the categories you choose, a **Section count** (already selected) the sections you choose. If a count is already open, **Continue counting** takes you to it; several people can scan at once. Type the shelf's name in **Shelf note** and change it when you move to another shelf: recent shelves are buttons under the box, and after a break of over half an hour it opens empty. If two people count the same shelf, it shows; once the count is approved and applied at the till, Find product shows it as the product's location. Items scanned at the till get no shelf. If the shop has sections, a section button takes the place of this box. Scan every item on the shelf once.",
      },
      "magaza-bolumleri": {
        s: "Counting the shop section by section",
        c: "Two full counts are not added up: the last one counts. To count the shop in parts, open **Stock count**, press **Start a count**, then **Section count**. You choose the section from a list, you never type it: with no sections yet, **Section 1**, **Section 2** and **Section 3** are ready; otherwise yours are listed, with one button below such as **Add new section: Section 4**. Keep one number for one place. Different sections are added up (5 and 4 make 9); counting the same section again only changes that section's amount, and what you do not count stays as it is. The chosen section stays on the screen while you scan; tap it when you move to another shelf and pick or add another. Nothing is recorded while the list is open. Adding works without internet too.",
      },
      "sayim-bitir": {
        s: "Finishing a count",
        c: "When everyone has stopped scanning press **Finish**, then **Finish count**. The window shows which devices scanned and whether any scans are still waiting. The count then goes to the till and an admin or manager approves it; stock changes only after that. Scans that arrive late are recorded until the count is approved; after that they are refused, so first check that every phone says **All scans sent**.",
      },
      "mal-kabul": {
        s: "Receiving a delivery into stock",
        c: "Open **Goods receipt** and press **New goods receipt**. Choose where the stock came from: **Import** asks for the declaration number, **Supplier** for the invoice number and the supplier's name, **Correction** for the reason. Press **Start receipt**, scan every item, then **Complete**. When the till has taken it in, the status says **Applied** and stock goes up. If the number was used before you get a warning; for one invoice arriving in several deliveries choose **Start anyway**.",
      },
      "mal-kabul-dosya": {
        s: "Adding a packing list from a file",
        c: "On an open receipt press **Add from file**: **Download template**, fill in the barcode (or SKU) and the quantity, then **Choose file**. You see a preview first, and rows with problems are listed with the reason. Quantities from the file already count as received: don't scan the same items again, because scans are added on top. If less arrived press **Undo this file**, correct the quantity and add the file again. Files can be added and undone only while the receipt is open.",
      },
      "stok-cikisi": {
        s: "Items that are damaged, lost or sent back",
        c: "Open **Stock removal**, press **New stock removal** and choose the reason: **Damaged**, **Lost**, **Returned to supplier**, **Store use**, **Sample** or **Other**. Lost and Other need a note. Scan the items and tell an admin or manager: they complete the removal. Don't open one for items you sold; the till takes those off stock by itself.",
      },
      "depo-transferi": {
        s: "Moving stock from the stockroom to the shop floor",
        c: "Open **Stock transfer**, press **Start transfer**, choose **From** and **To**, scan what you move, then press **Complete**. Total stock stays the same, only the place changes. Sales always come off the shop floor, so record what you bring out to the shelves as a transfer.",
      },
      "acilis-sayimi": {
        s: "The store's first count (opening count)",
        c: "For the first count choose **Full count** and tick **Opening count**; an admin or manager does this. The till's stock is set from it and its difference isn't treated as a loss. It is done once, on the shop floor only. If you started a normal count by mistake, press **Make it the opening count** before approving. If the first approved count isn't the opening count, this option and loading from a file are closed.",
      },
      "sayim-dosya": {
        s: "Loading the opening count from a file",
        c: `While the opening count is running choose **Load counts from a file**: **Download template**, fill it in, **Choose file**. Each row has a barcode or SKU, a quantity and the time it was counted. You see a preview first, and rows with problems are listed with the reason. At most ${DOSYA_MB} MB and ${en(SAYIM_DOSYA_SATIR_EN_COK)} rows. While the count is still running, **Undo this file** takes a wrong file back out.`,
      },
      "sayim-onay": {
        s: "Approving a count",
        c: "When the difference is ready open **Stock count** and press **Review and approve**. Look at **With a difference** and **May be counted twice** first; if something looks wrong, **Reopen count** and have it scanned again. If a goods receipt, stock removal or transfer was completed after the scanning you are asked “Are these goods included in the counted figures?”; each answer shows how many will be left. You must choose what happens to products that weren't counted: **Keep** leaves their stock, **Set to zero** clears it. **Approve** changes stock at the till; **Withdraw** works until the till applies it. Only administrators see the value of the difference.",
      },
      bolumler: {
        s: "Seeing the shelves in 3D and picking a section",
        c: "**Sections** shows the sections of the shop and the stockrooms together: choose the place at the top, then tap a shelf or its name in the view. Its last count, amount, **Count this section**, **Rename** and **Products inside** open next to it (below it on a phone). Boxes show the amount: the fullest section has a full shelf. The pallet on the floor is stock with no known section. Drag sideways to turn the view and use the buttons to zoom. Shelves are laid out in the order of their names, not where they stand in the shop.",
      },
      "magaza-bolum-adlari": {
        s: "Shop sections: names and approval",
        c: "Rename a section in **Sections** (Section 1 to Aisle 1): what was counted stays in it and the new name shows everywhere. **Archive** unused sections there; stock does not change. Approval only changes the counted sections; the shop total is the sum of its sections, with sales and receipts since the last count taken into account. For a shortage sales don't explain choose **Count as missing**, **May be somewhere else, keep the total** or **Keep the old amount of this section**. A sale does not name a section, so a sold product shows how many pieces left from an unknown one until it is counted again. Leftover or negative stock of a product found in no section only clears when you count all sections in one count or choose **Set to zero** in a full count.",
      },
      "sayim-topla": {
        s: "Adding up full counts that were made separately",
        c: "The till keeps only the last full count. In **Stock count** press **Add up counts**: counts of the same place are ticked and each becomes a section you pick. If you counted a place twice, pick the same section for both or **Same place: use the later one**. The preview shows the difference; press **Add up stock** and the till applies it. Sales in between are taken off. You are asked about goods that came or went later; in the list below the answer, tick products that differ. Uncertain figures are listed. Repeating it doesn't raise stock. **Cancel count** or **Withdraw** works until the till applies it; later, leave out the wrong count and add up again, or count that section. If a product says **Not written** or the total closed by itself, read why and add up again.",
      },
      "sayim-sil": {
        s: "Deleting a count and bringing it back",
        c: "Only the primary admin can do this. In **Stock count**, press **Delete** next to a finished count. Cancel a count that is still open first, and withdraw one that is waiting for the till. A deleted count leaves the list and **Add up counts**; for 30 days you can press **Bring back** in **Deleted counts** below the list. Deleting doesn't change stock: the quantities the till wrote from that count stay. If stock is wrong, start a new count. A count whose quantities went into stock through **Add up counts** can't be deleted: clear it there and add up again first.",
      },
      "raf-notlari": {
        s: "Correct shelf notes in bulk, or move them after a transfer",
        c: "If a shelf was typed wrong in a count, open that applied count in **Stock count** and press **Change a wrong shelf note**: choose the wrong shelf and type the right one. Only products whose location still comes from that count are listed. If the goods never moved and were only transferred to the stockroom, open the transfer once the till has applied it and press **Move the shelf notes too**: the noted shelves go to the stockroom. Products still in stock at the source start unticked. Correct the count first, then move the notes. Stock and the count don't change.",
      },
      "istek-onay": {
        s: "Approving staff requests",
        c: "Staff requests about the cash report (corrections, late reports, cash taken out, closed days) wait in {yol:/panel/onaylar} in the menu, in the store's currency. Read the card, then press **Onayla** (approve) or **Reddet** (reject). If an amount in a late report is wrong, press **Düzeltip onayla** (correct and approve).",
      },
      "belge-durumu": {
        s: "A document is waiting for the till",
        c: "A completed document says **Going to the till** and changes to **Applied** when the till has taken it in. If it takes long, check that the till computer is on and online; the line says why it is waiting. If a product is not on the till, the document shows which ones: they arrive by themselves, even while the day is closed, and the document is then applied by itself. In a hurry? On the till press **Admin**, **Products**, **Refresh products**. A product without a price or not on sale is not sent to the till: correct it in Products first. Until it is applied you can **Withdraw** it; after that, correct it with a new document. If the till applied a document in training mode, its page says what happens to it when the trial ends.",
      },
      "cikis-tamamla": {
        s: "Completing a stock removal",
        c: "A removal prepared by staff shows as **Awaiting approval** in **Stock removal**. Open it, check the items, quantities and reason, and press **Complete**. If it was opened by mistake press **Cancel removal**; cancelling doesn't change stock.",
      },
      "stok-ozeti": {
        s: "What is left and what has sold out?",
        c: `**Stock summary** is the stock the till last reported: it sends it at end of day and when it applies a document, so today's sales may not be in it yet. **Low stock** lists products down to their threshold (${en(STOK_AZ_ESIGI)} or fewer left unless your store changed it), **Sold out** those with none, **Below zero** those that went under zero (often a delivery nobody scanned). Change the threshold on the product page in **Low-stock threshold**, for many products in **Products** with **Bulk change** › **Set the low-stock threshold**, or for the whole store in the **Store's low-stock threshold** box under **Low stock**; a product with 0 is never counted as low. **Download list** gives you the same list as a file. The **Training mode** tab isn't real stock. Only administrators see the value of the stock.`,
      },
      depolar: {
        s: "Tracking the stockroom separately",
        c: "Open **Stockrooms** and add the place with **New stockroom**. From then on a goods receipt asks **Receive into**, a stock removal **Take from** and a count **Location to count**. Sales always come off the shop floor; move stock out to the shelves with a stock transfer. A stockroom with stock or an open document can't be archived. The screen shows only while Stockrooms is turned on in the branch settings.",
      },
      "bolum-sec": {
        s: "Choosing a shelf or section while scanning",
        c: "If the stockroom is split into sections, the scan screen and the camera window show a **Section** button. Choose the section you're putting goods into or taking them from, then scan; change the section before you move to another shelf. If you scanned into the wrong one, use **Change section** on the row while the document is open, or **Move to another section** for all of them. If you don't know the section, leave it at **No section**: the quantity is still right. When receiving into a stockroom with no sections yet, you can choose a ready one such as **Section 1**.",
      },
      "bolum-tasi": {
        s: "Moving stock from one section to another",
        c: "Open it with **Move between sections** on the Stock transfer screen, or from Find product. Choose **From** and **To**, then scan: from No section one scan selects all of it; for one by one, choose **1 piece**. **Filter** by a shelf typed in a count and what was counted there comes selected. A half-done selection is offered next time. Finished moves are under **Past moves**. **Move** changes the sections, not the stockroom total or till. If there's no answer, press **Try again**; it isn't saved twice. You can't move stock during a count or while the product's document is waiting for the till; in a section count, managers can use the sections that aren't in it. If the sections add up to more than the stockroom, move the product from the right section to **No section** on the same screen.",
      },
      "bolum-sayimi": {
        s: "Counting only some sections of a stockroom",
        c: "In {yol:/panel/magaza/sayim} press **Start a count**, then **Section count**: tick the sections you'll count today, the others don't change. A stockroom with no sections yet shows the first three ready. Complete open transfers first. Answer **Which section are you counting?** before you scan, and change the section when you move to another shelf. When a shelf is finished press **Done**; for a forgotten shelf use **Add a section**. When you finish, answer **Empty** or **Not counted** for every section without scans: a section that wasn't counted stays as it is. If **Products to count again from zero** appears, scan them again in all sections of this count. While counting, always choose the section for goods coming in or going out. Managers can still move stock between the other sections.",
      },
      "bolum-sayimi-onay": {
        s: "Approving a section count",
        c: "Stock without a section is placed where it was counted first; the total only changes by **Extra** and **Missing**. For products not found, **Not here, move to No section** is recommended: they may turn up in another section. If a product that is also on record elsewhere goes up, add that section to the count or tick that you checked. If goods came in or went out after the scanning, you are asked whether that was before the count; each answer shows how many will be left. If an answer is not enough, choose **Count again** or **Leave out of this count**. If all sections were counted, choose **Count as missing** or **Leave in No section** for what is left. Sections that weren't counted don't change.",
      },
      "depo-bolumleri": {
        s: "Splitting the stockroom into shelves and sections",
        c: "In **Sections**, choose the stockroom at the top and type the names; for many shelves use **Add several sections**. Place stock already there with the section's **Place products**, or from **Shelves typed in counts**: the total stays the same. Order for the first day: count only the shop floor in the opening count; then count each stockroom, section by section, and take nothing out until the count is finished. If you already counted stockroom goods with the shop floor, don't count them again, that would double them: use a stock transfer. Scan later goods into their section when received. A product counted in one section is set to zero in the sections where you didn't scan it; the panel lists these before approval. Find product and Stock summary show how many are in which section.",
      },
      kacak: {
        s: "The report on missing stock",
        c: "The leakage report ({yol:/panel/raporlar/kacak} in the menu) compares approved counts with the stock the till expected, at purchase cost. Short means missing stock; over is often a delivery nobody scanned. The opening count isn't in it, nor are counts made in training mode; once the trial ends and a count becomes real stock, it appears in the month it was made. Products without a purchase cost are listed but not valued.",
      },
      urunler: {
        s: "Adding and editing products",
        c: "Open **Products** and press **New product**: the name and price are required; add the barcode too, so the till can scan it. **List price** is the price before a discount; leave it empty for no discount. When **Active** is off the till doesn't sell the item. **Archive** what you no longer sell: it isn't deleted, and **Unarchive** brings it back. Only administrators see and enter the purchase cost.",
      },
      cesitler: {
        s: "Colours and sizes",
        c: `Each colour and size is its own product with its own barcode, price and stock. The **Group code** ties them together: give every colour and size of one item the same code. Enter the colour and size under **Attributes** (at most ${en(NITELIK_EN_COK)}). **Variants in the same group** on the product page, Find product and **Other colours and sizes** at the till all use this code.`,
      },
      "toplu-fiyat": {
        s: "Changing many prices at once",
        c: "In **Products** filter and select the items, then **Bulk change**: **Set the price**, **Raise or lower by a percentage**, **Discount** or **Remove the discount**. A discount keeps the list price and lowers the sale price. **Preview** shows the old and new prices; nothing changes until you apply it. New prices reach the till by themselves.",
      },
      etiket: {
        s: "Printing shelf and product labels",
        c: "On the {yol:/panel/magaza/etiket} screen scan products or find them by name, enter how many labels you need and print. For many products, on the {yol:/panel/magaza/urunler} screen select the items (select none to print the whole list) and press **Print labels**; a product's own page and a completed goods receipt have it too, and on the receipt you can choose **Print as many as were received**. Products without a barcode are listed in the window: the button below gives them an in-store code the till and phones can scan. A product with a price of 0 gets no label. Discounted products offer **Show the old price struck through**: that is the list price. When a price changes, print the label again, and don't shelve it before the till refreshes its products.",
      },
      "etiket-boyu": {
        s: "Label size and the roll in the label printer",
        c: "Under **Label size** choose an A4 label sheet or the roll in your label printer; if your roll isn't listed, enter its width and height in millimetres in **Your own size**. Enter the **Copies per product**; on a half-used A4 sheet enter the **First empty label**. Press **Download the PDF** and print at 100% scale. For a roll, choose the roll's size as the paper size in the print window. Try plain paper or a single label first and scan its barcode.",
      },
      "kdv-kenya": {
        s: "Choosing the store's VAT",
        c: "At the top of **Products**, in the **Store VAT** box, choose the **Default VAT rate**; it is saved as soon as you choose. If you don't choose, the till default applies (B, 16%). For a product with a different rate open **Tax authority (KRA) fields** on the product form and pick its **Tax code**: B standard rate, C zero-rated, A exempt. Ask your accountant which rate each product needs.",
      },
      "kdv-turkiye": {
        s: "Choosing the store's VAT",
        c: "At the top of **Products**, in the **Store VAT** box, choose the **Default VAT rate**; it is saved as soon as you choose. Until you choose, products without their own rate aren't sent to the till. For a product with a different rate pick its **VAT rate** on the product form. Ask your accountant which rate each product needs.",
      },
      "ice-aktar": {
        s: "Loading products from a file",
        c: `In **Products** press **Import**. The easiest way is to use **Download catalogue (.xlsx)**, edit the file and upload it again. Each row needs a SKU or a barcode, and a new product needs a name and a price. An empty cell keeps the value; type - to remove it. You see what will change first, and nothing is written until you apply it. Products not in the file stay as they are. At most ${DOSYA_MB} MB and ${en(ICE_AKTARMA_EN_COK)} rows. **Undo this import** takes back only the latest import, within ${en(ICE_GERI_ALMA_GUN)} days; products changed since then, and new products already in a stock document, stay as they are. If the file set purchase costs, only an administrator can undo it.`,
      },
      bugun: {
        s: "What is on the Today screen?",
        c: "Open {yol:/panel/bugun} in the menu; for staff and managers it opens when you sign in. It shows the day's checklists, your reminders and the **Today in the store** card. The card shows a count in progress and goods receipts in draft; admins and managers also see counts and stock removals waiting for them. Tap a line to open the document.",
      },
      "liste-doldur": {
        s: "Opening and closing checklists",
        c: `Open {yol:/panel/kontrol} in the menu, tick each item and take a photo where it asks for one; every tap is saved at once. If something is wrong write a note, an administrator sees it. Keep customers and colleagues out of the photos. The day changes at ${GUN_DONER}; a list you have started can be finished until ${LISTE_BITER}, and a past day can't be filled in later.`,
      },
      "liste-gecmis": {
        s: "What was missing on yesterday's checklist?",
        c: `The **Geçmiş** (history) tab of {yol:/panel/kontrol} shows staff the last ${en(STAFF_HISTORY_DAYS)} days: who filled in the list, when, and which items are missing. It is read-only.`,
      },
      "liste-duzenle": {
        s: "Writing the store's own checklist",
        c: "Open {yol:/panel/kontrol} › **Listeler** (lists) › **Yeni liste** (new list): choose the store as the branch and add the items, times and days. The store doesn't get the cafés' shared lists, so its screen stays empty until it has its own list.",
      },
      vardiya: {
        s: "When am I working this week?",
        c: "Open {yol:/panel/vardiya} in the menu to see the whole team's week; once your shifts for the week are written, **Benim haftam** (my week) is at the top. **Önceki** and **Sonraki** go to the previous and next week, and **PDF** saves the rota to your phone. If a day needs to change, tell an administrator or your manager.",
      },
      "vardiya-yaz": {
        s: "Writing the rota",
        c: "Open {yol:/panel/vardiya}. If someone isn't in the table, tap their name under **Bu hafta yazılmayanlar** (not written this week; on a phone, under that day's “yazılmayanlar”). If the boxes show S, A and İ buttons, pick one (morning, evening, day off) or choose **Elle yaz** (type by hand). By hand, type the hours in the person's day (“10-18”), or “izin” for a day off. **Geçen haftayı kopyala** (copy last week) fills the empty boxes and **Kişi ekle** (add person) adds someone without an account. **Kaydet** (save) writes the whole week; staff see it only then.",
      },
      hatirlaticilarim: {
        s: "Setting a reminder for myself",
        c: "Write your note in {yol:/panel/hatirlaticilarim}; only you see it. If you give it a time, the panel makes a sound at that time while it is open.",
      },
      "hesap-ac": {
        s: "Adding a manager or staff member to the store",
        c: "Open {yol:/panel/kullanicilar}, press **Kullanıcı ekle** (add user), choose the role and choose the store as the branch: an account without a branch can't open the store screens. Staff count, receive deliveries, prepare stock removals and look up products. A manager also approves counts and manages products and prices. Neither sees purchase costs or the value of the stock. The PIN for the till is separate and is set in the till program.",
      },
      hesabim: {
        s: "Changing my password",
        c: "Tap your name and open {yol:/panel/hesap}. Your name is at the bottom of the menu; for administrators on a computer it is at the top right of the page. Change your password there and, if you like, turn on two-step verification.",
      },
      "menu-adlari": { s: "What do the menu names mean?", c: "The store screens are in English, but the menu and some shared screens are still in Turkish:" },
    },
    ekranAdi: {
      "/panel/bugun": "Today",
      "/panel/kasa": "Cash report",
      "/panel/onaylar": "Approvals",
      "/panel/vardiya": "Shifts",
      "/panel/kontrol": "Checklists",
      "/panel/kontrol/gecmis": "Checklist history",
      "/panel/kontrol/duzenle": "Edit checklists",
      "/panel/hatirlaticilarim": "My reminders",
      "/panel/hesap": "My account",
      "/panel/kullanicilar": "Users & roles",
      "/panel/subeler": "Branches",
      "/panel/raporlar/kacak": "Leakage report",
      "/panel/raporlar/kayip": "Loss prevention",
      "/panel": "Overview",
      "/panel/satislar": "Sales list",
      "/panel/giderler": "Expenses",
      "/panel/gelir-gider": "Income & expenses",
      [MAGAZA_SAYIM_YOLU]: "Stock count",
      [MAGAZA_MAL_KABUL_YOLU]: "Goods receipt",
      [MAGAZA_STOK_CIKISI_YOLU]: "Stock removal",
      [MAGAZA_DEPO_TRANSFERI_YOLU]: "Stock transfer",
      [MAGAZA_BOLUMLER_YOLU]: "Sections",
      [MAGAZA_DEPOLAR_YOLU]: "Stockrooms",
      [MAGAZA_URUNLER_YOLU]: "Products",
      [MAGAZA_URUN_BUL_YOLU]: "Find product",
      [MAGAZA_ETIKET_YOLU]: "Labels",
      [MAGAZA_ICE_AKTAR_YOLU]: "Import products",
      [MAGAZA_STOK_YOLU]: "Stock summary",
    },
  },
};

/**
 * Panelin ortak ekranları (Onaylar, Kontrol listeleri, Vardiya) seçili mağazanın değil kişinin dilindedir (docs/DIL.md). Dil
 * seçmeyen yönetici İngilizce mağazada Yardım'ı İngilizce okur ama bu ekranları Türkçe görür: yukarıdaki cevaplar düğmeyi Türkçe adı ve
 * karşılığıyla yazar. Ekranı İngilizce olan kişiye (English seçen; dil seçmemişse İngilizce mağazanın müdürü ve personeli) bu
 * sorular İngilizce adlarıyla çıkar. Kullanıcılar ekranı henüz Türkçe: `hesap-ac` iki okuyanda da Türkçe adı yazar
 */
const EKRANI_INGILIZCE: Pick<MagazaYardimMetinleri["soru"], "istek-onay" | "liste-gecmis" | "liste-duzenle" | "vardiya" | "vardiya-yaz"> = {
  "istek-onay": {
    s: "Approving staff requests",
    c: "Staff requests about the cash report (corrections, late reports, cash taken out, closed days) wait in {yol:/panel/onaylar} in the menu, in the store's currency. Read the card, then press **Approve** or **Reject**. If an amount in a late report is wrong, press **Correct and approve**.",
  },
  "liste-gecmis": {
    s: "What was missing on yesterday's checklist?",
    c: `The **History** tab of {yol:/panel/kontrol} shows staff the last ${en(STAFF_HISTORY_DAYS)} days: who filled in the list, when, and which items are missing. It is read-only.`,
  },
  "liste-duzenle": {
    s: "Writing the store's own checklist",
    c: "Open {yol:/panel/kontrol} › **Checklists** › **New checklist**: choose the store as the branch and add the items, times and days. The store doesn't get the cafés' shared lists, so its screen stays empty until it has its own list.",
  },
  vardiya: {
    s: "When am I working this week?",
    c: "Open {yol:/panel/vardiya} in the menu to see the whole team's week; once your shifts for the week are written, **My week** is at the top. **Previous** and **Next** go to the previous and next week, and **PDF** saves the plan to your phone. If a day needs to change, tell an administrator or your manager.",
  },
  "vardiya-yaz": {
    s: "Writing the shift plan",
    c: "Open {yol:/panel/vardiya}. If someone isn't in the table, tap their name under **Not planned this week** (on a phone, under “Not planned on” that day). If the boxes show M, E and O buttons, pick one (morning, evening, off) or choose **Type it**. By hand, type the hours in the person's day (“10-18”), or “off” for a day off. **Copy last week** fills the empty boxes and **Add person** adds someone without an account. **Save** writes the whole week; staff see it only then.",
  },
};
const EN_EKRANI_INGILIZCE: MagazaYardimMetinleri = {
  ...MAGAZA_YARDIM_METINLERI.en,
  // Şube menüsünün İngilizcesi (kabuk-metin.ts)
  oburSubeNotu: "To read the help for another branch, choose that branch or All branches in the branch menu.",
  soru: { ...MAGAZA_YARDIM_METINLERI.en.soru, ...EKRANI_INGILIZCE },
};

/** Yardım'ın dilindeki metin (tanınmayan dil Türkçe); `ekranDili`: panelin ortak ekranlarının dili (`istekDili`: kişinin seçimi, yoksa kilitli olduğu şubenin dili, yoksa Türkçe) */
export function magazaYardimMetinleri(dil: string | null | undefined, ekranDili: SubeDili = "tr"): MagazaYardimMetinleri {
  if (dil === "en" && ekranDili === "en") return EN_EKRANI_INGILIZCE;
  return MAGAZA_YARDIM_METINLERI[dil === "en" ? "en" : "tr"];
}
