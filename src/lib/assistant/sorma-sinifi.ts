/*
 * İşlem türünün sorma sınıfı (docs/ASISTAN-ISLEMLER.md § 1.3a): tek tablo. Tek başına hiçbir şey çalıştırmaz; kararı sunucuda
 * `sormadanYapilirMi` ve `onaySinifi` (src/server/assistant-ops/izin-kapisi.ts) verir. Yeni işlem satırsız eklenemez: derleme
 * düşer. Karttaki koşullar (kartSinifi) sınıfı yalnız yükseltir, hiçbir zaman düşürmez.
 *
 * Kural: `hemen` işte onay kişinin sözüdür, `birKez` işte bir, `ikiKez` işte iki dokunuşudur; model hiçbirini veremez. İki kez
 * sorulanlar para, fiyat, stok miktarı, personel ve toplu iştir; para yazmayan ve kartla geri alınmayan iş bir kez sorulur.
 */

import { ALL_BRANCHES, type BranchRow, type BranchScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";

import { adaYonelme, adGeciyor, adYerleri, aynenYerleri, cogulEkli, dahaUzunAd, firmaCekirdegi, halEkli, iyelikEkli, kisaSoz, kucuk, mastarHali, olumsuzAd, sade, sozcukleriGeciyor, sozcuklere, tamlananHali } from "./ad-gecer";
import { gorunumHali } from "./gorunum";
import { kartMetin } from "./kart-metin";
import { moneyLines, OP_META, signedPara } from "./op-contract";
import { isOpName, type OpName } from "./op-specs";
import { confirmAmountsOf, kartDili, planStepsOf, type OpCard } from "./ops";
import type { AssistantTurn } from "./protocol";
import { QUESTION_MARK } from "./question";
import { degerleriOku, type DegerBaglami, type KartDegerleri } from "./soz-deger";
import { adsizSoz, ayniMetin, baskasiniGosterir, istekDegil, sozuCoz } from "./soz-istek";
import { acikKomut, komutKarismis } from "./soz-izin";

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
  urun_ac: "birKez", // yeni kayıt, para yazmaz; kartla geri alınmaz, ortak menü
  zam_uyarisini_kapat: "birKez", // yalnız uyarı, ama kapanınca maliyet artışı görünmez olur
  recete_degisikligi_oner: "hemen", // reçete değişmez: öneri Onaylar'a düşer, orada ayrıca onaylanır

  // Hatırlatıcı
  hatirlatici_ekle: "hemen", // yalnız hatırlatma; Geri al kapatır
  hatirlatici_ertele: "hemen", // Geri al eski gününe döner
  sabit_giderden_hatirlatici: "hemen", // yalnız hatırlatma; gider değişmez
  hatirlatici_duzenle: "birKez", // yalnız hatırlatma; tutarı ve tekrarı değiştirebilir
  hatirlatici_kapat: "birKez", // ödeme değişmez ama hatırlatması kaybolur
  hatirlatici_odendi: "ikiKez", // ödeme kaydı

  // Fatura ve tedarikçi
  fatura_vadesi_ertele: "hemen", // yalnız gün; yazılı vadesi yoksa geri alınamaz, tek dokunuş ister
  fatura_vadesi_ayarla: "hemen", // yalnız gün; yazılı vadesi yoksa geri alınamaz, tek dokunuş ister
  faturasiz_alim_ertele: "hemen", // yalnız gün
  faturasiz_alim_vadesi: "hemen", // yalnız gün
  faturasiz_alim_bekle: "birKez", // para yazmaz; uyarıyı 45 gün susturur, erken geri alması yok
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
  kasa_epostasini_yeniden_gonder: "birKez", // para yazmaz; giden e-posta geri alınmaz
  sabit_gider_kaydet: "ikiKez", // her ayın gideri
  sabit_gider_bitir: "ikiKez", // her ayın gideri
  yatirim_kaydi: "ikiKez", // para kaydı
  gelir_gider_hucresi: "ikiKez", // ayın kârı değişir
  hakedis_ay_kaydi: "ikiKez", // gelen para kaydı
  nakit_bakiye: "ikiKez", // nakit planının başladığı para
  nakit_tahmin_kalemi: "hemen", // yalnız tahmin; Geri al eski hâline döner
  ay_notu: "birKez", // yalnız not, ama ayın kaydında kalır
  aylik_ayar_degistir: "ikiKez", // bütün şubelerin hesabı
  faturanin_geldigi_sube: "ikiKez", // faturanın gideri başka şubeye geçer
  bulgu_yaz: "birKez", // yalnız not; ekranda herkes görür
  bulgu_cozuldu: "birKez", // yalnız işaret; Geri al açar

  // Hammadde, stok, sayım
  hammadde_tahmini: "hemen", // yalnız işaret
  hammadde_bilgisi_duzenle: "hemen", // yazılı bilgi; sayım grubu ya da dolu not değişiyorsa tek dokunuş ister (durum)
  hammadde_fiyati_degistir: "ikiKez", // fiyat, bütün maliyetler
  hammadde_aktiflik: "birKez", // para yazmaz; sayımdan ve listelerden düşürür, Geri al açar
  hammadde_ac: "birKez", // yeni kayıt, kartla geri alınmaz
  parasut_urun_bagla: "ikiKez", // sonraki faturalar hammaddenin fiyatını yazar
  parasut_hammadde_degil: "birKez", // yanlışsa ürünün faturaları stok ve maliyete hiç girmez
  fiyat_onerisini_onayla: "ikiKez", // fiyat yazar
  fiyat_onerisini_reddet: "birKez", // fiyat değişmez; sonraki önerileri de kapatabilir
  fiyat_kararini_geri_al: "ikiKez", // fiyat kararı, kartla geri alınmaz
  zayi_ikram_ekle: "birKez", // kasanın günlük işi; yalnız ekrandan geri alınır
  mal_girisi_ekle: "ikiKez", // stok, yalnız ekrandan geri alınır
  sayim_miktari: "ikiKez", // stok ve ayın maliyeti
  kritik_stok_esigi: "birKez", // yalnız uyarı sınırı; stok ve sipariş değişmez
  alim_yok_isaretle: "birKez", // yalnız ayın sayım sapması hesaplanır; para yazmaz

  // Kontrol listesi, karaoke, kişisel hatırlatıcı
  kontrol_maddesi_yanitla: "hemen", // yalnız bugünün maddesine ilk "Tamam"; ölçüm, not, sorun ve değişen yanıt tek dokunuş ister (durum)
  kontrol_listesi_ac: "birKez", // yeni liste; personelin ekranına çıkar
  kontrol_listesi_duzenle: "birKez",
  kontrol_listesi_etkinlik: "birKez", // kapanınca personelden istenmez, Geri al açar
  kontrol_maddesi_kaydet: "birKez",
  kontrol_maddesi_tasi: "birKez", // yalnız sıra
  kontrol_maddesi_geri_ekle: "birKez",
  karaoke_sayaci_baslat: "birKez", // Geri al sayacı bitirir ama seans ayın karaokesinde sayılı kalır
  karaoke_uzat: "ikiKez", // geri alınamaz; biten saati geri çeken iş yok
  karaoke_bitir: "birKez",
  hatirlaticim_kaydet: "hemen", // yalnız kişinin kendisine yeni hatırlatıcı; var olanı değiştirmek tek dokunuş ister (durum)
  hatirlaticim_tamamla: "birKez", // tekrarlayanı sonraki gününe geçirir
  hatirlaticim_ertele: "birKez",

  // Panelin görünümü ve siteden okunan satış
  sube_gorunumu: "hemen", // kayıt yazmaz, yalnız ekranda hangi şubenin göründüğü; Geri al önceki görünüm
  site_satislarini_yenile: "birKez", // kaynaktan yeniden okur ama ayın gelirini ve kârını değiştirebilir; kapanmış ayda iki kez (kapaliAy)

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
export const SORMA_NEDENLERI = ["oneri", "takip", "geriAlinamaz", "butunSubeler", "durum", "disMetin", "sube", "ad", "istek", "deger"] as const;
export type SormaNedeni = (typeof SORMA_NEDENLERI)[number];
export const isSormaNedeni = (v: unknown): v is SormaNedeni => typeof v === "string" && (SORMA_NEDENLERI as readonly string[]).includes(v);

/** Gün taşıyan işler: sözdeki gün ileri zaman değil, kartın günüdür */
const GUNLU: ReadonlySet<string> = new Set<OpName>(["hatirlatici_ekle", "hatirlatici_ertele", "sabit_giderden_hatirlatici", "fatura_vadesi_ertele", "fatura_vadesi_ayarla", "faturasiz_alim_ertele", "faturasiz_alim_vadesi", "hatirlaticim_kaydet"]);
/** Kişinin sözünden değer yazan işler: önizleme değerlerini (`degerler`) vermek zorunda */
const DEGERLI: ReadonlySet<string> = new Set<OpName>([...(GUNLU as ReadonlySet<OpName>), "recete_degisikligi_oner", "hammadde_bilgisi_duzenle"]);
/** Vade yazan işler: kaydın şimdiki vadesi bilinmeden karar verilmez (soz-deger.ts › simdikiGun) */
const VADE_YAZAN: ReadonlySet<string> = new Set<OpName>(["fatura_vadesi_ayarla", "faturasiz_alim_vadesi"]);
/** Menüdeki ürünün ya da hammaddenin işleri: adın yanındaki sözcüğe ve boya bakılır ("latte sütü", "latte M") */
const URUNLU: ReadonlySet<string> = new Set<OpName>(["urun_tukendi_yap", "urun_satisa_ac", "hammadde_tahmini", "hammadde_bilgisi_duzenle"]);
/** Adını modelin yazdığı kayıtlar: adda komut geçiyorsa kişinin sözü ada karışmış olabilir */
const ADI_MODELDEN: ReadonlySet<string> = new Set<OpName>(["hatirlatici_ekle", "hatirlaticim_kaydet"]);
/** Adı cümle olabilen kayıtlar ("Fırını aç", "Kirayı yatır"): "fırını açma" adın ek almış hâli değil, olumsuzudur */
const ADI_CUMLE: ReadonlySet<string> = new Set<OpName>(["kontrol_maddesi_yanitla", "hatirlaticim_kaydet"]);

/** Kaydı hep bütün işletmenin olan işler (fatura da işletme geneli olabilir): ekranında şube seçeneği yok, panelde seçili şube bir şey söylemez */
const SUBESIZ: ReadonlySet<string> = new Set<OpName>(["hammadde_tahmini", "hammadde_bilgisi_duzenle", "nakit_tahmin_kalemi", "faturasiz_alim_ertele", "faturasiz_alim_vadesi", "fatura_vadesi_ertele", "fatura_vadesi_ayarla"]);

/** Kartın sorma koşulları: hepsini sunucu hesaplar (plan.ts), model veremez. Verilmeyen koşul tutmuyor sayılır */
export interface SormaKosullari {
  /** Sonuç kartında Geri al olacak mı */
  geriAlinir: boolean;
  /** Yanıtta ve geçmişinde dış metin okunmadı (dis-metin.ts); bilinmiyorsa okunmuş sayılır */
  temiz?: boolean;
  /** Kaydın şimdiki hâli yeniden sormayı gerektiriyor (ör. ürünü başkası kapatmış) */
  durum?: boolean;
  /** Kapanmış aya yazıyor: sınıfı ne olursa olsun iki kez sorulur */
  kapaliAy?: boolean;
  /** Kartı asistanın önerisi açtı */
  oneri?: boolean;
  /** İleti asistanın önerdiği cümleydi (takip önerisi düğmesi) */
  takip?: boolean;
  /** İşin adı ya da adları: hepsi kişinin sözünde geçmeli */
  adlar?: readonly string[];
  /** Aynı türden öteki kayıtların adları: sözde kartın adını içeren daha uzun bir ad geçiyorsa hangisi olduğu kesin değil */
  karisan?: readonly string[];
  /** Adın yanında geçince başka bir kaydı gösteren öteki adlar (üründe hammaddeler) */
  sozluk?: readonly string[];
  /** Aynı adla birden çok kayıt var: söz hangisi olduğunu söylemez */
  belirsiz?: boolean;
  /** Kaydın seçenekli sorudaki metni: kişi düğmesine bastıysa kayıt belirsiz değildir */
  secenek?: readonly string[];
  /** Kaydın şubesi: kimliği, işletme geneliyse null, bütün şubelerin ortak menüsüyse ALL_BRANCHES */
  kayitSubesi?: BranchScope | null;
  /** Panelde seçili şube ("Tümü" ise ALL_BRANCHES) ve işletmenin etkin şubeleri */
  secili?: BranchScope;
  subeler?: readonly Pick<BranchRow, "id" | "name" | "kind">[];
  /** Kartın yazacağı, kişinin söylemiş olması gereken değerler */
  degerler?: KartDegerleri;
  /** İki yönlü işin yönü ve hammadde kartının değiştirdiği alanlar: sözdeki eylem ve alan bunlara uymalı (soz-izin.ts) */
  yon?: boolean;
  alanlar?: readonly string[];
  /** Reçete önerisinde hammaddenin birimi: sözde başka birim geçerse sorulur */
  birim?: string;
  gun?: DegerBaglami;
  ingilizce?: boolean;
  /** Kişinin o anki sözü: son iletisi; seçenekli soruyu yanıtladıysa önceki isteğiyle birlikte (kisininSozu) */
  soz?: string;
  /** Seçenekli soruya verdiği yanıt */
  secim?: string;
}

// dil-sabit: söz tanıma
const SUBE_GENEL = new Set(["sube", "subesi", "magaza", "magazasi", "kafe", "cafe", "coffee", "the", "branch"]);
// dil-sabit: söz tanıma
const ISLETME_GENELI = /\b(?:isletme\s*gene|butun\s+sube|tum\s+sube|whole\s+business|business-?\s*wide|company-?\s*wide|all\s+(?:the\s+)?(?:branches|locations|shops))/;

/** Şube adı sözde geçiyor olabilir mi: ek aranmaz ("marinadakini"), fazladan yakalamak yalnız bir kez sordurur */
function subeGeciyorMu(ad: string, soz: string): boolean {
  const s = sozcuklere(soz).map((w) => sade(w.yalin));
  const a = sozcuklere(ad).map((w) => sade(w.yalin)).filter((w) => w.length > 2 && !SUBE_GENEL.has(w));
  return a.length ? a.some((w) => s.some((x) => x.startsWith(w))) : adGeciyor(ad, soz);
}

/**
 * Şube kuralı, bütün `hemen` işlerde tek yerde: söz bir şubeyi söylüyor, iş başkasını ya da hepsini etkiliyorsa; kaydın şubesi ne
 * panelde seçili ne sözde geçiyorsa; panelde tek şube seçiliyken şubesi seçilebilen kayıt (hatırlatıcı) işletme geneliyse sorulur.
 * Tek şubeli işletmede kural yok
 */
function subeNedeni(tool: string, k: SormaKosullari): "butunSubeler" | "sube" | null {
  // Kişinin kendi hatırlatıcısının şubesi yok; sözdeki şube adı hatırlatıcının adında değilse izin listesi zaten sorar
  // Şube görünümünün kaydı yok: sözde geçen şube hedefin kendisidir, adını sozNedeni arar
  if (tool === "hatirlaticim_kaydet" || tool === "sube_gorunumu") return null;
  const { kayitSubesi, secili, subeler = [], soz = "" } = k;
  if (kayitSubesi === undefined || secili === undefined) return "sube";
  if (subeler.filter((b) => b.kind === "fiziksel").length === 1) return null;
  const gecen = subeler.filter((b) => subeGeciyorMu(b.name, soz)).map((b) => b.id);
  // yönetici-kapsamı: kapali bütün şubelere yazan kart ona kapalı (arac-kapsami.ts)
  if (kayitSubesi === ALL_BRANCHES) return gecen.length ? "butunSubeler" : null;
  // yönetici-kapsamı: muaf onun "Tümü"sü (küme) tek şube sayılmaz: şubesi yazılmamış kart sorulur
  if (kayitSubesi === null) return gecen.length || (secili !== ALL_BRANCHES && !SUBESIZ.has(tool)) ? "sube" : null;
  if (gecen.some((id) => id !== kayitSubesi)) return "sube";
  const ad = subeler.find((b) => b.id === kayitSubesi)?.name;
  return secili === kayitSubesi || (ad !== undefined && adGeciyor(ad, soz)) ? null : "sube";
}

/** Kişi "işletme geneli" ya da "bütün şubeler" dedi mi */
export const isletmeGeneliDedi = (soz: string): boolean => ISLETME_GENELI.test(sade(kucuk(soz)));

/** Borcun türünü söyleyen sözcükler: fatura ya da faturasız alım ("malı", "mallar"; "maliyet" değil) */
// dil-sabit: söz tanıma
const BORC_TURU = /^(?:fatura|alim|mal(?:[iae]|[iu]n(?:[iuae]|[iu]n)?|l[ae]r\p{L}*)?$|invoice|bill|purchase)/u;

/** Vade sözünde kaydın türü söylendi mi (fatura mı, faturasız alım mı); tedarikçinin kendi adında geçen sözcük sayılmaz */
export function turuSoyledi(soz: string, tedarikci: string): boolean {
  const w = sozcuklere(soz);
  const adinda = adYerleri(firmaCekirdegi(tedarikci), w);
  return w.some((x, i) => BORC_TURU.test(sade(x.yalin)) && !adinda.some(([a, b]) => i >= a && i < b));
}

/** "-ye / -ya" ile biten, kişiye yönelme olmayan başlangıçlar: adın kendisi ("belediye ruhsatı") ya da yer ("bankaya para yatır") */
// dil-sabit: söz tanıma
const KISI_DEGIL = /^(?:belediye|hediye|nakliye|kirtasiye|itfaiye|terbiye|boya|soya|maya|dosya|kimya|dunya|(?:banka|posta|magaza|kargo|depo|kasa)ya|kafeye)$/;
/** "-ye / -ya" almayan yönelmeler: çoğul ("garsonlara") */
const COGULA = /^\p{L}+l[ae]r(?:[iu]m(?:[iu]z)?)?[ae]$/u;
/** Ünsüzle biten görevler, yakınlar ve adın ardındaki hitaplar ("yeni garsona", "ayşe hanıma"): ilk iki sözcükte aranır */
// dil-sabit: söz tanıma
const KISIYE = /^(?:(?:ekib|garson|barmen|kasiyer|mudur|sef|patron|ortag|personel|calisan|stajyer|avukat|eleman|hanim|bey|kiz|ogul)(?:[iu]m(?:[iu]z)?)?[ae]|(?:anne|baba|abla|abi|es|kardes|kiz|ogl)(?:[iu]?[mn](?:[iu]z)?|s?[iu]n)[ae]|abiye|ablaya|herkese|hep[iu][mn][iu]ze|ona|size|bize)$/;

/**
 * Kişisel hatırlatıcının başlığında başkası var mı ("Ali'ye toplantı", "Muhasebeciye KDV"): kişi haberin ona gideceğini sanır,
 * oysa yalnız kendisine hatırlatılır. Kesmesiz yazılan yönelme ilk sözcükte (görev, yakın ve hitap ilk ikisinde) aranır;
 * "muhasebeciye uğramayı" kişinin kendi işidir. Kesmesiz özel ad: adaYonelme
 */
function baskasina(baslik: string, mastar: boolean, soz: string): boolean {
  const w = sozcuklere(baslik).map((x) => ({ ad: sade(x.yalin), ek: x.ek }));
  if (w.some((x) => /^[yn]?[ae]$/.test(x.ek))) return true;
  const isi = mastar ? 2 : 1;
  if (w.slice(0, 2).some((x, i) => w.length > i + isi && KISIYE.test(x.ad))) return true;
  if (w.length <= isi) return false;
  const ilk = w[0].ad;
  return COGULA.test(ilk) || (/[aeiou]y[ae]$/.test(ilk) && !KISI_DEGIL.test(ilk)) || (!mastar && adaYonelme(baslik, soz));
}

/**
 * Kişinin sözü işin adını (karışmadan) söylüyor mu, kartın yazacağı değerleri söylüyor mu ve düz, açık bir komut mu. Kararı izin
 * listesi verir (soz-izin.ts); soz-istek.ts'in kalıpları ikinci bekçidir
 */
function sozNedeni(tool: string, k: SormaKosullari): "ad" | "istek" | "deger" | null {
  const { karisan = [], soz } = k;
  const kartAdlari = k.adlar ?? [];
  // Adın sözdeki hâli: "Sütçüyü ara" ← "sütçüyü aramamı hatırlat", "Süt" ← "latte M'nin sütünü 200 ml yap"
  const hali = tool === "hatirlaticim_kaydet" ? mastarHali : tool === "recete_degisikligi_oner" ? tamlananHali : null;
  const adlar = hali && soz ? kartAdlari.map((a) => hali(a, soz)) : kartAdlari;
  const secildi = k.secim !== undefined && (k.secenek ?? []).some((x) => ayniMetin(x, k.secim!));
  if (!soz || !kisaSoz(soz) || (k.belirsiz && !secildi) || !adlar.length || !adlar.every((a) => adGeciyor(a, soz))) return "ad";
  const baska = karisan.filter((x) => !kartAdlari.includes(x));
  if (baska.some((x) => adlar.some((a) => (dahaUzunAd(x, a) && sozcukleriGeciyor(x, soz)) || (adGeciyor(a, x) && adGeciyor(x, soz))))) return "ad";
  const urunlu = URUNLU.has(tool);
  // Çoğul ad, onu taşıyan başka kayıt da varsa hepsi demek olabilir ("latteleri kapat", "close lattes")
  if (adlar.some((a) => cogulEkli(a, soz) && baska.some((x) => dahaUzunAd(x, a)))) return "ad";
  const metinler = k.degerler?.metinler ?? [];
  const sube = k.subeler?.filter((b) => b.kind === "fiziksel");
  // Seçilen kaydın düğmesindeki gün ve tutar kişinin yazdığı değer değildir
  const cozulmus = sozuCoz(soz, adlar, metinler, {
    bilinen: [...(k.degerler?.bilinenMetinler ?? []), ...(secildi ? [k.secim!] : [])],
    sube: (sube?.length === 1 ? sube[0] : sube?.find((b) => b.id === k.kayitSubesi))?.name,
  });
  // "lattem geldi", "latteniz bitti": masadaki bardaktır, menüdeki ürün değil
  if (tool.startsWith("urun_") && adlar.some((a) => iyelikEkli(a, soz))) return "istek";
  // "latteye", "latteyle": ürünün kendisi kapanmıyor
  if ((tool.startsWith("urun_") || tool === "kontrol_maddesi_yanitla") && adlar.some((a) => halEkli(a, soz))) return "istek";
  if (ADI_CUMLE.has(tool) && adlar.some((a) => olumsuzAd(a, soz))) return "istek";
  // yönetici-kapsamı: kapali bütün şubelere yazan kart ona kapalı (arac-kapsami.ts)
  if (baskasiniGosterir(cozulmus, { sozluk: [...baska, ...(k.sozluk ?? [])], urun: urunlu, ortakMenu: k.kayitSubesi === ALL_BRANCHES })) return "ad";
  if (istekDegil(cozulmus, { gunlu: GUNLU.has(tool), ingilizce: k.ingilizce === true, kapatir: tool === "urun_tukendi_yap", bildirim: tool === "kontrol_maddesi_yanitla" })) return "istek";
  // Modelin yazdığı metin (hatırlatıcının adı da) yalnız AYNEN söylenmişse sözden çıkar; içinde komut varsa sorulur
  // "depoyu kontrol etmeyi hatırlat": adın kendi fiili komut değildir
  const modelinAdi = ADI_MODELDEN.has(tool) ? kartAdlari.map((a, i) => ({ ad: a, mastar: a !== adlar[i] })) : [];
  const modelinki = [...metinler, ...modelinAdi.map(({ ad, mastar }) => (mastar ? ad.replace(/\s+et(?:mek)?$/i, "") : ad))];
  if (modelinki.some((x) => komutKarismis(sozcuklere(x).map((w) => sade(w.yalin))))) return "istek";
  if (tool === "hatirlaticim_kaydet" && modelinAdi.some(({ ad, mastar }) => baskasina(ad, mastar, soz))) return "istek";
  // İki alan birden yazılıyorsa hangi metnin hangisine ait olduğu karışabilir
  if ((k.alanlar?.length ?? 0) > 1) return "deger";
  if (VADE_YAZAN.has(tool) && k.degerler?.simdikiGun === undefined) return "deger";
  const kalan = !DEGERLI.has(tool) ? adsizSoz(cozulmus) : k.degerler && k.gun && metinler.every((x) => aynenYerleri(x, sozcuklere(soz)).length) ? degerleriOku(adsizSoz(cozulmus), k.degerler, k.gun) : null;
  if (kalan === null) return "deger";
  return acikKomut(tool, soz, kalan, tool === "sube_gorunumu" ? { ...k, hal: gorunumHali(adlar[0], soz) } : k) ? null : "istek";
}

/** Kartın sınıfı: tablo, sonra koşullar. Kapanmış aya yazan kart iki kez sorulur; öteki koşullara yalnız `hemen` işte bakılır, tutmayan ilk koşul `neden`dir */
export function kartSinifi(tool: string, k: SormaKosullari): { sinif: SormaSinifi; neden?: SormaNedeni } {
  const sinif = yuksekSinif(tabloSinifi(tool), k.kapaliAy ? "ikiKez" : "hemen");
  if (sinif !== "hemen") return { sinif };
  const sube = subeNedeni(tool, k);
  const neden: SormaNedeni | null = k.oneri
    ? "oneri"
    : k.takip
      ? "takip"
      : !k.geriAlinir
        ? "geriAlinamaz"
        : sube === "butunSubeler"
          ? sube
          : k.durum
            ? "durum"
            : k.temiz !== true
              ? "disMetin"
              : (sube ?? sozNedeni(tool, k));
  return neden ? { sinif: "birKez", neden } : { sinif };
}

/** Seçenekli soru zincirinde en çok bu kadar ileti geriye bakılır */
const SORU_ZINCIRI = 3;

/**
 * Kişinin o anki sözü. Son ileti asistanın seçenekli sorusunun yanıtıysa ("Kira · Tuzla · 15.01.2027") istek bir önceki
 * iletisindedir: ikisi birlikte okunur
 */
export function kisininSozu(turns: readonly AssistantTurn[] | undefined): { soz?: string; secim?: string } {
  const son = turns?.at(-1);
  if (son?.role !== "user") return {};
  const parcalar = [son.text.trim()];
  for (let i = turns!.length - 2; i > 0 && parcalar.length <= SORU_ZINCIRI; i -= 2) {
    if (turns![i].role !== "assistant" || !turns![i].text.includes(QUESTION_MARK) || turns![i - 1].role !== "user") break;
    parcalar.unshift(turns![i - 1].text.trim());
  }
  return { soz: parcalar.join(", "), ...(parcalar.length > 1 ? { secim: son.text.trim() } : {}) };
}

/** Çok adımlı planın sınıfı: adımların en çok soranı, en az tek dokunuş; adımı okunamayan plan iki kez sorulur */
export const planSinifi = (tools: readonly string[]): SormaSinifi => (tools.length ? tools.reduce<SormaSinifi>((s, t) => yuksekSinif(s, tabloSinifi(t)), "birKez") : "ikiKez");

/** İkinci soruda en çok bu kadar tutar yazılır; ötekiler kartta */
const SORU_TUTAR = 3;

/**
 * "Kesin yap"tan önceki soru: kartın başlığı (işin adı) ve tutarı; başlıkta zaten yazan tutar yinelenmez. Metni sunucu yazar
 * (kartın saklı hâlinden); şablon okuyanın, tutarlar kartın dilinde. Kişiye bağlı tutar (maaş) kartta zaten yazılı olduğu için
 * burada da yazılır ama sesli okunmaz (`kisiselTutarVar`); `tutarsiz`: okunabilecek iletiye giren, tutarsız soru
 */
export function ikinciSoru(card: Pick<OpCard, "title" | "confirmAmounts" | "money" | "steps" | "dil">, dil: Dil = "tr", { tutarsiz = false }: { tutarsiz?: boolean } = {}): string {
  const kd = kartDili(card);
  const yazilan = confirmAmountsOf(card).map((a) => ({ ad: a.label, tutar: signedPara(a.amount, undefined, kd).replace(/^\+/, "") }));
  const etki = [...moneyLines(card.money), ...planStepsOf(card).flatMap((s) => moneyLines(s.money))].map((m) => ({ ad: m.label, tutar: signedPara(m.delta, m.birim, kd) }));
  const yalinTutar = (x: string) => x.replace(/\s/g, " ").replace(/^[+−-]/, "");
  // "250,00 ₺" "1.250,00 ₺"nin içinde sayılmaz
  const basliktaYok = ({ tutar }: { tutar: string }) => !yalinTutar(card.title).split(yalinTutar(tutar)).slice(0, -1).some((once) => !/[\d.,]$/.test(once));
  const tutarlar = tutarsiz ? [] : (yazilan.length ? yazilan : etki).filter(basliktaYok).map((x) => `${x.ad}: ${x.tutar}`);
  return kartMetin(dil).kart.kesinSoru(card.title.replace(/[.\s]+$/, ""), tutarlar.slice(0, SORU_TUTAR).join("; "), Math.max(0, tutarlar.length - SORU_TUTAR));
}

/** İkinci soruda kişiye bağlı tutar (maaş, ücret) olabilir mi: ekranda yazılır, sesli okunmaz */
export function kisiselTutarVar(tool: string, card: Pick<OpCard, "money" | "steps">): boolean {
  const kisisel = (t: string, money: unknown) => (isOpName(t) && OP_META[t].moneyPersonal === true) || moneyLines(money).some((m) => m.personal);
  return kisisel(tool, card.money) || planStepsOf(card).some((st) => kisisel(st.tool, st.money));
}
