/**
 * Şube özellikleri (docs/SUBE.md › Şube özellikleri; şube kapsamı B6): bir şubede hangi işin yapıldığı. Karaoke odası,
 * laffogato.net'in uygulama siparişleri, masadaki "Garson çağır" ve yemek kartı / platform satışı her şubede olmayabilir.
 * Kapalı özelliğin menüsü, kartı ve bildirimi o şube seçiliyken gizlenir ya da "Bu şubede kullanılmıyor" satırına iner;
 * şubesine kilitli personele ne ekranı ne bildirimi gider.
 *
 * Değer `branches.features`'ta (metin dizisi, migration 0084). Yönetici Şube ayarları'ndan (/panel/subeler/[id]) açar
 * ve kapatır. Sahibin varsayılanları (25 Kasım 2026): karaoke Tuzla'da (varsayılan şube); uygulama siparişi, garson
 * çağır ve yemek kartı bugünkü gibi her şubede açık. Online kanalın (laffogato.net) özelliği yoktur.
 *
 * Site bağı (`site`, 29 Kasım 2026; docs/planlar/sube-urunleri.md E1): laffogato.net ve mobil uygulama yalnız L'Affogato'nun
 * iki şubesinde (Tuzla, Marina). Satılan yeni şube yalnız panel, kasa ve AsilPOS Uzaktan'la doğar: kasasına site adresi
 * ve anahtarı gitmez, uygulama siparişi ve masa çağrısı kapalı başlar. `site` ekranın listesinde yoktur, formdan açılıp
 * kapatılamaz (LOCKED_FEATURES); açmak ancak bilerek yazılmış göçle olur (0102).
 *
 * Saf: veritabanına ve Next'e bağlı değil; `tests/sube-ozellik.test.ts` doğrudan çalıştırır.
 */

import { anaParaSubesi, type BranchRow, type BranchScope, DEFAULT_BRANCH_ID, isKume, kapsamIcerir, tumuMu } from "./branches";
import type { Dil } from "./dil";
import { kararHata } from "./karar-hata-metin";
import { OZELLIK_ACIKLAMA_EN, ozellikRet } from "./ozellik-metin";
import { isTuruOf, ozellikBilgisi, PERAKENDE_OZELLIK_IDS, type SubeTipi, subeninKatalogu } from "./sube-tipi";
import { kitleYoneticisi, type KitleKisisi } from "./yonetici-kapsami";

export type BranchFeature = (typeof BRANCH_FEATURE_IDS)[number];
/**
 * Bütün kimlikler: kafenin bugünkü beş kimliği, sonra perakendenin kimlikleri (KP-43; src/lib/sube-tipi.ts). Yeni kimlik
 * listenin SONUNA eklenir: kafe şubelerinin kayıtlı dizisinin sırası (parseFeatures, withFeature) değişmez. Hangi
 * kimliğin hangi şubede geçerli olduğu şubenin tipinden gelir (featureListFor, featureChangeError)
 */
export const BRANCH_FEATURE_IDS = ["karaoke", "siparis", "garson", "yemek_karti", "site", ...PERAKENDE_OZELLIK_IDS] as const;

/**
 * Formdan değiştirilemeyen özellikler: Şube ayarları'nın listesinde (BRANCH_FEATURES) görünmez, sunucu açma ve kapatmayı
 * reddeder (featureChangeError), şube kapatılırken de korunur. `site`: laffogato.net ve mobil uygulama bağlantısı (kasaya
 * site adresi ve anahtarı); yalnız göçle açılır
 */
export const LOCKED_FEATURES: readonly BranchFeature[] = ["site"];

export interface BranchFeatureInfo {
  id: BranchFeature;
  label: string;
  description: string;
  /** Yalnız bir şubede açık olabilir (sitenin tek karaoke odası var; rezervasyon şube söylemez) */
  single?: boolean;
}

/** Şube ayarları ekranının sırası ve metinleri */
export const BRANCH_FEATURES: readonly BranchFeatureInfo[] = [
  {
    id: "karaoke",
    label: "Karaoke",
    description: "Karaoke odası: rezervasyonlar, oda sayacı, alarm ve personel e-postası. Yalnız bir şubede açık olabilir.",
    single: true,
  },
  { id: "siparis", label: "Uygulama siparişleri", description: "laffogato.net'ten (uygulama ve web) gelen kafe siparişleri, zili ve bildirimi." },
  { id: "garson", label: "Garson çağır", description: "Masadaki QR'dan gelen masa çağrıları, zili ve bildirimi." },
  { id: "yemek_karti", label: "Yemek kartı ve platformlar", description: "Komisyon & hakediş ekranı, uyarıları ve sabah e-postasındaki bölümü." },
];

