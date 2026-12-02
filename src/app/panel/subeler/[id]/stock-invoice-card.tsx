"use client";

import { PackagePlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { invoiceToStockState, type InvoiceToStockChange } from "@/lib/stok-defteri/kabul";
import { saveInvoiceToStock } from "@/server/actions/branch-settings";

/**
 * Şube ayarları › Faturayla stok girişi (şube ayarı stok.defter; docs/STOK-DEFTERI.md › Faturayla stok girişi): açıkken şubenin
 * eşlenmiş fatura kalemleri kendi gününde stoğa girer; kapalıyken Eldeki stok'taki Bekleyen girişler'de "Stoğa ekle bekliyor" durur ve
 * siz eklersiniz. Ayar tarihlidir: seçtiğiniz günden itibaren geçerli, önceki girişler kalır. Kart yalnız şubeye fatura geliyorsa
 * çizilir (sayfa denetler). Her değişiklik hemen kaydedilir (tek işlem, işlem geçmişine yazılır).
 */
export function StockInvoiceCard({ branchId, branchName, changes, today }: { branchId: string; branchName: string; changes: InvoiceToStockChange[]; today: string }) {
  const [pending, start] = useActionTransition();
  const [from, setFrom] = useState(today);
  const state = invoiceToStockState(changes, today);
  const recent = [...changes].reverse().slice(0, 4);

  function change(next: boolean) {
    start(async () => {
      const res = await saveInvoiceToStock({ branchId, on: next, from });
      if (!res.ok) return void toast.error(res.error);
      toast.success(next ? `Faturayla stok girişi ${branchName} şubesinde açıldı` : `Faturayla stok girişi ${branchName} şubesinde kapatıldı`, {
        description: from > today ? `${dayAblativeTR(from)} itibaren geçerli` : undefined,
      });
    });
  }

  return (
    <Card id="stok-fatura" className="scroll-mt-20">
      <CardHeader
        icon={<PackagePlus />}
        title="Faturayla stok girişi"
        description="Faturanın hammaddeye bağlı kalemleri stoğa kendiliğinden girsin mi? Kapatırsanız faturalar Eldeki stok'ta bekler, siz “Stoğa ekle” dersiniz."
      />
      <div className="space-y-3 px-5 pb-5">
        <ToggleRow
          title="Faturalar stoğa kendiliğinden girsin"
          description={
            state.next
              ? `Şimdi ${state.on ? "açık" : "kapalı"}; ${dayAblativeTR(state.next.from)} itibaren ${state.next.on ? "açılacak" : "kapanacak"}.`
              : state.since
                ? `Şimdi ${state.on ? "açık" : "kapalı"} (${dayAblativeTR(state.since)} itibaren).`
                : "Açık (varsayılan): eşlenmiş kalem faturanın gününde stoğa girer."
          }
          label={`${branchName}: faturayla stok girişi`}
          checked={state.on}
          disabled={pending}
          onChange={change}
        />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="stok-fatura-gun">Değişiklik şu günden itibaren geçerli</Label>
            <Input id="stok-fatura-gun" type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value || today)} className="mt-1 w-44" />
          </div>
          <p className="max-w-md text-xs leading-5 text-ink-mute">
            Önceki girişler kalır, defterin geçmişi değişmez. Geçmiş bir gün seçilemez. Anahtara dokununca seçtiğiniz günden itibaren uygulanır.
          </p>
        </div>
        {recent.length ? (
          <p className="text-xs text-ink-mute">
            Son değişiklikler: {recent.map((c) => `${dayMonthTR(c.from)} ${c.on ? "açık" : "kapalı"}`).join(" · ")}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
