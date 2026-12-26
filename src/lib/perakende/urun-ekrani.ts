/**
 * Mağazanın ürün ekranlarının saf kuralları (KP-23; docs/PERAKENDE-KATALOG.md §9): toplu fiyat, indirim, vergi ve
 * sınıflandırma kodunun ürün başına sonucu (önizleme ve uygulama aynı işlevle), fiyatın şubenin kesrine yuvarlanması, kategori
 * ağacı, kör sayım kararı (stok adedi kime gösterilmez), ürün geçmişinin değişim kaydı ve anın şubenin saat diliminde yazılması.
 *
 * Veritabanına ve Next'e bağlı değil: veri katmanı (src/server/perakende/katalog.ts, urun-bul.ts), ekran ve testler aynı
 * işlevi çağırır; kural ekranda ikinci kez yazılmaz.
 */

import { z } from "zod";

import { ulkeOf } from "../sube-tipi";

import { magazaHata } from "./hata-metin";
import type { UrunDagilimi } from "./ic-depo";
import { ALT_BIRIM, kategoriOnekiTutar, KATEGORI_AYRACI, kodYaz, SINIFLANDIRMA_KODU_BICIMI, TUTAR_EN_COK, URUN_ALANLARI, urunKuraliHatasi, VERGI_KODU_BICIMI } from "./katalog";
import { kdvKisaAdi, kraAlanlariVar, magazaVergisi } from "./vergi";

// ---------------------------------------------------------------- Sınırlar

/** Bir toplu işlemde en çok ürün (seçim ya da süzgecin tamamı) */
export const TOPLU_EN_COK = 5000;
/** Önizlemede eski → yeni gösterilen ilk satırlar */
export const ONIZLEME_SATIRI = 50;
/** Ürün bul ekranında oturumda tutulan son okutulanlar */
export const SON_OKUTULANLAR_EN_COK = 10;
/** Ürün bul'un ad aramasında gösterilen ürün ve aramanın en az harfi */
export const ADLA_EN_COK = 20;
export const ADLA_EN_AZ = 2;
/** Ürün sayfasında gösterilen işlem geçmişi satırı ve aynı grubun çeşidi */
export const GECMIS_SATIRI = 50;
export const CESIT_EN_COK = 60;
/** Kör sayımın açık sayılan durumları (docs/MAGAZA-STOK.md §2): sayılıyor, kasada (fark hesaplanıyor), incelemede */
export const KOR_SAYIM_DURUMLARI = ["sayiliyor", "kasada", "incelemede"] as const;

// ---------------------------------------------------------------- Yuvarlama

/** Şubenin para biriminde en küçük gösterilen adım, alt birimde: KES (kesir 0) 100 = 1 şilin; TRY (kesir 2) 1 kuruş */
export function fiyatAdimi(kesir: number): number {
  const k = Number.isInteger(kesir) && kesir >= 0 && kesir <= 2 ? kesir : 2;
  return ALT_BIRIM / 10 ** k;
}

/**
 * Tutarı yüzdeyle çarpıp şubenin adımına yuvarlar. Yuvarlama YÖNÜ: en yakın adıma, tam yarıda YUKARI (1.234,50 KES → 1.235;
 * 1.234,49 → 1.234). Hesap tam sayıyla yapılır (yüzde onda bir baz puanla: %12,5 = 1250): kayan nokta yarıyı kaçırmaz.
 * `carpanBaz` 10.000 tabanında çarpan: %10 artış 11.000, %10 indirim 9.000
 */
export function yuzdeIleYuvarla(tutar: number, carpanBaz: number, kesir: number): number {
  const adim = fiyatAdimi(kesir);
  const pay = tutar * carpanBaz;
  const payda = 10_000 * adim;
  return Math.floor((2 * pay + payda) / (2 * payda)) * adim;
}

/** Yüzdenin baz puanı (iki ondalığa kadar: 12,5 → 1250); daha ince kesir reddedilir (şema) */
export function bazPuan(yuzde: number): number {
  return Math.round(yuzde * 100);
}

