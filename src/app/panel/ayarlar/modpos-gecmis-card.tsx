import { FileUp } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { BranchRow } from "@/lib/branches";
import { dateTimeTR, dateTR } from "@/lib/format";
import { listModposImports } from "@/server/asilpos/modpos-gecmis";
import { getDb } from "@/server/db";

import { ModposHistoryForm, ModposHistoryUndo } from "./modpos-gecmis-client";
import { SectionCard } from "./section-card";

/**
 * Ayarlar › ModPOS geçmişi (docs/ASILPOS.md › ModPOS geçmişini içe aktarma): ModPOS Patron'un raporlarından çıkarılmış
 * gün dosyası (gunler.json) yüklenir, önizlenir, onaylanınca yazılır; yapılan içe aktarmalar listede, her biri geri
 * alınabilir. İçe aktarılan gün yalnız AsilPOS'un ModPOS dönemine gider ve en düşük önceliktir (kasa raporu > föy >
 * içe aktarılan); panelin ay rakamına, Kasa'ya ve Gelir-gider'e girmez. Yalnız yönetici (Ayarlar sayfası requireAdmin).
 * Ürün listesi buradan değil Satışlar'dan yüklenir (aylık liste).
 */
export async function ModposHistoryCard({ branches }: { branches: readonly BranchRow[] }) {
  const physical = branches.filter((b) => b.kind === "fiziksel");
  const batches = await listModposImports(getDb()).catch((e) => {
    console.error("ModPOS içe aktarmaları okunamadı", e);
    return null;
  });
  const nameOf = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  return (
    <SectionCard
      id="modpos-gecmis"
      icon={<FileUp />}
      title="ModPOS geçmişi"
      summary={batches?.length ? `${batches.length} içe aktarma` : "İçe aktarma yok"}
      description={
        <>
          ModPOS Patron&apos;dan çıkarılan günler (ciro, ödeme türleri, indirim, ödenmez, fiş, Z no, KDV) kasanın ModPOS dönemine buradan eklenir. Kasa
          raporu ya da ModPOS föyü olan günde onlar geçer; var olan kayıt değişmez. Ürün listesi aylık olarak Satışlar&apos;dan yüklenir.
        </>
      }
    >
      <CardContent className="space-y-4">
        <ModposHistoryForm branches={physical.map((b) => ({ id: b.id, name: b.name }))} />
        {batches === null ? (
          <Notice tone="bad" size="sm" title="İçe aktarmalar okunamadı; sayfayı yenileyin" />
        ) : batches.length ? (
          <div className="space-y-2">
            <p className="text-[13px] font-medium text-ink-soft">İçe aktarmalar</p>
            <ul className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
              {batches.map((b) => (
                <li key={b.batch} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">
                      {nameOf(b.branchId)} · {dateTR(b.from)} – {dateTR(b.to)} · {b.days} gün
                    </p>
                    <p className="mt-0.5 text-[13px] text-ink-mute">
                      {dateTimeTR(b.at)} · {b.by}
                      {b.fileName ? ` · ${b.fileName}` : ""}
                    </p>
                  </div>
                  <ModposHistoryUndo batch={b.batch} label={`${nameOf(b.branchId)} · ${dateTR(b.from)} – ${dateTR(b.to)} · ${b.days} gün`} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
