"use client";

import { Target } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberInput } from "@/components/ui/form";
import { hedefOku, PROFIT_TARGET_ERROR, PROFIT_TARGET_MAX } from "@/lib/ay-sonu-hedef";
import type { Dil } from "@/lib/dil";
import { belirsizMi, ortakBicim } from "@/lib/dil/ortak-bicim";
import { sayiMetin } from "@/lib/dil/sayi-metin";
import { kurus } from "@/lib/money";
import { saveProfitTarget } from "@/server/actions/ay-sonu";

/** Dolu gelen yazım: İngilizcede binlik ayırıcısız, iki dilde de aynı okunur */
const amountText = (v: number | null, dil: Dil) => (v === null ? "" : dil !== "tr" ? ortakBicim(dil).sayiGirdisi(v) : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(v));

/**
 * Ay sonu tahmini kartının "Hedef kâr" düğmesi ve penceresi (docs/planlar/ay-sonu-tahmini.md §9): yalnız yöneticiye
 * çizilir (sunucu da `requireAdmin` ile denetler). Kapsam kartın kapsamıdır ("Tümü" ya da seçili şube); her ay için
 * aynı hedef, KDV hariç. Boş bırakılıp kaydedilirse ya da "Hedefi kaldır"la hedef kalkar. `dil`: sayfanın sayılarının
 * dili (yazılar kartla birlikte Türkçe); yalnız çevrilmiş sayfa verir
 */
export function ProfitTargetButton({ id: scope, name: scopeName, amount, dil = "tr" }: { id: string; name: string; amount: number | null; dil?: Dil }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(amountText(amount, dil));
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useActionTransition();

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
      toast.success(value === null ? "Hedef kaldırıldı" : "Hedef kâr kaydedildi");
    });

  const submit = () => {
    const raw = text.trim();
    if (!raw) return amount === null ? setOpen(false) : save(null);
    const value = hedefOku(raw, dil);
    if (belirsizMi(value)) return setError(sayiMetin(dil).binlik);
    if (value === null || !(value > 0) || value > PROFIT_TARGET_MAX) return setError(PROFIT_TARGET_ERROR);
    save(kurus(value));
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={show}>
        <Target size={14} aria-hidden="true" />
        Hedef kâr
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Aylık hedef kâr"
        size="sm"
        footerStart={
          amount !== null ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null)}>
              Hedefi kaldır
            </Button>
          ) : undefined
        }
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={pending} onClick={submit}>
              Kaydet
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
          <Field label="Hedef kâr (KDV hariç)" htmlFor="ay-sonu-hedef" error={error ?? undefined}>
            <NumberInput
              id="ay-sonu-hedef"
              className="text-base sm:text-sm"
              placeholder={dil === "tr" ? "Ör. 50.000" : "Ör. 50000"}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <p className="text-sm text-ink-mute">
            {scopeName} için her ay aynı hedef. Kâr Gelir-gider&apos;deki gibi KDV hariçtir. Boş bırakırsanız hedef satırı görünmez.
          </p>
        </form>
      </Dialog>
    </>
  );
}
