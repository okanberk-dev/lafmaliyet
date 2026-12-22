import { asc } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { siteScopeVisible } from "@/lib/branch-features";
import { kapsamKasalari } from "@/lib/branches";
import { requireAdmin } from "@/server/auth/dal";
import { readMenuDurumu } from "@/server/asilpos/menu";
import { readGecisRaporu } from "@/server/asilpos/menu-rapor";
import { loadKasadaVar } from "@/server/asilpos/yerel-urunler";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";

import { KasadaVar, type KasadaVarBolum } from "./kasada-var";

export const metadata: Metadata = { title: "Kasada var, panelde yok" };

const TITLE = "Kasada var, panelde yok";

function Header() {
  return (
    <PageHeader
      path="/panel/urunler/kasada"
      title={TITLE}
      description="Kasada açılmış, panelde karşılığı olmayan ürünler; panele alın ya da bağlayın."
      more="“Panele al” ürünü kasanın adı ve fiyatıyla açar ve satırlarını ona bağlar (reçetesi boş); “Bağla” aynı adlı panel ürününe bağlar. Kasaya bir şey yazılmaz, fiyat değişmez."
      actions={
        <ButtonLink href="/panel/urunler" variant="ghost" size="sm">
          <ArrowLeft size={16} aria-hidden="true" /> Ürünler
        </ButtonLink>
      }
    />
  );
}

export default function KasadaVarPage() {
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <EkranKapisi path="/panel/urunler/kasada" baslik={<PageHeader path="/panel/urunler/kasada" title={TITLE} />}>
        <KasadaVarContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function KasadaVarContent() {
  await requireAdmin("isletme");
  const db = getDb();
  const [scope, subeler] = await Promise.all([currentBranchScope(), listBranches()]);
  // Kasası olan şubeler (fiziksel, açık); şube seçiliyse yalnız o. "Tümü"de ana para birimindekiler: yabancı para birimli
  // şubenin kasa ürünü panele alınmaz ve bağlanmaz (P7; eylem de reddeder), "Tümü"de listelenmez
  const kasali = kapsamKasalari(scope, subeler);
  const ids = kasali.map((b) => b.id);
  const [listeler, categories, kipler, raporlar] = await Promise.all([
    loadKasadaVar(ids, db),
    db.select({ id: s.categories.id, name: s.categories.name }).from(s.categories).orderBy(asc(s.categories.sortOrder), asc(s.categories.id)),
    Promise.all(ids.map((id) => readMenuDurumu(db, id).then((d) => d.kaynak))),
    Promise.all(ids.map((id) => readGecisRaporu(db, id).catch(() => null))),
  ]);
  const bolumler: KasadaVarBolum[] = kasali.map((b, i) => {
    const l = listeler.find((x) => x.branchId === b.id);
    const rapor = raporlar[i];
    const raporSatirlari = (rapor?.satirlar ?? []).filter((x) => x.tur === "kasada-var").map((x) => ({ ad: x.ad, detay: x.detay, siteMenuId: x.siteMenuId }));
    return {
      branchId: b.id,
      branchName: b.name,
      liste: l ? { at: l.liste.at, alindi: l.liste.alindi, total: l.liste.total, truncated: l.liste.truncated } : null,
      satirlar: l?.satirlar ?? [],
      bagli: l?.bagli ?? 0,
      menuyeGirer: kipler[i] === "site",
      rapor: rapor && raporSatirlari.length ? { at: rapor.alindi, satirlar: raporSatirlari } : null,
    };
  });

  return (
    <>
      <Header />
      <KasadaVar bolumler={bolumler} categories={categories} siteVisible={siteScopeVisible(scope, subeler)} />
    </>
  );
}
