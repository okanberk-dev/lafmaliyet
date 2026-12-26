"use client";

import { Percent } from "lucide-react";
import { useOptimistic } from "react";
import { toast } from "sonner";

import { useDil } from "@/components/dil/dil-saglayici";
import { useActionTransition } from "@/components/ui/action-error";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/notice";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { kasaNotu, kdvAdi, kdvKoduGosterimi, kdvSecenekAdi, type KdvGorunumu } from "@/lib/perakende/vergi";
import { magazaKdvKaydet } from "@/server/actions/magaza-urun";

/**
 * Şube ayarları › Mağazanın KDV'si (şube ayarı `magaza.kdv`; sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1):
 * YALNIZ mağaza şubesinde çizilir (sayfa iş türüne bakar; kafede kart da okuma da yok). Ürünler ekranındaki seçimle aynı
 * eylem (magazaKdvKaydet: mağaza kapısı, şube kilidi, işlem geçmişi ve kasanın menü işareti tek işlemde). Seçim hemen
 * kaydedilir. Türkiye'de seçilmemişken kendi oranı olmayan ürünler kasaya gitmez; önerilen oran ilk sırada. Seçim kasanın
 * kendi varsayılanından (Türkiye %10, Kenya B) farklıysa kasada açılan ürünün notu (vergi.ts `kasaNotu`). Sayfa yalnız
 * yöneticinin; müdür aynı seçimi Ürünler ekranında yapar
 */
export function MagazaKdvCard({ branchId, branchName, vergi }: { branchId: string; branchName: string; vergi: KdvGorunumu }) {
  const dil = useDil();
  const m = urunMetinleri(dil).kdv;
  const [pending, start] = useActionTransition();
  // Kayıt sürerken seçim seçilen oranı gösterir (eskisine dönüp sonra yeniye atlamaz); hata olursa kayıtlı değere döner
  const [secili, setSecili] = useOptimistic(vergi.secili ?? "");
  const secimsiz = vergi.ulkeVarsayilani ? m.ulkeninki(vergi.ulkeVarsayilani) : m.secilmedi;
  const kasa = kasaNotu(vergi);
  const goster = (k: string) => kdvKoduGosterimi(k, vergi.kodlu, dil);

  function change(value: string) {
    const kod = value || null;
    start(async () => {
      setSecili(value);
      const res = await magazaKdvKaydet(branchId, kod);
      if (!res.ok) return void toast.error(res.metin);
      toast.success(`${branchName}: ${kod ? m.kaydedildi(kdvAdi(vergi, kod)) : m.kaldirildi(vergi.ulkeVarsayilani)}`);
    });
  }

  return (
    <Card id="magaza-kdv" className="scroll-mt-20">
      <CardHeader icon={<Percent />} title={m.baslik} description={m.aciklama} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <Field label={m.subeAlani(branchName)} htmlFor="magaza-kdv-ayar">
          <Select id="magaza-kdv-ayar" value={secili} disabled={pending} onChange={(e) => change(e.target.value)} className="max-w-xs">
            <option value="">{secimsiz}</option>
            {vergi.oranlar.map((o) => (
              <option key={o.kod} value={o.kod}>
                {kdvSecenekAdi(vergi, o.kod, m.oneri)}
              </option>
            ))}
          </Select>
        </Field>
        {vergi.gecersiz ? <Notice tone="warn" size="sm" title={m.gecersizUyari(vergi.gecersiz)} /> : null}
        {vergi.varsayilan === null ? <Notice tone="warn" size="sm" title={m.secilmediUyari(0, kdvAdi(vergi, vergi.oneri))} /> : null}
        {kasa ? <p className="text-xs text-ink-mute">{m.kasadaAcilan(goster(kasa.kasaVarsayilani), kasa.formdaYok && goster(kasa.formdaYok))}</p> : null}
        {!vergi.kodlu ? <p className="text-xs text-ink-mute">{m.okc}</p> : null}
      </div>
    </Card>
  );
}