/**
 * Şubenin Özellikler kartının listesi (KP-43): şubenin tipinde geçerli, formdan değiştirilebilen özellikler. Kafe şubesinde
 * (Tuzla, Marina; tipi okunmamış satır da) bugünkü liste, aynı nesne (BRANCH_FEATURES): perakende kimlikleri görünmez.
 * Perakende şubede tipin kataloğu (src/lib/sube-tipi.ts): kafe kimlikleri görünmez. Ülkesi TR olmayan kafe şubesinde
 * bugünkü liste, katalogda o ülkede olmayan özellik (yemek kartı, Türkiye'ye özel; KP-10) olmadan. İngilizcede aynı liste,
 * adı ve açıklaması çevrilmiş (yalnız gösterim)
 */
export function featureListFor(b: { businessType?: string | null; sector?: string | null; country?: string | null }, dil: Dil = "tr"): readonly BranchFeatureInfo[] {
  if (dil === "en") return featureListFor(b, "tr").map((f) => ({ ...f, label: featureLabel(f.id, "en"), description: OZELLIK_ACIKLAMA_EN[f.id] ?? f.description }));
  if (isTuruOf(b.businessType) === "kafe") {
    const katalog = new Set<string>(subeninKatalogu(b).map((o) => o.id));
    return BRANCH_FEATURES.every((f) => katalog.has(f.id)) ? BRANCH_FEATURES : BRANCH_FEATURES.filter((f) => katalog.has(f.id));
  }
  return subeninKatalogu(b)
    .filter((o) => !o.kilitli)
    .map((o) => ({ id: o.id, label: o.ad.tr, description: o.aciklama }));
}

/**
 * Yeni şubenin özellikleri (sütunun varsayılanı, migration 0102; sahibin sözü 29 Kasım 2026): yalnız yemek kartı. Site ve
 * uygulama yalnız L'Affogato'nun iki şubesinde: yeni şube uygulama siparişi (`siparis`), masa çağrısı (`garson`) ve site
 * bağı (`site`) olmadan doğar; karaoke tek şubede olabileceği için kendiliğinden gelmez
 */
export const NEW_BRANCH_FEATURES: readonly BranchFeature[] = ["yemek_karti"];
/**
 * Özelliği okunmamış satırın (eski okuyucu, test verisi) özellikleri: 0102'den önceki varsayılan (uygulama siparişi, garson
 * çağır, yemek kartı). Site bağı yok: okunmamış satıra site anahtarı gitmez (varsayılan kapalı)
 */
export const UNREAD_BRANCH_FEATURES: readonly BranchFeature[] = ["siparis", "garson", "yemek_karti"];
/** Varsayılan şubenin (Tuzla) okunmamış satırdaki özellikleri: karaoke eklenir */
export const DEFAULT_BRANCH_FEATURES: readonly BranchFeature[] = ["karaoke", ...UNREAD_BRANCH_FEATURES];

/** Özelliği kapalı şubede ekran ve eylemin metni */
export const FEATURE_ELSEWHERE = "Bu şubede kullanılmıyor";

export function isBranchFeature(raw: unknown): raw is BranchFeature {
  return typeof raw === "string" && (BRANCH_FEATURE_IDS as readonly string[]).includes(raw);
}

/** Kafe özelliklerinin İngilizce adı (Siparişler'in ve menünün sözcükleri): kapalı özelliğin reddinde ve Özellikler kartında */
const KAFE_OZELLIGI_EN = { karaoke: "Karaoke", siparis: "App orders", garson: "Table calls", yemek_karti: "Meal cards and delivery platforms" } as const;

