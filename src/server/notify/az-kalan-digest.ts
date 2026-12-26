import "server-only";

import { haberGunlukAnahtarlari, haberKutusu } from "@/lib/az-kalan-haberi";
import { branchFeatures } from "@/lib/branch-features";
import { ALL_BRANCHES, kapsamIcerir } from "@/lib/branches";
import { magazaEkraniAcik } from "@/lib/perakende/magaza-ekranlari";
import { gonderilmisHaberler } from "@/server/az-kalan-durumu";
import { listBranches } from "@/server/branches";
import { defterAzKalanlari } from "@/server/data/defter-az-kalan";
import { getDb, type DB } from "@/server/db";
import { magazaAzKalanlari } from "@/server/perakende/az-kalan-haberi";

import { regroupable, type DigestExtraCtx, type DigestExtraLoad } from "./digest-template";

const HABER_YOK: ReadonlySet<string> = new Set();

/**
 * Sabah e-postasının azalan ürünler kutusu (src/server/notify/digest-extras.ts; docs/BILDIRIMLER.md › Azalan ürünler): e-postanın
 * kapsamındaki stoğu açık mağazalar ve sürekli stoğu açık kafeler, şube başına bir satır. Yalnız gitmemiş haber numarası olan
 * şube: giden numara notification_log'da; yeni bir ürün azalana ya da düzelen yeniden azalana kadar ertesi sabah yinelenmez. Yeni
 * haber yoksa null (e-postanın baytları aynı). Giden e-posta defteri baştan okur ve söylediği numarayı kayda yazar; önizleme
 * (grupların kutuları dahil) yalnız okur. Miktar ve para yazılmaz
 */
export async function loadAzKalanDigest(ctx: DigestExtraCtx, db: DB = getDb(), now = new Date()): Promise<DigestExtraLoad | null> {
  const subeler = (await listBranches(db)).filter((b) => b.active && !b.deletedAt && kapsamIcerir(ctx.scope ?? ALL_BRANCHES, b.id));
  const [defterler, magazalar] = await Promise.all([
    defterAzKalanlari(subeler, db, now, { yaz: !ctx.preview, bastan: !ctx.preview }),
    magazaAzKalanlari(
      db,
      subeler.filter((b) => magazaEkraniAcik(branchFeatures(b), b)),
      !ctx.preview,
    ),
  ]);
  const sira = new Map(subeler.map((b, i) => [b.id, i]));
  const haberler = [...defterler, ...magazalar].sort((a, b) => sira.get(a.subeId)! - sira.get(b.subeId)!);
  if (!haberler.length) return null;
  const adli = haberler.map((h) => ({ h, keys: haberGunlukAnahtarlari(h).map((k) => ctx.logKey?.(k) ?? k) }));
  const giden = await gonderilmisHaberler(db, adli.flatMap((x) => x.keys));
  const yeni = adli
    .map(({ h, keys }) => ({ h, keys: keys.filter((k) => !giden.has(k) && !(ctx.gitmis ?? HABER_YOK).has(k)) }))
    .filter((x) => x.keys.length > 0);
  const dil = ctx.dil ?? "tr";
  const box = haberKutusu(yeni.map((x) => x.h), dil);
  if (!box) return null;
  return {
    box,
    logKeys: yeni.flatMap((x) => x.keys),
    regroup: regroupable(
      yeni.map((x) => x.h),
      (hepsi) => haberKutusu(hepsi.flat(), dil),
      (h, ids) => h.filter((x) => !ids.has(x.subeId)),
    ),
  };
}
