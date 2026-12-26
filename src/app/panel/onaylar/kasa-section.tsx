import { Suspense } from "react";

import type { IsYeri } from "@/lib/branch-features";
import { closedEvidenceText } from "@/lib/closed-days";
import { onayKasaMetin } from "@/lib/onaylar-kasa-metin";
import { can } from "@/lib/roles";
import { siteBranchOf } from "@/lib/site-sales/calc";
import { isTuruOf } from "@/lib/sube-tipi";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { cashOutCategories } from "@/server/data/cash-outs";
import { cashCounters } from "@/server/data/cash-reports";
import { loadCashRequestQueue } from "@/server/data/cash-requests";
import { istekDili } from "@/server/dil";
import { sayfaIsYeri } from "@/server/ekran-tipi";
import { fetchSiteDayCounts } from "@/server/site-sales/sync";

import { KasaRequestCards } from "./kasa-cards";

/**
 * Onaylar › Kasa (docs/ONAYLAR.md; plan docs/planlar/personel-yetki.md §2.3, §2.6, §2.7, §2.9): kasa düzeltmesi ve
 * silmesi, geç kasa raporu, kasadan çıkan, fotoğraf kaldırma ve kapalı gün kartları, `#istek-<id>`, en eski gün önce.
 * Kapalı gün kartının site sayıları kart başına ayrı bir Suspense'te sorulur (site yavaşsa sayfa beklemez). Bekleyen
 * kasa isteği yoksa bölüm çizilmez. Tek şube seçiliyken yalnız o şubenin istekleri (şube kapsamı C P1-1; "Tümü"de kart
 * şubesini adıyla söyler).
 */
export async function KasaRequests() {
  // Yönetici ve müdür (docs/ROLLER.md): müdürün kapsamı şubesine kilitli; şubesi bilinmeyen kart da müdüre gösterilmez
  const me = await requireCan("onay", "sube");
  const m = onayKasaMetin(await istekDili());
  // Kategori seçicisi: müdüre personelin kategorileri (maaş, kira yöneticinin; sunucu da reddeder, writeCashOut). Kartlar
  // da müdüre yöneticinin kategorisinin adını taşımaz (kart tarayıcıya bütünüyle gider; cashOutCards)
  const allCategories = can(me.role, "kategori.tum");
  const [cards, categories] = await Promise.all([
    // yönetici-kapsamı: sube `strict` müdürün kuralı; sınırlı yöneticinin kartları kapsamla süzülür (istekKapsamda)
    loadCashRequestQueue(undefined, await currentBranchScope(), me.role !== "admin", allCategories, await istekDili()),
    cashOutCategories(allCategories ? "admin" : "staff"),
  ]);
  if (!cards.length) return null;
  // "Kasayı sayan" seçeneği kartın kasasınınki (şube ayrımı, 27 Kasım 2026; kasa formu gibi `cashCounters(şube)`): önceden
  // Onaylar'ın geç rapor kartı bütün şubelerin personelini sunuyordu. Kasası bilinmeyen kartta (tek kasa) herkes
  const lateBranches = [...new Set(cards.flatMap((c) => (c.kind === "kasa-gec" ? [c.branch?.id ?? ""] : [])))];
  const counters = Object.fromEntries(await Promise.all(lateBranches.map(async (b) => [b, await cashCounters(b || undefined)] as const)));
  const siteSlots = Object.fromEntries(
    cards.flatMap((c) =>
      // Sitede karşılığı olmayan şubede (mağaza, yurt dışı) sorulacak sipariş yok
      c.kind === "kapali-gun" && siteBranchOf(c.branchId)
        ? [
            [
              c.id,
              <Suspense key={c.id} fallback={<p className="text-ink-mute">{m.siteninOGunkuSiparisleri}</p>}>
                <ClosedDaySite day={c.date} branchId={c.branchId} />
              </Suspense>,
            ],
          ]
        : [],
    ),
  );
  // Kartın sözü kendi şubesinin, şubesi yazılmayan kartta (tek şube) sayfanın iş yerine göre (docs/DIL.md › Mağazanın sözü).
  // İstemciye yalnız kartın sonucu gider: kişinin görmediği şubelerin kimlikleri gitmez
  const [subeler, sayfaninki] = await Promise.all([listBranches(), sayfaIsYeri()]);
  const magazalar = new Set(subeler.filter((b) => isTuruOf(b.businessType) === "perakende").map((b) => b.id));
  const isYerleri = Object.fromEntries(
    cards.map((c): [number, IsYeri] => {
      const sube = c.kind === "kapali-gun" ? c.branchId : c.branch?.id;
      return [c.id, sube ? (magazalar.has(sube) ? "magaza" : "kafe") : sayfaninki];
    }),
  );
  return <KasaRequestCards cards={cards} counters={counters} categories={categories.map((c) => ({ id: c.id, name: c.name }))} siteSlots={siteSlots} isYerleri={isYerleri} />;
}

/** Sitenin o günkü, bildirilen şubenin sipariş sayıları (tutar yok); site okunamazsa bilgi satırı */
async function ClosedDaySite({ day, branchId }: { day: string; branchId: string }) {
  await requireCan("onay", "sube");
  const dil = await istekDili();
  const m = onayKasaMetin(await istekDili());
  const site = await fetchSiteDayCounts(day, branchId);
  if (!site) return <p className="text-ink-mute">{m.siteninOGunkuSiparisleriOkunamadi}</p>;
  const lines = closedEvidenceText({ report: false, cashOuts: 0, waste: 0, checklists: 0, karaoke: 0, staffWrites: 0, zGap: null, opening: null, site }, dil);
  if (!lines.red.length && !lines.info.length) return <p className="text-ink-soft">{m.sitedeOGunKafe}</p>;
  return (
    <ul className="space-y-1">
      {lines.red.map((x) => (
        <li key={x} className="font-medium text-bad">
          {x}
        </li>
      ))}
      {lines.info.map((x) => (
        <li key={x} className="text-ink-soft">
          {x}
        </li>
      ))}
    </ul>
  );
}