export function featureLabel(id: BranchFeature, dil: Dil = "tr"): string {
  if (dil === "en" && id in KAFE_OZELLIGI_EN) return KAFE_OZELLIGI_EN[id as keyof typeof KAFE_OZELLIGI_EN];
  // Kafe kimlikleri bugünkü adıyla (site listede yok: kimliği); perakende kimlikleri kataloğun Türkçe adıyla
  const kafe = BRANCH_FEATURES.find((f) => f.id === id);
  if (kafe) return kafe.label;
  return (PERAKENDE_OZELLIK_IDS as readonly string[]).includes(id) ? (ozellikBilgisi(id)?.ad[dil] ?? id) : id;
}

/** Kayıttaki dizi: tanınmayan değer atılır, sıra ekranın sırası, tekrar yok */
export function parseFeatures(raw: unknown): BranchFeature[] {
  if (!Array.isArray(raw)) return [];
  return BRANCH_FEATURE_IDS.filter((id) => raw.includes(id));
}

export type FeatureBranch = Pick<BranchRow, "id" | "kind" | "active"> & {
  features?: readonly string[] | null;
  /** Şubenin tipi (src/lib/sube-tipi.ts); okunmamışsa kafe ve TR (bugünkü şubeler) */
  businessType?: string | null;
  sector?: string | null;
  country?: string | null;
  /** Şubenin para birimi (ISO 4217); okunmamışsa ana para birimi (Türk lirası) */
  currency?: string | null;
};

/**
 * Şubenin açık özellikleri. Online kanalın özelliği yoktur. Özelliği okunmamış satır (eski okuyucu, test verisi) 0102'den
 * önceki varsayılanı alır, site bağı hariç: varsayılan şubede karaoke dahil, öbür şubede karaokesiz (UNREAD_BRANCH_FEATURES)
 */
export function branchFeatures(b: FeatureBranch): BranchFeature[] {
  if (b.kind !== "fiziksel") return [];
  if (b.features == null) return [...(b.id === DEFAULT_BRANCH_ID ? DEFAULT_BRANCH_FEATURES : UNREAD_BRANCH_FEATURES)];
  return parseFeatures(b.features);
}

export function hasFeature(b: FeatureBranch, feature: BranchFeature): boolean {
  return branchFeatures(b).includes(feature);
}

/**
 * Şubenin Kasa raporunda mobil para (M-Pesa) alanı var mı (docs/KASA-RAPORU.md › Mobil para): `mobilpara` açık ve
 * şubenin tipinin kataloğunda (yalnız Kenya'nın ev ve yaşam şubesi). Türkiye şubesinde veride kalmış seçim sayılmaz
 * (kasaya giden profil gibi, src/lib/asilpos/profil.ts)
 */
export function mobilParaAcik(b: FeatureBranch): boolean {
  return hasFeature(b, "mobilpara") && subeninKatalogu(b).some((o) => o.id === "mobilpara");
}

/**
 * Şubenin kasasına site (laffogato.net ve mobil uygulama) adresi ve anahtarı gider mi: şubede `site` açık mı (yalnız
 * göçle; Tuzla ve Marina). Kurulum, kasa açılışı ve bağlantı yanıtı buna bakar (src/lib/asilpos/kurulum.ts)
 */
export function siteBagli(b: FeatureBranch): boolean {
  return hasFeature(b, "site");
}

/** Sitenin menüsünün geçtiği şubeler (Tükendi'nin kapattığı): etkin, fiziksel ve siteye bağlı */
export function siteSubeleri<T extends FeatureBranch & { active: boolean }>(branches: readonly T[]): T[] {
  return branches.filter((b) => b.active && b.kind === "fiziksel" && siteBagli(b));
}

/**
 * Ş-E9 panel payı (DS-1; docs/planlar/disariya-satis.md §0, §5): seçili kapsamda site (laffogato.net, uygulama, web)
 * öğeleri görünür mü. Tek fiziksel şube seçiliyse yalnız o şube siteye bağlıysa (siteBagli); "Tümü"de, online kanalda ve
 * kütükte olmayan kapsamda bugünkü gibi görünür. Sitesiz şube seçiliyken Ürünler › Site menüsü, site kartı, "Müşteri
 * menüsünde de göster", Tükenenler ve site sözü geçen bildirim cümleleri gizlenir. Tuzla ve Marina (siteli) seçiliyken
 * hiçbir şey değişmez
 */
export function siteScopeVisible(scope: BranchScope, branches: readonly FeatureBranch[]): boolean {
  if (tumuMu(scope)) return true;
  const b = branches.find((x) => x.id === scope);
  if (!b || b.kind !== "fiziksel") return true;
  return siteBagli(b);
}

