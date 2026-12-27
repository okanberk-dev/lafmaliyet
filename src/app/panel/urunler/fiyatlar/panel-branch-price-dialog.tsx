"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, NumberInput } from "@/components/ui/form";
import { parseNumberTR } from "@/lib/calc/expr";
import { locativeTR, money } from "@/lib/format";
import { branchDialogSeed, branchDialogSet, effectiveChoiceText, type BranchPriceRule, type SlotPrices } from "@/lib/prices/branch";
import { setPanelBranchPrice } from "@/server/actions/sale-item-branches";

import { EffectiveChoice, useEffectiveChoice } from "./effective-choice";

import { priceText } from "../price-text";

/** "205 ₺ / 225 ₺"; tek boyda yalnız M. `yaz`: başka para birimli şubenin biçimi (paraBicimi › money) */
export const pricePair = (p: SlotPrices, yaz = money) => `${yaz(p.M)}${p.L > 0 ? ` / ${yaz(p.L)}` : ""}`;

/** Bağsız kalemin bir şubedeki fiyat penceresinin kalemi: tabanı (panelin fiyatı, TL) ve şubedeki satırları */
export interface PanelPriceItem {
  saleItemId: number;
  name: string;
  base: SlotPrices;
  current: SlotPrices;
  rows: BranchPriceRule[];
}

/**
 * Bağsız kalemin şube fiyatı (Ş-E4; satırın sahibi panel): M, L (kalem iki boyluysa), Geçerlilik; ya da tabana dön. Ürün
 * kartının "Satıldığı şubeler" kartı ve Fiyatlar › Şube fiyatı aynı pencereyi açar. Alanlar şubenin Geçerlilik anındaki
 * fiyatını gösterir; yalnız yazılan boy gönderilir (sitenin şube fiyatı penceresiyle aynı kural, branchDialogSet).
 * Siteye gidilmez: kaydedince kasanın menü işareti yalnız bu şubede oynar
 */
export function PanelBranchPriceDialog({
  item,
  branch,
  defaultEffective,
  onClose,
}: {
  item: PanelPriceItem;
  branch: { id: string; name: string };
  defaultEffective: string;
  onClose: () => void;
}) {
  const hasL = item.base.L > 0;
  // null: alana dokunulmadı (Geçerlilik anındaki fiyat gösterilir, gönderilmez)
  const [m, setM] = useState<string | null>(null);
  const [l, setL] = useState<string | null>(null);
  const choice = useEffectiveChoice(defaultEffective);
  const [toBase, setToBase] = useState(false);
  const [pending, start] = useActionTransition();
  const effective = choice.effective;
  const seed = branchDialogSeed(item, effective.ok ? effective.iso : defaultEffective);
  const mValue = m === null ? null : parseNumberTR(m);
  const lValue = hasL && l !== null ? parseNumberTR(l) : null;
  const mError = !toBase && m !== null && !(mValue !== null && mValue > 0) ? "Fiyat 0'dan büyük olmalı" : null;
  const lError = !toBase && hasL && l !== null && !(lValue !== null && lValue > 0) ? "Fiyat 0'dan büyük olmalı" : null;
  const set = branchDialogSet({ toBase, hasL, M: mValue, L: lValue });
  const empty = !("base" in set) && set.M === undefined && set.L === undefined;

  function save() {
    const at = choice.atSave();
    if (!at.ok) return void toast.error(at.error);
    if (mError || lError || empty) return;
    start(async () => {
      const res = await setPanelBranchPrice({ saleItemId: item.saleItemId, branchId: branch.id, effectiveFrom: at.iso, immediate: at.hemen, ...set });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${item.name}: ${locativeTR(branch.name)} ${effectiveChoiceText(at)} ${pricePair(res.data.after)}`);
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${item.name} · ${branch.name}`}
      description={`Taban ${pricePair(item.base)} · şimdi ${pricePair(item.current)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button onClick={save} disabled={pending || !effective.ok || !!mError || !!lError || empty}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!toBase ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={hasL ? "M fiyatı" : "Fiyat"} htmlFor="panel-sube-m" error={mError}>
              <NumberInput id="panel-sube-m" inputMode="decimal" value={m ?? priceText(seed.M)} onChange={(e) => setM(e.target.value)} className="h-11 sm:h-10" />
            </Field>
            {hasL ? (
              <Field label="L fiyatı" htmlFor="panel-sube-l" error={lError}>
                <NumberInput id="panel-sube-l" inputMode="decimal" value={l ?? priceText(seed.L)} onChange={(e) => setL(e.target.value)} className="h-11 sm:h-10" />
              </Field>
            ) : null}
          </div>
        ) : null}
        <EffectiveChoice id="panel-sube-gecerlilik" state={choice} />
        <Checkbox label="Taban fiyata dön (şubenin kendi fiyatı biter)" checked={toBase} onChange={(e) => setToBase(e.target.checked)} />
      </div>
    </Dialog>
  );
}
