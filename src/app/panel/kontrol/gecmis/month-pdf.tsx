"use client";

import { FileDown } from "lucide-react";
import { useState } from "react";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { cn } from "@/lib/utils";

/**
 * Kontrol geçmişi › Aylık PDF (yalnız yönetici; docs/KONTROL-LISTELERI.md › Aylık PDF): ay ve şube seçilir, PDF yeni
 * sekmede açılır (/api/kontrol/pdf). Düz bağlantı: rota dosyayı her istekte kayıtlardan çizer.
 */
export function MonthPdfLink({ months, branches, branch }: { months: { month: string; title: string }[]; branches: { id: string; name: string }[]; branch: string }) {
  const soz = useMetin(kontrolMetin);
  const [month, setMonth] = useState(months[0]?.month ?? "");
  const [sube, setSube] = useState(branch);
  // Adres seçicilerin değerinden değil, sunucunun verdiği listedeki kayıttan kurulur
  const ay = months.find((m) => m.month === month)?.month ?? months[0]?.month ?? "";
  const subeId = branches.find((b) => b.id === sube)?.id ?? branch;
  return (
    // Telefonda iki seçim satırı paylaşır ("Bütün şubeler" sığar), PDF düğmesi alt satırda tam genişlik
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label={soz.ay} value={month} onChange={(e) => setMonth(e.target.value)} className="w-36 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
        {months.map((m) => (
          <option key={m.month} value={m.month}>
            {m.title}
          </option>
        ))}
      </Select>
      {branches.length > 1 ? (
        <Select aria-label={soz.sube} value={sube} onChange={(e) => setSube(e.target.value)} className="w-36 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      ) : null}
      <a href={`/api/kontrol/pdf?ay=${encodeURIComponent(ay)}&sube=${encodeURIComponent(subeId)}`} target="_blank" rel="noopener" className={cn(buttonClass("secondary", "md"), "max-sm:basis-full")}>
        <FileDown size={16} aria-hidden="true" /> {soz.aylikPdf}
      </a>
    </div>
  );
}
