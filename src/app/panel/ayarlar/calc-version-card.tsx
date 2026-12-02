"use client";

import { Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { tryAction } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { Terim } from "@/components/ui/terim";
import { CALC_VERSION_KEY, CALC_VERSION_MAX, fromMonthAblative, valueAt, versionChangeProblem, type SettingVersion } from "@/lib/month-settings";
import { saveCalcRuleVersion } from "@/server/actions/settings";

import { EffectivePicker, type Effective, type EffectiveMonths } from "./effective-picker";
import { SectionCard } from "./section-card";

/** Yalnız "şu aydan itibaren" girilir: "yalnız bu ay" bu ayarda yoktur (sürüm geriye dönmez) */
const FROM_ONLY = ["from"] as const;
/** Sürüm seçicisinde numaranın yanındaki kısa ad (sürümün ne değiştirdiği; numara tek başına anlaşılmıyordu) */
const SURUM_ADI: Record<number, string> = { 1: "bugünkü hesap", 2: "tek kuruş", 3: "tek kuruş ve yasal bordro" };

/** Geçmiş açık ay seçilince seçicinin genel "rakam yeniden hesaplanır" metni yerine: değişen yalnız sürüm 2 ve üstüdür */
const PAST_NOTE = "Geçmiş açık aylar dahil: sürüm 2 ve üstünde bu aylardaki tutarlar kuruş düzeyinde yeniden hesaplanır, sürüm 3'te personel gideri de yasal bordroyla; sürüm 1 bugünkü hesaptır.";

/**
 * Sürüm 3 seçilince önizleme: değişen yalnız kuruş değil, personel gideri yasal bordroya göre (asgari ücrette SGK oranı farkı
 * kişi başı aylık ~1.300 ₺, net 35.000'de Aralık'ta ~9.400 ₺; ex1-plan.md §3 PR 10)
 */
const LEGAL_PREVIEW =
  "Açık aylarda personel gideri yasal bordroya göre değişir: kişi başı aylık yüzlerce lira, asgari ücretin üstündeki maaşlarda daha fazla olabilir ve fark yıl içinde büyür.";
/** Sürüm 3 önizlemesinin sonu: sürüm 3 = sürüm 2 + yasal bordro; seçilen ay sürüm 2'deyse öteki tutarlar değişmez */
const LEGAL_PREVIEW_REST = {
  fromV1: "Öteki tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez.",
  fromV2: "Öteki tutarlar değişmez; kapanmış aylar değişmez.",
} as const;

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
    toast.success(res.data.change ?? "Değişiklik yok", {
      description:
        value >= 3
          ? "Seçilen aydan itibaren personel gideri yasal bordrodan hesaplanır ve Gelir-gider tutarları kuruşa yuvarlanır; açık aylarda rakamlar değişti."
          : value >= 2
            ? "Seçilen aydan itibaren Gelir-gider tutarları kuruşa yuvarlanır; açık aylarda rakamlar kuruş düzeyinde değişti."
            : "Sürüm 1: bugünkü hesap, rakamlar bugünkü hâline döndü.",
    });
    router.refresh();
  }

  return (
    <SectionCard
      id="hesap-kurali"
      icon={<Scale />}
      title="Hesap kuralı sürümü"
      summary={`Bu ay: sürüm ${now}`}
      dirty={dirty}
      description={
        <>
          {"Rakamlar ay ay bir hesap yöntemiyle hesaplanır; yöntemin numarası "}
          <Terim ad="hesap kuralı sürümü">hesap kuralı sürümüdür</Terim>
          {". Sürüm 1 bugünkü kurallardır ve bütün aylar bu sürümdedir; kapanmış aylar 1'de kalır. Sürüm 2 "}
          <Terim ad="tek kuruş">tek kuruş politikasıdır</Terim>
          {": Gelir-gider'de her tutar kuruşa yuvarlanır, satırların toplamı ile toplam her zaman tutar, kartsız ayda Satışlar komisyonu Gelir-gider'e eşit olur; ay kârı birkaç kuruş değişir (kartsız ayda, ciro elle yazılıp kartlı oran kasa raporundan geliyorsa komisyon birkaç on kuruş oynayabilir). Muhasebe paketi ve çalışma kitabı da Gelir-gider'in bu yuvarlanmış tutarlarını kullanır. Yeni bir sürümü yalnız size duyurulduğunda ve ne zaman girileceği söylendiğinde girin. Sürüm 3, sürüm 2'nin kurallarına ek olarak personel giderini "}
          <Terim ad="yasal bordro">yasal bordrodan</Terim>
          {" hesaplar: tam zamanlı kişinin brütü ve işveren payı; gelir vergisi (yıl içinde biriken matrahla ve asgari ücret istisnasıyla), damga vergisi ve yılın SGK oranlarıyla bulunur, Maaşlar'daki SGK oranları o aylarda kullanılmaz. Asgari ücretin üstündeki maaşlarda personel gideri yükselir, fark yıl içinde büyür. Sürüm 3 yalnız seçilen aydan itibaren geçer; kapanmış aylar değişmez."}
        </>
      }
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
          <Select id="s-hesap-surumu" value={String(value)} onChange={(e) => setDraft(Number(e.target.value))} className="max-w-72" aria-invalid={problem ? true : undefined}>
            {Array.from({ length: CALC_VERSION_MAX }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                Sürüm {v}
                {SURUM_ADI[v] ? ` · ${SURUM_ADI[v]}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        {dirty && !problem ? (
          <p className="text-xs text-ink-mute">
            {fromMonthAblative(eff.month)} itibaren sürüm {value} olur, sonraki kayıtlı değişikliğe kadar.{" "}
            {value >= 3
              ? `${LEGAL_PREVIEW} ${here >= 2 ? LEGAL_PREVIEW_REST.fromV2 : LEGAL_PREVIEW_REST.fromV1}`
              : value >= 2
                ? "Açık aylarda tutarlar kuruş düzeyinde değişir; kapanmış aylar değişmez."
                : "Rakamlar bugünkü hesaba döner."}
          </p>
        ) : null}
      </CardContent>
    </SectionCard>
  );
}
