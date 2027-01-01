/*
 * İşlem türünün sorma sınıfı (docs/ASISTAN-ISLEMLER.md § 1.3a): tek tablo. Tek başına hiçbir şey çalıştırmaz; kararı sunucuda
 * `sormadanYapilirMi` ve `onaySinifi` (src/server/assistant-ops/izin-kapisi.ts) verir. Yeni işlem satırsız eklenemez: derleme
 * düşer. Karttaki koşullar (kartSinifi) sınıfı yalnız yükseltir, hiçbir zaman düşürmez.
 *
 * Kural: `hemen` işte onay kişinin sözüdür, `birKez` işte bir, `ikiKez` işte iki dokunuşudur; model hiçbirini veremez.
 */

import type { Dil } from "@/lib/dil";

import { adGeciyor } from "./ad-gecer";
import { kartMetin } from "./kart-metin";
import { moneyLines, OP_META, signedPara } from "./op-contract";
import { isOpName, type OpName } from "./op-specs";
import { confirmAmountsOf, kartDili, planStepsOf, type OpCard } from "./ops";

/**
 * - `hemen`: kart gelir gelmez uygulanır, sonuç kartında Geri al durur
 * - `birKez`: tek Onayla
 * - `ikiKez`: Onayla, sonra Kesin yap (tek kullanımlık anahtarla)
 * - `hic`: asistan yapamaz; kart açılmaz, onay reddedilir (bugün böyle iş araç listesinde yok)
 */
export type SormaSinifi = "hemen" | "birKez" | "ikiKez" | "hic";

export type SormaTablosu = { readonly [N in OpName]?: SormaSinifi };

