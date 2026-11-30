"use client";

import { Store } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import { BOUND_BRANCHES_TEXT } from "@/lib/menu/branches";
import { effectiveFromText, effectiveText, type BranchPriceRule, type SlotPrices } from "@/lib/prices/branch";
import { fromMinor } from "@/lib/site-menu/slot";
import { cancelPanelBranchPriceRow, setProductBranch } from "@/server/actions/sale-item-branches";

import { PanelBranchPriceDialog, pricePair } from "../fiyatlar/panel-branch-price-dialog";

/** Ürün kartının "Satıldığı şubeler" kartının verisi (sunucudan; src/app/panel/urunler/[id]/page.tsx) */
export interface ProductBranchesInfo {
  productId: number;
  saleItemId: number;
  name: string;
  /** Kalem laffogato.net'e bağlı: şubeleri ve şube fiyatı buradan değişmez (tasarım §8.1) */
  bound: boolean;
  /** Taban (panelin fiyatı), TL; L yoksa 0 */
  base: SlotPrices;
  /** Varsayılan Geçerlilik: sonraki iş günü 05:00 İstanbul */
  defaultEffective: string;
  /** Sayfanın açıldığı an (planlanan satırlar bununla ayrılır) */
  now: string;
  branches: {
    id: string;
    name: string;
    /** Şubede satırı var (menüden kaldırılmış da olabilir) */
    member: boolean;
    onMenu: boolean;
    customerMenu: boolean;
    /** Şubede şu an geçerli fiyat, TL; `from` şubenin kendi satırının anı (taban geçerliyse null); bilinmiyorsa null */
    price: (SlotPrices & { from: string | null }) | null;
    /** Bağsız kalemde panelin bu şubedeki satırları (pencere ve planlananlar); bağlı kalemde boş */
    rows: BranchPriceRule[];
  }[];
}

/**
 * Ürün kartındaki "Satıldığı şubeler" (Ş-E4; tasarım docs/planlar/kasa-menu-panelden.md §2.5): şube şube menüde mi,
 * müşteri menüsünde mi ve şubedeki fiyat. Bağsız üründe şubenin menüsüne alma ya da çıkarma ve şube fiyatı buradan
 * yazılır (yalnız panel; kasanın menü işareti yalnız o şubede oynar). Bağlı üründe salt okunur, nedeni yazılı (şubeleri
 * sitenin durumunu izler; şube fiyatı Fiyatlar › Şube fiyatı'ndan önce siteye).
 */
export function ProductBranchesCard({ info }: { info: ProductBranchesInfo }) {
  const [pending, start] = useActionTransition();
  const [editing, setEditing] = useState<ProductBranchesInfo["branches"][number] | null>(null);
  const nowMs = Date.parse(info.now);
  const menuCount = info.branches.filter((b) => b.member && b.onMenu).length;

  function toggle(b: ProductBranchesInfo["branches"][number], onMenu: boolean) {
    start(async () => {
      const res = await setProductBranch({ productId: info.productId, branchId: b.id, onMenu });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.changed) toast.success(onMenu ? `${info.name} ${b.name} menüsüne eklendi` : `${info.name} ${b.name} menüsünden çıkarıldı`);
    });
  }

  function cancel(b: ProductBranchesInfo["branches"][number], r: BranchPriceRule) {
    start(async () => {
      const res = await cancelPanelBranchPriceRow({ saleItemId: info.saleItemId, branchId: b.id, effectiveFrom: r.effectiveFrom });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${info.name}: ${b.name} ${effectiveText(r.effectiveFrom)} fiyatı iptal edildi`);
    });
  }

  return (
    <Card>
      <CardHeader
        icon={<Store />}
        title="Satıldığı şubeler"
        description={
          info.bound
            ? "laffogato.net'e bağlı ürün: şubeleri sitenin durumunu izler."
            : "Ürün işaretli şubelerin menüsünde; menünün kaynağı geçiş dönemindeki şubenin kasası onu panelden alır."
        }
        meta={<span className="tabular">{menuCount ? `${menuCount} şubede menüde` : "Hiçbir şubede değil"}</span>}
      />
      <CardContent className="space-y-3">
        {info.bound ? <Notice tone="neutral" size="sm" title="Şubeler burada değişmez" text={BOUND_BRANCHES_TEXT} /> : null}
        <ul className="divide-y divide-line rounded-2xl bg-surface ring-1 ring-line">
          {info.branches.map((b) => {
            const planned = b.rows.filter((r) => Date.parse(r.effectiveFrom) > nowMs);
            const canPrice = !info.bound && b.member;
            return (
              <li key={b.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-medium text-ink">{b.name}</p>
                  <p className="text-[13px] text-ink-mute">
                    Müşteri menüsünde: {b.member && b.customerMenu ? "evet" : info.bound ? "hayır" : "hayır (siteye bağlı değil)"}
                  </p>
                </div>
                <div className="min-w-0 basis-36 text-sm">
                  {b.price ? (
                    <>
                      <span className="font-semibold text-ink tabular">{pricePair(b.price)}</span>
                      <span className="block text-xs text-ink-mute">{b.price.from ? effectiveFromText(b.price.from) : "taban"}</span>
                    </>
                  ) : (
                    <span className="text-xs text-ink-mute">—</span>
                  )}
                  {planned.length ? (
                    <ul className="mt-1 space-y-1">
                      {planned.map((r) => (
                        <li key={r.effectiveFrom} className="flex flex-wrap items-center gap-2">
                          <Badge tone="blue">{effectiveText(r.effectiveFrom)}</Badge>
                          <span className="tabular">
                            {r.priceMinor === null ? "tabana döner" : `${pricePair({ M: fromMinor(r.priceMinor), L: info.base.L > 0 ? fromMinor(r.priceMinorL || Math.round(info.base.L * 100)) : 0 })}`}
                          </span>
                          {!info.bound ? (
                            <Button size="sm" variant="ghost" onClick={() => cancel(b, r)} disabled={pending} aria-label={`${b.name} ${effectiveText(r.effectiveFrom)} fiyatını iptal et`}>
                              İptal
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {canPrice ? (
                    <Button size="sm" variant="secondary" onClick={() => setEditing(b)} disabled={pending} className="pointer-coarse:h-11">
                      Şube fiyatı
                    </Button>
                  ) : null}
                  <Switch
                    checked={b.member && b.onMenu}
                    onChange={(v) => toggle(b, v)}
                    disabled={info.bound || pending}
                    label={`${info.name} ${b.name} menüsünde`}
                    showText
                    onText="Menüde"
                    offText="Menüde değil"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
      {editing ? (
        <PanelBranchPriceDialog
          key={editing.id}
          item={{ saleItemId: info.saleItemId, name: info.name, base: info.base, current: editing.price ?? info.base, rows: editing.rows }}
          branch={{ id: editing.id, name: editing.name }}
          defaultEffective={info.defaultEffective}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Card>
  );
}
