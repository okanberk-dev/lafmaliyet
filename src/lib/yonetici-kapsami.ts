/**
 * Yöneticinin şube kapsamı (docs/ROLLER.md › Şubelerle sınırlı yönetici): bir yönetici isteğe bağlı olarak seçilen şubelerle
 * sınırlanır. Kapsam `users.branch_scoped` bayrağı ile `user_branch_scopes` satırlarında durur; yalnız asıl yönetici Yönetim
 * konsolunda yazar. Bayrak kapalıyken (bugünkü bütün yöneticiler) her kural bugünküyle aynı sonucu verir.
 *
 * Terimler:
 * - `S`: kapsamlı yöneticinin, şubesi silinmemiş kapsam satırları (şube sırasıyla; etkin ve pasif). `S⁺`: etkin olanlar.
 * - `anaIsletme`: silinmemiş her Türk lirası şubesi (fiziksel ve online, etkin ve pasif) `S`'de. İşletme geneli (şubesiz,
 *   Türk lirası sayılan) veriyi açar.
 * - Yüzey sınıfı: "sube" (kümeye süzülür), "isletme" (yalnız `anaIsletme`), "kendi" (kişinin kendi verisi), "genel" (bütün
 *   şubelere uygulanan şubesiz verinin okuması; yazımı hiçbir sınıfla açılmaz). Sınıfsız yüzey kapsamlı yöneticiye kapalıdır.
 * - Küme belirteci (`kume:`): kapsamlı yöneticinin "Tümü"sü. `hepsi` asla değildir; şube kimliğinin kuralına
 *   (`BRANCH_ID_PATTERN`) uymaz, yani dönüştürülmemiş bir `eq(sütun, kapsam)` boş döner (kapalı kalır, sızdırmaz).
 *
 * Asıl yönetici hiçbir zaman sınırlanmaz: oturum onu kapsamsız kurar (`subeKapsami: null`). Saf: veritabanına ve Next'e
 * bağlı değil; tests/yonetici-kapsami.test.ts doğrudan çalıştırır.
 */

import {
  ALL_BRANCHES,
  anaParaSubesi,
  DEFAULT_BRANCH_ID,
  isKume,
  KUME_ONEKI,
  kumeIdleri,
  kumeKapsami,
  kumeOrtak,
  parseBranchScope,
  silinmis,
  sortBranches,
  tillBranches,
  tumuMu,
  type BranchRow,
  type BranchScope,
} from "./branches";
import type { Role } from "./constants";
import type { Dil } from "./dil";
import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";
import { canOpen } from "./roles";
import type { SubeDili } from "./sube-tipi";
import { kapsamAlaniMetin, kapsamCumleMetin, subeninYoneticileriMetin } from "./yonetici-kapsami-metin";
import { yoneticiHataMetin, yoneticiMetin } from "./yonetici-metin";

// ---------------------------------------------------------------- Türler

/** Sayfanın, eylemin ya da ucun kapsamlı yöneticideki sınıfı; sınıfsız kapı kapalıdır */
export type YuzeySinifi = "sube" | "isletme" | "kendi" | "genel";

/** Konsoldaki "Gördüğü şubeler" seçimi */
export type KapsamSecimi = { tur: "tum" } | { tur: "secili"; subeler: readonly string[] };

/** Kuralların okuduğu kişi: oturumdaki hesap ya da kitle satırı. Kapsamsız hesapta `subeKapsami` null, `anaIsletme` false */
export interface KapsamKisisi {
  role: Role;
  /** `S`; kapsamsız hesapta (müdür, personel, genel ve asıl yönetici) null */
  subeKapsami: readonly string[] | null;
  anaIsletme: boolean;
}

export type KutukSatiri = Pick<BranchRow, "id" | "name" | "active" | "sortOrder" | "currency" | "deletedAt">;

// ---------------------------------------------------------------- Kişi ve yüzey

/**
 * Şubelerle sınırlı yönetici mi: oturum kümeyi taşıyorsa (`subeKapsami` dizi). Oturum okuması (src/server/auth/dal.ts) her
 * hesapta alanı yazar; kapsamsızda null. Alanı hiç taşımayan kişi nesnesi (eski bir kişi kurgusu) kapsamsızdır
 */
export function kapsamliMi(k: KapsamKisisi): boolean {
  // yönetici-kapsamı: muaf kapsamın kendi tanımı
  return k.role === "admin" && Array.isArray(k.subeKapsami);
}

/** Yüzey bu kişiye açık mı: kapsamsız herkese açık; kapsamlıda sınıfına göre, sınıfsız yüzey kapalı */
export function yuzeyAcik(k: KapsamKisisi, sinif?: YuzeySinifi): boolean {
  if (!kapsamliMi(k)) return true;
  if (sinif === "sube" || sinif === "kendi" || sinif === "genel") return true;
  if (sinif === "isletme") return k.anaIsletme;
  return false;
}

/** Yönetici bu şubenin (ya da şubesiz kaydın) verisini görür mü; kapsamsız hep görür. Şubesiz kayıt yalnız `anaIsletme` ile */
export function yoneticiSubeyiGorur(k: KapsamKisisi, subeId: string | null | undefined): boolean {
  if (!kapsamliMi(k)) return true;
  if (subeId == null) return k.anaIsletme;
  return k.subeKapsami!.includes(subeId);
}

/** Bellekte seçilen bildirim kitlesinin kişisi (reachableUsers satırı): şubelerle sınırlı yöneticide `subeKapsami` dolu */
export interface KitleKisisi {
  role: Role;
  branchId: string | null;
  subeKapsami?: readonly string[] | null;
}

/** Yönetici, olayın şubelerinden (`subeler`) en az birini görüyor mu; bütün şubeleri gören yönetici hep görür */
export function kitleYoneticisi(u: Pick<KitleKisisi, "subeKapsami">, subeler: readonly string[]): boolean {
  return !u.subeKapsami || subeler.some((id) => u.subeKapsami!.includes(id));
}

/**
 * Bütün Türk lirası şubelerini etkileyen işte (sitenin menüsünde "Tükendi", tedarikçi ödemesine bağlı kasa satırı) kişinin düzeyi:
 * yönetici "admin", ama şubelerle sınırlı yönetici işletme geneli onun değilse müdür gibi "staff"
 */
export function isletmeDuzeyi(k: KapsamKisisi): "admin" | "staff" {
  // yönetici-kapsamı: isletme sınırlı yönetici yalnız bütün Türk lirası şubeleri onunsa
  return k.role === "admin" && (!kapsamliMi(k) || k.anaIsletme) ? "admin" : "staff";
}

/** İşletme genelinin (ana para birimi) şubeleri: silinmemiş her Türk lirası şubesi, ekrandaki sırayla */
function anaIsletmeSubeleri<T extends Pick<BranchRow, "currency" | "deletedAt" | "sortOrder" | "name">>(kutuk: readonly T[]): T[] {
  return sortBranches(kutuk.filter((b) => anaParaSubesi(b) && !silinmis(b)));
}

/**
 * `anaIsletme`: silinmemiş her Türk lirası şubesi (fiziksel ve online, etkin ve pasif) `S`'de mi. Yabancı para birimli şube
 * sayılmaz. Kütükte hiç Türk lirası şubesi yoksa false (kapalı kalır)
 */
export function anaIsletmeyiKapsar(S: readonly string[], kutuk: readonly Pick<BranchRow, "id" | "currency" | "deletedAt" | "sortOrder" | "name">[]): boolean {
  const ana = anaIsletmeSubeleri(kutuk);
  return ana.length > 0 && ana.every((b) => S.includes(b.id));
}

/** Konsolun kapsama satırı: `S`'de olmayan silinmemiş Türk lirası şubeleri (boşsa işletme geneli ekranlar açık) */
export function eksikAnaIsletmeSubeleri<T extends Pick<BranchRow, "id" | "currency" | "deletedAt" | "sortOrder" | "name">>(S: readonly string[], kutuk: readonly T[]): T[] {
  return anaIsletmeSubeleri(kutuk).filter((b) => !S.includes(b.id));
}

/** `S⁺`: kümenin etkin, silinmemiş şubeleri, ekrandaki sırayla */
export function acikKapsamSubeleri<T extends KutukSatiri>(S: readonly string[], kutuk: readonly T[]): T[] {
  return sortBranches(kutuk.filter((b) => S.includes(b.id) && b.active && !silinmis(b)));
}

// ---------------------------------------------------------------- Oturum (I4)

/** Oturumun ikinci sorgusunun satırı: kütüğün her şubesi ve bu yöneticinin kapsamında mı */
export type OturumKapsamSatiri = KutukSatiri & { kapsamda: boolean };

/** Hesabın oturumda okunan bayrakları: yönetici mi, bayrak açık mı, asıl yönetici mi */
export interface KapsamHesabi {
  role: string;
  branchScoped: boolean;
  /** `isAnaAdmin(hesap)`: asıl yönetici bayraktan bağımsız olarak kapsamsızdır (K3) */
  asil: boolean;
}

/** Hesap kapsamlı yönetici mi (bayrak açık, rol yönetici, asıl değil): oturum ikinci sorguyu yalnız bunda çalıştırır */
export function kapsamliHesapMi(u: KapsamHesabi): boolean {
  // yönetici-kapsamı: muaf kapsamın kendi tanımı
  return u.role === "admin" && u.branchScoped && !u.asil;
}

/**
 * Kapsamlı yöneticinin oturumdaki kapsamı: `S` (şubesi silinmemiş kapsam satırları, şube sırasıyla) ve `anaIsletme`.
 * Kapsamsız hesapta null (`subeKapsami: null`, `anaIsletme: false` olarak kurulur)
 */
export function oturumKapsami(u: KapsamHesabi, satirlar: readonly OturumKapsamSatiri[]): { subeKapsami: string[]; anaIsletme: boolean } | null {
  if (!kapsamliHesapMi(u)) return null;
  const S = sortBranches(satirlar.filter((b) => b.kapsamda && !silinmis(b))).map((b) => b.id);
  return { subeKapsami: S, anaIsletme: anaIsletmeyiKapsar(S, satirlar) };
}

/**
 * Kapsamsız oturum (I4; `managerWithoutBranch`'in emsali): bayrağı açık yöneticinin (asıl değil) açık şubesi (`S⁺`) yoksa
 * oturum yok, giriş reddedilir, bildirim almaz. Boş küme hiçbir zaman "bütün şubeler" değildir
 */
export function kapsamliYoneticiSubesiz(u: KapsamHesabi, satirlar: readonly OturumKapsamSatiri[]): boolean {
  if (!kapsamliHesapMi(u)) return false;
  return !satirlar.some((b) => b.kapsamda && b.active && !silinmis(b));
}

// ---------------------------------------------------------------- Kayıtlı yüzeyler (K5)

/**
 * Kapsamlı yöneticiye açık panel yolları ve sınıfları (yolun kendisi ve alt sayfaları; en uzun eşleşme geçer). Kayıtsız yol
 * kapalıdır. Sayfa kapısının sınıfıyla aynı olmalıdır (tests/yonetici-kapsami-kaynak.test.ts, T1)
 */
