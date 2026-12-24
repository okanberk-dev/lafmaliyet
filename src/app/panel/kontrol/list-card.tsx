import { ListChecks } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/misc";
import { checklistHref, isStarted, itemsText, listTitle, timeTR, whoText, type ChecklistLite, type ListState } from "@/lib/checklists";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekDili } from "@/server/dil";

import { kontrolMetin } from "./kontrol-metin";
import { listBadge } from "./status";

/**
 * Kontrol listeleri ekranında bugünün bir listesi: saat aralığı, madde sayısı, ilerleme, kimin doldurduğu ve listeyi
 * açan düğme (sıradaki işse siyah, telefonda tam genişlik ve 48 px).
 */
export async function ListCard({ list: l, state, next }: { list: ChecklistLite; state: ListState; next: boolean }) {
  const dil = await istekDili();
  const m = kontrolMetin(dil);
  const { num } = ortakBicim(dil);
  const badge = listBadge(l, state, dil);
  const run = l.run;
  const started = isStarted(l);
  const done = run?.done ?? 0;
  const required = run?.required ?? l.required;
  const action = state === "done" ? m.listeyeBak : started ? m.devamEt : m.listeyiAc;
  return (
    <Card>
      <CardHeader
        icon={<ListChecks />}
        title={listTitle(l.name, dil)}
        description={`${l.opensAt} – ${l.dueAt} · ${itemsText(l, dil)}`}
        meta={
          <Badge tone={badge.tone} dot>
            {badge.text}
          </Badge>
        }
      />
      <div className="space-y-3 px-5 pb-5">
        <div>
          <Progress value={required ? done / required : 0} tone={state === "done" ? "green" : state === "overdue" ? "amber" : "ink"} />
          <p className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-ink-mute">
            <span className="tabular">
              {m.madde(num(done), num(required), run && run.photosLeft && state !== "done" ? m.fotografKaldi(num(run.photosLeft)) : "")}
            </span>
            {run && state === "done" && run.completedAt ? (
              <span>
                {m.tamamlandi(timeTR(run.completedAt), whoText(run.contributors, dil))}
              </span>
            ) : run && started && run.firstAt && run.lastAt ? (
              <span>
                {m.ilkSon(whoText(run.contributors, dil), timeTR(run.firstAt), timeTR(run.lastAt))}
              </span>
            ) : null}
          </p>
        </div>
        <ButtonLink href={checklistHref(l)} variant={next ? "primary" : "secondary"} className="max-sm:h-12 max-sm:w-full">
          {action}
        </ButtonLink>
      </div>
    </Card>
  );
}
