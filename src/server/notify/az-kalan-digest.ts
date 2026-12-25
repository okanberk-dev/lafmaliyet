import "server-only";

import { inArray } from "drizzle-orm";

import { haberGunlukAnahtari, haberKutusu, type AzKalanHaberi } from "@/lib/az-kalan-haberi";
import { branchFeatures } from "@/lib/branch-features";
import { ALL_BRANCHES, kapsamIcerir } from "@/lib/branches";
import { magazaEkraniAcik } from "@/lib/perakende/magaza-ekranlari";
import { listBranches } from "@/server/branches";
import { defterAzKalanlari } from "@/server/data/defter-az-kalan";
import { getDb, schema as s, type DB } from "@/server/db";
import { magazaAzKalanlari } from "@/server/perakende/az-kalan-haberi";

import { regroupable, type DigestExtraCtx, type DigestExtraLoad } from "./digest-template";

const HABER_YOK: ReadonlySet<string> = new Set();

/**
 * Sabah e-postasının azalan ürünler kutusu (src/server/notify/digest-extras.ts; docs/BILDIRIMLER.md › Azalan ürünler): e-postanın
 * kapsamındaki stoğu açık mağazalar ve sürekli stoğu açık kafeler, şube başına bir satır. Yalnız daha önce bildirilmemiş haber:
 * anahtar notification_log'da; yeni bir ürün azalana ya da düzelen yeniden azalana kadar ertesi sabah yinelenmez. Yeni haber yoksa
 * null (e-postanın baytları aynı). Yalnız okur: kaydı kasanın özeti ve sabah işi ilerletir. Miktar ve para yazılmaz
 */
export async function loadAzKalanDigest(ctx: Omit<DigestExtraCtx, "preview">, db: DB = getDb(), now = new Date()): Promise<DigestExtraLoad | null> {
  const subeler = (await listBranches(db)).filter((b) => b.active && !b.deletedAt && kapsamIcerir(ctx.scope ?? ALL_BRANCHES, b.id));
  const [defterler, magazalar] = await Promise.all([
    defterAzKalanlari(subeler, db, now),
    magazaAzKalanlari(
      db,
      subeler.filter((b) => magazaEkraniAcik(branchFeatures(b), b)),
    ),
  ]);
  // Mağazanın yanıtındaki satırlar (miktar) e-postaya taşınmaz
  const sira = new Map(subeler.map((b, i) => [b.id, i]));
  const haberler: AzKalanHaberi[] = [...defterler, ...magazalar.map(({ satirlar: _, ...h }) => h)].sort((a, b) => sira.get(a.subeId)! - sira.get(b.subeId)!);
  if (!haberler.length) return null;
  const adli = haberler.map((h) => ({ h, key: (ctx.logKey ?? ((k: string) => k))(haberGunlukAnahtari(h)) }));
  const giden = new Set((await db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(inArray(s.notificationLog.key, adli.map((x) => x.key)))).map((r) => r.key));
  const yeni = adli.filter((x) => !giden.has(x.key) && !(ctx.gitmis ?? HABER_YOK).has(x.key));
  const dil = ctx.dil ?? "tr";
  const box = haberKutusu(yeni.map((x) => x.h), dil);
  if (!box) return null;
  return {
    box,
    logKeys: yeni.map((x) => x.key),
    regroup: regroupable(
      yeni.map((x) => x.h),
      (hepsi) => haberKutusu(hepsi.flat(), dil),
      (h, ids) => h.filter((x) => !ids.has(x.subeId)),
    ),
  };
}
