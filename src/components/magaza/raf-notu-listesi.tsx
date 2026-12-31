"use client";

import { Loader2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { RAF_EN_COK } from "@/lib/perakende/raf-yeri";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaRafNotlari, magazaRafNotlariniTasi } from "@/server/actions/magaza-urun";
import type { NotluUrun, TasinacakNot } from "@/server/perakende/raf-notlari";

import { useHataMetni } from "./hata-metni";
import { genelMetin, Uyari } from "./sayim-bitir";

/*
 * Raf notlarının toplu işi (docs/MAGAZA-STOK.md › Raf notları; yalnız yetkili): uygulanmış transferde notları malla birlikte taşımak.
 * Liste düğmeye basınca okunur; ürün, nitelik ve raf adları vardır, miktar yoktur. Kural sunucuda (src/server/perakende/raf-notlari.ts).
 * Sayımda yanlış raf notunu değiştiren pencere (sayim-raf-notu.tsx) aynı listeyi kullanır.
 */

/** İlk çizimdeki ve her "daha göster"deki satır */
const SATIR_ADIMI = 100;

/** İşaretlenen ürünler: ad, nitelik, raflar ve varsa neden işaretsiz geldiği */
export function RafNotuListesi<T extends NotluUrun>({ urunler, secili, onSecim, dil, not }: { urunler: readonly T[]; secili: ReadonlySet<number>; onSecim: (s: ReadonlySet<number>) => void; dil: SubeDili; not?: (x: T) => ReactNode }) {
  const m = urunMetinleri(dil);
  const [sinir, setSinir] = useState(SATIR_ADIMI);
  const hepsi = urunler.length > 0 && urunler.every((x) => secili.has(x.urunId));
  const degistir = (id: number) => {
    const s = new Set(secili);
    if (!s.delete(id)) s.add(id);
    onSecim(s);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label className="-ml-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-sm text-ink-soft hover:bg-sunken">
          <input type="checkbox" className="size-5 cursor-pointer accent-accent" checked={hepsi} onChange={() => onSecim(hepsi ? new Set() : new Set(urunler.map((x) => x.urunId)))} data-hepsini-sec="" />
          {m.rafListesi.tumu}
        </label>
        <span className="text-sm text-ink-mute tabular-nums" data-secili={secili.size}>
          {m.seciliSayisi(secili.size)}
        </span>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-card ring-1 ring-line" data-raf-notlari={urunler.length}>
        {urunler.slice(0, sinir).map((x) => (
          <li key={x.urunId}>
            <label className="flex min-h-12 cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-sunken">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 cursor-pointer accent-accent" checked={secili.has(x.urunId)} onChange={() => degistir(x.urunId)} data-raf-notu={x.urunId} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium break-words text-ink">{x.ad}</span>
                {x.nitelik ? <span className="text-xs break-words text-ink-mute">{x.nitelik}</span> : null}
                <span className="text-sm text-ink-soft [overflow-wrap:anywhere]">{x.raflar.join(", ")}</span>
                {not?.(x)}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {urunler.length > sinir ? (
        <Button variant="outline" size="lg" onClick={() => setSinir((n) => n + SATIR_ADIMI)} data-daha-goster="">
          {m.rafListesi.dahaFazla(Math.min(SATIR_ADIMI, urunler.length - sinir))}
        </Button>
      ) : null}
    </div>
  );
}

/** Uygulanmış transferde "Raf notlarını da taşı (N ürün)". Çıktığı yerde stoğu kalan ürün işaretsiz gelir */
export function RafNotlariniTasi({ belgeId, n, dil }: { belgeId: number; n: number; dil: SubeDili }) {
  const fm = fisMetinleri(dil);
  const m = fm.rafNotlari;
  const um = urunMetinleri(dil);
  const router = useRouter();
  const hataMetni = useHataMetni();
  const [acik, setAcik] = useState(false);
  const [liste, setListe] = useState<TasinacakNot[] | null>(null);
  const [secili, setSecili] = useState<ReadonlySet<number>>(new Set());
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();

  const ac = () => {
    setAcik(true);
    setListe(null);
    setHata(null);
    setBilgi(null);
    basla(async () => {
      try {
        const r = await magazaRafNotlari(belgeId);
        if (!r.ok) return setHata(hataMetni(r.metin, dil));
        setListe(r.urunler);
        setSecili(new Set(r.urunler.filter((x) => !x.kaynaktaStok).map((x) => x.urunId)));
      } catch {
        setHata(genelMetin(dil));
      }
    });
  };
  const tasi = () => {
    setHata(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => magazaRafNotlariniTasi(belgeId, [...secili]), "kayit");
      if (!r.ok) return setHata(denemeHatasi(hataMetni("metin" in r ? r.metin : r.error, dil)));
      // Yanıtı gelmemiş ilk denemede ya da başkasınca taşındıysa sunucu yeniden yazmaz: sonuç yine taşınmış nottur
      setBilgi(m.tasindi(r.urun || secili.size));
      setAcik(false);
      router.refresh();
    });
  };

  return (
    <>
      {n > 0 ? (
        <div>
          <Button variant="secondary" size="lg" className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal" onClick={ac} data-raf-notlarini-tasi={n}>
            <MapPin size={16} aria-hidden="true" />
            {m.dugme(n)}
          </Button>
        </div>
      ) : null}
      {bilgi ? (
        <p role="status" className="text-sm text-ink" data-raf-notu-bilgisi="">
          {bilgi}
        </p>
      ) : null}
      {acik ? (
        <Dialog
          open
          onClose={() => !bekliyor && setAcik(false)}
          title={m.baslik}
          description={m.ipucu}
          footer={
            <>
              <Button variant="neutral" size="lg" onClick={() => setAcik(false)} disabled={bekliyor}>
                {fm.vazgec}
              </Button>
              <Button size="lg" onClick={tasi} disabled={bekliyor || !liste || secili.size === 0} data-raf-notu-onay="">
                {m.tasi}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3 pb-2" lang={dil}>
            {hata ? (
              <Uyari ton="bad" alert>
                <span data-raf-notu-hatasi="">
                  <KodluSatir metin={hata} />
                </span>
              </Uyari>
            ) : null}
            {liste ? (
              <RafNotuListesi
                urunler={liste}
                secili={secili}
                onSecim={(s) => (setSecili(s), setHata(null))}
                dil={dil}
                not={(x) => (
                  <>
                    {x.kaynaktaStok ? <span className="text-xs text-warn">{m.kaynaktaStok}</span> : null}
                    {x.fazla ? <span className="text-xs text-ink-mute">{um.rafListesi.fazla(RAF_EN_COK)}</span> : null}
                  </>
                )}
              />
            ) : hata ? null : (
              <p className="flex items-center gap-2 text-sm text-ink-mute" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                {um.rafListesi.okunuyor}
              </p>
            )}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
