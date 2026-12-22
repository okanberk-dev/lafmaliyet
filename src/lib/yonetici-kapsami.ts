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

import { ALL_BRANCHES, anaParaSubesi, DEFAULT_BRANCH_ID, parseBranchScope, silinmis, sortBranches, type BranchRow, type BranchScope } from "./branches";
import type { Role } from "./constants";
import { canOpen } from "./roles";
import type { SubeDili } from "./sube-tipi";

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

type KutukSatiri = Pick<BranchRow, "id" | "name" | "active" | "sortOrder" | "currency" | "deletedAt">;

// ---------------------------------------------------------------- Kişi ve yüzey

/**
 * Şubelerle sınırlı yönetici mi: oturum kümeyi taşıyorsa (`subeKapsami` dizi). Oturum okuması (src/server/auth/dal.ts) her
 * hesapta alanı yazar; kapsamsızda null. Alanı hiç taşımayan kişi nesnesi (eski bir kişi kurgusu) kapsamsızdır
 */
export function kapsamliMi(k: KapsamKisisi): boolean {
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
  // Bildirim aboneliği kişinin kendi cihazıdır (kabuk her sayfada eşitler); hangi bildirimin gittiğini kitle kuralları belirler
  "src/server/actions/push.ts#savePushSubscription": "kendi",
  "src/server/actions/push.ts#deletePushSubscription": "kendi",
  "src/server/actions/push.ts#setPushTopics": "kendi",
  "src/server/actions/push.ts#sendTestPush": "kendi",
};

/** Yolun kayıttaki sınıfı (yolun kendisi ya da üst yolu; en uzun eşleşme), kayıtsızsa undefined */
export function yuzeySinifiOf(pathname: string): YuzeySinifi | undefined {
  let bulunan: string | undefined;
  for (const yol of Object.keys(KAPSAMLI_YUZEYLER)) {
    if ((pathname === yol || pathname.startsWith(`${yol}/`)) && (!bulunan || yol.length > bulunan.length)) bulunan = yol;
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

// ---------------------------------------------------------------- Küme belirteci

/** Kapsamlı yöneticinin "Tümü"sünün öneki; yalnız sunucuda kurulur, istemciden gelen değer olarak hiç kabul edilmez */
export const KUME_ONEKI = "kume:";
/** Kümede şubesiz (işletme geneli) satırların da göründüğünün işareti */
const ORTAK_ISARETI = "*";

/** Küme belirteci: `kume:` + (`ortak` ise `*`) + kimlikler virgülle (tekrar düşer, sıra korunur) */
export function kumeKapsami(ids: readonly string[], ortak: boolean): BranchScope {
  return `${KUME_ONEKI}${ortak ? ORTAK_ISARETI : ""}${[...new Set(ids)].join(",")}`;
}

export function isKume(scope: BranchScope): boolean {
  return typeof scope === "string" && scope.startsWith(KUME_ONEKI);
}

/** Kümenin şube kimlikleri; küme değilse boş */
export function kumeIdleri(scope: BranchScope): string[] {
  if (!isKume(scope)) return [];
  const govde = scope.slice(KUME_ONEKI.length);
  return (govde.startsWith(ORTAK_ISARETI) ? govde.slice(1) : govde).split(",").filter(Boolean);
}

/** Kümede şubesiz (işletme geneli) satırlar görünür mü (= kişinin `anaIsletme`'si) */
export function kumeOrtak(scope: BranchScope): boolean {
  return isKume(scope) && scope.slice(KUME_ONEKI.length).startsWith(ORTAK_ISARETI);
}

/** "Tümü" mü: genel "hepsi" ya da kapsamlı yöneticinin kümesi */
export function tumuMu(scope: BranchScope): boolean {
  return scope === ALL_BRANCHES || isKume(scope);
}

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

// ---------------------------------------------------------------- Konsol seçimi

/** Konsolun ret metinleri (yalnız Türkçe; Yönetim konsolu) */
export const KONSOL_METINLERI = {
  ASIL_SINIRLANMAZ: "Asıl yönetici her şubeyi görür; şubeleri sınırlanmaz",
  SON_SUBE: "Bu, yöneticinin tek şubesi: çıkarmak yerine erişimini kapatın",
  SEEN_DEGISTI: "Bu yöneticinin şubeleri siz bakarken değişti; sayfa yenilendi, yeniden deneyin",
  SECIM_YOK: "Yöneticinin göreceği şubeleri seçin",
  BOS: "En az bir şube seçin",
  SUBE_YOK: "Seçilen şubelerden biri bulunamadı; sayfayı yenileyin",
  SILINEN: "Silinen şube seçilemez",
  ACIK_YOK: "En az bir açık şube seçin",
  YABANCI_TEK: "Yurt dışı şubesi (Türk lirası dışı para birimi) yalnız tek başına seçilebilir: birden çok şube verilecekse hepsi Türk lirası şubesi olmalı",
} as const;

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

// ---------------------------------------------------------------- Panel metinleri (tr, en)

export interface KapsamMetinleri {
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

/** Kapsamlı yöneticinin panelde gördüğü metinler; dil seçili şubenin dili ("Tümü"de Türkçe) */
export const KAPSAM_METINLERI: Readonly<Record<SubeDili, KapsamMetinleri>> = {
  tr: {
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
    EKRAN_BASLIK: "This screen is closed to your account",
    EKRAN_GOVDE:
      "Your account is limited to {branches}. This screen shows data for the whole business, so only administrators who see every branch can open it. Ask the main administrator if you need it.",
    EKRAN_DUGME: "Back to home",
    KAYIT: "This record is not in your branches.",
    YAZIM: "You cannot save records to a branch outside your branches.",
    HESAP: "This account is not in your branches.",
    SECIM: "This branch is not one of your branches.",
    API: "This data is outside your branches.",
    GIRIS: "All branches of your administrator account are closed. Ask the main administrator to add an open branch.",
    HESABIM: "Your branches: {branches}. Ask the main administrator to change them.",
    KULLANICILAR_NOTU: "Only accounts of your branches are listed.",
    TUMU_IPUCU: "All your branches",
    GENEL: "This record applies to every branch; only an administrator who sees every branch can change it. Ask the main administrator if you need it.",
  },
};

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
  "checklist_templates.branch_id": { sinif: "G", okuma: "acik", neden: "Şubesiz kontrol listesi bütün şubelerindir; yurt dışı şubenin personeli de doldurur" },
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
  if (hedef.role === "admin") return m.HESAP;
  if (!yoneticiSubeyiGorur(me, hedef.branchId)) return m.HESAP;
  if (yeniSube !== undefined && !yoneticiSubeyiGorur(me, yeniSube)) return m.YAZIM;
  return null;
}
