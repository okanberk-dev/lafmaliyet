"use client";

import { BellRing } from "lucide-react";
import Link from "next/link";
import { useOptimistic } from "react";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DotList } from "@/components/ui/misc";
import type { Dil } from "@/lib/dil";
import { odemeKartiMetin } from "@/lib/odeme-karti-metin";
import { daysLeftLabel, type UpcomingItem } from "@/lib/reminders";
import { unreachable } from "@/lib/unreachable";
import { cn } from "@/lib/utils";

import { CategoryWell, categoryOf, DateTile, itemKey, PaidButton, URGENCY, urgencyOf, usePaymentActions } from "./hatirlaticilar/payment-ui";

/** Kartın tür etiketi: "Fatura", "Faturasız borç" ya da hatırlatıcının türü */
function typeLabel(i: UpcomingItem, dil: Dil): string {
  const m = odemeKartiMetin(dil);
  switch (i.source) {
    case "invoice":
      return m.fatura;
    case "cari":
      return m.faturasizBorc;
    case "reminder":
      return m.tur[categoryOf(i)];
    default:
      return unreachable(i.source);
  }
}

/**
 * Genel bakış: gecikmiş ve 7 gün içindeki ödemeler (Ödemeler & hatırlatıcılar'dan; liste sayfada bir kez
 * okunur, "Bu ayın işleri" de aynısını kullanır). Takvim yaprağı, aciliyet rengi ve tek dokunuşla "Ödendi"
 * (8 saniye geri alınabilir). Yoksa hiç görünmez; sayfa sakin kalsın.
 */
export function DashboardPayments({ items, note, noteHref, className }: { items: UpcomingItem[]; /** Şube seçiliyken "Yalnız not" kipinde (şube ayrımı 2): kartta tek satır not ("N işletme geneli kayıt · Tümü'de"); tutar ve ad yok */ note?: string; noteHref?: string; className?: string }) {
  const dil = useDil();
  const m = useMetin(odemeKartiMetin);
  const { money } = useBicim();
  const [visible, hide] = useOptimistic(items, (state, key: string) => state.filter((i) => itemKey(i) !== key));
  const { busy, pay } = usePaymentActions(hide);
  const nearAll = visible.filter((i) => i.status !== "later");
  const near = nearAll.slice(0, 4);
  const noteLine = note ? (
    <p className="px-1 text-[13px] leading-5 text-ink-mute">
      {noteHref ? (
        <Link href={noteHref} className="rounded underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none">
          {note}
        </Link>
      ) : (
        note
      )}
    </p>
  ) : null;
  // Yaklaşan ödeme yoksa kart çizilmez; yalnız işletme geneli not varsa tek satır
  if (!near.length) return noteLine;
  const overdue = nearAll.filter((i) => i.status === "overdue");
  const sum = (list: UpcomingItem[]) => list.reduce((a, i) => a + (i.amount ?? 0), 0);
  const total = sum(nearAll);
  // Gecikenlerin toplamı ayrı yazılır: "Bu ayın işleri"ndeki gecikme tutarıyla aynı olsun, vadesi gelmemiş öğe karışmasın
  const overdueTotal = sum(overdue);
  const soonTotal = total - overdueTotal;

  return (
    <Card className={className}>
      <CardHeader
        icon={<BellRing />}
        title={m.baslik}
        description={
          overdue.length
            ? m.gecikenOzet(overdue.length, money(overdueTotal), soonTotal > 0 ? money(soonTotal) : null)
            : m.yediGun(money(total))
        }
        actions={
          <ButtonLink href="/panel/hatirlaticilar" variant="secondary" size="sm" className="pointer-coarse:h-11">
            {m.tumu}{nearAll.length > near.length ? ` (${nearAll.length})` : ""}
          </ButtonLink>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <ul className="space-y-2">
          {near.map((i) => {
            const u = URGENCY[urgencyOf(i.daysLeft)];
            const category = categoryOf(i);
            const amount = i.amount !== null ? money(i.amount) : null;
            const paid = <PaidButton compact onClick={() => pay(i)} disabled={busy(itemKey(i))} label={m.odedimEtiket(i.title)} />;
            return (
              // Telefonda başlık tüm genişliği kullanır; tutar ve "Ödendi" alt satırda (başparmak hizasında)
              <li key={itemKey(i)} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-card bg-surface p-3 ring-1 ring-line sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <DateTile date={i.dueDate} daysLeft={i.daysLeft} />
                <Link href="/panel/hatirlaticilar" className="min-w-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
                  <span className="block text-[15px] leading-5 font-semibold tracking-[-0.01em] text-pretty break-words text-ink">{i.title}</span>
                  <DotList className="mt-1 text-[13px] leading-5">
                    <span className={cn("inline-flex items-center gap-1.5 font-medium", u.text)}>
                      <span className={cn("size-1.5 rounded-full", u.dot)} aria-hidden="true" />
                      {daysLeftLabel(i.daysLeft, dil)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-ink-mute">
                      <CategoryWell category={category} size="xs" />
                      {typeLabel(i, dil)}
                    </span>
                  </DotList>
                </Link>
                <div className="hidden flex-col items-end gap-2 sm:flex">
                  <span className="text-[15px] leading-5 font-semibold whitespace-nowrap text-ink tabular">{amount ?? <span className="text-ink-quiet">–</span>}</span>
                  {paid}
                </div>
                <div className="col-span-2 flex items-center gap-2 sm:hidden">
                  {amount ? <span className="shrink-0 pr-1 text-base leading-5 font-semibold whitespace-nowrap text-ink tabular">{amount}</span> : null}
                  <PaidButton onClick={() => pay(i)} disabled={busy(itemKey(i))} label={m.odedimEtiket(i.title)} className="min-w-0 flex-1" />
                </div>
              </li>
            );
          })}
        </ul>
        {noteLine ? <div className="mt-3">{noteLine}</div> : null}
      </CardContent>
    </Card>
  );
}
