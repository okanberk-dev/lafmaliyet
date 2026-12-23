/**
 * Şubeler ve kanallar (docs/SUBE.md): kafenin fiziksel şubeleri (Tuzla, Marina) ile laffogato.net'in online kanalı
 * TEK listede durur. Ciro, kasa ve giderler bu kimliğe göre ayrılır; menü, reçete ve hammadde ortaktır (sahibin
 * kararı, 4 Kasım 2026) — yalnız satış fiyatı ile "Satışta / Tükendi" şubeye göre değişebilir (dalga 2).
 *
 * Saf: veritabanına ve Next'e bağlı değil, kurallar burada ve `tests/subeler.test.ts` doğrudan çalıştırır.
 */

import { z } from "zod";

import { ANA_PARA_BIRIMI, type IsTuru, type Sahiplik, type SubeDili } from "./sube-tipi";

import type { Dil } from "@/lib/dil";
import { hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { subeMetin } from "./sube-metin";

/** Panelin varsayılan şubesi; şubesiz geçmiş veri bununla işaretlendi (migration 0054) */
export const DEFAULT_BRANCH_ID = "tuzla";
/** laffogato.net: fiziksel şube değil, kendi cirosu olan ayrı satış kanalı */
export const ONLINE_BRANCH_ID = "online";
/** Silinemeyen, pasife alınamayan kayıtlar: panel bunlar olmadan ciroyu bölemez */
export const FIXED_BRANCH_IDS: readonly string[] = [DEFAULT_BRANCH_ID, ONLINE_BRANCH_ID];
/**
 * Karaokenin şubesi dışındaki şubeye kilitli personelin karaoke ekranı ve eylemleri. Karaokenin şubesi sabit değil, şube
 * özelliğinden okunur (`branches.features`, src/lib/branch-features.ts › karaokeBranchOf; sahibin varsayılanı Tuzla)
 */
export const KARAOKE_ELSEWHERE = "Karaoke bu şubede kullanılmıyor";

/** E-posta adresinin en uzun hâli (şubenin ve franchise sahibinin e-postası) */
export const EPOSTA_MAX = 200;

/**
 * E-posta adresi geçerli mi: şubenin ve franchise sahibinin e-postası için TEK doğrulayıcı. Sunucunun şeması
 * (src/server/actions/branches.ts) ve formlar (sihirbaz, Hızlı ekle, "Bilgisayara kur") bunu kullanır; sunucu gibi kırpar
 * ve küçük harfe çevirir, biçimi Zod'un `z.email()`'iyle denetler. Boş adres geçersizdir (boş bırakılabilen alanda
 * çağıran önce boşluğa bakar)
 */
export function epostaGecerli(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v.length > 0 && v.length <= EPOSTA_MAX && z.email().safeParse(v).success;
}

export const BRANCH_ID_MAX = 24;
export const BRANCH_NAME_MAX = 60;
/** Kimlik adreste ve çerezde geçer: harfle başlar, küçük harf / rakam / tire */
export const BRANCH_ID_PATTERN = /^[a-z][a-z0-9-]{1,23}$/;

export type BranchKind = (typeof BRANCH_KINDS)[number];
export const BRANCH_KINDS = ["fiziksel", "online"] as const;
export const BRANCH_KIND_LABEL: Record<BranchKind, string> = { fiziksel: "Şube", online: "Online kanal" };

/** Gün sonu hangi sistemden gelir (docs/SUBE.md › Kasa kaynağı) */
export type BranchPosSource = (typeof BRANCH_POS_SOURCES)[number];
export const BRANCH_POS_SOURCES = ["modpos", "asilpos", "yok"] as const;
export const BRANCH_POS_SOURCE_LABEL: Record<BranchPosSource, string> = {
  modpos: "Eski kasa (Gafdigi)",
  asilpos: "AsilPOS",
  yok: "Kasa yok",
};

export interface BranchRow {
  id: string;
  name: string;
  kind: BranchKind;
  posSource: BranchPosSource;
  active: boolean;
  /** Açılış günü (YYYY-MM-DD); boşsa "başından beri" */
  openedOn: string | null;
  sortOrder: number;
  /**
   * Banka POS komisyon oranı (0,02 = %2; branches.pos_rate, varsayılan %2): banka POS komisyonu şube şube bu oranla
   * (engine.ts posCommission). Tohum ve eski okuyucular vermez (veritabanının varsayılanı)
   */
  posRate?: number;
  /**
   * Şubenin açık özellikleri (branches.features: karaoke, uygulama siparişi, garson çağır, yemek kartı; şube kapsamı B6,
   * src/lib/branch-features.ts). Okunmamışsa (eski okuyucu, test verisi) bugünkü davranış: `branchFeatures`
   */
  features?: string[];
  /**
   * Şube profili (KP-2; src/lib/sube-tipi.ts, branches sütunları): ülke, para birimi, iş türü, perakendenin sektörü,
   * varsayılan dil ve sahiplik. Okunmamışsa (eski okuyucu, test verisi, tohum) varsayılan: TR, TRY, kafe, tr, kendi
   */
  country?: string;
  currency?: string;
  businessType?: IsTuru;
  sector?: string | null;
  locale?: SubeDili;
  ownership?: Sahiplik;
  /** Franchise sahibinin adı ve e-postası: yalnız getBranch okur (listBranches istemciye gider, okumaz) */
  ownerName?: string | null;
  ownerEmail?: string | null;
  /**
   * Kasaya giden profilin son değiştiği an (src/lib/asilpos/profil.ts): yalnız getBranch ve kasanın yanıtlarını kuran
   * sorgular okur (listBranches okumaz). Doluysa varsayılana dönmüş şube de profili açık gönderir
   */
  profileChangedAt?: Date | null;
  /**
   * Silinenler'e taşındığı an (branches.deleted_at; src/lib/sube-silme.ts): yalnız silinen şubede var. Silinen şube hep
   * kapalıdır; kütükte durur (adı eski kayıtlarda okunur, para birimi "Tümü"nün süzgecine girer) ama hiçbir listede,
   * seçicide ve kasada görünmez (`silinmemisler`). Silinen yokken kütüğün satırları bugünküyle aynı (alan yok)
   */
  deletedAt?: Date | null;
}

/** İlk kurulumda ve boş veritabanında yazılan kayıtlar (idempotent; scripts/seed.ts) */
export const DEFAULT_BRANCHES: readonly Omit<BranchRow, "active">[] = [
  // Özellikler sahibin varsayılanı (src/lib/branch-features.ts): karaoke Tuzla'da, sipariş, garson ve yemek kartı iki
  // şubede; site bağı (laffogato.net ve mobil uygulama) yalnız bu iki şubede (migration 0102)
  { id: DEFAULT_BRANCH_ID, name: "Tuzla", kind: "fiziksel", posSource: "modpos", openedOn: null, sortOrder: 1, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"] },
  // Marina'nın kasası AsilPOS (sahibin kararı, 27 Kasım 2026: Marina'da ModPOS tamamen bitti; göç 0099 canlıdakini çevirir)
  { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 2, features: ["siparis", "garson", "yemek_karti", "site"] },
  { id: ONLINE_BRANCH_ID, name: "laffogato.net", kind: "online", posSource: "yok", openedOn: null, sortOrder: 3, features: [] },
];
/** Tohumun bir kez çalıştığının işareti (integration_state) */
export const BRANCH_SEED_KEY = "branches_seeded";

/** Şube süzgecinin "Tümü" değeri: işletme geneli */
export const ALL_BRANCHES = "hepsi";
/** Seçili şube: tek bir şubenin kimliği ya da "hepsi" */
export type BranchScope = string;

// ---------------------------------------------------------------- Küme belirteci (şubelerle sınırlı yönetici)

/**
 * Kapsamlı yöneticinin "Tümü"sünün öneki (docs/ROLLER.md › Şubelerle sınırlı yönetici; kurallar src/lib/yonetici-kapsami.ts):
 * yalnız sunucuda kurulur, istemciden gelen değer olarak hiç kabul edilmez. Şube kimliğinin kuralına (`BRANCH_ID_PATTERN`)
 * uymaz: dönüştürülmemiş bir `eq(sütun, kapsam)` boş döner (kapalı kalır, sızdırmaz)
 */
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
  // yönetici-kapsamı: muaf kuralın kendisi
  return scope === ALL_BRANCHES || isKume(scope);
}

/**
 * Satırın şubesi kapsamda mı: "hepsi"de her satır; kümede yalnız kümenin şubeleri, şubesiz satır yalnız ortak kümede; tek
 * şubede yalnız o şube. Şube listesini süzerken de bu (kütük süzülmüş olmasa da küme dışındaki şube listeye girmez)
 */
export function kapsamIcerir(scope: BranchScope, branchId: string | null | undefined): boolean {
  // yönetici-kapsamı: muaf kuralın kendisi
  if (scope === ALL_BRANCHES) return true;
  // yönetici-kapsamı: isletme şubesiz satır yalnız ortak kümede
  if (isKume(scope)) return branchId == null ? kumeOrtak(scope) : kumeIdleri(scope).includes(branchId);
  return branchId === scope;
}

/** İstemciye giden seçim (seçici, zil, ses): küme "hepsi"dir, belirteç istemciye verilmez */
export function istemciSecimi(scope: BranchScope): BranchScope {
  return isKume(scope) ? ALL_BRANCHES : scope;
}
/** Seçimi taşıyan çerez ve sorgu parametresi */
export const BRANCH_COOKIE = "laf_sube";
export const BRANCH_PARAM = "sube";

/** Kimliğin kuralı; sorun yoksa null (yeni şube formu ve eylem aynı metni verir) */
export function branchIdError(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return "Şube kimliği gerekli";
  const id = raw.trim();
  if (id.length > BRANCH_ID_MAX) return `Şube kimliği en çok ${BRANCH_ID_MAX} karakter olabilir`;
  if (!BRANCH_ID_PATTERN.test(id)) return "Şube kimliği harfle başlamalı; yalnız küçük harf, rakam ve tire içerebilir";
  // yönetici-kapsamı: muaf yeni şubenin kimliği (yalnız asıl yönetici açar)
  if (id === ALL_BRANCHES) return "Bu kimlik ayrılmış; başka bir kimlik seçin";
  return null;
}

/** Addan kimlik önerir: "Laffogato Marina" -> "laffogato-marina" */
export function suggestBranchId(name: string): string {
  const harita: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u" };
  const temiz = [...name.toLocaleLowerCase("tr-TR")].map((h) => harita[h] ?? h).join("");
  return temiz
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^([^a-z])/, "s$1")
    .slice(0, BRANCH_ID_MAX);
}

