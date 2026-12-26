"use client";

import { PackagePlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { invoiceToStockState, type InvoiceToStockChange } from "@/lib/stok-defteri/kabul";
import { saveInvoiceToStock } from "@/server/actions/branch-settings";

import { ayarMetin } from "./ayar-metin";

/**
 * Şube ayarları › Faturayla stok girişi (şube ayarı stok.defter; docs/STOK-DEFTERI.md › Faturayla stok girişi): açıkken şubenin
 * eşlenmiş fatura kalemleri kendi gününde stoğa girer; kapalıyken Eldeki stok'taki Bekleyen girişler'de "Stoğa ekle bekliyor" durur ve
 * siz eklersiniz. Ayar tarihlidir: seçtiğiniz günden itibaren geçerli, önceki girişler kalır. Kart yalnız şubeye fatura geliyorsa
 * çizilir (sayfa denetler). Her değişiklik hemen kaydedilir (tek işlem, işlem geçmişine yazılır).
 */
export function StockInvoiceCard({ branchId, branchName, changes, today }: { branchId: string; branchName: string; changes: InvoiceToStockChange[]; today: string }) {
  const dil = useDil();
  const m = useMetin(ayarMetin).stokFatura;
  const [pending, start] = useActionTransition();
  const [from, setFrom] = useState(today);
  const state = invoiceToStockState(changes, today);
  const recent = [...changes].reverse().slice(0, 4);

  function change(next: boolean) {
    start(async () => {
      const res = await saveInvoiceToStock({ branchId, on: next, from });
      if (!res.ok) return void toast.error(res.error);
      toast.success(next ? m.acildi(branchName) : m.kapatildi(branchName), {
        description: from > today ? m.itibaren(dayAblativeTR(from, dil)) : undefined,
      });
    });
  }

  return (
    <Card id="stok-fatura" className="scroll-mt-20">
      <CardHeader
        icon={<PackagePlus />}
        title={m.baslik}
        description={m.aciklama}
      />
      <div className="space-y-3 px-5 pb-5">
        <ToggleRow
          title={m.anahtar}
          description={
            state.next
              ? m.sonra(state.on, dayAblativeTR(state.next.from, dil), state.next.on)
              : state.since
                ? m.beri(state.on, dayAblativeTR(state.since, dil))
                : m.varsayilan
          }
          label={m.etiket(branchName)}
          checked={state.on}
          disabled={pending}
          onChange={change}
        />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="stok-fatura-gun">{m.gunden}</Label>
            <Input id="stok-fatura-gun" type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value || today)} className="mt-1 w-44" />
          </div>
          <p className="max-w-md text-xs leading-5 text-ink-mute">{m.not}</p>
        </div>
        {recent.length ? (
          <p className="text-xs text-ink-mute">{m.son(recent.map((c) => m.sonuncu(dayMonthTR(c.from, dil), c.on)).join(" · "))}</p>
        ) : null}
      </div>
    </Card>
  );
}
