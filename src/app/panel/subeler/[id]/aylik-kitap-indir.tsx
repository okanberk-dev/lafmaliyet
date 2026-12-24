"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";

/**
 * Fatura ve muhasebe bağlantısı kartının aylık çalışma kitabı indirmesi (KP-50, PN11): ay seçimi ve düz bağlantı
 * (/api/muhasebe/yabanci-aylik, yalnız yönetici). Adres seçicinin değerinden değil listedeki ayın kendisinden kurulur
 * (Ayarlar › Muhasebe paketi'nin indirmesi gibi). Yalnız para birimi Türk lirası olmayan şubenin kartında çizilir
 */
export function AylikKitapIndir({ branchId, months, varsayilan }: { branchId: string; months: { month: string; title: string }[]; varsayilan: string }) {
  const [month, setMonth] = useState(varsayilan);
  const picked = months.find((m) => m.month === month) ?? months.find((m) => m.month === varsayilan) ?? null;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Ay" htmlFor="aylik-kitap-ay" className="w-44">
        <Select id="aylik-kitap-ay" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => (
            <option key={m.month} value={m.month}>
              {m.title}
            </option>
          ))}
        </Select>
      </Field>
      <a href={aylikKitapHref(branchId, picked?.month ?? "")} download className={buttonClass("secondary", "md")}>
        <FileSpreadsheet size={16} aria-hidden="true" /> Aylık çalışma kitabı (.xlsx)
      </a>
    </div>
  );
}

/** Dosyanın indirme adresi: şube ve ay */
export function aylikKitapHref(branchId: string, month: string): string {
  return `/api/muhasebe/yabanci-aylik?sube=${encodeURIComponent(branchId)}&ay=${encodeURIComponent(month)}`;
}
