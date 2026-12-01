"use client";

import { Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { CALC_VERSION_KEY, CALC_VERSION_MAX, fromMonthAblative, valueAt, versionChangeProblem, type SettingVersion } from "@/lib/month-settings";
import { saveCalcRuleVersion } from "@/server/actions/settings";

import { EffectivePicker, type Effective, type EffectiveMonths } from "./effective-picker";
import { SectionCard } from "./section-card";

/** Yalnız "şu aydan itibaren" girilir: "yalnız bu ay" bu ayarda yoktur (sürüm geriye dönmez) */
const FROM_ONLY = ["from"] as const;
/** Geçmiş açık ay seçilince seçicinin "rakam yeniden hesaplanır" demesi yanlış olur: bu sürümde hiçbir rakam değişmez */
const PAST_NOTE = "Geçmiş açık aylar dahil: şimdilik hiçbir rakam değişmez.";

/**
 * Ayarlar › Hesap kuralı sürümü (EX1 PR 8; yalnız yönetici: Ayarlar sayfası requireAdmin ister): rakam değiştiren
 * hesap kurallarının ay ay hangi sürümle çalışacağı. Sürüm 1 bugünkü kurallardır (taban); 2 ve 3 ileride rakam değiştiren
 * kurallar içindir. Bu sürümde hiçbir kural değere bakmaz: sürümü değiştirmek hiçbir rakamı değiştirmez. Değişiklik
 * Ay bazlı değişiklikler'de listelenir ve oradan kaldırılır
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
  const router = useRouter();
  const [eff, setEff] = useState<Effective>({ mode: "from", month: months.current });
  const savedAt = (m: string) => valueAt(versions, base, m);
  const [draft, setDraft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const here = savedAt(eff.month);
  const value = draft ?? here;
  const dirty = value !== here;
  const problem = dirty ? versionChangeProblem(CALC_VERSION_KEY, versions, base, value, eff.month, "from") : null;
  const now = savedAt(months.current);

  async function save() {
    if (!dirty || problem) return;
    setBusy(true);
    const res = await tryAction(() => saveCalcRuleVersion(value, eff.month));
    setBusy(false);
    if (!res) return;
    if (!res.ok) return void toast.error(res.error);
    setDraft(null);
    toast.success(res.data.change ?? "Değişiklik yok", { description: "Hiçbir hesap kuralı henüz sürüme bakmıyor: rakamlar değişmedi." });
    router.refresh();
  }

  return (
    <SectionCard
      id="hesap-kurali"
      icon={<Scale />}
      title="Hesap kuralı sürümü"
      summary={`Bu ay: sürüm ${now}`}
      dirty={dirty}
      description="Rakam değiştiren hesap kuralları ay ay bir sürümle açılır. Sürüm 1 bugünkü kurallardır ve bütün aylar bu sürümdedir; kapanmış aylar 1'de kalır. Şimdilik hiçbir hesap kuralı bu sürüme bakmıyor: sürümü değiştirmek hiçbir rakamı değiştirmez. 2 ve 3'ü yalnız yeni bir kural duyurulduğunda ve ne zaman girileceği söylendiğinde girin."
      actions={
        dirty ? (
          <>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
              Vazgeç
            </Button>
            <Button onClick={save} disabled={busy || problem !== null}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        ) : null
      }
    >
      <CardContent className="space-y-4">
        <EffectivePicker value={eff} onChange={(e) => setEff({ ...e, mode: "from" })} months={months} idPrefix="hesap-kurali" modes={FROM_ONLY} pastNote={PAST_NOTE} />
        <Field
          label="Sürüm"
          htmlFor="s-hesap-surumu"
          hint={`Seçilen ayda geçerli: sürüm ${here}. Yalnız "şu aydan itibaren" girilir ve sürüm geriye dönmez; kapalı aya girilemez. Yanlış girilen sürüm Ay bazlı değişiklikler'den kaldırılır.`}
          error={problem ?? undefined}
        >
          <Select id="s-hesap-surumu" value={String(value)} onChange={(e) => setDraft(Number(e.target.value))} className="max-w-40" aria-invalid={problem ? true : undefined}>
            {Array.from({ length: CALC_VERSION_MAX }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                Sürüm {v}
              </option>
            ))}
          </Select>
        </Field>
        {dirty && !problem ? (
          <p className="text-xs text-ink-mute">
            {fromMonthAblative(eff.month)} itibaren sürüm {value} olur, sonraki kayıtlı değişikliğe kadar. Şimdilik hiçbir rakam değişmez.
          </p>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
