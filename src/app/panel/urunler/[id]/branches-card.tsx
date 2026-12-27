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
import { paraBicimi } from "@/lib/format";
import { BOUND_BRANCHES_TEXT, boundBranchesListedText } from "@/lib/menu/branches";
import { effectiveFromText, effectiveText, type BranchPriceRule, type SlotPrices } from "@/lib/prices/branch";
import { pinnedOnAddText as pinnedText } from "@/lib/prices/pin";
import { fromMinor } from "@/lib/site-menu/slot";
import { cancelPanelBranchPriceRow, setProductBranch, setProductCustomerMenu } from "@/server/actions/sale-item-branches";

import { PanelBranchPriceDialog, pricePair } from "../fiyatlar/panel-branch-price-dialog";

/** Ürün kartının "Satıldığı şubeler" kartının verisi (sunucudan; src/app/panel/urunler/[id]/page.tsx) */
export interface ProductBranchesInfo {
  productId: number;
  saleItemId: number;
  name: string;
  /** Kalem laffogato.net'e bağlı: şubeleri ve şube fiyatı buradan değişmez (tasarım §8.1) */
  bound: boolean;
  /**
   * Seçili kapsamda site öğeleri görünür (siteScopeVisible). Sitesiz şube seçiliyken false: "Müşteri menüsünde" satırı ve
   * site sözü geçen açıklamalar yok (Ş-E9, DS-1). Verilmezse görünür (bugünkü gibi)
   */
  siteVisible?: boolean;
  /**
   * P5: bağlı kalemde ana şube dışındaki site şubesinin müşteri menüsü buradan yazılır (site `writes.listed` duyurdu;
   * eski sitede false: kart bugünkü gibi salt okunur)
   */
  customerSwitch?: boolean;
  /** P10: ürün menüden kaldırılmış (her şube); şubeler değişmez, "Menüde" kartından geri konur. Verilmezse menüde */
  removed?: boolean;
  /** Sitenin ana şubesinin adı (web ve şubesiz uygulama onun); bilinmiyorsa null */
  homeName?: string | null;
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
    /**
     * P5 "Müşteri menüsünde de göster": bu şubede anahtar var (ana şube dışındaki site şubesi, bağlı kalem) ve kalem
     * sitede bu şubede listeli mi; anahtar yoksa null
     */
    customerListed?: boolean | null;
    /** Şubede şu an geçerli fiyat, TL; `from` şubenin kendi satırının anı (taban geçerliyse null); bilinmiyorsa null */
    price: (SlotPrices & { from: string | null }) | null;
    /** Bağsız kalemde panelin bu şubedeki satırları (pencere ve planlananlar); bağlı kalemde boş */
    rows: BranchPriceRule[];
    /**
     * Yalnız Türk lirasıyla çalışmayan şubede: para biriminin kodu. `price` ve `rows` o birimde, taban orada geçmez (`price`
     * null: fiyat girilmemiş). Sitedeki fiyatı okunamadıysa alan yok
     */
    para?: string;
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
  const siteVisible = info.siteVisible !== false;

