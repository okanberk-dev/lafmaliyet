"use client";

import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { testSiteLinks } from "@/server/actions/site-links";

import { siteSinamaMetin } from "./site-sinama-metin";

/** Ayarlar › laffogato.net: dört bağlantıyı şimdi çeker, sonucu bildirir; kart yeni durumu gösterir */
export function SiteLinksTest() {
  const m = useMetin(siteSinamaMetin);
  const [pending, start] = useActionTransition();
  return (
    <Button
      variant="secondary"
      className="max-sm:w-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await testSiteLinks();
          if (!res.ok) return void toast.error(res.error);
          const failed = res.data.filter((c) => !c.ok);
          if (failed.length === 0) toast.success(m.calisiyor);
          else toast.error(m.hata(failed.length), { description: failed.map((c) => `${m.baglanti[c.key]}: ${c.error}`).join(" · ") });
        })
      }
    >
      <RefreshCw size={15} aria-hidden="true" className={pending ? "animate-spin" : undefined} />
      {pending ? m.sinaniyor : m.sina}
    </Button>
  );
}
