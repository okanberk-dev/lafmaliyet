import { DoorClosed } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { stampTR } from "@/lib/cash-report";
import { STATUS_LABEL, type StaffRequestStatus } from "@/lib/staff-requests";
import { isYeriMetni } from "@/lib/sube-tipi";
import { shortDateTR } from "@/lib/takvim";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunIsleriMetin } from "./kapali-metin";

/*
 * Personelin "Kapalı gün bildirimlerim"i (Kasa raporu; eskiden Özel günler'in altındaydı, bölüm 4 Aralık 2026'da
 * kaldırıldı, L5): son 30 günde dünü "Kafe kapalıydı" diye bildirdiği günler, durumu ve yöneticinin notu. Yük sabit
 * sütunludur (src/server/closed-days.ts › ownClosedRequests): tarih, durum, not, zaman; tutar yok.
 */

const TONE: Partial<Record<StaffRequestStatus, "amber" | "green" | "red" | "gray">> = { pending: "amber", approved: "green", rejected: "red", revoked: "gray", superseded: "gray", withdrawn: "gray" };

export function ClosedRequestsCard({ closed, isTuru }: { closed: { id: number; day: string; status: StaffRequestStatus; reviewNote: string | null; createdAt: string }[]; isTuru?: string | null }) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  return (
    <Card id="kapali-gunler" className="scroll-mt-24">
      <CardHeader icon={<DoorClosed />} title={m.closedRequests.kapaliGunBildirimlerim} description={isYeriMetni(m.closedRequests.son30GunDun, isTuru)} />
      {closed.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {closed.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-40 font-medium text-ink">{shortDateTR(c.day, dil)}</span>
              <Badge tone={TONE[c.status] ?? "gray"} dot>
                {STATUS_LABEL[c.status]}
              </Badge>
              <span className="text-[13px] text-ink-mute tabular">{stampTR(c.createdAt, dil)}</span>
              {c.reviewNote ? <p className="w-full text-[13px] break-words text-ink-soft">{c.reviewNote}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-5 py-4 text-sm text-ink-mute">{m.closedRequests.son30GundeKapali}</p>
      )}
    </Card>
  );
}
