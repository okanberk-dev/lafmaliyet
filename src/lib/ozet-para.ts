/**
 * Sabah ve haftalık özetin yabancı para birimli şubedeki hâli (PN09; docs/PARA-BICIMI.md › PN09, docs/BILDIRIMLER.md ›
 * Başka para birimli şubenin alıcısı, docs/HAFTALIK-OZET.md). Saf: veritabanına ve Next'e bağlı değil.
 *
 * Türk lirası özetleri ("Tümü", Tuzla ve Marina'ya bağlı alıcılar) bugünkü gibi kurulur ve yalnız ana para birimindeki
 * şubeleri toplar (P4, toplamaSubeleri). Para birimi Türk lirası olmayan her açık kasa (yabanciKasalar) için özet AYRI
 * kurulur: o şubenin kapsamıyla okunur, tutarları şubenin biçimiyle yazılır (subeParasi), Türk lirası toplamına girmez.
 * Para dönüşümü yok; ülke ya da para birimi sabiti yok (şubenin para birimi ve tipi okunur).
 *
 * Kural (ekran kaydından): özetin bir bölümü yabancı şubenin özetinde yalnız bağlandığı ekran o şubenin para biriminde
 * açıksa yer alır (`ozetBolumuAcik`, src/lib/ekran-para.ts ekranParadaAcik). "para" sınıfındaki ya da işletme geneli
 * ekranın bölümü (Ödemeler, Faturalar, Hammaddeler, Ürünler, Ayarlar, Komisyon, Onaylar, Nakit planı …) gösterilmez.
 * Ekran "hazir"a geçince bölüm açılır; işletme geneli ekranın (Ödemeler, Faturalar) bölümü "hazir" olsa da açılmaz
 * (ekranParadaAcik işletme geneli ekranı yabancı şubede kapalı sayar), ayrı karar ister.
 */

import { anaParaSubesi, type BranchRow } from "./branches";
import { ekranParadaAcik } from "./ekran-para";
import { HOLDS_HREF } from "./price-hold";
import type { SubeTipi } from "./sube-tipi";
import type { WeeklySource } from "./weekly/core";

/** Özeti kurulan yabancı şube: kimlik, ad, para birimi ve tip (mağazanın sınıfı için) */
export type OzetSubesi = Pick<BranchRow, "id" | "name" | "currency"> & SubeTipi;

/** Özetin bağlandığı ekran şubenin para biriminde açık mı (ana para birimli şubede her bölüm açık) */
export function ozetBolumuAcik(ekran: string, sube: Pick<BranchRow, "currency"> & SubeTipi): boolean {
  return ekranParadaAcik(ekran, sube.currency, sube);
}

/** Sabah özetinin şablondaki bölümlerinin ekranları (ek kutuların ekranı kaynağında: digest-extras.ts `ekran`) */
export const SABAH_OZETI_EKRANLARI = {
  /** Ödemeler (hatırlatıcılar, faturalar, faturasız borçlar): işletme geneli */
  odemeler: "/panel/hatirlaticilar",
  /** Paraşüt'ten gelen faturalar, kontrol bekleyenler, kasadan faturalı alımlar */
  faturalar: "/panel/faturalar",
  fiyatOnayi: HOLDS_HREF,
  zam: "/panel/urunler",
  /** Günlük işlerin sorunları (Ayarlar › Günlük işler) */
  sistem: "/panel/ayarlar",
} as const;

/**
 * Yabancı para birimli kasaların sabah özeti alıcı grupları: adresin şubeleri o kasayı içeriyorsa adres o şubenin ayrı
 * e-postasını alır (açıkça bağlanmış adres; "bütün şubeler" adresi Türk lirası şubelerinin e-postasını alır, P4). Tuzla'ya
 * da bağlı adres Tuzla'nın e-postasını ayrıca alır (Türk lirası grupları değişmez). Sıra kasaların sırası; adresi
 * olmayan kasa grup kurmaz
 */