/**
 * Şubenin varsayılan banka POS komisyon oranı (branches.pos_rate; sahibin kararı, 23 Kasım 2026: iki şube %2). Yönetici
 * Şubeler'den değiştirir; banka POS komisyonu şube şube kart × oran (src/lib/calc/engine.ts posCommission)
 */
export const DEFAULT_POS_RATE = 0.02;
/** Oranın üst sınırı (%10): bankaların POS oranı bunun çok altında, yazım hatası (2 yerine 20) kaydedilmesin */
export const POS_RATE_MAX = 0.1;

/** POS oranı geçerli mi (0 ile %10 arası, 0 dahil: komisyonsuz anlaşma); geçersizse nedeni */
export function posRateError(rate: number): string | null {
  if (!Number.isFinite(rate) || rate < 0) return "POS oranını yüzde olarak yazın (ör. 2)";
  if (rate > POS_RATE_MAX) return `POS oranı en çok %${POS_RATE_MAX * 100} olabilir`;
  return null;
}

/**
 * Yeniden seçilebilen kasa kaynakları: ModPOS'la canlı bağlantı 29 Kasım 2026'da kaldırıldı (docs/planlar/modpos-kaldirma.md).
 * Kayıtlı `modpos` değeri okunur ve gösterilir, yeni şubede ya da değişiklikte seçilemez
 */
export const SELECTABLE_POS_SOURCES: readonly BranchPosSource[] = ["asilpos", "yok"];

/** Kasa programı seçicisinin seçenekleri: seçilebilenler ve (kayıtlıysa) şubenin bugünkü eski değeri */
export function posSourceOptions(current?: BranchPosSource | null): BranchPosSource[] {
  return current && !SELECTABLE_POS_SOURCES.includes(current) ? [current, ...SELECTABLE_POS_SOURCES] : [...SELECTABLE_POS_SOURCES];
}

/**
 * Tip ile kasa kaynağı birbirine uymalı: online kanalın kasası olmaz, fiziksel şube kasasız kalmaz. ModPOS yalnız
 * şubenin zaten kayıtlı değeriyse kalır (`current`), yeniden seçilemez
 */
export function branchSourceError(kind: BranchKind, posSource: BranchPosSource, current?: BranchPosSource | null): string | null {
  if (kind === "online" && posSource !== "yok") return "Online kanalın kasası olmaz; kasa kaynağını “Kasa yok” seçin";
  if (kind === "fiziksel" && posSource === "yok") return "Şubenin kasa kaynağını seçin (AsilPOS)";
  if (posSource === "modpos" && current !== "modpos") return "Eski kasa artık seçilemez: şubenin kasa programı AsilPOS";
  return null;
}

/**
 * Var olan bir kaydın değiştirilmesi serbest mi (docs/SUBE.md › Kurallar): kimlik veriye yazılıdır, değişmez;
 * Tuzla ve laffogato.net silinemez, pasife alınamaz ve tipi değişmez; son etkin fiziksel şube kapatılamaz.
 */
export function branchChangeError(
  current: BranchRow,
  next: { kind: BranchKind; posSource: BranchPosSource; active: boolean },
  others: readonly BranchRow[],
): string | null {
  const sabit = FIXED_BRANCH_IDS.includes(current.id);
  if (sabit && next.kind !== current.kind) return `${current.name} kaydının türü değiştirilemez`;
  if (sabit && !next.active) return `${current.name} kapatılamaz: panelin ciroyu bölmesi buna bağlı`;
  const uyumsuz = branchSourceError(next.kind, next.posSource, current.posSource);
  if (uyumsuz) return uyumsuz;
  if (!next.active && current.active && next.kind === "fiziksel") {
    const kalan = others.filter((b) => b.kind === "fiziksel" && b.active);
    if (!kalan.length) return "En az bir şube açık kalmalı";
  }
  return null;
}