/**
 * Siparişler'in gerçekten çalıştığı şubeler (DS-1): `siparis` ya da `garson` açık ve siteye bağlı etkin şubeler, tekil,
 * kütüğün sırasıyla. Siparişler ve masa çağrıları siteden gelir: sitesiz şubede özellik açılmış olsa da çalışmaz, "bu
 * şubede kullanılmıyor" ekranı onu "açık olduğu şubeler" arasında saymaz
 */
export function siparisSubeleri<T extends FeatureBranch>(branches: readonly T[]): T[] {
  return branches.filter((b) => b.active && siteBagli(b) && (hasFeature(b, "siparis") || hasFeature(b, "garson")));
}

/** Özelliğin açık olduğu etkin şubeler (kütüğün sırasıyla) */
export function featureBranches<T extends FeatureBranch>(branches: readonly T[], feature: BranchFeature): T[] {
  return branches.filter((b) => b.active && hasFeature(b, feature));
}

/**
 * Karaoke odasının şubesi: karaokesi açık ilk etkin şube; hiçbir şubede açık değilse null (karaoke hiçbir yerde
 * gösterilmez, bildirimi gitmez). Personel e-postasının vardiyası, kapalı günün izi ve isteğin şubesi buna göre
 */
export function karaokeBranchOf(branches: readonly FeatureBranch[]): string | null {
  return featureBranches(branches, "karaoke")[0]?.id ?? null;
}

/**
 * Online kanal seçiliyken "Tümü" gibi davranan özellikler: sitenin siparişi ve masa çağrısı siteden gelir; kanal
 * görünümünde susarsa siparişin zili ve alarmı kesilirdi (inceleme bulgusu, 25 Kasım 2026). Karaoke ve yemek kartı
 * kanalda yok
 */
const CHANNEL_FEATURES: readonly BranchFeature[] = ["siparis", "garson"];

/**
 * Seçili kapsamda özellik var mı: tek şube seçiliyse o şubede açık mı; "Tümü"de herhangi bir etkin şubede açık mı.
 * Online kanal seçiliyken kanalın kasası, karaokesi ve yemek kartı yok; site siparişi ve masa çağrısı "Tümü"deki gibi
 * (herhangi bir şubede açıksa; CHANNEL_FEATURES)
 */
export function featureInScope(feature: BranchFeature, scope: BranchScope, branches: readonly FeatureBranch[]): boolean {
  if (tumuMu(scope)) return featureBranches(branches, feature).length > 0;
  const b = branches.find((x) => x.id === scope);
  if (b && b.kind !== "fiziksel") return CHANNEL_FEATURES.includes(feature) && featureBranches(branches, feature).length > 0;
  return Boolean(b?.active && hasFeature(b, feature));
}

/**
 * Şubelerle sınırlı yöneticinin "Tümü"sünde ve online kanalında (docs/ROLLER.md) ekranların koşulunu veren şubeler: kendi açık
 * fiziksel şubeleri. Bütün şubeleri gören hesabın "Tümü"sünde kafe hep vardır; onun kümesinde olmayabilir (yalnız mağazalar,
 * yalnız online kanal) ve kafe ekranları kafenin ortak kataloğunu gösterirdi. Sınırlı değilse ya da tek fiziksel şube
 * seçiliyse null (koşul bugünkü gibi)
 */
function kumeninSubeleri(scope: BranchScope, branches: readonly FeatureBranch[], sinirli: boolean): FeatureBranch[] | null {
  if (!sinirli) return null;
  if (!tumuMu(scope) && branches.find((b) => b.id === scope)?.kind !== "online") return null;
  return branches.filter((b) => b.active && b.kind === "fiziksel" && (!isKume(scope) || kapsamIcerir(scope, b.id)));
}

/** Kafesi olmayan kümenin tipi: kafe ekranları kapalı; fiziksel şubesi yoksa (yalnız online kanal) ülke Türkiye */
const KAFESIZ_KUME: SubeTipi = { businessType: "perakende", sector: null, country: null };

