import "server-only";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import { num } from "@/lib/format";
import { approvalsDigestLines } from "@/lib/staff-requests";
import { opsDigestLines, pastCountDigestLines } from "@/server/bell/ops";
import { getDb } from "@/server/db";
import type { DigestExtraLoad } from "@/server/notify/digest-template";

import { requestsInScope } from "./branch";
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
 * sayımı. Tükendi satırı bütün şubelerindir (sitenin sözleşmesinde şube yok)
 */
export async function loadApprovalsDigest(now = new Date(), scope: BranchScope = ALL_BRANCHES): Promise<DigestExtraLoad | null> {
  const [all, ops, count] = await Promise.all([pendingRequests(getDb(), { now }), opsDigestLines(now), pastCountDigestLines(now, scope)]);
  // Şubenin istekleri: şube konudan ya da yükten okunur (src/server/staff-requests/branch.ts); satırın metni yine başlık ve ad
  const rows = scope === ALL_BRANCHES ? all : await requestsInScope(getDb(), all, scope);
  const lines = [...approvalsDigestLines(rows, now), ...ops, ...count.lines];
  if (!lines.length) return null;
  const n = rows.length;
  const onlyCount = !ops.length && count.lines.length > 0;
  return {
    box: n
      ? {
          title: "Onay bekleyenler",
          lines,
          href: "/panel/onaylar",
          link: "Onaylar'da aç",
          subjectPart: `${num(n)} istek onay bekliyor`,
          headline: n === 1 ? "1 personel isteği onay bekliyor" : `${num(n)} personel isteği onay bekliyor`,
        }
      : onlyCount
        ? { title: "Stok sayımı", lines, href: count.href ?? "/panel/sayim", link: "Sayımı aç", subjectPart: null, headline: null }
        : { title: count.lines.length ? "Operasyon" : "Personelden", lines, href: "/panel/bugun", link: "Bugün'ü aç", subjectPart: null, headline: null },
    logKeys: [],
  };
}

