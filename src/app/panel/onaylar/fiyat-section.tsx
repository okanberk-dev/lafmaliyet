import { ALL_BRANCHES } from "@/lib/branches";
import { onayMetin } from "@/lib/onaylar-metin";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { bekleyenFiyatOnerileri } from "@/server/fiyat-onerileri";

import { FiyatOnerisiCards, type FiyatOnerisiKarti } from "./fiyat-cards";

/**
 * Onaylar › Fiyat önerileri (docs/ASISTAN-SES.md › Fiyat önerisi; EL1 planı §6): asistanın `fiyat_onerisi` aracıyla
 * yazılan öneriler, `#fiyat-onerileri`. Yalnız yönetici; tek şube seçiliyken o şubenin ve bütün şubeler için olanlar.
 * Kart fiyatı DEĞİŞTİRMEZ: "Ürünü aç" ürünün sayfasındaki mevcut fiyat akışına gider, "Okundu" yalnız öneriyi kapatır.
 * Bekleyen öneri yoksa bölüm çizilmez.
 */
// para-ağacı: menü fiyatı önerisi Türk lirasıyla; bölüm yabancı para birimli şubede çizilmez (page.tsx ApprovalSections)
export async function FiyatOnerileri() {
  await requireAdmin("isletme");
  const m = onayMetin(await istekDili());
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  const rows = await bekleyenFiyatOnerileri(getDb(), scope);
  if (!rows.length) return null;
  const adOf = new Map(branches.map((b) => [b.id, b.name]));
  const cards: FiyatOnerisiKarti[] = rows.map((r) => ({
    id: r.id,
    surum: r.surum,
    productId: r.productId,
    urun: r.boy === "Tek" ? r.urun : `${r.urun} ${r.boy}`, // dil-sabit: boyun kodu
    // yönetici-kapsamı: muaf önerinin kendi kapsamı (seçim değil)
    kapsam: r.kapsam === ALL_BRANCHES ? m.butunSubeler : (adOf.get(r.kapsam) ?? r.kapsam),
    oneri: r.oneri,
    mevcutFiyat: r.mevcutFiyat,
    bugunkuFiyat: r.bugunkuFiyat,
    // yönetici-kapsamı: muaf önerinin kendi kapsamı (seçim değil)
    tabanDegisti: r.kapsam === ALL_BRANCHES && Math.abs(r.bugunkuFiyat - r.mevcutFiyat) >= 0.005,
    gerekce: r.gerekce,
    kanal: r.kanal,
    requestedByName: r.requestedByName,
    updatedAt: r.updatedAt.toISOString(),
  }));
  return <FiyatOnerisiCards cards={cards} />;
}
