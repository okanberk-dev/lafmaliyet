"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { gecisGunuMetin } from "@/lib/asilpos/gecis-metin";
import { gecisStokUyarilari, onayGerekir, type GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import { dayMonthYearTR, switchAffectedMonths, switchDayProblem } from "@/lib/asilpos/switch";
import { saveAsilposSwitchDay } from "@/server/actions/asilpos";

import { GecisStokUyarisi } from "./gecis-stok";

/*
 * AsilPOS'a geçiş günü (docs/ASILPOS.md › Geçiş günü): Yönetim konsolunda Şubeler ve kasalar › şube (/yonetim/sube/[id]),
 * sunucu eylemi saveAsilposSwitchDay (kapalı dönem kuralı sunucuda; yalnız konsol oturumuyla geçer). ladmin'in Ayarlar ›
 * AsilPOS (kasa) kartı günü yalnız gösterir, yerinde "Bu iş Yönetim konsolunda yapılır" (docs/planlar/yonetim-konsolu.md › K-C).
 * Metin okuyanın dilinde (gecis-metin.ts); konsolun sihirbazı dil sağlamaz, orada Türkçedir.
 */

/**
 * Bir kasanın AsilPOS'a geçiş günü (çok şube: `branchId` bölümün şubesi). Kaydetmeden önce
 * onay penceresi: bu günden itibaren ne değişir (`effects`: switchEffects, okuyanın dilinde, kodun bugün yaptığı) ve hangi ayların günleri
 * kaynak değiştirir (switchAffectedMonths). Boşaltmak da aynı pencereden: AsilPOS günleri deneme olur. Hiçbir kayıt silinmez.
 */
export function AsilposSwitchDayForm({
  branchId,
  effects,
  value,
  today,
  min,
  max,
  linked,
  stok,
  onDirty,
}: {
  branchId: string;
  effects: readonly string[];
  value: string | null;
  today: string;
  min: string;
  max: string;
  linked: boolean;
  /** Mağazanın stoğu: pencere uyarır ve açık onay ister (kafede yok) */
  stok?: GecisStokDurumu;
  /** Kaydedilmemiş değişiklik var mı (gömüldüğü sihirbaz bu arada ilerlemesin: konsol › Şubeyi AsilPOS'a geçir) */
  onDirty?: (dirty: boolean) => void;
}) {
  const router = useRouter();
  const dil = useDil();
  const m = useMetin(gecisGunuMetin);
  const { monthLabel } = useBicim();
  const [draft, setDraft] = useState(value ?? "");
  // Kayıttan ya da başka bir sekmedeki değişiklikten sonra sunucudan yeni değer gelir: el değmemiş alan yenisini alır
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    if (draft === (synced ?? "")) setDraft(value ?? "");
  }
  const [confirm, setConfirm] = useState<string | null | undefined>(undefined);
  // Stok uyarısının onayı: her pencere yeniden sorar
  const [stokOnayi, setStokOnayi] = useState(false);
  const [pending, start] = useActionTransition();
  const next = draft || null;
  const dirty = next !== value;
  const problem = next ? switchDayProblem(next, today, dil) : null;
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);

  const sor = (day: string | null) => {
    setStokOnayi(false);
    setConfirm(day);
  };
  const stokEngeli = Boolean(confirm && stok && !stokOnayi && onayGerekir(gecisStokUyarilari(stok)));

  const save = (day: string | null) =>
    start(async () => {
      const res = await saveAsilposSwitchDay({ branchId, day });
      if (!res.ok) return void toast.error(res.error);
      setConfirm(undefined);
      toast.success(res.data.change ?? m.form.degisiklikYok);
      router.refresh();
    });

  const months = confirm !== undefined ? switchAffectedMonths(value, confirm, today) : [];
  return (
    <div className="space-y-3">
      <Field
        label={m.form.etiket}
        htmlFor={`asilpos-gecis-${branchId}`}
        error={problem}
        hint={m.form.ipucu}
      >
        <Input
          id={`asilpos-gecis-${branchId}`}
          type="date"
          value={draft}
          min={min}
          max={max}
          onChange={(e) => setDraft(e.target.value)}
          aria-invalid={problem ? true : undefined}
          className="h-11 max-w-56 max-sm:max-w-none"
        />
      </Field>
      <div className="flex flex-wrap gap-2 max-sm:flex-col">
        {dirty ? (
          <>
            <Button onClick={() => sor(next)} disabled={pending || problem !== null} className="max-sm:h-11 max-sm:w-full">
              {next ? m.form.kaydet : m.form.kaldir}
            </Button>
            <Button variant="ghost" onClick={() => setDraft(value ?? "")} disabled={pending} className="max-sm:h-11 max-sm:w-full">
              {m.form.vazgec}
            </Button>
          </>
        ) : value ? (
          <Button variant="secondary" onClick={() => sor(null)} disabled={pending} className="max-sm:h-11 max-sm:w-full">
            {m.form.kaldir}
          </Button>
        ) : null}
      </div>
      <Dialog
        open={confirm !== undefined}
        onClose={() => setConfirm(undefined)}
        size="sm"
        title={confirm ? m.pencere.baslik(dayMonthYearTR(confirm, dil)) : m.form.kaldir}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(undefined)} disabled={pending} data-autofocus className="max-sm:h-11 max-sm:bg-panel">
              {m.form.vazgec}
            </Button>
            <Button onClick={() => save(confirm ?? null)} disabled={pending || stokEngeli} className="max-sm:h-11">
              {pending ? m.pencere.kaydediliyor : confirm ? m.pencere.kaydet : m.pencere.kaldir}
            </Button>
          </>
        }
      >
        <div className="space-y-3 pb-2 text-sm text-ink-soft">
          {confirm ? (
            <>
              {/* En üstte: Kaydet onay kutusunu bekler, kutu kaydırmadan görünsün */}
              {stok ? <GecisStokUyarisi stok={stok} onayli={stokOnayi} onOnay={setStokOnayi} /> : null}
              <p>{m.pencere.buGunden}</p>
              <ul className="list-disc space-y-1 pl-5">
                {effects.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              {!linked ? <Notice tone="warn" size="sm" title={m.pencere.baglantiYok} /> : null}
            </>
          ) : (
            <p>{m.pencere.kaldirinca}</p>
          )}
          <p className="text-[13px] text-ink-mute">
            {months.length ? m.pencere.aylar(months.map((x) => monthLabel(x)).join(", ")) : m.pencere.ayYok} {m.pencere.silinmez}
          </p>
        </div>
      </Dialog>
    </div>
  );
}
