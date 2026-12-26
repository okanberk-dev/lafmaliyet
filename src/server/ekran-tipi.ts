import "server-only";

import { navAdi, screenFeatureOn } from "@/components/panel/nav";
import { branchFeatures, type IsYeri, kapsaminIsYeri, kapsamParaBirimi, kapsamSubeTipi } from "@/lib/branch-features";
import { type BranchRow, type BranchScope, tillBranches } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { type DilliMetin, hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { EKRAN_PARA_SINIFI, ekranParadaAcik, ekranParaKaydi, paraKapaliHatasiMetni } from "@/lib/ekran-para";
import { kararHata } from "@/lib/karar-hata-metin";
import { ekranTipteAcik, type SubeTipi, TIPLI_EKRANLAR, tipKapaliMetni, tipliEkran } from "@/lib/sube-tipi";

import { currentBranchScope, gorunurKutuk } from "./branch-scope";
import { listBranches } from "./branches";
import { kapsamliKisiOf } from "./kapsam-kosulu";
import { UserError } from "./user-error";

/*
 * Şube tipine bağlı ekranların sunucudaki kapısı (KP-10; kural src/lib/sube-tipi.ts TIPLI_EKRANLAR, docs/SUBE.md › Şube
 * tipine göre ekranlar). Menü istemcide süzer; adresle açılan ekran "Bu şubede kullanılmıyor" der
 * (src/components/panel/tip-kapisi.tsx) ve ekranın veri yazan eylemleri seçili şube o tipteyken reddedilir. "Tümü",
 * online kanal ve kafe Türkiye şubeleri (Tuzla, Marina) seçiliyken hiçbir şey değişmez: tip null ya da koşul tutar.
 *
 * Aynı kapı ekranın para birimi boyutunu da taşır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şubede
 * biçimleyiciye geçmemiş ekranın sayfası "Bu ekran bu şubenin para biriminde henüz gösterilmiyor" der, tutar yazan
 * eylemleri reddedilir. İki boyut birlikte kapalıysa tipin metni gelir.
 */

// Ret metin olarak da dolaşır (ekranKapaliHatasi): Kasa, Sayım ve Faturalar'ınki (Tahmini stok faturanın şubesini seçer)
// defterden kişinin diline çevrilir (docs/DIL.md › Hata iletileri)
const CEVRILMIS_EKRAN = /^\/panel\/(kasa|sayim|faturalar)(\/|$)/;
for (const e of TIPLI_EKRANLAR) if (CEVRILMIS_EKRAN.test(e.href)) hataKaydet(ikiDilde((dil) => tipKapaliMetni(e, dil).baslik));
for (const href of Object.keys(EKRAN_PARA_SINIFI)) if (CEVRILMIS_EKRAN.test(href)) hataKaydet(paraReddi(href));

/**
 * Kapsamın ekran koşulu (tip ve para birimi), isteğin kişisiyle: şubelerle sınırlı yöneticinin "Tümü"sünde ve online kanalında
 * kendi açık fiziksel şubelerinden (docs/ROLLER.md). Öbür hesaplarda kapsamSubeTipi ve kapsamParaBirimi'nin kendisi
 */
export function kisininKapsamTipi(scope: BranchScope, branches: readonly BranchRow[]): SubeTipi | null {
  return kapsamSubeTipi(scope, branches, kapsamliKisiOf() !== null);
}

export function kisininKapsamParasi(scope: BranchScope, branches: readonly BranchRow[]): string | null {
  return kapsamParaBirimi(scope, branches, kapsamliKisiOf() !== null);
}

/** İsteğin seçili şubesinin tipi; "Tümü"de, online kanalda ve istek dışında (cron, betik) null */
export async function seciliSubeTipi(): Promise<SubeTipi | null> {
  return kisininKapsamTipi(await currentBranchScope(), await listBranches());
}

/**
 * Sayfanın açıklama ve örneklerinin sözü (docs/DIL.md › Mağazanın sözü): kapsamın iş yeri, kişinin gördüğü şubelerle.
 * `kapsam`: sayfa verisini `withBranchScope(k, …)` ile okuyorsa aynı kapsam
 */
export async function sayfaIsYeri(kapsam?: BranchScope): Promise<IsYeri> {
  const branches = await gorunurKutuk(await listBranches());
  return kapsaminIsYeri(kapsam ?? (await currentBranchScope()), branches, kapsamliKisiOf() !== null);
}

/** İsteğin seçili şubesinin para birimi (P3); "Tümü"de, online kanalda ve istek dışında null */
export async function seciliParaBirimi(): Promise<string | null> {
  return kisininKapsamParasi(await currentBranchScope(), await listBranches());
}

/** `branchId` verilirse o şubenin, verilmezse seçili kapsamın para birimi */
async function paraBirimiOf(branchId?: string | null): Promise<string | null> {
  return branchId ? kisininKapsamParasi(branchId, await listBranches()) : await seciliParaBirimi();
}

/** `branchId` verilirse o şubenin, verilmezse seçili kapsamın tipi */
async function tipOf(branchId?: string | null): Promise<SubeTipi | null> {
  return branchId ? kisininKapsamTipi(branchId, await listBranches()) : await seciliSubeTipi();
}

/**
 * Ekranın eylemi para birimince reddedilir mi (P3): reddedilirse metin ("Aylık harcamalar bu şubenin para biriminde
 * henüz kullanılamıyor"), yoksa null. `branchId` verilirse (formun şubesi) o şubenin, verilmezse seçili şubenin para
 * birimine bakılır. "Tümü", online kanal ve Türk lirasıyla çalışan şube serbest. Şubenin tipi de geçer: mağazada sınıfı
 * başka olan ekran (KP-56: Bugün mağazada parasız) sayfanın kapısıyla aynı sonucu verir
 */
export async function paraKapaliHatasi(href: string, branchId?: string | null): Promise<string | null> {
  return ekranParadaAcik(href, await paraBirimiOf(branchId), await tipOf(branchId)) ? null : paraKapaliHatasiMetni(href);
}

/**
 * Ekranın adı `dil`de: şube tipine bağlı ekranın kendi adı (kapalı ekranın kartındaki; alt sayfası da onu taşır), öbüründe
 * menüdeki ad. İngilizce menüde adı olmayan alt sayfa (ürün kartı, cari hesap) üst ekranının adını alır
 */
export function ekranAdi(href: string, dil: Dil): string {
  const e = tipliEkran(href);
  if (e) return dil === "en" ? e.en : e.ad;
  const ad = ekranParaKaydi(href)?.ad;
  const ust = href.slice(0, href.lastIndexOf("/"));
  if (!ad) return ust.startsWith("/panel/") ? ekranAdi(ust, dil) : "";
  if (dil === "tr" || navAdi(ad, "en") !== ad || !ust.startsWith("/panel/")) return navAdi(ad, dil);
  return ekranAdi(ust, dil);
}

/** Eylemin para reddi iki dilde; ekranın İngilizce adı menüdeki ad (tipli ekranın kendi İngilizcesi aynıdır) */
function paraReddi(href: string): DilliMetin {
  const ad = ekranParaKaydi(href)?.ad;
  const en = tipliEkran(href)?.en ?? (ad && navAdi(ad, "en") !== ad ? navAdi(ad, "en") : kararHata.en.buEkran);
  return { tr: paraKapaliHatasiMetni(href), en: kararHata.en.ekranParadaKapali(en) };
}

/**
 * Tutar yazan eylemin başı (P3): şubenin para biriminde ekran kapalıysa UserError (attempt metni kullanıcıya verir).
 * Tipe bağlı olmayan ekranın eylemi bunu çağırır (orada ekranAcikOlmali ile aynı sonucu verir); tipe bağlı ekranın
 * eylemi ekranAcikOlmali'yi çağırır (iki boyut birden)
 */
export async function paraAcikOlmali(href: string, branchId?: string | null): Promise<void> {
  if (await paraKapaliHatasi(href, branchId)) throw new UserError(paraReddi(href));
}

/**
 * Ekranın eylemi reddedilir mi: reddedilirse metin ("Hammaddeler bu şubede kullanılmıyor"; para birimince kapalıysa
 * paraKapaliHatasi'nin metni), yoksa null. `branchId` verilirse (formun şubesi: sayım, Şube ayarları'nın kartı) o
 * şubenin tipine, verilmezse seçili şubenin tipine bakılır. Kütükte olmayan şube ve "Tümü" serbest (asıl doğrulamayı
 * eylemin kendisi yapar)
 */
export async function ekranKapaliHatasi(href: string, branchId?: string | null): Promise<string | null> {
  const e = tipliEkran(href);
  if (e) {
    const tip = await tipOf(branchId);
    if (!ekranTipteAcik(href, tip)) return `${e.ad} bu şubede kullanılmıyor`;
  }
  return paraKapaliHatasi(href, branchId);
}

/** Ekranın veri yazan eylemlerinin başı: şubenin tipinde ya da para biriminde ekran kapalıysa UserError (attempt metni kullanıcıya verir) */
export async function ekranAcikOlmali(href: string, branchId?: string | null): Promise<void> {
  const err = await ekranKapaliHatasi(href, branchId);
  if (!err) return;
  const e = tipliEkran(href);
  throw new UserError(e && err === tipKapaliMetni(e, "tr").baslik ? ikiDilde((dil) => tipKapaliMetni(e, dil).baslik) : paraReddi(href));
}

/**
 * Ekranın açık olduğu etkin şubeler (kapalı ekranın "şu şubelerde açık" düğmeleri), kütüğün sırasıyla: ekran şubenin
 * tipinde ve para biriminde açık VE şube özelliğine bağlıysa (Komisyon & hakediş: yemek kartı; src/components/panel/nav.ts
 * FEATURE_SCREENS) özelliği o şubede açık. Düğme hiçbir zaman başka bir "bu şubede kullanılmıyor" ekranına götürmez
 */
export function ekranAcikSubeler(href: string, branches: readonly BranchRow[]): BranchRow[] {
  return tillBranches(branches).filter((b) => screenFeatureOn(href, branchFeatures(b), b, b.currency));
}
