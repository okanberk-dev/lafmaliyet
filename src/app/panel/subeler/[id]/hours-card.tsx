"use client";

import { Clock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { ToggleRow } from "@/components/ui/toggle-row";
import { BLANK_WEEK, canResetToSiteDefault, HOUR_DAYS, hoursSourceText, sameWeek, weeklyHoursError, type BranchHours, type DayHours, type HourDay, type WeeklyHours } from "@/lib/site-hours";
import { siteSaatMetin } from "@/lib/site-saat-metin";
import { saveBranchHours } from "@/server/actions/branch-hours";

import { ayarMetin } from "./ayar-metin";

/**
 * Şube sayfası › Açılış saatleri (docs/SUBE.md › Açılış saatleri): sitenin, uygulamanın ve masa siparişinin kullandığı
 * haftalık saat. Tek kaynak site: kart her açılışta siteden okur, kaydedince siteye yazar (panelde kopya yok). Kapanış
 * açılıştan önceyse gece yarısını geçer. Sitenin varsayılanına dönmek yalnız panelden girilmiş saatte.
 */
export function BranchHoursCard({ branchId, branchName, hours, error }: { branchId: string; branchName: string; hours: BranchHours | null; error: string | null }) {
  const dil = useDil();
  const ortak = useMetin(ayarMetin).ortak;
  const { kart: m, gunler } = siteSaatMetin(dil);
  const saved = hours?.weeklyHours ?? null;
  const [week, setWeek] = useState<WeeklyHours>(() => saved ?? BLANK_WEEK);
  const [pending, start] = useActionTransition();
  const set = (day: HourDay, patch: Partial<DayHours>) => setWeek((w) => ({ ...w, [day]: { ...w[day], ...patch } }));
  const bad = weeklyHoursError(week, dil);
  const dirty = !saved || !sameWeek(week, saved);

  function send(next: WeeklyHours | null) {
    start(async () => {
      const res = await saveBranchHours({ branchId, weeklyHours: next });
      if (!res.ok) return void toast.error(res.error);
      if (res.data.hours?.weeklyHours) setWeek(res.data.hours.weeklyHours);
      toast.success(res.data.changed ? m.kaydedildi(branchName) : ortak.degisiklikYok, res.data.changed ? { description: m.kaydedildiMetin } : undefined);
    });
  }

  return (
    <Card id="saatler" className="scroll-mt-20">
      <CardHeader icon={<Clock />} title={m.baslik} description={m.aciklama} />
      <div className="space-y-3 px-5 pb-5">
        {error ? <Notice tone="warn" size="sm" title={m.okunamadi} text={error} /> : null}
        {hours ? (
          <p className="text-[13px] text-ink-mute">
            {hoursSourceText(hours, dil)}
            {hours.label && hours.source !== "site" ? m.sitede(hours.label) : ""}
          </p>
        ) : null}
        {error && !hours ? null : (
          <>
            <ul className="divide-y divide-line">
              {HOUR_DAYS.map((day) => {
                const d = week[day];
                const wrong = bad?.day === day ? bad : null;
                return (
                  <li key={day} className="space-y-2 py-2">
                    <ToggleRow title={gunler[day]} description={d.closed ? m.kapali : undefined} label={m.acikEtiketi(branchName, gunler[day])} checked={!d.closed} disabled={pending} onChange={(on) => set(day, { closed: !on })} />
                    {d.closed ? null : (
                      <div className="grid grid-cols-2 gap-3 px-1">
                        <Field label={m.acilis} htmlFor={`saat-${day}-ac`}>
                          <Input id={`saat-${day}-ac`} type="time" value={d.open} onChange={(e) => set(day, { open: e.target.value })} aria-invalid={wrong?.field === "open" ? true : undefined} className="pointer-coarse:h-12" />
                        </Field>
                        <Field label={m.kapanis} htmlFor={`saat-${day}-kap`}>
                          <Input id={`saat-${day}-kap`} type="time" value={d.close} onChange={(e) => set(day, { close: e.target.value })} aria-invalid={wrong?.field === "close" ? true : undefined} className="pointer-coarse:h-12" />
                        </Field>
                      </div>
                    )}
                    {wrong ? <p className="px-1 text-xs text-bad">{wrong.message}</p> : null}
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => send(week)} disabled={pending || !dirty || Boolean(bad)} className="max-sm:w-full">
                {pending ? ortak.kaydediliyor : ortak.kaydet}
              </Button>
              {canResetToSiteDefault(hours) ? (
                <Button variant="secondary" onClick={() => send(null)} disabled={pending} className="max-sm:w-full">
                  {m.varsayilanaDon}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
