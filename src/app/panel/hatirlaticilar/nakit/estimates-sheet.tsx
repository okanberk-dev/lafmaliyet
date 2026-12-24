"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ToggleRow } from "@/components/ui/toggle-row";
import type { EstimateRow } from "@/lib/cash-plan";
import { saveCashPlanExcluded } from "@/server/actions/cash-plan";

import { Sheet, SHEET_BTN } from "../sheet";

import { nakitMetin } from "./nakit-metin";

/**
 * Tahmine katılanlar: hatırlatıcısı olmayan düzenli giderler ve beklenen satışlar. Faturası ayrıca gelen bir gider
 * kapatılır (iki kez sayılmasın). Ödemeler'de hatırlatıcısı olan ve yıllık kalemler değiştirilemez; kapatılanların
 * anahtarı kayıtlı listeye yazılır (ekranda olmayan eski anahtarlar korunur).
 */
export function EstimatesSheet({ rows, excluded, onClose }: { rows: EstimateRow[]; excluded: string[]; onClose: () => void }) {
  const m = useMetin(nakitMetin);
  const { tl } = useBicim();
  const router = useRouter();
  const toggleable = rows.filter((r) => r.status === "on" || r.status === "off");
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(toggleable.filter((r) => r.status === "off").map((r) => r.key)));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const shown = new Set(toggleable.map((r) => r.key));
    const keys = [...excluded.filter((k) => !shown.has(k)), ...off];
    const r = await tryAction(() => saveCashPlanExcluded(keys));
    setBusy(false);
    // Atılan eylem (E-51): bildirim çıktı, pencere açık kalır
    if (!r) return;
    if (!r.ok) return void toast.error(r.error);
    toast.success(off.size ? m.kalemTahmineKatilmiyor(off.size) : m.butunKalemlerTahmineKatiliyor);
    onClose();
  }

  const describe = (r: EstimateRow) => [r.monthly >= 1 ? m.ayda(tl(r.monthly)) : null, r.note].filter(Boolean).join(" · ");

  return (
    <Sheet
      open
      onClose={onClose}
      size="lg"
      title={m.tahmineKatilanlar}
      description={m.hatirlaticisiOlmayanDuzenliGiderler}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className={SHEET_BTN}>
            {m.vazgec}
          </Button>
          <Button onClick={() => void save()} disabled={busy} className={SHEET_BTN}>
            {busy ? m.kaydediliyor : m.kaydet}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {rows.map((r) => {
          const fixedLocked = r.status === "covered" || r.status === "yearly";
          return (
            <ToggleRow
              key={r.key}
              title={r.title}
              description={describe(r)}
              label={m.tahmineKatilsin(r.title)}
              checked={fixedLocked ? false : !off.has(r.key)}
              disabled={fixedLocked || busy}
              onChange={(v) =>
                setOff((s) => {
                  const next = new Set(s);
                  if (v) next.delete(r.key);
                  else next.add(r.key);
                  return next;
                })
              }
            />
          );
        })}
      </div>
      {/* Pencere gezinmeden önce kapanır (alt sayfa açıkken sayfa değişmesin) */}
      <button
        type="button"
        onClick={() => {
          onClose();
          router.push("/panel/hatirlaticilar");
        }}
        className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium text-ink underline-offset-2 hover:underline"
      >
        {m.gununuGirmekIcinOdemeler} <ArrowRight size={14} aria-hidden="true" />
      </button>
    </Sheet>
  );
}
