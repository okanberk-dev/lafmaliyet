"use client";

import { Lock } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { locativeTR, num } from "@/lib/format";
import { effectiveText } from "@/lib/prices/branch";
import { pinCountText, pinPlanList, pinPriceText, type PinRecord } from "@/lib/prices/pin";
import { toMinor } from "@/lib/site-menu/slot";
import { pinBranch, undoBranchPin } from "@/server/actions/prices";
import type { BranchPriceItem, BranchTarget, PanelBranchPriceItem } from "@/server/data/branch-prices";

type Key = { kind: "site"; id: string } | { kind: "panel"; saleItemId: number };

const minor = (p: { M: number; L: number }) => ({ priceMinor: toMinor(p.M), priceMinorL: toMinor(p.L) });

/** Sonucun özeti: "42 kalem sabitlendi; 1 yazılamadı (Latte: …)" */
function resultText(verb: string, r: { applied: unknown[]; failed: { name: string; reason: string }[]; skipped: unknown[] }): string {
  return [
    `${num(r.applied.length)} kalem ${verb}`,
    r.failed.length ? `${num(r.failed.length)} yazılamadı (${r.failed.slice(0, 3).map((f) => `${f.name}: ${f.reason}`).join("; ")}${r.failed.length > 3 ? "; …" : ""})` : "",
    r.skipped.length ? `${num(r.skipped.length)} atlandı` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

/**
 * "Bugünkü fiyatları bu şubeye sabitle" (docs/FIYATLAR.md › Sabitleme; sahibin kararı 3 Aralık 2026: "Marina'da fiyatlar
 * olduğu gibi kalsın"). Kendi fiyatı olmayan (Tuzla'yı izleyen) kalemleri ve bugünkü fiyatlarını önizler; onaylanınca
 * hepsi o fiyatla şubenin kendi satırını alır ("Hemen"). Fiyat değişmez. Son sabitleme "Geri al" ile geri alınır.
 * Tuzla'da gösterilmez (Şube fiyatı ekranı Tuzla'da açıklamasını söyler).
 */
export function BranchPin({
  branch,
  items,
  panelItems,
  siteWritable,
  now,
  record,
}: {
  branch: BranchTarget;
  items: BranchPriceItem[];
  panelItems: PanelBranchPriceItem[] | null;
  /** Site şube fiyatını kabul ediyor (siteye bağlı kalemler yalnız o zaman sabitlenir) */
  siteWritable: boolean;
  now: string;
  /** Şubenin son sabitlemesi (geri alınmadıysa "Geri al") */
  record: PinRecord | null;
}) {
  const [preview, setPreview] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [pending, start] = useActionTransition();
  const t = Date.parse(now);
  // Bağsız kalemde "satılıyor": şubenin menüsünde (kaldırılmışsa sabitlenmez); siteye bağlı kalemde Tuzla'nın zamanlı
  // fiyatı panele gelmemişse (homeAhead) kalem eşitlemeyi bekler
  const { candidates, waiting } = useMemo(
    () =>
      pinPlanList<Key>(
        [
          ...(siteWritable
            ? items.map((i) => ({ key: { kind: "site", id: i.id } as Key, name: i.name, siteMenuId: i.id, base: minor(i.base), rows: i.rows, sold: i.sold, homeAhead: i.homeAhead }))
            : []),
          ...(panelItems ?? []).map((i) => ({ key: { kind: "panel", saleItemId: i.saleItemId } as Key, name: i.name, base: minor(i.base), rows: i.rows, sold: i.onMenu })),
        ],
        t,
      ),
    [items, panelItems, siteWritable, t],
  );
  const site = candidates.filter((c) => c.key.kind === "site");
  const panel = candidates.filter((c) => c.key.kind === "panel");
  const open = record && !record.undoneAt && record.site.length + record.panel.length > 0 ? record : null;
  const openCount = open ? pinCountText(open.site.length, open.panel.length) : "";

  function apply() {
    start(async () => {
      const res = await pinBranch({
        branch: branch.id,
        site: site.map((c) => ({ id: (c.key as { id: string }).id, M: c.price.M, L: c.price.L })),
        panel: panel.map((c) => ({ saleItemId: (c.key as { saleItemId: number }).saleItemId, M: c.price.M, L: c.price.L })),
      });
      if (!res.ok) return void toast.error(res.error);
      const text = resultText("sabitlendi", res.data);
      if (res.data.failed.length) toast.warning(text, { duration: 15_000 });
      else toast.success(text, { description: `Fiyatlar değişmedi; Tuzla'nın fiyatı değişince ${locativeTR(branch.name)} artık değişmez.` });
      setPreview(false);
    });
  }

  function undo() {
    start(async () => {
      const res = await undoBranchPin({ branch: branch.id });
      if (!res.ok) return void toast.error(res.error);
      const text = resultText("sabitlemeden önceki hâline döndü", res.data);
      if (res.data.failed.length) toast.warning(`${text}. "Geri al"ı yeniden deneyin.`, { duration: 15_000 });
      else toast.success(text);
      setConfirmUndo(false);
    });
  }

  if (!candidates.length && !waiting.length && !open) return null;

  return (
    <Card>
      <CardHeader
        icon={<Lock />}
        title="Bugünkü fiyatları bu şubeye sabitle"
        description="Kendi fiyatı olmayan kalemler Tuzla'nın fiyatını izler: Tuzla'da fiyat değişince bu şubede de değişir. Sabitleme bu kalemlere bugünkü fiyatlarını şubenin kendi fiyatı olarak yazar; hiçbir fiyat değişmez, kalemler yalnız Tuzla'yı izlemeyi bırakır."
        meta={
          <span className="tabular">
            {candidates.length + waiting.length ? `${num(candidates.length + waiting.length)} kalem Tuzla'yı izliyor` : "Hepsinin kendi fiyatı var"}
          </span>
        }
      />
      {waiting.length ? (
        <div className="px-5 pb-3">
          <Notice
            tone="warn"
            size="sm"
            title={`${num(waiting.length)} kalem şimdi sabitlenmez`}
            text="Tuzla'nın zamanlı fiyatı panele henüz gelmedi. Birkaç dakika sonra sayfayı yenileyin."
          >
            {`Tuzla'nın zamanlı fiyatı yürürlüğe girdi ama panel bunu siteden henüz almadı: şimdi sabitlenseler şubeye eski fiyat yazılabilirdi. Panel siteyle eşitleniyor; eşitlenince bu kalemler de sabitlenebilir. Kalemler: ${waiting.map((w) => w.name).join(", ")}.`}
          </Notice>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 px-5 pb-4">
        {candidates.length ? (
          <Button onClick={() => setPreview(true)} disabled={pending} className="pointer-coarse:h-11">
            Önizle ve sabitle
          </Button>
        ) : null}
        {open ? (
          <span className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            Sabitlenen {openCount} · son {effectiveText(open.at)}
            {open.by ? ` · ${open.by}` : ""}
            <Button size="sm" variant="ghost" onClick={() => setConfirmUndo(true)} disabled={pending}>
              Geri al
            </Button>
          </span>
        ) : null}
      </div>
      {preview ? (
        <Dialog
          open
          onClose={() => setPreview(false)}
          title={`${branch.name}: bugünkü fiyatlar sabitlensin mi?`}
          description={`${pinCountText(site.length, panel.length)} hemen şubenin kendi fiyatını alır. Fiyatlar aşağıdaki gibi kalır.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPreview(false)}>
                Vazgeç
              </Button>
              <Button onClick={apply} disabled={pending}>
                {pending ? "Yazılıyor…" : `${num(candidates.length)} kalemi sabitle`}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Notice
              tone="neutral"
              title="Fiyat değişmez"
              text={`Tuzla'nın fiyatı sonradan değişirse ${locativeTR(branch.name)} bu fiyatlar kalır. Bir kalemi yine Tuzla'ya bağlamak için o kalemde Değiştir › "Taban fiyata dön"; hepsini geri almak için bu karttaki "Geri al".${
                open ? ` Geri alınmamış önceki sabitleme (${openCount}) de kalır: "Geri al" ikisini birlikte geri alır.` : ""
              }`}
            />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Kalem</TH>
                    <TH numeric>Bugünkü fiyat (kalır)</TH>
                  </tr>
                </THead>
                <tbody>
                  {candidates.map((c) => (
                    <TR key={c.key.kind === "site" ? `s:${c.key.id}` : `p:${c.key.saleItemId}`}>
                      <TD>
                        <span className="block break-words">{c.name}</span>
                        {c.key.kind === "panel" ? <span className="block text-xs text-ink-mute">yalnız panelde</span> : null}
                      </TD>
                      <TD numeric className="tabular">
                        {pinPriceText(c.price)}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </div>
        </Dialog>
      ) : null}
      <ConfirmDialog
        open={confirmUndo}
        onClose={() => setConfirmUndo(false)}
        onConfirm={undo}
        pending={pending}
        tone="primary"
        confirmLabel="Geri al"
        title="Sabitleme geri alınsın mı?"
        description={
          open
            ? `${openCount} sabitlemeden önceki hâline döner: o zaman Tuzla'nın fiyatını izleyen kalem yeniden izler (Tuzla'nın fiyatı bu arada değiştiyse bu şubede de o fiyat geçerli olur), kendi fiyatı olan kalem o fiyata döner. Sabitlemeden sonra fiyatı değiştirilen kaleme dokunulmaz.`
            : undefined
        }
      />
    </Card>
  );
}
