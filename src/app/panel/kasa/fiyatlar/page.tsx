import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { KasaText } from "@/components/panel/kasa-text";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { PosChecklist } from "@/components/panel/pos-checklist";
import { EkranBasligi, EkranKapisi } from "@/components/panel/tip-kapisi";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { requireCan } from "@/server/auth/dal";
import { loadMyPosMarks, loadStaffPosList } from "@/server/data/pos-staff";
import { loadTillScopes } from "@/server/data/till-scope";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { kasaMetin } from "@/app/panel/kasa/metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kasaMetin(dil).fiyatlar.kasadakiFiyatlar);

/**
 * Personelin Kasadaki fiyatlar listesi (dalga 10 §2.2; docs/FIYATLAR.md): ModPOS'ta değişecek satış fiyatları, tek tek
 * işaretlenir (onaysız; her işaret kişinin adıyla kayıtlı, geri alınabilir). Okumalar personelin sabit sütunlu
 * yükleyicisinden (src/server/data/pos-staff.ts): kaynak, değiştiren kişi, not ve maliyet yok. Yönetici bu adresi açarsa
 * Ürünler › Fiyatlar › Kasaya işle'ye gider. AsilPOS'a geçiş gününden itibaren (src/lib/asilpos/kasa.ts tillScope) liste
 * yok: AsilPOS'ta ürün fiyatını yönetici değiştirir (Bugün ve zil de personele bu görevi vermez); son işaretleri yine
 * geri alınabilir.
 */
export default function StaffPosPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: liste okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = kasaMetin(dil);
  return (
    <>
      <EkranBasligi path="/panel/kasa/fiyatlar">
        <PageHeader dil={dil} path="/panel/kasa/fiyatlar" role="staff" title={m.fiyatlar.kasadakiFiyatlar} description={<KasaText modpos={m.fiyatlar.buFiyatlarPaneldeDegisti} asilpos={m.fiyatlar.asilposMenudekiFiyatlariSiteden} />} />
      </EkranBasligi>
      <Suspense fallback={<PageSkeleton rows={6} />}>
        <EkranKapisi path="/panel/kasa/fiyatlar">
          <StaffPosContent />
        </EkranKapisi>
      </Suspense>
    </>
  );
}

async function StaffPosContent() {
  const dil = await istekDili();
  const m = kasaMetin(dil);
  // Yalnız yazabilen rol (işaretleme yazar; proxy de döndürür)
  const me = await requireCan("kayit.yaz", "sube");
  // yönetici-kapsamı: sube yönetici Fiyatlar'a gider
  if (me.role === "admin") redirect("/panel/urunler/fiyatlar?sekme=kasa");
  const now = new Date();
  // Kasa şube başınadır (şube kapsamı A3): seçili şubenin (kilitli personelde kendi şubesinin) kasası; "Tümü"de birden çok
  // kasa açıkken her kasa ayrı liste
  const tills = await loadTillScopes(undefined, now);
  const lists = await Promise.all(
    tills.map(async (scope) => {
      const [items, mine] = await Promise.all([scope.asilpos ? [] : loadStaffPosList(scope), loadMyPosMarks(me.id, now, scope.branchId)]);
      return { scope, items, mine };
    }),
  );
  return (
    <div className="space-y-4">
      {lists.length ? null : <EmptyState title={m.fiyatlar.kanalinKasasiYok} description={m.fiyatlar.kasadakiFiyatlarSubelerin} />}
      {lists.map(({ scope, items, mine }) => (
        <PosChecklist key={scope.branchId} staff items={items} mine={mine} kasa={scope.kasa} branchId={scope.branchId} branchName={scope.name} />
      ))}
    </div>
  );
}