// ---------------------------------------------------------------- Toplu işlem

/**
 * Toplu işlemin türleri: fiyat ata, yüzde artır ya da azalt, indirim, indirimi kaldır, vergi kodu, sınıflandırma kodu, az
 * kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği).
 * Sınıflandırma kodu KRA alanıdır: yalnız Kenya mağazasında sunulur ve kabul edilir (`topluTurleri`, `topluIslemHatasi`)
 */
export const TOPLU_TURLERI = ["fiyat", "yuzde", "indirim", "indirim_kaldir", "vergi", "siniflandirma", "az_esigi"] as const;
export type TopluTuru = (typeof TOPLU_TURLERI)[number];

/** Şubenin sunulan toplu işlem türleri: KRA alanı olmayan ülkede (Türkiye; vergi.ts kraAlanlariVar) sınıflandırma kodu yok */
export function topluTurleri(kra: boolean): readonly TopluTuru[] {
  return kra ? TOPLU_TURLERI : TOPLU_TURLERI.filter((t) => t !== "siniflandirma");
}

/** Türkiye mağazasında toplu sınıflandırma kodu (eski sekme ya da elle gönderilen istek) */
export const TOPLU_SINIFLANDIRMA_YALNIZ_KENYA = magazaHata.tr.katalog.sinifYalnizKenya;

/** Toplu yüzdenin sınırları: en çok bu kadar azaltır, en çok bu kadar artırır */
export const TOPLU_AZALIS_EN_COK = 90;
export const TOPLU_ARTIS_EN_COK = 500;
const YUZDE_SINIR = magazaHata.tr.katalog.toplu.yuzdeSinir(TOPLU_AZALIS_EN_COK, TOPLU_ARTIS_EN_COK);
const yuzdeSayisi = z.number({ message: magazaHata.tr.katalog.toplu.yuzdeSayi });
/** Toplu verilen kod: boş ve null kodu kaldırır (biçimi `topluIslemHatasi`nda) */
const topluKod = z.string({ message: magazaHata.tr.katalog.toplu.gecersiz }).nullable().transform((v) => kodYaz(v));

const ikiOndalik = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

/** Her sınırın kendi cümlesi var: cümlesiz sınırda kullanıcıya zod'un teknik İngilizcesi giderdi (tests/magaza-hata.test.ts) */
export const topluIslemSemasi = z.discriminatedUnion(
  "tur",
  [
    z.object({ tur: z.literal("fiyat"), fiyat: URUN_ALANLARI.fiyat }).strict(),
    z
      .object({ tur: z.literal("yuzde"), yuzde: yuzdeSayisi.min(-TOPLU_AZALIS_EN_COK, { message: YUZDE_SINIR }).max(TOPLU_ARTIS_EN_COK, { message: YUZDE_SINIR }) })
      .strict()
      .refine((v) => v.yuzde !== 0 && ikiOndalik(v.yuzde), { message: magazaHata.tr.katalog.toplu.yuzdeSifir }),
    z
      .object({ tur: z.literal("indirim"), yuzde: yuzdeSayisi.gt(0, { message: magazaHata.tr.katalog.toplu.indirimSinir }).lt(100, { message: magazaHata.tr.katalog.toplu.indirimSinir }) })
      .strict()
      .refine((v) => ikiOndalik(v.yuzde), { message: magazaHata.tr.katalog.toplu.yuzdeOndalik }),
    z.object({ tur: z.literal("indirim_kaldir") }).strict(),
    z.object({ tur: z.literal("vergi"), kod: topluKod }).strict(),
    z.object({ tur: z.literal("siniflandirma"), kod: topluKod }).strict(),
    // Az kalan eşiği: 0 ile 9999, null ürünün kendi eşiğini kaldırır (mağazanın varsayılanı geçer)
    z.object({ tur: z.literal("az_esigi"), esik: URUN_ALANLARI.azEsigi }).strict(),
  ],
  { message: magazaHata.tr.katalog.toplu.tur },
);
export type TopluIslem = z.output<typeof topluIslemSemasi>;
export type TopluIslemGirdisi = z.input<typeof topluIslemSemasi>;