export const KAPSAMLI_YUZEYLER: Readonly<Record<string, YuzeySinifi>> = {
  "/panel/hesap": "kendi",
  "/panel/kapsam-disi": "kendi",
  // Kasa, günlük işletme, kontrol listeleri: okuma isteğin kapsamıyla (kişinin şubeleri), kimlikle açılan kayıt şubesiyle
  "/panel/bugun": "sube",
  "/panel/karaoke/doluluk": "sube",
  "/panel/karaoke": "sube",
  "/panel/kasa/fiyatlar": "sube",
  "/panel/kasa": "sube",
  "/panel/kasa/teslim": "sube",
  "/panel/kontrol/[id]": "sube",
  "/panel/kontrol/duzenle/[id]": "sube",
  "/panel/kontrol/duzenle": "sube",
  "/panel/kontrol/gecmis": "sube",
  "/panel/kontrol": "sube",
  "/panel/onaylar": "sube",
  "/panel/sayim/eldeki": "sube",
  "/panel/sayim/gecmis-donem": "sube",
  "/panel/sayim/mal-girisi": "sube",
  "/panel/sayim": "sube",
  "/panel/sayim/tahmini": "sube",
  "/panel/siparisler": "sube",
  "/panel/vardiya": "sube",
  "/panel/zayi": "sube",
  // Hesaplar, personel, şubeler: liste kişinin şubeleriyle, kimlikle açılan kayıt şubesiyle
  "/panel/hatirlaticilarim": "kendi",
  "/panel/kullanicilar": "sube",
  "/panel/personel": "sube",
  "/panel/personel/avans": "sube",
  "/panel/personel/belgeler": "sube",
  "/panel/subeler": "sube",
  "/panel/subeler/[id]": "sube",
  // Ayarlar: bölümler kişiye göre (src/app/panel/ayarlar/sections.ts); işlem geçmişi kendi şubelerinin
  "/panel/ayarlar": "sube",
  // Genel bakış, raporlar, para: okuma kişinin şubeleriyle; işletme geneli kartlar ve kayıtlar yalnız bütün Türk lirası şubeleri onunsa
  "/panel/analiz": "sube",
  "/panel/faturalar": "sube",
  "/panel/gelir-gider": "sube",
  "/panel/giderler": "sube",
  "/panel/harcamalar": "sube",
  "/panel/hatirlaticilar": "sube",
  "/panel": "sube",
  "/panel/raporlar/iscilik": "sube",
  "/panel/raporlar/kacak": "sube",
  "/panel/raporlar/kayip": "sube",
  "/panel/raporlar": "sube",
  "/panel/satislar": "sube",
  "/panel/tutarlilik": "sube",
  "/panel/urunler/fiyatlar": "sube",
  "/panel/yardim/personel": "sube",
  // İşletme geneli ekranlar: yalnız bütün Türk lirası şubeleri onunsa
  "/panel/hammaddeler": "isletme",
  "/panel/hatirlaticilar/nakit": "isletme",
  "/panel/komisyonlar": "isletme",
  "/panel/parasut": "isletme",
  "/panel/receteler": "isletme",
  "/panel/tedarikciler/[cari]": "isletme",
  "/panel/tedarikciler": "isletme",
  "/panel/urunler/[id]": "isletme",
  "/panel/urunler/kasada": "isletme",
  "/panel/urunler": "isletme",
  "/panel/menu": "isletme",
  "/panel/urunler/site": "isletme",
  "/panel/vergi": "isletme",
  "/panel/yardim": "isletme",
  // Mağaza: ortak kapı (magazaKapisi, urunKapisi) seçili mağazayla; seçim zaten yalnız kişinin şubeleri
  "/panel/magaza/bolumler": "sube",
  "/panel/magaza/bolumler-arasi": "sube",
  "/panel/magaza/depo-transferi/[id]": "sube",
  "/panel/magaza/depo-transferi": "sube",
  "/panel/magaza/depo-transferi/yeni": "sube",
  "/panel/magaza/depolar": "sube",
  "/panel/magaza/mal-kabul/[id]": "sube",
  "/panel/magaza/mal-kabul/[id]/dosya": "sube",
  "/panel/magaza/mal-kabul": "sube",
  "/panel/magaza/mal-kabul/yeni": "sube",
  "/panel/magaza/sayim/[id]/dosya": "sube",
  "/panel/magaza/sayim/[id]": "sube",
  "/panel/magaza/sayim": "sube",
  "/panel/magaza/sayim/topla": "sube",
  "/panel/magaza/sayim/yeni": "sube",
  "/panel/magaza/stok-cikisi/[id]": "sube",
  "/panel/magaza/stok-cikisi": "sube",
  "/panel/magaza/stok-cikisi/yeni": "sube",
  "/panel/magaza/stok": "sube",
  "/panel/magaza/etiket": "sube",
  "/panel/magaza/urun-bul": "sube",
  "/panel/magaza/urunler/[id]": "sube",
  "/panel/magaza/urunler/ice-aktar": "sube",
  "/panel/magaza/urunler": "sube",
  "/panel/magaza/urunler/yeni": "sube",
};

/**
 * Kapsamlı yöneticiye açık sunucu eylemleri ("dosya#eylem") ve sınıfları. Eylemin kapısının sınıfıyla aynı olmalıdır
 * (tests/yonetici-kapsami-kaynak.test.ts, T1); kayıtsız eylem kapalıdır
 */
