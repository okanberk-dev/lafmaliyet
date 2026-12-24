"use client";

import { Eye, Send } from "lucide-react";
import { useOptimistic, useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { recipientsText } from "@/lib/weekly/text";
import { previewWeekly, saveWeeklyEnabled, sendWeeklySample } from "@/server/actions/weekly";

import type { SinirliBildirim } from "./notifications-section";
import { odemelerMetin } from "./odemeler-metin";
import { Sheet, SHEET_BTN } from "./sheet";

/** Ödemeler'deki satırın verisi (src/server/weekly/send.ts loadWeeklyPanel) */
export interface WeeklyPanel {
  enabled: boolean;
  /** Etkin yöneticilerin adı */
  recipients: string[];
  /** Bu haftanın durumu (src/lib/weekly/text.ts weeklyStatusText) */
  status: string;
  /** Açıkken durum: anahtar açılırken, sunucunun yanıtından önce gösterilir */
  onStatus: string;
}

type Preview = { subject: string; html: string; items: number; failed: string[]; empty: boolean; note?: string | null };

/**
 * E-posta bildirimleri › Haftalık özet: açma / kapama, kime gittiği, bu haftanın durumu, önizleme ve kendine örnek
 * (docs/HAFTALIK-OZET.md). Hatırlatma e-postalarının anahtarından ayrı. Şubelerle sınırlı yöneticide (`sinirli`) anahtar ve
 * yöneticilerin adları yok; önizleme ve örnek yalnız işletme geneli onunsa.
 */
export function WeeklyRow({ weekly, emailConfigured, sinirli = null }: { weekly: WeeklyPanel; emailConfigured: boolean; sinirli?: SinirliBildirim | null }) {
  const dil = useDil();
  const m = useMetin(odemelerMetin);
  const [pending, start] = useActionTransition();
  // Hangi düğme bekliyor ("Hazırlanıyor…"): geçişten önce, eşzamanlı yazılır (geçişin içindeki durum sonunda görünür)
  const [which, setWhich] = useState<"toggle" | "preview" | "sample" | null>(null);
  const [enabled, setEnabled] = useOptimistic(weekly.enabled);
  const [preview, setPreview] = useState<Preview | null>(null);

  const toggle = (on: boolean) => {
    setWhich("toggle");
    start(async () => {
      setEnabled(on);
      const r = await saveWeeklyEnabled(on);
      if (!r.ok) return void toast.error(r.error);
      toast.success(on ? m.haftalikOzetAcildi : m.haftalikOzetKapatildi);
    });
  };

  const openPreview = () => {
    setWhich("preview");
    start(async () => {
      const r = await previewWeekly();
      if (!r.ok) return void toast.error(r.error);
      setPreview(r.data);
    });
  };

  const sendSample = () => {
    setWhich("sample");
    start(async () => {
      const r = await sendWeeklySample();
      if (!r.ok) return void toast.error(r.error);
      toast.success(m.ornekAdresineGonderildi(r.data.to), { description: r.data.items ? m.madde(r.data.items) : m.buHaftaDikkatIsteyen });
    });
  };

  return (
    <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">{m.haftalikOzet}</p>
          <p className="mt-0.5 text-xs leading-5 break-words text-ink-mute">
            {m.herPazartesiSabahiKisa}{sinirli ? null : ` ${recipientsText(weekly.recipients, dil)}`}
          </p>
        </div>
        {sinirli ? (
          <Badge tone={enabled ? "green" : "gray"}>{enabled ? m.acik : m.kapali2}</Badge>
        ) : (
          <Switch checked={enabled} showText onText={m.acik} offText={m.kapali2} label={m.haftalikOzet} disabled={pending} className="pointer-coarse:h-11" onChange={toggle} />
        )}
      </div>
      <p className="mt-2 text-xs leading-5 break-words text-ink-soft">{enabled === weekly.enabled ? weekly.status : enabled ? weekly.onStatus : m.kapaliPazartesiEPostasi}</p>
      {!sinirli || sinirli.isletme ? (
        <div className="mt-3 grid gap-2 @lg:flex @lg:flex-wrap">
          <Button variant="secondary" disabled={pending} onClick={openPreview} className="max-sm:h-12 max-sm:justify-start">
            <Eye size={15} /> {pending && which === "preview" ? m.hazirlaniyor : m.haftalikOzetiOnizle}
          </Button>
          <Button variant="secondary" disabled={pending || !emailConfigured} onClick={sendSample} className="max-sm:h-12 max-sm:justify-start">
            <Send size={15} /> {pending && which === "sample" ? m.hazirlaniyor : m.ornegiBanaGonder}
          </Button>
        </div>
      ) : null}
      {!emailConfigured && !sinirli ? <p className="mt-1.5 px-1 text-xs text-ink-mute">{m.ornekGonderimiResendAnahtari}</p> : null}

      {preview ? (
        <Sheet
          open
          onClose={() => setPreview(null)}
          size="lg"
          title={m.haftalikOzetOnizlemesi}
          description={`${preview.empty ? m.buHaftaDikkatIsteyenBir : m.pazartesiGidenEPosta(preview.items)}${preview.failed.length ? m.okunamadi(preview.failed.join(", ")) : ""}${preview.note ? ` ${preview.note}` : ""}`}
          bodyClassName="px-0 sm:px-0 pb-0"
          footer={
            <Button variant="secondary" onClick={() => setPreview(null)} className={SHEET_BTN}>
              {m.kapat}
            </Button>
          }
        >
          <p className="px-5 pb-2 text-[13px] text-ink-mute sm:px-6">
            {m.konu} <span className="font-medium break-words text-ink">{preview.subject}</span>
          </p>
          <iframe title={m.haftalikOzetOnizlemesi} srcDoc={preview.html} sandbox="" className="block h-[min(70dvh,640px)] w-full border-0 bg-panel" />
        </Sheet>
      ) : null}
    </div>
  );
}
