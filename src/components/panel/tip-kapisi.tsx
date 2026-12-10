import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { kapsamSubeTipi } from "@/lib/branch-features";
import { ekranTipteAcik, tipliEkran } from "@/lib/sube-tipi";
import { branchScope } from "@/server/branch-scope";
import { ekranAcikSubeler } from "@/server/ekran-tipi";

import { FeatureOff } from "./feature-off";

/**
 * Şube tipine bağlı ekranın kapısı (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde ekran kapalıysa
 * "Hammaddeler bu şubede kullanılmıyor" kartı (açık olduğu şubelerin düğmeleriyle; FeatureOff), değilse null. Sayfa
 * başlığını kendisi çizer, kartı onun altına koyar. "Tümü"de ve kafe Türkiye şubesinde her zaman null
 */
export async function tipKapisi(path: string, opts: { admin: boolean }): Promise<ReactNode | null> {
  const e = tipliEkran(path);
  if (!e) return null;
  const view = await branchScope();
  const tip = kapsamSubeTipi(view.scope, view.branches);
  if (ekranTipteAcik(path, tip)) return null;
  const neden = e.kosul.isTurleri && e.kosul.ulkeler ? "Kafe şubelerinde ve Türkiye'de kullanılır." : e.kosul.isTurleri ? "Kafe şubelerinde kullanılır." : "Türkiye'deki şubelerde kullanılır.";
  return (
    <Card>
      <FeatureOff title={`${e.ad} bu şubede kullanılmıyor`} path={path} on={ekranAcikSubeler(path, view.branches)} locked={view.locked} admin={opts.admin} emptyText={neden} />
    </Card>
  );
}