export const KAPSAMLI_EYLEMLER: Readonly<Record<string, YuzeySinifi>> = {
  "src/server/actions/auth.ts#changePasswordAction": "kendi",
  "src/server/actions/auth.ts#updateProfile": "kendi",
  "src/server/actions/auth.ts#signOutOtherSessions": "kendi",
  "src/server/actions/auth.ts#disableTotp": "kendi",
  "src/server/actions/auth.ts#regenerateRecoveryCodes": "kendi",
  // Dil: kişinin kendi seçimi (docs/DIL.md)
  "src/server/actions/dil.ts#kisiDiliniKaydet": "kendi",
  "src/server/actions/dil.ts#dilOnerisiniYanitla": "kendi",
  // Asistan kartının düğmeleri: kanalı açık mı düğmede, kartın işi ve şubesi confirm.ts'te ayrıca sorulur (docs/ROLLER.md)
  "src/server/actions/assistant-ops.ts#confirmAssistantOp": "sube",
  "src/server/actions/assistant-ops.ts#cancelAssistantOp": "sube",
  "src/server/actions/assistant-ops.ts#readAssistantOp": "sube",
  "src/server/actions/assistant-ops.ts#undoAssistantOp": "sube",
  // Bildirim aboneliği kişinin kendi cihazıdır (kabuk her sayfada eşitler); hangi bildirimin gittiğini kitle kuralları belirler
  "src/server/actions/push.ts#savePushSubscription": "kendi",
  "src/server/actions/push.ts#deletePushSubscription": "kendi",
  "src/server/actions/push.ts#setPushTopics": "kendi",
  "src/server/actions/push.ts#sendTestPush": "kendi",
  // Şube seçici: yalnız kişinin açık şubeleri ve "Tümü" (şubelerinin toplamı)
  "src/server/actions/branches.ts#chooseBranchScope": "sube",
  // Mağaza: şube ve belge veri katmanında kişinin şubeleriyle denetlenir (src/server/perakende/kisi.ts › magazayiGorur)
  "src/server/actions/bolum-sayimi.ts#bolumSayimiBolumleri": "sube",
  "src/server/actions/bolum-sayimi.ts#bolumSayimiHicbirindeYok": "sube",
  "src/server/actions/bolum-sayimi.ts#bolumSayimiBastanSay": "sube",
  "src/server/actions/bolum-sayimi.ts#bolumSayimindanCikar": "sube",
  "src/server/actions/magaza-barkod-duzeltme.ts#magazaBarkodDuzeltmesiniGeriAl": "sube",
  "src/server/actions/magaza-barkod-duzeltme.ts#magazaBarkodDuzeltmesiniOnizle": "sube",
  "src/server/actions/magaza-barkod-duzeltme.ts#magazaBarkoduDuzelt": "sube",
  "src/server/actions/magaza-barkod-duzeltme.ts#magazaDuzeltmeKaynagi": "sube",
  "src/server/actions/magaza-barkod-duzeltme.ts#magazaDuzeltmeUrunleri": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaBolumdekiler": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaBolumuEkle": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaBolumTasi": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaBolumTasimalari": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaBolumTasimasininUrunleri": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaDepoBolumleriListele": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaDepoBolumleriniEkle": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaDepoBolumuKaydet": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaDepoBolumuArsivle": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaDepoBolumuGeriAl": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaOkutmaBolumuDegistir": "sube",
  "src/server/actions/magaza-depo-bolumu.ts#magazaTasimadaAra": "sube",
  "src/server/actions/magaza-depo.ts#magazaDepolariListele": "sube",
  "src/server/actions/magaza-depo.ts#magazaDepoKaydet": "sube",
  "src/server/actions/magaza-depo.ts#magazaDepoArsivle": "sube",
  "src/server/actions/magaza-depo.ts#magazaDepoGeriAl": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaOnizle": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaYenidenOnizle": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaUygula": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaGeriAlOnizle": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaGeriAl": "sube",
  "src/server/actions/magaza-ice-aktarma.ts#magazaIceAktarmaDosyasi": "sube",
  "src/server/actions/magaza-mal-kabul-dosya.ts#magazaMalKabulDosyasiOnizle": "sube",
  "src/server/actions/magaza-mal-kabul-dosya.ts#magazaMalKabulDosyasiYukle": "sube",
  "src/server/actions/magaza-mal-kabul-dosya.ts#magazaMalKabulDosyalari": "sube",
  "src/server/actions/magaza-mal-kabul-dosya.ts#magazaMalKabulDosyasiniGeriAl": "sube",
  "src/server/actions/magaza-sayim.ts#magazaSayimiAc": "sube",
  "src/server/actions/magaza-sayim-dosya.ts#magazaSayimDosyasiOnizle": "sube",
  "src/server/actions/magaza-sayim-dosya.ts#magazaSayimDosyasiYukle": "sube",
  "src/server/actions/magaza-sayim-dosya.ts#magazaSayimDosyalari": "sube",
  "src/server/actions/magaza-sayim-dosya.ts#magazaSayimDosyasiniGeriAl": "sube",
  "src/server/actions/magaza-sayim-topla.ts#sayimToplamasiOnizle": "sube",
  "src/server/actions/magaza-sayim-topla.ts#sayimlariTopla": "sube",
  "src/server/actions/magaza-stok-ozeti.ts#magazaStokOzetiDosyasi": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunuKaydet": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunuArsivle": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrununuAc": "sube",
  "src/server/actions/magaza-urun.ts#magazaTopluOnizle": "sube",
  "src/server/actions/magaza-urun.ts#magazaTopluUygula": "sube",
  "src/server/actions/magaza-urun.ts#magazaEtiketOzeti": "sube",
  "src/server/actions/magaza-urun.ts#magazaIciKodlariVer": "sube",
  "src/server/actions/magaza-urun.ts#magazaKdvKaydet": "sube",
  "src/server/actions/magaza-urun.ts#magazaAzVarsayilaniKaydet": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunBul": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunKarti": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunAdlaBul": "sube",
  "src/server/actions/magaza-urun.ts#magazaUrunYeriKaydet": "sube",
  "src/server/actions/magaza-urun.ts#magazaRafNotlari": "sube",
  "src/server/actions/magaza-urun.ts#magazaRafNotlariniTasi": "sube",
  "src/server/actions/magaza-urun.ts#magazaSayimRafNotlari": "sube",
  "src/server/actions/magaza-urun.ts#magazaSayimRafNotunuDegistir": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgesiAc": "sube",
  "src/server/actions/stok-belgesi.ts#stokOkutmalariGonder": "sube",
  "src/server/actions/stok-belgesi.ts#stokAdetDuzelt": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiBitir": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgesiniTamamla": "sube",
  "src/server/actions/stok-belgesi.ts#stokSaymayaDevam": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiOnayla": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayimBelgesiniYanitla": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiAcilisaCevir": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiAcilisIsaretle": "sube",
  "src/server/actions/stok-belgesi.ts#stokIptalOzeti": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgesiniIptalEt": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgesiniGeriCek": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiSil": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayiminiGeriAl": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgeleriniListele": "sube",
  "src/server/actions/stok-belgesi.ts#stokBelgesiniGetir": "sube",
  "src/server/actions/stok-belgesi.ts#stokSayimCihazlari": "sube",
  "src/server/actions/stok-belgesi.ts#stokTamamlamaOnizlemesi": "sube",
  "src/server/actions/stok-belgesi.ts#stokAyniBelgeNo": "sube",
  // Kasa, günlük işletme, kontrol listeleri, fotoğraf: formun şubesi formBranch'ten, kimlikle açılan kayıt kendi şubesiyle
  // (src/server/kapsam-kosulu.ts › kapsamKaydiKapisi); bütün şubelere uygulanan kayıt yazılmaz (genelYazimRet)
  "src/app/panel/sayim/actions.ts#addCountItem": "sube",
  "src/server/actions/cash-out-invoices.ts#writeCashOutInvoiceExpense": "sube",
  "src/server/actions/cash-out-invoices.ts#undoCashOutInvoiceExpense": "sube",
  "src/server/actions/cash-out-invoices.ts#dismissCashOutInvoices": "sube",
  "src/server/actions/cash-out-invoices.ts#dropCashOutInvoiceExpense": "sube",
  "src/server/actions/cash-out-requests.ts#attachCashOutReceipt": "sube",
  "src/server/actions/cash-out-requests.ts#reviewCashOutRequest": "sube",
  "src/server/actions/cash-out-requests.ts#reviewPhotoRemoval": "sube",
  "src/server/actions/cash-outs.ts#saveCashOut": "sube",
  "src/server/actions/cash-outs.ts#deleteCashOut": "sube",
  "src/server/actions/cash-outs.ts#restoreCashOut": "sube",
  "src/server/actions/cash-report.ts#submitCashReport": "sube",
  "src/server/actions/cash-report.ts#lockCashCount": "sube",
  "src/server/actions/cash-report.ts#resendCashReportEmail": "sube",
  "src/server/actions/cash-report.ts#deleteCashReport": "sube",
  "src/server/actions/cash-report.ts#clearOkcCumulative": "sube",
  "src/server/actions/cash-report.ts#attachAsilposDayPhoto": "sube",
  "src/server/actions/cash-report.ts#setAsilposBankPos": "sube",
  "src/server/actions/cash-report.ts#updateCashSettings": "sube",
  "src/server/actions/cash-report.ts#sendCashTestEmail": "sube",
  "src/server/actions/cash-report.ts#cashReportWhatsapp": "sube",
  "src/server/actions/cash-requests.ts#reviewCashRequest": "sube",
  "src/server/actions/checklists.ts#answerChecklistItem": "sube",
  "src/server/actions/checklists.ts#createChecklistTemplate": "sube",
  "src/server/actions/checklists.ts#updateChecklistTemplate": "sube",
  "src/server/actions/checklists.ts#setChecklistTemplateActive": "sube",
  "src/server/actions/checklists.ts#deleteChecklistTemplate": "sube",
  "src/server/actions/checklists.ts#saveChecklistItem": "sube",
  "src/server/actions/checklists.ts#moveChecklistItem": "sube",
  "src/server/actions/checklists.ts#setChecklistItemActive": "sube",
  "src/server/actions/closed-days.ts#reviewClosedDay": "sube",
  "src/server/actions/closed-days.ts#markClosedDay": "sube",
  "src/server/actions/karaoke-doluluk.ts#saveKaraokeHours": "sube",
  "src/server/actions/karaoke-doluluk.ts#importKaraokeHistoryNow": "sube",
  "src/server/actions/karaoke.ts#startKaraokeTimer": "sube",
  "src/server/actions/karaoke.ts#extendKaraokeSession": "sube",
  "src/server/actions/karaoke.ts#endKaraokeSession": "sube",
  "src/server/actions/karaoke.ts#markKaraokeNoShow": "sube",
  "src/server/actions/karaoke.ts#undoKaraokeNoShow": "sube",
  "src/server/actions/karaoke.ts#reopenKaraokeSession": "sube",
  "src/server/actions/karaoke.ts#deleteKaraokeTimer": "sube",
  "src/server/actions/karaoke.ts#reviewKaraokeDeleteRequest": "isletme",
  "src/server/actions/karaoke.ts#addDeskKaraoke": "sube",
  "src/server/actions/karaoke.ts#removeDeskKaraoke": "sube",
  "src/server/actions/karaoke.ts#syncKaraokeNow": "sube",
  "src/server/actions/menu-status.ts#setSoldOut": "sube",
  "src/server/actions/menu-status.ts#holdSoldOut": "isletme",
  "src/server/actions/photos.ts#deleteStoredPhoto": "sube",
  "src/server/actions/pos-marks.ts#markPosDone": "sube",
  "src/server/actions/pos-marks.ts#undoPosMarks": "sube",
  "src/server/actions/site-orders.ts#advanceSiteOrder": "sube",
  "src/server/actions/special-days.ts#saveSpecialDay": "sube",
  "src/server/actions/special-days.ts#deleteSpecialDay": "sube",
  "src/server/actions/special-days.ts#saveClosedDayAhead": "sube",
  "src/server/actions/special-days.ts#deleteClosedDayAhead": "sube",
  "src/server/actions/stock-estimate.ts#saveStockThreshold": "sube",
  "src/server/actions/stock-estimate.ts#refreshStockOnline": "sube",
  "src/server/actions/stock.ts#saveStockCounts": "sube",
  "src/server/actions/stock.ts#saveStockExtras": "sube",
  "src/server/actions/stok-defteri.ts#startStockLedger": "sube",
  "src/server/actions/stok-defteri.ts#stopStockLedger": "sube",
  "src/server/actions/stok-defteri.ts#sealStockLedger": "sube",
  "src/server/actions/stok-defteri.ts#resealStockLedger": "sube",
  "src/server/actions/stok-defteri.ts#addToStockLedgerOpening": "sube",
  "src/server/actions/stok-defteri.ts#zeroRemainingCounts": "sube",
  "src/server/actions/stok-defteri.ts#undoZeroFill": "sube",
  "src/server/actions/stok-defteri.ts#acceptInvoicesToStock": "sube",
  "src/server/actions/stok-defteri.ts#pullInvoicesNow": "isletme",
  "src/server/actions/stok-girisi.ts#addStockEntries": "sube",
  "src/server/actions/stok-girisi.ts#voidStockEntry": "sube",
  "src/server/actions/stok-girisi.ts#addStockTransfer": "sube",
  "src/server/actions/table-calls.ts#ackTableCall": "sube",
  "src/server/actions/vardiya.ts#saveShiftWeekAction": "sube",
  "src/server/actions/vardiya.ts#draftShiftWeekAction": "sube",
  "src/server/actions/waste-requests.ts#reviewWasteRequest": "sube",
  "src/server/actions/waste.ts#addWasteEntry": "sube",
  "src/server/actions/waste.ts#deleteWasteEntry": "sube",
  // Hesaplar: hedef kişinin şubelerinin müdürü ya da personeli olmalı (src/server/kapsam-kosulu.ts › hesapKapisi)
  "src/server/actions/settings.ts#saveUser": "sube",
  "src/server/actions/settings.ts#setUserActive": "sube",
  "src/server/actions/settings.ts#createUser": "sube",
  "src/server/actions/settings.ts#deleteUser": "sube",
  "src/server/actions/settings.ts#resetUserTwoFactor": "sube",
  "src/server/actions/settings.ts#unlockUser": "sube",
  "src/server/actions/settings.ts#signOutUserEverywhere": "sube",
  "src/server/actions/invites.ts#createAccessLink": "sube",
  "src/server/actions/invites.ts#emailAccess": "sube",
  // Kişisel hatırlatıcı kişinin kendisinin; başkasına yalnız kişi listesindekilere kurar (hesapSeciciKosulu)
  "src/server/actions/user-reminders.ts#saveUserReminder": "kendi",
  "src/server/actions/user-reminders.ts#deleteUserReminder": "kendi",
  "src/server/actions/user-reminders.ts#completeUserReminder": "kendi",
  "src/server/actions/user-reminders.ts#restoreUserReminder": "kendi",
  "src/server/actions/user-reminders.ts#postponeUserReminder": "kendi",
  // Personel: kişinin şubesiyle; oranlar ve bordro ayarı bütün Türk lirası şubelerinin
  "src/server/actions/costs.ts#saveStaff": "sube",
  "src/server/actions/costs.ts#staffDeleteBlockers": "sube",
  "src/server/actions/costs.ts#endStaff": "sube",
  "src/server/actions/costs.ts#hireStaff": "sube",
  "src/server/actions/costs.ts#setStaffPay": "sube",
  "src/server/actions/costs.ts#restoreStaffPay": "sube",
  "src/server/actions/costs.ts#deleteStaffVersion": "sube",
  "src/server/actions/costs.ts#saveStaffRates": "isletme",
  "src/server/actions/payroll-settings.ts#savePayrollSettings": "isletme",
  "src/server/actions/staff-docs.ts#addStaffDocument": "sube",
  "src/server/actions/staff-docs.ts#updateStaffDocument": "sube",
  "src/server/actions/staff-docs.ts#deleteStaffDocument": "sube",
  "src/server/actions/staff-docs.ts#addStaffAdvance": "sube",
  "src/server/actions/staff-docs.ts#deleteStaffAdvance": "sube",
  // Şubeler ve Şube ayarları: ayarın şubesi kişinin şubelerinden; "Diğer şubeyle aynı" yalnız kendi şubeleri arasında
  "src/server/actions/branches.ts#updateBranch": "sube",
  "src/server/actions/branch-settings.ts#setBranchSettingLink": "sube",
  "src/server/actions/branch-settings.ts#setBranchFeature": "sube",
  "src/server/actions/branch-settings.ts#saveBranchCalendar": "sube",
  "src/server/actions/branch-settings.ts#saveTillDevice": "sube",
  "src/server/actions/branch-settings.ts#saveBranchIdentity": "sube",
  "src/server/actions/branch-settings.ts#saveBlindCount": "sube",
  "src/server/actions/branch-settings.ts#saveOzetTabani": "sube",
  "src/server/actions/branch-settings.ts#saveInvoiceToStock": "sube",
  "src/server/actions/branch-settings.ts#saveStockLedgerKip": "sube",
  "src/server/actions/branch-settings.ts#saveShiftPresets": "sube",
  "src/server/actions/branch-hours.ts#saveBranchHours": "sube",
  "src/server/actions/menu-kaynagi.ts#setMenuKaynagi": "sube",
  "src/server/actions/paket-servis.ts#savePaketServisBaglantisi": "sube",
  "src/server/actions/paket-servis.ts#deletePaketServisBaglantisi": "sube",
  "src/server/actions/paket-servis.ts#savePaketServisOtomatik": "sube",
  "src/server/actions/paket-servis.ts#uretYemeksepetiKimligiAction": "sube",
  "src/server/actions/commission.ts#saveCommissionSettings": "isletme",
  "src/server/actions/asilpos.ts#deleteAsilposDay": "sube",
  "src/server/actions/branch-view.ts#saveBranchView": "kendi",
  // Fatura, harcama, sabit gider, yatırım, ödeme, satış, Gelir-gider: kaydın şubesi ve yazılacağı şube (src/server/kapsam-kosulu.ts ›
  // kapsamKayitlariKapisi, kapsamYazimKapisi); işletme geneli kayıt yalnız bütün Türk lirası şubeleri onunsa. Gider kategorileri
  // her kasaya gider: "genel" kapı geçer, yazım reddedilir. Ürün eşleştirme ortak ad hafızasına yazar: "isletme"
  "src/server/actions/ay-sonu.ts#saveProfitTarget": "sube",
  "src/server/actions/costs.ts#saveFixedExpense": "sube",
  "src/server/actions/costs.ts#endFixedExpense": "sube",
  "src/server/actions/costs.ts#restoreFixedExpense": "sube",
  "src/server/actions/costs.ts#deleteFixedExpenseVersion": "sube",
  "src/server/actions/costs.ts#deleteFixedExpense": "sube",
  "src/server/actions/costs.ts#saveInvestment": "sube",
  "src/server/actions/costs.ts#deleteInvestment": "sube",
  "src/server/actions/costs.ts#fixedExpenseDeleteBlockers": "sube",
  "src/server/actions/expenses.ts#saveExpenseEntry": "sube",
  "src/server/actions/expenses.ts#deleteExpenseEntry": "sube",
  "src/server/actions/expenses.ts#restoreExpenseEntry": "sube",
  "src/server/actions/expenses.ts#saveExpenseCategory": "genel",
  "src/server/actions/expenses.ts#deleteExpenseCategory": "genel",
  "src/server/actions/expenses.ts#convertFixedToMonthly": "sube",
  "src/server/actions/invoices.ts#saveInvoice": "sube",
  "src/server/actions/invoices.ts#setInvoiceCategory": "sube",
  "src/server/actions/invoices.ts#setInvoiceBranch": "sube",
  "src/server/actions/invoices.ts#confirmInvoices": "sube",
  "src/server/actions/invoices.ts#deleteInvoiceDocument": "sube",
  "src/server/actions/invoices.ts#setInvoicePaid": "sube",
  "src/server/actions/invoices.ts#setInvoicePayment": "sube",
  "src/server/actions/invoices.ts#restoreInvoicePayment": "sube",
  "src/server/actions/invoices.ts#deleteInvoice": "sube",
  "src/server/actions/invoices.ts#restoreInvoice": "sube",
  "src/server/actions/invoices.ts#unignoreParasutBill": "isletme",
  "src/server/actions/pnl.ts#setPnlCell": "sube",
  "src/server/actions/pnl.ts#setMonthNote": "sube",
  "src/server/actions/pnl.ts#setMonthField": "sube",
  "src/server/actions/reminders.ts#saveReminder": "sube",
  "src/server/actions/reminders.ts#deleteReminder": "sube",
  "src/server/actions/reminders.ts#setReminderActive": "sube",
  "src/server/actions/reminders.ts#markReminderDone": "sube",
  "src/server/actions/reminders.ts#restoreReminder": "sube",
  "src/server/actions/reminders.ts#undoRecentPaid": "sube",
  "src/server/actions/reminders.ts#postponeReminder": "sube",
  "src/server/actions/reminders.ts#postponeInvoice": "sube",
  "src/server/actions/reminders.ts#setInvoiceDueDate": "sube",
  "src/server/actions/reminders.ts#addFixedExpenseReminder": "sube",
  // Bildirim adresleri: yalnız bütün şubeleri onun olan adres; önizleme onun alacağı e-posta. Gönderim, deneme ve ayar kapalı
  "src/server/actions/reminders.ts#addRecipient": "sube",
  "src/server/actions/reminders.ts#setRecipientActive": "sube",
  "src/server/actions/reminders.ts#setRecipientBranches": "sube",
  "src/server/actions/reminders.ts#deleteRecipient": "sube",
  "src/server/actions/reminders.ts#previewDigest": "sube",
  "src/server/actions/weekly.ts#previewWeekly": "sube",
  "src/server/actions/weekly.ts#sendWeeklySample": "isletme",
  // Ayarlar: oranlar, ölçüler, kategoriler, şirket tipi ve site Türk lirası işletmesinin; işlem geçmişi kendi şubelerinin
  "src/server/actions/islem-gecmisi.ts#eskiIslemKayitlari": "sube",
  "src/server/actions/settings.ts#saveSettings": "isletme",
  "src/server/actions/settings.ts#saveCalcRuleVersion": "isletme",
  "src/server/actions/settings.ts#restoreSettingChanges": "isletme",
  "src/server/actions/settings.ts#removeSettingChange": "isletme",
  "src/server/actions/settings.ts#saveStockValuationStart": "isletme",
  "src/server/actions/sirket-tipi.ts#saveCompanyType": "isletme",
  "src/server/actions/site-links.ts#testSiteLinks": "isletme",
  "src/server/actions/ingredient-lists.ts#saveIngredientList": "isletme",
  "src/server/actions/ingredient-lists.ts#deleteIngredientListItem": "isletme",
  "src/server/actions/invoice-categories.ts#saveInvoiceCategories": "isletme",
  "src/server/actions/invoice-categories.ts#deleteInvoiceCategory": "isletme",
  "src/server/actions/sales.ts#saveMonthInfo": "sube",
  "src/server/actions/sales.ts#setLineMatch": "isletme",
  "src/server/actions/sales.ts#applyLineMatches": "isletme",
  "src/server/actions/sales.ts#matchAsilposName": "isletme",
  "src/server/actions/sales.ts#applyAsilposMatches": "isletme",
  "src/server/actions/sales.ts#setLegacyMatch": "isletme",
  "src/server/actions/sales.ts#createProductForSalesLine": "isletme",
  "src/server/actions/sales.ts#openSiteProductForSalesLine": "isletme",
  "src/server/actions/sales.ts#saveLine": "sube",
  "src/server/actions/sales.ts#deleteLine": "sube",
  // Şube fiyatı ve şubenin menüsü: gövdedeki şube; taban fiyat (ve ana şubenin fiyatı) bütün şubelerin
  "src/server/actions/prices.ts#applyBulkPrices": "isletme",
  "src/server/actions/prices.ts#undoPriceBatch": "isletme",
  "src/server/actions/prices.ts#setBranchPrice": "sube",
  "src/server/actions/prices.ts#cancelBranchPriceRow": "sube",
  "src/server/actions/prices.ts#applyBranchPrices": "sube",
  "src/server/actions/prices.ts#pinBranch": "sube",
  "src/server/actions/prices.ts#undoBranchPin": "sube",
  "src/server/actions/sale-item-branches.ts#setProductBranch": "sube",
  "src/server/actions/sale-item-branches.ts#setProductCustomerMenu": "sube",
  "src/server/actions/sale-item-branches.ts#setPanelBranchPrice": "sube",
  "src/server/actions/sale-item-branches.ts#cancelPanelBranchPriceRow": "sube",
  // Menü sayfası: sayfa Ürünler gibi bütün Türk lirası şubelerinin; yazılan şubeler ayrıca kapsamYazimKapisi'ndan geçer
  "src/server/actions/menu-sayfasi.ts#setMenuItemPrice": "isletme",
  // İşletme geneli: cari, tedarikçi, Paraşüt, nakit, komisyon, vergi, ürün kataloğu, reçete, hammadde, site
  "src/server/actions/branch-backfill.ts#previewBranchBackfill": "isletme",
  "src/server/actions/branch-backfill.ts#applyBranchBackfill": "isletme",
  "src/server/actions/branch-backfill.ts#undoBranchBackfill": "isletme",
  "src/server/actions/cari-options.ts#loadDebtOptions": "isletme",
  "src/server/actions/cari-options.ts#loadKasaLines": "isletme",
  "src/server/actions/cari-options.ts#searchLinkInvoices": "isletme",
  "src/server/actions/cari.ts#saveSupplierDebt": "isletme",
  "src/server/actions/cari.ts#saveSupplierPayment": "isletme",
  "src/server/actions/cari.ts#deleteSupplierEntry": "isletme",
  "src/server/actions/cari.ts#restoreSupplierEntry": "isletme",
  "src/server/actions/cari.ts#applySupplierCredit": "isletme",
  "src/server/actions/cari.ts#setPaymentAllocation": "isletme",
  "src/server/actions/cari.ts#removeAllocations": "isletme",
  "src/server/actions/cari.ts#fixAllocatedDrift": "isletme",
  "src/server/actions/cari.ts#linkDebtsToInvoice": "isletme",
  "src/server/actions/cari.ts#unlinkDebts": "isletme",
  "src/server/actions/cari.ts#dismissLinkCandidate": "isletme",
  "src/server/actions/cari.ts#snoozeDebt": "isletme",
  "src/server/actions/cari.ts#payDebt": "isletme",
  "src/server/actions/cari.ts#postponeSupplierDebt": "isletme",
  "src/server/actions/cari.ts#setSupplierDebtDueDate": "isletme",
  "src/server/actions/cari.ts#dismissCashOut": "isletme",
  "src/server/actions/cari.ts#convertCashOutToPayment": "isletme",
  "src/server/actions/cari.ts#undoCashOutConversion": "isletme",
  "src/server/actions/cash-plan.ts#saveCashBalance": "isletme",
  "src/server/actions/cash-plan.ts#saveCashPlanExcluded": "isletme",
  "src/server/actions/commission.ts#saveChannelMonth": "isletme",
  "src/server/actions/consistency.ts#setPurchaseQty": "isletme",
  "src/server/actions/consistency.ts#setNoPurchase": "isletme",
  "src/server/actions/fiyat-onerileri.ts#markFiyatOnerisiOkundu": "isletme",
  "src/server/actions/ingredients.ts#saveIngredient": "isletme",
  "src/server/actions/ingredients.ts#updateIngredientPrice": "isletme",
  "src/server/actions/ingredients.ts#setIngredientEstimate": "isletme",
  "src/server/actions/ingredients.ts#setIngredientActive": "isletme",
  "src/server/actions/ingredients.ts#deleteIngredient": "isletme",
  "src/server/actions/invoice-line-ai.ts#suggestInvoiceLineAi": "isletme",
  "src/server/actions/invoice-line-ai.ts#applyInvoiceLineSuggestion": "isletme",
  "src/server/actions/invoice-line-ai.ts#dismissInvoiceLineSuggestion": "isletme",
  "src/server/actions/invoice-readings.ts#readHoldInvoice": "isletme",
  "src/server/actions/invoice-readings.ts#readProductInvoice": "isletme",
  "src/server/actions/kasada-var.ts#takeLocalProduct": "isletme",
  "src/server/actions/kasada-var.ts#bindLocalProduct": "isletme",
  "src/server/actions/parasut.ts#testParasutConnection": "isletme",
  "src/server/actions/parasut.ts#runParasutSync": "isletme",
  "src/server/actions/parasut.ts#dismissSupplierReturn": "isletme",
  "src/server/actions/parasut.ts#readParasutLines": "isletme",
  "src/server/actions/parasut.ts#disconnectParasut": "isletme",
  "src/server/actions/parasut.ts#confirmParasutConnection": "isletme",
  "src/server/actions/parasut.ts#cancelParasutConnection": "isletme",
  "src/server/actions/parasut.ts#saveParasutSettings": "isletme",
  "src/server/actions/parasut.ts#setParasutInvoiceScope": "isletme",
  "src/server/actions/parasut.ts#saveCategoryRule": "isletme",
  "src/server/actions/parasut.ts#deleteCategoryRule": "isletme",
  "src/server/actions/parasut.ts#saveProductLink": "isletme",
  "src/server/actions/parasut.ts#saveProductLinks": "isletme",
  "src/server/actions/parasut.ts#suggestProductLinksAi": "isletme",
  "src/server/actions/parasut.ts#ignoreProduct": "isletme",
  "src/server/actions/parasut.ts#setSupplierIgnoreRule": "isletme",
  "src/server/actions/parasut.ts#unignoreProduct": "isletme",
  "src/server/actions/parasut.ts#deleteProductLink": "isletme",
  "src/server/actions/price-holds.ts#approvePriceHold": "isletme",
  "src/server/actions/price-holds.ts#rejectPriceHold": "isletme",
  "src/server/actions/price-holds.ts#undoPriceHold": "isletme",
  "src/server/actions/products.ts#updateProductPrice": "isletme",
  "src/server/actions/products.ts#acknowledgePriceAlert": "isletme",
  "src/server/actions/products.ts#createProduct": "isletme",
  "src/server/actions/products.ts#saveRecipe": "isletme",
  "src/server/actions/products.ts#deleteProduct": "isletme",
  "src/server/actions/products.ts#saveCategories": "isletme",
  "src/server/actions/products.ts#deleteCategory": "isletme",
  "src/server/actions/recipe-requests.ts#proposeRecipeChanges": "isletme",
  "src/server/actions/recipe-requests.ts#withdrawRecipeChange": "isletme",
  "src/server/actions/recipe-requests.ts#reviewRecipeChange": "isletme",
  "src/server/actions/recipe-requests.ts#proposeNewProduct": "isletme",
  "src/server/actions/recipe-requests.ts#addProposalIngredient": "isletme",
  "src/server/actions/recipe-requests.ts#approveNewProduct": "isletme",
  "src/server/actions/site-menu.ts#syncSiteMenuNow": "isletme",
  "src/server/actions/site-menu.ts#loadSiteMenuChoices": "isletme",
  "src/server/actions/site-menu.ts#linkProductToSite": "isletme",
  "src/server/actions/site-menu.ts#linkSuggestedProducts": "isletme",
  "src/server/actions/site-menu.ts#createProductsFromSite": "isletme",
  "src/server/actions/site-menu.ts#createAllProductsFromSite": "isletme",
  "src/server/actions/site-menu.ts#unlinkProductFromSite": "isletme",
  "src/server/actions/site-menu.ts#createProductOnSite": "isletme",
  "src/server/actions/site-menu.ts#openExistingOnSite": "isletme",
  "src/server/actions/site-menu.ts#renameSiteItem": "isletme",
  "src/server/actions/site-sales.ts#refreshSiteSales": "isletme",
  "src/server/actions/suppliers.ts#saveSupplier": "isletme",
  "src/server/actions/suppliers.ts#removeSupplier": "isletme",
  "src/server/actions/suppliers.ts#unhideSupplier": "isletme",
  "src/server/actions/suppliers.ts#restoreSupplier": "isletme",
  "src/server/actions/suppliers.ts#importSupplierHistory": "isletme",
  "src/server/actions/suppliers.ts#supplierInfoFromParasut": "isletme",
  "src/server/actions/urun-gorseli.ts#setProductImage": "isletme",
  "src/server/actions/urun-menusu.ts#setProductMenuRemoved": "isletme",
  "src/server/actions/urun-menusu.ts#setProductSiteCategory": "isletme",
};

