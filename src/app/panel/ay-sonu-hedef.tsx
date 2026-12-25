"use client";

import { Target } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberInput } from "@/components/ui/form";
import { hedefOku, PROFIT_TARGET_ERROR, PROFIT_TARGET_MAX } from "@/lib/ay-sonu-hedef";
import { aySonuHedefMetin } from "@/lib/ay-sonu-hedef-metin";
import { tumuMu } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { belirsizMi, ortakBicim } from "@/lib/dil/ortak-bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { kurus } from "@/lib/money";
import { saveProfitTarget } from "@/server/actions/ay-sonu";

/** Dolu gelen yazım: İngilizcede binlik ayırıcısız, iki dilde de aynı okunur */
const amountText = (v: number | null, dil: Dil) => (v === null ? "" : dil !== "tr" ? ortakBicim(dil).sayiGirdisi(v) : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(v));

/**
 * Ay sonu tahmini kartının "Hedef kâr" düğmesi ve penceresi (docs/planlar/ay-sonu-tahmini.md §9): yalnız yöneticiye
 * çizilir (sunucu da `requireAdmin` ile denetler). Kapsam kartın kapsamıdır ("Tümü" ya da seçili şube); her ay için
 * aynı hedef, KDV hariç. Boş bırakılıp kaydedilirse ya da "Hedefi kaldır"la hedef kalkar
 */
export function ProfitTargetButton({ id: scope, name: scopeName, amount }: { id: string; name: string; amount: number | null }) {
  const dil = useDil();
  const m = aySonuHedefMetin(dil);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(amountText(amount, dil));
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useActionTransition();
  useYazimDili(dil, (yazildigi) => setText(taslakSayisi(text, yazildigi, dil)));

  const show = () => {
    setText(amountText(amount, dil));
    setError(null);
    setOpen(true);
  };

  const save = (value: number | null) =>
    run(async () => {
      const r = await saveProfitTarget({ scope, amount: value });
      if (!r.ok) return void setError(r.error);
      setOpen(false);
      toast.success(value === null ? m.kaldirildi : m.kaydedildi);
    });

  const submit = () => {
    const raw = text.trim();
    if (!raw) return amount === null ? setOpen(false) : save(null);
    const value = hedefOku(raw, dil);
    if (belirsizMi(value)) return setError(belirsizSozu(raw, dil));
    if (value === null || !(value > 0) || value > PROFIT_TARGET_MAX) return setError(cozHata(PROFIT_TARGET_ERROR, dil));
    save(kurus(value));
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={show}>
        <Target size={14} aria-hidden="true" />
        {m.hedefKar}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={m.baslik}
        size="sm"
        footerStart={
          amount !== null ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null)}>
              {m.kaldir}
            </Button>
          ) : undefined
        }
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {m.vazgec}
            </Button>
            <Button type="button" disabled={pending} onClick={submit}>
              {m.kaydet}
            </Button>
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label={m.alan} htmlFor="ay-sonu-hedef" error={error ?? undefined}>
            <NumberInput
              id="ay-sonu-hedef"
              className="text-base sm:text-sm"
              placeholder={m.ornek}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <p className="text-sm text-ink-mute">{m.aciklama(tumuMu(scope) ? null : scopeName)}</p>
        </form>
      </Dialog>
    </>
  );
}
