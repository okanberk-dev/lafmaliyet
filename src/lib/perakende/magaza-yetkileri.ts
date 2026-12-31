/**
 * Mağaza şubesinde kim ne görür, ne yapar (KP-56): rol × ekran × eylem tablosunun TEK KAYNAĞI. Saf: veritabanına ve Next'e
 * bağlı değil.
 *
 * Tablo yetenek eşlemesini (src/lib/roles.ts › CAPABILITIES, `canOpen`) TEKRARLAMAZ: her satır yalnız hangi yeteneğe (ve
 * ekransa hangi yola) bağlı olduğunu söyler, hücreler `can`/`canOpen`'dan türetilir. Yetenek eşlemesi değişince tablo da
 * kendiliğinden değişir; örnek: sahip "ürün ve fiyatı yalnız yönetici yönetsin" derse (plan §9 soru 13) `katalog.yonet`
 * satırından müdür çıkar, tablonun Ürünler, ürün yazımı, fiyat ve içe aktarma satırları müdürde ✗ olur. Sayfa kapısının
 * argümanı, sunucu eyleminin `requireCan`'ı ve veri katmanının kapısı tabloyla testle bağlı (tests/magaza-yetkileri.test.ts,
 * tests/magaza-yetkileri-db.test.ts).
 *
 * Belgedeki iki tablo (docs/MAGAZA-STOK.md › Kim ne görür, ne yapar) buradan üretilir ve testle kodla aynı tutulur:
 * `yetkiTablosuMarkdown` (rol × ekran × eylem; Bugün'ün mağaza kartı dahil) ve `altMenuTablosuMarkdown` (telefon alt menüsü).
 *
 * Dört kişi: yönetici, müdür (kendi şubesi), personel (kendi şubesi) ve şubesiz personel. Şubesiz personel hiçbir mağaza
 * ekranını ve eylemini kullanamaz: mağaza kapısı onu veri katmanına inmeden boş durumla karşılar (`magazadaSubesiz`). Yurt
 * dışı ya da perakende şubenin personeli şubesiz kalamaz (kural a–d: `subesizKalamaz`, `subesizHesapRet`, `seciciSubeleri`,
 * `personelSubesiKapali`; docs/SUBE.md › Personel hesabının şubesi).
 */

import type { Role } from "../constants";
import type { Dil } from "../dil";
import { can, canOpen, isAdmin, type Capability } from "../roles";
import { subeMetin } from "../sube-metin";
import { kimlikZorunlu, type SubeTipi } from "../sube-tipi";

import {
  MAGAZA_BOLUMLER_ARASI_YOLU,
  MAGAZA_BOLUMLER_YOLU,
  MAGAZA_DEPO_TRANSFERI_YOLU,
  MAGAZA_DEPOLAR_YOLU,
  MAGAZA_ETIKET_YOLU,
  MAGAZA_ICE_AKTAR_YOLU,
  MAGAZA_MAL_KABUL_YOLU,
  MAGAZA_SAYIM_YOLU,
  MAGAZA_STOK_CIKISI_YOLU,
  MAGAZA_STOK_YOLU,
  MAGAZA_URUN_BUL_YOLU,
  MAGAZA_URUNLER_YOLU,
  sayimToplaYolu,
} from "./magaza-ekranlari";
import { magazaHesapMetni } from "./magaza-yetkileri-metin";

/** Bugün ekranı (mağaza kartı satırının yolu; ekran mağaza yolunda değil, kafeyle ortak) */
export const BUGUN_YOLU = "/panel/bugun";

// ---------------------------------------------------------------- Kişiler

/** Tablonun sütunları */
export const MAGAZA_KISILERI = ["yonetici", "mudur", "personel", "subesiz"] as const;
export type MagazaKisisi = (typeof MAGAZA_KISILERI)[number];

export const MAGAZA_KISI_ADI: Readonly<Record<MagazaKisisi, string>> = {
  yonetici: "Yönetici",
  mudur: "Müdür (kendi şubesi)",
  personel: "Personel (kendi şubesi)",
  subesiz: "Şubesiz personel",
};

/** Sütunun örnek kişisi: hücre bu rol ve şubeyle türetilir (müdür ve personel kendi mağazasında) */
export const MAGAZA_KISI_ORNEGI: Readonly<Record<MagazaKisisi, { role: Role; branchId: string | null }>> = {
  yonetici: { role: "admin", branchId: null },
  mudur: { role: "manager", branchId: "magaza" },
  personel: { role: "staff", branchId: "magaza" },
  subesiz: { role: "staff", branchId: null },
};

/**
 * Mağaza ekranı ve eylemi için şubesiz mi: yönetici değil ve hesabında şube yok. Mağaza kapıları (sayfa: magazaKapisi,
 * urunKapisi; veri katmanı: stok belgesinin `kisiKapisi`, kataloğun `kapi`) bu kişiyi şubeyi okumadan reddeder; menü ve alt
 * menü ona mağaza öğesi göstermez. Müdür hep şubelidir (şubesiz müdürün oturumu yok: src/lib/roles.ts › managerWithoutBranch)
 */