/** Şubenin e-postası başka bir hesapta (createBranch, sendBranchInstall) */
export const BRANCH_EMAIL_TAKEN = "Bu e-posta başka bir hesapta kayıtlı; şube için ayrı bir adres yazın";

/**
 * Şubenin e-postası var olan bir hesapta mı (kurulum o hesabı şubenin panel hesabı sayar, AsilPOS kurulum bağlantısı
 * oraya gider; docs/ASILPOS.md › Şube kurulumu). Beyaz liste: yalnız personel hesabı kabul edilir, o da şubesizse ya da
 * bu şubedeyse. Yönetici, müdür, kaldırılan rol ve tanınmayan rol hep reddedilir (varsayılan kapalı)
 */
export function branchEmailTaken(dup: { role: string; branchId: string | null } | null | undefined, branchId: string): boolean {
  return !!dup && (dup.role !== "staff" || (dup.branchId !== null && dup.branchId !== branchId));
}

/** Silinebilir mi: sabit kayıtlar ve üzerinde verisi olan şube silinmez (veri sayısı çağırandan gelir) */
export function branchDeleteError(branch: BranchRow, usageCount: number): string | null {
  if (FIXED_BRANCH_IDS.includes(branch.id)) return `${branch.name} silinemez`;
  if (usageCount > 0) return `${branch.name} silinemez: bu şubeye yazılmış ${usageCount} kayıt var. Önce kapatın`;
  return null;
}

/** Listeyi ekranda ve seçicide görünen sıraya koyar (sıra, sonra ad) */
export function sortBranches<T extends { sortOrder: number; name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "tr"));
}

/**
 * Kasası olan şubeler: etkin fiziksel şubeler, ekrandaki sırayla (online kanalın kasası olmaz). "Tümü"de birden çoksa
 * kasa raporu okuyan ekranlar (Bugün, zil, Claude) her kasayı ayrı gösterir: aynı güne iki rapor düşer
 */
export function tillBranches<T extends Pick<BranchRow, "kind" | "active" | "sortOrder" | "name">>(rows: readonly T[]): T[] {
  return sortBranches(rows.filter((b) => b.kind === "fiziksel" && b.active));
}

// ---------------------------------------------------------------- "Tümü" ve para birimi (P4; docs/SUBE.md › Tümü)

/**
 * Şube panelin ana para biriminde mi (`ANA_PARA_BIRIMI`, Türk lirası). Para birimi okunmamış satır (eski okuyucu, tohum,
 * online kanal) ana para birimi sayılır (src/lib/ekran-para.ts anaParaBiriminde ile aynı kural)
 */
export function anaParaSubesi(b: Pick<BranchRow, "currency">): boolean {
  return !b.currency || b.currency === ANA_PARA_BIRIMI;
}

/**
 * Para birimi ana para birimi olmayan şubelerin kimlikleri (pasifler dahil, ekrandaki sırayla). "Tümü"nün para okuması
 * bunları dışarıda bırakır (src/server/branch-scope.ts paraBranchWhere): şilin lira diye toplanmaz. Kenya şubesi açılana
 * dek boş (KES şubesi P9'dan beri açılabilir: SUBE_ACILABILIR_PARA_BIRIMLERI); boşken hiçbir sorguya koşul eklenmez
 */
export function yabanciParaSubeIdleri(rows: readonly Pick<BranchRow, "id" | "currency" | "sortOrder" | "name">[]): string[] {
  return sortBranches(rows.filter((b) => !anaParaSubesi(b))).map((b) => b.id);
}

/** Şube Silinenler'de mi (src/lib/sube-silme.ts) */
export function silinmis(b: Pick<BranchRow, "deletedAt">): boolean {
  return b.deletedAt != null;
}

/**
 * Silinenler'de olmayan şubeler: kapalı şubeyi de gösteren her liste, kart ve "seçili kalsın" seçicisi bununla süzer
 * (silinen şube hep kapalı olduğu için yalnız açıkları gösteren yerler zaten göstermez). Silinen yokken listenin kendisi
 */
export function silinmemisler<T extends Pick<BranchRow, "deletedAt">>(rows: readonly T[]): T[] {
  return rows.filter((b) => !silinmis(b));
}

/**
 * "Seçili kalsın" seçicilerinin (kişinin, ödemenin, kontrol listesinin bugünkü şubesi kapalıysa o da seçenekte kalır) adı:
 * Silinenler'deki şube "Ad (Silinenler'de)" diye belli olur; öbürleri adıyla. Silinen şube yalnız ona bağlı kalmış kaydın
 * bugünkü değeri olarak görünür, başka kayıt için seçenek değildir (seçenek listesi bunu kayıtla süzer)
 */
export function silinenAdi(b: Pick<BranchRow, "name" | "deletedAt">): string {
  return silinmis(b) ? `${b.name} (Silinenler'de)` : b.name;
}

/** Seçenek listesi: `silinen` işaretli satır (Silinenler'deki şube) yalnız kaydın bugünkü değeriyse kalır; işaretli satır yoksa listenin kendisi */
export function seciliKalanlar<T extends { id: string; silinen?: true }>(secenekler: readonly T[], bugunku: string | null): readonly T[] {
  return secenekler.some((b) => b.silinen) ? secenekler.filter((b) => !b.silinen || b.id === bugunku) : secenekler;
}

/**
 * "Tümü"nün para okumasının dışarıda bıraktığı şubeler (src/server/branch-scope.ts paraBranchWhere): para birimi ana para
 * birimi olmayanlar (`yabanciParaSubeIdleri`) ∪ Silinenler'dekiler, ekrandaki sırayla. İkisi de yokken boş: hiçbir sorguya
 * koşul eklenmez (SQL bugünküyle bayt bayt aynı)
 */
export function tumuDisindakiSubeIdleri(rows: readonly Pick<BranchRow, "id" | "currency" | "sortOrder" | "name" | "deletedAt">[]): string[] {
  return sortBranches(rows.filter((b) => !anaParaSubesi(b) || silinmis(b))).map((b) => b.id);
}

/** Seçim yabancı para birimli tek bir şube mi ("Tümü" ve bilinmeyen kimlik değil) */
export function yabanciParaKapsami(scope: BranchScope, rows: readonly Pick<BranchRow, "id" | "currency">[]): boolean {
  if (tumuMu(scope)) return false;
  const b = rows.find((x) => x.id === scope);
  return !!b && !anaParaSubesi(b);
}

