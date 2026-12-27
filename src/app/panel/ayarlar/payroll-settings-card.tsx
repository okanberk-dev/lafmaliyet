"use client";

import { Calculator } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Field, Input, NumberInput } from "@/components/ui/form";
import { ToggleRow } from "@/components/ui/toggle-row";
import { bordroAyariMetin } from "@/lib/bordro/ayar-metin";
import { payrollSettingsProblem, SGK_EMPLOYER_OVERRIDE_MIN, type PayrollSettingsInput } from "@/lib/bordro/settings";
import { belirsizMi, sayiYa } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { savePayrollSettings } from "@/server/actions/payroll-settings";

import { yazimiCevir } from "./fields";
import { ayarBolumuMetin } from "./sayfa-metin";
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
  const dil = useDil();
  const { kart: m, sorun } = useMetin(bordroAyariMetin);
  const bolum = useMetin(ayarBolumuMetin);
  const { pct, tarih, yuzdeGirdisi, yuzdeOku } = useBicim();
  const savedRate = yuzdeGirdisi(saved.sgkEmployer, 4);
  const [periodStart, setPeriodStart] = useState(saved.periodStart);
  const [minWageSupport, setMinWageSupport] = useState(saved.minWageSupport);
  const [rateText, setRateText] = useState(savedRate);
  const [busy, setBusy] = useState(false);

  // Dil kart açıkken değişince kutudaki oran yeni dilin yazımına çevrilir
  useYazimDili(dil, (yazildigi) => setRateText((yazi) => yazimiCevir(yazi, "pct", yazildigi, dil)));

  const okunan = rateText.trim() === "" ? null : yuzdeOku(rateText);
  const rate = sayiYa(okunan);
  const rateBad = rateText.trim() !== "" && rate === null;
  const rateDirty = rateText.trim() !== savedRate;
  // Dokunulmamış SGK değeri gönderilmez (undefined): sunucu kayıtlı değeri birebir korur, sınırı yalnız değişen değere uygular
  const input: PayrollSettingsInput = { periodStart, minWageSupport, sgkEmployer: rateDirty ? rate : undefined };
  const dirty = periodStart !== saved.periodStart || minWageSupport !== saved.minWageSupport || rateDirty;
  const problem = dirty ? (rateBad ? (belirsizMi(okunan) ? belirsizSozu(rateText, dil) : sorun.oranOrnek) : payrollSettingsProblem(input, today, saved.sgkEmployer ?? null, dil)) : null;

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
    toast.success(res.data.changes.length ? res.data.changes.join(", ") : m.degisiklikYok, { description: m.kaydedildiNe });
    router.refresh();
  }

  const summary = m.ozet(tarih(saved.periodStart), pct(saved.sgkEmployer ?? tableRate, 2), saved.minWageSupport);

  return (
    <SectionCard
      id="bordro"
      icon={<Calculator />}
      title={bolum.bordro}
      summary={summary}
      dirty={dirty}
      description={m.aciklama}
      actions={
        dirty ? (
          <>
            <Button variant="ghost" onClick={reset} disabled={busy}>
              {m.vazgec}
            </Button>
            <Button onClick={save} disabled={busy || problem !== null}>
              {busy ? m.kaydediliyor : m.kaydet}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent className="space-y-4">
        <div className="grid gap-4 @lg:grid-cols-2">
          <Field
            label={m.donem}
            htmlFor="s-bordro-donem"
            hint={m.donemIpucu}
          >
            <Input id="s-bordro-donem" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="max-w-56" />
          </Field>
          <Field
            label={m.sgk}
            htmlFor="s-bordro-sgk"
            hint={m.sgkIpucu(pct(tableRate, 2), pct(SGK_EMPLOYER_OVERRIDE_MIN, 0), pct(maxRate, 2))}
          >
            <NumberInput
              id="s-bordro-sgk"
              value={rateText}
              placeholder={yuzdeGirdisi(tableRate, 4)}
              onChange={(e) => setRateText(e.target.value)}
              className="max-w-40"
              aria-invalid={problem && rateText.trim() !== "" ? true : undefined}
            />
          </Field>
        </div>
        <ToggleRow
          title={m.destek}
          description={m.destekAciklama}
          label={m.destek}
          onText={m.dusulur}
          offText={m.dusulmez}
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
