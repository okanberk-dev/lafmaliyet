"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Field, Input } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import {
  type IlkKurulus,
  kurumMu,
  type SirketAyari,
  type SirketAyariInput,
  sirketAyariDegisiklikleri,
  sirketAyariOf,
  sirketAyariSorunu,
  type SirketTipi,
} from "@/lib/vergi/sirket";
import { sirketMetin } from "@/lib/vergi/sirket-metin";
import { saveCompanyType } from "@/server/actions/sirket-tipi";

/**
 * Şirket tipinin seçimi (Ayarlar › Şirket tipi ve Vergi ekranında tip seçilmemişken aynı kutu; src/lib/vergi/sirket.ts):
 * tip, kurumda tek ek soru (ilk kez mi kuruldu) ve "evet" yanıtında kuruluş yılı. Doğrulama sunucuyla aynı
 * (sirketAyariSorunu); kayıt saveCompanyType (yalnız yönetici, işlem geçmişine düşer). Kart ikisinde farklı (Ayarlar'ın
 * bölüm kartı, Vergi'nin kartı): bu kanca alanları, durumu ve kaydı verir, düğmeleri kart çizer.
 */
export function useSirketTipiFormu(saved: SirketAyari, today: string) {
  const dil = useDil();
  const { ad, secilmedi, ilkKurulus, form: m } = useMetin(sirketMetin);
  const router = useRouter();
  const [tip, setTip] = useState<SirketTipi | "">(saved.companyType ?? "");
  const [ilk, setIlk] = useState<IlkKurulus | "">(saved.firstActivity ?? "");
  const [yilText, setYilText] = useState(saved.foundedYear === null ? "" : String(saved.foundedYear));
  const [busy, setBusy] = useState(false);

  const companyType = tip === "" ? null : tip;
  const kurum = kurumMu(companyType);
  const yilBos = yilText.trim() === "";
  const yil = yilBos ? null : /^\d{1,4}$/.test(yilText.trim()) ? Number(yilText.trim()) : Number.NaN;
  // Şahısta ve seçilmediğinde soru ve yıl gönderilmez (kayıtlı hâli kalır); "devir" yanıtında yıl gönderilmez
  const input: SirketAyariInput = kurum ? { companyType, firstActivity: ilk === "" ? null : ilk, ...(ilk === "ilk" ? { foundedYear: yil } : {}) } : { companyType };
  const next = sirketAyariOf(input, saved);
  const dirty = sirketAyariDegisiklikleri(saved, next, dil).length > 0;
  const problem = dirty ? sirketAyariSorunu(input, today, saved, dil) : null;

  function reset() {
    setTip(saved.companyType ?? "");
    setIlk(saved.firstActivity ?? "");
    setYilText(saved.foundedYear === null ? "" : String(saved.foundedYear));
  }

  async function save() {
    if (!dirty || problem) return;
    setBusy(true);
    const res = await tryAction(() => saveCompanyType(input));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.data.changes.length ? res.data.changes.join(", ") : m.degisiklikYok, { description: m.kaydedildiNe });
    router.refresh();
  }

  const fields = (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">{m.tip}</legend>
        <SecenekKartlari
          name="sirket-tipi"
          value={tip}
          onChange={setTip}
          options={[
            { value: "sahis", label: ad.sahis, hint: m.sahis },
            { value: "limited", label: ad.limited, hint: m.limited },
            { value: "anonim", label: ad.anonim, hint: m.anonim },
            { value: "", label: secilmedi, hint: m.secilmedi },
          ]}
        />
      </fieldset>
      {kurum ? (
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">{ilkKurulus}</legend>
          <SecenekKartlari
            name="sirket-ilk"
            value={ilk}
            onChange={setIlk}
            options={[
              { value: "ilk", label: m.ilk, hint: m.ilkIpucu },
              { value: "devir", label: m.devir, hint: m.devirIpucu },
            ]}
          />
          {ilk === "" ? <p className="text-xs text-ink-mute">{m.yanitsiz}</p> : null}
        </fieldset>
      ) : null}
      {kurum && ilk === "ilk" ? (
        <Field label={m.yil} htmlFor="sirket-kurulus-yili" hint={m.yilIpucu}>
          <Input
            id="sirket-kurulus-yili"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder={today.slice(0, 4)}
            value={yilText}
            onChange={(e) => setYilText(e.target.value)}
            className="max-w-32"
            // Seçenekler hep geçerli: "ilk" yanıtındaki tek sorun yılındır
            aria-invalid={problem ? true : undefined}
          />
        </Field>
      ) : null}
      {problem ? (
        <p role="alert" className="text-xs text-bad">
          {problem}
        </p>
      ) : null}
    </div>
  );

  return { fields, dirty, problem, busy, save, reset };
}

/** Büyük, dokunması kolay seçenek kartları (radyo grubu; Kullanıcılar & roller'deki seçim kartlarıyla aynı görünüm) */
function SecenekKartlari<T extends string>({ name, value, onChange, options }: { name: string; value: T | ""; onChange: (v: T) => void; options: { value: T; label: string; hint: ReactNode }[] }) {
  return (
    <div className="grid gap-2 @lg:grid-cols-2">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <label
            key={o.value || "yok"}
            className={cn(
              "flex min-h-14 cursor-pointer items-start gap-3 rounded-card bg-surface px-3.5 py-3 ring-1 ring-inset transition-shadow",
              on ? "ring-2 ring-ink/70" : "ring-line-strong hover:ring-ink/25",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={on} onChange={() => onChange(o.value)} className="mt-0.5 size-5 shrink-0 accent-accent" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{o.label}</span>
              <span className="mt-0.5 block text-xs leading-5 text-ink-mute">{o.hint}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
