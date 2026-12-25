"use client";

import { useId, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberInput } from "@/components/ui/form";
import { belirsizMi, sayiYa } from "@/lib/dil/bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { dayMonthTR } from "@/lib/reminders";
import { saveCashBalance } from "@/server/actions/cash-plan";

import { nakitMetin } from "./nakit-metin";

/**
 * Elinizdeki para: bankadaki ve kasadaki paranın bugünkü toplamı; plan bu tutardan başlar. Eksi yazılabilir (kredili
 * hesap). Son kasa raporunun ertesi güne devrettiği nakit ipucu olarak yazılır; birden çok şubede kasaların toplamı.
 */
export function BalanceDialog({ balance, carry, onClose }: { balance: number | null; carry: { date: string; amount: number; tills?: number } | null; onClose: () => void }) {
  const dil = useDil();
  const m = useMetin(nakitMetin);
  const { money, num, tutarOku } = useBicim();
  const formId = useId();
  const [text, setText] = useState(balance === null ? "" : num(balance, 2));
  useYazimDili(dil, (yazildigi) => setText((t) => taslakSayisi(t, yazildigi, dil)));
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const okunan = text.trim() ? tutarOku(text) : null;
  const value = sayiYa(okunan);
  const error = belirsizMi(okunan) ? belirsizSozu(text, dil) : tried && !text.trim() ? m.tutarGirin : text.trim() && value === null ? m.tutariSayiOlarakYazin : null;

  async function save(amount: number | null) {
    setBusy(true);
    const r = await tryAction(() => saveCashBalance(amount));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere açık kalır
    if (!r) return;
    if (!r.ok) return void toast.error(r.error);
    toast.success(amount === null ? m.bakiyeKaldirildi : m.bakiyeKaydedildi(money(amount)));
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={m.elinizdekiPara}
      description={m.bankadakiVeKasadakiParanin}
      footerStart={
        balance !== null ? (
          <Button variant="ghost" disabled={busy} onClick={() => void save(null)}>
            {m.bakiyeyiKaldir}
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {m.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? m.kaydediliyor : m.kaydet}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (value === null) return;
          void save(value);
        }}
      >
        <Field
          label={m.tutar}
          htmlFor="nakit-bakiye"
          error={error}
          hint={
            carry
              ? (carry.tills ?? 1) > 1
                ? m.sonKasaRaporlariEn(dayMonthTR(carry.date, dil), carry.tills ?? 1, money(carry.amount))
                : m.sonKasaRaporuErtesi(dayMonthTR(carry.date, dil), money(carry.amount))
              : m.krediliHesaptaEksiYazabilirsiniz
          }
        >
          {/* Tam klavye: iPhone'un ondalık tuş takımında eksi yok, kredili hesapta eksi yazılır */}
          <NumberInput
            id="nakit-bakiye"
            inputMode="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="0"
            enterKeyHint="done"
            aria-invalid={error ? true : undefined}
            data-autofocus="always"
            className="pointer-coarse:h-12 pointer-coarse:text-lg"
          />
        </Field>
      </form>
    </Dialog>
  );
}