/** Ürünün toplu işlemin baktığı alanları */
export interface TopluUrun {
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
  siniflandirmaKodu: string | null;
  /** Yalnız az kalan eşiği işleminde bakılır */
  azEsigi?: number | null;
  arsivde: boolean;
}

/** `azEsigi` yalnız az kalan eşiği işleminin değerinde vardır */
export type TopluDeger = Pick<TopluUrun, "fiyat" | "listeFiyati" | "vergiKodu" | "siniflandirmaKodu" | "azEsigi">;

/** Atlanan ürünün nedeni: arşivde, liste fiyatı satış fiyatından küçük kalırdı, değişen yok, indirim yuvarlamada kayboluyor
 * (fiyat çok küçük), indirimli fiyat bugünkünden yüksek (ürün zaten daha ucuza satılıyor), başka kural; uygulamada ayrıca önizlemeden sonra değişti ya da artık yok */
export const ATLAMA_NEDENLERI = ["arsiv", "liste_kucuk", "degismeyen", "indirim_yok", "daha_ucuz", "kural", "degisti", "yok"] as const;
export type AtlamaNedeni = (typeof ATLAMA_NEDENLERI)[number];

export type TopluSonucu = { degisir: true; yeni: TopluDeger } | { degisir: false; neden: Exclude<AtlamaNedeni, "degisti" | "yok">; hata?: string };

interface Sube {
  country: string | null;
  currency?: string | null;
  /** Mağazanın varsayılan KDV kodu (yalnız vergi kodu hatasının cümlesinde) */
  vergiVarsayilani?: string | null;
}

/**
 * Toplu işlemin şubeye bağlı ön denetimi (bütün ürünler için aynı): fiyat şubenin kesrinde (KES tam şilin), vergi kodu
 * şubenin ülkesinin KDV tablosundan (src/lib/perakende/vergi.ts; boş: mağazanın oranı), sınıflandırma kodu yalnız KRA alanı
 * olan ülkede (Kenya; Türkiye'de ret, kayıtlı kodlar yerinde kalır) ve biçiminde. Hata metni ya da null
 */
export function topluIslemHatasi(islem: TopluIslem, sube: Sube): string | null {
  if (islem.tur === "siniflandirma" && !kraAlanlariVar(sube.country)) return TOPLU_SINIFLANDIRMA_YALNIZ_KENYA;
  if (islem.tur === "fiyat") return urunKuraliHatasi({ fiyat: islem.fiyat, listeFiyati: null, vergiKodu: null }, sube);
  if (islem.tur === "vergi") {
    if (islem.kod != null && !VERGI_KODU_BICIMI.test(islem.kod)) return magazaHata.tr.katalog.vergiKoduBicimi;
    return urunKuraliHatasi({ fiyat: 0, listeFiyati: null, vergiKodu: islem.kod }, sube);
  }
  if (islem.tur === "siniflandirma" && islem.kod != null && !SINIFLANDIRMA_KODU_BICIMI.test(islem.kod)) return magazaHata.tr.katalog.siniflandirma;
  return null;
}

/**
 * Tek ürünün toplu işlemdeki sonucu (önizleme ve uygulama aynı işlevi çağırır: önizleme = uygulama). Arşivdeki ürün
 * değişmez; fiyat ve yüzde satış fiyatını değiştirir, liste fiyatı yerinde kalır (yeni satış fiyatı liste fiyatını aşarsa ürün
 * atlanır: "liste fiyatı satıştan küçük olurdu"); indirim liste fiyatını korur (boşsa bugünkü fiyat liste fiyatı olur) ve satış
 * fiyatını liste fiyatının yüzde eksiğine ayarlar (yuvarlanınca indirim kalmıyorsa ürün atlanır: "indirim_yok"; bugünkü fiyatı
 * yükseltecekse de atlanır: "daha_ucuz"); indirimi
 * kaldırmak satış fiyatını liste fiyatına döndürür ve liste fiyatını boşaltır. Sonuç ürünün bütün kurallarından (urunKuraliHatasi) geçer; değişmeyen ürün atlanır (rev artmaz)
 */
