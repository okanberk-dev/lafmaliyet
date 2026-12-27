"use client";

import { History, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/misc";
import { removeSettingChange } from "@/server/actions/settings";

import { ayDegisiklikleriMetin } from "./ay-degisiklikleri-metin";
import { SectionCard } from "./section-card";

/** Ay bazlı ayarın bir değişikliği (başlangıç değeri hariç; sunucu hazırlar: src/server/month-settings-view.ts) */
export interface MonthChangeRow {
  id: number;
  /** "İşveren SGK", "POS oranı · Marina" */
  label: string;
  fromMonth: string;
  /** "Kasım 2026'dan itibaren" */
  fromText: string;
  /** "%19,75" */
  valueText: string;
  /** Kaldırınca geçecek değer ("%15,75") */
  backText: string;
  by: string | null;
  /** Ayın kapalı olması ya da kapalı aya dokunması: kaldırılamaz (sunucu da reddeder) */
  locked: boolean;
}

/**
 * Ayarlar › Ay bazlı değişiklikler: kayıtlı her "şu aydan itibaren" değişiklik ve kaldırma (removeSettingChange). Yanlış
 * aya yazılan değişiklik buradan kaldırılır: o aydan sonraki değişikliğe kadar önceki değer geçer
 */
export function MonthChangesCard({
  rows,
  current,
  branchOnly = null,
}: {
  rows: MonthChangeRow[];
  current: string;
  /** Tek şube seçili (şube ayrımı): liste yalnız o şubenin POS oranını taşır; öbür şubeler Tümü'nde */
  branchOnly?: string | null;
}) {
  const m = useMetin(ayDegisiklikleriMetin);
  const [ask, setAsk] = useState<MonthChangeRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(r: MonthChangeRow) {
    setBusy(true);
    const res = await tryAction(() => removeSettingChange(r.id));
    setBusy(false);
    setAsk(null);
    if (!res) return;
    if (res.ok) toast.success(m.kaldirildi, { description: res.data.text });
    else toast.error(res.error);
  }

  return (
    <SectionCard
      id="ay-degisiklikleri"
      icon={<History />}
      title={m.baslik}
      description={m.aciklama}
      summary={rows.length ? m.ozet(rows.length) : m.ozetYok}
    >
      <CardContent>
        {branchOnly ? (
          <p className="mb-2 text-xs leading-5 text-ink-mute">{m.subeSecili(branchOnly)}</p>
        ) : null}
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {r.label}: <span className="tabular">{r.valueText}</span>
                    {r.fromMonth > current ? (
                      <Badge tone="blue" className="ml-2">
                        {m.ileriTarihli}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-ink-mute">
                    {r.fromText}
                    {r.by ? ` · ${r.by}` : ""} · {m.kaldirilirsa(r.backText)}
                  </div>
                </div>
                <IconButton
                  label={r.locked ? m.kapaliAyaDokunuyor(r.label, r.fromText) : m.kaldirEtiketi(r.label, r.fromText)}
                  tone="danger"
                  disabled={r.locked || busy}
                  onClick={() => setAsk(r)}
                >
                  <Trash2 size={16} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={m.bosBaslik} description={m.bosMetin} />
        )}
      </CardContent>
      <ConfirmDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onConfirm={() => ask && remove(ask)}
        pending={busy}
        title={ask ? m.kaldirilsinMi(ask.label, ask.fromText, ask.valueText) : ""}
        description={ask ? m.kaldirmaMetni(ask.backText) : ""}
        confirmLabel={m.kaldir}
      />
    </SectionCard>
  );
}
