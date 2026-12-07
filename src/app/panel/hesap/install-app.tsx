"use client";

import { Check, Download, EllipsisVertical, Share, SquarePlus, Smartphone } from "lucide-react";
import { useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";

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
  const state = useSyncExternalStore(subscribeInstall, installSnapshot, installServerSnapshot);
  const [pending, start] = useTransition();
  const done = state.standalone || state.installed;

  return (
    <>
      <CardHeader
        icon={<Smartphone />}
        title="Telefona uygulama olarak ekle"
        description="Panel ana ekrandan kendi penceresinde açılır: tarayıcı çubuğu yok, AsilPOS simgesi; sayfanın başında aşağı çekip bırakınca yenilenir."
      />
      <CardContent className="space-y-4">
        {done ? (
          <Badge tone="green" dot>
            {state.standalone ? "Bu cihazda uygulama olarak açık" : "Yüklendi: ana ekrandaki AsilPOS simgesinden açın"}
          </Badge>
        ) : state.canPrompt ? (
          <Button
            variant="dark"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const ok = await promptInstall();
                if (ok) toast.success("Yüklendi: ana ekrandaki AsilPOS simgesinden açın");
              })
            }
            className="max-sm:w-full"
          >
            <Download size={16} aria-hidden="true" /> Uygulamayı yükle
          </Button>
        ) : state.platform === "ios" ? (
          <ol className="space-y-3" aria-label="iPhone ve iPad'de ana ekrana ekleme">
            <Step n={1} icon={<Share />}>
              Safari&apos;de Paylaş düğmesine dokunun
            </Step>
            <Step n={2} icon={<SquarePlus />}>
              Listeden “Ana Ekrana Ekle”yi seçin
            </Step>
            <Step n={3} icon={<Check />}>
              Sağ üstte “Ekle”ye dokunun
            </Step>
          </ol>
        ) : (
          <ol className="space-y-3" aria-label="Ana ekrana ekleme">
            <Step n={1} icon={<EllipsisVertical />}>
              Tarayıcının menüsünü açın
            </Step>
            <Step n={2} icon={<Download />}>
              “Uygulamayı yükle” ya da “Ana ekrana ekle”yi seçin
            </Step>
          </ol>
        )}
      </CardContent>
    </>
  );
}