/**
 * Seçili kapsamın şube tipi (KP-10; ekranların tip koşulu, src/lib/sube-tipi.ts TIPLI_EKRANLAR): yalnız TEK fiziksel şube
 * seçiliyken o şubenin iş türü, sektörü ve ülkesi. "Tümü"de, online kanalda ve kütükte olmayan kapsamda null: ekranlar
 * tipe göre süzülmez (bugünkü gibi). `sinirli`: kişi şubelerle sınırlı yönetici (sunucuda küme belirteci bunu zaten söyler;
 * online kanalda ve istemcide çağıran verir): kümesinde kafe yoksa kafe ekranları "Tümü"de de kapalı
 */
export function kapsamSubeTipi(scope: BranchScope, branches: readonly FeatureBranch[], sinirli = isKume(scope)): SubeTipi | null {
  const kume = kumeninSubeleri(scope, branches, sinirli);
  if (kume) {
    if (kume.some((b) => isTuruOf(b.businessType) === "kafe")) return null;
    const ilk = kume[0];
    return ilk ? { businessType: ilk.businessType ?? null, sector: ilk.sector ?? null, country: ilk.country ?? null } : KAFESIZ_KUME;
  }
  if (tumuMu(scope)) return null;
  const b = branches.find((x) => x.id === scope);
  if (!b || b.kind !== "fiziksel") return null;
  return { businessType: b.businessType ?? null, sector: b.sector ?? null, country: b.country ?? null };
}

/**
 * Ekrandaki açıklama ve örneklerin sözü (docs/DIL.md › Mağazanın sözü): seçili şube kafeyse "kafe" (bugünkü metin, bayt
 * bayt), perakendeyse "magaza" (kafeye özgü söz yok), "Tümü"de kişinin gördüğü açık şubeler arasında perakende de varsa
 * "karma": örnekler ikisine de uyan sözle yazılır, sayfadaki kafe kayıtlarını adıyla anan açıklama olduğu gibi kalır.
 * Dile değil şubenin iş türüne bakar; `branches` kişinin gördüğü kütük
 */
export type IsYeri = "kafe" | "magaza" | "karma";

export function kapsaminIsYeri(scope: BranchScope, branches: readonly FeatureBranch[], sinirli = isKume(scope)): IsYeri {
  const tip = kapsamSubeTipi(scope, branches, sinirli);
  if (tip) return isTuruOf(tip.businessType) === "kafe" ? "kafe" : "magaza";
  const magazaVar = tumuMu(scope) && branches.some((b) => b.active && b.kind === "fiziksel" && isTuruOf(b.businessType) !== "kafe" && (!isKume(scope) || kapsamIcerir(scope, b.id)));
  return magazaVar ? "karma" : "kafe";
}

/**
 * Seçili kapsamın para birimi (P3; ekranların para birimi boyutu, src/lib/ekran-para.ts): yalnız TEK fiziksel şube
 * seçiliyken o şubenin para birimi. "Tümü"de, online kanalda ve kütükte olmayan kapsamda null: ekranlar para birimine göre
 * süzülmez. Tipten (kapsamSubeTipi) ayrı tutulur: tip ekranın iş türüne ve ülkeye uyup uymadığını, para birimi tutarının
 * şubenin parasıyla gösterilip gösterilemediğini söyler; veri süzgeçleri (sayım hatırlatması, hakediş) yalnız tipe bakar.
 * `sinirli`: kapsamSubeTipi'ndeki gibi; kümenin bütün fiziksel şubeleri yabancı para birimindeyse onların para birimi
 */
export function kapsamParaBirimi(scope: BranchScope, branches: readonly FeatureBranch[], sinirli = isKume(scope)): string | null {
  const kume = kumeninSubeleri(scope, branches, sinirli);
  if (kume) return kume.every((b) => !anaParaSubesi({ currency: b.currency ?? undefined })) ? (kume[0]?.currency ?? null) : null;
  if (tumuMu(scope)) return null;
  const b = branches.find((x) => x.id === scope);
  if (!b || b.kind !== "fiziksel") return null;
  return b.currency ?? null;
}

/**
 * Özelliğin kitlesi (bildirim ve e-posta): yönetici, şubesiz personel (bütün şubelerde çalışır) ve özelliğin açık
 * olduğu şubenin personeli. Şubesi pasif ya da kütükte olmayan personel şubesiz sayılır (seçicinin kilidi gibi). Özellik
 * hiçbir şubede açık değilse kimse
 */
