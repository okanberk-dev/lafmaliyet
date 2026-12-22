"use client";

import { Field } from "@/components/ui/form";
import type { Dil } from "@/lib/dil";

import { dilMetin } from "./dil-metin";
import { useMetin } from "./dil-saglayici";
import { DilSecenekleri } from "./dil-secimi";

/**
 * Başka bir kişinin dili (Kullanıcılar, Yönetim konsolu): boş, seçim yok. Kayıt formuyla birlikte ve yalnız değiştiyse gider
 */
export function DilAlani({ deger, onDegis, not }: { deger: Dil | null; onDegis: (v: Dil | null) => void; not?: string }) {
  const m = useMetin(dilMetin);
  return (
    <Field label={m.alan} hint={not ?? m.alanNot}>
      <DilSecenekleri deger={deger ?? ""} onSec={(v) => onDegis(v || null)} label={m.alan} varsayilan={m.varsayilanKisa} />
    </Field>
  );
}
