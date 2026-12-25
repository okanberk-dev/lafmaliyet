/**
 * Dil çerezleri (docs/DIL.md › Ortak cihaz). Kişinin dili hiçbir zaman çerezden okunmaz, hesabından okunur:
 *
 * - `ladmin-dil`: bu cihazın GİRİŞ SAYFASININ dili; yalnız TR | EN düğmesi yazar, yalnız girişten önceki sayfalarda okunur.
 * - `ladmin-oturum-dil`: oturumdaki kişinin dilinin aynası (yalnız İngilizceyken durur); yalnız sayfa boyanmadan
 *   `<html lang>`'ı düzelten betik okur. Çıkışta ve oturum bitince silinir.
 * - `ladmin-dil-oner`: "Hesabınızda da bu dil kullanılsın mı?" sorusu, düğmeyi bu girişte kullanan kişiye bir kez.
 */

import { ESKI_INDIR_YOLU } from "@/lib/asilpos/eski-adlar";

import { DILLER, VARSAYILAN_DIL, type Dil } from "./index";
import { yukleniyorMetin } from "./yukleniyor-metin";

export const DIL_CEREZI = "ladmin-dil";
export const OTURUM_DILI_CEREZI = "ladmin-oturum-dil";
export const DIL_ONERI_CEREZI = "ladmin-dil-oner";

export const DIL_CEREZI_SANIYE = 365 * 24 * 60 * 60;
export const DIL_ONERI_SANIYE = 10 * 60;

/** Girişten önceki sayfalar: dilleri cihazın çerezinden */
const GIRIS_YOLLARI = ["/giris", "/davet", "/yonetim/giris", "/yonetim/parola", "/asilpos/indir", ESKI_INDIR_YOLU] as const;
export const girisOncesiYol = (pathname: string): boolean => GIRIS_YOLLARI.some((y) => pathname === y || pathname.startsWith(`${y}/`));

/** Düğmenin tarayıcıda yazdığı çerez (betik okuyabilsin diye HttpOnly değil) */
export const dilCereziMetni = (dil: string, https: boolean): string => `${DIL_CEREZI}=${dil}; Path=/; Max-Age=${DIL_CEREZI_SANIYE}; SameSite=Lax${https ? "; Secure" : ""}`;

/**
 * Oturum dilinin aynasını günceller: İngilizcede yazar, Türkçede siler. Çerez zaten doğruysa null (yazılacak bir şey yok:
 * Türkçe gören kişide çerez hiç oluşmaz)
 */
export function oturumDiliCereziMetni(cerezler: string, dil: Dil, https: boolean): string | null {
  const simdi = new RegExp(`(?:^|; )${OTURUM_DILI_CEREZI}=([^;]*)`).exec(cerezler)?.[1];
  const ek = `; SameSite=Lax${https ? "; Secure" : ""}`;
  if (dil === VARSAYILAN_DIL) return simdi === undefined ? null : `${OTURUM_DILI_CEREZI}=; Path=/; Max-Age=0${ek}`;
  return simdi === dil ? null : `${OTURUM_DILI_CEREZI}=${dil}; Path=/; Max-Age=${DIL_CEREZI_SANIYE}${ek}`;
}

/**
 * Yükleme iskeletleri önceden Türkçe çizilir ve React onlara dokunmadan içerik gelir: İngilizce sayfada ekran okuyucudaki
 * adları HTML geldikçe düzelir. Türkçe sayfada hiç çalışmaz; belge bitince durur (sonraki iskeletleri bileşen kendisi yazar)
 */
const ISKELET_ADI = `if(m[1]==="en"&&typeof MutationObserver!=="undefined"){var y=function(){document.querySelectorAll('[aria-busy][aria-label="${yukleniyorMetin.tr.etiket}"]').forEach(function(e){e.setAttribute("aria-label","${yukleniyorMetin.en.etiket}")})},g=new MutationObserver(y);g.observe(document.documentElement,{childList:true,subtree:true});document.addEventListener("DOMContentLoaded",function(){y();g.disconnect()})}`;

/**
 * İlk boyamadan önce `<html lang>`'ı düzelten betik (kök düzen `<head>`; tema betiğinin yanında): kabuk Türkçe
 * önceden çizilidir, `lang` CSS'in büyük harfini ve ekran okuyucuyu belirler. İki adımlı kod adımı girişin parçasıdır,
 * kurulum adımı oturumludur; ikisinde de sayfanın kendisi doğrusunu yazar. QR menüsü (/menu) müşterinindir, dokunulmaz
 */
export const DIL_SCRIPT = `(function(){var p=location.pathname;if(/^\\/menu(\\/|$)/.test(p))return;var c=[${GIRIS_YOLLARI.map((y) => `"${y}"`).join(",")}].some(function(y){return p===y||p.indexOf(y+"/")===0})?"${DIL_CEREZI}":"${OTURUM_DILI_CEREZI}";var m=document.cookie.match(new RegExp("(?:^|; )"+c+"=(${DILLER.join("|")})(?:;|$)"));if(m){document.documentElement.lang=m[1];${ISKELET_ADI}}})()`;
