"use client";

import { Calculator } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Field, Input, NumberInput } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { payrollSettingsProblem, type PayrollSettingsInput } from "@/lib/bordro/settings";
import { formatPercentInput, parsePercentInput } from "@/lib/calc/expr";
import { dateTR, pct } from "@/lib/format";
import { savePayrollSettings } from "@/server/actions/payroll-settings";

import { SectionCard } from "./section-card";

/**
 * Ayarlar › Personel bordrosu: bordronun üç saklı ayarı (eski Vergi ayarları; src/lib/bordro/settings.ts). Hesap döneminin
 * başı ve SGK işveren payının elle değeri hesap kuralı sürümü 3 aylarının personel giderini ve nakit planının maaş ve SGK
 * satırını, asgari ücret desteği yalnız nakit planını değiştirir. İşletme geneli (iki şube aynı değerler). Kayıt
 * `savePayrollSettings` (yalnız yönetici; kapanmış sürüm 3 ayını değiştirecekse sunucu reddeder)
 */
export function PayrollSettingsCard({
  saved,
  tableRate,
  maxRate,
  today,
  effect,
}: {
  saved: PayrollSettingsInput;
  /** Kural tablosundaki SGK işveren payı (elle değer yokken kullanılan) */
  tableRate: number;
  /** Elle değerin üst sınırı (indirimsiz yasal oran) */
  maxRate: number;
  /** Bugün (YYYY-MM-DD, Türkiye): tarih denetimi sunucuyla aynı */
  today: string;
  /** Hangi aylardan itibaren etkili (payrollEffectText) */
  effect: string;
}) {
  const router = useRouter();
  const savedRate = formatPercentInput(saved.sgkEmployer, 4);
  const [periodStart, setPeriodStart] = useState(saved.periodStart);
  const [minWageSupport, setMinWageSupport] = useState(saved.minWageSupport);
  const [rateText, setRateText] = useState(savedRate);
  const [busy, setBusy] = useState(false);

  const rate = rateText.trim() === "" ? null : parsePercentInput(rateText);
  const rateBad = rateText.trim() !== "" && rate === null;
  const rateDirty = rateText.trim() !== savedRate;
  // Dokunulmamış SGK değeri gönderilmez (undefined): sunucu kayıtlı değeri birebir korur, sınırı yalnız değişen değere uygular
  const input: PayrollSettingsInput = { periodStart, minWageSupport, sgkEmployer: rateDirty ? rate : undefined };
  const dirty = periodStart !== saved.periodStart || minWageSupport !== saved.minWageSupport || rateDirty;
  const problem = dirty ? (rateBad ? "SGK işveren payı bir oran olmalı (ör. 19,75)" : payrollSettingsProblem(input, today, saved.sgkEmployer ?? null)) : null;

  function reset() {
    setPeriodStart(saved.periodStart);
    setMinWageSupport(saved.minWageSupport);
    setRateText(savedRate);
  }

  async function save() {
    if (!dirty || problem) return;
    setBusy(true);
    const res = await tryAction(() => savePayrollSettings(input));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.data.changes.length ? res.data.changes.join(", ") : "Değişiklik yok", { description: "Nakit planı ve hesap kuralı sürümü 3'teki açık aylar yeni ayarla hesaplanır." });
    router.refresh();
  }

  const summary = `Dönem başı ${dateTR(saved.periodStart)} · SGK işveren ${pct(saved.sgkEmployer ?? tableRate, 2)}${saved.minWageSupport ? " · asgari ücret desteği" : ""}`;

  return (
    <SectionCard
      id="bordro"
      icon={<Calculator />}
      title="Personel bordrosu"
      summary={summary}
      dirty={dirty}
      description="Yasal bordronun üç ayarı: hesap döneminin başı, asgari ücret desteği ve SGK işveren payının elle değeri. İşletme geneli; Tuzla ve Marina aynı değerleri kullanır."
      actions={
        dirty ? (
          <>
            <Button variant="ghost" onClick={reset} disabled={busy}>
              Vazgeç
            </Button>
            <Button onClick={save} disabled={busy || problem !== null}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent className="space-y-4">
        <div className="grid gap-4 @lg:grid-cols-2">
          <Field
            label="Hesap döneminin başı"
            htmlFor="s-bordro-donem"
            hint="İşe başlama günü (vergi levhası). Bordro bu aydan önce hesaplanmaz; yıl içi birikimli matrah en erken bu aydan başlar."
          >
            <Input id="s-bordro-donem" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="max-w-56" />
          </Field>
          <Field
            label="SGK işveren payı (%)"
            htmlFor="s-bordro-sgk"
            hint={`Boş bırakılırsa kural tablosundan: ${pct(tableRate, 2)}. Elle değer %10 ile ${pct(maxRate, 2)} (indirimsiz yasal oran) arasında.`}
          >
            <NumberInput
              id="s-bordro-sgk"
              value={rateText}
              placeholder={formatPercentInput(tableRate, 4)}
              onChange={(e) => setRateText(e.target.value)}
              className="max-w-40"
              aria-invalid={problem && rateText.trim() !== "" ? true : undefined}
            />
          </Field>
        </div>
        <ToggleRow
          title="Asgari ücret desteği"
          description="Şartlı destek nakit planındaki SGK priminden düşülür (kişi başına günlük tutar × 30). Gelir-gider'i değiştirmez."
          label="Asgari ücret desteği"
          onText="Düşülür"
          offText="Düşülmez"
          checked={minWageSupport}
          onChange={setMinWageSupport}
        />
        {problem ? (
          <p role="alert" className="text-xs text-bad">
            {problem}
          </p>
        ) : null}
        <p className="text-xs leading-5 text-ink-mute">{effect}</p>
      </CardContent>
    </SectionCard>
  );
}