/** Genel bakış: bütün panel yollarının kökü */
const GENEL_BAKIS = "/panel";

/** Üst yolu kayıtlı ama kendisi kapalı ekranlar (sayfasının kapısı sınıf vermez): alt yol üstünün sınıfını almaz */
const KAPALI_ALT_YOLLAR: readonly string[] = ["/panel/ayarlar/asistan-gorusmeleri"];

/**
 * Yolun kayıttaki sınıfı (yolun kendisi ya da üst yolu; en uzun eşleşme), kayıtsızsa undefined. "/panel" yalnız kendisidir (Genel bakış):
 * alt yol sayılsaydı kayıtsız her ekran açık görünürdü
 */
export function yuzeySinifiOf(pathname: string): YuzeySinifi | undefined {
  let bulunan: string | undefined;
  if (KAPALI_ALT_YOLLAR.some((yol) => pathname === yol || pathname.startsWith(`${yol}/`))) return undefined;
  for (const yol of Object.keys(KAPSAMLI_YUZEYLER)) {
    if ((pathname === yol || (yol !== GENEL_BAKIS && pathname.startsWith(`${yol}/`))) && (!bulunan || yol.length > bulunan.length)) bulunan = yol;
  }
  return bulunan ? KAPSAMLI_YUZEYLER[bulunan] : undefined;
}