export function topluSonucu(u: TopluUrun, islem: TopluIslem, sube: Sube): TopluSonucu {
  if (u.arsivde) return { degisir: false, neden: "arsiv" };
  // Az kalan eşiği satışa ve kasaya dokunmaz: ürünün satış kurallarına bakılmaz
  if (islem.tur === "az_esigi") {
    if (islem.esik === (u.azEsigi ?? null)) return { degisir: false, neden: "degismeyen" };
    return { degisir: true, yeni: { fiyat: u.fiyat, listeFiyati: u.listeFiyati, vergiKodu: u.vergiKodu, siniflandirmaKodu: u.siniflandirmaKodu, azEsigi: islem.esik } };
  }
  const kesir = ulkeOf(sube.country).kesir;
  const yeni: TopluDeger = { fiyat: u.fiyat, listeFiyati: u.listeFiyati, vergiKodu: u.vergiKodu, siniflandirmaKodu: u.siniflandirmaKodu };
  switch (islem.tur) {
    case "fiyat":
      yeni.fiyat = islem.fiyat;
      break;
    case "yuzde":
      yeni.fiyat = yuzdeIleYuvarla(u.fiyat, 10_000 + bazPuan(islem.yuzde), kesir);
      break;
    case "indirim": {
      const liste = u.listeFiyati ?? u.fiyat;
      const indirimli = yuzdeIleYuvarla(liste, 10_000 - bazPuan(islem.yuzde), kesir);
      // İndirim şubenin adımına yuvarlanınca kayboluyorsa (1 KES'e %15: 0,85 → 1) satış fiyatı liste fiyatında kalırdı: ürün
      // indirimli sayılmaz, liste fiyatı yazılmaz, rev artmaz
      if (indirimli >= liste) return { degisir: false, neden: "indirim_yok" };
      // Ürün zaten bu indirimden ucuza satılıyor: indirim fiyatı artırmaz
      if (indirimli > u.fiyat) return { degisir: false, neden: "daha_ucuz" };
      yeni.listeFiyati = liste;
      yeni.fiyat = indirimli;
      break;
    }
    case "indirim_kaldir":
      if (u.listeFiyati == null) return { degisir: false, neden: "degismeyen" };
      yeni.fiyat = u.listeFiyati;
      yeni.listeFiyati = null;
      break;
    case "vergi":
      yeni.vergiKodu = islem.kod;
      break;
    case "siniflandirma":
      yeni.siniflandirmaKodu = islem.kod;
      break;
  }
  if (yeni.fiyat > TUTAR_EN_COK) return { degisir: false, neden: "kural", hata: magazaHata.tr.katalog.tutar.fiyat.buyuk };
  if (yeni.listeFiyati != null && yeni.listeFiyati < yeni.fiyat) return { degisir: false, neden: "liste_kucuk" };
  const ayni = yeni.fiyat === u.fiyat && yeni.listeFiyati === u.listeFiyati && yeni.vergiKodu === u.vergiKodu && yeni.siniflandirmaKodu === u.siniflandirmaKodu;
  if (ayni) return { degisir: false, neden: "degismeyen" };
  const hata = urunKuraliHatasi(yeni, sube);
  if (hata) return { degisir: false, neden: "kural", hata };
  return { degisir: true, yeni };
}

/** Toplu işlemin fiyata dokunup dokunmadığı (işlem geçmişinde "Perakende fiyatı değişti" mi, "güncellendi" mi) */
export function fiyatIslemiMi(tur: TopluTuru): boolean {
  return tur === "fiyat" || tur === "yuzde" || tur === "indirim" || tur === "indirim_kaldir";
}

