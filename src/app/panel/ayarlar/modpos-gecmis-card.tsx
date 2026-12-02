import { FileUp } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { modposKasaSatiri } from "@/lib/asilpos/modpos-isaret";
import type { BranchRow } from "@/lib/branches";
import { dateTimeTR, dateTR } from "@/lib/format";
import { listModposImports, type ModposImportBatch } from "@/server/asilpos/modpos-gecmis";
import { loadModposKasaDurumlari } from "@/server/asilpos/modpos-isaret";
import { getDb } from "@/server/db";

import { ModposHistoryForm, ModposHistoryUndo } from "./modpos-gecmis-client";
import { SectionCard } from "./section-card";

/**
 * Ayarlar › ModPOS geçmişi (docs/ASILPOS.md › ModPOS geçmişini içe aktarma): ModPOS Patron'un raporlarından çıkarılmış
 * gün dosyası (gunler.json) yüklenir, önizlenir, onaylanınca yazılır; yapılan içe aktarmalar listede, her biri geri
 * alınabilir. İçe aktarılan gün yalnız AsilPOS'un ModPOS dönemine gider ve orada esastır (MP5; MODPOS_UC_SIRASI: içe
 * aktarılan > kasa raporu > föy); Kasa raporu › Günden güne'de ise en düşük önceliktir (MODPOS_KASA_SIRASI: kasa raporu
 * > föy > içe aktarılan). Panelin ay rakamına ve Gelir-gider'e girmez. Yalnız yönetici (Ayarlar sayfası requireAdmin).
 * Ürün listesi Satışlar'a yazılır (listesi olan ay değişmez), ürünler POS adı hafızasıyla ya da ad ve boyla bağlanır.
 * Geçiş günü olan her şube için kasanın son çekimi tek satırda (src/lib/asilpos/modpos-isaret.ts modposKasaSatiri):
 * kasa ne zaman kaç gün aldı, hiç almadı ya da yeni içe aktarmayı henüz almadı.
 */
/** "Tuzla · 09.07.2026 – 28.11.2026 · 143 gün · 5 ay ürün listesi (513 satır)" */
function batchText(name: string, b: ModposImportBatch): string {
  const parts = [name];
  if (b.days) parts.push(`${dateTR(b.from)} – ${dateTR(b.to)} · ${b.days} gün`);
  if (b.months) parts.push(`${b.months} ay ürün listesi (${b.lines} satır)`);
  if (!b.days && !b.months) parts.push("satırı kalmadı");
  return parts.join(" · ");
}

export async function ModposHistoryCard({ branches }: { branches: readonly BranchRow[] }) {
  const physical = branches.filter((b) => b.kind === "fiziksel");
  const batches = await listModposImports(getDb()).catch((e) => {
    console.error("Eski kasa içe aktarmaları okunamadı", e);
    return null;
  });
  const kasalar = await loadModposKasaDurumlari(
    getDb(),
    physical.map((b) => b.id),
  ).catch((e) => {
    console.error("Kasaların eski kasa dönemi çekimi okunamadı", e);
    return null;
  });
  const nameOf = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  const kasaSatirlari = (kasalar ?? [])
    .filter((k) => k.switchDay !== null)
    .map((k) => ({ branchId: k.branchId, ...modposKasaSatiri({ name: nameOf(k.branchId), kayit: k.kayit, isaret: k.isaret, zaman: k.kayit ? dateTimeTR(k.kayit.at) : "" }) }));
  return (
    <SectionCard
      id="modpos-gecmis"
      icon={<FileUp />}
      title="Eski kasa geçmişi"
      summary={batches?.length ? `${batches.length} içe aktarma` : "İçe aktarma yok"}
      description={
        <>
          Eski kasanın raporlarından çıkarılan günler (ciro, ödeme türleri, indirim, ödenmez, fiş, Z no, KDV) ve aylık ürün listeleri kasanın eski
          dönemine buradan eklenir. Kasaya giden eski dönemde içe aktarılan gün esastır: kasa raporu ya da eski kasa kaydı olan günde de kasaya
          içe aktarılan gider (rapor ve kayıt değişmez, Kasa raporu&apos;nda onlar görünür); listesi olan ay değişmez; ürünler panelin ürünlerine bağlanır.
        </>
      }
    >
      <CardContent className="space-y-4">
        {kasalar === null ? (
          <Notice tone="bad" size="sm" title="Kasaların aldığı okunamadı; sayfayı yenileyin" />
        ) : kasaSatirlari.length ? (
          <div className="space-y-1">
            <p className="text-[13px] font-medium text-ink-soft">Kasaların aldığı</p>
            <ul className="space-y-0.5 text-sm">
              {kasaSatirlari.map((k) => (
                <li key={k.branchId} className={k.tone === "warn" ? "text-warn-ink" : k.tone === "ok" ? "text-ink" : "text-ink-mute"}>
                  {k.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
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
                    <p className="font-medium text-ink">{batchText(nameOf(b.branchId), b)}</p>
                    <p className="mt-0.5 text-[13px] text-ink-mute">
                      {dateTimeTR(b.at)} · {b.by}
                      {b.fileName ? ` · ${b.fileName}` : ""}
                    </p>
                  </div>
                  <ModposHistoryUndo batch={b.batch} label={batchText(nameOf(b.branchId), b)} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
