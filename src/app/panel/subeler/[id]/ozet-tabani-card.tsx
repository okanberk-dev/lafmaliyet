"use client";

import { Funnel } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, NumberInput } from "@/components/ui/form";
import { ozetTabaniGirdisi, type OzetTabaniSetting } from "@/lib/branch-settings/groups";
import { saveOzetTabani } from "@/server/actions/branch-settings";

const metin = (v: number | null) => (v === null ? "" : String(v));

/**
 * Şube ayarları › Haftalık özetin tabanı (şube ayarı ozet.taban; PN09-taban, docs/HAFTALIK-OZET.md › Başka para birimli
 * şube): yalnız para birimi Türk lirası olmayan şubede çizilir (sayfa ozetTabaniKartiAcik'a bakar; Türk lirası özeti
 * işletme genelidir, tabanı bugünkü sayılar). Şubenin ayrı haftalık özetine bundan az tutarlı madde girmez. Tutar şubenin
 * parasıyla yazılır, çevrilmez; alanın yanında şubenin para birimi (`birim`, şubenin profilinden). Boş alan bugünkü sayıya
 * döner (`varsayilan`: 100 ve 500). Stok farkı alanı yalnız stok kaynağı o şubenin özetinde açıkken (`stokAcik`; bugün
 * kapalı, kayıtlı değer saklanır)
 */
export function OzetTabaniCard({
  branchId,
  branchName,
  birim,
  value,
  varsayilan,
  stokAcik,
}: {
  branchId: string;
  branchName: string;
  birim: string;
  value: OzetTabaniSetting;
  varsayilan: { madde: number; stok: number };
  stokAcik: boolean;
}) {
  const [madde, setMadde] = useState(metin(value.madde));
  const [stok, setStok] = useState(metin(value.stok));
  const [pending, start] = useActionTransition();
  // Kayıtlı değer değişince (kayıttan sonra) form ona döner
  const savedKey = `${value.madde}:${value.stok}`;
  const [seen, setSeen] = useState(savedKey);
  if (seen !== savedKey) {
    setSeen(savedKey);
    setMadde(metin(value.madde));
    setStok(metin(value.stok));
  }
  const m = ozetTabaniGirdisi(madde);
  const st = ozetTabaniGirdisi(stok);
  const maddeHata = "error" in m ? m.error : null;
  const stokHata = stokAcik && "error" in st ? st.error : null;
  const dirty = ("value" in m && m.value !== value.madde) || (stokAcik && "value" in st && st.value !== value.stok);

  function save() {
    if (!("value" in m) || (stokAcik && !("value" in st))) return;
    const yeniMadde = m.value;
    const yeniStok = stokAcik && "value" in st ? st.value : undefined;
    start(async () => {
      const res = await saveOzetTabani({ branchId, madde: yeniMadde, ...(yeniStok !== undefined ? { stok: yeniStok } : {}) });
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.changed ? `${branchName}: haftalık özetin tabanı kaydedildi` : "Değişiklik yok");
    });
  }

  return (
    <Card id="ozet-tabani" className="scroll-mt-20">
      <CardHeader
        icon={<Funnel />}
        title="Haftalık özetin tabanı"
        description={`Pazartesi giden ${branchName} özetine bu tutardan az olan madde girmez (ör. küçük bir kasa eksiği). Tutar şubenin parasıyla yazılır, çevrilmez.`}
      />
      <div className="space-y-3 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="En küçük tutar" htmlFor="ozet-taban-madde" hint={`Boş bırakırsanız ${varsayilan.madde} ${birim}`} error={maddeHata ?? undefined}>
            <div className="flex items-center gap-2">
              <NumberInput
                id="ozet-taban-madde"
                inputMode="numeric"
                value={madde}
                placeholder={String(varsayilan.madde)}
                onChange={(e) => setMadde(e.target.value)}
                aria-invalid={maddeHata ? true : undefined}
                aria-describedby="ozet-taban-birim"
                className="pointer-coarse:h-12"
              />
              <span id="ozet-taban-birim" className="shrink-0 text-sm font-medium text-ink-soft">
                {birim}
              </span>
            </div>
          </Field>
          {stokAcik ? (
            <Field label="Stok farkında en küçük tutar" htmlFor="ozet-taban-stok" hint={`Boş bırakırsanız ${varsayilan.stok} ${birim}`} error={stokHata ?? undefined}>
              <div className="flex items-center gap-2">
                <NumberInput
                  id="ozet-taban-stok"
                  inputMode="numeric"
                  value={stok}
                  placeholder={String(varsayilan.stok)}
                  onChange={(e) => setStok(e.target.value)}
                  aria-invalid={stokHata ? true : undefined}
                  aria-describedby="ozet-taban-birim"
                  className="pointer-coarse:h-12"
                />
                <span className="shrink-0 text-sm font-medium text-ink-soft" aria-hidden="true">
                  {birim}
                </span>
              </div>
            </Field>
          ) : null}
        </div>
        <Button onClick={save} disabled={pending || !dirty || Boolean(maddeHata) || Boolean(stokHata)} className="max-sm:w-full">
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </Card>
  );
}
