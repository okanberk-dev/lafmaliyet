"use client";

import { Check, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { LineConfidence, LineSuggestionView } from "@/lib/invoice-line-ai";
import type { ReadingState } from "@/lib/photo-rules";
import { applyInvoiceLineSuggestion, dismissInvoiceLineSuggestion, suggestInvoiceLineAi } from "@/server/actions/invoice-line-ai";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kalemOneriMetin } from "./line-ai-metin";

/*
 * Fatura kalemine yapay zekâ önerisi (ST1-AI; docs/STOK-DEFTERI.md › Fatura kalemine öneri): Bekleyen girişler ve
 * Paraşüt'te kalem başına kart ("Öneri: Süt, 1 Koli = 12.000 ml, birim 45,00 ₺/L · güven yüksek"), "Uygula" (onay
 * penceresiyle; var olan bağlama eylemi) ve "Yok say"; Bekleyen girişler'de "Hepsini tara". Yalnız yönetici ekranlarında.
 */

const TONE: Record<LineConfidence, "green" | "amber" | "gray"> = { yuksek: "green", orta: "amber", dusuk: "gray" };

/**
 * Dururken tarama biter: bu kodlarda sonraki kalem de aynı yanıtı alır (yoğunluk ve hız sınırında sıradaki kalemler de
 * düşer; sınırı boş yere yemesin, sonra yeniden basılır)
 */
const STOP_CODES = new Set(["cap", "off", "nokey", "auth", "billing", "overloaded", "rate"]);

/** Kalemin öneri yeri: saklı öneri varsa kart, yoksa (yapay zekâ açıkken) "Öner" düğmesi; yok sayılmışsa hiçbiri. `hammaddelerAcik` false: Hammaddeler kişiye kapalı, bağlantısı yok */
export function LineAiSlot({ productKey, initial, state, dismissed = false, hammaddelerAcik = true }: { productKey: string; initial: LineSuggestionView | null; state: ReadingState; dismissed?: boolean; hammaddelerAcik?: boolean }) {
  const m = useMetin(kalemOneriMetin);
  const { num } = ortakBicim(useDil());
  const router = useRouter();
  const [view, setView] = useState<LineSuggestionView | null>(initial);
  const [hidden, setHidden] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useActionTransition();

  if (hidden || dismissed) return null;
  if (!view) {
    if (state !== "on") return null;
    return (
      <span>
        <Button
          size="xs"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await suggestInvoiceLineAi(productKey);
              if (!res.ok) return void toast.error(res.error);
              if (!res.data.ok) return void toast.error(res.data.message);
              if (res.data.dismissed) {
                setHidden(true);
                return void toast.info(m.oneri.buKaleminOnerisiYok);
              }
              setView(res.data.view);
            })
          }
          title={m.oneri.yapayZekaBuKalem}
        >
          <Sparkles size={13} /> {pending ? m.oneri.soruluyor : m.oneri.oner}
        </Button>
      </span>
    );
  }

  const apply = () =>
    start(async () => {
      const res = await applyInvoiceLineSuggestion(productKey);
      if (!res.ok) return void toast.error(res.error);
      setConfirming(false);
      setHidden(true);
      const held = res.data.held ? m.oneri.fiyatOnayBekliyor(num(res.data.held)) : "";
      toast.success(m.oneri.baglandi(res.data.productName), { description: m.oneri.aylikMiktarFiyatGuncellendi(num(res.data.quantities), num(res.data.prices), held) });
      router.refresh();
    });
  const dismiss = () =>
    start(async () => {
      const res = await dismissInvoiceLineSuggestion(productKey);
      if (!res.ok) return void toast.error(res.error);
      setHidden(true);
    });

  return (
    <div className="space-y-1 rounded-card bg-surface px-3 py-2 text-[12px] ring-1 ring-line">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
        <Sparkles size={13} className="shrink-0 text-ink-mute" aria-hidden="true" />
        <span className="font-medium">{view.text}</span>
        {view.strong ? <Badge tone={view.confidence ? TONE[view.confidence] : "gray"}>{m.oneri.gucluModelle}</Badge> : null}
      </p>
      {/* dil-sabit: önerinin serbest metni */ view.reason ? <p className="text-ink-mute">{view.reason}</p> : null}
      {view.warnings.length ? <p className="text-warn">{view.warnings.join(" · ")}</p> : null}
      <p className="flex flex-wrap items-center gap-2 pt-0.5">
        {view.applicable ? (
          <Button size="xs" disabled={pending} onClick={() => setConfirming(true)}>
            <Check size={13} />{" "}{m.oneri.uygula}
          </Button>
        ) : view.newIngredient && hammaddelerAcik ? (
          <Link href="/panel/hammaddeler" className="font-medium text-ink underline underline-offset-2">
            {m.oneri.hammaddelerYeniHammaddeEkle}
          </Link>
        ) : null}
        <Button size="xs" variant="ghost" disabled={pending} onClick={dismiss}>
          <X size={13} />{" "}{m.oneri.yokSay}
        </Button>
        <span className="text-ink-quiet">{m.oneri.yapayZekaOnerisiSiz}</span>
      </p>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={apply}
        tone="primary"
        confirmLabel={m.oneri.uygula}
        pending={pending}
        title={m.oneri.oneriUygulansinMi}
        description={m.oneri.parasutUrunuBuHammaddeye(view.text)}
      />
    </div>
  );
}

/**
 * "Hepsini tara": önerisi olmayan kalemleri sırayla sorar (kalem başına bir istek; saklı önerisi olan ve yok sayılan
 * sorulmaz). Sınır dolunca, kapalıyken, anahtar geçersizken ya da servis yoğun / hız sınırındayken durur. Bitince sayfa yenilenir. Hiçbir şey bağlamaz
 */
export function ScanAllLinesButton({ keys, state, usedToday, cap }: { keys: string[]; state: ReadingState; usedToday: number; cap: number }) {
  const m = useMetin(kalemOneriMetin);
  const { num } = ortakBicim(useDil());
  const router = useRouter();
  const [pending, start] = useActionTransition();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  if (state !== "on" || !keys.length) return null;
  const run = () =>
    start(async () => {
      let done = 0;
      let made = 0;
      let failed = 0;
      setProgress({ done, total: keys.length });
      for (const key of keys) {
        const res = await suggestInvoiceLineAi(key);
        done += 1;
        setProgress({ done, total: keys.length });
        if (!res.ok) {
          failed += 1;
          continue;
        }
        if (!res.data.ok) {
          if (STOP_CODES.has(res.data.code)) {
            toast.error(res.data.message);
            break;
          }
          failed += 1;
          continue;
        }
        if (!res.data.dismissed) made += 1;
      }
      setProgress(null);
      toast.success(m.oneri.kalemIcinOneriHazir(num(made)), { description: failed ? m.oneri.kalemIcinOneriAlinamadi(num(failed)) : m.oneri.herOneriyiKontrolEdip });
      router.refresh();
    });
  return (
    <Button size="sm" variant="secondary" disabled={pending} onClick={run} title={m.oneri.onerisiOlmayanKalemiSirayla(keys.length, usedToday, cap)}>
      <Sparkles size={14} /> {progress ? m.oneri.taraniyor(num(progress.done), num(progress.total)) : m.oneri.hepsiniTara(num(keys.length))}
    </Button>
  );
}