/** Yüzdenin Türkçe yazımı (işlem geçmişi): %10, %12,5 */
function yuzdeMetni(y: number): string {
  return `%${String(Math.abs(y)).replace(".", ",")}`;
}

/**
 * Toplu işlemin işlem geçmişindeki özet satırı (Türkçe; denetim kaydı): "Toplu fiyat: 120 ürün, %10 artış". `tutar` alt
 * birimdeki fiyatı şubenin para biriminde yazar. Vergi: Kenya'da "Toplu vergi kodu: 12 ürün, B" (boşsa şubenin
 * varsayılanı); Türkiye'de alan KDV oranıdır: "Toplu KDV oranı: 12 ürün, %20" (boşsa mağazanın oranı)
 */
export function topluOzetMetni(islem: TopluIslem, n: number, tutar: (altBirim: number) => string, country: string | null | undefined): string {
  const urun = `${n.toLocaleString("tr-TR")} ürün`;
  switch (islem.tur) {
    case "fiyat":
      return `Toplu fiyat: ${urun}, yeni fiyat ${tutar(islem.fiyat)}`;
    case "yuzde":
      return `Toplu fiyat: ${urun}, ${yuzdeMetni(islem.yuzde)} ${islem.yuzde > 0 ? "artış" : "azalış"}`;
    case "indirim":
      return `Toplu indirim: ${urun}, ${yuzdeMetni(islem.yuzde)} indirim`;
    case "indirim_kaldir":
      return `Toplu indirim kaldırma: ${urun}`;
    case "vergi":
      if (!magazaVergisi(country).kodGider) return `Toplu KDV oranı: ${urun}, ${islem.kod != null ? kdvKisaAdi(islem.kod, country) : "mağazanın oranı"}`;
      return `Toplu vergi kodu: ${urun}, ${islem.kod ?? "şubenin varsayılanı"}`;
    case "siniflandirma":
      return `Toplu sınıflandırma kodu: ${urun}, ${islem.kod ?? "boş"}`;
    case "az_esigi":
      return `Toplu az kalan eşiği: ${urun}, ${islem.esik ?? "mağazanın varsayılanı"}`;
  }
}

// ---------------------------------------------------------------- Kategori ağacı

export interface KategoriDugumu {
  /** Seviyenin adı ("Bed Linen") */
  ad: string;
  /** Kökten bu düğüme yol ("Bedroom > Bed Linen"): önek süzgeci */
  yol: string;
  /** Düğümdeki ve altındaki ürün sayısı */
  sayi: number;
  cocuklar: KategoriDugumu[];
}

export interface KategoriAgaci {
  kokler: KategoriDugumu[];
  /** Kategorisi boş ürün sayısı */
  kategorisiz: number;
  toplam: number;
}

/**
 * Kategori yollarından ağaç: her düğümün sayısı kendisinin ve altının toplamı. Girdi yol başına ürün sayısı (veri katmanının
 * `group by kategori_yolu`'su); seviyeler " > " ile. Düğümler ada göre (Türkçe harmanlama, büyük küçük harf duyarsız) sıralı
 */
export function kategoriAgaciKur(satirlar: readonly { yol: string | null; n: number }[]): KategoriAgaci {
  const kokler: KategoriDugumu[] = [];
  let kategorisiz = 0;
  let toplam = 0;
  for (const { yol, n } of satirlar) {
    toplam += n;
    if (!yol) {
      kategorisiz += n;
      continue;
    }
    let seviye = kokler;
    let onek = "";
    for (const ad of yol.split(KATEGORI_AYRACI)) {
      onek = onek ? `${onek}${KATEGORI_AYRACI}${ad}` : ad;
      let d = seviye.find((x) => x.ad === ad);
      if (!d) {
        d = { ad, yol: onek, sayi: 0, cocuklar: [] };
        seviye.push(d);
      }
      d.sayi += n;
      seviye = d.cocuklar;
    }
  }
  const sirala = (l: KategoriDugumu[]) => {
    l.sort((a, b) => a.ad.localeCompare(b.ad, "tr", { sensitivity: "base" }) || (a.ad < b.ad ? -1 : a.ad > b.ad ? 1 : 0));
    for (const d of l) sirala(d.cocuklar);
  };
  sirala(kokler);
  return { kokler, kategorisiz, toplam };
}

