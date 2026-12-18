import { Building2, ChevronDown } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Notice, NoticeLink } from "@/components/ui/notice";
import { sharedRecordsNote } from "@/lib/branch-view";
import { ALL_BRANCHES, BRANCH_PARAM } from "@/lib/branches";
import { dateTR, num, tl } from "@/lib/format";
import type { UpcomingItem } from "@/lib/reminders";
import { unassignedText } from "@/lib/upcoming-scope";

/**
 * Ödemeler'in şube kipi (şube ayrımı D parça 4; docs/SUBE.md › Şube ayrımı): ekranın çipi (sayfa verir), şubesi
 * seçilmemiş faturaların sayısı ve firmanın faturasız borçlarının katlı "İşletme geneli" bölümü ("Tutarla göster" kipinde).
 * "Yalnız not" kipinde (varsayılan; şube ayrımı 2) işletme geneli ödeme, fatura ve faturasız borç listede değil, tek satırda:
 * "N işletme geneli kayıt · Tümü'de" (`hidden`; tutar ve ad yok). "Tümü"de ve firma kipinde yalnız çip (çip de "Tümü"de
 * çizilmez). Sunucu bileşeni; Ödemeler'in istemci parçası başlığın altına koyar.
 */
export function PaymentsBranchArea({ chip, shared, unassigned, hidden = 0 }: { chip: ReactNode; shared: readonly UpcomingItem[]; unassigned: { count: number; total: number }; hidden?: number }) {
  const sharedTotal = Math.round(shared.reduce((a, i) => a + (i.amount ?? 0), 0) * 100) / 100;
  return (
    <>
      {chip}
      {hidden > 0 ? (
        <Notice tone="neutral" size="sm" className="mb-4" title={sharedRecordsNote(hidden)}>
          İşletme geneli ödemeler, faturalar ve faturasız borç bu şubenin listesine ve toplamlarına girmez.{" "}
          <NoticeLink href={`/panel/hatirlaticilar?${BRANCH_PARAM}=${ALL_BRANCHES}`}>Tümü&apos;nde görün</NoticeLink>
        </Notice>
      ) : null}
      {unassigned.count > 0 || shared.length ? (
        <div className="mb-4 space-y-3">
          {unassigned.count > 0 ? (
            <Notice tone="warn" size="sm" title={`${unassignedText(unassigned.count)} · ${tl(unassigned.total, 2)}`}>
              Bu şubenin listesinde değiller.{" "}
              <NoticeLink href={`/panel/faturalar?durum=subesiz&${BRANCH_PARAM}=${ALL_BRANCHES}`}>Faturalar&apos;da şubesini seçin</NoticeLink>
            </Notice>
          ) : null}
          {shared.length ? (
            <details className="group/ig rounded-card bg-surface ring-1 ring-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card px-4 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
                <Building2 size={16} className="shrink-0 text-ink-mute" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">
                    İşletme geneli · {num(shared.length)} faturasız borç · {tl(sharedTotal, 2)}
                  </span>
                  <span className="block text-xs text-ink-mute">Tedarikçiye faturasız borç ve hesaptaki para firmanın; bu şubenin listesine ve toplamlarına girmez.</span>
                </span>
                <ChevronDown size={16} className="shrink-0 text-ink-quiet transition-transform group-open/ig:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="divide-y divide-ink/[0.06] px-4 pb-1.5">
                {shared.map((i) => (
                  <li key={i.ref} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      {i.href ? (
                        <Link href={i.href} className="text-sm font-medium break-words text-ink underline-offset-2 hover:underline">
                          {i.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium break-words text-ink">{i.title}</p>
                      )}
                      <p className="mt-0.5 text-xs break-words text-ink-mute tabular">
                        {[i.detail, `vade ${dateTR(i.dueDate)}`].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-ink tabular">{tl(i.amount, 2)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
