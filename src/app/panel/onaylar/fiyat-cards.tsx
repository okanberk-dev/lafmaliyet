"use client";

import { Check, ExternalLink, Tag } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { stampTR } from "@/lib/cash-report";
import { money } from "@/lib/format";
import { markFiyatOnerisiOkundu } from "@/server/actions/fiyat-onerileri";

/*
 * Onaylar › Fiyat önerileri (yalnız yönetici; docs/ASISTAN-SES.md › Fiyat önerisi): asistanın önerdiği fiyat, öneri
 * anındaki fiyat, gerekçe, kimin adına ve ne zaman. Fiyat buradan DEĞİŞMEZ: "Ürünü aç" ürünün sayfasındaki mevcut fiyat
 * akışına gider; "Okundu" öneriyi kapatır. Taban fiyat öneriden sonra değiştiyse kart söyler.
 */

export interface FiyatOnerisiKarti {
  id: number;
  surum: number;
  productId: number;
  urun: string;
  kapsam: string;
  oneri: number;
  mevcutFiyat: number;
  bugunkuFiyat: number;
  tabanDegisti: boolean;
  gerekce: string;
  kanal: "sesli" | "yazili";
  requestedByName: string;
  updatedAt: string;
}

export function FiyatOnerisiCards({ cards }: { cards: FiyatOnerisiKarti[] }) {
  return (
    <Card id="fiyat-onerileri" className="scroll-mt-24">
      <CardHeader
        icon={<Tag />}
        title="Fiyat önerileri"
        description="Asistanın önerdiği fiyatlar. Fiyat buradan değişmez: uygun bulursanız ürünün sayfasında fiyatı kendiniz değiştirin, sonra öneriyi okundu yapın."
      />
      <div className="divide-y divide-line border-t border-line">
        {cards.map((c) => (
          <FiyatOnerisiItem key={c.id} card={c} />
        ))}
      </div>
    </Card>
  );
}

function FiyatOnerisiItem({ card }: { card: FiyatOnerisiKarti }) {
  const [pending, start] = useActionTransition();
  const fark = card.oneri - card.mevcutFiyat;
  function okundu() {
    start(async () => {
      const res = await markFiyatOnerisiOkundu({ id: card.id, surum: card.surum });
      if (!res.ok) return void toast.error(res.error, { duration: 10_000 });
      toast.success("Öneri okundu olarak kapandı; fiyat değişmedi");
    });
  }
  return (
    <article id={`fiyat-onerisi-${card.id}`} className="scroll-mt-24 space-y-3 px-5 py-4">
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
          <span className="min-w-0 break-words">{card.urun}</span>
          <Badge tone="gray">{card.kapsam}</Badge>
          <Badge tone="blue">Asistan önerisi</Badge>
        </h3>
        <p className="text-sm font-medium text-ink tabular">
          {money(card.mevcutFiyat)} → {money(card.oneri)} ({fark > 0 ? "+" : "−"}
          {money(Math.abs(fark))})
        </p>
        <p className="text-sm break-words text-ink-soft">Gerekçe: {card.gerekce}</p>
        <p className="text-[13px] text-ink-mute tabular">
          {card.requestedByName} adına, {card.kanal === "sesli" ? "sesli" : "yazılı"} asistan · {stampTR(card.updatedAt)}
        </p>
      </div>
      {card.tabanDegisti ? <Notice tone="warn" size="sm" title={`Fiyat öneriden sonra değişti: bugün ${money(card.bugunkuFiyat)}`} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Link
          href={`/panel/urunler/${card.productId}`}
          className="inline-flex items-center gap-1 self-center text-[13px] font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink pointer-coarse:py-2.5"
        >
          <ExternalLink size={14} aria-hidden="true" /> Ürünü aç (fiyatı orada değiştirin)
        </Link>
        <Button variant="secondary" onClick={okundu} disabled={pending}>
          <Check size={15} /> Okundu
        </Button>
      </div>
    </article>
  );
}
