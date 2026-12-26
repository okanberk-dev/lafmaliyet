import { History } from "lucide-react";

import { Badge, type Tone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import type { StaffRequestStatus } from "@/lib/staff-requests";
import { isKume, tumuMu } from "@/lib/branches";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekNotuMetni } from "@/lib/istek-gorunumu";
import { onayMetin, sonKararlarAciklamasi } from "@/lib/onaylar-metin";
import { istekTuruMetin, istekDurumuMetin } from "@/lib/personel-istek-metin";
import { kimlikZorunlu } from "@/lib/sube-tipi";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranches, currentBranchScope } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { sayfaIsYeri } from "@/server/ekran-tipi";
import { isteklerinSubeleri, requestsInScope } from "@/server/staff-requests/branch";
import { istekBasliklari, recentDecisions } from "@/server/staff-requests/core";

const TONE: Record<StaffRequestStatus, Tone> = {
  pending: "amber",
  approved: "green",
  done: "green",
  rejected: "red",
  withdrawn: "gray",
  superseded: "gray",
  expired: "gray",
  cancelled: "gray",
  revoked: "gray",
};

/**
 * Onaylar › Son kararlar (docs/ONAYLAR.md): personel isteklerinin son 30 günü (kasa, zayi ve ikram, karaoke): tür, başlık,
 * isteyen, karar veren, not ve durum. Başlık ve sistemin notu okuyanın dilinde, yöneticinin notu yazıldığı gibi
 * (docs/DIL.md › Saklanan metin); İngilizce başlık türü zaten söyler. Satırlar sabit sütunlardan (recentDecisions; ham yük yok;
 * kaldırılan mal siparişi taslakları gelmez). Liste boşsa bölüm çizilmez; reçete önerilerinin kararları reçete bölümünde. Tek şube seçiliyken
 * yalnız o şubenin ve şubesi bilinmeyen istekler (şube ayrımı, 27 Kasım 2026; bekleyen kartlar gibi `requestsInScope`):
 * önceden Marina seçiliyken Tuzla'nın kararları da listedeydi. Mağaza ya da yurt dışı şubesi seçiliyken şubesi bilinmeyen
 * istek de yok (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı; sabah e-postasıyla aynı kural): kaydı silinmiş bir kararın
 * şubesi okunamaz ve kafenin olabilir. Süzgeçten sonra 40 satır kalsın diye fazlası okunur
 */
export async function RecentDecisions() {
  await requireAdmin("sube");
  const dil = await istekDili();
  const m = onayMetin(dil);
  const { tarihSaat: dateTimeTR } = ortakBicim(dil);
  const db = getDb();
  const scope = await currentBranchScope();
  const read = await recentDecisions(db, 30, new Date(), tumuMu(scope) && !isKume(scope) ? 40 : 200);
  const sube = tumuMu(scope) ? undefined : (await currentBranches()).find((b) => b.id === scope);
  const branchOf = sube && kimlikZorunlu(sube) ? await isteklerinSubeleri(db, read) : null;
  const kapsamda = branchOf ? read.filter((r) => branchOf.get(r.id) === scope) : await requestsInScope(db, read, scope);
  const rows = await istekBasliklari(db, kapsamda.slice(0, 40), dil);
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader icon={<History />} title={m.sonKararlar} description={sonKararlarAciklamasi(m, await sayfaIsYeri())} />
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <li key={r.id} className="px-5 py-3">
            <p className="font-medium break-words text-ink">
              {dil === "tr" ? <span className="font-normal text-ink-mute">{istekTuruMetin(dil)[r.kind]}: </span> : null}
              {r.title}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-mute">
              <Badge tone={TONE[r.status]} dot>
                {istekDurumuMetin(dil)[r.status]}
              </Badge>
              <span>{m.istedi(r.requestedByName)}</span>
              {r.reviewedByName ? <span>· {r.reviewedByName}</span> : null}
              <span className="tabular">· {dateTimeTR(r.reviewedAt ?? r.updatedAt)}</span>
            </p>
            {r.reviewNote ? <p className="mt-1 text-[13px] break-words text-ink-soft">{m.not(istekNotuMetni({ status: r.status, reviewNote: r.reviewNote }, dil))}</p> : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