/**
 * Şube listesi üstünden toplayan her yerin şubeleri (P4): kasası olan şubeler (`tillBranches`) ∩ ana para birimi. "Tümü"
 * toplamı, şube karşılaştırması, kıyas, Bugün'ün kasaları, zilin şube satırları, işçilik, kayıp önleme ve sayım bunlarla
 * kurulur; yabancı para birimli şube (Nairobi) ayrı durur ve yalnız kendisi seçiliyken görünür (`kapsamKasalari`).
 * Yabancı şube yokken `tillBranches` ile aynı liste. E-posta, asistan, MCP, dışa aktarım ve muhasebe paketi de bununla
 * (P6; src/lib/cikti-para.ts)
 */
export function toplamaSubeleri<T extends Pick<BranchRow, "kind" | "active" | "sortOrder" | "name" | "currency">>(rows: readonly T[]): T[] {
  return tillBranches(rows).filter(anaParaSubesi);
}

/**
 * Kasası olan, para birimi ana para birimi olmayan açık şubeler (P6; `toplamaSubeleri`'nin tümleyeni): sabah ve haftalık
 * özet bunların her biri için ayrı, şubenin parasıyla kurulur (PN09, src/lib/ozet-para.ts). Yabancı şube yokken (bugün) boş
 */
export function yabanciKasalar<T extends Pick<BranchRow, "kind" | "active" | "sortOrder" | "name" | "currency">>(rows: readonly T[]): T[] {
  return tillBranches(rows).filter((b) => !anaParaSubesi(b));
}

/** Şube seçicisinin yabancı para birimi grubu: para birimi ve o para birimindeki açık şubeler (ekrandaki sırayla) */
export interface SeciciParaGrubu<T> {
  para: string;
  subeler: T[];
}

/**
 * Şube seçicisinin grupları (src/components/panel/branch-picker.tsx; P4): ana para grubunda "Tümü" ve ana para birimindeki
 * açık şubeler (Tuzla, Marina, online kanal), ardından her yabancı para birimi kendi grubunda ("Kenya şilini": Nairobi).
 * Yabancı para birimli açık şube yoksa `yabanci` boştur ve seçici bugünkü gibi düz liste çizer
 */
export function seciciGruplari<T extends Pick<BranchRow, "active" | "sortOrder" | "name" | "currency">>(rows: readonly T[]): { ana: T[]; yabanci: SeciciParaGrubu<T>[] } {
  const acik = sortBranches(rows.filter((b) => b.active));
  const yabanci: SeciciParaGrubu<T>[] = [];
  for (const b of acik) {
    if (anaParaSubesi(b)) continue;
    const g = yabanci.find((x) => x.para === b.currency);
    if (g) g.subeler.push(b);
    else yabanci.push({ para: b.currency!, subeler: [b] });
  }
  return { ana: acik.filter(anaParaSubesi), yabanci };
}

/**
 * Kapsamın kasaları: "Tümü"de `toplamaSubeleri` (kapsamlı yöneticide kümenin şubeleri), tek şube seçiliyken yalnız o şube (kasalıysa; yabancı para birimli
 * şube de: kendi verisi kendi görünümünde). Online kanal ve bilinmeyen kimlikte boş
 */
export function kapsamKasalari<T extends Pick<BranchRow, "id" | "kind" | "active" | "sortOrder" | "name" | "currency">>(scope: BranchScope, rows: readonly T[]): T[] {
  return (tumuMu(scope) ? toplamaSubeleri(rows) : tillBranches(rows)).filter((b) => kapsamIcerir(scope, b.id));
}

/**
 * Seçim bir online kanal mı (şube ayrımı, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı › Ayarsız sızıntılar): kanalın kasası,
 * stoğu ve vardiyası yoktur. Kanal seçiliyken Bugün, zil ve kasa listeleri Tuzla'nın kasasını göstermez; "Bu kanalın
 * kasası ve stoğu yok" der. Kanalın satırı; "Tümü", fiziksel şube ya da bilinmeyen kimlikte null
 */
export function selectedChannel<T extends Pick<BranchRow, "id" | "kind">>(scope: BranchScope, known: readonly T[]): T | null {
  if (tumuMu(scope)) return null;
  return known.find((b) => b.id === scope && b.kind === "online") ?? null;
}

/** Online kanal seçiliyken kasa ve stok satırlarının yerindeki tek metin (Bugün, Kasadaki fiyatlar) */
export const CHANNEL_NO_TILL = "Bu kanalın kasası ve stoğu yok";

/**
 * İşletme geneli ekranda gösterilen kasa satırları (Tedarikçiler'in işlenmemiş kasa ödemeleri; docs/SUBE.md › Ödemeler):
 * her satır kasasının adını (birden çok kasa açıkken, `namedTill`) ve seçili kapsamda olup olmadığını taşır. Tek şube
 * seçiliyken ekran yalnız o şubenin satırlarını gösterir, öbür şubelerinkini yalnız sayar ("Öbür şubede N satır daha");
 * "Tümü"de hepsi kapsamdadır. Cari işletme genelidir: satırın kendisi süzülmez, yalnız gösterim.
 */
export function tillRowsInScope<T extends { branchId: string }>(
  rows: readonly T[],
  scope: BranchScope,
  known: readonly BranchRow[],
): (T & { tillName: string | null; inScope: boolean })[] {
  return rows.map((r) => ({ ...r, tillName: namedTill(known, r.branchId)?.name ?? null, inScope: kapsamIcerir(scope, r.branchId) }));
}

/**
 * Personel isteğinin (Onaylar kartı, zil satırı, sabah e-postasının "Onay bekleyenler"i) seçili kapsamda olup olmadığı
 * (docs/SUBE.md › Onaylar): "Tümü"de hepsi; tek şube seçiliyken yalnız o şubenin istekleri. Şubesi bilinmeyen istek
 * (mal taslağı, kaydı silinmiş eski istek) her kapsamda görünür: onay bekleyen bir iş gizlenmesin. Kapsamlı yöneticinin
 * kümesinde yalnız işletme geneli de onunsa (`kumeOrtak`): istek başka işletmenin olabilir
 */
export function requestInScope(branchId: string | null, scope: BranchScope): boolean {
  // yönetici-kapsamı: sube şubesi bilinmeyen istek kümede yalnız ortak kümede
  if (branchId === null && !isKume(scope)) return true;
  return kapsamIcerir(scope, branchId);
}

/**
 * Kütüğün varsayılan şubesi (Tuzla): açık kasa hiç yokken eski kurulumun düşüşü. Kapsamlı yöneticinin süzülmüş kütüğünde
 * varsayılan şube yoksa null: kümenin dışındaki şubeye yazılmaz
 */
function varsayilanSube(branches: readonly Pick<BranchRow, "id">[]): string | null {
  return !branches.length || branches.some((b) => b.id === DEFAULT_BRANCH_ID) ? DEFAULT_BRANCH_ID : null;
}

/** Kasadan ödemenin kasası belirsizken (Tümü ya da online kanal, birden çok kasa) eylemin ve formun metni */
export const TILL_REQUIRED = "Kasadan ödeme hangi şubenin kasasından çıktı? Şubeyi seçin";

