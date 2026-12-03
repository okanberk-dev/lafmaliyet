"use client";

import { useEffect, useState } from "react";

import { Field, Input } from "@/components/ui/form";
import { Segmented } from "@/components/ui/segmented";
import { effectiveLocalValue, nextDayStartLabel, resolveEffective, type EffectiveMode } from "@/lib/prices/branch";

/**
 * Şube fiyatı formlarının "Geçerlilik" seçimi (P7-b; docs/FIYATLAR.md › Şube fiyatı): Hemen, Yarın 05:00 (gerçek günüyle;
 * gece "Bugün 05:00") ya da başka bir an. Seçim açıkça görünür; varsayılan Hemen (sahibin kararı: fiyat değiştirince hemen
 * geçerli olsun; Tuzla ve Marina aynı). Üç form kullanır: Fiyatlar › Şube fiyatı, bağsız kalemin şube fiyatı penceresi ve
 * Toplu değiştir › Şube. Saf kural src/lib/prices/branch.ts › resolveEffective.
 */
export function useEffectiveChoice(defaultIso: string) {
  const [mode, setMode] = useState<EffectiveMode>("hemen");
  const [custom, setCustom] = useState(() => effectiveLocalValue(defaultIso));
  // Etiket ve "Hemen" dakikada bir tazelenir (pencere uzun açık kalabilir); kayıt anında yeniden hesaplanır
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const effective = resolveEffective(mode, custom, now);
  return {
    mode,
    setMode,
    custom,
    setCustom,
    now,
    effective,
    /** Kayıt anının seçimi ("Hemen" o anın kendisi) */
    atSave: () => resolveEffective(mode, custom, new Date()),
  };
}

export type EffectiveChoiceState = ReturnType<typeof useEffectiveChoice>;

const HINT: Record<EffectiveMode, string> = {
  hemen: "Kaydedince geçerli olur. Kasa yeni fiyatı birkaç dakika içinde alır; kapalıysa açılınca.",
  yarin: "Bu andan önce satılanlar eski fiyatıyla kalır; kasa yeni fiyatı bu anda kendisi alır.",
  baska: "İstanbul saatiyle; en çok 90 gün ileri. Bu andan önce satılanlar eski fiyatıyla kalır.",
};

/**
 * `onlyNow`: yalnız Hemen (site Tuzla için ileri tarihli fiyatı henüz kabul etmiyor); seçim görünmez, ipucu nedenini
 * söyler
 */
export function EffectiveChoice({ id, state, extraHint, compact, onlyNow }: { id: string; state: EffectiveChoiceState; extraHint?: string; compact?: boolean; onlyNow?: string }) {
  const { mode, setMode, custom, setCustom, now, effective } = state;
  if (onlyNow)
    return (
      <Field label="Geçerlilik" hint={[HINT.hemen, onlyNow, extraHint].filter(Boolean).join(" ")}>
        <p className="text-sm text-ink">Hemen</p>
      </Field>
    );
  return (
    <Field label="Geçerlilik" htmlFor={mode === "baska" ? id : undefined} error={effective.ok ? null : effective.error} hint={[HINT[mode], extraHint].filter(Boolean).join(" ")}>
      <div className="space-y-2">
        <Segmented<EffectiveMode>
          value={mode}
          onChange={setMode}
          label="Geçerlilik"
          stretch
          options={[
            { value: "hemen", label: "Hemen" },
            { value: "yarin", label: nextDayStartLabel(now) },
            { value: "baska", label: "Başka an" },
          ]}
        />
        {mode === "baska" ? <Input id={id} type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} className={compact ? "h-11 sm:h-9" : "h-11 sm:h-10"} /> : null}
      </div>
    </Field>
  );
}
