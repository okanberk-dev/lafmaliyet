"use client";

import { Check, ClipboardList, Copy, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Button, buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { money, num } from "@/lib/format";
import { paymentListText, type PaymentListData } from "@/lib/payment-list";
import type { UpcomingItem } from "@/lib/reminders";
import { cn } from "@/lib/utils";

import { useCopied } from "../kullanicilar/password-field";
import { whatsappShareHref } from "../tedarikciler/logic";
import { Sheet, SHEET_BTN } from "./sheet";

/** Sayfanın verisi ve ödeyen (src/server/data/payment-list.ts; "L'Affogato · Marina") */
export type PaymentListProps = PaymentListData & { payer: string };

/**
 * Ödemeler › Liste'nin "Ödeme listesi" düğmesi ve sayfası (docs/BILDIRIMLER.md › Ödeme listesi): görünen kalemlerden
 * (aralık, kaynak, şube) tedarikçi başına IBAN'lı tek metin; **Listeyi kopyala** ve **WhatsApp ile paylaş**. IBAN'ı eksik
 * tedarikçiler uyarıda, sayfalarının bağlantısıyla (bağlantı paylaşılan metne yazılmaz). Hiçbir kaydı değiştirmez.
 */
export function PaymentListShare({
  items,
  data,
  scope,
  today,
}: {
  /** Ekranda o an görünen kalemler (süzgeçten geçmiş liste) */
  items: readonly UpcomingItem[];
  data: PaymentListProps;
  /** Görünen süzgeç ("Bu hafta", "Gecikenler ve önümüzdeki 45 gün · Fatura") */
  scope: string;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const { copied, copy } = useCopied();
  // Tutarlar ekranın biçimleyicisiyle (kartlar ve grup toplamları da `money` ile yazılır)
  const list = useMemo(() => paymentListText(items, data, { payer: data.payer, scope, today, money }), [items, data, scope, today]);
  const empty = list.count === 0;
  const share = cn(buttonClass("secondary", "md", cn("text-ink", SHEET_BTN)), empty && "pointer-events-none opacity-45");

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} className="ml-auto text-ink" aria-haspopup="dialog">
        <ClipboardList size={16} aria-hidden="true" /> Ödeme listesi
      </Button>
      {open ? (
        <Sheet
          open
          onClose={() => setOpen(false)}
          size="lg"
          title="Ödeme listesi"
          description={`${scope} · ${num(list.count)} ödeme · ${money(list.total)}. Tedarikçi başına IBAN ve tutarla tek metin; ödemeyi yapacak kişiye gönderin.`}
          footer={
            <>
              <Button variant="secondary" onClick={() => copy("liste", list.text, "Ödeme listesi kopyalandı")} disabled={empty} className={cn("text-ink", SHEET_BTN)}>
                {copied === "liste" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} Listeyi kopyala
              </Button>
              <a href={whatsappShareHref(list.text)} target="_blank" rel="noopener noreferrer" aria-disabled={empty || undefined} tabIndex={empty ? -1 : undefined} className={share}>
                <MessageCircle size={16} aria-hidden="true" /> WhatsApp ile paylaş
              </a>
            </>
          }
        >
          <div className="space-y-3 pb-1">
            {list.missingIban.length ? (
              <Notice
                tone="warn"
                size="sm"
                title={`IBAN'ı eksik tedarikçiler (${num(list.missingIban.length)})`}
                text="Metinde “IBAN: (girilmemiş)” yazar. Tedarikçinin sayfasında Düzenle'den IBAN'ı girin."
                defaultOpen
              >
                <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {list.missingIban.map((m) => (
                    <li key={m.key}>
                      {m.href ? (
                        <Link href={m.href} className="inline-flex items-center justify-center font-medium text-ink underline underline-offset-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                          {m.name}
                        </Link>
                      ) : (
                        <span className="text-ink">{m.name}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : null}
            {list.quiet ? (
              <Notice
                tone="neutral"
                size="sm"
                title={`${num(list.quiet)} kalem listeye girmedi`}
                text="Kasadan ödenmiş ya da faturasız alımın faturası olabilir; kalemin altındaki ipucuna bakın."
              />
            ) : null}
            {empty ? (
              <p className="text-sm text-ink-mute">Listeye girecek ödeme yok.</p>
            ) : (
              <pre className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-card bg-panel p-3.5 font-sans text-[13px] leading-5 whitespace-pre-wrap text-ink">{list.text}</pre>
            )}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
