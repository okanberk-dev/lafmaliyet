"use client";

import { useId } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Checkbox } from "@/components/ui/form";
import { Segmented } from "@/components/ui/segmented";
import { anaParaSubesi } from "@/lib/branches";
import { cozHata } from "@/lib/dil/hata";
import { kapsamaSatiri, taslakSecimi, type KapsamTaslagi, type KutukSatiri } from "@/lib/yonetici-kapsami";
import { kapsamAlaniMetin, kapsamCumleMetin } from "@/lib/yonetici-kapsami-metin";
import { yoneticiMetin } from "@/lib/yonetici-metin";

/**
 * "Gördüğü şubeler" (docs/ROLLER.md › Şubelerle sınırlı yönetici): "Bütün şubeler" ya da seçili şubeler. Başta hiçbiri
 * seçili değildir; seçilmeden form gönderilmez (`taslakSecimi`). Yönetici ekle, Yöneticilik ver, Şubeleri değiştir ve
 * Yönetici ekle sihirbazı aynı alanı kullanır; sunucu seçimi yeniden denetler (src/server/yonetici-kapsami.ts)
 */
export function KapsamAlani({ deger, subeler, onDegis }: { deger: KapsamTaslagi; subeler: readonly KutukSatiri[]; onDegis: (t: KapsamTaslagi) => void }) {
  const id = useId();
  const dil = useDil();
  const m = useMetin(kapsamAlaniMetin);
  const cumle = useMetin(kapsamCumleMetin);
  const { butunSubeler } = useMetin(yoneticiMetin);
  const { hata } = taslakSecimi(deger, subeler);
  const gruplar = [
    { ad: m.TL_GRUBU, satirlar: subeler.filter((b) => anaParaSubesi(b)) },
    { ad: m.YURT_DISI_GRUBU, satirlar: subeler.filter((b) => !anaParaSubesi(b)) },
  ].filter((g) => g.satirlar.length);
  const degistir = (subeId: string, secili: boolean) =>
    onDegis({ tur: "secili", subeler: secili ? [...deger.subeler.filter((x) => x !== subeId), subeId] : deger.subeler.filter((x) => x !== subeId) });

  return (
    <div className="space-y-2">
      <p id={`${id}-etiket`} className="text-[13px] font-medium text-ink-soft">
        {m.ETIKET}
      </p>
      <Segmented<KapsamTaslagi["tur"]>
        value={deger.tur}
        onChange={(tur) => onDegis({ ...deger, tur })}
        label={m.ETIKET}
        stretch
        options={[
          { value: "tum", label: butunSubeler },
          { value: "secili", label: m.SECILI },
        ]}
      />
      {deger.tur === "secili" ? (
        <div className="space-y-3 rounded-card bg-panel px-3.5 py-3">
          <p className="text-xs text-ink-mute">{m.SECILI_IPUCU}</p>
          {gruplar.map((g) => (
            <fieldset key={g.ad}>
              <legend className="text-xs font-medium text-ink-soft">{g.ad}</legend>
              <div className="mt-1 flex flex-col">
                {g.satirlar.map((b) => (
                  <Checkbox
                    key={b.id}
                    label={b.active ? b.name : cumle.kapaliSube(b.name)}
                    checked={deger.subeler.includes(b.id)}
                    onChange={(e) => degistir(b.id, e.target.checked)}
                    className="min-h-11 sm:pointer-fine:min-h-9"
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <div aria-live="polite" className="text-xs leading-5">
            {hata ? <p className={deger.subeler.length ? "text-bad" : "text-ink-mute"}>{cozHata(hata, dil)}</p> : <p className="text-ink-mute">{kapsamaSatiri(deger.subeler, subeler, dil)}</p>}
          </div>
        </div>
      ) : (
        <p className="text-xs text-ink-mute">{deger.tur === "tum" ? m.TUM_IPUCU : m.SECIN}</p>
      )}
    </div>
  );
}
