"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Field, NumberInput } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { updateInsightSummary, updateInvoiceLineAi, updatePhotoReading } from "@/server/actions/photos";

/**
 * Fotoğraftan (ve faturadan) okumayı aç / kapat (dokununca kaydedilir) ve günlük sınır (Kaydet ile). Yalnız yönetici.
 */
export function PhotoReadingForm({ enabled: initialEnabled, dailyCap: initialCap }: { enabled: boolean; dailyCap: number }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [savedCap, setSavedCap] = useState(initialCap);
  const [cap, setCap] = useState(String(initialCap));
  const [pending, start] = useActionTransition();

  function save(next: { enabled: boolean; dailyCap: number }, previous: boolean) {
    start(async () => {
      const res = await updatePhotoReading(next);
      if (!res.ok) {
        setEnabled(previous);
        return void toast.error(res.error);
      }
      setSavedCap(res.data.dailyCap);
      toast.success(`Fotoğraftan okuma ${res.data.enabled ? "açık" : "kapalı"}`, { description: `Günde en çok ${res.data.dailyCap} okuma` });
    });
  }

  function toggle(v: boolean) {
    setEnabled(v);
    save({ enabled: v, dailyCap: savedCap }, !v);
  }

  function saveCap() {
    const dailyCap = Number(cap.trim());
    if (!cap.trim() || !Number.isInteger(dailyCap) || dailyCap < 0 || dailyCap > 500) return void toast.error("Günde en çok: 0 ile 500 arası bir tam sayı yazın");
    save({ enabled, dailyCap }, enabled);
  }

  return (
    <div className="space-y-3">
      <ToggleRow
        title="Fotoğraftan okuma"
        description="Kapalıyken fotoğraf yine eklenir, rakamlar elle yazılır; fatura da okunmaz."
        label="Fotoğraftan okuma"
        checked={enabled}
        onChange={toggle}
        disabled={pending}
      />
      <div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Günde en çok" htmlFor="foto-cap" className="w-36">
            <NumberInput id="foto-cap" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} />
          </Field>
          <Button onClick={saveCap} disabled={pending || cap.trim() === String(savedCap)}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-ink-mute">Sınır dolunca o gün okuma durur.</p>
      </div>
    </div>
  );
}

/**
 * Fatura kalemi önerisi aç / kapat (dokununca kaydedilir; ST1-AI). Kapalıyken Bekleyen girişler ve Paraşüt'te kalemler
 * modele gitmez, ekran addaki paket kanıtıyla yetinir. Yalnız yönetici
 */
export function InvoiceLineAiToggle({ enabled: initial, disabled }: { enabled: boolean; disabled?: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [pending, start] = useActionTransition();
  function toggle(v: boolean) {
    setEnabled(v);
    start(async () => {
      const res = await updateInvoiceLineAi(v);
      if (!res.ok) {
        setEnabled(!v);
        return void toast.error(res.error);
      }
      toast.success(`Fatura kalemi önerisi ${res.data ? "açık" : "kapalı"}`);
    });
  }
  return (
    <ToggleRow
      title="Fatura kalemi önerisi"
      description="Bekleyen girişler'de ve Paraşüt'te bağlanmamış kaleme hammadde, paket çarpanı ve birim fiyat önerir (önce Claude Haiku, emin değilse Claude Opus). Siz Uygula demedikçe hiçbir şey yazılmaz."
      label="Fatura kalemi önerisi"
      checked={enabled}
      onChange={toggle}
      disabled={pending || disabled}
    />
  );
}

/** İçgörü özeti (AI1 Katman 2): aç / kapat; kapalıyken Genel bakış'ta günlük yapay zekâ özeti yazılmaz */
export function InsightSummaryToggle({ enabled: initial, disabled }: { enabled: boolean; disabled?: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [pending, start] = useActionTransition();
  function toggle(v: boolean) {
    setEnabled(v);
    start(async () => {
      const res = await updateInsightSummary(v);
      if (!res.ok) {
        setEnabled(!v);
        return void toast.error(res.error);
      }
      toast.success(`İçgörü özeti ${res.data ? "açık" : "kapalı"}`);
    });
  }
  return (
    <ToggleRow
      title="İçgörü özeti"
      description="Genel bakış'taki içgörülerden günde bir kez 3-4 cümlelik sabah özeti yazar (Claude Haiku; ayda en çok 1 $). Yalnız notların metni gider; kişi adı ve maaş gitmez."
      label="İçgörü özeti"
      checked={enabled}
      onChange={toggle}
      disabled={pending || disabled}
    />
  );
}
