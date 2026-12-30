"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Field, NumberInput } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { updateInsightSummary, updateInvoiceLineAi, updatePhotoReading } from "@/server/actions/photos";

import { fotoKartMetin } from "./foto-metin";

/**
 * Fotoğraftan (ve faturadan) okumayı aç / kapat (dokununca kaydedilir) ve günlük sınır (Kaydet ile). Yalnız yönetici.
 */
export function PhotoReadingForm({ enabled: initialEnabled, dailyCap: initialCap }: { enabled: boolean; dailyCap: number }) {
  const kart = useMetin(fotoKartMetin);
  const m = kart.okumaFormu;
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
      toast.success(res.data.enabled ? m.acildi : m.kapandi, { description: m.gunde(res.data.dailyCap) });
    });
  }

  function toggle(v: boolean) {
    setEnabled(v);
    save({ enabled: v, dailyCap: savedCap }, !v);
  }

  function saveCap() {
    const dailyCap = Number(cap.trim());
    // Yalnız rakam: "1.000" Number'la bir okunurdu
    if (!/^\d+$/.test(cap.trim()) || dailyCap > 500) return void toast.error(m.sinirHatasi); // uyari-kodsuz: form
    save({ enabled, dailyCap }, enabled);
  }

  return (
    <div className="space-y-3">
      <ToggleRow
        title={kart.baslik}
        description={m.aciklama}
        label={kart.baslik}
        checked={enabled}
        onChange={toggle}
        disabled={pending}
      />
      <div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={m.sinir} htmlFor="foto-cap" className="w-36">
            <NumberInput id="foto-cap" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} />
          </Field>
          <Button onClick={saveCap} disabled={pending || cap.trim() === String(savedCap)}>
            {pending ? m.kaydediliyor : m.kaydet}
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-ink-mute">{m.sinirNotu}</p>
      </div>
    </div>
  );
}

/**
 * Fatura kalemi önerisi aç / kapat (dokununca kaydedilir; ST1-AI). Kapalıyken Bekleyen girişler ve Paraşüt'te kalemler
 * modele gitmez, ekran addaki paket kanıtıyla yetinir. Yalnız yönetici
 */
export function InvoiceLineAiToggle({ enabled: initial, disabled }: { enabled: boolean; disabled?: boolean }) {
  const m = useMetin(fotoKartMetin).kalem;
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
      toast.success(res.data ? m.acildi : m.kapandi);
    });
  }
  return (
    <ToggleRow
      title={m.baslik}
      description={m.aciklama}
      label={m.baslik}
      checked={enabled}
      onChange={toggle}
      disabled={pending || disabled}
    />
  );
}

/** İçgörü özeti (AI1 Katman 2): aç / kapat; kapalıyken Genel bakış'ta günlük yapay zekâ özeti yazılmaz */
export function InsightSummaryToggle({ enabled: initial, disabled }: { enabled: boolean; disabled?: boolean }) {
  const m = useMetin(fotoKartMetin).icgoru;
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
      toast.success(res.data ? m.acildi : m.kapandi);
    });
  }
  return (
    <ToggleRow
      title={m.baslik}
      description={m.aciklama}
      label={m.baslik}
      checked={enabled}
      onChange={toggle}
      disabled={pending || disabled}
    />
  );
}
