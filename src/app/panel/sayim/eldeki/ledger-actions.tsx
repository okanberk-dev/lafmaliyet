"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { startStockLedger, stopStockLedger } from "@/server/actions/stok-defteri";

/**
 * Sürekli stoğu başlat (yönetici; docs/STOK-DEFTERI.md): onay penceresi başlangıç sayımını, ilk günü ve geri alınamaz
 * olduğunu söyler. Ay sunucunun seçtiği tek aydır (şubenin en son tam sayımı); sunucu yeniden denetler.
 */
export function StartLedgerButton({ branchId, month, title, description }: { branchId: string; month: string; title: string; description: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await startStockLedger({ branchId, month });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success("Sürekli stok başladı");
    });
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>Sürekli stoğu başlat</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={confirm} title={title} description={description} confirmLabel="Başlat" tone="primary" pending={pending} />
    </>
  );
}

/** Sürekli stoğu durdur (yönetici): açık dönem kapanır, okunur kalır; yeniden başlatma yalnız daha yeni bir tam sayımla */
export function StopLedgerButton({ branchId, branchName }: { branchId: string; branchName: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useActionTransition();
  function confirm() {
    start(async () => {
      const res = await stopStockLedger({ branchId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success("Sürekli stok durduruldu");
    });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Durdur
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        title={`${branchName}: sürekli stok durdurulsun mu?`}
        description="Dönem kapanır ve okunur kalır; hiçbir kayıt silinmez, Stok sayımı ve Gelir-gider değişmez. Yeniden başlatmak için daha yeni bir tam sayım gerekir."
        confirmLabel="Durdur"
        pending={pending}
      />
    </>
  );
}
