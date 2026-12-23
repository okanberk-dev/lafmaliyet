"use client";

import { Check, Download, EllipsisVertical, Share, SquarePlus, Smartphone } from "lucide-react";
import { useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";

import { hesapMetin } from "@/app/panel/hesap/hesap-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader } from "@/components/ui/card";
import { installServerSnapshot, installSnapshot, promptInstall, subscribeInstall } from "@/lib/app-mode";

/** Adım satırı: numara, simge, metin */
function Step({ n, icon, children }: { n: number; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-[12px] font-semibold text-ink tabular">
        {n}
      </span>
      <span className="min-w-0 pt-0.5 text-sm leading-5 text-ink-soft">
        {children}
        <span aria-hidden="true" className="ml-1.5 inline-grid size-6 place-items-center rounded-md bg-sunken align-middle text-ink [&>svg]:size-3.5">
          {icon}
        </span>
      </span>
    </li>
  );
}

/**
 * Hesabım › "Telefona uygulama olarak ekle" (yalnız yönetici; personelin ekranları değişmez, K19). Ana ekrana eklenen
 * panel kendi penceresinde açılır: tarayıcı çubuğu yok, AsilPOS simgesi ve açılış ekranı, aşağı çekince yenilenir
 * (`AppMode`). Chrome ve Edge'de tek dokunuşla yükleme penceresi (`beforeinstallprompt`), iPhone / iPad'de Paylaş ›
 * Ana Ekrana Ekle adımları, ötekilerde tarayıcı menüsü. Uygulama penceresinde açıksa yalnız "açık" rozeti.
 */
export function InstallAppCard() {
  const m = useMetin(hesapMetin);
  const state = useSyncExternalStore(subscribeInstall, installSnapshot, installServerSnapshot);
  const [pending, start] = useTransition();
  const done = state.standalone || state.installed;

  return (
    <>
      <CardHeader
        icon={<Smartphone />}
        title={m.uygulama.baslik}
        description={m.uygulama.aciklama}
      />
      <CardContent className="space-y-4">
        {done ? (
          <Badge tone="green" dot>
            {state.standalone ? m.uygulama.acik : m.uygulama.yuklendi}
          </Badge>
        ) : state.canPrompt ? (
          <Button
            variant="dark"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const ok = await promptInstall();
                if (ok) toast.success(m.uygulama.yuklendi);
              })
            }
            className="max-sm:w-full"
          >
            <Download size={16} aria-hidden="true" /> {m.uygulama.yukle}
          </Button>
        ) : state.platform === "ios" ? (
          <ol className="space-y-3" aria-label={m.uygulama.iosBaslik}>
            <Step n={1} icon={<Share />}>
              {m.uygulama.ios1}
            </Step>
            <Step n={2} icon={<SquarePlus />}>
              {m.uygulama.ios2}
            </Step>
            <Step n={3} icon={<Check />}>
              {m.uygulama.ios3}
            </Step>
          </ol>
        ) : (
          <ol className="space-y-3" aria-label={m.uygulama.digerBaslik}>
            <Step n={1} icon={<EllipsisVertical />}>
              {m.uygulama.diger1}
            </Step>
            <Step n={2} icon={<Download />}>
              {m.uygulama.diger2}
            </Step>
          </ol>
        )}
      </CardContent>
    </>
  );
}
