"use client";

import { ArchiveRestore } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { restoreBranch } from "@/server/actions/branches";

/*
 * Silinenler (Yönetim konsolu › Şubeler ve kasalar › Silinenler; docs/SUBE.md › Şube işlemleri › Silme): satırın "Geri al"
 * düğmesi. Sunucu eylemi restoreBranch (yalnız asıl yönetici, konsol oturumuyla); şube kapalı döner
 */

/** Silinenler satırının geri alma düğmesi (onaylı) */
export function GeriAlDugmesi({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [soru, setSoru] = useState(false);
  const [bekliyor, basla] = useActionTransition();

  function geriAl() {
    basla(async () => {
      const r = await restoreBranch({ id });
      if (!r.ok) return void toast.error(r.error);
      setSoru(false);
      toast.success(`${name} geri alındı (kapalı)`);
      router.refresh();
    });
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setSoru(true)} disabled={bekliyor} className="max-sm:w-full" aria-label={`${name}: geri al`}>
        <ArchiveRestore className="size-4" aria-hidden="true" /> Geri al
      </Button>
      <ConfirmDialog
        open={soru}
        onClose={() => setSoru(false)}
        onConfirm={geriAl}
        pending={bekliyor}
        tone="primary"
        confirmLabel="Geri al"
        title={`${name} geri alınsın mı?`}
        description="Şube kapalı olarak geri döner: listelerde kapalı şube olarak görünür, kasası bağlanmaz. Yeniden açmak için şubenin Açık / kapalı kartını kullanın."
      />
    </>
  );
}
