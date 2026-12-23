import type { Role } from "./constants";
import type { Dil } from "./dil";
import { geriOku, kalipCevir } from "./dil/geri-oku";
import { cozHata } from "./dil/hata";
import { epostaGonderimMetin } from "./eposta-gonderim-metin";
import { kasaRaporuMetin } from "./kasa-raporu-metin";
import { allDroppedOku } from "./notify-recipients";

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

/**
 * Saklanan nedenin (Türkçe; src/lib/eposta-gonderim-metin.ts, raporun kendi nedenleri) dildeki sözü. Değişkenli cümle
 * kataloğun kalıbından okunur; tanınmayan neden olduğu gibi
 */
export function epostaNedeni(neden: string, dil: Dil): string {
  if (dil === "tr") return neden;
  const sabit = cozHata(neden, dil);
  if (sabit !== neden) return sabit;
  const [tr, m] = [epostaGonderimMetin.tr, epostaGonderimMetin(dil)];
  const dusen = geriOku(kasaRaporuMetin.tr.staffErrors.yoneticininAdresi, neden);
  const cumle = dusen && allDroppedOku(dusen[0], dil);
  if (cumle) return kasaRaporuMetin(dil).staffErrors.yoneticininAdresi(cumle);
  return (
    allDroppedOku(neden, dil) ??
    kalipCevir(tr.alanAdiDogrulanmamis, m.alanAdiDogrulanmamis, neden) ??
    kalipCevir(tr.ulasilamadi, m.ulasilamadi, neden) ??
    kalipCevir(tr.kabulEtmediNeden, m.kabulEtmediNeden, neden) ??
    kalipCevir(tr.kabulEtmedi, m.kabulEtmedi, neden) ??
    neden
  );
}

/** Kasa e-postasının hata metni okuyana göre: yöneticiye nedeni kendi dilinde, personele sabit metin; hata yoksa null */
export function emailErrorFor(role: Role, error: string | null | undefined, dil: Dil = "tr"): string | null {
  if (!error) return null;
  // yönetici-kapsamı: muaf yalnız hata metninin ayrıntısı
  return role === "admin" ? epostaNedeni(error, dil) : staffEmailError(dil);
}

/** Kayıtlı raporun e-posta satırı: "E-posta gitmedi: …"; personelin metni zaten tam cümle */
export function emailFailedLine(error: string | null | undefined, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  if (error === STAFF_EMAIL_ERROR || error === staffEmailError(dil)) return staffEmailError(dil);
  return m.staffErrors.ePostaGitmedi(error == null ? m.staffErrors.bilinmeyenHata : epostaNedeni(error, dil));
}
