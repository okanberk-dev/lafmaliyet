import "server-only";

import { cookies } from "next/headers";

import { gecerliDil, istekDiliCoz, VARSAYILAN_DIL, type Dil, type KisiDiliGirdisi } from "@/lib/dil";
import { DIL_CEREZI_SANIYE, DIL_ONERI_CEREZI, DIL_ONERI_SANIYE, OTURUM_DILI_CEREZI } from "@/lib/dil/cerez";
import { MARKA_CEREZI } from "@/lib/marka-cerez";
import { COOKIE_BASE } from "@/server/auth/session";

/**
 * Dil çerezlerinin sunucu yazımı (docs/DIL.md › Ortak cihaz; adlar ve kurallar src/lib/dil/cerez.ts). Hiçbiri kişinin dilini
 * belirlemez; Türkçe gören kişide hiçbir çerez yazılmaz, var olan silinir
 */
type Kap = Awaited<ReturnType<typeof cookies>>;

/** Oturum dilinin aynası (boyamadan önceki betik okur: HttpOnly değil) */
export function oturumDiliniYaz(jar: Kap, dil: Dil): void {
  if (dil !== VARSAYILAN_DIL) jar.set(OTURUM_DILI_CEREZI, dil, { ...COOKIE_BASE, httpOnly: false, sameSite: "lax", maxAge: DIL_CEREZI_SANIYE });
  else if (jar.get(OTURUM_DILI_CEREZI)) jar.set(OTURUM_DILI_CEREZI, "", { ...COOKIE_BASE, httpOnly: false, maxAge: 0 });
}

/** Çıkış: ortak cihazda sonraki kişiye ne ayna (dil, marka) ne soru kalır (girişin dili cihazındır, kalır) */
export function oturumDiliniSil(jar: Kap): void {
  oturumDiliniYaz(jar, VARSAYILAN_DIL);
  if (jar.get(MARKA_CEREZI)) jar.set(MARKA_CEREZI, "", { ...COOKIE_BASE, httpOnly: false, maxAge: 0 });
  dilOnerisiniSil(jar);
}

export function dilOnerisiniSil(jar: Kap): void {
  if (jar.get(DIL_ONERI_CEREZI)) jar.set(DIL_ONERI_CEREZI, "", { ...COOKIE_BASE, maxAge: 0 });
}

/**
 * "Hesabınızda da bu dil kullanılsın mı?" sorusu (docs/DIL.md): yalnız dil düğmesini BU girişte kullanan (`dilSecildi`),
 * hesabında dil seçmemiş ve paneli başka dilde görecek kişiye. Her giriş öncekinin sorusunu siler: soru başkasına geçmez
 */
export async function dilOnerisiniKur(formData: FormData, kisi: KisiDiliGirdisi): Promise<void> {
  const jar = await cookies();
  const dil = formData.get("dil");
  if (formData.get("dilSecildi") === "1" && gecerliDil(dil) && !kisi.locale && istekDiliCoz(kisi) !== dil) {
    jar.set(DIL_ONERI_CEREZI, dil, { ...COOKIE_BASE, sameSite: "lax", maxAge: DIL_ONERI_SANIYE });
  } else dilOnerisiniSil(jar);
}

/** Sorulacak dil; soru yoksa ya da kişi bu arada dilini seçtiyse null */
export async function dilOnerisi(kisi: KisiDiliGirdisi): Promise<Dil | null> {
  const v = (await cookies()).get(DIL_ONERI_CEREZI)?.value;
  return gecerliDil(v) && !kisi.locale && istekDiliCoz(kisi) !== v ? v : null;
}