/**
 * Tedarikçiye kasadan ödemenin yeni Teslim satırının varsayılan kasası (docs/SUBE.md › Yazarken hangi şube): seçili
 * fiziksel şube; tek kasa açıksa o. "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa null: pencere şubeyi
 * sorar. Tedarikçiler işletme geneli bir ekrandır ve çoğu zaman "Tümü"de açılır; satır sessizce Tuzla'ya inseydi iki
 * şubenin kasa farkı da ödeme kadar şaşardı (denetim 21 Kasım #31).
 */
export function defaultTill(scope: BranchScope, branches: readonly BranchRow[]): string | null {
  const tills = tillBranches(branches);
  if (tills.some((b) => b.id === scope)) return scope;
  if (tills.length === 1) return tills[0].id;
  return tills.length ? null : varsayilanSube(branches);
}

/**
 * Eylemin kararı: pencerede seçilen kasa etkin bir fiziksel şube olmalı; seçim gelmediyse `defaultTill`, o da
 * belirsizse kayıt reddedilir (seçimsiz kayıt "Tümü"de Tuzla'ya inmez).
 */
export function chooseTill(raw: string | null | undefined, scope: BranchScope, branches: readonly BranchRow[]): { id: string } | { error: string } {
  if (raw) return tillBranches(branches).some((b) => b.id === raw) ? { id: raw } : { error: "Şube bulunamadı ya da pasif (sayfayı yenileyin)" };
  const id = defaultTill(scope, branches);
  return id ? { id } : { error: TILL_REQUIRED };
}

/**
 * Kasanın adı ve kimliği metinlerde ve bağlantılarda (kasa e-postası, WhatsApp metni, "Panelde aç"): birden çok kasa
 * açıkken şube, tek kasada null (metin ve bağlantı bugünkü gibi). Zil (src/server/bell/kasa.ts) aynı kuralla yazar
 */
export function namedTill(rows: readonly BranchRow[], id: string): { id: string; name: string } | null {
  if (tillBranches(rows).length < 2) return null;
  return { id, name: rows.find((b) => b.id === id)?.name ?? id };
}

/**
 * Formun gönderdiği kasa (kasa raporu, geç rapor, düzeltme ve silme isteği, kasadan çıkan; docs/SUBE.md › Yazarken hangi
 * şube): yazım formun gösterdiği kasaya iner, gönderim anındaki seçime değil (seçim başka bir sekmede değişmiş
 * olabilir; çerez sekmeler arasında ortak). Kasa etkin bir fiziksel şube olmalı; şubesine kilitli personel yalnız kendi
 * şubesine yazar (`lock`). Sorun yoksa null, varsa kullanıcının göreceği metin.
 */
export function formTillError(raw: string, known: readonly BranchRow[], lock: string | null, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  return formPhysicalError(raw, known, lock, { has: m.branches.kasasi, to: m.branches.kasasina }, dil);
}

/**
 * Formun gönderdiği sayım şubesi (stok sayımı, "Listede olmayanlar", "Listeye ekle"; docs/SUBE.md › Yazarken hangi
 * şube): `formTillError`'ın sayım karşılığı. Sayım formun gösterdiği şubeye iner, gönderim anındaki seçime değil; şube
 * etkin bir fiziksel şube olmalı (kanalın stoğu olmaz), şubesine kilitli personel yalnız kendi şubesini sayar.
 */
export function formCountError(raw: string, known: readonly BranchRow[], lock: string | null, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  return formPhysicalError(raw, known, lock, { has: m.branches.stogu, to: m.branches.sayimina }, dil);
}

/** Kasa ve sayım formlarının ortak kuralı; metinler yalnız neye yazıldığını söyler */
function formPhysicalError(raw: string, known: readonly BranchRow[], lock: string | null, words: { has: string; to: string }, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  const b = known.find((x) => x.id === raw);
  if (!b || !b.active) return m.branches.formunSubesiBulunamadiYa;
  if (b.kind !== "fiziksel") return m.branches.kanalininOlmazSayfayiYenileyin(b.name, words.has);
  return lockError(raw, b.name, known, lock, words.to, dil);
}


/** Şubesine kilitli personel yalnız kendi şubesine yazar; değilse null */
function lockError(raw: string, name: string, known: readonly BranchRow[], lock: string | null, to: string, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  if (lock === null || raw === lock) return null;
  return m.branches.hesabinizSubesindeYazamazsiniz(known.find((x) => x.id === lock)?.name ?? lock, name, to);
}

/**
 * Formun şubesinin türü (docs/SUBE.md › Yazarken hangi şube; `formBranch`, src/server/branch-scope.ts):
 * - `till`, `count`, `waste`: kasa, stok sayımı, zayi ve ikram. Etkin fiziksel şube (kanalın kasası, stoğu, zayisi olmaz);
 * - `sales`: Satışlar ve Gelir-gider'in ay bilgisi (ciro, açık gün, not) ve satış listesi. Etkin fiziksel şube: online
 *   kanalın kasa satışı yoktur, kanal seçiliyken yazılan ay "online" şubesine inmesin;
 * - `expense`: aylık harcama ve cari giderleri. Etkin herhangi bir şube ya da açıkça işletme geneli (`EXPENSE_SHARED`);
 * - `checklist`: bütün şubelerin kontrol listesinin günlük kaydı (şube ayrımı, 27 Kasım 2026). Etkin fiziksel şube: her
 *   şube listeyi kendi kaydına doldurur; şubeli listenin kaydı hep listenin şubesindedir (bu kapıdan geçmez).
 */
export type FormBranchKind = "till" | "count" | "waste" | "sales" | "expense" | "checklist";

/** Gider formunun "İşletme geneli" seçimi: şubesiz gider (sahibin kararı 4 Kasım 2026) */
export const EXPENSE_SHARED = "isletme";

/** "Tümü" seçiliyken (birden çok kasa açık) şubeye özgü yazımın şubesi gelmediyse: sessizce Tuzla'ya inmez */
export const branchRequired = (dil: Dil = "tr") => subeMetin(dil).branches.hangiSubeyeYazilsinSubeyi;
export const BRANCH_REQUIRED = hataKaydet(ikiDilde(branchRequired));

/** Formun gösterdiği kapsam ile seçim ayrıştı (çerez sekmeler arasında ortak; `shownScopeError`) */
export const scopeChanged = (dil: Dil = "tr") => subeMetin(dil).branches.subeSecimiBaskaSekmede;
export const SCOPE_CHANGED = hataKaydet(ikiDilde(scopeChanged));

/** Online kanal seçiliyken satış yazımı (kanalın kasa satışı yok) */
export function salesChannelError(name: string, dil: Dil = "tr"): string {
  const m = subeMetin(dil);
  return m.branches.kanalininKasaSatisiYok(name);
}

/**
 * Formun gönderdiği şube kimliği (boş değil) türüne uyuyor mu (`FormBranchKind`); şubesine kilitli personel yalnız
 * kendi şubesine yazar. Sorun yoksa null, varsa kullanıcının göreceği metin. Kasa ve sayım metinleri `formTillError`,
 * `formCountError` ile aynı.
 */
