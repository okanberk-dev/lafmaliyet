"use client";

import { Check, ClipboardList, Copy, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useBicim, useMetin } from "@/components/dil/dil-saglayici";
import { Button, buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { bicim } from "@/lib/dil/bicim";
import { paymentListText, type PaymentListData } from "@/lib/payment-list";
import type { UpcomingItem } from "@/lib/reminders";
import { cn } from "@/lib/utils";

import { useCopied } from "../kullanicilar/password-field";
import { whatsappShareHref } from "../tedarikciler/logic";
import { odemelerMetin } from "./odemeler-metin";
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
  metinScope,
  today,
}: {
  /** Ekranda o an görünen kalemler (süzgeçten geçmiş liste) */
  items: readonly UpcomingItem[];
  data: PaymentListProps;
  /** Görünen süzgeç ("Bu hafta", "Gecikenler ve önümüzdeki 45 gün · Fatura") */
  scope: string;
  /** Süzgecin metindeki yazımı: liste ödemeyi yapacak kişiye gider, iki dilde de Türkçedir (docs/DIL.md) */
  metinScope: string;
  today: string;
}) {
  const soz = useMetin(odemelerMetin);
  const { money, num } = useBicim();
  const [open, setOpen] = useState(false);
  const { copied, copy } = useCopied({ hata: soz.kopyalanamadi });
  const list = useMemo(() => paymentListText(items, data, { payer: data.payer, scope: metinScope, today, money: bicim("tr").money }), [items, data, metinScope, today]);
  const empty = list.count === 0;
  const share = cn(buttonClass("secondary", "md", cn("text-ink", SHEET_BTN)), empty && "pointer-events-none opacity-45");

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} className="ml-auto text-ink" aria-haspopup="dialog">
        <ClipboardList size={16} aria-hidden="true" /> {soz.odemeListesi}
      </Button>
      {open ? (
        <Sheet
          open
          onClose={() => setOpen(false)}
          size="lg"
          title={soz.odemeListesi}
          description={soz.odemeTedarikciBasinaIban(scope, num(list.count), money(list.total))}
          footer={
            <>
              <Button variant="secondary" onClick={() => copy("liste", list.text, soz.odemeListesiKopyalandi)} disabled={empty} className={cn("text-ink", SHEET_BTN)}>
                {copied === "liste" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {soz.listeyiKopyala}
              </Button>
              <a href={whatsappShareHref(list.text)} target="_blank" rel="noopener noreferrer" aria-disabled={empty || undefined} tabIndex={empty ? -1 : undefined} className={share}>
                <MessageCircle size={16} aria-hidden="true" /> {soz.whatsappIlePaylas}
              </a>
            </>
          }
        >
          <div className="space-y-3 pb-1">
            {list.missingIban.length ? (
              <Notice
                tone="warn"
                size="sm"
                title={soz.ibanIEksikTedarikciler(num(list.missingIban.length))}
                text={soz.metindeIbanGirilmemisYazar}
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
                title={soz.kalemListeyeGirmedi(num(list.quiet))}
                text={soz.kasadanOdenmisYaDa}
              />
            ) : null}
            {empty ? (
              <p className="text-sm text-ink-mute">{soz.listeyeGirecekOdemeYok}</p>
            ) : (
              <pre className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-card bg-panel p-3.5 font-sans text-[13px] leading-5 whitespace-pre-wrap text-ink">{list.text}</pre>
            )}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
