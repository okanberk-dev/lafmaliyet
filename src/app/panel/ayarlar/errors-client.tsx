"use client";

import { Check, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { resolveAllErrorEntries, resolveErrorEntry } from "@/server/actions/error-log";

import { hatalarMetin } from "./hatalar-metin";

/** Satırın "Çözüldü"sü: satır açık listeden çıkar, hata yeniden görülürse geri gelir */
export function ResolveErrorButton({ id }: { id: number }) {
  const m = useMetin(hatalarMetin);
  const router = useRouter();
  const [pending, start] = useActionTransition();
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await resolveErrorEntry(id);
          if (!res.ok) return void toast.error(res.error);
          router.refresh();
        })
      }
    >
      <Check size={14} aria-hidden="true" /> {m.cozuldu}
    </Button>
  );
}

/** Açık satırların hepsi çözüldü */
export function ResolveAllErrorsButton({ count }: { count: number }) {
  const m = useMetin(hatalarMetin);
  const router = useRouter();
  const [pending, start] = useActionTransition();
  return (
    <Button
      variant="secondary"
      disabled={pending}
      className="max-sm:w-full"
      onClick={() =>
        start(async () => {
          const res = await resolveAllErrorEntries();
          if (!res.ok) return void toast.error(res.error);
          toast.success(res.data.resolved ? m.isaretlendi(res.data.resolved) : m.acikSatirYok);
          router.refresh();
        })
      }
    >
      <CheckCheck size={16} aria-hidden="true" /> {m.hepsiCozuldu(count)}
    </Button>
  );
}