export function magazadaSubesiz(k: { role: Role; branchId?: string | null }): boolean {
  // yönetici-kapsamı: muaf şubelerle sınırlı yönetici de şubesiz sayılmaz: şubeleri oturumunda
  return !isAdmin(k.role) && !k.branchId;
}

/**
 * Menünün (kenar çubuğu, çekmece, komut paleti, telefon alt menüsü) gördüğü şube özellikleri: mağaza ekranlarında şubesiz
 * kişide `stok` yok, yani mağaza öğeleri hiçbir kapsamda görünmez (src/lib/perakende/magaza-ekranlari.ts › magazaEkraniAcik
 * stok ister). Başka hiçbir öğe stok özelliğine bağlı değil: kafenin menüsü aynı. Şubeli kişide liste olduğu gibi döner
 */
export function menuOzellikleri<T extends string>(features: readonly T[], subesiz: boolean): readonly T[] {
  return subesiz ? features.filter((f) => f !== "stok") : features;
}

// ---------------------------------------------------------------- Tablo

export type YetkiSatirTuru = "ekran" | "eylem" | "kayit" | "kasa";

export interface YetkiSatiri {
  /** Satırın kimliği (testler ve belge bununla anar) */
  id: string;
  tur: YetkiSatirTuru;
  /** Satırın adı (belgede ve testte) */
  ad: string;
  /** Ekran satırının yolu: proxy'nin kuralı `canOpen` (alt sayfaları dahil). Mağaza yolu ya da Bugün (mağaza kartı) */
  yol?: string;
  /** Satırın yetenekleri: biri yeterli. Kasa satırında yok */
  yetenek?: readonly Capability[];
  /** Ek kural: yetenekten başka yalnız yönetici (alış maliyeti; para değeri) */
  yalnizYonetici?: true;
  /** Kimse yapamaz: eylem reddeder (şubesiz kayıt kuralı) */
  kimse?: true;
  /** Satırın sunucu eylemleri (src/server/actions/*): `requireCan`'ları satırla aynı ya da gevşek, asıl kural veri katmanında */
  eylemler?: readonly string[];
  /** Hücrenin açıklaması: izinli hücrede "kör sayım", izinsiz hücrede "eylem reddeder" gibi */
  not?: Partial<Record<MagazaKisisi, string>>;
  /** Sahibin kararı bekleyen ya da başka işe kalan (S13, S16): belgede satırın sonunda */
  soru?: string;
}

/**
 * Tablonun satırları (KP-56; plan satırı ve kararlar: docs/MAGAZA-STOK.md). Ekranlar (E), eylemler (A), kayıt kuralı (K) ve
 * kasanın satırı. Eylem adları sunucu eylemleridir; her mağaza eylemi en az bir satırda (testle).
 */