export const SORMA_SINIFI: { readonly [N in OpName]: SormaSinifi } = {
  // Ürün ve menü
  urun_tukendi_yap: "hemen", // personel de yapar, Geri al açar; yalnız adı sözde geçen ürün
  urun_satisa_ac: "hemen", // Geri al kapatır; başkasının kapattığını açmak tek dokunuş ister (durum)
  urun_kapali_tut: "ikiKez", // bütün şubelerde personelin açmasını da kapatır
  urun_fiyati_degistir: "ikiKez", // fiyat, ortak menü
  urun_ac: "ikiKez", // yeni kayıt, kartla geri alınmaz, ortak menü
  zam_uyarisini_kapat: "birKez", // yalnız uyarı, ama kapanınca maliyet artışı görünmez olur
  recete_degisikligi_oner: "hemen", // reçete değişmez: öneri Onaylar'a düşer, orada ayrıca onaylanır

  // Hatırlatıcı
  hatirlatici_ekle: "hemen", // yalnız hatırlatma; Geri al kapatır
  hatirlatici_ertele: "hemen", // Geri al eski gününe döner
  sabit_giderden_hatirlatici: "hemen", // yalnız hatırlatma; gider değişmez
  hatirlatici_duzenle: "ikiKez", // tutarı ve tekrarı değiştirebilir
  hatirlatici_kapat: "ikiKez", // ödemenin hatırlatması kaybolur
  hatirlatici_odendi: "ikiKez", // ödeme kaydı

  // Fatura ve tedarikçi
  fatura_vadesi_ertele: "hemen", // yalnız gün; yazılı vadesi yoksa geri alınamaz, tek dokunuş ister
  fatura_vadesi_ayarla: "hemen", // yalnız gün; yazılı vadesi yoksa geri alınamaz, tek dokunuş ister
  faturasiz_alim_ertele: "hemen", // yalnız gün
  faturasiz_alim_vadesi: "hemen", // yalnız gün
  faturasiz_alim_bekle: "ikiKez", // uyarıyı 45 gün susturur, erken geri alması yok
  fatura_kontrol_edildi: "birKez", // inceleme işareti: bakıldığını kişi söyler
  aday_fatura_ayri_alim: "birKez", // yanlışsa aynı alım iki kez sayılır
  fatura_kategorisi: "ikiKez", // Gelir-gider satırları değişir, tedarikçinin sonraki faturalarını da etkiler
  fatura_okut: "birKez", // günlük okuma sınırından düşer, geri alınmaz
  fatura_odendi: "ikiKez", // para hareketi
  tedarikci_odemesi_ekle: "ikiKez", // para hareketi, yalnız ekrandan geri alınır
  tedarikci_borcu_ekle: "ikiKez", // borç kaydı, yalnız ekrandan geri alınır
  faturasiz_alim_odendi: "ikiKez", // para hareketi, yalnız ekrandan geri alınır

  // Kasa ve gider
  kasa_satiri_ayri_tut: "birKez", // yanlışsa aynı alım iki kez sayılır
  kasadan_alim_gidere_yaz: "ikiKez", // gider yazar, yalnız ekrandan geri alınır
  kasadan_alim_listeden_cikar: "ikiKez", // o alım gidere yazılmadan listeden çıkar
  kasadan_cikan_ekle: "ikiKez", // para hareketi, yalnız ekrandan geri alınır
  harcama_ekle: "ikiKez", // gider yazar, yalnız ekrandan geri alınır
  kasa_epostasini_yeniden_gonder: "ikiKez", // giden e-posta geri alınmaz
  sabit_gider_kaydet: "ikiKez", // her ayın gideri
  sabit_gider_bitir: "ikiKez", // her ayın gideri
  yatirim_kaydi: "ikiKez", // para kaydı
  gelir_gider_hucresi: "ikiKez", // ayın kârı değişir
  hakedis_ay_kaydi: "ikiKez", // gelen para kaydı
  nakit_bakiye: "ikiKez", // nakit planının başladığı para
  nakit_tahmin_kalemi: "hemen", // yalnız tahmin; Geri al eski hâline döner
  ay_notu: "hemen", // yalnız not; ayın ilk notu geri alınamaz, tek dokunuş ister
  aylik_ayar_degistir: "ikiKez", // bütün şubelerin hesabı

  // Hammadde, stok, sayım
  hammadde_tahmini: "hemen", // yalnız işaret
  hammadde_bilgisi_duzenle: "hemen", // yazılı bilgi; sayım grubu değişiyorsa tek dokunuş ister (durum)
  hammadde_fiyati_degistir: "ikiKez", // fiyat, bütün maliyetler
  hammadde_aktiflik: "ikiKez", // sayımdan ve listelerden düşürür
  hammadde_ac: "ikiKez", // yeni kayıt, kartla geri alınmaz
  parasut_urun_bagla: "ikiKez", // sonraki faturalar hammaddenin fiyatını yazar
  parasut_hammadde_degil: "birKez", // yanlışsa ürünün faturaları stok ve maliyete hiç girmez
  fiyat_onerisini_onayla: "ikiKez", // fiyat yazar
  fiyat_onerisini_reddet: "ikiKez", // fiyat kararı, sonrakileri de kapatabilir
  fiyat_kararini_geri_al: "ikiKez", // fiyat kararı, kartla geri alınmaz
  zayi_ikram_ekle: "ikiKez", // stok ve maliyet, yalnız ekrandan geri alınır
  mal_girisi_ekle: "ikiKez", // stok, yalnız ekrandan geri alınır
  sayim_miktari: "ikiKez", // stok ve ayın maliyeti

  // Personel ve vardiya
  vardiya_hucre_yaz: "ikiKez", // personel, ücret
  vardiya_hafta_yaz: "ikiKez", // personel, toplu
  vardiya_hafta_kopyala: "ikiKez", // personel, toplu
  vardiya_gun_bosalt: "ikiKez", // personel, toplu
  personel_ise_giris: "ikiKez", // maaş, yalnız ekrandan geri alınır
  personel_bitis_ayi: "ikiKez", // maaş
  personel_ucret_degistir: "ikiKez", // maaş
};

const SIRA: readonly SormaSinifi[] = ["hemen", "birKez", "ikiKez", "hic"];
export const isSormaSinifi = (v: unknown): v is SormaSinifi => typeof v === "string" && (SIRA as readonly string[]).includes(v);

/** İki sınıftan çok soranı */
export const yuksekSinif = (a: SormaSinifi, b: SormaSinifi): SormaSinifi => (SIRA.indexOf(a) >= SIRA.indexOf(b) ? a : b);

/** İşin tablodaki sınıfı; tabloda olmayan ad iki kez sorulur */
export const tabloSinifi = (tool: string, tablo: SormaTablosu = SORMA_SINIFI): SormaSinifi => (isOpName(tool) && Object.hasOwn(tablo, tool) ? (tablo[tool] ?? "ikiKez") : "ikiKez");

/** `hemen` işin neden tek dokunuş istediği (kart söyler) */
export const SORMA_NEDENLERI = ["oneri", "geriAlinamaz", "durum", "disMetin", "ad"] as const;
export type SormaNedeni = (typeof SORMA_NEDENLERI)[number];
export const isSormaNedeni = (v: unknown): v is SormaNedeni => typeof v === "string" && (SORMA_NEDENLERI as readonly string[]).includes(v);

