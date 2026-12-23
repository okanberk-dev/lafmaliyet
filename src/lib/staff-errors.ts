import type { Role } from "./constants";
import type { Dil } from "./dil";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Personele giden hata metinleri (denetim E-64, D-08): kurulum ayrıntısı (anahtar adı, imza, sitenin sürümü, Resend
 * anahtarı, alıcı listesi) yalnız yöneticiye. Personel ne olmadığını ve kime haber vereceğini görür; ayrıntı yöneticinin
 * ekranında kalır (Ayarlar › laffogato.net, bar ekranının yönetici satırı, kasa raporunun e-posta satırı). Ağ hatası,
 * zaman aşımı ve "sipariş bu arada değişti" gibi yeniden denenecek durumlar kendi metniyle kalır: onlarda kurulum
 * ayrıntısı yoktur, personel ne yapacağını görür. Saf: sunucu eylemleri, uçlar ve testler paylaşır.
 */

/** Site bağlantısı sorunu (karaoke, bar ekranı siparişleri): personelin gördüğü tek metin */
export const STAFF_SITE_ERROR = "Site bağlantısında sorun var; yöneticiye haber verin.";

/**
 * Personelin dokunuşu sitede yapılmadı (Tükendi, sipariş aşaması): `consequence` ne olmadığı ("sipariş ilerletilmedi",
 * "ürün tükendi yapılmadı"). Yoksa STAFF_SITE_ERROR.
 */
export function staffSiteText(consequence?: string): string {
  return consequence ? `Site bağlantısında sorun var; ${consequence}. Yöneticiye haber verin.` : STAFF_SITE_ERROR;
}

/** Canlı uçların (/api/canli, /api/siparisler) hata alanı: yöneticiye olduğu gibi, personele sabit metin; hata yoksa null */
export function siteErrorFor(role: Role, error: string | null | undefined): string | null {
  if (!error) return null;
  // yönetici-kapsamı: muaf yalnız hata metninin ayrıntısı
  return role === "admin" ? error : STAFF_SITE_ERROR;
}

/** Kasa raporunun e-postası gitmedi: personelin gördüğü tam cümle (Resend anahtarı ve alıcı ayrıntısı yöneticide) */
export const staffEmailError = (dil: Dil = "tr") => kasaRaporuMetin(dil).staffErrors.ePostaGitmediYoneticiye;
export const STAFF_EMAIL_ERROR = staffEmailError();

/** Kasa e-postasının hata metni okuyana göre: yöneticiye olduğu gibi, personele sabit metin; hata yoksa null */
export function emailErrorFor(role: Role, error: string | null | undefined, dil: Dil = "tr"): string | null {
  if (!error) return null;
  // yönetici-kapsamı: muaf yalnız hata metninin ayrıntısı
  return role === "admin" ? error : staffEmailError(dil);
}

/** Raporun satırında saklanan nedenin (Türkçe) dildeki sözü; tanınmayan neden (servisin yanıtı) olduğu gibi */
function kayitliNeden(error: string | null | undefined, dil: Dil): string | null | undefined {
  const tr = kasaRaporuMetin.tr.staffErrors;
  const m = kasaRaporuMetin(dil).staffErrors;
  return error === tr.ePostaKurulmamis ? m.ePostaKurulmamis : error === tr.anahtarYok ? m.anahtarYok : error;
}

/** Kayıtlı raporun e-posta satırı: "E-posta gitmedi: …"; personelin metni zaten tam cümle */
export function emailFailedLine(error: string | null | undefined, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  if (error === STAFF_EMAIL_ERROR || error === staffEmailError(dil)) return staffEmailError(dil);
  return m.staffErrors.ePostaGitmedi(kayitliNeden(error, dil) ?? m.staffErrors.bilinmeyenHata);
}