export function yabanciOzetGruplari<T extends { id: string }>(rows: readonly { email: string; branchIds: readonly string[] }[], foreignTills: readonly T[]): { sube: T; emails: string[] }[] {
  return foreignTills
    .map((sube) => ({ sube, emails: rows.filter((r) => r.branchIds.includes(sube.id)).map((r) => r.email) }))
    .filter((g) => g.emails.length > 0);
}

/**
 * Yabancı şubenin sabah özetinin günlük anahtarı (PN09-eksik): ek kutunun anahtarı ("kontrol:<gün>", "belge:<id>:<bitiş>:30")
 * şube ekiyle ("kontrol:2026-12-18:nairobi"). Firmaya giden e-posta aynı kalemi ekli olmayan anahtarla bildirir: iki e-posta
 * birbirinin günlüğünü beklemez. Yabancı e-posta düşerse firmaya giden e-posta kalemi ertesi gün yinelemez, firmaya giden
 * düşerse yabancı şubeye yeniden gitmez. Türk lirası e-postalarının anahtarı ve tekil anahtarı değişmez
 */
export const yabanciGunlukAnahtari = (anahtar: string, subeId: string) => `${anahtar}:${subeId}`;

/**
 * Yabancı şubenin haftalık özetinde maddenin "sabah e-postası bunu bugün bildirdi" anahtarı (`newsKeys`; PN09-eksik). Şubenin
 * kendi sabah özeti varsa (şubeye açıkça bağlı, gidebilen etkin adres: yabanciOzetGruplari, sendableRecipients) olguyu o
 * e-posta bildirir, anahtarı şube eklidir; yoksa olgu firmaya giden e-postada geçer, anahtar eksizdir. Kendi özeti olan
 * şubede firmaya giden e-postanın anahtarı sayılmaz: şubenin e-postası düştüyse madde haftalıkta kalır
 */
export const haftalikHaberAnahtari = (anahtar: string, subeId: string, kendiOzetiVar: boolean) => (kendiOzetiVar ? yabanciGunlukAnahtari(anahtar, subeId) : anahtar);

/**
 * Hiçbir sabah özetine girmeyen ödeme kalemleri (PN09-eksik): şubesi yabancı para birimli kasa olan ve o şubede Ödemeler
 * ekranı kapalı olan kalem. Türk lirası e-postasına giremez (tutarı şubenin parası; P6), şubenin kendi özetinde Ödemeler
 * bölümü yok. Bugün böyle kalem açılamaz; eski bir kayıt kalmışsa Günlük işler ve önizleme söyler (epostasizNotu). Ödemeler
 * o şubede açılırsa kalem şubenin özetine girer, burada sayılmaz. Şube başına sayı, kasaların sırasıyla
 */
export function epostasizKalemler<T>(kalemler: readonly T[], yabanciKasalar: readonly OzetSubesi[], subesi: (kalem: T) => string | null): { sube: OzetSubesi; sayi: number }[] {
  return yabanciKasalar
    .filter((sube) => !ozetBolumuAcik(SABAH_OZETI_EKRANLARI.odemeler, sube))
    .map((sube) => ({ sube, sayi: kalemler.filter((k) => subesi(k) === sube.id).length }))
    .filter((x) => x.sayi > 0);
}

/** Hiçbir sabah özetine girmeyen ödeme kalemlerinin notu (Günlük işler ve önizleme); kalem yoksa null */
export function epostasizNotu(liste: readonly { sube: Pick<BranchRow, "name" | "currency">; sayi: number }[]): string | null {
  if (!liste.length) return null;
  const sayi = liste.reduce((a, x) => a + x.sayi, 0);
  const subeler = liste.map((x) => `${x.sube.name} (${x.sube.currency ?? "bilinmeyen para birimi"})`).join(", ");
  return `${sayi} ödeme kalemi hiçbir e-postaya girmiyor: şubesi başka para birimiyle çalışıyor (${subeler}), Ödemeler orada kapalı, Türk lirası özetine de katılmaz`;
}