export const MAGAZA_YETKI_TABLOSU: readonly YetkiSatiri[] = [
  // ---- Ekranlar
  {
    id: "sayim",
    tur: "ekran",
    ad: "Sayımlar, sayım aç, sayım ekranı",
    yol: MAGAZA_SAYIM_YOLU,
    yetenek: ["stok.say"],
    eylemler: ["stokBelgeleriniListele", "stokBelgesiniGetir", "stokSayimCihazlari"],
    not: { personel: "kör sayım" },
  },
  {
    id: "sayim-dosya",
    tur: "ekran",
    ad: "Dosyadan açılış sayımı",
    yol: `${MAGAZA_SAYIM_YOLU}/[id]/dosya`,
    yetenek: ["stok.onay"],
  },
  { id: "mal-kabul", tur: "ekran", ad: "Mal kabul: liste, aç, belge", yol: MAGAZA_MAL_KABUL_YOLU, yetenek: ["stok.say"] },
  { id: "stok-cikisi", tur: "ekran", ad: "Stok çıkışı: liste, aç, belge", yol: MAGAZA_STOK_CIKISI_YOLU, yetenek: ["stok.say"], not: { personel: "tamamlayamaz" } },
  // İç depolar (yalnız İç depolar özelliği açıkken menüde ve sayfada): transfer herkesin, Depolar yetkilinin
  { id: "depo-transferi", tur: "ekran", ad: "Depo transferi: liste, aç, belge", yol: MAGAZA_DEPO_TRANSFERI_YOLU, yetenek: ["stok.say"] },
  { id: "bolumler-arasi", tur: "ekran", ad: "Bölümler arası taşıma: bölümdeki ürünler ve adetleri, geçmiş taşımalar", yol: MAGAZA_BOLUMLER_ARASI_YOLU, yetenek: ["stok.say"], eylemler: ["magazaBolumdekiler", "magazaTasimadaAra", "magazaBolumTasimalari", "magazaBolumTasimasininUrunleri"], not: { personel: "açık sayımın kapsamındaki üründe gizli" } },
  {
    id: "urunler",
    tur: "ekran",
    ad: "Ürünler: liste, yeni ürün, ürün ve geçmişi",
    yol: MAGAZA_URUNLER_YOLU,
    yetenek: ["katalog.yonet"],
    not: { yonetici: "alış maliyetiyle", mudur: "alış maliyetsiz" },
    soru: "S13: müdür kendi mağazasının ürününü yönetsin mi (bugün evet)",
  },
  {
    id: "ice-aktar",
    tur: "ekran",
    ad: "Ürünleri içe aktar",
    yol: MAGAZA_ICE_AKTAR_YOLU,
    yetenek: ["katalog.yonet"],
    not: { mudur: "alış maliyeti sütunu yazılmaz" },
    soru: "S13: müdür maliyetsiz içe aktarsın mı (bugün evet)",
  },
  {
    id: "urun-bul",
    tur: "ekran",
    ad: "Ürün bul",
    yol: MAGAZA_URUN_BUL_YOLU,
    yetenek: ["stok.say"],
    eylemler: ["magazaUrunBul", "magazaUrunKarti", "magazaUrunAdlaBul"],
  },
  // KP-52: yalnız Raf ve ürün etiketi özelliği açıkken; ürünü Ürün bul'un eylemleriyle arar
  { id: "etiketler", tur: "ekran", ad: "Etiketler: okut ya da bul, kaç etiket, bas", yol: MAGAZA_ETIKET_YOLU, yetenek: ["katalog.yonet"] },
  {
    // KP-24a: kasanın son stok özeti (kalan, tükenen, eksiye düşen, son sayım); para değeri yalnız yöneticide ("deger" satırı)
    id: "stok",
    tur: "ekran",
    ad: "Stok özeti: kalan, tükenen, eksiye düşen, son sayım",
    yol: MAGAZA_STOK_YOLU,
    yetenek: ["stok.onay"],
    not: { yonetici: "değerle", mudur: "değersiz" },
  },
  { id: "depolar", tur: "ekran", ad: "Depolar: liste, yeni depo, arşiv", yol: MAGAZA_DEPOLAR_YOLU, yetenek: ["stok.onay"], eylemler: ["magazaDepolariListele"] },
  { id: "magaza-bolumleri", tur: "ekran", ad: "Bölümler: üç boyutlu görünüm; mağazanın bölümleri, son sayım, ürün ve adet", yol: MAGAZA_BOLUMLER_YOLU, yetenek: ["stok.onay"] },
  { id: "sayim-topla", tur: "ekran", ad: "Önceki sayımları toplama: bölümler ve toplam, stoğu toplama getirmek", yol: sayimToplaYolu(), yetenek: ["stok.onay"], eylemler: ["sayimToplamasiOnizle", "sayimlariTopla"] },
  { id: "depo-bolumleri", tur: "ekran", ad: "Bölümler: deponun bölümleri, ürün ve adet", yol: MAGAZA_BOLUMLER_YOLU, yetenek: ["stok.onay"], eylemler: ["magazaDepoBolumleriListele"] },
  {
    // Karar 5: mağazanın Bugün'ü (src/app/panel/bugun/today-magaza.tsx; yabancı para birimli mağazada da açık, parasız)
    id: "bugun",
    tur: "ekran",
    ad: "Bugün: mağaza kartı (süren sayım, taslak mal kabul; onay bekleyen sayım ve stok çıkışı, az kalan ürünler)",
    yol: BUGUN_YOLU,
    yetenek: ["stok.say"],
    not: { yonetici: "onay bekleyenlerle", mudur: "onay bekleyenlerle", personel: "yalnız kendi işleri (kör)", subesiz: "kart yok" },
  },
  // ---- Eylemler
  {
    id: "sayim-say",
    tur: "eylem",
    ad: "Sayım aç (tam, kategori, bölüm), okut, elle adet, sayımı bitir",
    yetenek: ["stok.say"],
    eylemler: ["magazaSayimiAc", "stokBelgesiAc", "stokOkutmalariGonder", "stokAdetDuzelt", "stokSayiminiBitir"],
  },
  {
    id: "barkod-duzelt",
    tur: "eylem",
    ad: "Yanlış okutulan barkodu ya da ürünü açık belgede doğru ürüne geçir, düzeltmeyi geri al",
    yetenek: ["stok.say"],
    eylemler: ["magazaDuzeltmeUrunleri", "magazaDuzeltmeKaynagi", "magazaBarkodDuzeltmesiniOnizle", "magazaBarkoduDuzelt", "magazaBarkodDuzeltmesiniGeriAl"],
  },
  { id: "acilis", tur: "eylem", ad: "Açılış sayımı aç, sayımı açılış sayımına çevir", yetenek: ["stok.onay"], eylemler: ["magazaSayimiAc", "stokSayiminiAcilisaCevir"] },
  { id: "acilis-isareti", tur: "eylem", ad: "Uygulanmış ilk tam sayımı açılış sayımı olarak işaretle", yetenek: ["stok.onay"], yalnizYonetici: true, eylemler: ["stokSayiminiAcilisIsaretle"] },
  { id: "beklenen", tur: "eylem", ad: "Beklenen miktar, fark listesi, kasanın bekleme nedeni", yetenek: ["stok.onay"], eylemler: ["stokBelgesiniGetir"] },
  {
    id: "onay",
    tur: "eylem",
    ad: "Sayımı onayla (sayılmayanlar kararı), saymaya devam, iptal, geri çek",
    yetenek: ["stok.onay"],
    eylemler: ["stokSayiminiOnayla", "stokSayimBelgesiniYanitla", "stokSaymayaDevam", "stokIptalOzeti", "stokBelgesiniIptalEt", "stokBelgesiniGeriCek"],
  },
  { id: "sayim-sil", tur: "eylem", ad: "Biten sayımı sil, 30 gün içinde geri al", yetenek: ["stok.onay"], yalnizYonetici: true, eylemler: ["stokSayiminiSil", "stokSayiminiGeriAl"], not: { yonetici: "yalnız asıl yönetici" } },
  {
    id: "dosyadan-acilis",
    tur: "eylem",
    ad: "Açılış sayımını dosyadan yükle, geri al",
    yetenek: ["stok.onay"],
    eylemler: ["magazaSayimDosyasiOnizle", "magazaSayimDosyasiYukle", "magazaSayimDosyalari", "magazaSayimDosyasiniGeriAl"],
  },
  {
    id: "mal-kabul-yaz",
    tur: "eylem",
    ad: "Mal kabul aç, okut, dosyadan ekle ve geri al, tamamla",
    yetenek: ["stok.say"],
    eylemler: [
      "stokBelgesiAc",
      "stokOkutmalariGonder",
      "stokBelgesiniTamamla",
      "stokTamamlamaOnizlemesi",
      "stokAyniBelgeNo",
      "magazaMalKabulDosyasiOnizle",
      "magazaMalKabulDosyasiYukle",
      "magazaMalKabulDosyalari",
      "magazaMalKabulDosyasiniGeriAl",
    ],
  },
  { id: "cikis-yaz", tur: "eylem", ad: "Stok çıkışı aç, okut", yetenek: ["stok.say"], eylemler: ["stokBelgesiAc", "stokOkutmalariGonder"] },
  { id: "cikis-tamamla", tur: "eylem", ad: "Stok çıkışını tamamla", yetenek: ["stok.onay"], eylemler: ["stokBelgesiniTamamla"] },
  {
    // Toplam stok değişmez: mal kabulün kuralı (sayan tamamlar); kaynakta bilinenden fazlası uyarısı yalnız yetkiliye (kör sayım)
    id: "transfer-yaz",
    tur: "eylem",
    ad: "Depo transferi aç, okut, tamamla",
    yetenek: ["stok.say"],
    eylemler: ["stokBelgesiAc", "stokOkutmalariGonder", "stokBelgesiniTamamla", "stokTamamlamaOnizlemesi"],
    not: { personel: "kaynak uyarısını görmez" },
  },
  { id: "yer-sec", tur: "eylem", ad: "Mal kabulde, çıkışta ve sayımda yer seçmek", yetenek: ["stok.say"], eylemler: ["stokBelgesiAc", "magazaSayimiAc"] },
  { id: "depo-yonet", tur: "eylem", ad: "Depo ekle, düzenle, arşivle, arşivden çıkar", yetenek: ["stok.onay"], eylemler: ["magazaDepoKaydet", "magazaDepoArsivle", "magazaDepoGeriAl"] },
  { id: "bolum-sec", tur: "eylem", ad: "Okuturken deponun bölümünü seçmek ve belgede değiştirmek", yetenek: ["stok.say"], eylemler: ["stokOkutmalariGonder", "magazaOkutmaBolumuDegistir"], not: { personel: "bölümde kaç adet olduğunu görmez" } },
  { id: "bolum-tasi", tur: "eylem", ad: "Stoğu deponun bölümleri arasında taşımak", yetenek: ["stok.say"], eylemler: ["magazaBolumTasi"], not: { personel: "açık sayımın kapsamındaki ürünü taşıyamaz" } },
  { id: "bolum-sayimi", tur: "eylem", ad: "Bölüm sayımına bölüm eklemek, bölümün bittiğini, boş olduğunu ya da sayılmadığını yazmak", yetenek: ["stok.say"], eylemler: ["bolumSayimiBolumleri", "bolumSayimiHicbirindeYok"], not: { personel: "kayıtlı adedi görmez" } },
  { id: "bolum-sayimi-onay", tur: "eylem", ad: "Bölüm sayımında ürünü baştan saydırmak, sayımdan çıkarmak", yetenek: ["stok.onay"], eylemler: ["bolumSayimiBastanSay", "bolumSayimindanCikar"] },
  { id: "bolum-adi-ekle", tur: "eylem", ad: "Sayımda ve depoya mal kabulde listeden yeni bölüm eklemek (adı sistem verir)", yetenek: ["stok.say"], eylemler: ["magazaBolumuEkle"], not: { personel: "adını değiştiremez, arşivleyemez" } },
  { id: "bolum-yonet", tur: "eylem", ad: "Mağaza ya da depo bölümü ekle, adını değiştir, arşivle, arşivden çıkar", yetenek: ["stok.onay"], eylemler: ["magazaDepoBolumuKaydet", "magazaDepoBolumleriniEkle", "magazaDepoBolumuArsivle", "magazaDepoBolumuGeriAl"] },
  {
    id: "urun-yaz",
    tur: "eylem",
    ad: "Ürün ekle, düzenle, arşivle; kategori, vergi kodu, mağazanın KDV'si ve az kalan eşiği",
    yetenek: ["katalog.yonet"],
    eylemler: ["magazaUrunuKaydet", "magazaUrunuArsivle", "magazaUrununuAc", "magazaKdvKaydet", "magazaAzVarsayilaniKaydet"],
    not: { mudur: "kendi mağazasının" },
    soru: "S13: plan varsayımı \"bugün Asil'in yöneticisi\"; kod müdüre açık",
  },
  {
    id: "fiyat",
    tur: "eylem",
    ad: "Satış ve liste fiyatı, indirim, toplu fiyat",
    yetenek: ["katalog.yonet"],
    eylemler: ["magazaUrunuKaydet", "magazaTopluOnizle", "magazaTopluUygula"],
    not: { mudur: "kendi mağazasının (kafede fiyat yalnız yöneticinin)" },
    soru: "S13: müdür fiyat yazsın mı, yalnız önersin mi",
  },
  // KP-52: PDF ucu (src/app/api/magaza/etiket/route.ts) aynı yeteneği ister
  { id: "etiket", tur: "eylem", ad: "Etiket bas, barkodsuz ürüne mağaza içi kod ver", yetenek: ["katalog.yonet"], eylemler: ["magazaEtiketOzeti", "magazaIciKodlariVer"] },
  {
    id: "ice-aktarma",
    tur: "eylem",
    ad: "Ürünleri dosyadan içe aktar, aktarmayı geri al",
    yetenek: ["katalog.yonet"],
    eylemler: [
      "magazaIceAktarmaOnizle",
      "magazaIceAktarmaYenidenOnizle",
      "magazaIceAktarmaUygula",
      "magazaIceAktarmaGeriAlOnizle",
      "magazaIceAktarmaGeriAl",
      "magazaIceAktarmaDosyasi",
    ],
    not: { mudur: "alış maliyeti sütunu yazılmaz" },
  },
  { id: "maliyet", tur: "eylem", ad: "Alış maliyetini görmek ve yazmak", yetenek: ["katalog.yonet"], yalnizYonetici: true },
  {
    id: "stok-adedi",
    tur: "eylem",
    ad: "Son bilinen stok adedi (Ürün bul, Ürünler)",
    yetenek: ["stok.say", "katalog.yonet"],
    eylemler: ["magazaUrunBul", "magazaUrunKarti", "magazaUrunAdlaBul"],
    not: { personel: "açık sayımın kapsamındaki üründe gizli" },
    soru: "S16: kör sayımda kapsam dışındaki ürünün adedi personele açık (bugün açık)",
  },
  {
    id: "depo-dagilimi",
    tur: "eylem",
    ad: "Stoğun yerlere dağılımı (Stok özeti, Ürün bul)",
    yetenek: ["stok.say", "katalog.yonet"],
    eylemler: ["magazaUrunBul", "magazaUrunKarti", "magazaUrunAdlaBul"],
    not: { personel: "açık sayımın kapsamındaki üründe gizli" },
  },
  {
    id: "son-yer",
    tur: "eylem",
    ad: "Ürünün son bilinen yeri (Ürün bul'un kartı)",
    yetenek: ["stok.say", "katalog.yonet"],
    eylemler: ["magazaUrunBul", "magazaUrunKarti"],
    not: { personel: "kör sayımda da görünür, miktar yok" },
  },
  {
    id: "raf-notu-toplu",
    tur: "eylem",
    ad: "Transferden sonra raf notlarını taşımak, uygulanmış sayımda yanlış raf notunu değiştirmek",
    yetenek: ["stok.onay"],
    eylemler: ["magazaRafNotlari", "magazaRafNotlariniTasi", "magazaSayimRafNotlari", "magazaSayimRafNotunuDegistir"],
  },
  { id: "yer-duzelt", tur: "eylem", ad: "Ürünün yerini düzeltmek ve yazmak (Ürün bul)", yetenek: ["stok.say"], eylemler: ["magazaUrunYeriKaydet"], not: { personel: "sayım sürerken de; stok değişmez" } },
  {
    id: "deger",
    tur: "eylem",
    ad: "Farkın ve stoğun para değeri",
    yetenek: ["stok.onay"],
    yalnizYonetici: true,
    not: { yonetici: "alış maliyetiyle; stoğunki Stok özeti'nde, farkınki sayım onayında" },
  },
  // ---- Kasa ve kayıt
  { id: "kasiyer", tur: "kasa", ad: "Kasiyerin satış ekranında stok adedi (S16)" },
  {
    id: "subesiz-hesap",
    tur: "kayit",
    ad: "Mağaza ya da yurt dışı şubenin hesabını şubesiz kaydetmek, şubesini boşaltmak",
    kimse: true,
    not: { yonetici: "eylem reddeder" },
  },
];