  function toggle(b: ProductBranchesInfo["branches"][number], onMenu: boolean) {
    start(async () => {
      const res = await setProductBranch({ productId: info.productId, branchId: b.id, onMenu });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.changed) {
        toast.success(onMenu ? `${info.name} ${b.name} menüsüne eklendi` : `${info.name} ${b.name} menüsünden çıkarıldı`, {
          description: res.data.pinned ? pinnedText(b.name, res.data.pinned) : undefined,
        });
      }
    });
  }

  /**
   * Müşteri menüsü (P5): önce sitede, site kabul edince panelde; siteye ulaşılamazsa hiçbir şey değişmez. P5-Ş1-b:
   * eklenen şubenin bugünkü fiyatı kendi fiyatı olur; site yazamadıysa şube eklenmiştir, uyarı nedeni ve yolu söyler
   */
  function toggleCustomer(b: ProductBranchesInfo["branches"][number], listed: boolean) {
    start(async () => {
      const res = await setProductCustomerMenu({ productId: info.productId, branchId: b.id, listed });
      if (!res.ok) return void toast.error(res.error);
      if (!res.data.changed) return;
      const title = listed ? `${info.name} ${b.name} müşteri menüsüne eklendi` : `${info.name} ${b.name} müşteri menüsünden çıkarıldı`;
      if (res.data.pinError) return void toast.warning(title, { description: res.data.pinError, duration: 15_000 });
      toast.success(title, {
        description: listed
          ? `Uygulamada (şube ${b.name}) ve ${b.name} masa QR'ında birkaç dakika içinde görünür; ${b.name} kasasına da gelir.${res.data.pinned ? ` ${pinnedText(b.name, res.data.pinned)}` : ""}`
          : `Uygulamadan ve ${b.name} masa QR'ından birkaç dakika içinde kalkar; ${b.name} kasasında satılmaz.`,
      });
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
          info.bound && !siteVisible
            ? "Bu ürünün şubeleri ve şube fiyatı burada değişmez."
            : info.bound
            ? info.customerSwitch
              ? "laffogato.net'e bağlı ürün: şubeleri sitenin durumunu izler; öbür şubenin müşteri menüsü buradan."
              : "laffogato.net'e bağlı ürün: şubeleri sitenin durumunu izler."
            : "Ürün işaretli şubelerin menüsünde; bir şubede satılmasın diye o şubenin anahtarını kapatın, öbür şubeler etkilenmez."
        }
        meta={<span className="tabular">{menuCount ? `${menuCount} şubede menüde` : "Hiçbir şubede değil"}</span>}
      />
      <CardContent className="space-y-3">
        {info.removed ? (
          <Notice tone="neutral" size="sm" title="Ürün menüden kaldırıldı" text="Menüye geri koyunca ürün bu şubelerde döner." />
        ) : null}
        {!siteVisible ? null : info.bound && info.customerSwitch ? (
          <Notice
            tone="neutral"
            size="sm"
            title="Müşteri menüsü şube şube"
            text={boundBranchesListedText(
              info.homeName ?? "Ana şube",
              info.branches
                .filter((b) => b.customerListed !== null && b.customerListed !== undefined)
                .map((b) => b.name)
                .join(" ve ") || "Öbür şube",
            )}
          />
        ) : info.bound ? (
          <Notice tone="neutral" size="sm" title="Şubeler burada değişmez" text={BOUND_BRANCHES_TEXT} />
        ) : null}
        <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
          {info.branches.map((b) => {
            const planned = b.rows.filter((r) => Date.parse(r.effectiveFrom) > nowMs);
            // Yabancı para birimli şubeye şube fiyatı yazılmaz (yabanciMenuSubesiHatasi)
            const canPrice = !info.bound && b.member && !b.para;
            const yaz = b.para ? paraBicimi(b.para).money : undefined;
            const tabanL = b.para ? 0 : Math.round(info.base.L * 100);
            return (
              <li key={b.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-medium text-ink">{b.name}</p>
                  {!siteVisible ? null : b.customerListed === null || b.customerListed === undefined ? (
                    <p className="text-[13px] text-ink-mute">
                      Müşteri menüsünde: {b.member && b.customerMenu ? "evet" : info.bound ? "hayır" : "hayır (siteye bağlı değil)"}
                    </p>
                  ) : (
                    <p className="text-[13px] text-ink-mute">{`Uygulama (şube ${b.name}), masa QR'ı ve kasası`}</p>
                  )}
                </div>
                <div className="min-w-0 basis-36 text-sm">
                  {b.price ? (
                    <>
                      <span className="font-semibold text-ink tabular">{pricePair(b.price, yaz)}</span>
                      <span className="block text-xs text-ink-mute">{b.price.from ? effectiveFromText(b.price.from) : "taban"}</span>
                    </>
                  ) : (
                    <span className="text-xs text-ink-mute">{b.para ? "fiyat girilmemiş" : "—"}</span>
                  )}
                  {planned.length ? (
                    <ul className="mt-1 space-y-1">
                      {planned.map((r) => (
                        <li key={r.effectiveFrom} className="flex flex-wrap items-center gap-2">
                          <Badge tone="blue">{effectiveText(r.effectiveFrom)}</Badge>
                          <span className="tabular">
                            {r.priceMinor === null ? (b.para ? "kendi fiyatı biter" : "tabana döner") : pricePair({ M: fromMinor(r.priceMinor), L: info.base.L > 0 ? fromMinor(r.priceMinorL || tabanL) : 0 }, yaz)}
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
                  {b.customerListed === null || b.customerListed === undefined ? (
                    <Switch
                      checked={b.member && b.onMenu}
                      onChange={(v) => toggle(b, v)}
                      disabled={info.bound || info.removed || pending}
                      label={`${info.name} ${b.name} menüsünde`}
                      showText
                      onText="Menüde"
                      offText="Menüde değil"
                    />
                  ) : (
                    <Switch
                      checked={b.customerListed}
                      onChange={(v) => toggleCustomer(b, v)}
                      disabled={info.removed || pending}
                      label={`${info.name} ${b.name} müşteri menüsünde de göster`}
                      showText
                      onText="Müşteri menüsünde de göster"
                      offText="Müşteri menüsünde değil"
                    />
                  )}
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
