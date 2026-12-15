import { ULKELER, ulkeOf, type Ulke } from "@/lib/sube-tipi";

/*
 * Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026: "KDV'yi şubeler kendi belirleyebilsinler. ve ülkeye göre de sen en
 * güncel olanını çekebilirsin"; docs/PERAKENDE-KATALOG.md §7.1). Mağaza şubesi (iş türü perakende) varsayılan KDV'sini
 * ülkesinin yürürlükteki oranlarından seçer (şube ayarı `magaza.kdv`); ürün kendi oranını `vergi_kodu`yla seçebilir.
 * Kafeye hiçbir şey eklenmez.
 *
 * Bu tablo YALNIZ PANELİNDİR: kasanın profiline giden ülke tablosu (src/lib/sube-tipi.ts › ULKELER) değişmez. Kenya'nın
 * satırları oradaki kodlu vergiden okunur (kasanın kodları); Türkiye'ninkiler buradadır.
 *
 * Oranlar 14 Aralık 2026 itibarıyla resmî kaynaktan doğrulandı. Oran değişirse bu tablo ELLE güncellenir (kendiliğinden
 * çekilmez; kaynak ve tarih aşağıda ve docs/PERAKENDE-KATALOG.md §7.1'de):
 *
 * Türkiye (KDV Kanunu 3065 md. 28; 2007/13033 sayılı Karar ve değişiklikleri):
 * - %20 genel oran, %10 indirimli oran (II sayılı liste): 10.07.2023'ten beri. Cumhurbaşkanı Kararı 7346 (06.07.2023),
 *   Resmî Gazete 07.07.2023 sayı 32241: https://www.resmigazete.gov.tr/eskiler/2023/07/20230707-11.pdf
 *   II sayılı listenin kapsamı en son Karar 9126 ile değişti (Resmî Gazete 14.11.2024 sayı 32722):
 *   https://www.resmigazete.gov.tr/eskiler/2024/11/20241114-4.pdf
 * - %1 indirimli oran (I sayılı liste): 2007/13033 sayılı Karar (Resmî Gazete 30.12.2007 sayı 26742, yürürlük 31.12.2007):
 *   https://www.resmigazete.gov.tr/eskiler/2007/12/20071230-4.htm
 * - %0 istisna: KDV Kanunu md. 13 ve 17 (ör. 13/1-n basılı kitap, Kanun 7166, Resmî Gazete 22.02.2019):
 *   https://www.resmigazete.gov.tr/eskiler/2019/02/20190222-1.htm ; Kanunun güncel metni https://gib.gov.tr/mevzuat/kanun/436
 * - 14.12.2026'ya dek oranları değiştiren yeni bir karar yok (Resmî Gazete dizinleri 10.11.2024–14.12.2026 tarandı).
 *
 * Kenya (VAT Act 2013 s.5; eTIMS vergi türü kodları, KRA OSCU/VSCU Specification v2.0 §4.1):
 * - B %16 genel oran: 01.01.2021'den beri yeniden (01.04.2020–31.12.2020 arası %14), KRA duyurusu 1042:
 *   https://www.kra.go.ke/news-center/public-notices/1042-change-of-tax-rates ; Kanun:
 *   https://www.kra.go.ke/images/publications/Value-Added-Tax-Act-2026.pdf
 * - C %0 sıfır oranlı (Second Schedule), A muaf (First Schedule):
 *   https://www.kra.go.ke/images/publications/OSCU_Specification_Document_v2.0.pdf
 * - E (%8, geçici akaryakıt oranı) ve D (KDV dışı) bilerek sunulmaz: ev ve yaşam mağazasının satışında yeri yok.
 */

/** Seçilebilen bir KDV oranı */
export interface MagazaKdvOrani {
  /** Saklanan kod (`vergi_kodu` ve şubenin ayarı): Türkiye'de oranın kendisi ("20"), Kenya'da kasanın kodu ("B") */
  kod: string;
  /** Yüzde (20 = %20) */
  oran: number;
  /** Vergiden muaf ya da istisna (oran 0, "sıfır oranlı"dan ayrı) */
  muaf?: true;
  /** Seçenek adı, şubenin dilinde */
  ad: { tr: string; en: string };
}

