import "server-only";

import { ALL_BRANCHES, type BranchScope, tumuMu } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { istekBasligi } from "@/lib/istek-gorunumu";
import { ozetBolumuAcik } from "@/lib/ozet-para";
import { approvalsDigestBox, groupApprovalsDigestBox } from "@/lib/staff-requests";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { opsDigestLines, pastCountDigestLines } from "@/server/bell/ops";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { regroupable, type DigestExtraLoad } from "@/server/notify/digest-template";

import { isteklerinSubeleri, requestsInScope, silinenSubeIstekleriniDusur } from "./branch";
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
 * sayımı. Tükendi satırı bütün kafelerindir (sitenin sözleşmesinde şube yok). Silinenler'deki şubenin istekleri yok
 * (`silinenSubeIstekleri`). Mağazanın ve yurt dışı şubesinin e-postasında (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı)
 * yalnız kendi istekleri: kafelerin Tükendi satırı ve şubesi bilinmeyen istek girmez; Sayım satırı ekranı açıksa
 */
export async function loadApprovalsDigest(now = new Date(), scope: BranchScope = ALL_BRANCHES, dil: Dil = "tr"): Promise<DigestExtraLoad | null> {
  const branches = await listBranches();
  const sube = tumuMu(scope) ? undefined : branches.find((b) => b.id === scope);
  const ayri = sube !== undefined && kimlikZorunlu(sube);
  const [all, ops, count] = await Promise.all([
    pendingRequests(getDb(), { now }),
    ayri ? [] : opsDigestLines(now, dil),
    ayri && !ozetBolumuAcik("/panel/sayim", sube) ? { lines: [], href: null } : pastCountDigestLines(now, scope, dil),
  ]);
  // Şubenin istekleri: şube konudan ya da yükten okunur (src/server/staff-requests/branch.ts); satırın metni yine başlık ve ad.
  // Silinenler'deki şubenin istekleri hiçbir alıcıya gitmez
  const live = await silinenSubeIstekleriniDusur(getDb(), all);
  // yönetici-kapsamı: sube genel "Tümü" süzülmez; kapsamlı yöneticinin kümesi requestInScope ile süzülür
  const inScope = scope === ALL_BRANCHES ? live : await requestsInScope(getDb(), live, scope);
  // İsteğin şubesi yalnız ayrı şube varken okunur (kendi e-postası var: isteği kafelerin haberi sayılmaz)
  const branchOf = branches.some(kimlikZorunlu) ? await isteklerinSubeleri(getDb(), inScope) : new Map<number, string | null>();
  const rows = ayri ? inScope.filter((r) => branchOf.get(r.id) === scope) : inScope;
  // Saklanan başlık Türkçe; İngilizce kutuda tür ve gün (src/lib/istek-gorunumu.ts)
  const facts = { rows: rows.map((r) => ({ ...r, title: istekBasligi(r, dil) })), ops, count };
  const box = approvalsDigestBox(facts, now, dil);
  // Birden çok şubeli grupta kutu bütün şubelerin isteklerinden yeniden kurulur (sayılar toplamın, tekrarsız)
  return box ? { box, logKeys: [], regroup: regroupable(facts, (all) => groupApprovalsDigestBox(all, now, dil), (f, ids) => ({ ...f, rows: f.rows.filter((r) => !ids.has(branchOf.get(r.id) ?? "")) })) } : null;
}