export function featureAudience<U extends KitleKisisi>(
  users: readonly U[],
  branches: readonly FeatureBranch[],
  feature: BranchFeature,
): U[] {
  const on = new Set(featureBranches(branches, feature).map((b) => b.id));
  if (!on.size) return [];
  const active = new Set(branches.filter((b) => b.active).map((b) => b.id));
  // Muhasebecinin şubesi yok ama sahada değil: özelliğin bildirimleri ona gitmez (docs/ROLLER.md)
  // yönetici-kapsamı: sube sınırlı yönetici yalnız özelliğin açık olduğu şubelerden biri onunsa; şubesiz kol personelin
  return users.filter((u) => u.role !== "accountant" && (u.role === "admin" ? kitleYoneticisi(u, [...on]) : u.branchId === null || !active.has(u.branchId) || on.has(u.branchId)));
}

/**
 * Fiziksel şubede kapalı özelliklerin adları (Şubeler listesinin ve Ayarlar'ın çipi: "Garson çağır, Yemek kartı ve
 * platformlar"). Tek şubelik özellik (karaoke) sayılmaz: bir şubede açık, öbürlerinde kapalı olması olağan
 */
export function offFeatureLabels(b: FeatureBranch, dil: Dil = "tr"): string[] {
  if (b.kind !== "fiziksel") return [];
  return featureListFor(b, dil).filter((f) => !f.single && !hasFeature(b, f.id)).map((f) => f.label);
}

/** Kapalı özelliğin eylem metni ("Garson çağır bu şubede kullanılmıyor") */
export function featureOffText(feature: BranchFeature, dil: Dil = "tr"): string {
  return kararHata(dil).ozellikKapali(featureLabel(feature, dil));
}

/**
 * Personelin özelliğin eylemini (sipariş aşaması, masa çağrısında "Gördüm") çağırıp çağıramayacağı; sorun yoksa null.
 * Ekran zaten gizler, eylem kimliği istemci paketinde olduğu için uç da sorar. Yönetici serbest; özellik hiçbir şubede
 * açık değilse personel reddedilir; şubesine kilitli personel (`lock`, etkin şubesi) yalnız kendi şubesinde açıksa
 */
export function staffFeatureError(
  me: { role: string },
  lock: string | null,
  branches: readonly FeatureBranch[],
  feature: BranchFeature,
): string | null {
  // yönetici-kapsamı: sube düzey; sınırlı yönetici assertStaffFeature'da
  if (me.role === "admin") return null;
  const on = featureBranches(branches, feature);
  if (!on.length || (lock !== null && !on.some((b) => b.id === lock))) return featureOffText(feature);
  return null;
}

/**
 * Özelliği açıp kapatmanın kuralı; sorun yoksa null. Online kanalın özelliği olmaz; tek şubelik özellik (karaoke) başka
 * bir etkin şubede açıksa açılamaz (önce oradan kapatılır: sitenin tek odası iki şubede görünmesin). Metin Türkçe atılır,
 * eylem isteğin diline çevirir (ozellikRet kayıtlı)
 */
export function featureChangeError(
  branch: FeatureBranch & { name: string },
  feature: BranchFeature,
  on: boolean,
  others: readonly (FeatureBranch & { name: string })[],
): string | null {
  if (branch.kind !== "fiziksel") return ozellikRet.tr.onlineKanal;
  if (LOCKED_FEATURES.includes(feature)) return ozellikRet.tr.kilitli;
  // Şubenin tipinde olmayan özellik (kafede perakende kimliği, perakendede kafe kimliği) açılamaz ve kapatılamaz (KP-43)
  if (!featureListFor(branch).some((f) => f.id === feature)) return ozellikRet.tr.tipteYok;
  if (!on) return null;
  const info = BRANCH_FEATURES.find((f) => f.id === feature);
  if (info?.single) {
    const holder = others.find((b) => b.id !== branch.id && b.active && hasFeature(b, feature));
    if (holder) return ozellikRet.tr.subede(info.label, holder.name);
  }
  return null;
}

/** Özelliği açılmış ya da kapatılmış dizi (sıra ekranın sırası) */
export function withFeature(current: readonly string[] | null | undefined, feature: BranchFeature, on: boolean): BranchFeature[] {
  const set = new Set(parseFeatures(current ?? []));
  if (on) set.add(feature);
  else set.delete(feature);
  return BRANCH_FEATURE_IDS.filter((id) => set.has(id));
}