// ---------------------------------------------------------------- Telefon alt menüsü (Karar 7)

/**
 * Telefon alt menüsü mağaza şubesinde (src/components/panel/nav.ts › bottomNavFor; testle aynı): Türk lirası mağaza ve
 * yabancı para birimli (KES) mağaza. Sayım ilk hücrede; personelde ve müdürde Ürün bul ve Mal kabul; Bugün mağazada parasız
 * olduğu için KES'te de açık (Karar 5), Kasa raporu (P8a), Genel bakış (P10a) ve Onaylar (0.136.0) şubenin para biriminde olduğu için
 * KES'te de. Hücre sayısı rolün hücre sayısı: boş hücre yok (kapalı ekranın yerine çekmecedeki günlük ekran: Vardiya).
 * Yöneticide asistan açıkken Genel bakış çıkar, Asistan girer.
 * Şubesiz personel mağaza şubesini seçemez (kural b); seçmiş olsa da menüsünde mağaza öğesi yok (menuOzellikleri)
 */
export const MAGAZA_ALT_MENUSU: Readonly<Record<MagazaKisisi, { try: string; kes: string }>> = {
  yonetici: {
    try: "Sayım, Genel bakış, Bugün, Kasa, Tümü (asistanla: Sayım, Bugün, Asistan, Kasa, Tümü)",
    kes: "Sayım, Genel bakış, Bugün, Kasa, Tümü (asistanla: Sayım, Bugün, Asistan, Kasa, Tümü)",
  },
  mudur: { try: "Sayım, Ürün bul, Mal kabul, Bugün, Onaylar", kes: "Sayım, Ürün bul, Mal kabul, Bugün, Onaylar" },
  personel: { try: "Sayım, Ürün bul, Mal kabul, Bugün, Kasa", kes: "Sayım, Ürün bul, Mal kabul, Bugün, Kasa" },
  subesiz: { try: "mağaza hücresi yok (mağazayı seçemez)", kes: "mağaza hücresi yok (mağazayı seçemez)" },
};

