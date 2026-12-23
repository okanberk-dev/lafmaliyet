"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/form";
import { saveStockThreshold } from "@/server/actions/stock-estimate";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { okunanMiktar } from "@/lib/dil/okunan-miktar";
import { taslakMiktari } from "@/lib/dil/taslak-sayi";
import { esikBirimi } from "@/lib/stock-estimate";
import { tahminiMetin } from "./metin";

/**
 * Kritik eşik alanı (yönetici; Tahmini stok, docs/STOK-TAHMINI.md § 4). Sayım biriminde yazılır ("2,5" KG); boş
 * bırakılıp kaydedilince eşik silinir. Kaydet yalnız değer değişince çıkar, Enter da kaydeder. Kayıttan sonra sayfa
 * sunucudan yenilenir; değer değişince alan yeniden kurulur (çağıran `key` verir).
 *
 * Eşik önerisi (`suggestion`, sayım biriminde) alanın yanında küçük düğmedir: dokununca öneri alana yazılır, hiçbir şey
 * kaydedilmez; yönetici Kaydet'e basınca (onay) eşik olur. Öneri alandaki değerle aynıysa düğme çıkmaz.
 */
export function ThresholdInput({
  branchId,
  ingredientId,
  name,
  unit,
  factor,
  initial,
  suggestion,
}: {
  /** Tahminin şubesi (sunucu doğrular) */
  branchId: string;
  ingredientId: number;
  name: string;
  unit: string;
  /** Sayım biriminin çarpanı (KG ve LT'de 1000) */
  factor: number;
  initial: string;
  suggestion?: string | null;
}) {
  const dil = useDil();
  const m = useMetin(tahminiMetin);
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const [pending, start] = useActionTransition();
  // Dil değişince yazılmış eşik yeni dile çevrilir
  useYazimDili(dil, (yazildigi) => setValue(taslakMiktari(value, yazildigi, dil, esikBirimi(factor))));
  const dirty = value.trim() !== initial;
  const okunan = dirty ? okunanMiktar(value, esikBirimi(factor), dil, unit) : null;

  function save() {
    if (!dirty || pending) return;
    start(async () => {
      const res = await saveStockThreshold({ ingredientId, value, yazim: dil, branchId });
      if (!res.ok) {
        setInvalid(true);
        toast.error(`${name}: ${res.error}`);
        return;
      }
      setInvalid(false);
      toast.success(res.data.value === null ? m.esik.esikSilindi(name) : m.esik.esikKaydedildi(name));
    });
  }

  return (
    <form
      className="flex flex-wrap items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <NumberInput
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setInvalid(false);
        }}
        aria-label={m.esik.kritikEsigi(name, unit)}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={okunan ? `esik-okunan-${ingredientId}` : undefined}
        placeholder={m.esik.yok}
        disabled={pending}
        className="w-20"
      />
      <span className="w-11 shrink-0 text-[12px] text-ink-mute">{unit}</span>
      {dirty ? (
        <Button type="submit" variant="secondary" size="xs" disabled={pending}>
          {pending ? m.esik.kaydediliyor : m.esik.kaydet}
        </Button>
      ) : null}
      {suggestion && suggestion !== value.trim() ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={pending}
          onClick={() => {
            setValue(suggestion);
            setInvalid(false);
          }}
          aria-label={m.esik.onerilenEsigiAlanaYaz(name, suggestion, unit)}
          className="tabular"
        >
          {m.esik.oneri(suggestion)}
        </Button>
      ) : null}
      {okunan ? (
        <p id={`esik-okunan-${ingredientId}`} className="w-full text-xs font-medium text-ink-soft tabular">
          {okunan}
        </p>
      ) : null}
    </form>
  );
}
