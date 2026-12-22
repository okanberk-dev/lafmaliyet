import "server-only";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import { ozetBolumuAcik, yabanciGunlukAnahtari, type OzetSubesi } from "@/lib/ozet-para";
import { featureHere } from "@/server/branches";
import { loadKontrolDigest } from "@/server/data/checklists";
import { loadCommissionDigest } from "@/server/data/commission";
import { getDb } from "@/server/db";
import { loadDocDigest } from "@/server/staff-docs";
import { loadApprovalsDigest } from "@/server/staff-requests/digest";

import { collectDigestExtras, DIGEST_EXTRA_EKRANI, type DigestExtrasResult, type DigestExtraSource } from "./digest-template";

/**
 * Sabah e-postasının ek kutularının kaynakları (docs/planlar/CRITIQUE2.md R11): komisyon ve hakediş (komisyon grubu),
 * dünkü kontrol listeleri (kontrol), onay bekleyen personel istekleri (dalga 10), personel belgeleri (biten ve 30 gün
 * içinde bitecek). Her grup kutusunu kendi saf modülünde kurup sınar ve buraya
 * bir satır ekler; e-postanın konusu, başlığı, düğmesi, gövdedeki yeri ve tekil anahtarı digest-template.ts'te tek
 * yerde. Kurallar:
 *
 * - `load(today, { preview })` kutuyu ya da null döner; önizlemede (`preview: true`) hiçbir şey yazmaz. Daha önce
 *   bildirilmiş olanı (notification_log'da anahtarı olan) kaynağın kendisi eler: haber yoksa null.
 * - Her kaynak en çok 4 sn (DIGEST_EXTRA_MS); hata ya da süre aşımı kutuyu düşürür, e-postayı asla bozmaz.
 * - `news: true` kutu e-postayı tek başına gönderir; `news: false` kutu yalnız zaten giden e-postaya eklenir (bugün
 *   böyle bir kaynak yok; satış tahmininin `forecast` yuvası L9'da kaldırıldı).
 * - `logKeys` ("komisyon:<uyarı>", "kontrol:<gün>") tekil anahtarın tohumuna girer ve yalnız başarılı gönderimden sonra
 *   notification_log'a yazılır. Yabancı para birimli şubenin özetinde açık olan kaynak anahtarı `ctx.logKey` ile okur ve
 *   döner (şube ekli; PN09-eksik): o e-postanın günlüğü firmaya giden e-postanınkinden ayrı.
 * - Kutunun kaydının şubesi biliniyorsa `regroupable`'a `drop` verilir: yabancı kasanın kendi kaydı Türk lirası haberi
 *   sayılmaz (extrasNewsWithout).
 *
 * Liste boşken e-posta, konusu, tekil anahtarı ve günlük satırları kutusuz hâliyle birebir aynı.
 */
export const DIGEST_EXTRA_SOURCES: DigestExtraSource[] = [
  // Dünkü kontrol listeleri: eksik liste ve sorunlar, günde bir kez (kontrol:<gün>; docs/KONTROL-LISTELERI.md)
  { key: "kontrol", news: true, load: (_today, ctx) => loadKontrolDigest(undefined, ctx.scope, ctx.logKey) },
  // Komisyon ve hakediş: geciken hakediş, %6 aşımı, komisyon dışı ücret; her uyarı bir kez (komisyon:<uyarı>; docs/KOMISYON.md).
  // Şubeye bağlı alıcının şubesinde yemek kartı kullanılmıyorsa kutu yok (şube özelliği; docs/SUBE.md › Şube özellikleri)
  {
    key: "commission",
    news: true,
    load: async (today, ctx) => ((await featureHere("yemek_karti", ctx.scope ?? ALL_BRANCHES)) ? loadCommissionDigest(today, ctx) : null),
  },
  // Onay bekleyenler: personel istekleri (başlık ve isteyenin adı, tutarsız) ve operasyonun bilgi satırları (Tükendi);
  // karar verilene kadar her sabah (docs/ONAYLAR.md)
  { key: "approvals", news: true, load: (_today, ctx) => loadApprovalsDigest(undefined, ctx.scope) },
  // Personel belgeleri (hijyen, sağlık raporu, SGK…): bitişe 30 gün kala bir kez, bitince bir kez
  // (belge:<id>:<bitiş>:30|bitti; docs/PERSONEL-BELGE.md). Şubeye bağlı alıcıya yalnız o şubenin kişileri
  { key: "staffDocs", news: true, load: (today, ctx) => loadDocDigest(getDb(), today, ctx.scope ?? ALL_BRANCHES, ctx.logKey) },
];

/**
 * Ek kutuları aynı anda yükler (her biri en çok 4 sn); asla hata fırlatmaz. `preview`: yalnız okuyan önizleme. `scope`:
 * şubeye bağlı alıcının e-postası (kontrol listeleri ve onay bekleyenler yalnız o şubenin; şube kapsamı C P1-11)
 */
export function loadDigestExtras(today: string, o: { preview?: boolean; scope?: BranchScope } = {}): Promise<DigestExtrasResult> {
  return collectDigestExtras(DIGEST_EXTRA_SOURCES, today, { preview: o.preview ?? false, scope: o.scope });
}

/**
 * İşletme geneli onun olmayan, şubelerle sınırlı yöneticinin (docs/ROLLER.md) şube e-postasının kutuları: komisyon ve hakediş
 * işletme genelinindir, girmez
 */
export function loadYalnizSubeExtras(today: string, subeId: string): Promise<DigestExtrasResult> {
  return collectDigestExtras(DIGEST_EXTRA_SOURCES.filter((src) => src.key !== "commission"), today, { preview: true, scope: subeId });
}

/**
 * Yabancı para birimli şubenin özetinin ek kutuları (PN09): yalnız o şubenin kapsamıyla ve yalnız ekranı o para biriminde
 * açık kaynaklar (bugün kontrol listeleri ve personel belgeleri; komisyon ve onaylar kapalı). Okuması önizleme gibi
 * (şube gruplarıyla aynı: branchGroupExtras). Günlük anahtarları şube ekli (yabanciGunlukAnahtari, PN09-eksik): firmaya
 * giden e-posta aynı belgeyi ya da listeyi ekli olmayan anahtarla bildirir, biri düşerse öbürü yinelemez
 */
export function loadForeignDigestExtras(today: string, sube: OzetSubesi): Promise<DigestExtrasResult> {
  const sources = DIGEST_EXTRA_SOURCES.filter((src) => ozetBolumuAcik(DIGEST_EXTRA_EKRANI[src.key], sube));
  return collectDigestExtras(sources, today, { preview: true, scope: sube.id, logKey: (key) => yabanciGunlukAnahtari(key, sube.id) });
}

/**
 * Ek kutulardan, verilen şubelerin kendi kayıtları çıkarılınca haber kalıyor mu (PN09-eksik): yabancı para birimli kasanın
 * belgesi ya da kontrol listesi o şubenin kendi e-postasıyla gider, Türk lirası şubelerinin haberi sayılmaz. Kaydın şubesini
 * bilmeyen kutu (komisyon, onay bekleyenler) olduğu gibi sayılır. Şube verilmezse `news`in kendisi
 */
export function extrasNewsWithout(r: DigestExtrasResult, branchIds: ReadonlySet<string>): boolean {
  if (!branchIds.size || !r.news) return r.news;
  return DIGEST_EXTRA_SOURCES.some((src) => {
    if (!src.news || !r.extras[src.key]) return false;
    const without = r.regroup?.[src.key]?.without;
    return without ? without(branchIds) !== null : true;
  });
}