/** Alt menünün belgedeki tablosu (markdown): docs/MAGAZA-STOK.md'deki tablo bununla aynı olmalı (test) */
export function altMenuTablosuMarkdown(): string {
  const satir = (h: readonly string[]) => `| ${h.join(" | ")} |`;
  return [
    satir(["Kişi", "Türk lirası mağaza", "Yabancı para birimli mağaza (KES)"]),
    satir(["---", "---", "---"]),
    ...MAGAZA_KISILERI.map((k) => satir([MAGAZA_KISI_ADI[k], MAGAZA_ALT_MENUSU[k].try, MAGAZA_ALT_MENUSU[k].kes])),
  ].join("\n");
}

/** Kasanın satırının hücresi: panelde kod yok, kasiyerin rolleri AsilPOS'ta */
export const KASA_HUCRESI = "kasa (AsilPOS rolleri)";

/**
 * Hücre izinli mi: satırın yeteneklerinden biri (`can`), ekransa yolu (`canOpen`), ek kural (yalnız yönetici). Şubesiz kişi
 * hiçbir mağaza satırında izinli değil; kasa ve kayıt satırı panelde kimseye açık değil
 */
export function izinli(satir: YetkiSatiri, kisi: MagazaKisisi): boolean {
  if (satir.tur === "kasa" || satir.kimse) return false;
  const k = MAGAZA_KISI_ORNEGI[kisi];
  if (magazadaSubesiz(k)) return false;
  // yönetici-kapsamı: muaf tablonun örnek kişisi (sınırlı yönetici kendi mağazasında yönetici sütunuyla aynı)
  if (satir.yalnizYonetici && !isAdmin(k.role)) return false;
  if (satir.yol && !canOpen(k.role, satir.yol)) return false;
  return (satir.yetenek ?? []).some((y) => can(k.role, y));
}

