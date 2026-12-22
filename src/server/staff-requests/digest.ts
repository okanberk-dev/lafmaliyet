import "server-only";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import { approvalsDigestBox, groupApprovalsDigestBox } from "@/lib/staff-requests";
import { opsDigestLines, pastCountDigestLines } from "@/server/bell/ops";
import { getDb } from "@/server/db";
import { regroupable, type DigestExtraLoad } from "@/server/notify/digest-template";

import { requestsInScope, silinenSubeIstekleriniDusur } from "./branch";
import { pendingRequests } from "./core";

/**
 * Sabah e-postasının "Onay bekleyenler" kutusu (src/server/notify/digest-extras.ts; docs/ONAYLAR.md): bekleyen personel
 * istekleri (sayı, en eskisinin beklediği, istek başına başlık ve isteyenin adı), operasyonun bilgi satırları
 * (opsDigestLines; ör. personelin tükendi yaptığı ürünler) ve ilk 10 günde geçen ayın yarım sayımı (pastCountDigestLines).
 * Personelin isteklerinde tutar yok. Karar verilene kadar her sabah listelenir; bir şey yoksa kutu yok (e-posta kutusuz
 * hâliyle aynı). Bekleyen istek yokken başlık satırların kaynağını söyler: yalnız personelin satırları "Personelden",
 * yalnız sayım "Stok sayımı" (o ayın sayımına götürür), karışıksa "Operasyon". (ModPOS kasa föyünün satırları canlı
 * bağlantıyla birlikte kaldırıldı; docs/planlar/modpos-kaldirma.md.)
 * `scope`: şubeye bağlı alıcının e-postası (şube kapsamı C P1-11): yalnız o şubenin istekleri (`requestBranches`) ve
 * sayımı. Tükendi satırı bütün şubelerindir (sitenin sözleşmesinde şube yok). Silinenler'deki şubenin istekleri yok
 * (`silinenSubeIstekleri`)
 */
export async function loadApprovalsDigest(now = new Date(), scope: BranchScope = ALL_BRANCHES): Promise<DigestExtraLoad | null> {
  const [all, ops, count] = await Promise.all([pendingRequests(getDb(), { now }), opsDigestLines(now), pastCountDigestLines(now, scope)]);
  // Şubenin istekleri: şube konudan ya da yükten okunur (src/server/staff-requests/branch.ts); satırın metni yine başlık ve ad.
  // Silinenler'deki şubenin istekleri hiçbir alıcıya gitmez
  const live = await silinenSubeIstekleriniDusur(getDb(), all);
  // yönetici-kapsamı: sube genel "Tümü" süzülmez; kapsamlı yöneticinin kümesi requestInScope ile süzülür
  const rows = scope === ALL_BRANCHES ? live : await requestsInScope(getDb(), live, scope);
  const facts = { rows, ops, count };
  const box = approvalsDigestBox(facts, now);
  // Birden çok şubeli grupta kutu bütün şubelerin isteklerinden yeniden kurulur (sayılar toplamın, tekrarsız)
  return box ? { box, logKeys: [], regroup: regroupable(facts, (all) => groupApprovalsDigestBox(all, now)) } : null;
}