/** Ülkenin mağaza KDV tablosu */
export interface MagazaVergisi {
  ulke: Ulke;
  /** Seçenekler, ekrandaki sırasıyla (önerilen ilk) */
  oranlar: readonly MagazaKdvOrani[];
  /**
   * Şube seçmediyse kullanılan kod: Kenya'da B (kasanın da varsayılanı). Türkiye'de yok: şube oran seçmeden ve ürünün
   * kendi oranı yokken ürün kasaya gönderilmez (`kdv_yok`)
   */
  ulkeVarsayilani: string | null;
  /** Ev ve yaşam mağazasında genellikle kullanılan oran (ekranda ilk) */
  oneri: string;
  /** Kasaya vergi kodu (`taxCode`) gider mi: Kenya'da evet (eTIMS kodu), Türkiye'de hayır (yalnız `kdv`) */
  kodGider: boolean;
  /**
   * Kasada doğrudan açılan ürünün başladığı oran (kasanın kendi ürün formu; mağazanın seçimini bilmez): Türkiye'de "10"
   * (AsilPOS deposu shared/vergi.ts `TR_VARSAYILAN_KDV` = 10), Kenya'da profilin varsayılan kodu (B)
   */
  kasaVarsayilani: string;
  /** Kasanın kendi ürün formunda olmayan kodlar: Türkiye'de "1" (formun listesi 0, 10, 20; AsilPOS `TR_KDV_ORANLARI.urun`) */
  kasaFormundaYok: readonly string[];
}

/** Türkiye: yürürlükteki KDV oranları (14 Aralık 2026 itibarıyla; kaynaklar yukarıda) */
const TURKIYE: MagazaVergisi = {
  ulke: "TR",
  oranlar: [
    { kod: "20", oran: 20, ad: { tr: "%20 genel oran", en: "20% standard rate" } },
    { kod: "10", oran: 10, ad: { tr: "%10 indirimli oran", en: "10% reduced rate" } },
    { kod: "1", oran: 1, ad: { tr: "%1 indirimli oran", en: "1% reduced rate" } },
    { kod: "0", oran: 0, muaf: true, ad: { tr: "%0 istisna", en: "0% exempt" } },
  ],
  ulkeVarsayilani: null,
  oneri: "20",
  kodGider: false,
  kasaVarsayilani: "10",
  kasaFormundaYok: ["1"],
};

/** Kenya'nın satır adları (kodlar ve oranlar kasanın ülke tablosundan) */
const KENYA_ADLARI: Record<string, { tr: string; en: string }> = {
  B: { tr: "B · %16 genel oran", en: "B · 16% standard rate" },
  C: { tr: "C · %0 sıfır oranlı", en: "C · 0% zero-rated" },
  A: { tr: "A · muaf", en: "A · exempt" },
};

function kenya(): MagazaVergisi {
  const v = ULKELER.KE.vergi!;
  return {
    ulke: "KE",
    oranlar: v.kodlar.map((k) => ({ kod: k.kod, oran: k.oran, ...(k.muaf ? { muaf: true as const } : {}), ad: KENYA_ADLARI[k.kod] ?? { tr: k.kod, en: k.kod } })),
    ulkeVarsayilani: v.varsayilan,
    oneri: v.varsayilan,
    kodGider: true,
    // Kasanın Kenya formu profilin oranlarını sunar (B %16, C ve A %0): her kod seçilebilir
    kasaVarsayilani: v.varsayilan,
    kasaFormundaYok: [],
  };
}

const KENYA = kenya();

/** Şubenin ülkesinin mağaza KDV tablosu (tanınmayan ya da boş ülke Türkiye sayılır, ulkeOf gibi) */
export function magazaVergisi(country: string | null | undefined): MagazaVergisi {
  return ulkeOf(country).kod === "KE" ? KENYA : TURKIYE;
}

/**
 * Ürünün vergi dairesi (KRA) alanları: menşe ülke, ambalaj birimi, miktar birimi, sınıflandırma kodu. Yalnız Kenya'nın (KRA
 * eTIMS); Türkiye mağazası ÖKC ile çalışır, bu alanların orada karşılığı yok (sahibin kararı, 15 Aralık 2026: "Türkiye ve
 * Kenya ayrı")
 */
export const KRA_ALANLARI = ["menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu"] as const;
export type KraAlani = (typeof KRA_ALANLARI)[number];