/** Ağacın düz listesi (telefonun açılır listesi ve kategori önerileri): derinlikle, ağaç sırasında */
export function agacDuzlestir(kokler: readonly KategoriDugumu[], derinlik = 0): { yol: string; ad: string; derinlik: number; sayi: number }[] {
  return kokler.flatMap((d) => [{ yol: d.yol, ad: d.ad, derinlik, sayi: d.sayi }, ...agacDuzlestir(d.cocuklar, derinlik + 1)]);
}

/** Seçili düğümün kökten zinciri (açık tutulacak düğümler): "A > B > C" → ["A", "A > B", "A > B > C"] */
export function yolZinciri(yol: string | null | undefined): string[] {
  if (!yol) return [];
  const parca = yol.split(KATEGORI_AYRACI);
  return parca.map((_, i) => parca.slice(0, i + 1).join(KATEGORI_AYRACI));
}

// ---------------------------------------------------------------- Kör sayım

/** Açık sayımın kapsamı (veri katmanı yalnız bunu verir: adet ve beklenen yok) */
export interface AcikSayimKapsami {
  kapsam: "tam" | "bolum";
  /** Kategori sayımının kategori yolları (kendisi ve altı) */
  kategoriler: readonly string[];
  /** Kategori sayımının bitiş anındaki ürünleri (bitirildiyse) */
  urunler: readonly number[] | null;
  /**
   * Kategori sayımına okutulmuş ürünler (kapsam dışı olanlar dahil): kapsam dışı okutma reddedilmez, satırı onaya girebilir; o
   * ürünün adedi de sayan kişiye gösterilmez
   */
  okutulanlar?: readonly number[];
}

/**
 * Sayım bu ürünü kapsıyor mu: tam sayım her ürünü; kategori sayımı kategorisini (kendisi ve altı), bitişte dondurduğu ürünü ve
 * kendisine okutulmuş her ürünü (kategorisi bölümün dışında olsa da)
 */
export function sayimKapsar(s: AcikSayimKapsami, urun: { id: number; kategoriYolu: string | null }): boolean {
  if (s.kapsam === "tam") return true;
  if (s.urunler?.includes(urun.id)) return true;
  if (s.okutulanlar?.includes(urun.id)) return true;
  return s.kategoriler.some((k) => kategoriOnekiTutar(urun.kategoriYolu, k));
}

/**
 * Kör sayım kararı (docs/MAGAZA-STOK.md §3; plan §9 soru 16): şubede açık bir sayım (sayılıyor, kasada, incelemede) ürünü
 * kapsıyorsa `stok.onay`'ı olmayan kişi (sayan) stok adedini görmez; yetkili görür. Karar sunucuda verilir, adet yanıta girmez
 */
export function stokGizli(stokOnay: boolean, sayimlar: readonly AcikSayimKapsami[], urun: { id: number; kategoriYolu: string | null }): boolean {
  return !stokOnay && sayimlar.some((s) => sayimKapsar(s, urun));
}

/**
 * Ürünün son bilinen stoğu (yanıt): adet ve kasanın bildirdiği an; sayım sürüyor (adet yok); kasa bildirmedi; özette yok.
 * İç depolar (yalnız Ürün bul): adedin yerlere dağılımı, kasa dağılımı bildirdiyse (`dagilim`; src/lib/perakende/ic-depo.ts).
 * `deneme`: gerçek özet yok, sayı kasanın deneme özetinden; ekran her yerde "Deneme stoğu" yazar
 */
