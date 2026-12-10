import "server-only";

import { screenFeatureOn } from "@/components/panel/nav";
import { branchFeatures, kapsamSubeTipi } from "@/lib/branch-features";
import { type BranchRow, tillBranches } from "@/lib/branches";
import { ekranTipteAcik, type SubeTipi, tipliEkran } from "@/lib/sube-tipi";

import { currentBranchScope } from "./branch-scope";
import { listBranches } from "./branches";
import { UserError } from "./user-error";

/*
 * Şube tipine bağlı ekranların sunucudaki kapısı (KP-10; kural src/lib/sube-tipi.ts TIPLI_EKRANLAR, docs/SUBE.md › Şube
 * tipine göre ekranlar). Menü istemcide süzer; adresle açılan ekran "Bu şubede kullanılmıyor" der
 * (src/components/panel/tip-kapisi.tsx) ve ekranın veri yazan eylemleri seçili şube o tipteyken reddedilir. "Tümü",
 * online kanal ve kafe Türkiye şubeleri (Tuzla, Marina) seçiliyken hiçbir şey değişmez: tip null ya da koşul tutar.
 */

/** İsteğin seçili şubesinin tipi; "Tümü"de, online kanalda ve istek dışında (cron, betik) null */
export async function seciliSubeTipi(): Promise<SubeTipi | null> {
  return kapsamSubeTipi(await currentBranchScope(), await listBranches());
}

/**
 * Ekranın eylemi reddedilir mi: reddedilirse metin ("Hammaddeler bu şubede kullanılmıyor"), yoksa null. `branchId`
 * verilirse (formun şubesi: sayım, Şube ayarları'nın kartı) o şubenin tipine, verilmezse seçili şubenin tipine bakılır.
 * Kütükte olmayan şube ve "Tümü" serbest (asıl doğrulamayı eylemin kendisi yapar)
 */
export async function ekranKapaliHatasi(href: string, branchId?: string | null): Promise<string | null> {
  const e = tipliEkran(href);
  if (!e) return null;
  const tip = branchId ? kapsamSubeTipi(branchId, await listBranches()) : await seciliSubeTipi();
  return ekranTipteAcik(href, tip) ? null : `${e.ad} bu şubede kullanılmıyor`;
}

/** Ekranın veri yazan eylemlerinin başı: şubenin tipinde ekran kapalıysa UserError (attempt metni kullanıcıya verir) */
export async function ekranAcikOlmali(href: string, branchId?: string | null): Promise<void> {
  const err = await ekranKapaliHatasi(href, branchId);
  if (err) throw new UserError(err);
}

/**
 * Ekranın açık olduğu etkin şubeler (kapalı ekranın "şu şubelerde açık" düğmeleri), kütüğün sırasıyla: ekran şubenin
 * tipinde açık VE şube özelliğine bağlıysa (Komisyon & hakediş: yemek kartı; src/components/panel/nav.ts FEATURE_SCREENS)
 * özelliği o şubede açık. Düğme hiçbir zaman başka bir "bu şubede kullanılmıyor" ekranına götürmez
 */
export function ekranAcikSubeler(href: string, branches: readonly BranchRow[]): BranchRow[] {
  return tillBranches(branches).filter((b) => screenFeatureOn(href, branchFeatures(b), b));
}
