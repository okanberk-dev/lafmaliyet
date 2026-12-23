"use client";

import { CalendarRange } from "lucide-react";

import { gecmisMetin } from "@/app/panel/giderler/gecmis-metin";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Select } from "@/components/ui/form";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { CHANGE_MODE_LABELS, fromMonthAblative, fromMonthText, type ChangeMode } from "@/lib/month-settings";
import { cn } from "@/lib/utils";

/** Ay bazlı ayarın geçerliliği (docs/AYARLAR.md): "şu aydan itibaren" ya da "yalnız bu ay" ve ay */
export interface Effective {
  mode: ChangeMode;
  month: string;
}

/** Seçicinin ihtiyaç duyduğu ay bilgisi (sunucu hazırlar: src/server/month-settings-view.ts) */
export interface EffectiveMonths {
  /** Seçilebilir aylar, eskiden yeniye (verinin ilk ayından bu aydan 12 ay sonrasına) */
  months: string[];
  /** Bu ay (YYYY-MM, Türkiye saati) */
  current: string;
  /** Kapalı aylar (docs/DONEM-KAPANISI.md): seçilemez, değişiklik onlara dokunamaz */
  closed: string[];
}

export const defaultEffective = (m: EffectiveMonths): Effective => ({ mode: "from", month: m.current });

/** Seçimin açıklaması: hangi aylar değişir, hangileri değişmez */
export function effectiveText(e: Effective, current: string, pastNote?: string, dil: Dil = "tr"): string {
  const soz = gecmisMetin(dil);
  if (e.mode === "only") return soz.yalnizDegisirOncekiVe(fromMonthText(e.month, dil));
  const past = e.month < current ? ` ${pastNote ?? soz.gecmisAylarDahilO}` : soz.oncekiAylarDegismez;
  return soz.itibarenSonrakiKayitliDegisiklige(fromMonthAblative(e.month, dil), past);
}

/**
 * "Hangi aydan?" seçicisi: Ayarlar'ın oranları ve yemek kartı, Maaşlar › SGK oranları, Şubeler › POS oranı ve Gelir-gider'in
 * SGK oranı uyarısı aynı seçiciyi kullanır. Varsayılan bu aydan itibaren; kapalı ay seçilemez (sunucu da reddeder)
 */
export function EffectivePicker({
  value,
  onChange,
  months,
  idPrefix,
  className,
  modes = ["from", "only"],
  pastNote,
}: {
  value: Effective;
  onChange: (e: Effective) => void;
  months: EffectiveMonths;
  idPrefix: string;
  className?: string;
  /**
   * Seçilebilir kipler: varsayılan ikisi de. Tek kip verilirse (hesap kuralı sürümü yalnız "şu aydan itibaren" girilir)
   * öbürü listede yoktur
   */
  modes?: readonly ChangeMode[];
  /** Geçmiş ay seçilince "rakam yeniden hesaplanır" cümlesinin yerine gösterilecek metin (rakamı değiştirmeyen ayarlar için) */
  pastNote?: string;
}) {
  const dil = useDil();
  const soz = useMetin(gecmisMetin);
  const closed = new Set(months.closed);
  // "Şu aydan itibaren" kapalı ayı da değiştirirdi: son kapalı ay ve öncesi seçilemez (sonraki değişiklik araya girse de
  // sunucu ayrıca denetler)
  const lastClosed = months.closed.length ? [...months.closed].sort().at(-1)! : null;
  const blocked = (m: string) => closed.has(m) || (value.mode === "from" && lastClosed !== null && m <= lastClosed);
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <CalendarRange size={16} className="shrink-0 text-ink-mute" aria-hidden="true" />
        <label htmlFor={`${idPrefix}-mode`} className="sr-only">
          {soz.gecerlilik}
        </label>
        <Select id={`${idPrefix}-mode`} value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as ChangeMode })} className="w-auto min-w-40">
          {(Object.keys(CHANGE_MODE_LABELS) as ChangeMode[]).filter((m) => modes.includes(m)).map((m) => (
            <option key={m} value={m}>
              {cozHata(CHANGE_MODE_LABELS[m], dil)}
            </option>
          ))}
        </Select>
        <label htmlFor={`${idPrefix}-month`} className="sr-only">
          {soz.ay3}
        </label>
        <Select id={`${idPrefix}-month`} value={value.month} onChange={(e) => onChange({ ...value, month: e.target.value })} className="w-auto min-w-36">
          {[...months.months].reverse().map((m) => (
            <option key={m} value={m} disabled={blocked(m)}>
              {fromMonthText(m, dil)}
              {m === months.current ? soz.buAy : closed.has(m) ? soz.kapali : ""}
            </option>
          ))}
        </Select>
      </div>
      <p className="text-xs text-ink-mute">
        {effectiveText(value, months.current, pastNote, dil)}
        {lastClosed ? soz.kapaliKapaliAyiDegistiren(fromMonthText(lastClosed, dil)) : ""}
      </p>
    </div>
  );
}