/**
 * Menü, giriş sonrası adres ve canlı uç: rol açabiliyorsa (`canOpen`) ve kapsamlı yöneticide yol kayıtlı ve sınıfı açıksa.
 * Kapsamsız hesapta `canOpen`'ın kendisi. Kapsamlı yöneticide panel dışı yollar da (Claude bağlantısının onayı) kayıtsızsa kapalı
 */
export function canOpenFor(user: KapsamKisisi, pathname: string): boolean {
  if (!canOpen(user.role, pathname)) return false;
  if (!kapsamliMi(user)) return true;
  return yuzeyAcik(user, yuzeySinifiOf(pathname));
}

/** Ayarlar'ın şubelerle sınırlı yöneticiye kapalı bölümleri (sayfadaki çapaları): bütün veritabanı, bütün şubelerin ayarı, sistem işleri */
export const AYARLAR_KAPALI_BOLUMLER = ["donem", "isler", "hatalar", "foto", "asistan", "veritabani"] as const;

/** Ayarlar'ın işletme geneli bölümleri: şubelerle sınırlı yöneticide yalnız bütün Türk lirası şubeleri onunsa */
export const AYARLAR_ISLETME_BOLUMLERI = [
  "acilis-oncesi",
  "oranlar",
  "olculer",
  "personel",
  "qr-menu",
  "sirket",
  "bordro",
  "ay-degisiklikleri",
  "hesap-kurali",
  "stok",
  "fatura-kategorileri",
  "hammadde-kategorileri",
  "sayim-gruplari",
  "kategoriler",
  "site",
] as const;

/**
 * `openableHref`'in kişiye göre hâli: ekran kişiye (rolüne ve kapsamına) açıksa adresin kendisi, değilse null (bağlantı çizilmez).
 * Ayarlar'ın ona kapalı bölümüne giden adres de null
 */
