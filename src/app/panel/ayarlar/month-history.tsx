"use client";

import { History, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/misc";
import { removeSettingChange } from "@/server/actions/settings";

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
  const [ask, setAsk] = useState<MonthChangeRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(r: MonthChangeRow) {
    setBusy(true);
    const res = await tryAction(() => removeSettingChange(r.id));
    setBusy(false);
    setAsk(null);
    if (!res) return;
    if (res.ok) toast.success("Değişiklik kaldırıldı", { description: res.data.text });
    else toast.error(res.error);
  }

  return (
    <SectionCard
      id="ay-degisiklikleri"
      icon={<History />}
      title="Ay bazlı değişiklikler"
      description="Oranların, yemek kartının, SGK oranlarının, hesap kuralı sürümünün ve şubelerin POS oranının kayıtlı değişiklikleri. Her değişiklik başladığı aydan sonraki değişikliğe kadar geçer; kaldırılınca o aylar önceki değere döner. Kapalı aya dokunan değişiklik kaldırılamaz."
      summary={rows.length ? `${rows.length} değişiklik` : "Değişiklik yok"}
    >
      <CardContent>
        {branchOnly ? (
          <p className="mb-2 text-xs leading-5 text-ink-mute">
            {branchOnly} seçili: POS oranında yalnız bu şubenin değişiklikleri listede. Öbür şubelerin POS oranı için şube seçicide Tümü&apos;ne geçin.
          </p>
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
                        İleri tarihli
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-ink-mute">
                    {r.fromText}
                    {r.by ? ` · ${r.by}` : ""} · kaldırılırsa {r.backText}
                  </div>
                </div>
                <IconButton
                  label={r.locked ? `${r.label} (${r.fromText}): kapalı aya dokunuyor, önce dönemi açın` : `${r.label} değişikliğini kaldır (${r.fromText})`}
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
          <EmptyState title="Ay bazlı değişiklik yok" description="Değerler ilk aydan beri aynı." />
        )}
      </CardContent>
      <ConfirmDialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        onConfirm={() => ask && remove(ask)}
        pending={busy}
        title={ask ? `${ask.label} değişikliği (${ask.fromText}, ${ask.valueText}) kaldırılsın mı?` : ""}
        description={ask ? `O aydan sonraki değişikliğe kadar ${ask.backText} geçer; o ayların rakamı yeniden hesaplanır.` : ""}
        confirmLabel="Değişikliği kaldır"
      />
    </SectionCard>
  );
}
