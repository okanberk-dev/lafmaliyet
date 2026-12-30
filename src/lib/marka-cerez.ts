import { DIL_CEREZI_SANIYE } from "./dil/cerez";

/**
 * Oturumdaki hesabın markasının aynası (docs/DIL.md › Panelin adı): yalnız mağazaya ya da yurt dışı şubesine bağlı hesapta
 * ("asil", src/lib/eposta-marka.ts › hesapMarkasiOf) vardır. Kabuk yazar ve siler (src/components/panel/sidebar.tsx); çıkışta ve
 * oturum bitince de silinir. Yetki ya da veri belirlemez: önceden çizilen "Sayfa bulunamadı" ekranı hesabı sunucuya
 * sormadan (misafirin sayfası önbellekte kalır) hangi işareti göstereceğini bilsin
 */
export const MARKA_CEREZI = "ladmin-oturum-marka";

/** Kabuğun yazacağı çerez; zaten doğruysa null (kafede hiç oluşmaz) */
export function markaCereziMetni(cerezler: string, asil: boolean, https: boolean): string | null {
  const ek = `; SameSite=Lax${https ? "; Secure" : ""}`;
  if (asil === markaCereziVar(cerezler)) return null;
  return asil ? `${MARKA_CEREZI}=asil; Path=/; Max-Age=${DIL_CEREZI_SANIYE}${ek}` : `${MARKA_CEREZI}=; Path=/; Max-Age=0${ek}`;
}

export const markaCereziVar = (cerezler: string): boolean => new RegExp(`(?:^|; )${MARKA_CEREZI}=asil(?:;|$)`).test(cerezler);

/** İlk boyamadan önce `<html data-marka>` (kök düzen `<head>`, dil betiğinin yanında): işaret sonradan değişmez */
export const MARKA_SCRIPT = `if(/(?:^|; )${MARKA_CEREZI}=asil(?:;|$)/.test(document.cookie))document.documentElement.dataset.marka="asil"`;
