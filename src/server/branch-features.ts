import "server-only";

import { eq, sql } from "drizzle-orm";

import { profilDegisiyor } from "@/lib/asilpos/profil";
import { type BranchFeature, branchFeatures, featureBranches, featureChangeError, featureLabel, featureOffText, staffFeatureError, withFeature } from "@/lib/branch-features";
import { sortBranches } from "@/lib/branches";
import { magazaDiliCoz } from "@/lib/dil";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { ozellikRet } from "@/lib/ozellik-metin";
import { magazaKilidi } from "@/lib/perakende/magaza-yetkileri";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { KAPSAM_METINLERI, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requestUser } from "@/server/auth/istek-kullanicisi";
import { gorunurSubeler, staffBranchLock } from "@/server/branch-scope";
import { logSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { rafOzelligiIsareti } from "@/server/perakende/raf-yeri";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { UserError } from "@/server/user-error";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Şubenin bir özelliğini açar ya da kapatır (şube kapsamı B6; docs/SUBE.md › Şube özellikleri). Çağıranın işleminde:
 * özellik kilidi alınır, kütük işlemin içinden okunur, kural (`featureChangeError`: online kanalın özelliği yok, karaoke
 * tek şubede, şubenin tipinde olmayan özellik yok) denetlenir, satır yazılır ve işlem geçmişine "Şube özelliği" düşer. İki sekme aynı anda karaokeyi iki
 * şubede açamaz: ikincisi kilidi bekler, kütüğü yeniden okur ve reddedilir. Değişiklik yoksa yazmaz. Kasaya giden profil
 * değişiyorsa (varsayılan dışı şubede profile giren özellik) profilin damgası da yazılır. Mağazada stok ya da iç depolar değişirse
 * kasaya giden son bilinen yerler de değişir: menü işareti aynı işlemde oynar (kafede ek yazım yok).
 */
export async function setBranchFeatureTx(
  tx: Tx,
  d: { branchId: string; feature: BranchFeature; on: boolean },
  me: { id?: number; name: string },
): Promise<{ features: BranchFeature[]; changed: boolean }> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('branch-features'))`);
  const rows = sortBranches(
    await tx
      .select({
        id: s.branches.id,
        name: s.branches.name,
        kind: s.branches.kind,
        active: s.branches.active,
        sortOrder: s.branches.sortOrder,
        features: s.branches.features,
        // Şubenin tipi (KP-43): tipinde olmayan özellik açılamaz ve kapatılamaz (featureChangeError)
        businessType: s.branches.businessType,
        sector: s.branches.sector,
        country: s.branches.country,
        // Kasaya giden profilin öbür alanları: profil gerçekten değişiyorsa damga (profilDegisiyor)
        currency: s.branches.currency,
        locale: s.branches.locale,
      })
      .from(s.branches),
  );
  const branch = rows.find((b) => b.id === d.branchId);
  if (!branch) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
  const error = featureChangeError(branch, d.feature, d.on, rows);
  if (error) {
    // Tek şubelik özelliği (karaoke) tutan şube şubelerle sınırlı yöneticinin değilse adı söylenmez
    const kisi = kapsamliKisiOf();
    if (kisi && !featureChangeError(branch, d.feature, d.on, rows.filter((b) => yoneticiSubeyiGorur(kisi, b.id)))) {
      throw new UserError(ikiDilde((dil) => ozellikRet(dil).baskaSubede(featureLabel(d.feature, dil))));
    }
    throw new UserError(error);
  }
  const current = branchFeatures(branch);
  const next = withFeature(current, d.feature, d.on);
  if (next.length === current.length && next.every((f, i) => f === current[i])) return { features: next, changed: false };
  // Özellik varsayılan dışı şubenin kasaya giden profiline giriyorsa damgası aynı işlemde (src/lib/asilpos/profil.ts);
  // varsayılan profildeki şubenin (Tuzla, Marina) aç-kapası damga yazmaz, yanıtı değişmez
  const damga = profilDegisiyor(branch, { ...branch, features: next });
  await tx
    .update(s.branches)
    .set({ features: next, updatedAt: new Date(), ...(damga ? { profileChangedAt: new Date() } : {}) })
    .where(eq(s.branches.id, d.branchId));
  await rafOzelligiIsareti(tx, branch, { ...branch, features: next });
  await logSetting(tx, me, "Şube özelliği", `${branch.name} · ${featureLabel(d.feature)}: ${d.on ? "açıldı" : "kapatıldı"}`, d.branchId);
  return { features: next, changed: true };
}

/**
 * Özelliğin eylemi personel için kapalıysa reddeder (`staffFeatureError`): uygulama siparişi kapalı şubeye kilitli
 * personel sipariş aşaması işaretleyemez, garson çağır kapalıysa masa çağrısını "Gördüm" diye kapatamaz
 */
export async function assertStaffFeature(me: { role: string }, feature: BranchFeature): Promise<void> {
  // Şubelerle sınırlı yönetici: özellik onun şubelerinden birinde açık olmalı (kütük yalnız onun şubeleri)
  if (kapsamliKisiOf(me)) {
    if (!featureBranches(await listBranches(), feature).length) throw new UserError(ikiDilde((dil) => featureOffText(feature, dil)));
    return;
  }
  // yönetici-kapsamı: sube sınırlı yönetici yukarıda
  if (me.role === "admin") return;
  const [branches, lock] = await Promise.all([listBranches(), staffBranchLock()]);
  if (staffFeatureError(me, lock, branches, feature)) throw new UserError(ikiDilde((dil) => featureOffText(feature, dil)));
}

/**
 * Kafelerin ortak işi (reçete ve yeni ürün önerisi, sayım listesine kalem eklemek, uygulamadaki "Tükendi", site
 * siparişlerinin çekilmesi) mağazaya ya da yurt dışı şubesine kilitli hesaba ve şubelerinde açık kafe olmayan sınırlı
 * yöneticiye kapalı: ekranı orada yok, sunucu da reddeder. Metin kafeyi söylemez, şubenin dilinde. Öbür hesaplarda null
 */
export async function magazaHesabinaKapali(): Promise<string | null> {
  const { kutuk, kilit, subeler, kapsamli } = await gorunurSubeler();
  if (kapsamli) return subeler.some((b) => b.kind === "fiziksel" && !kimlikZorunlu(b)) ? null : KAPSAM_METINLERI[kapsamli.dil].YAZIM;
  if (!magazaKilidi(kutuk, kilit)) return null;
  return KAPSAM_METINLERI[magazaDiliCoz(await requestUser().then((u) => u ?? {}), kutuk.find((b) => b.id === kilit)?.locale)].YAZIM;
}

/** `magazaHesabinaKapali`'nın eylem hâli: kapalıysa UserError */
export async function kafeIsiKapisi(): Promise<void> {
  const kapali = await magazaHesabinaKapali();
  if (kapali) throw new UserError(kapali);
}
