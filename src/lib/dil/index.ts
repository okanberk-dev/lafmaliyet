/**
 * Kişiye bağlı dil (docs/DIL.md): panelin her ekranı Türkçe ya da İngilizce görülebilir; dil kişinindir (`users.locale`).
 * Seçmemiş kişide bugünkü kural geçer: panel Türkçe, mağaza ekranları seçili şubenin dilinde.
 *
 * Dil yalnız `users.locale` ve `branches.locale`'dan gelir; ülkeden ya da para biriminden çıkarılmaz.
 *
 * Saf: veritabanına ve Next'e bağlı değil, istemci de içe aktarır (`tests/dil-cozum.test.ts`).
 */

import { SUBE_DILLERI, ulkeOf, type SubeDili } from "@/lib/sube-tipi";

export type Dil = SubeDili;
export const DILLER = SUBE_DILLERI;
export const VARSAYILAN_DIL: Dil = "tr";

export const gecerliDil = (v: unknown): v is Dil => v === "tr" || v === "en";
/** Sayı ve tarih yereli */
export const dilYereli = (d: Dil) => (d === "en" ? "en-GB" : "tr-TR");

/** Ekran, eylem ve asistan yanıtı; kişiye giden ileti (e-posta, bildirim, zil, davet) */
export type Kanal = "ekran" | "ileti";
/**
 * Ev dilinin kaynağı: şubesine kilitli rol (`sube`; açabildiği bir ekran henüz çevrilmemişse `eksikSube`) ya da yalnız bu
 * şubelerle sınırlı yönetici (`kapsam`)
 */
export type EvKaynagi = "sube" | "eksikSube" | "kapsam";

/** Kanal başına ev dilinin açık olup olmadığı */
export interface EvDiliKapilari {
  ileti: boolean;
  ekran: Record<EvKaynagi, boolean>;
}
/**
 * Ev dilinin (şubesinden gelen dil) kapıları: kapalıyken dil seçmemiş kişi Türkçe görür. Kapı, o kişilerin açabildiği bütün
 * ekranlar (ileti kapısında bütün şablonlar) çevrilince açılır; ayar değil, kod sabitidir. İleti kapısı 0.148.0'da, şubenin
 * ekran kapısı 0.150.0'da açıldı: İngilizce şubeye kilitli, dil seçmemiş müdür ve personel paneli de İngilizce görür. Açabildiği
 * bir ekran henüz çevrilmemiş şubede (`eksikSube`; src/lib/dil/ev-ekranlari.ts) ve sınırlı yöneticide kapalı
 */
export const EV_DILI_KAPILARI: EvDiliKapilari = { ileti: true, ekran: { sube: true, eksikSube: false, kapsam: false } };

export interface KisiDiliGirdisi {
  /** Kişinin kendi seçimi (`users.locale`) */
  locale?: Dil | null;
  /** Şubesinden gelen dil: şubeye kilitli hesapta şubesinin, sınırlı yöneticide bütün şubeleri aynı dildeyse onların dili */
  evDili?: Dil | null;
  evKaynagi?: EvKaynagi;
}

/** Kişinin bu kanaldaki dili: kendi seçimi, yoksa kapısı açıksa ev dili, yoksa null (kural çağıranın varsayılanı) */
export function kisiDili(k: KisiDiliGirdisi, kanal: Kanal, kapi: EvDiliKapilari = EV_DILI_KAPILARI): Dil | null {
  if (k.locale) return k.locale;
  if (!k.evDili || !k.evKaynagi) return null;
  return (kanal === "ileti" ? kapi.ileti : kapi.ekran[k.evKaynagi]) ? k.evDili : null;
}

/** Panelin kabuğu, mağaza dışı her ekran, eylemlerin iletileri, asistanın yanıtı */
export const istekDiliCoz = (k: KisiDiliGirdisi, kapi: EvDiliKapilari = EV_DILI_KAPILARI): Dil => kisiDili(k, "ekran", kapi) ?? VARSAYILAN_DIL;

/** Kişiye giden e-posta, bildirim, zil, davet */
export const iletiDiliCoz = (k: KisiDiliGirdisi, kapi: EvDiliKapilari = EV_DILI_KAPILARI): Dil => kisiDili(k, "ileti", kapi) ?? VARSAYILAN_DIL;

/** Şubenin dili (boş ya da tanınmayan: Türkçe) */
export const subeDili = (locale: string | null | undefined): Dil => (locale === "en" ? "en" : VARSAYILAN_DIL);

/** Mağaza ekranları, Bugün'ün mağaza bölümü, mağaza bildirimleri: kişinin seçimi, yoksa SEÇİLİ şubenin dili */
export const magazaDiliCoz = (k: KisiDiliGirdisi, seciliSubeDili: string | null | undefined): Dil => k.locale ?? subeDili(seciliSubeDili);

/**
 * Mağaza ekranının sayı ve tarih biçimi: ekran şubenin dilindeyse ülkenin biçimi (en-KE), kişi başka dil seçmişse o dilin
 * biçimi (docs/DIL.md)
 */
export function magazaYereli(dil: Dil, sube: { country?: string | null; locale?: string | null }): string {
  return dil === subeDili(sube.locale) ? ulkeOf(sube.country).yerel : dilYereli(dil);
}

/** Ev dilini kuran hesap: rolü şubeye kilitliyse şubesinin dili, sınırlı yöneticiyse şubelerinin dilleri */
export interface EvDiliHesabi {
  /** Şubeye kilitli rolün (müdür, personel) şubesi; yoksa null */
  branchId: string | null;
  branchLocale: string | null;
  /** Bu şubede müdürün ve personelin bütün ekranları çevrilmiş mi (`subeEkranlariTamam`) */
  ekranlarTamam: boolean;
  /** Sınırlı yöneticinin şubelerinin dilleri; sınırsız hesapta null */
  kapsamDilleri: readonly (string | null)[] | null;
}

/**
 * Hesabın ev dili. Şubeye kilitli hesapta şubesinin dili; sınırlı yöneticide yalnız bütün şubeleri İngilizceyse İngilizce
 * (karışık kapsamda ev dili yok). Sınırsız yöneticide ve şubesiz personelde yok. Türkçe zaten varsayılan olduğu için
 * yazılmaz: Türkçe şubelerin oturumuna hiç alan eklenmez
 */
export function evDiliCoz(h: EvDiliHesabi): { evDili: Dil; evKaynagi: EvKaynagi } | null {
  if (h.kapsamDilleri) return h.kapsamDilleri.length > 0 && h.kapsamDilleri.every((l) => l === "en") ? { evDili: "en", evKaynagi: "kapsam" } : null;
  // yönetici-kapsamı: muaf yalnız ekran dili; sınırlı yönetici yukarıda
  if (h.branchId === null || subeDili(h.branchLocale) === VARSAYILAN_DIL) return null;
  return { evDili: subeDili(h.branchLocale), evKaynagi: h.ekranlarTamam ? "sube" : "eksikSube" };
}

/** `{ad}` yerlerini doldurur; verilmeyen yer olduğu gibi kalır */
export const doldur = (metin: string, degerler: Readonly<Record<string, string | number>>): string =>
  metin.replace(/\{(\w+)\}/g, (tam, ad: string) => (Object.hasOwn(degerler, ad) ? String(degerler[ad]) : tam));
