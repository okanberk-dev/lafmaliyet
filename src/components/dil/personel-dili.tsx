"use client";

import { Field, Select } from "@/components/ui/form";
import { gecerliDil, type Dil } from "@/lib/dil";

import { DIL_ADI, dilMetin } from "./dil-metin";
import { useMetin } from "./dil-saglayici";

/** İlk personelin kasadaki dili (Yönetim konsolu): boşsa kasaya gitmez, kasa bugünkü gibi şubenin dilinde açılır */
export function PersonelDili({ id, kisi, deger, onDegis }: { id: string; kisi: string; deger: Dil | undefined; onDegis: (v: Dil | undefined) => void }) {
  const m = useMetin(dilMetin);
  return (
    <Field label={m.kisininDili(kisi)} htmlFor={id}>
      <Select id={id} value={deger ?? ""} onChange={(e) => onDegis(gecerliDil(e.target.value) ? e.target.value : undefined)}>
        <option value="">{m.subenin}</option>
        <option value="tr">{DIL_ADI.tr}</option>
        <option value="en">{DIL_ADI.en}</option>
      </Select>
    </Field>
  );
}