/** Kartın sorma koşulları: hepsini sunucu hesaplar (plan.ts), model veremez */
export interface SormaKosullari {
  /** Sonuç kartında Geri al olacak mı */
  geriAlinir: boolean;
  /** Yanıtta ve geçmişinde dış metin okunmadı (dis-metin.ts); bilinmiyorsa okunmuş sayılır */
  temiz?: boolean;
  /** Kaydın şimdiki hâli yeniden sormayı gerektiriyor (ör. ürünü başkası kapatmış) */
  durum?: boolean;
  /** Kartı asistanın önerisi açtı */
  oneri?: boolean;
  /** İşin adı ya da adları: hepsi kişinin sözünde geçmeli */
  adlar?: readonly string[];
  /** Aynı türden öteki kayıtların adları: sözde kartın adını içeren daha uzun bir ad geçiyorsa hangisi olduğu kesin değil */
  karisan?: readonly string[];
  /** Aynı adla birden çok kayıt var: söz hangisi olduğunu söylemez */
  belirsiz?: boolean;
  /** Kişinin o anki iletisi */
  soz?: string;
}

/** Kişinin sözü işin adını (karışmadan) söylüyor mu */
function adiSoyledi(k: SormaKosullari): boolean {
  const { adlar = [], soz } = k;
  if (!soz || k.belirsiz || !adlar.length || !adlar.every((a) => adGeciyor(a, soz))) return false;
  return !(k.karisan ?? []).some((x) => !adlar.includes(x) && adlar.some((a) => adGeciyor(a, x)) && adGeciyor(x, soz));
}

/** Kartın sınıfı: tablo, sonra koşullar. Yalnız `hemen` işte koşullara bakılır, tutmayan ilk koşul `neden`dir */
export function kartSinifi(tool: string, k: SormaKosullari): { sinif: SormaSinifi; neden?: SormaNedeni } {
  const sinif = tabloSinifi(tool);
  if (sinif !== "hemen") return { sinif };
  const neden: SormaNedeni | null = k.oneri ? "oneri" : !k.geriAlinir ? "geriAlinamaz" : k.durum ? "durum" : k.temiz !== true ? "disMetin" : adiSoyledi(k) ? null : "ad";
  return neden ? { sinif: "birKez", neden } : { sinif };
}

/** Çok adımlı planın sınıfı: adımların en çok soranı, en az tek dokunuş; adımı okunamayan plan iki kez sorulur */
export const planSinifi = (tools: readonly string[]): SormaSinifi => (tools.length ? tools.reduce<SormaSinifi>((s, t) => yuksekSinif(s, tabloSinifi(t)), "birKez") : "ikiKez");

/** İkinci soruda en çok bu kadar tutar yazılır; ötekiler kartta */
const SORU_TUTAR = 3;

/**
 * "Kesin yap"tan önceki soru: kartın başlığı (işin adı) ve tutarı. Metni sunucu yazar (kartın saklı hâlinden); şablon okuyanın,
 * tutarlar kartın dilinde. Kişiye bağlı tutar (maaş) kartta zaten yazılı olduğu için burada da yazılır: sesli okunmaz
 * (`kisiselTutarVar`)
 */
export function ikinciSoru(card: Pick<OpCard, "title" | "confirmAmounts" | "money" | "steps" | "dil">, dil: Dil = "tr"): string {
  const kd = kartDili(card);
  const yazilan = confirmAmountsOf(card).map((a) => `${a.label}: ${signedPara(a.amount, undefined, kd).replace(/^\+/, "")}`);
  const etki = [...moneyLines(card.money), ...planStepsOf(card).flatMap((s) => moneyLines(s.money))].map((m) => `${m.label}: ${signedPara(m.delta, m.birim, kd)}`);
  const tutarlar = yazilan.length ? yazilan : etki;
  return kartMetin(dil).kart.kesinSoru(card.title.replace(/[.\s]+$/, ""), tutarlar.slice(0, SORU_TUTAR).join("; "), Math.max(0, tutarlar.length - SORU_TUTAR));
}

/** İkinci soruda kişiye bağlı tutar (maaş, ücret) olabilir mi: ekranda yazılır, sesli okunmaz */
export function kisiselTutarVar(tool: string, card: Pick<OpCard, "money" | "steps">): boolean {
  const kisisel = (t: string, money: unknown) => (isOpName(t) && OP_META[t].moneyPersonal === true) || moneyLines(money).some((m) => m.personal);
  return kisisel(tool, card.money) || planStepsOf(card).some((st) => kisisel(st.tool, st.money));
}