export function formBranchError(raw: string, kind: FormBranchKind, known: readonly BranchRow[], lock: string | null, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  if (kind === "till") return formTillError(raw, known, lock, dil);
  if (kind === "count") return formCountError(raw, known, lock, dil);
  if (kind === "waste") return formPhysicalError(raw, known, lock, { has: m.branches.zayisi, to: m.branches.zayisine }, dil);
  if (kind === "checklist") return formPhysicalError(raw, known, lock, { has: m.branches.kontrolListesi, to: m.branches.kontrolListesine }, dil);
  if (kind === "expense" && raw === EXPENSE_SHARED) {
    return lock === null ? null : m.branches.hesabinizSubesindeIsletmeGeneline(known.find((x) => x.id === lock)?.name ?? lock);
  }
  const b = known.find((x) => x.id === raw);
  if (!b || !b.active) return m.branches.formunSubesiBulunamadiYa;
  if (kind === "sales" && b.kind !== "fiziksel") return salesChannelError(b.name, dil);
  return lockError(raw, b.name, known, lock, kind === "sales" ? m.branches.satisina : m.branches.giderine, dil);
}

/**
 * Yeni gider türü kaydın (gider, sabit gider, tek seferlik yatırım, ödeme hatırlatıcısı, cari gideri) varsayılan şubesi
 * (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Yeni kaydın şubesi): şube seçiliyken o şube; "Tümü" seçiliyken tek etkin
 * fiziksel şube varsa o şube (ad gömülmez); birden çok etkin fiziksel şube varsa `ask`: kayıt şubesiz düşmez, form
 * şubeyi sorar ("İşletme geneli" yalnız açıkça seçilince) ve sunucu seçimsiz yazımı reddeder. Hiç etkin fiziksel şube
 * yoksa işletme geneli (null).
 */
export type CostBranchDefault = { id: string | null } | { ask: true };

export function costBranchDefault(scope: BranchScope, known: readonly BranchRow[]): CostBranchDefault {
  if (!tumuMu(scope)) {
    const chosen = known.find((b) => b.id === scope && b.active);
    if (chosen) return { id: chosen.id };
  }
  const tills = tillBranches(known);
  if (tills.length === 1) return { id: tills[0].id };
  return tills.length > 1 ? { ask: true } : { id: null };
}

/**
 * `costBranchDefault`'un form karşılığı (gider ve cari gider formlarının seçim değeri): şube kimliği; şubesiz
 * (`EXPENSE_SHARED`) yalnız hiç etkin fiziksel şube yokken; sorulacaksa "" (seçim boş, kullanıcı seçer)
 */
export function costBranchFormDefault(scope: BranchScope, known: readonly BranchRow[]): string {
  const d = costBranchDefault(scope, known);
  if ("ask" in d) return "";
  return d.id ?? EXPENSE_SHARED;
}

/**
 * Yazımın şubesinin kararı (saf; `formBranch` sunucuda bunu çağırır, tests/form-sube.test.ts kural tablosunu sınar):
 * - form şubeyi gönderdiyse (`raw`) o şube, `formBranchError`'dan geçerse. Gider formunda `EXPENSE_SHARED` işletme
 *   genelidir (`id: null`);
 * - göndermediyse (eski sekme) bugünkü kural, seçimden: kasa, sayım ve zayide seçili fiziksel şube (yoksa varsayılan
 *   şube); satışta seçili şube ("Tümü"de varsayılan şube), online kanal seçiliyken red; giderde `costBranchDefault`
 *   (seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa red: `BRANCH_REQUIRED`);
 * - `requireExplicit`: "Tümü" (ya da kasa ve sayımda online kanal) seçiliyken ve birden çok kasa açıkken şube gelmediyse
 *   red (`BRANCH_REQUIRED`), varsayılana düşülmez. Gider bu bayrağa bakmaz, kendi kuralı vardır (yukarıda): "İşletme geneli"
 *   yalnız açıkça seçilince (`EXPENSE_SHARED`) yazılır.
 */
export function pickFormBranch(o: {
  raw: string | null | undefined;
  kind: FormBranchKind;
  scope: BranchScope;
  known: readonly BranchRow[];
  lock: string | null;
  requireExplicit?: boolean;
  /** Şube gelmeyince inilen şube; verilmezse Tuzla. Kapsamlı yöneticide kümenin ilk açık şubesi (`kapsamVarsayilani`) */
  varsayilan?: string;
}, dil: Dil = "tr"): { id: string | null } | { error: string } {
  const varsayilan = o.varsayilan ?? DEFAULT_BRANCH_ID;
  if (o.raw) {
    const error = formBranchError(o.raw, o.kind, o.known, o.lock, dil);
    if (error) return { error };
    return { id: o.kind === "expense" && o.raw === EXPENSE_SHARED ? null : o.raw };
  }
  if (o.kind === "expense") {
    const d = costBranchDefault(o.scope, o.known);
    return "ask" in d ? { error: branchRequired(dil) } : { id: d.id };
  }
  const chosen = o.known.find((b) => b.id === o.scope);
  const many = tillBranches(o.known).length > 1;
  if (o.kind === "sales") {
    if (chosen && chosen.kind !== "fiziksel") return { error: salesChannelError(chosen.name, dil) };
    if (!tumuMu(o.scope)) return { id: o.scope };
    return o.requireExplicit && many ? { error: branchRequired(dil) } : { id: varsayilan };
  }
  if (chosen?.kind === "fiziksel") return { id: chosen.id };
  return o.requireExplicit && many ? { error: branchRequired(dil) } : { id: varsayilan };
}

/**
 * Formun gösterdiği kapsam (sayfa çizilirken seçili olan: şube kimliği ya da "hepsi") ile eylem anındaki seçim tutuyor
 * mu. Kapsamla silen yazımlar (Satışlar › Ayı temizle, MK4-c'de kalktı; `assertShownScope`) bunu sorardı: çerez sekmeler arasında ortaktır, Marina'nın
 * penceresi "Tümü"de onaylanınca iki şubenin listesi giderdi. Tutarsa null
 */
export function shownScopeError(shown: unknown, current: BranchScope, dil: Dil = "tr"): string | null {
  return typeof shown === "string" && shown === current ? null : scopeChanged(dil);
}

/** Form şube kimliğinin girdi kuralı (sunucu eylemleri; boş: eski sekme göndermedi) */
export const zFormBranch = z.string().max(BRANCH_ID_MAX).nullish();

/**
 * Kimliğiyle açılan kaydın şubesi (kasadan çıkan, zayi, kasa raporu, kasa ve fiş fotoğrafı; docs/SUBE.md › Personel
 * hesabının şubesi): şubesine kilitli personel (`lock`) başka şubenin kaydını düzeltemez, silemez, isteğe konu edemez,
 * fotoğrafını göremez. Kimlikler sıralıdır ve eylem kimliği istemci paketindedir; seçicinin kilidi yalnız ekranı
 * süzüyordu (21 Kasım denetimi #14). Kilit yoksa (yönetici, şubesiz personel, şubesi pasif) ya da kaydın şubesi yoksa
 * null; başka şubeninse kullanıcının göreceği metin.
 */
