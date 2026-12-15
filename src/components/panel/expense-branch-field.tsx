"use client";

import { Field, Select } from "@/components/ui/form";
import { EXPENSE_SHARED } from "@/lib/branches";

/**
 * Giderin şube seçimi (docs/SUBE.md › Yazarken hangi şube): Aylık harcamalar ve cari "Faturası yok · gider yaz". Seçenekler
 * şubeler ve "İşletme geneli" (EXPENSE_SHARED). Varsayılan seçili şube; "Tümü"de tek etkin fiziksel şube varsa o, birden
 * çoksa "" (şube seçilmedi: "Şubeyi seçin", seçilene dek kaydedilmez; işletme geneli yalnız açıkça seçilince). `ask`
 * false ise (tek şube açık) seçim çizilmez, varsayılan gider (`costBranchFormDefault`).
 */
export interface ExpenseBranchChoice {
  options: { id: string; name: string }[];
  /** Yeni giderin varsayılanı: seçili şube; "Tümü"de tek etkin fiziksel şube ya da (birden çoksa) "" = sorulur */
  defaultId: string;
  ask: boolean;
  /**
   * İşletme geneli seçeneği yok (P10b): yabancı para birimli şube seçiliyken işletme geneli gider (Türk lirası) yazılmaz,
   * seçenekler yalnız aynı para birimli şubeler
   */
  noShared?: true;
}

/** Seçimin ekrandaki adı */
export function expenseBranchName(choice: ExpenseBranchChoice, id: string): string {
  return id === EXPENSE_SHARED ? "İşletme geneli" : (choice.options.find((b) => b.id === id)?.name ?? id);
}

export function ExpenseBranchField({
  id,
  choice,
  value,
  onChange,
  locked = null,
  className,
}: {
  id: string;
  choice: ExpenseBranchChoice;
  value: string;
  onChange: (v: string) => void;
  /** Değiştirilemiyorsa nedeni (alanın altında) */
  locked?: string | null;
  className?: string;
}) {
  // Kapanmış şubenin eski kaydı: seçenek listede kalır (kayıt şubesiz düşmesin)
  const known = (value === EXPENSE_SHARED && !choice.noShared) || choice.options.some((b) => b.id === value);
  return (
    <Field
      label="Şube"
      htmlFor={id}
      className={className}
      hint={locked ?? (value === EXPENSE_SHARED ? "İşletme geneli: her şubenin görünümünde bilgi olarak, Tümü'de bir kez sayılır." : undefined)}
    >
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={Boolean(locked)}>
        {value === "" ? <option value="">Şubeyi seçin</option> : null}
        {choice.options.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
        {known ? null : <option value={value}>{value}</option>}
        {choice.noShared ? null : <option value={EXPENSE_SHARED}>İşletme geneli</option>}
      </Select>
    </Field>
  );
}
