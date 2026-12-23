"use client";

import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { refreshStockOnline } from "@/server/actions/stock-estimate";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { tahminiMetin } from "./metin";

/**
 * Tahmini stok › "Online siparişleri yenile" (yönetici; docs/STOK-TAHMINI.md § 2): şubenin verilen aylarının online
 * siparişlerini siteden çeker. Sonra sayfa sunucudan yenilenir (eylem refresh() çağırır). Kâr-zarar ve tüketim değişmez.
 */
export function OnlineRefresh({ months, branchId }: { months: string[]; branchId: string }) {
  const m = useMetin(tahminiMetin);
  const { monthLabel } = ortakBicim(useDil());
  const [pending, start] = useActionTransition();

  function run() {
    if (pending || !months.length) return;
    start(async () => {
      const res = await refreshStockOnline({ months, branchId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const failed = res.data.failed.map((f) => `${monthLabel(f.month)}: ${f.error}`).join(" · ");
      if (failed) toast.warning(m.online.alindi(res.data.ok.join(", ")), { description: failed });
      else toast.success(m.online.onlineSiparislerAlindi(res.data.ok.join(", ")));
    });
  }

  return (
    <Button type="button" variant="secondary" size="xs" onClick={run} disabled={pending} aria-busy={pending || undefined}>
      <RefreshCw aria-hidden="true" className={pending ? "size-3.5 motion-safe:animate-spin" : "size-3.5"} />
      {pending ? m.online.aliniyor : m.online.sitedenAl}
    </Button>
  );
}
