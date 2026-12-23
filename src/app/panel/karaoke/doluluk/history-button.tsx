"use client";

import { History } from "lucide-react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { historyToast } from "@/lib/karaoke/occupancy-text";
import { importKaraokeHistoryNow } from "@/server/actions/karaoke-doluluk";

import { dolulukMetin } from "./doluluk-metin";

/**
 * "Geçmişi siteden al" / "Devam et" / "Yeniden al": laffogato.net'in geçmiş rezervasyonlarını ay ay alır (en çok 45 sn;
 * yetmezse kalanı Devam et ile). Bitince bildirim çıkar, sayfa sunucu eylemiyle yenilenir.
 */
export function HistoryButton({ label, variant = "secondary" }: { label: string; variant?: "primary" | "secondary" }) {
  const dil = useDil();
  const m = useMetin(dolulukMetin);
  const [pending, start] = useActionTransition();

  function run() {
    start(async () => {
      const res = await importKaraokeHistoryNow();
      if (!res.ok) return void toast.error(res.error);
      const t = historyToast(res.data, dil);
      (t.tone === "success" ? toast.success : t.tone === "info" ? toast.warning : toast.error)(t.text);
    });
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button variant={variant} size="sm" onClick={run} disabled={pending}>
        <History size={14} aria-hidden="true" /> {pending ? m.aliniyor : label}
      </Button>
      {pending ? (
        <span role="status" className="text-xs text-ink-mute">
          {m.siteAyAyOkunuyor}
        </span>
      ) : null}
    </span>
  );
}