export type StokGorunumu =
  | { durum: "adet"; miktar: number; an: string; dagilim?: UrunDagilimi; deneme?: true }
  | { durum: "gizli" }
  | { durum: "bildirilmedi" }
  | { durum: "ozette_yok"; an: string; deneme?: true }
  | { durum: "kapali" };

// ---------------------------------------------------------------- Ürünün işlem geçmişi

/** Ürün geçmişinin türleri (perakende_urun_gecmisi.tur) */
export const GECMIS_TURLERI = ["eklendi", "fiyat", "guncellendi", "arsivlendi", "arsivden_alindi"] as const;
export type GecmisTuru = (typeof GECMIS_TURLERI)[number];

/** Değişimin yapısı: fiyat ve liste fiyatı [eski, yeni] (alt birimde), öbür alanların anahtarları */
export interface UrunGecmisDegisimi {
  fiyat?: [number | null, number | null];
  liste?: [number | null, number | null];
  alanlar?: string[];
  /** Toplu içe aktarmanın kimliği (KP-21): satır o aktarmayla yazıldı */
  aktarim?: number;
  /** Geri alınan içe aktarmanın kimliği (KP-21): satır o aktarmanın geri alınmasıyla yazıldı */
  geriAlma?: number;
}

// ---------------------------------------------------------------- Maliyet

/** Ürünün alış maliyetsiz kopyası (liste, müdürün formu, ürün bul: anahtar hiç yok) */
export function maliyetsiz<T extends { alisMaliyeti?: unknown }>(u: T): Omit<T, "alisMaliyeti"> {
  const kopya: Partial<T> = { ...u };
  delete kopya.alisMaliyeti;
  return kopya as Omit<T, "alisMaliyeti">;
}

// ---------------------------------------------------------------- Zaman

/** Ülkenin saat dilimi (stok özetinin anı şubenin saatiyle yazılır) */
export const SAAT_DILIMI: Readonly<Record<string, string>> = { TR: "Europe/Istanbul", KE: "Africa/Nairobi" };

export function saatDilimiOf(country: string | null | undefined): string {
  return SAAT_DILIMI[ulkeOf(country).kod] ?? "Europe/Istanbul";
}

/** An, şubenin yerel biçimi ve saat diliminde: "12 Dec, 14:05" */
export function anMetni(iso: string, yerel: string, saatDilimi: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(yerel, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: saatDilimi });
}

/** Stok miktarının yazımı: tam sayı ayraçsız binlikle, kesirli (metre, kg) en çok üç ondalık */
export function miktarMetni(miktar: number, yerel: string): string {
  return miktar.toLocaleString(yerel, { maximumFractionDigits: 3 });
}

// ---------------------------------------------------------------- Liste adresi

/** Ürünler listesinin durum süzgeçleri (veri katmanının KatalogDurumu) */
export const LISTE_DURUMLARI = ["acik", "satista", "satis_disi", "arsiv", "hepsi"] as const;
export type ListeDurumu = (typeof LISTE_DURUMLARI)[number];

export function listeDurumuOf(v: unknown): ListeDurumu {
  return typeof v === "string" && (LISTE_DURUMLARI as readonly string[]).includes(v) ? (v as ListeDurumu) : "acik";
}

/** Sayfa numarası (adresten): 1'den büyük tam sayı ya da 1 */
export function sayfaOf(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : 1;
}

/** Ürünler listesinin adresi (sorgu: q, durum, kategori, sayfa; varsayılanlar yazılmaz) */
export function listeAdresi(taban: string, p: { q?: string | null; durum?: ListeDurumu; kategori?: string | null; sayfa?: number }): string {
  const u = new URLSearchParams();
  if (p.q) u.set("q", p.q);
  if (p.durum && p.durum !== "acik") u.set("durum", p.durum);
  if (p.kategori) u.set("kategori", p.kategori);
  if (p.sayfa && p.sayfa > 1) u.set("sayfa", String(p.sayfa));
  const s = u.toString();
  return s ? `${taban}?${s}` : taban;
}