export function otherBranchError(branchId: string | null | undefined, known: readonly BranchRow[], lock: string | null, dil: Dil = "tr"): string | null {
  const m = subeMetin(dil);
  // yönetici-kapsamı: muaf müdür ve kilitli personel; kapsamlı yönetici staffBranchRefusal'da bundan önce sorulur
  if (lock === null || branchId == null || branchId === lock) return null;
  const name = (id: string) => known.find((x) => x.id === id)?.name ?? id;
  return m.branches.buKayitSubesininHesabiniz(name(branchId), name(lock));
}

/**
 * Adresten / çerezden gelen seçim: tanınmayan, kapalı ya da boş değer "hepsi"ye düşer. Seçim veriyi süzer,
 * yetki vermez: yetki `requireAdmin`/`requireUser` ile ayrıca denetlenir.
 */
export function parseBranchScope(raw: unknown, known: readonly BranchRow[]): BranchScope {
  if (typeof raw !== "string" || !raw) return ALL_BRANCHES;
  // yönetici-kapsamı: muaf ham değerin ayrıştırılması; kapsamlı yöneticide kapsamliSubeSecimi (src/lib/yonetici-kapsami.ts)
  if (raw === ALL_BRANCHES) return ALL_BRANCHES;
  return known.some((b) => b.id === raw && b.active) ? raw : ALL_BRANCHES;
}

/** Derin bağlantının (`?sube=`) seçicideki adımı (`branchLinkStep`) */
export interface BranchLinkStep {
  /** Seçicinin saklayacağı anahtar: adreste `?sube=` varken bağlantının kendisi (yol + sorgu), yoksa null */
  key: string | null;
  /** Yapılacak iş; null: adreste `?sube=` yok, şube kilitli ya da bu bağlantı zaten benimsendi */
  adopt: {
    /** Çereze yazılacak seçim; çerez zaten bu seçimdeyse null (yalnız adres temizlenir) */
    scope: BranchScope | null;
    /** `?sube=` düşürülmüş adres; öteki sorgu alanları sırasıyla korunur */
    href: string;
  } | null;
}

/**
 * Paylaşılan bağlantıdaki `?sube=`'nin çereze benimsetilmesi (docs/SUBE.md › Seçici). Seçici her adres ya da seçim
 * değişiminde bunu çağırır, dönen `key`'i saklar ve sonraki çağrıya `adopted` olarak verir:
 * - anahtar BAĞLANTININ KENDİSİDİR, seçilen değer değil: her bağlantı bir kez benimsenir; adreste `?sube=` kalmayınca
 *   anahtar sıfırlanır, yani aynı bağlantı sonradan yeniden açılınca yine benimsenir;
 * - `?sube=` çerezle aynı olsa da adresten düşer: adreste kalmış eski `?sube=` seçiciden sonradan yapılan seçimi geri
 *   almaz (denetim 21 Kasım #22);
 * - şubesi kilitli personelde benimsenmez (sunucu da reddeder).
 */
export function branchLinkStep(o: {
  pathname: string;
  /** Adresin sorgusu (`useSearchParams().toString()`; baştaki `?` olsa da olur) */
  search: string;
  /** Çerezdeki seçim (sunucunun verdiği) */
  scope: BranchScope;
  branches: readonly BranchRow[];
  locked: boolean;
  /** Önceki çağrının anahtarı */
  adopted: string | null;
}): BranchLinkStep {
  const params = new URLSearchParams(o.search);
  if (o.locked || !params.has(BRANCH_PARAM)) return { key: null, adopt: null };
  const key = `${o.pathname}?${params.toString()}`;
  if (o.adopted === key) return { key, adopt: null };
  const istenen = parseBranchScope(params.get(BRANCH_PARAM), o.branches);
  params.delete(BRANCH_PARAM);
  const qs = params.toString();
  return { key, adopt: { scope: istenen === o.scope ? null : istenen, href: qs ? `${o.pathname}?${qs}` : o.pathname } };
}

/**
 * Claude bağlantısının ve panel asistanının `sube` girdisi (şube kapsamı C P2-13): şubenin kimliği ya da adı (büyük-küçük
 * harf ve Türkçe harfler fark etmez) ya da "hepsi" / "tümü". Kapalı ya da bilinmeyen şube Claude'a seçenekleriyle söylenir
 */
export function mcpBranchScope(raw: string, known: readonly BranchRow[]): { scope: BranchScope } | { error: string } {
  const fold = (v: string) => v.trim().toLocaleLowerCase("tr-TR");
  const want = fold(raw);
  // yönetici-kapsamı: kapali Claude bağlantısı ve asistan kapsamlı yöneticiye kapalı
  if (want === ALL_BRANCHES || want === "tümü" || want === "tumu") return { scope: ALL_BRANCHES };
  const open = sortBranches(known.filter((b) => b.active));
  const hit = open.find((b) => b.id === want || fold(b.name) === want);
  if (hit) return { scope: hit.id };
  return { error: `Şube bulunamadı: "${raw}". Seçenekler: ${[...open.map((b) => b.name), "hepsi"].join(", ")}` };
}

/** Seçimin ekrandaki adı ("Tümü", "Marina") */
export function branchScopeLabel(scope: BranchScope, known: readonly BranchRow[], dil: Dil = "tr"): string {
  const tumu = dil === "en" ? "All" : "Tümü";
  if (tumuMu(scope)) return tumu;
  return known.find((b) => b.id === scope)?.name ?? tumu;
}

/** Dosyanın ve başlığın kapsam adı: "Bütün şubeler"; kapsamlı yöneticinin kümesinde şubelerinin adları; tek şubede şubenin adı */
export function kapsamAdi(scope: BranchScope, known: readonly Pick<BranchRow, "id" | "name">[]): string {
  const ad = (id: string) => known.find((b) => b.id === id)?.name ?? id;
  if (isKume(scope)) return kumeIdleri(scope).map(ad).join(", ");
  // yönetici-kapsamı: isletme genel "Tümü"nün adı; küme yukarıda
  return scope === ALL_BRANCHES ? "Bütün şubeler" : ad(scope);
}

/**
 * Telefonun üst çubuğundaki şube satırı (docs/SUBE.md › Telefonda üst çubuk): birden çok şube açıkken seçili kapsamın
 * adı ("Tümü", "Marina"); tek şube açıkken null (seçici de çizilmez, satır gürültü olurdu)
 */
export function topBarBranchLabel(scope: BranchScope, known: readonly BranchRow[]): string | null {
  if (known.filter((b) => b.active).length < 2) return null;
  return branchScopeLabel(scope, known);
}

/** Seçime giren şube kimlikleri: "hepsi" bütün etkinleri, tek seçim yalnız kendini verir */
export function branchScopeIds(scope: BranchScope, known: readonly BranchRow[]): string[] {
  if (tumuMu(scope)) return sortBranches(known.filter((b) => b.active && kapsamIcerir(scope, b.id))).map((b) => b.id);
  return known.some((b) => b.id === scope) ? [scope] : [];
}