/** Hücrenin metni: "✓", "✓ kör sayım", "✗", "✗ eylem reddeder" ya da kasanın satırı */
export function hucreMetni(satir: YetkiSatiri, kisi: MagazaKisisi): string {
  if (satir.tur === "kasa") return KASA_HUCRESI;
  const n = satir.not?.[kisi];
  const isaret = izinli(satir, kisi) ? "✓" : "✗";
  return n ? `${isaret} ${n}` : isaret;
}

const TUR_HARFI: Readonly<Record<YetkiSatirTuru, string>> = { ekran: "E", eylem: "A", kayit: "K", kasa: "A" };

/**
 * Tablonun belgedeki hâli (markdown): docs/MAGAZA-STOK.md'deki tablo bununla aynı olmalı (test). Satır başı tür harfi (E ekran,
 * A eylem, K kayıt), ad, dört hücre ve not
 */
export function yetkiTablosuMarkdown(): string {
  const bas = ["Satır", ...MAGAZA_KISILERI.map((k) => MAGAZA_KISI_ADI[k]), "Not"];
  const satirlar = MAGAZA_YETKI_TABLOSU.map((x) => [`${TUR_HARFI[x.tur]} ${x.ad}`, ...MAGAZA_KISILERI.map((k) => hucreMetni(x, k)), x.soru ?? ""]);
  const satir = (h: string[]) => `| ${h.join(" | ")} |`;
  return [satir(bas), satir(bas.map(() => "---")), ...satirlar.map(satir)].join("\n");
}

