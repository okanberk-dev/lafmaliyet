"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { buttonClass } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";

import { ayarMetin } from "./ayar-metin";

/**
 * Fatura ve muhasebe bağlantısı kartının aylık çalışma kitabı indirmesi (KP-50, PN11): ay seçimi ve düz bağlantı
 * (/api/muhasebe/yabanci-aylik, yalnız yönetici). Adres seçicinin değerinden değil listedeki ayın kendisinden kurulur
 * (Ayarlar › Muhasebe paketi'nin indirmesi gibi). Yalnız para birimi Türk lirası olmayan şubenin kartında çizilir
 */
export function AylikKitapIndir({ branchId, months, varsayilan }: { branchId: string; months: { month: string; title: string }[]; varsayilan: string }) {
  const m = useMetin(ayarMetin).muhasebe;
  const [month, setMonth] = useState(varsayilan);
  const picked = months.find((x) => x.month === month) ?? months.find((x) => x.month === varsayilan) ?? null;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={m.ay} htmlFor="aylik-kitap-ay" className="w-44">
        <Select id="aylik-kitap-ay" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((x) => (
            <option key={x.month} value={x.month}>
              {x.title}
            </option>
          ))}
        </Select>
      </Field>
      <a href={aylikKitapHref(branchId, picked?.month ?? "")} download className={buttonClass("secondary", "md")}>
        <FileSpreadsheet size={16} aria-hidden="true" /> {m.indir}
      </a>
    </div>
  );
}

/** Dosyanın indirme adresi: şube ve ay */
export function aylikKitapHref(branchId: string, month: string): string {
  return `/api/muhasebe/yabanci-aylik?sube=${encodeURIComponent(branchId)}&ay=${encodeURIComponent(month)}`;
}
