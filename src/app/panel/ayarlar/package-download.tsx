"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";

import { useMetin } from "@/components/dil/dil-saglayici";
import { KapaliDosya } from "@/components/panel/kapali-dosya";
import { buttonClass } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";

import { paketMetin } from "./paket-metin";

/**
 * Ayarlar › Muhasebe paketi: ay seçimi ve indirme (düz bağlantı; /api/muhasebe/paket, yalnız yönetici). Adres seçicinin
 * değerinden değil listedeki ayın kendisinden kurulur. Şube seçiliyken (`branch`) bağlantı o şubenin paketini indirir
 * (`&sube=`; şube ayrımı parça 6), yanında bütün şubelerin paketi.
 */
export function PackageDownload({
  months,
  branch = null,
  kapali = null,
  butunAdi,
}: {
  months: { month: string; title: string }[];
  branch?: { id: string; name: string } | null;
  /** Seçili şubenin paketi kapalı (P6, başka para birimli şube; src/lib/cikti-para.ts): bağlantı yerine bu metin */
  kapali?: string | null;
  /** Şube seçiliyken yanındaki bütün şubelerin paketinin adı (verilmezse "Bütün şubeler"); null: o bağlantı yok (tek şubeyle sınırlı yönetici) */
  butunAdi?: string | null;
}) {
  const m = useMetin(paketMetin);
  const butun = butunAdi === undefined ? m.butunSubeler : butunAdi;
  const [month, setMonth] = useState(months[0]?.month ?? "");
  const picked = months.find((x) => x.month === month) ?? months[0] ?? null;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={m.ay} htmlFor="muhasebe-paket-ay" className="w-44">
        <Select id="muhasebe-paket-ay" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((x) => (
            <option key={x.month} value={x.month}>
              {x.title}
            </option>
          ))}
        </Select>
      </Field>
      {kapali ? (
        <KapaliDosya metin={kapali} />
      ) : (
        <a href={packageHref(picked?.month ?? "", branch?.id ?? null)} download className={buttonClass("secondary", "md")}>
          <FileSpreadsheet size={16} aria-hidden="true" /> {branch ? m.indirSube(branch.name) : m.indir}
        </a>
      )}
      {branch && butun ? (
        <a href={packageHref(picked?.month ?? "", null)} download className={buttonClass("ghost", "md")}>
          {m.indirButun(butun)}
        </a>
      ) : null}
    </div>
  );
}

/** Paketin indirme adresi: ay ve (şube seçiliyken) şube */
export function packageHref(month: string, branchId: string | null): string {
  return `/api/muhasebe/paket?ay=${encodeURIComponent(month)}${branchId ? `&sube=${encodeURIComponent(branchId)}` : ""}`;
}
