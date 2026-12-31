"use client";

import { ArrowLeftRight, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu } from "@/components/ui/action-error";
import { Button, ButtonLink } from "@/components/ui/button";
import { notunBolumu, type RafNotu } from "@/lib/perakende/bolum-yerlesim";
import { tasimaAdresi } from "@/lib/perakende/depo-bolumu";
import { depoBolumuHatasi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { MAGAZA_BOLUMLER_ARASI_YOLU } from "@/lib/perakende/magaza-ekranlari";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, sonucuKesin, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaDepoBolumuKaydet } from "@/server/actions/magaza-depo-bolumu";

/*
 * Sayımda yazılmış raf notları (docs/MAGAZA-STOK.md › Hızlı ayırma): Bölümsüz duran ürünlerin uygulanmış sayımlarda yazılmış
 * rafları, ürün sayısıyla. Not kendiliğinden bölüme çevrilmez: "Bölüm aç ve yerleştir" bölümü açar ve taşıma ekranını o raf
 * süzülmüş, sayılanlar seçili açar; aynı sayılan bölüm varsa doğrudan ona, "Başka bölüme" hedef seçilmeden. Taşıyan kişidir
 */

/** İlk çizimde yazılan not sayısı */
const ILK_NOTLAR = 8;

export function BolumNotlari({ sube, depo, dil, notlar, bolumler }: { sube: string; depo: number; dil: SubeDili; notlar: readonly RafNotu[]; bolumler: readonly { id: number; ad: string; arsiv: boolean }[] }) {
  const m = depoBolumuMetinleri(dil).notlar;
  const router = useRouter();
  const [hepsi, setHepsi] = useState(false);
  const [acilan, setAcilan] = useState<string | null>(null);
  const [hata, setHata] = useState<{ is: string; metin: string } | null>(null);
  const calisan = useRef(false);
  const adres = (not: string, hedef?: number) => tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { depo, kaynak: null, ...(hedef === undefined ? {} : { hedef }), not });
  const bolumAc = async (n: RafNotu) => {
    if (calisan.current) return;
    calisan.current = true;
    setAcilan(n.yer);
    setHata(yeniDeneme);
    // Yönlendirme (oturum bitti) fırlatılır: düğme o zaman da açılır
    const r = await eylemSonucu(() => magazaDepoBolumuKaydet(sube, depo, { ad: n.ad }), "kayit").finally(() => {
      calisan.current = false;
      setAcilan(null);
    });
    if (r.ok) router.push(adres(n.ad, r.data.id));
    else {
      const metin = depoBolumuHatasi(dil, r.error);
      setHata(denemeHatasi({ is: n.yer, metin }));
      // Bölüm bu arada açılmış olabilir (yanıtı gelmeyen istek): liste onu gösterir. Hiç gitmeyen istekte yenilenmez, sayfa kaybolur
      if (!sonucuKesin(metin)) router.refresh();
    }
  };
  if (!notlar.length) return null;
  return (
    <section className="flex flex-col gap-2" data-raf-notlari={notlar.length}>
      <h2 className="text-base font-semibold text-ink">{m.baslik}</h2>
      <p className="text-sm text-ink-mute">{m.aciklama}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
        {(hepsi ? notlar : notlar.slice(0, ILK_NOTLAR)).map((n) => {
          const bolum = notunBolumu(n.yer, bolumler);
          return (
            <li key={n.yer} className="flex flex-wrap items-center gap-3 px-4 py-3" data-raf-notu={n.ad}>
              <div className="min-w-0 flex-1 basis-32">
                <p className="font-medium text-ink [overflow-wrap:anywhere]">{n.ad}</p>
                <p className="text-xs text-ink-mute tabular-nums">{m.urun(n.urun)}</p>
              </div>
              <div className="flex min-w-0 flex-wrap gap-2">
                {bolum ? (
                  <ButtonLink href={adres(n.ad, bolum.id)} variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" data-nottan-tasi={bolum.id}>
                    <ArrowLeftRight size={16} aria-hidden="true" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{m.bolumeTasi(bolum.ad)}</span>
                  </ButtonLink>
                ) : (
                  <Button type="button" variant="secondary" size="lg" disabled={acilan !== null} onClick={() => void bolumAc(n)} data-nottan-bolum="">
                    {acilan === n.yer ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                    {m.bolumAc}
                  </Button>
                )}
                <ButtonLink href={adres(n.ad)} variant="ghost" size="lg" aria-label={`${n.ad}: ${m.baskaYere}`} data-nottan-baska="">
                  {m.baskaYere}
                </ButtonLink>
              </div>
              {hata?.is === n.yer && !bolum ? (
                <p role="alert" className="w-full text-sm text-bad">
                  <KodluSatir metin={hata.metin} />
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {!hepsi && notlar.length > ILK_NOTLAR ? (
        <div>
          <Button type="button" variant="secondary" size="lg" onClick={() => setHepsi(true)} data-notlarin-hepsi="">
            {m.hepsi(notlar.length)}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