// ---------------------------------------------------------------- Şubesiz kuralı (a–d)

/**
 * Personeli şubesiz kalamayan şube: yurt dışı ya da perakende (`kimlikZorunlu`, src/lib/sube-tipi.ts). Böyle şubenin hesabı
 * hep şubesine kilitlidir: şubesiz personel "Tümü"de ve seçicide kafeyi görür, mağazayı ve yurt dışı şubeyi görmez, o şubeye
 * yazamaz (`seciciSubeleri`, `gorunmeyenSubeler`)
 */
export function subesizKalamaz(sube: SubeTipi): boolean {
  return kimlikZorunlu(sube);
}

/** Kural a: personelin ya da müdürün şubesi böyle bir şubeden boşaltılmak istendi */
export function subesizKalamazMetni(ad: string): string {
  return magazaHesapMetni.tr.subesizKalamaz(ad);
}

/** Kural a: açık şubelerin hepsi mağaza ya da yurt dışı şubesiyken şubesiz yeni hesap (hiçbir şubeyi göremezdi) */
export const SUBESIZ_YENI_HESAP: string = magazaHesapMetni.tr.subesizYeni;

/**
 * Kural a (src/server/actions/settings.ts › userBranch): personel ya da müdür hesabı şubesiz kaydedilecekken ret metni, yoksa
 * null. Düzenlemede kişinin şimdiki şubesi (`onceki`) mağaza ya da yurt dışı şubesiyse boşaltılamaz; yeni hesapta (`onceki`
 * undefined) açık fiziksel şubelerin hiçbiri kafe Türkiye şubesi değilse şubesiz açılamaz. Kafe şubesinin personeli bugünkü
 * gibi: "Bütün şubeler" serbest
 */
export function subesizHesapRet(o: {
  role: Role;
  branchId: string | null;
  onceki?: (SubeTipi & { name: string }) | null;
  subeler: readonly (SubeTipi & { kind: string; active: boolean })[];
}): string | null {
  // yönetici-kapsamı: muaf kaydedilen hesabın rolü, isteği yapanın değil
  if (o.branchId || isAdmin(o.role)) return null;
  if (o.onceki !== undefined) return o.onceki && subesizKalamaz(o.onceki) ? subesizKalamazMetni(o.onceki.name) : null;
  const acik = o.subeler.filter((b) => b.kind === "fiziksel" && b.active);
  return acik.length > 0 && acik.every(subesizKalamaz) ? SUBESIZ_YENI_HESAP : null;
}

/** Kişi mağaza ya da yurt dışı şubesine kilitli mi (`kilit`: src/server/branch-scope.ts › staffBranchLock) */
export function magazaKilidi(subeler: readonly SubeTipi[], kilit: string | null): boolean {
  const kendi = kilit ? subeler.find((b) => (b as { id?: string }).id === kilit) : undefined;
  return kendi !== undefined && subesizKalamaz(kendi);
}

/**
 * Kural b: şube seçicinin (ve seçimin) şubeleri. Şubesine kilitli olmayan personel (şubesiz ya da kafe şubesi pasif) mağaza ve
 * yurt dışı şubesini görmez, seçemez: o şubelerin personeli hep kendi şubesine kilitlidir. Tersi de geçerli (magazaKilidi):
 * mağaza ya da yurt dışı şubesine kilitli müdür ve personel yalnız kendi şubesini görür, kafelerin adını da görmez. Yönetici
 * ile kafe şubesine kilitli müdür ve personelde liste olduğu gibi döner (aynı dizi). Şubelerle sınırlı yöneticide (`subeKapsami` dolu; docs/ROLLER.md) yalnız
 * onun şubeleri
 */
export function seciciSubeleri<T extends SubeTipi>(subeler: readonly T[], kisi: { role: Role; subeKapsami?: readonly string[] | null } | null | undefined, kilit: string | null): readonly T[] {
  if (kisi?.subeKapsami) {
    const S = kisi.subeKapsami;
    return subeler.filter((b) => S.includes((b as { id?: string }).id ?? ""));
  }
  if (magazaKilidi(subeler, kilit)) return subeler.filter((b) => (b as { id?: string }).id === kilit);
  if (!kisi || kisi.role !== "staff" || kilit) return subeler;
  return subeler.filter((b) => !subesizKalamaz(b));
}

