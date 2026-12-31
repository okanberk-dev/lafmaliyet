import "server-only";

import { cache } from "react";

import { cookies } from "next/headers";

import { kaliciIzinBaglami } from "@/server/kalici-izin-baglami";

import { getCurrentUser, type CurrentUser } from "./dal";
import { LEGACY_COOKIES, readCookie, SESSION_COOKIE } from "./session";

/**
 * İstekteki kullanıcı, isteğin çerez kabına bağlı bellekle (şube seçimi, kilit, para biçimi ve şube kütüğünün süzgeci aynı
 * okumayı kullanır). Ayrı dosyada: şube kütüğü (src/server/branches.ts) bunu tembel yükler, şube seçimi (branch-scope.ts)
 * kütüğü okur; döngü olmaz
 */

/**
 * İsteğin çerez kabı; istek dışında (betik, arka plan işi, çerezsiz test) yok. Önbellekli kapsamdan ("use cache",
 * unstable_cache) ÇAĞRILMAZ: Next orada `cookies()` hatasını fırlatmadan önce kaydeder, buradaki yakalama onu gizleyemez
 * ve sayfa hata verir (bugün `src` altında öyle bir kapsam yok; eklenirse kütük oraya çağıranın listesiyle verilir)
 */
export async function istekKabi(): Promise<object | null> {
  try {
    return await cookies();
  } catch {
    return null;
  }
}

/** Oturumun okunması; her hata (eşzamanlı olanlar dahil: test dublörü) reddedilen söz olur, çağıran null'a çevirir */
async function oturumOku(): Promise<CurrentUser | null> {
  // yönetici-kapsamı: muaf seçimin okuması: kapı her yüzeyde ayrıca çalışır; kapsamlı yöneticinin okuması tutucusuz bağlamda hata verir
  return getCurrentUser();
}

/** Çerez kabına bağlı oturum okuması; oturum çerezi değişince (giriş, çıkış) yeniden okunur */
const oturumBellegi = new WeakMap<object, { anahtar: string; okuma: Promise<CurrentUser | null> }>();

/**
 * İstekteki kullanıcı (istek dışında null). Sayfa çiziminde React `cache` tekilleştirir; sunucu eyleminde ve rota
 * işleyicisinde (zil) `cache` çalışmaz, orada okuma isteğin çerez kabına bağlı bellektedir (`currentBranches` gibi): şube
 * seçimi, müdürün kilidi ve para biçimi (src/server/para.ts) her çağrıda oturumu yeniden okumaz. Bellek oturum çerezinin
 * değerine de bağlıdır: eylem içinde giriş ya da çıkış olursa yeniden okunur. Okunamazsa bellekte kalmaz (sonraki çağrı
 * yeniden dener). Eylemin içinde kişinin kendi satırı değişirse (rol, şube) eylemin geri kalanı eski satırı görür; ardından
 * gelen yeniden çizim yeni kapla baştan okur (sayfa çizimindeki `cache` ile aynı)
 */
export const requestUser = cache(async (): Promise<CurrentUser | null> => {
  // Kalıcı iznin sabah işi: aynı istekte birden çok kişinin izni çalışabilir, istek başına bellek kişiyi karıştırırdı
  if (kaliciIzinBaglami()) return oturumOku();
  const kap = await istekKabi();
  if (!kap) return oturumOku().catch(() => null);
  const anahtar = readCookie(kap as { get(name: string): { value: string } | undefined }, SESSION_COOKIE, LEGACY_COOKIES.session.name) ?? "";
  const bellek = oturumBellegi.get(kap);
  if (bellek && bellek.anahtar === anahtar) return kapaliDus(bellek.okuma, anahtar);
  const kayit = { anahtar, okuma: oturumOku() };
  oturumBellegi.set(kap, kayit);
  kayit.okuma.catch(() => {
    if (oturumBellegi.get(kap) === kayit) oturumBellegi.delete(kap);
  });
  return kapaliDus(kayit.okuma, anahtar);
});

/**
 * Kapalı düşüş (K20; docs/ROLLER.md › Şubelerle sınırlı yönetici): istekte oturum çerezi doluyken okuma hatası yeniden
 * fırlatılır, "oturum yok"a (seçimde "Tümü"ye) çevrilmez. Kapı aynı oturumu okuyup geçtiyse buradaki hata da isteği bitirir;
 * şubelerle sınırlı yöneticinin kapsamı okunamadan bütün şubelere açılmaz. Çerezsiz istekte bugünkü gibi null
 */
function kapaliDus(okuma: Promise<CurrentUser | null>, cerez: string): Promise<CurrentUser | null> {
  return cerez ? okuma : okuma.catch(() => null);
}