/** Yabancı şubenin sabah özetinde kartın üstündeki kapsam notu (Türk lirası şubesinin `branchDigestNote`'u yerine) */
export function yabanciOzetNotu(sube: Pick<BranchRow, "name" | "currency">): string {
  return `Yalnız ${sube.name}, şubenin parasıyla (${sube.currency ?? "bilinmeyen para birimi"}). Türk lirası kayıtlar (ödemeler, faturalar, zam, komisyon) Türk lirası şubelerinin e-postasında.`;
}

/**
 * Haftalık özetin kaynaklarının ekranı; null: yabancı şubede hiç okunmaz. Ay sonu tahmini Genel bakış'ta ama yabancı
 * şubede kapalı (Türkiye bordrosu ve mal maliyeti; K-12b); zayi maddesinin tutarı Türk lirası reçete maliyeti (Zayi &
 * ikram yabancı şubede maliyeti çizmez, P10b)
 */
export const HAFTALIK_KAYNAK_EKRANI: Readonly<Record<WeeklySource, string | null>> = {
  zam: "/panel/urunler",
  nakit: "/panel/hatirlaticilar/nakit",
  "ay-sonu": null,
  kasa: "/panel/kasa",
  komisyon: "/panel/komisyonlar",
  "kasa-fiyat": "/panel/kasa/fiyatlar",
  zayi: null,
  stok: "/panel/tutarlilik",
  karaoke: "/panel/karaoke/doluluk",
  kontrol: "/panel/kontrol/gecmis",
};

/** Haftalık özetin kaynağı bu şubenin özetinde okunur mu (`ozetBolumuAcik` ile; ekranı olmayan kaynak okunmaz) */
export function haftalikKaynakAcik(source: WeeklySource, sube: Pick<BranchRow, "currency"> & SubeTipi): boolean {
  const ekran = HAFTALIK_KAYNAK_EKRANI[source];
  return ekran !== null && ozetBolumuAcik(ekran, sube);
}

/**
 * Şube ayarları'nda "Haftalık özetin tabanı" kartı ve yazımı (PN09-taban; şube ayarı `ozet.taban`): yalnız kendi haftalık
 * özeti olan şubede, yani para birimi ana para birimi olmayan şubede (özeti yabanciKasalar'la kurulur). Türk lirası şubeleri
 * işletme geneli özete girer; orada taban bugünkü sayılardır, kart yoktur (Tuzla ve Marina'nın sayfası değişmez)
 */
export function ozetTabaniKartiAcik(sube: Pick<BranchRow, "currency">): boolean {
  return !anaParaSubesi(sube);
}

/**
 * Kartta stok farkı tabanının alanı: stok kaynağı şubenin özetinde okunuyorsa (Tutarlılık ekranı o para biriminde
 * açıksa; haftalikKaynakAcik). Bugün yabancı şubede kapalı: alan çizilmez, kayıtlı değer saklanır, ekran açılınca geçer
 */
export function stokTabaniAcik(sube: Pick<BranchRow, "currency"> & SubeTipi): boolean {
  return haftalikKaynakAcik("stok", sube);
}

/** Yabancı şubenin haftalık özetinin geçmişi ayrı tutulur (Türk lirası özetinin geçmişi ve sınırı değişmez) */
export const haftalikGecmisAnahtari = (anahtar: string, subeId: string) => `${anahtar}:${subeId}`;

/** Yabancı şubenin haftalık özet kaydı ("haftalik-sube:2026-W48:nairobi"); Türk lirası özetininki bugünkü gibi */
export const haftalikKayitAnahtari = (onek: string, weekId: string, subeId: string) => `${onek}${weekId}:${subeId}`;