/**
 * Şubenin ülkesinde KRA alanları var mı: yalnız Kenya (tanınmayan ya da boş ülke Türkiye sayılır, ulkeOf gibi). Ürün formu,
 * Ürünler listesi, toplu işlem, içe aktarma, katalog dosyası ve veri katmanı bu tek kurala bakar. Koşul şubenin ülkesinden
 * (branches.country), arayüz dilinden değil. Gizlenen alanın kayıtlı değeri silinmez
 */
export function kraAlanlariVar(country: string | null | undefined): boolean {
  return ulkeOf(country).kod === "KE";
}

/** Kodun satırı; ülkenin tablosunda yoksa undefined */
export function kdvOrani(kod: string | null | undefined, country: string | null | undefined): MagazaKdvOrani | undefined {
  if (kod == null) return undefined;
  return magazaVergisi(country).oranlar.find((o) => o.kod === kod);
}

/** Kod ülkenin tablosunda mı */
export function kdvKoduGecerli(kod: string | null | undefined, country: string | null | undefined): boolean {
  return kdvOrani(kod, country) !== undefined;
}

/**
 * Şubenin kayıtlı varsayılanı: tablodaysa kodu; kayıt yoksa null; kayıt var ama tabloda değilse (ör. ülke sonradan
 * değişti ya da oran kaldırıldı) null ve `gecersiz` (ekran uyarır, değer kullanılmaz)
 */
export function subeKdvVarsayilani(kayitli: string | null | undefined, country: string | null | undefined): { kod: string | null; gecersiz: boolean } {
  if (kayitli == null || kayitli === "") return { kod: null, gecersiz: false };
  return kdvKoduGecerli(kayitli, country) ? { kod: kayitli, gecersiz: false } : { kod: null, gecersiz: true };
}

/**
 * Ürünün kullanılan kodu: ürünün kendi kodu; yoksa şubenin geçerli varsayılanı; o da yoksa ülkenin varsayılanı (Kenya B,
 * Türkiye yok: null). Ürünün kodu tabloda değilse de o döner (kasaya gitmez; kural src/lib/perakende/kasa-menu.ts)
 */
export function gecerliKdvKodu(urunKodu: string | null | undefined, country: string | null | undefined, subeVarsayilani: string | null | undefined): string | null {
  if (urunKodu != null && urunKodu !== "") return urunKodu;
  return subeKdvVarsayilani(subeVarsayilani, country).kod ?? magazaVergisi(country).ulkeVarsayilani;
}

/** Kodun kısa gösterimi: Türkiye'de "%20", Kenya'da kodun kendisi ("B") */
export function kdvKisaAdi(kod: string, country: string | null | undefined): string {
  return magazaVergisi(country).kodGider ? kod : `%${kod}`;
}

/** Ülkenin kodlarının listesi metinde: Türkiye "%20, %10, %1 ya da %0"; Kenya "B, C, A" */
export function kdvKodlariMetni(country: string | null | undefined): string {
  const v = magazaVergisi(country);
  const adlar = v.oranlar.map((o) => kdvKisaAdi(o.kod, country));
  return v.kodGider ? adlar.join(", ") : `${adlar.slice(0, -1).join(", ")} ya da ${adlar[adlar.length - 1]}`;
}

/** Kodun ekrandaki kısa hali, kodlu mu bilinirken (istemci): Türkiye "%20" (İngilizcede "20%"), Kenya "B" */
export function kdvKoduGosterimi(kod: string, kodlu: boolean, dil?: string | null): string {
  return kodlu ? kod : dil === "en" ? `${kod}%` : `%${kod}`;
}

