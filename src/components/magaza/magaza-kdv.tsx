"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Field, Select } from "@/components/ui/form";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { kasaNotu, kdvAdi, kdvKoduGosterimi, kdvSecenekAdi, type KdvGorunumu } from "@/lib/perakende/vergi";
import type { SubeDili } from "@/lib/sube-tipi";
import { magazaKdvKaydet } from "@/server/actions/magaza-urun";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";

/*
 * Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1): Ürünler ekranında yönetici ve o
 * mağazanın müdürü varsayılan oranı ülkenin tablosundan seçer (seçim hemen kaydedilir; kasa ürünleri yeni oranla yeniden
 * çeker). Türkiye'de seçilmemişken kendi oranı olmayan ürünler kasaya gitmez: kutu bunu sayıyla söyler, önerilen oran (%20
 * genel oran) ilk sırada. Kenya'da seçilmemişse kasanın varsayılanı (B) geçer. Seçim kasanın kendi varsayılanından (Türkiye
 * %10, Kenya B) farklıysa kasada doğrudan açılan ürünün yine onunla başladığı, Türkiye'de %1 seçilince kasanın formunda %1
 * olmadığı söylenir (vergi.ts `kasaNotu`). Türkiye'de yazarkasanın departman notu. Metinler şubenin dilinde; Şube
 * ayarları'nda aynı seçim (src/app/panel/subeler/[id]/magaza-kdv-card.tsx)
 */

export type MagazaKdvGorunumu = KdvGorunumu & { gitmeyen: number };

export function MagazaKdv({ subeId, dil, vergi }: { subeId: string; dil: SubeDili; vergi: MagazaKdvGorunumu }) {
  const hataMetni = useHataMetni();
  const m = urunMetinleri(dil).kdv;
  const router = useRouter();
  const [bekliyor, basla] = useActionTransition();
  const [hata, setHata] = useState<string | null>(null);
  const [durum, setDurum] = useState<string | null>(null);
  // Kayıt sürerken kutu seçilen oranı gösterir (telefon ağında eskisine dönüp sonra yeniye atlamaz); hata olursa geçiş
  // bitince kayıtlı değere döner
  const [secili, setSecili] = useOptimistic(vergi.secili ?? "");
  const secimsiz = vergi.ulkeVarsayilani ? m.ulkeninki(vergi.ulkeVarsayilani) : m.secilmedi;
  const kasa = kasaNotu(vergi);
  const goster = (k: string) => kdvKoduGosterimi(k, vergi.kodlu, dil);

  function degistir(deger: string) {
    const kod = deger || null;
    setHata(null);
    setDurum(null);
    basla(async () => {
      setSecili(deger);
      const r = await magazaKdvKaydet(subeId, kod);
      if (!r.ok) return void setHata(hataMetni(r.metin, dil));
      setDurum(kod ? m.kaydedildi(kdvAdi(vergi, kod)) : m.kaldirildi(vergi.ulkeVarsayilani));
      router.refresh();
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line" aria-labelledby="magaza-kdv-baslik" data-magaza-kdv={vergi.secili ?? ""}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="magaza-kdv-baslik" className="text-sm font-semibold text-ink">
            {m.baslik}
          </h2>
          <p className="text-xs text-ink-mute">{m.aciklama}</p>
        </div>
        <Field label={m.secim} htmlFor="magaza-kdv-secim" className="sm:w-72 sm:shrink-0">
          <Select id="magaza-kdv-secim" value={secili} disabled={bekliyor} onChange={(e) => degistir(e.target.value)} data-magaza-kdv-secim="">
            <option value="">{secimsiz}</option>
            {vergi.oranlar.map((o) => (
              <option key={o.kod} value={o.kod}>
                {kdvSecenekAdi(vergi, o.kod, m.oneri)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {bekliyor ? (
        <p className="flex items-center gap-2 text-sm text-ink-mute" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          {m.kaydediliyor}
        </p>
      ) : durum ? (
        <p className="text-sm text-good" role="status" data-magaza-kdv-kaydedildi="">
          {durum}
        </p>
      ) : null}
      {hata ? (
        <Uyari ton="bad" alert>
          {hata}
        </Uyari>
      ) : null}
      {vergi.gecersiz ? <Uyari ton="warn">{m.gecersizUyari(vergi.gecersiz)}</Uyari> : null}
      {vergi.varsayilan === null ? (
        <Uyari ton="warn">
          <span data-kdv-secilmedi={vergi.gitmeyen}>{m.secilmediUyari(vergi.gitmeyen, kdvAdi(vergi, vergi.oneri))}</span>
        </Uyari>
      ) : null}
      {kasa ? <p className="text-xs text-ink-mute">{m.kasadaAcilan(goster(kasa.kasaVarsayilani), kasa.formdaYok && goster(kasa.formdaYok))}</p> : null}
      {!vergi.kodlu ? <p className="text-xs text-ink-mute">{m.okc}</p> : null}
    </section>
  );
}
