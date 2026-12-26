"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fieldControl, Select } from "@/components/ui/form";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { RAF_EN_COK } from "@/lib/perakende/raf-yeri";
import { BOLUM_EN_COK } from "@/lib/perakende/stok-belgesi";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { cn } from "@/lib/utils";
import { magazaUrunYeriKaydet } from "@/server/actions/magaza-urun";
import type { UrunKarti } from "@/server/perakende/urun-bul";

import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";
import type { Bicim } from "./urun-parcalari";

/*
 * Ürünün yeri penceresi (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer): bir ürünün bir yerdeki rafları, raf başına bir kutu, hepsi
 * dolu gelir. Kaydedilen liste yerin tamamıdır; boş kutu düşer, hepsi boşsa yer gösterilmez. Kutuda Enter kaydetmez: okuyucunun
 * son eki yanlış rafı kaydetmesin.
 */

export interface YerPenceresi {
  urunId: number;
  ad: string;
  /** Tek yer: o yer düzeltilir; birden çoksa yeri kişi seçer (ilki seçili) */
  yerler: readonly { depoId: number | null; depoAdi: string | null }[];
  raflar: readonly string[];
  /** Mağazanın deposu var: Mağaza'nın adı da yazılır */
  depolu: boolean;
}

export function UrunYeriPenceresi({ subeId, b, p, onKapat, onKaydedildi }: { subeId: string; b: Bicim; p: YerPenceresi; onKapat: () => void; onKaydedildi: (kart: UrunKarti) => void }) {
  const um = urunMetinleri(b.dil);
  const m = um.yer;
  const magaza = icDepoMetinleri(b.dil).yer.magaza;
  const hataMetni = useHataMetni();
  const [bekliyor, basla] = useActionTransition();
  const [hata, setHata] = useState<string | null>(null);
  const [depoId, setDepoId] = useState(p.yerler[0]?.depoId ?? null);
  const [raflar, setRaflar] = useState<string[]>(() => (p.raflar.length ? [...p.raflar] : [""]));
  const kutular = useRef<HTMLDivElement>(null);
  /** "Raf ekle"den sonra odak yeni kutuya */
  const eklendi = useRef(false);

  useEffect(() => {
    if (!eklendi.current) return;
    eklendi.current = false;
    kutular.current?.querySelector<HTMLInputElement>("input:last-of-type")?.focus();
  }, [raflar.length]);

  const kapat = () => {
    if (!bekliyor) onKapat();
  };
  const kaydet = () => {
    setHata(null);
    basla(async () => {
      const r = await magazaUrunYeriKaydet(subeId, { urunId: p.urunId, depoId, raflar });
      if (r.ok) onKaydedildi(r.kart);
      else setHata(hataMetni(r.metin, b.dil));
    });
  };

  const yerAdi = (y: { depoId: number | null; depoAdi: string | null }) => y.depoAdi ?? magaza;
  return (
    <Dialog
      open
      onClose={kapat}
      title={m.baslik}
      description={p.ad}
      size="sm"
      footer={
        <>
          <Button variant="neutral" size="lg" onClick={kapat} disabled={bekliyor}>
            {um.vazgec}
          </Button>
          <Button size="lg" onClick={kaydet} disabled={bekliyor} data-yer-kaydet="">
            {um.kaydet}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2" lang={b.dil} data-yer-penceresi={p.urunId}>
        {p.yerler.length > 1 ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="urun-yeri-depo" className="text-[13px] font-medium text-ink-soft">
              {m.depo}
            </label>
            <Select id="urun-yeri-depo" className="h-11" value={depoId ?? ""} onChange={(e) => setDepoId(e.target.value === "" ? null : Number(e.target.value))} data-yer-secici="">
              {p.yerler.map((y) => (
                <option key={y.depoId ?? "magaza"} value={y.depoId ?? ""}>
                  {yerAdi(y)}
                </option>
              ))}
            </Select>
          </div>
        ) : p.depolu ? (
          <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]" data-yer-adi="">
            {p.yerler[0] ? yerAdi(p.yerler[0]) : magaza}
          </p>
        ) : null}
        <div className="flex flex-col gap-2" role="group" aria-labelledby="urun-yeri-raf" aria-describedby="urun-yeri-ipucu" ref={kutular}>
          <span id="urun-yeri-raf" className="text-[13px] font-medium text-ink-soft">
            {m.raf}
          </span>
          {raflar.map((raf, i) => (
            <input
              key={i}
              value={raf}
              onChange={(e) => setRaflar((l) => l.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
              maxLength={BOLUM_EN_COK}
              autoComplete="off"
              enterKeyHint="done"
              aria-label={raflar.length > 1 ? `${m.raf} (${i + 1}/${raflar.length})` : m.raf}
              className={cn(fieldControl, "h-12 w-full")}
              data-yer-raf={i}
            />
          ))}
          <div>
            <Button
              variant="outline"
              size="lg"
              disabled={bekliyor || raflar.length >= RAF_EN_COK}
              onClick={() => {
                eklendi.current = true;
                setRaflar((l) => [...l, ""]);
              }}
              data-yer-raf-ekle=""
            >
              <Plus size={16} aria-hidden="true" />
              {m.ekle}
            </Button>
          </div>
          <p id="urun-yeri-ipucu" className="text-xs text-ink-mute">
            {m.ipucu}
          </p>
        </div>
        {hata ? (
          <Uyari ton="bad" alert>
            <span data-yer-hatasi="">{hata}</span>
          </Uyari>
        ) : null}
      </div>
    </Dialog>
  );
}
