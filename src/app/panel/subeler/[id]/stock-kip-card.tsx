"use client";

import { Boxes } from "lucide-react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { effectiveKip, STOCK_LEDGER_KIP_LABEL, STOCK_LEDGER_KIPS, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { saveStockLedgerKip } from "@/server/actions/branch-settings";

/**
 * Şube ayarları › Stok kipi (şube ayarı stok.defter.kip; ST1-4c, tasarım §9.1; docs/STOK-DEFTERI.md › Stok kipi): faturalı
 * şubede girişler faturadan gelir, eksi bakiye "faturası gelmemiş olabilir" diye kırmızı; faturasız şubede girişler mal
 * girişi ve transferden, eksi bakiye "giriş kaydı yok" diye gri. Hesap aynıdır, yalnız uyarıların dili değişir. "Varsayılan":
 * şubeye fatura geliyorsa faturalı. Seçim hemen kaydedilir (tek işlem, işlem geçmişine yazılır)
 */
export function StockKipCard({ branchId, branchName, kip, invoicesLinked }: { branchId: string; branchName: string; kip: StockLedgerKip | null; invoicesLinked: boolean }) {
  const [pending, start] = useActionTransition();
  const fallback = STOCK_LEDGER_KIP_LABEL[effectiveKip(null, invoicesLinked)].toLocaleLowerCase("tr");

  function change(value: string) {
    const next = (STOCK_LEDGER_KIPS as readonly string[]).includes(value) ? (value as StockLedgerKip) : null;
    start(async () => {
      const res = await saveStockLedgerKip({ branchId, kip: next });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${branchName}: stok kipi ${next ? STOCK_LEDGER_KIP_LABEL[next].toLocaleLowerCase("tr") : `varsayılan (${fallback})`}`);
    });
  }

  return (
    <Card id="stok-kipi" className="scroll-mt-20">
      <CardHeader
        icon={<Boxes />}
        title="Stok kipi"
        description="Sürekli stokta mal bu şubeye faturayla mı, yoksa mal girişi ve transferle mi geliyor? Hesap aynıdır; yalnız eksi bakiyenin uyarısı değişir."
      />
      <div className="px-5 pb-5">
        <Field label={`${branchName}: stok kipi`} htmlFor="stok-kipi-secim" hint="Faturalı: eksi bakiye kırmızı, faturası gelmemiş olabilir. Faturasız: eksi bakiye gri, giriş kaydı yok.">
          <Select id="stok-kipi-secim" value={kip ?? ""} disabled={pending} onChange={(e) => change(e.target.value)} className="max-w-xs">
            <option value="">Varsayılan ({fallback})</option>
            {STOCK_LEDGER_KIPS.map((k) => (
              <option key={k} value={k}>
                {STOCK_LEDGER_KIP_LABEL[k]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Card>
  );
}