/**
 * Kabuğun (kenar çubuğu, üst çubuk) sayfa verisine giden şubeler: seçicinin listesi, kafeye kilitli hesapta mağaza ve yurt dışı
 * şubeleri olmadan (adı, kimliği ve para birimi sayfanın kaynağında da durmaz). Öbür kafeler kalır: üst çubuk şubenin adını
 * yalnız birden çok şube varken yazar
 */
export function kabukSubeleri<T extends SubeTipi>(subeler: readonly T[], kisi: { role: Role; subeKapsami?: readonly string[] | null } | null | undefined, kilit: string | null): readonly T[] {
  const liste = seciciSubeleri(subeler, kisi, kilit);
  return kilit ? liste.filter((b) => (b as { id?: string }).id === kilit || !subesizKalamaz(b)) : liste;
}

/**
 * Kural b'nin görünüm ve yazım yolu (KP-56 incelemesi): kişinin göremediği şubelerin kimlikleri, yani `seciciSubeleri`'nin
 * süzdükleri. Kilitsiz personelde mağaza ve yurt dışı şubeleri, mağazaya kilitli hesapta öbür şubelerin hepsi; yönetici ile
 * kafeye kilitli müdür ve personelde boş. Bu şubeler kişiye
 * "Tümü"de de görünmez (kontrol listesinin satırı, şubenin kendi listesi, şube sorusunun düğmesi) ve bu şubelere yazamaz,
 * kayıtlarını açamaz (src/server/branch-scope.ts › gorunurSubeler, formBranch, staffBranchRefusal)
 */
export function gorunmeyenSubeler<T extends SubeTipi & { id: string }>(subeler: readonly T[], kisi: { role: Role; subeKapsami?: readonly string[] | null } | null | undefined, kilit: string | null): string[] {
  const gorunur = seciciSubeleri(subeler, kisi, kilit);
  return gorunur === subeler ? [] : subeler.filter((b) => !gorunur.includes(b)).map((b) => b.id);
}

/** Kural b, yazım: kilitsiz personel formla göremediği şubeye yazmak istedi (kasa, sayım, zayi, kontrol listesi…) */
export function gorunmeyenSubeyeYazilmazMetni(ad: string, dil: Dil = "tr"): string {
  return subeMetin(dil).gorunmeyen.yazilmaz(ad);
}

/** Kural b, kayıt: kilitsiz personel kimliğiyle göremediği şubenin kaydını açmak istedi (kasa raporu, fotoğraf…) */
export function gorunmeyenSubeninKaydiMetni(ad: string, dil: Dil = "tr"): string {
  return subeMetin(dil).gorunmeyen.kaydi(ad);
}

/**
 * Kural c: şubesi pasife alınan mağaza ya da yurt dışı şubesinin personeli, müdürün emsaliyle (src/lib/roles.ts ›
 * managerWithoutBranch) oturumsuz: oturumu yok sayılır, girişi reddedilir, bildirim almaz. Kilidi kalksaydı "Tümü"ye düşüp
 * kafenin verisini görürdü. Kafe şubesinin personeli bugünkü gibi: şubesi pasife alınınca kilidi kalkar, hesabı kullanılır
 */
export function personelSubesiKapali(u: { role: string; branchId: string | null; branchActive: boolean | null; branchCountry?: string | null; branchBusinessType?: string | null }): boolean {
  // yönetici-kapsamı: muaf personelin kendi hesabı
  return u.role === "staff" && !!u.branchId && u.branchActive === false && subesizKalamaz({ country: u.branchCountry, businessType: u.branchBusinessType });
}

/** Kural c: girişte söylenen neden (parola doğru) */
export const PERSONEL_SUBESI_KAPALI = "Hesabınızın şubesi kapalı: mağaza ve yurt dışı şubelerinin hesabı yalnız kendi şubesinde açılır. Yöneticiden Kullanıcılar & roller'de şubenizi değiştirmesini isteyin.";

/**
 * Kural d (src/server/actions/branches.ts › onboard): şube kurulumu şubesiz personel hesabını şubenin panel hesabı olarak yeniden
 * kullanıyorsa ve şube mağaza ya da yurt dışı şubesiyse hesap şubeye bağlanır (şubesiz kalsaydı mağaza ekranlarını açamazdı ve
 * kafeyi görürdü)
 */
export function kurulumHesabiBaglanir(hesap: { role: string; branchId: string | null } | null | undefined, sube: SubeTipi): boolean {
  // yönetici-kapsamı: muaf kurulumdaki personel hesabı (şubeyi yalnız asıl yönetici kurar)
  return !!hesap && hesap.role === "staff" && !hesap.branchId && subesizKalamaz(sube);
}