/**
 * Elle girilmiş Gelir-gider hücrelerinden şube görünümünde kalanlar (pnl_entries şubesiz, işletmenin tutarlarıdır):
 * - `manual:*` (su, doğalgaz, harici…) işletme genelidir: şube görünümünde kâra girmez, "İşletme geneli payı (bilgi)"
 *   satırının toplamındadır (Faz 5; su litresinin fiyatı için de okunur);
 * - `fixed:` / `stopaj:` yalnız şubenin ya da işletme genelinin kalemiyse (silinmiş kalemin girişi işletme geneli);
 * - `personnel:*`, `commission:pos`, `stock:*` işletmenin toplamıdır: şubede hesaplanan değer geçer.
 */
export function branchPnlEntry(rowKey: string, fixedInScope: ReadonlySet<number>, fixedAll: ReadonlySet<number>): boolean {
  if (rowKey.startsWith("manual:")) return true;
  const fixed = /^(?:fixed|stopaj):(\d+)$/.exec(rowKey);
  if (fixed) {
    const id = Number(fixed[1]);
    return fixedInScope.has(id) || !fixedAll.has(id);
  }
  return false;
}

/** İşletmenin toplamı olan Gelir-gider hücresi (devir, personel, POS komisyonu): tek şube seçiliyken elle yazılmaz */
export function companyPnlKey(rowKey: string): boolean {
  return /^(?:personnel|commission|stock):/.test(rowKey);
}

/**
 * "Tümü"de aylık ciro ve açık gün yazılmaz (birden çok kasa açıkken): Tümü şubelerin toplamıdır (src/lib/cash-month.ts
 * resolveBranchMonths), yazılan ise tek şubenin (Tuzla) ay satırına inerdi; öteki şubenin cirosu ya iki kez sayılır ya da
 * hücre yazılandan farklı bir rakam gösterirdi, "kasaya dön" yalnız Tuzla'yı boşaltırdı. Gelir-gider hücreyi kilitler,
 * sunucu reddeder (setMonthField). Tek şube seçiliyken ya da tek kasa varken "Tümü" o şubedir, yazılır. Satışlar'ın ay
 * formu "Tümü"de yazdığı şubeyi adıyla söyleyip onun satırını gösterir
 */
export function monthTotalsLocked(scope: BranchScope, known: readonly BranchRow[]): boolean {
  return tumuMu(scope) && tillBranches(known).length > 1;
}

/** Kilitli ciro ve açık gün hücresinin açıklaması (monthTotalsLocked) */
export const MONTH_TOTALS_LOCKED_TEXT = "Tümü'de şubelerin toplamı görünür: ciro ve açık günü yazmak için şube seçiciden şubeyi seçin.";

/**
 * Ay bilgisi (ciro, açık gün, ay notu) bu seçimde yazılamıyorsa nedeni: "Tümü"de birden çok kasa açıkken şubelerin
 * toplamıdır (`monthTotalsLocked`); online kanalın kasa satışı yoktur (ay "online" şubesine inmesin; sunucu da reddeder,
 * `formBranch(…, "sales")`). Yazılabiliyorsa null
 */
export function monthWriteLock(scope: BranchScope, known: readonly BranchRow[]): string | null {
  if (monthTotalsLocked(scope, known)) return MONTH_TOTALS_LOCKED_TEXT;
  const b = known.find((x) => x.id === scope);
  if (b && b.kind !== "fiziksel") return `${b.name} kanalının kasa satışı yok: ciro, açık gün ve ay notu şubelerde yazılır; şube seçiciden şubeyi seçin.`;
  return null;
}

/**
 * Gelir-gider'in ay hücrelerinin (ciro, açık gün, ay notu) yazdığı şube: tek şube seçiliyken o şube, "Tümü"de tek kasa
 * açıkken o kasa. Yazılamıyorsa (`monthWriteLock`) null: form şube göndermez, sunucu reddeder
 */
export function monthWriteBranch(scope: BranchScope, known: readonly BranchRow[]): string | null {
  if (monthWriteLock(scope, known)) return null;
  if (!tumuMu(scope)) return scope;
  return tillBranches(known)[0]?.id ?? varsayilanSube(known);
}

/**
 * Gelir-gider'de "Tümü" seçiliyken ay bilgisinin notu (docs/SUBE.md › Yazarken hangi şube): ciro, açık gün ve ay notu
 * şube başınadır; "Tümü" şubelerin toplamıdır, yazılmaz (monthTotalsLocked). Önceden ay notu "Tümü"nde sessizce Tuzla'nın
 * ay satırına iniyordu (24 Kasım şube kapsamı). Yalnız birden çok kasa açıkken; tek şube seçiliyken ya da tek kasa varken
 * null (yazılan zaten gösterilen satırdır)
 */
export function monthWriteNote(scope: BranchScope, known: readonly BranchRow[]): string | null {
  if (!monthTotalsLocked(scope, known)) return null;
  return "Tümü seçili: aylık ciro, açık gün ve ay notu şubelerin toplamıdır, burada yazılmaz; yazmak için şube seçiciden şubeyi seçin.";
}

/**
 * Şube görünümünün bilgi notu (Gelir-gider, Genel bakış): neyin şubenin, neyin işletme genelinin olduğu
 * (docs/SUBE.md › Şube görünümünde maliyet)
 */
export function branchViewNote(b: { name: string; kind: BranchKind }, opts: { sharedHidden?: boolean } = {}): { title: string; text: string } {
  const [what, to, of] = b.kind === "online" ? ["kanal", "kanala", "kanalın"] : ["şube", "şubeye", "şubenin"];
  // İşletme geneli giderler alanı (şube ayrımı parça 6): "Yalnız not" kipinde tutar yazılmaz, "Tutarla göster" kipinde
  // bilgi satırı (Faz 5)
  const shared = opts.sharedHidden
    ? `${of} kârına girmez, tutarı burada yazılmaz; Tümü'de bir kez sayılır (bölüştürme yok; tutarıyla görmek için Hesabım › Şube görünümü › İşletme geneli giderler: Tutarla göster).`
    : `${of} kârına girmez: "İşletme geneli payı (bilgi)" satırında toplamı görünür, Tümü'de bir kez sayılır (bölüştürme yok).`;
  return {
    title: `${b.name} seçili: yalnız bu ${what}; işletme geneli giderler ${opts.sharedHidden ? "yalnız not" : "bilgi olarak"}`,
    text:
      `Ciro, kasa, personel ve bu ${to} bağlı giderler yalnız bu ${of}. İşletme geneli giderler (şubesi seçilmemiş harcama ve sabit ` +
      `gider, işletme geneli faturalar, Gelir-gider'e elle yazılan tutarlar, komisyon faturaları) ${shared} Bu ${to} seçilmiş faturalar ${of} giderinde; ` +
      `şubesi seçilmemiş faturalar hiçbir şubede yok (Faturalar › Tümü'de "Şubesi seçilmemiş" kutusu). Mal maliyeti ${of} satışından ` +
      `reçeteye göre (stok devri işletme genelinde). İşletmenin toplamı, sayımlı mal maliyeti ve elle yazılan tutarlar için soldan Tümü'nü seçin.`,
  };
}