/** Ekranların KDV görünümü: Ürünler, ürün formu, toplu işlem, içe aktarma ve Şube ayarları aynı veriyi okur */
export interface KdvGorunumu {
  /** Kasaya vergi kodu gider mi: Kenya'da evet (seçenek KRA kodu), Türkiye'de hayır (seçenek oranın kendisi) */
  kodlu: boolean;
  /** Ürünün KRA alanları bu ülkede var mı (`kraAlanlariVar`): Kenya'da evet, Türkiye'de hayır */
  kra: boolean;
  /** Seçenekler, ekrandaki sırasıyla (önerilen ilk): kod ve şubenin dilinde ad */
  oranlar: { kod: string; ad: string }[];
  /** Kısa liste: Kenya "B 16%, C 0%, A exempt" (Türkçede "B %16, C %0, A muaf"); Türkiye "%20, %10, %1, %0" */
  aciklama: string;
  /** Mağazanın seçtiği (tabloda olan); seçilmemişse null */
  secili: string | null;
  /** Kayıtlı ama ülkenin tablosunda olmayan değer (kullanılmaz; ekran uyarır) */
  gecersiz: string | null;
  /** Kendi oranı olmayan ürünün oranı: mağazanınki, yoksa ülkeninki (Kenya B); Türkiye'de seçilmemişse null */
  varsayilan: string | null;
  /** Ülkenin varsayılanı (Kenya B: kasada doğrudan açılan ürün de bununla başlar); Türkiye'de null */
  ulkeVarsayilani: string | null;
  /** Ev ve yaşam mağazasında genellikle kullanılan (Türkiye %20) */
  oneri: string;
  /** Kasada doğrudan açılan ürünün başladığı kod (Türkiye "10", Kenya "B"; `MagazaVergisi.kasaVarsayilani`) */
  kasaVarsayilani: string;
  /** Kasanın kendi ürün formunda olmayan kodlar (Türkiye "1") */
  kasaFormundaYok: string[];
}

/** Ülkenin tablosundan, mağazanın kayıtlı seçimiyle ekranın görünümü (şubenin dilinde) */
export function kdvGorunumu(country: string | null | undefined, dil: string | null | undefined, kayitli: string | null | undefined): KdvGorunumu {
  const v = magazaVergisi(country);
  const en = dil === "en";
  const sv = subeKdvVarsayilani(kayitli, country);
  const aciklama = v.kodGider
    ? v.oranlar.map((x) => (x.muaf ? `${x.kod} ${en ? "exempt" : "muaf"}` : en ? `${x.kod} ${x.oran}%` : `${x.kod} %${x.oran}`)).join(", ")
    : v.oranlar.map((x) => (en ? `${x.oran}%` : `%${x.oran}`)).join(", ");
  return {
    kodlu: v.kodGider,
    kra: kraAlanlariVar(country),
    oranlar: v.oranlar.map((o) => ({ kod: o.kod, ad: en ? o.ad.en : o.ad.tr })),
    aciklama,
    secili: sv.kod,
    gecersiz: sv.gecersiz ? (kayitli ?? null) : null,
    varsayilan: sv.kod ?? v.ulkeVarsayilani,
    ulkeVarsayilani: v.ulkeVarsayilani,
    oneri: v.oneri,
    kasaVarsayilani: v.kasaVarsayilani,
    kasaFormundaYok: [...v.kasaFormundaYok],
  };
}

/**
 * Kasada doğrudan açılan ürünün notu (Ürünler ekranının kutusu ve Şube ayarları kartı): mağazanın seçtiği oran kasanın
 * kendi varsayılanından farklıysa kasanın varsayılanı ve seçilen oran kasanın formunda yoksa o kod; seçim yoksa ya da
 * kasanınkiyle aynıysa null. Türkiye %20 → { kasaVarsayilani: "10", formdaYok: null }; %1 → formdaYok "1"; Kenya C → B
 */
export function kasaNotu(g: Pick<KdvGorunumu, "secili" | "kasaVarsayilani" | "kasaFormundaYok">): { kasaVarsayilani: string; formdaYok: string | null } | null {
  if (!g.secili || g.secili === g.kasaVarsayilani) return null;
  return { kasaVarsayilani: g.kasaVarsayilani, formdaYok: g.kasaFormundaYok.includes(g.secili) ? g.secili : null };
}

/** Kodun seçenek adı ("%20 genel oran", "B · 16% standard rate"); tabloda yoksa kısa hali */
export function kdvAdi(g: Pick<KdvGorunumu, "oranlar" | "kodlu">, kod: string): string {
  return g.oranlar.find((o) => o.kod === kod)?.ad ?? kdvKoduGosterimi(kod, g.kodlu);
}

/**
 * Mağazanın seçiminde seçeneğin adı: önerilen oranın yanında `oneri` ("ev ve yaşam ürünlerinde genellikle bu"); yalnız
 * Türkiye'de (Kenya'da seçimsiz seçenek kasanın varsayılanını söyler)
 */
export function kdvSecenekAdi(g: Pick<KdvGorunumu, "oranlar" | "kodlu" | "oneri">, kod: string, oneri: string): string {
  return !g.kodlu && kod === g.oneri ? `${kdvAdi(g, kod)} (${oneri})` : kdvAdi(g, kod);
}
