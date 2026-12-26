import { eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

import { settingModeText, type SettingMode } from "@/lib/branch-settings/rules";
import { ALL_BRANCHES, type BranchRow, type BranchScope, isKume, kumeIdleri, kumeOrtak, requestInScope } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { genelYazimRet, hesapKapsamRet, KAPSAM_METINLERI, kapsamKiskaci, kapsamliMi, kapsamTakvimSubesi, OBUR_SUBE, OBUR_SUBE_EN, yoneticiSubeyiGorur, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { istekTutucusu } from "./auth/istek-tutucusu";
import type { DB } from "./db";
import { UserError } from "./user-error";

/*
 * Kapsamın SQL koşulu, kıskacıyla (docs/ROLLER.md › Şubelerle sınırlı yönetici). Koşul kurucuları (src/server/branch-scope.ts
 * branchWhere ve eşleri) ile betiklerin ve testlerin doğrudan yüklediği çekirdekler (kontrol listeleri, fatura koşulu) bunu
 * kullanır: bu dosya, `branch-scope`'un tersine, "server-only" değildir ve Next'in isteğini okumaz.
 */

/**
 * Kıskaç (K20): kapsamlı yöneticinin isteğinde her koşul kurucusu, verilen kapsamı kişinin kümesiyle kesiştirir. Kapsam
 * argümanla "hepsi" gelse de kümenin dışındaki satır okunmaz. Kişi isteğin tutucusundan eşzamanlı okunur; öbür hesaplarda ve
 * istek dışında kapsamın kendisi
 */
export function kiskac(scope: BranchScope): BranchScope {
  return kapsamKiskaci(scope, istekTutucusu()?.kisi);
}

/**
 * Çekirdeğe gelen kişinin şube kapsamı: kişi nesnesi taşıyorsa o, taşımıyorsa (elle kurulan kişi) isteğin tutucusundaki
 * oturum. Şubelerle sınırlı yönetici değilse null (davranış bugünkü gibi); eşzamanlı, sorgusuz
 */
export function kapsamliKisiOf(me?: { role: string; realRole?: string; subeKapsami?: readonly string[] | null; anaIsletme?: boolean }): KapsamKisisi | null {
  const rol = me ? (me.realRole ?? me.role) : null;
  if (rol === "admin" && Array.isArray(me!.subeKapsami)) return { role: "admin", subeKapsami: me!.subeKapsami, anaIsletme: me!.anaIsletme ?? false };
  const kisi = istekTutucusu()?.kisi;
  return kisi && kapsamliMi(kisi) ? kisi : null;
}

/** Görünümün çalışma takviminin (açık gün, akşam saati) şubesi, isteğin kişisiyle (src/lib/yonetici-kapsami.ts › kapsamTakvimSubesi) */
export function takvimSubesi(scope: BranchScope, branches: readonly BranchRow[]): BranchScope {
  const kisi = kapsamliKisiOf();
  return kisi ? kapsamTakvimSubesi(kisi, scope, branches) : scope;
}

/**
 * Kimliğiyle açılan kaydın kapısı, yalnız şubelerle sınırlı yöneticide (docs/ROLLER.md): kaydın şubesi onun şubelerinden değilse
 * (şubesiz kayıtta bütün Türk lirası şubeleri onun değilse) UserError; metin şube adı taşımaz. Öbür hesaplarda ve istek dışında
 * hiçbir şey yapmaz, sorgu açmaz
 */
export function kapsamKaydiKapisi(branchId: string | null | undefined, me?: Parameters<typeof kapsamliKisiOf>[0]): void {
  const kisi = kapsamliKisiOf(me);
  if (kisi && !yoneticiSubeyiGorur(kisi, branchId)) throw new UserError(KAPSAM_METINLERI.tr.KAYIT);
}

/** Şubesi olan (boş bırakılabilen) kayıt tablosu: kapsamKayitlariKapisi */
type SubeliTablo = PgTable & { id: PgColumn; branchId: PgColumn };

/**
 * Kimlikleriyle açılan kayıtların kapısı (fatura, harcama, sabit gider, yatırım, hatırlatıcı, satış satırı…), yalnız şubelerle
 * sınırlı yöneticide: kayıtlardan biri onun şubelerinde değilse UserError. Eylemin ilk işi olarak, kaydı okuyan ya da kilitleyen
 * başka hiçbir denetimden önce çağrılır: ret metni öbür şubenin kaydından söz etmez. Bulunamayan kimliği eylemin kendisi söyler.
 * Öbür hesaplarda ve istek dışında sorgu açmaz
 */
export async function kapsamKayitlariKapisi(db: Pick<DB, "selectDistinct">, tablo: SubeliTablo, ids: readonly (number | null | undefined)[], me?: Parameters<typeof kapsamliKisiOf>[0]): Promise<void> {
  const kisi = kapsamliKisiOf(me);
  const liste = [...new Set(ids.filter((x): x is number => typeof x === "number"))];
  if (!kisi || !liste.length) return;
  const satirlar = await db.selectDistinct({ branchId: tablo.branchId }).from(tablo).where(inArray(tablo.id, liste));
  if (satirlar.some((r) => !yoneticiSubeyiGorur(kisi, r.branchId as string | null))) throw new UserError(KAPSAM_METINLERI.tr.KAYIT);
}

/**
 * Sorguda süzülmemiş satır (küçük tablolar, ortak havuzlar) isteğin kişisine görünür mü: şubelerle sınırlı yöneticide yalnız kendi
 * şubelerinin satırı, şubesiz satır yalnız işletme geneli onunsa. Öbür hesaplarda ve istek dışında her satır
 */
export function satirGorunur(branchId: string | null | undefined, me?: Parameters<typeof kapsamliKisiOf>[0]): boolean {
  const kisi = kapsamliKisiOf(me);
  return !kisi || yoneticiSubeyiGorur(kisi, branchId);
}

/**
 * Kaydın yazılacağı (gövdede verilen) şubenin kapısı, yalnız şubelerle sınırlı yöneticide: şube onun şubelerinden değilse
 * UserError. Verilmemiş şube (undefined, değişmez) geçer; şubesiz (null) yalnız işletme geneli onunsa. Metin şube adı taşımaz
 */
export function kapsamYazimKapisi(branchId: string | null | undefined, me?: Parameters<typeof kapsamliKisiOf>[0]): void {
  if (branchId === undefined) return;
  const kisi = kapsamliKisiOf(me);
  if (kisi && !yoneticiSubeyiGorur(kisi, branchId)) throw new UserError(KAPSAM_METINLERI.tr.YAZIM);
}

/**
 * Hesap işinin kapısı (K14; src/lib/yonetici-kapsami.ts › hesapKapsamRet), yalnız şubelerle sınırlı yöneticide: hedef yönetici
 * ya da onun şubeleri dışındaki hesapsa (şubesiz personel yalnız işletme geneliyle) UserError. Hedefin kendisi okunduktan hemen
 * sonra, başka hiçbir denetimden önce çağrılır: metin hedefin kim olduğunu söylemez
 */
export function hesapKapisi(me: Parameters<typeof kapsamliKisiOf>[0], hedef: { role: string; branchId: string | null }): void {
  const kisi = kapsamliKisiOf(me);
  const ret = kisi && hesapKapsamRet(kisi, hedef);
  if (ret) throw new UserError(ret);
}

/** "Kendi ayarı" ya da "Tuzla ile aynı" (settingModeText), görünmeyen şubenin adı ve kimliği yazılmadan */
export function ayarBagiMetni(mode: SettingMode, branches: readonly { id: string; name: string }[], dil: Dil = "tr"): string {
  return settingModeText(mode, mode.kind === "linked" ? [{ id: mode.to, name: gorunenSubeAdi(mode.to, branches, dil) }] : branches, dil);
}

/**
 * "Diğer şubeyle aynı" bağının ekrana giden hâli: bağlandığı şubenin adı. Şube şubelerle sınırlı yöneticinin değilse `gizli`:
 * ad "başka bir şube", kimlik boş; ekran o şubenin sayfasına bağlantı çizmez
 */
export function ayarBagi(mode: SettingMode, branches: readonly { id: string; name: string }[]): { mode: SettingMode; toName: string | null; gizli?: true } {
  if (mode.kind !== "linked") return { mode, toName: null };
  const kisi = kapsamliKisiOf();
  if (kisi && !yoneticiSubeyiGorur(kisi, mode.to)) return { mode: { ...mode, to: "" }, toName: OBUR_SUBE, gizli: true };
  return { mode, toName: gorunenSubeAdi(mode.to, branches) };
}

/**
 * Ekrandaki ve metindeki şube adı: kütükteki adı; kütükte yoksa kimliği. Şubelerle sınırlı yöneticide kütük yalnız onun
 * şubeleri: başka şubeye bağlı ayarın hedefi "başka bir şube" olur, adı da kimliği de yazılmaz
 */
export function gorunenSubeAdi(id: string, branches: readonly { id: string; name: string }[], dil: Dil = "tr"): string {
  const kisi = kapsamliKisiOf();
  if (kisi && !yoneticiSubeyiGorur(kisi, id)) return dil === "en" ? OBUR_SUBE_EN : OBUR_SUBE;
  return branches.find((b) => b.id === id)?.name ?? id;
}

/** Bütün şubelere uygulanan kaydın (şubesiz kapalı gün, ortak kontrol listesi) yazım kapısı: şubelerle sınırlı yöneticiye kapalı */
export function genelYazimKapisi(me?: Parameters<typeof kapsamliKisiOf>[0]): void {
  const kisi = kapsamliKisiOf(me);
  const ret = kisi && genelYazimRet(kisi);
  if (ret) throw new UserError(ret);
}

/**
 * Şubesi boşken bütün şubelere uygulanan kaydın (kapalı gün, kontrol listesi) yazım kapısı: şubesizse `genelYazimKapisi`,
 * şubeliyse `kapsamKaydiKapisi`. Yalnız şubelerle sınırlı yöneticide
 */
export function genelKayitKapisi(branchId: string | null | undefined, me?: Parameters<typeof kapsamliKisiOf>[0]): void {
  // yönetici-kapsamı: genel şubesiz kayıt bütün şubelere uygulanır
  if (branchId == null) genelYazimKapisi(me);
  else kapsamKaydiKapisi(branchId, me);
}

/** Kapsamlı yöneticinin isteğinde şubesiz (işletme geneli) satır görünmez, bütün Türk lirası şubeleri onun değilse */
export function ortakGorunur(): boolean {
  const kisi = istekTutucusu()?.kisi;
  return !kisi || !kapsamliMi(kisi) || kisi.anaIsletme;
}

/**
 * `requestInScope`'un kıskaçlı hâli (Onaylar kartları, zil, Bugün'ün Onaylar satırı): kapsam argümanla "Tümü" gelse de şubelerle
 * sınırlı yönetici yalnız kendi şubelerinin isteğini görür; şubesi bilinmeyen istek ona yalnız işletme geneli onunsa görünür.
 * Öbür hesaplarda `requestInScope`'un kendisi
 */
export function istekKapsamda(branchId: string | null, scope: BranchScope): boolean {
  return requestInScope(branchId, kiskac(scope)) && (branchId !== null || ortakGorunur());
}

/** Kümenin koşulu: kimlik listesi; boş kümede hiçbir satır. `ortak`: şubesiz satır da (kümenin izni varsa) */
export function kumeKosulu(col: PgColumn, kume: BranchScope, ortak: boolean): SQL {
  const ids = kumeIdleri(kume);
  if (!ids.length) return sql`false`;
  return ortak && !col.notNull && kumeOrtak(kume) ? or(inArray(col, ids), isNull(col))! : inArray(col, ids);
}

/**
 * İşletme geneli havuzu bütün şubelerle okuyan sorgunun ek koşulu, yalnız şubelerle sınırlı yöneticide: kendi şubelerinin satırı, şubesiz
 * satır yalnız işletme geneli onunsa. Öbür hesaplarda ve istek dışında koşul yok (sorgu aynı kalır)
 */
export function kapsamKosuluOrtak(col: PgColumn): SQL | undefined {
  const k = kiskac(ALL_BRANCHES);
  if (isKume(k)) return kumeKosulu(col, k, true);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  if (k === ALL_BRANCHES) return undefined;
  return !col.notNull && ortakGorunur() ? or(eq(col, k), isNull(col)) : eq(col, k);
}

/** `branchWhere`'in kendisi: "Tümü"de koşul yok, tek şubede eşitlik, kapsamlı yöneticide yalnız kümenin şubeleri */
export function kapsamKosulu(col: PgColumn, scope: BranchScope): SQL | undefined {
  const k = kiskac(scope);
  if (isKume(k)) return kumeKosulu(col, k, false);
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  return k === ALL_BRANCHES ? undefined : eq(col, k);
}
