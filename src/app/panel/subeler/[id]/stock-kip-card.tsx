"use client";

import { Boxes } from "lucide-react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { effectiveKip, STOCK_LEDGER_KIPS, stockLedgerKipLabel, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { saveStockLedgerKip } from "@/server/actions/branch-settings";

import { ayarMetin } from "./ayar-metin";

/**
 * Şube ayarları › Stok kipi (şube ayarı stok.defter.kip; ST1-4c, tasarım §9.1; docs/STOK-DEFTERI.md › Stok kipi): faturalı
 * şubede girişler faturadan gelir, eksi bakiye "faturası gelmemiş olabilir" diye kırmızı; faturasız şubede girişler mal
 * girişi ve transferden, eksi bakiye "giriş kaydı yok" diye gri. Hesap aynıdır, yalnız uyarıların dili değişir. "Varsayılan":
 * şubeye fatura geliyorsa faturalı. Seçim hemen kaydedilir (tek işlem, işlem geçmişine yazılır)
 */
export function StockKipCard({ branchId, branchName, kip, invoicesLinked }: { branchId: string; branchName: string; kip: StockLedgerKip | null; invoicesLinked: boolean }) {
  const dil = useDil();
  const m = useMetin(ayarMetin).stokKipi;
  const [pending, start] = useActionTransition();
  const adlar = stockLedgerKipLabel(dil);
  /** Kipin cümle içindeki adı ("faturalı", "with invoices") */
  const cumlede = (k: StockLedgerKip) => adlar[k].toLocaleLowerCase(dil === "en" ? "en-GB" : "tr");
  const fallback = cumlede(effectiveKip(null, invoicesLinked));

  function change(value: string) {
    const next = (STOCK_LEDGER_KIPS as readonly string[]).includes(value) ? (value as StockLedgerKip) : null;
    start(async () => {
      const res = await saveStockLedgerKip({ branchId, kip: next });
      if (!res.ok) return void toast.error(res.error);
      toast.success(next ? m.kaydedildi(branchName, cumlede(next)) : m.kaydedildiVarsayilan(branchName, fallback));
    });
  }

  return (
    <Card id="stok-kipi" className="scroll-mt-20">
      <CardHeader
        icon={<Boxes />}
        title={m.baslik}
        description={m.aciklama}
      />
      <div className="px-5 pb-5">
        <Field label={m.alan(branchName)} htmlFor="stok-kipi-secim" hint={m.ipucu}>
          <Select id="stok-kipi-secim" value={kip ?? ""} disabled={pending} onChange={(e) => change(e.target.value)} className="max-w-xs">
            <option value="">{m.varsayilan(fallback)}</option>
            {STOCK_LEDGER_KIPS.map((k) => (
              <option key={k} value={k}>
                {adlar[k]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Card>
  );
}
