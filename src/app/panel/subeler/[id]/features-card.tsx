"use client";

import { Blocks } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { OzellikAdi, OzellikGrubuBolumu } from "@/components/sube-sihirbazi/ozellik-gruplari";
import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { ToggleRow } from "@/components/ui/toggle-row";
import { BRANCH_FEATURES, type BranchFeature, type BranchFeatureInfo } from "@/lib/branch-features";
import { ozellikBilgisi, ozellikGruplari } from "@/lib/sube-tipi";
import { setBranchFeature } from "@/server/actions/branch-settings";

/**
 * Şube ayarları › Özellikler (şube kapsamı B6; docs/SUBE.md › Şube özellikleri): şubede hangi iş yapılıyor. Kapalı
 * özelliğin menüsü, ekranı ve bildirimi o şube seçiliyken gizlenir ("Bu şubede kullanılmıyor"); şubesine kilitli
 * personele ne ekranı ne bildirimi gider. Karaoke tek şubede açık olabilir: başka şubede açıksa anahtar kapalı ve
 * nerede açık olduğunu söyler. Her dokunuş hemen kaydedilir (tek işlem, işlem geçmişine yazılır).
 */
export function BranchFeaturesCard({
  branchId,
  branchName,
  features,
  heldBy,
  list = BRANCH_FEATURES,
}: {
  branchId: string;
  branchName: string;
  features: readonly BranchFeature[];
  /** Tek şubelik özelliğin açık olduğu öbür şubenin adı (karaoke Marina'da açıksa Tuzla'nın kartında "Marina") */
  heldBy: Partial<Record<BranchFeature, string>>;
  /**
   * Şubenin tipinde geçerli özellikler (featureListFor; KP-43): kafe şubesinde bugünkü liste (BRANCH_FEATURES), perakende
   * şubede tipin kataloğu. Verilmezse bugünkü liste
   */
  list?: readonly BranchFeatureInfo[];
}) {
  const [pending, start] = useActionTransition();
  // Kaydedilene dek anahtar yeni konumunda görünür; ret gelirse eski konumuna döner
  const [on, setOn] = useState<readonly BranchFeature[]>(features);

  function change(feature: BranchFeature, next: boolean) {
    const before = on;
    setOn(next ? [...on, feature] : on.filter((f) => f !== feature));
    start(async () => {
      const res = await setBranchFeature({ branchId, feature, on: next });
      if (!res.ok) {
        setOn(before);
        return void toast.error(res.error);
      }
      setOn(res.data.features);
      const label = list.find((f) => f.id === feature)?.label ?? feature;
      toast.success(next ? `${label} ${branchName} şubesinde açıldı` : `${label} ${branchName} şubesinde kapatıldı`);
    });
  }

  // Perakende şubede konu grupları (sihirbazın Özellikler adımıyla aynı; src/lib/sube-tipi.ts OZELLIK_GRUPLARI); kafe
  // şubesinde grup yok (null): bugünkü düz liste aynen
  const gruplar = ozellikGruplari(list);
  const satir = (f: BranchFeatureInfo) => {
    const checked = on.includes(f.id);
    const holder = f.single && !checked ? heldBy[f.id] : undefined;
    return (
      <ToggleRow
        key={f.id}
        title={gruplar ? <OzellikAdi ad={f.label} calisiyor={ozellikBilgisi(f.id)?.durum !== "sirada"} /> : f.label}
        description={holder ? `${holder} şubesinde açık; yalnız bir şubede olabilir. Önce oradan kapatın.` : f.description}
        label={`${branchName}: ${f.label}`}
        checked={checked}
        disabled={pending || Boolean(holder)}
        onChange={(v) => change(f.id, v)}
      />
    );
  };

  return (
    <Card id="ozellikler" className="scroll-mt-20">
      <CardHeader icon={<Blocks />} title="Özellikler" description="Şubede kullanılan işler. Kapalı olanın menüsü, ekranı ve bildirimi bu şube seçiliyken görünmez." />
      {gruplar ? (
        <div className="space-y-5 px-5 pb-5">
          <p className="text-[13px] leading-5 text-ink-mute">&ldquo;Bugün çalışıyor&rdquo; yazmayanların seçimi saklanır; özellik kasaya eklenince bu şubede kendiliğinden açılır.</p>
          {gruplar.map(({ grup, ozellikler }) => (
            <OzellikGrubuBolumu key={grup.id} grup={grup} idOnEki="ozellik-grup" acik={ozellikler.filter((f) => on.includes(f.id)).length} listClassName="space-y-2">
              {ozellikler.map(satir)}
            </OzellikGrubuBolumu>
          ))}
        </div>
      ) : (
        <div className="space-y-2 px-5 pb-5">{list.map(satir)}</div>
      )}
    </Card>
  );
}
