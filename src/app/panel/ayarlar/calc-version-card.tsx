"use client";

import { Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { Terim } from "@/components/ui/terim";
import { CALC_VERSION_KEY, CALC_VERSION_MAX, fromMonthAblative, valueAt, versionChangeProblem, type SettingVersion } from "@/lib/month-settings";
import { saveCalcRuleVersion } from "@/server/actions/settings";

import { EffectivePicker, type Effective, type EffectiveMonths } from "./effective-picker";
import { hesapKuraliMetin } from "./hesap-kurali-metin";
import { SectionCard } from "./section-card";

/** Yalnız "şu aydan itibaren" girilir: "yalnız bu ay" bu ayarda yoktur (sürüm geriye dönmez) */
const FROM_ONLY = ["from"] as const;

/**
 * Ayarlar › Hesap kuralı sürümü (EX1 PR 8; yalnız yönetici: Ayarlar sayfası requireAdmin ister): rakam değiştiren
 * hesap kurallarının ay ay hangi sürümle çalışacağı. Sürüm 1 bugünkü kurallardır (taban); sürüm 2 tek kuruş politikasıdır
 * (EX1 PR 9; açık aylarda tutarlar kuruş düzeyinde değişir); sürüm 3 sürüm 2'nin kurallarına ek olarak personel maliyetini
 * yasal bordrodan hesaplar (EX1 PR 10). Değişiklik Ay bazlı değişiklikler'de listelenir ve oradan kaldırılır
 */
export function CalcVersionCard({
  months,
  versions,
  base,
}: {
  months: EffectiveMonths;
  /** Hesap kuralı sürümünün kayıtlı değişiklikleri (başlangıç değeri dahil) */
  versions: SettingVersion[];
  /** Sürümsüz değer (taban) */
  base: number;
}) {
  const m = useMetin(hesapKuraliMetin);
  const dil = useDil();
  // Geçmiş açık ay seçilince seçicinin genel "rakam yeniden hesaplanır" metni yerine: değişen yalnız sürüm 2 ve üstüdür
  const PAST_NOTE = m.gecmisNotu;
  // Sürüm 3 seçilince önizleme: değişen yalnız kuruş değil, personel gideri yasal bordroya göre (asgari ücrette SGK oranı
  // farkı kişi başı aylık ~1.300 ₺, net 35.000'de Aralık'ta ~9.400 ₺; ex1-plan.md §3 PR 10)
  const LEGAL_PREVIEW = m.onizleme.yasal;
  // Sürüm 3 önizlemesinin sonu: sürüm 3 = sürüm 2 + yasal bordro; seçilen ay sürüm 2'deyse öteki tutarlar değişmez
  const LEGAL_PREVIEW_REST = { fromV1: m.onizleme.yasalSurum1den, fromV2: m.onizleme.yasalSurum2den };
  const router = useRouter();
  const [eff, setEff] = useState<Effective>({ mode: "from", month: months.current });
  const savedAt = (ay: string) => valueAt(versions, base, ay);
  const [draft, setDraft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const here = savedAt(eff.month);
  const value = draft ?? here;
  const dirty = value !== here;
  const problem = dirty ? versionChangeProblem(CALC_VERSION_KEY, versions, base, value, eff.month, "from", dil) : null;
  const now = savedAt(months.current);

  async function save() {
    if (!dirty || problem) return;
    setBusy(true);
    const res = await tryAction(() => saveCalcRuleVersion(value, eff.month));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    setDraft(null);
    toast.success(res.data.change ?? m.degisiklikYok, {
      description:
        value >= 3
          ? m.kaydedildi.yasal
          : value >= 2
            ? m.kaydedildi.kurus
            : m.kaydedildi.bugunku,
    });
    router.refresh();
  }

  return (
    <SectionCard
      id="hesap-kurali"
      icon={<Scale />}
      title={m.baslik}
      summary={m.ozet(now)}
      dirty={dirty}
      description={
        <>
          {m.aciklama.yontem /* dil-sabit: sözlük anahtarı */}
          <Terim ad="hesap kuralı sürümü">{m.aciklama.surumTerimi}</Terim>
          {m.aciklama.surum1 /* dil-sabit: sözlük anahtarı */}
          <Terim ad="tek kuruş">{m.aciklama.tekKurusTerimi}</Terim>
          {m.aciklama.surum2 /* dil-sabit: sözlük anahtarı */}
          <Terim ad="yasal bordro">{m.aciklama.yasalBordroTerimi}</Terim>
          {m.aciklama.surum3}
        </>
      }
      actions={
        dirty ? (
          <>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
              {m.vazgec}
            </Button>
            <Button onClick={save} disabled={busy || problem !== null}>
              {busy ? m.kaydediliyor : m.kaydet}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent className="space-y-4">
        <EffectivePicker value={eff} onChange={(e) => setEff({ ...e, mode: "from" })} months={months} idPrefix="hesap-kurali" modes={FROM_ONLY} pastNote={PAST_NOTE} />
        <Field
          label={m.alan}
          htmlFor="s-hesap-surumu"
          hint={m.ipucu(here)}
          error={problem ?? undefined}
        >
          <Select id="s-hesap-surumu" value={String(value)} onChange={(e) => setDraft(Number(e.target.value))} className="max-w-72" aria-invalid={problem ? true : undefined}>
            {Array.from({ length: CALC_VERSION_MAX }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                {m.secenek(v)}
                {m.surumAdi[v] ? ` · ${m.surumAdi[v]}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        {dirty && !problem ? (
          <p className="text-xs text-ink-mute">
            {m.olur(fromMonthAblative(eff.month, dil), value)}{" "}
            {value >= 3
              ? `${LEGAL_PREVIEW} ${here >= 2 ? LEGAL_PREVIEW_REST.fromV2 : LEGAL_PREVIEW_REST.fromV1}`
              : value >= 2
                ? m.onizleme.kurus
                : m.onizleme.bugunku}
          </p>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