export function acikAdres(user: KapsamKisisi, href: string): string | null {
  const yol = href.split(/[?#]/, 1)[0];
  if (!canOpenFor(user, yol)) return null;
  if (yol === "/panel/ayarlar" && kapsamliMi(user)) {
    const bolum = href.split("#")[1] ?? "";
    if ((AYARLAR_KAPALI_BOLUMLER as readonly string[]).includes(bolum) || (!user.anaIsletme && (AYARLAR_ISLETME_BOLUMLERI as readonly string[]).includes(bolum))) return null;
  }
  return href;
}

/** Satırların götürdüğü ekranlardan kişiye kapalı olanların adresleri: istemci o satırı bağlantısız çizer. Kapsamsız hesapta boş */
export function kapaliAdresler(user: KapsamKisisi, satirlar: readonly { href: string }[]): string[] {
  if (!kapsamliMi(user)) return [];
  return [...new Set(satirlar.map((x) => x.href))].filter((href) => acikAdres(user, href) === null);
}

// ---------------------------------------------------------------- Küme belirteci

// Belirtecin kendisi (kume:…) şube kurallarının dosyasında: seçim ve metin kuralları da onu tanır (src/lib/branches.ts)
export { isKume, KUME_ONEKI, kumeIdleri, kumeKapsami, kumeOrtak, tumuMu };

/** Kişinin "Tümü"sü: kapsamsızda `hepsi`; tek şubeli kapsamda o şube (kilitli); daha çoğunda küme; boş kapsamda boş küme */
export function kisiKumesi(k: KapsamKisisi): BranchScope {
  if (!kapsamliMi(k)) return ALL_BRANCHES;
  const S = k.subeKapsami!;
  if (S.length === 1) return S[0];
  return kumeKapsami(S, S.length > 0 && k.anaIsletme);
}

/**
 * Kıskaç (K20): kapsamlı yöneticinin isteğinde verilen kapsamı `S` ile kesiştirir. Kişi yoksa ya da kapsamsızsa kapsamın
 * kendisi. Kapsamlıda: `hepsi` → kişinin kümesi; `S`'deki kimlik → kendisi; `S` dışı (ya da tanınmayan) kimlik → boş küme;
 * küme → kesişim (şubesiz satırlar yalnız ikisi de açıksa)
 */
export function kapsamKiskaci(scope: BranchScope, k: KapsamKisisi | null | undefined): BranchScope {
  if (!k || !kapsamliMi(k)) return scope;
  const S = k.subeKapsami!;
  // yönetici-kapsamı: sube kıskacın kendisi: "hepsi" kişinin kümesine iner
  if (scope === ALL_BRANCHES) return kisiKumesi(k);
  if (isKume(scope)) {
    const ids = kumeIdleri(scope).filter((id) => S.includes(id));
    return kumeKapsami(ids, ids.length > 0 && kumeOrtak(scope) && k.anaIsletme);
  }
  return S.includes(scope) ? scope : KUME_ONEKI;
}

/** `withBranchScope` geçersiz kılmasının kapsamlı yöneticide daraltılması: kıskaçla aynı tablo */
export function daralt(override: BranchScope, k: KapsamKisisi): BranchScope {
  return kapsamKiskaci(override, k);
}

/**
 * Çerezden ya da `?sube=`'den gelen seçimin saf çekirdeği. Kapsamsızda bugünkü `parseBranchScope`. Kapsamlıda:
 * tek şubeli kapsam kilitlidir (çerez yok sayılır); `S⁺`'daki kimlik kendisi; `hepsi`, boş, tanınmayan, kümenin dışındaki
 * kimlik ve `kume:` ile başlayan ham değer kişinin kümesine düşer (belirteç istemciden kabul edilmez)
 */
export function kapsamliSubeSecimi(raw: unknown, k: KapsamKisisi, kutuk: readonly KutukSatiri[]): BranchScope {
  if (!kapsamliMi(k)) return parseBranchScope(raw, kutuk as readonly BranchRow[]);
  const S = k.subeKapsami!;
  if (S.length === 1) return S[0];
  if (typeof raw !== "string" || !raw || raw.startsWith(KUME_ONEKI)) return kisiKumesi(k);
  return acikKapsamSubeleri(S, kutuk).some((b) => b.id === raw) ? raw : kisiKumesi(k);
}

/**
 * Yazımın varsayılan şubesi ("Tümü" seçiliyken): kapsamsızda bugünkü varsayılan (`DEFAULT_BRANCH_ID`); kapsamlıda `S⁺`'nın
 * ilki. Açık şubesi yoksa (oturum zaten açılmaz) hiçbir şubenin kimliği olmayan belirteç: yazım yabancı anahtarda düşer,
 * başka şubeye inmez
 */
export function kapsamVarsayilani(k: KapsamKisisi, kutuk: readonly KutukSatiri[]): string {
  if (!kapsamliMi(k)) return DEFAULT_BRANCH_ID;
  return acikKapsamSubeleri(k.subeKapsami!, kutuk)[0]?.id ?? KUME_ONEKI;
}

/**
 * Görünümün çalışma takviminin şubesi: "Tümü"de ve online kanalda varsayılan şubenin takvimi okunur. Sınırlı yöneticide
 * varsayılan şube onun değilse şubelerinin ilk açık fiziksel şubesininki
 */
export function kapsamTakvimSubesi(k: KapsamKisisi, scope: BranchScope, branches: readonly BranchRow[]): BranchScope {
  if (yoneticiSubeyiGorur(k, DEFAULT_BRANCH_ID) || branches.some((b) => b.id === scope && b.kind === "fiziksel")) return scope;
  return tillBranches(branches).find((b) => yoneticiSubeyiGorur(k, b.id))?.id ?? scope;
}

// ---------------------------------------------------------------- Konsol seçimi

/** Konsolun ret metinleri (İngilizcesi kayıt defterinde: src/lib/yonetici-metin.ts) */
export const KONSOL_METINLERI = yoneticiHataMetin.tr.kapsam;

/**
 * Konsoldaki seçimin kuralları, sırayla: seçili ise en az bir şube; kimlikler tekrarsız ve kütükte; silinen şube seçilemez;
 * en az biri açık; birden çok şube verilecekse hepsi Türk lirası (K8). "Bütün şubeler" her zaman geçer (boş liste döner).
 * Şubeler kütüğün sırasıyla döner
 */
export function kapsamSecimiDogrula(secim: KapsamSecimi, kutuk: readonly KutukSatiri[]): { ok: true; subeler: string[] } | { ok: false; hata: string } {
  if (secim.tur === "tum") return { ok: true, subeler: [] };
  const ids = secim.subeler;
  if (!ids.length) return { ok: false, hata: KONSOL_METINLERI.BOS };
  if (new Set(ids).size !== ids.length) return { ok: false, hata: KONSOL_METINLERI.SUBE_YOK };
  const satirlar = ids.map((id) => kutuk.find((b) => b.id === id));
  if (satirlar.some((b) => !b)) return { ok: false, hata: KONSOL_METINLERI.SUBE_YOK };
  const secilen = satirlar as KutukSatiri[];
  if (secilen.some(silinmis)) return { ok: false, hata: KONSOL_METINLERI.SILINEN };
  if (!secilen.some((b) => b.active)) return { ok: false, hata: KONSOL_METINLERI.ACIK_YOK };
  if (secilen.length > 1 && secilen.some((b) => !anaParaSubesi(b))) return { ok: false, hata: KONSOL_METINLERI.YABANCI_TEK };
  return { ok: true, subeler: sortBranches(secilen).map((b) => b.id) };
}

/** Seçimin parmak izi (konsolun "siz bakarken değişti" denetimi): "tum" ya da sıralı kimlikler */
export function kapsamParmakIzi(secim: KapsamSecimi): string {
  return secim.tur === "tum" ? "tum" : [...new Set(secim.subeler)].sort().join(",");
}

/**
 * Kişinin kapsamının imzası: kapsama bağlı saklanan şeyin (asistanın cihazdaki sohbeti) anahtarına girer. Yalnız şubelerle sınırlı
 * yöneticide; şubeleri ya da işletme geneli değişince değişir. Bütün şubeleri görende ve müdürde yok (undefined)
 */
export function kapsamImzasi(kisi: KapsamKisisi | null | undefined): string | undefined {
  return kisi && kapsamliMi(kisi) ? `${[...new Set(kisi.subeKapsami)].sort().join("+")}.${kisi.anaIsletme ? "isletme" : "sube"}` : undefined;
}

// ---------------------------------------------------------------- Hesabın kapsamı (konsol listesi, Kullanıcılar)

/**
 * Yönetici hesabının gördüğü şubeler, listelerde gösterilen hâliyle: "Bütün şubeler" ya da şubeleri (Silinenler'dekiler
 * hariç, şube sırasıyla). Asıl yöneticide ve yönetici olmayan hesapta null: rozet ve seçim yok
 */
export type HesapKapsami = { tur: "tum" } | { tur: "secili"; subeler: { id: string; name: string; active: boolean }[] };

/** `kimlikler`: hesabın kapsam satırlarının şubeleri (sırasız; Silinenler'deki ve artık olmayan düşer) */
export function hesapKapsami(u: KapsamHesabi, kimlikler: readonly string[] | null | undefined, kutuk: readonly KutukSatiri[]): HesapKapsami | null {
  // yönetici-kapsamı: muaf hesabın kendi görünümü (rozet), yetki kararı değil
  if (u.role !== "admin" || u.asil) return null;
  if (!u.branchScoped) return { tur: "tum" };
  const ids = kimlikler ?? [];
  return { tur: "secili", subeler: sortBranches(kutuk.filter((b) => ids.includes(b.id) && !silinmis(b))).map(({ id, name, active }) => ({ id, name, active })) };
}

export function kapsamSecimiOf(k: HesapKapsami): KapsamSecimi {
  return k.tur === "tum" ? { tur: "tum" } : { tur: "secili", subeler: k.subeler.map((b) => b.id) };
}

/** "Bütün şubeler" (Türkçesi; ekran `yoneticiMetin(dil).butunSubeler`'i okur) */
export const BUTUN_SUBELER = yoneticiMetin.tr.butunSubeler;
/** Rozette en çok bu kadar şube adı yazılır, fazlası "+n" */
const ROZET_ADI = 3;

export interface KapsamRozeti {
  metin: string;
  /** tum: nötr; sube: şube adları; fazla: "+n"; kapali: açık şubesi yok, hesap giriş yapamaz */
  tur: "tum" | "sube" | "fazla" | "kapali";
}

/** Yönetici satırının rozetleri (konsol › Yöneticiler ve panel › Kullanıcılar aynısını yazar) */
export function kapsamRozetleri(k: HesapKapsami, dil: Dil = "tr"): KapsamRozeti[] {
  const m = yoneticiMetin(dil);
  if (k.tur === "tum") return [{ metin: m.butunSubeler, tur: "tum" }];
  const adlar = k.subeler.map((b) => b.name);
  const out: KapsamRozeti[] = [];
  if (adlar.length) out.push({ metin: adlar.slice(0, ROZET_ADI).join(" · "), tur: "sube" });
  if (adlar.length > ROZET_ADI) out.push({ metin: `+${adlar.length - ROZET_ADI}`, tur: "fazla" });
  if (!k.subeler.some((b) => b.active)) out.push({ metin: m.acikSubesiYok, tur: "kapali" });
  return out;
}

/** Seçimin adı: "Bütün şubeler" ya da "Tuzla, Marina ve laffogato.net" (onay pencereleri; işlem geçmişi hep "tr" ister) */
export function kapsamSecimiAdi(secim: KapsamSecimi, kutuk: readonly KutukSatiri[], dil: Dil = "tr"): string {
  if (secim.tur === "tum") return yoneticiMetin(dil).butunSubeler;
  const adlar = sortBranches(kutuk.filter((b) => secim.subeler.includes(b.id))).map((b) => b.name);
  return adlar.length ? adListesi(adlar, dil) : kapsamCumleMetin(dil).hicbiri;
}

/** Küme daralıyor mu (K21): bütün şubelerden seçililere, ya da önceki şubelerden en az biri çıkıyor */
export function kapsamDaralir(once: KapsamSecimi, sonra: KapsamSecimi): boolean {
  if (sonra.tur === "tum") return false;
  return once.tur === "tum" || once.subeler.some((id) => !sonra.subeler.includes(id));
}

/** Bekleyen bağlantı sayımında şubesiz hesapların anahtarı */
export const SUBESIZ_ANAHTAR = "";

/**
 * Daraltmada kapanacak bekleyen davet ve parola bağlantılarının sayısı (onay penceresi; sunucu aynı kuralla kapatır,
 * src/server/yonetici-kapsami.ts). `sayilar`: yönetici olmayan hesapların şubesine göre bağlantı sayısı. Yeni kümenin dışındaki
 * şubelerinki, şubesiz hesaplarınki de yalnız yeni küme bütün Türk lirası şubelerini kapsamıyorsa
 */
export function kapanacakBaglanti(sayilar: Readonly<Record<string, number>>, once: KapsamSecimi, sonra: KapsamSecimi, kutuk: readonly KutukSatiri[]): number {
  if (sonra.tur === "tum" || !kapsamDaralir(once, sonra)) return 0;
  const ortak = anaIsletmeyiKapsar(sonra.subeler, kutuk);
  return Object.entries(sayilar).reduce((n, [sube, kac]) => n + ((sube === SUBESIZ_ANAHTAR ? ortak : sonra.subeler.includes(sube)) ? 0 : kac), 0);
}

// ---------------------------------------------------------------- "Gördüğü şubeler" alanı ve onayları (konsol)

/** Alanın hâli: başta hiçbiri seçili değil (sessizce bütün şubelere açılan yönetici olmasın) */
export interface KapsamTaslagi {
  tur: "" | "tum" | "secili";
  subeler: readonly string[];
}

export const BOS_KAPSAM_TASLAGI: KapsamTaslagi = { tur: "", subeler: [] };

/** Alanın metinleri (Türkçesi; ekran `kapsamAlaniMetin`'i okuyanın dilinde okur) */
export const KAPSAM_ALANI = kapsamAlaniMetin.tr;

/** Taslağın seçimi ve hatası: seçim geçerliyse gönderilebilir (sunucu aynı kuralı yeniden denetler). `hata` Türkçedir, ekran `cozHata` ile yazar */
export function taslakSecimi(t: KapsamTaslagi, kutuk: readonly KutukSatiri[]): { secim: KapsamSecimi; hata: null } | { secim: null; hata: string } {
  if (t.tur === "") return { secim: null, hata: KAPSAM_ALANI.SECIN };
  const secim: KapsamSecimi = t.tur === "tum" ? { tur: "tum" } : { tur: "secili", subeler: t.subeler };
  const r = kapsamSecimiDogrula(secim, kutuk);
  if (!r.ok) return { secim: null, hata: r.hata };
  return { secim: secim.tur === "tum" ? secim : { tur: "secili", subeler: r.subeler }, hata: null };
}

/** Hesabın bugünkü şubelerinden alanın başlangıcı */
export function kapsamTaslagi(k: HesapKapsami | null | undefined): KapsamTaslagi {
  if (!k) return BOS_KAPSAM_TASLAGI;
  return k.tur === "tum" ? { tur: "tum", subeler: [] } : { tur: "secili", subeler: k.subeler.map((b) => b.id) };
}

/** Seçili şubelerin altındaki satır: işletme geneli ekranlar açık mı, kapalıysa hangi şube eksik */
export function kapsamaSatiri(subeler: readonly string[], kutuk: readonly KutukSatiri[], dil: Dil = "tr"): string {
  if (anaIsletmeyiKapsar(subeler, kutuk)) return kapsamAlaniMetin(dil).GENEL_ACIK;
  const eksik = eksikAnaIsletmeSubeleri(subeler, kutuk).map((b) => b.name);
  const m = kapsamCumleMetin(dil);
  return eksik.length ? m.genelEksik(adListesi(eksik, dil), eksik.length) : m.genelKapali;
}

/** "yalnız Tuzla şubesini", "yalnız Tuzla ve Marina şubelerini" / "only the Tuzla branch" */
export function yalnizSubeleri(secim: KapsamSecimi, kutuk: readonly KutukSatiri[], dil: Dil = "tr"): string {
  const m = kapsamCumleMetin(dil);
  return secim.tur === "tum" ? m.butunSubeleri : m.yalniz(kapsamSecimiAdi(secim, kutuk, dil), secim.subeler.length);
}

/** Daraltmada kapanan bağlantıların cümlesi (K21); kapanan yoksa boş */
export function kapananBaglantiCumlesi(kac: number, dil: Dil = "tr"): string {
  return kac ? kapsamCumleMetin(dil).kapananBaglanti(kac) : "";
}

/** Şubeleri değiştirmenin onay penceresi: genişletme (bütün şubeler) tehlike tonunda */
export function kapsamOnayi(ad: string, sonra: KapsamSecimi, kutuk: readonly KutukSatiri[], kapanan: number, dil: Dil = "tr"): { baslik: string; govde: string; dugme: string; tehlike: boolean } {
  const m = kapsamCumleMetin(dil);
  if (sonra.tur === "tum") return { baslik: m.hepsi.baslik, govde: m.hepsi.govde(ad), dugme: m.hepsi.dugme, tehlike: true };
  return {
    baslik: m.degisir.baslik(ad),
    govde: [m.degisir.govde(ad, yalnizSubeleri(sonra, kutuk, dil)), kapananBaglantiCumlesi(kapanan, dil)].filter(Boolean).join(" "),
    dugme: kapsamAlaniMetin(dil).KAYDET,
    tehlike: false,
  };
}

// ---------------------------------------------------------------- Şubenin yöneticileri (konsol › Şubeler › şube)

/** Şube sayfasının okuduğu yönetici: listedeki satırın kapsamı ve etkinliği (asıl yöneticide `kapsam` null) */
type SubeninYoneticisi = { name: string; active: boolean; kapsam?: HesapKapsami | null };

/** Şubenin kapanınca giriş yapamayacak yöneticileri: etkin, şubelerle sınırlı ve bu şubeden başka açık şubesi yok */
export function tekAcikSubesiOlanlar(yoneticiler: readonly SubeninYoneticisi[], subeId: string): string[] {
  return yoneticiler
    .filter((y) => y.active && y.kapsam?.tur === "secili" && y.kapsam.subeler.some((b) => b.id === subeId) && !y.kapsam.subeler.some((b) => b.active && b.id !== subeId))
    .map((y) => y.name);
}

/** Şubeyi kapatma pencerelerinin uyarısı */
export function kapananSubeUyarisi(adlar: readonly string[], dil: Dil = "tr"): string | null {
  if (!adlar.length) return null;
  const m = kapsamCumleMetin(dil);
  return adlar.length === 1 ? m.tekSubesi(adlar[0]) : m.tekSubeleri(adListesi(adlar, dil));
}

/** Şube çıkarılınca kapsamın geri kalanı; açık şubesi kalmıyorsa null (son şube çıkarılmaz, K11) */
export function subesizKalan(secim: KapsamSecimi, subeId: string, kutuk: readonly KutukSatiri[]): KapsamSecimi | null {
  if (secim.tur === "tum") return secim;
  const kalan = secim.subeler.filter((id) => id !== subeId);
  return acikKapsamSubeleri(kalan, kutuk).length ? { tur: "secili", subeler: kalan } : null;
}

/** Şubeler › şube › "Şubenin yöneticileri"nin metinleri (Türkçesi: işlem geçmişi ve ret; ekran `subeninYoneticileriMetin`'i okur) */
export const SUBENIN_YONETICILERI = subeninYoneticileriMetin.tr;

/** "Bu şubeden çıkar" onayının gövdesi */
export function subedenCikarmaGovdesi(ad: string, sube: string, oburleri: readonly string[], kapanan: number, dil: Dil = "tr"): string {
  return [kapsamCumleMetin(dil).cikarma(ad, sube, oburleri.join(", "), oburleri.length), kapananBaglantiCumlesi(kapanan, dil)].filter(Boolean).join(" ");
}

/** "Yalnız bu şubeyle sınırla" onayının gövdesi */
export function sinirlamaGovdesi(ad: string, sube: string, kapanan: number, dil: Dil = "tr"): string {
  return [kapsamCumleMetin(dil).sinirlama(ad, sube), kapananBaglantiCumlesi(kapanan, dil)].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------- Panel metinleri (tr, en)

export interface KapsamMetinleri {
  /** Kapalı ekranın sekme başlığı */
  EKRAN_SEKME: string;
  EKRAN_BASLIK: string;
  /** `{şubeler}` / `{branches}`: kişinin şubelerinin adları (`kapsamMetni`) */
  EKRAN_GOVDE: string;
  EKRAN_DUGME: string;
  KAYIT: string;
  YAZIM: string;
  HESAP: string;
  SECIM: string;
  /** 403 JSON yanıtının `hata` alanı */
  API: string;
  GIRIS: string;
  HESABIM: string;
  KULLANICILAR_NOTU: string;
  TUMU_IPUCU: string;
  /** Bütün şubelere uygulanan kaydın (G) yazımı */
  GENEL: string;
}

/** Kapsamlı yöneticinin panelde gördüğü metinler; dil kişinin (docs/DIL.md), mağaza ekranında seçmemişse şubenin */
export const KAPSAM_METINLERI = katalog<KapsamMetinleri>("yönetici kapsamı", {
  tr: {
    EKRAN_SEKME: "Ekran kapalı",
    EKRAN_BASLIK: "Bu ekran hesabınıza kapalı",
    EKRAN_GOVDE:
      "Hesabınız {şubeler} şubeleriyle sınırlı. Bu ekran bütün işletmenin verisini gösterdiği için yalnız bütün şubeleri gören yöneticilere açık. Gerekirse asıl yöneticiye başvurun.",
    EKRAN_DUGME: "Ana ekrana dön",
    KAYIT: "Bu kayıt hesabınızın şubelerinde değil.",
    YAZIM: "Hesabınızın şubeleri dışındaki bir şubeye kayıt yazılamaz.",
    HESAP: "Bu hesap hesabınızın şubelerinde değil.",
    SECIM: "Bu şube hesabınızın şubeleri arasında değil.",
    API: "Bu veri hesabınızın şubeleri dışında.",
    GIRIS: "Yönetici hesabınızın şubelerinin hepsi kapalı. Asıl yöneticiden size açık bir şube eklemesini isteyin.",
    HESABIM: "Gördüğünüz şubeler: {şubeler}. Değişiklik için asıl yöneticiye başvurun.",
    KULLANICILAR_NOTU: "Yalnız şubelerinizin hesapları listelenir.",
    TUMU_IPUCU: "Şubelerinizin toplamı",
    GENEL: "Bu kayıt bütün şubelere uygulanıyor; yalnız bütün şubeleri gören yönetici değiştirebilir. Gerekirse asıl yöneticiye başvurun.",
  },
  en: {
    EKRAN_SEKME: "Screen closed",
    EKRAN_BASLIK: "This screen is closed to your account",
    EKRAN_GOVDE:
      "Your account is limited to {branches}. This screen shows data for the whole business, so only administrators who see every branch can open it. Ask the primary admin if you need it.",
    EKRAN_DUGME: "Back to home",
    KAYIT: "This record is not in your branches.",
    YAZIM: "You cannot save records to a branch outside your branches.",
    HESAP: "This account is not in your branches.",
    SECIM: "This branch is not one of your branches.",
    API: "This data is outside your branches.",
    GIRIS: "All branches of your administrator account are closed. Ask the primary admin to add an open branch.",
    HESABIM: "Your branches: {branches}. Ask the primary admin to change them.",
    KULLANICILAR_NOTU: "Only accounts of your branches are listed.",
    TUMU_IPUCU: "All your branches",
    GENEL: "This record applies to every branch; only an administrator who sees every branch can change it. Ask the primary admin if you need it.",
  },
});
// Ret metinleri `UserError`a düz metin olarak geçer: İngilizce gören kişiye karşılığı kayıttan yazılır
hatalariKaydet(KAPSAM_METINLERI);

/** Şubelerle sınırlı yöneticinin görmediği şubenin adı yerine ("başka bir şube ile aynı") */
export const OBUR_SUBE = "başka bir şube";
export const OBUR_SUBE_EN = "another branch";

/** Adlar dilin bağlacıyla: "Tuzla, Marina ve laffogato.net" / "Tuzla, Marina and laffogato.net" */
export function adListesi(adlar: readonly string[], dil: SubeDili): string {
  if (adlar.length < 2) return adlar.join("");
  return `${adlar.slice(0, -1).join(", ")} ${dil === "en" ? "and" : "ve"} ${adlar[adlar.length - 1]}`;
}

/** Metin, şube adları yerine yazılmış olarak (`{şubeler}` / `{branches}`) */
export function kapsamMetni(dil: SubeDili, anahtar: keyof KapsamMetinleri, subeAdlari: readonly string[] = []): string {
  return KAPSAM_METINLERI[dil][anahtar].replace(/\{(şubeler|branches)\}/g, adListesi(subeAdlari, dil));
}

// ---------------------------------------------------------------- Şubesiz satırlar ve firma ayarları (K18)

/**
 * Şubesiz satırın ya da firma ayarının sınıfı. T: kanıtla Türk lirası işletmesinin (yalnız `anaIsletme` okur ve yazar).
 * G: bütün şubelere (yurt dışı dahil) uygulanır; yazımı her kapsamlı yöneticiye kapalıdır, okuması `okuma`'daki gibi
 */
export type SubesizSinif = { sinif: "T"; kanit: string } | { sinif: "G"; okuma: "acik" | "kapali"; neden: string };

/**
 * Şubesiz satırların ve firma ayarlarının sınıfı; anahtar "tablo.sütun", "tablo" (şube sütunu yok) ya da "ayar:<anahtar>".
 * Kayıtsız anahtar G sayılır (`subesizSinifi`). Eksiksiz liste kaynak taramasıyla denetlenir (tests/yonetici-kapsami-kaynak.test.ts)
 */
export const SUBESIZ_SINIF: Readonly<Record<string, SubesizSinif>> = {
  // --- G: bütün şubelere uygulanır
  "special_days.branch_id": { sinif: "G", okuma: "acik", neden: "Şubesiz kapalı gün ve özel gün yurt dışı dahil bütün şubelere uygulanır (src/lib/closed-days.ts)" },
  "checklist_templates.branch_id": { sinif: "G", okuma: "acik", neden: "Şubesiz kontrol listesi bütün kafe şubelerinindir: hepsinin personeli doldurur (mağaza ve yurt dışı şubesi devralmaz)" },
  expense_categories: { sinif: "G", okuma: "acik", neden: "Gider kategorileri her kasaya verilir (src/server/asilpos/categories.ts)" },
  "notification_recipients.branch_ids": {
    sinif: "G",
    okuma: "kapali",
    neden: "Boş dizi bütün şubeler demek: firmaya giden e-postanın adresleri, başka işletmenin adresleri de (K19)",
  },
  "ayar:bildirim": { sinif: "G", okuma: "acik", neden: "Gönderen ve e-posta açık/kapalı ayarı yabancı kasanın sabah özetini de açıp kapar" },
  "ayar:haftalik": { sinif: "G", okuma: "acik", neden: "Haftalık özet ayarı yabancı şubelerin özetini de açar (src/server/weekly/send.ts)" },
  "ayar:foto-okuma": { sinif: "G", okuma: "kapali", neden: "Ekran kapsamlı yöneticiye kapalı" },
  "ayar:icgoru": { sinif: "G", okuma: "kapali", neden: "Ekran kapsamlı yöneticiye kapalı" },
  "ayar:fatura-kalemi": { sinif: "G", okuma: "kapali", neden: "Ekran kapsamlı yöneticiye kapalı" },
  findings: { sinif: "G", okuma: "kapali", neden: "Bulgunun hangi şubeye ait olduğu yazmaz; yurt dışı şubeninki de olabilir" },
  "activity_log.branch_id": {
    sinif: "G",
    okuma: "kapali",
    neden: "Şubesiz satırlar giriş ve hesap işleri: kapsamlı yönetici yalnız kendi şubesiz satırlarını görür (K15)",
  },
  "notification_log.branch_id": { sinif: "G", okuma: "kapali", neden: "Şubesiz gönderim firmaya giden e-postadır (K19)" },

  // --- T: Türk lirası işletmesinin (para okumaları yalnız ana para biriminde, P4)
  "reminders.branch_id": { sinif: "T", kanit: "Ödemeler yabancı para birimli şubede kapalı; şubesiz ödeme Türk lirası işletmesinindir" },
  "fixed_expenses.branch_id": { sinif: "T", kanit: "Şubesiz sabit gider yalnız ana para biriminin okumasına girer (paraBranchWhereWithShared)" },
  "investments.branch_id": { sinif: "T", kanit: "Şubesiz yatırım yalnız ana para biriminin okumasına girer (paraBranchWhereWithShared)" },
  "expense_entries.branch_id": { sinif: "T", kanit: "İşletme geneli harcama yalnız ana para biriminin okumasına girer (paraBranchWhereWithShared)" },
  "invoices.branch_id": { sinif: "T", kanit: "Şubesi seçilmemiş fatura Türk lirası işletmesinin carisine ve vergisine yazılır (Paraşüt, Türk lirası)" },
  pnl_entries: { sinif: "T", kanit: "Gelir-gider'e elle yazılan tutarlar işletmenin Türk lirası tutarlarıdır" },
  "users.branch_id": { sinif: "T", kanit: "Şubesiz personel mağaza ve yurt dışı şubesini görmez (KP-56 kural b, src/lib/perakende/magaza-yetkileri.ts)" },
  sale_items: { sinif: "T", kanit: "Kafe menüsü yalnız kafe kasalarına gider; mağaza kasası kendi perakende kataloğunu alır (src/server/asilpos/menu.ts)" },
  products: { sinif: "T", kanit: "Kafe ürünleri yalnız kafe kasalarına gider; mağaza kasası kendi perakende kataloğunu alır (src/server/asilpos/menu.ts)" },
  recipe_items: { sinif: "T", kanit: "Reçeteler kafe ürünlerinin; mağaza kataloğunda reçete yok" },
  ingredients: { sinif: "T", kanit: "Hammaddeler kafe reçetelerinin ve Türk lirası faturalarının" },
  suppliers: { sinif: "T", kanit: "Tedarikçi kartı Türk lirası carisidir (Paraşüt)" },
  supplier_entries: { sinif: "T", kanit: "Cari hareketleri Türk lirasıdır" },
  tax_filings: { sinif: "T", kanit: "Vergi beyannameleri Türk lirası işletmesinin" },
  tax_assets: { sinif: "T", kanit: "Vergi alacakları Türk lirası işletmesinin" },
  tax_adjustments: { sinif: "T", kanit: "Vergi düzeltmeleri Türk lirası işletmesinin" },
  commission_months: { sinif: "T", kanit: "Yemek kartı komisyonları Türk lirası kafe şubelerinin" },
  settings: { sinif: "T", kanit: "Oranlar, reçete ölçüleri, yemek kartı ve QR menü kafe ürünlerinin ve Türk lirası hesaplarının; mağaza kendi KDV'sini kullanır" },
  "setting_versions.branch_id": { sinif: "T", kanit: "Ay bazlı oranlar Türk lirası hesaplarına girer; şubenin kendi oranı o şubenin kaydıdır" },
  "ayar:sirket": { sinif: "T", kanit: "Şirket tipi ve bordro ayarı Türkiye'deki şirketin vergisine ve bordrosuna girer" },
  invoice_categories: { sinif: "T", kanit: "Fatura kategorileri Türk lirası faturalarının (Paraşüt)" },
  "ayar:site": { sinif: "T", kanit: "laffogato.net kafelerin menüsü, siparişleri ve karaokesi" },
  count_groups: { sinif: "T", kanit: "Sayım grupları kafe hammaddelerinin; mağaza sayımı perakende kataloğuyla" },
};

/** Anahtarın sınıfı; kayıtsız anahtar G (okuması kapalı) sayılır */
export function subesizSinifi(anahtar: string): SubesizSinif {
  return SUBESIZ_SINIF[anahtar] ?? { sinif: "G", okuma: "kapali", neden: "Kayıtsız: bütün şubelere uygulanıyor sayılır" };
}

/** G yazımının reddi: kapsamlı yöneticide (`anaIsletme` olsa da) `GENEL` metni; kapsamsızda null */
export function genelYazimRet(k: KapsamKisisi, dil: SubeDili = "tr"): string | null {
  return kapsamliMi(k) ? KAPSAM_METINLERI[dil].GENEL : null;
}

/**
 * Kontrol listesi kaydı (şablon, çalıştırma, yanıt, fotoğraf) kapsamlı yöneticiye açık mı: şablon şubesiz (ortak liste, G) ya
 * da `S`'de, ve kaydın şubesi `S`'de. Kaydın şubesi bilinmiyorsa kapalı. Kapsamsızda hep açık (bugünkü yönetici muafiyeti)
 */
export function kontrolKaydiAcik(k: KapsamKisisi, sablonSubesi: string | null, kayitSubesi: string | null): boolean {
  if (!kapsamliMi(k)) return true;
  const S = k.subeKapsami!;
  return (sablonSubesi === null || S.includes(sablonSubesi)) && kayitSubesi !== null && S.includes(kayitSubesi);
}

// ---------------------------------------------------------------- Hesaplar (K14)

/**
 * Kapsamlı yöneticinin hesap işleminin reddi (düzenleme, erişim, silme, iki adımlı, kilit, oturumlar, bağlantılar, yeni
 * hesap): hedef yöneticiyse ya da hedefin şubesi `S`'de değilse `HESAP` (şubesiz personel yalnız `anaIsletme` ile geçer);
 * verilen yeni şube `S`'de değilse `YAZIM` (şubesiz yalnız `anaIsletme` ile). Kapsamsızda null
 */
export function hesapKapsamRet(me: KapsamKisisi, hedef: { role: string; branchId: string | null }, yeniSube?: string | null, dil: SubeDili = "tr"): string | null {
  if (!kapsamliMi(me)) return null;
  const m = KAPSAM_METINLERI[dil];
  // yönetici-kapsamı: muaf hedefin rolü: yönetici hesabına dokunulmaz
  if (hedef.role === "admin") return m.HESAP;
  if (!yoneticiSubeyiGorur(me, hedef.branchId)) return m.HESAP;
  if (yeniSube !== undefined && !yoneticiSubeyiGorur(me, yeniSube)) return m.YAZIM;
  return null;
}
