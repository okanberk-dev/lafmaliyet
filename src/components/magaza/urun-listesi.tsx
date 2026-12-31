"use client";

import { ChevronRight, ListChecks, Tag, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { skuGosterimi } from "@/lib/perakende/katalog";
import { urunYolu } from "@/lib/perakende/magaza-ekranlari";
import type { StokGorunumu } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { kdvKoduGosterimi, type KdvGorunumu } from "@/lib/perakende/vergi";
import type { PerakendeUrunu } from "@/server/perakende/katalog";

import { EtiketDugmesi } from "./etiket-penceresi";
import { TopluIslem, type TopluHedef } from "./toplu-islem";
import { DurumRozeti, Fiyat, Nitelikler, StokBilgisi, type Bicim } from "./urun-parcalari";

/*
 * Ürünler listesi (KP-23): sunucunun sayfası (50 ürün) satır satır; her satırda ad, nitelikler, stok kodu, barkod, fiyat (liste
 * fiyatı üstü çizili), vergi kodu, durum rozeti ve son bilinen stok (kör sayımda gizli). Seçim kutuları ve toplu işlem: seçilen
 * ürünler ya da süzgecin tamamı (en çok 5.000); seçili kategori varsa "Bu kategoriye sınıflandırma kodu ata" (yalnız Kenya:
 * sınıflandırma kodu KRA alanıdır, Türkiye'de düğme yok). Alış maliyeti
 * bu bileşene hiç gelmez (sayfa çıkarır). 320 px'te yatay kaydırma yok: satır sarılır, kodlar alt satırda
 */

export type ListeUrunu = Omit<PerakendeUrunu, "alisMaliyeti"> & { stok: StokGorunumu };

export interface UrunListesiProps {
  subeId: string;
  b: Bicim;
  kesir: number;
  urunler: ListeUrunu[];
  toplam: number;
  suzgec: { arama?: string; kategori?: string; durum?: string };
  /** Seçili kategori ve kategorinin (q'suz) ürün sayısı: sınıflandırma kodu düğmesi (yalnız KRA alanı olan ülkede, `vergi.kra`) */
  kategori: { yol: string; sayi: number } | null;
  /** Ülkenin KDV tablosu ve mağazanın oranı (toplu işlem ve satırdaki kod; Türkiye'de "KDV %20") */
  vergi: KdvGorunumu;
  /** Mağazanın varsayılan az kalan eşiği (toplu işlem) */
  azVarsayilan: number;
  /** Şubede "Raf ve ürün etiketi" açık: "Etiket bas" (seçilenler, seçim yoksa süzgecin tamamı) */
  etiket: boolean;
}

export function UrunListesi({ subeId, b, kesir, urunler, toplam, suzgec, kategori, vergi, azVarsayilan, etiket }: UrunListesiProps) {
  const m = urunMetinleri(b.dil);
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [pencere, setPencere] = useState<{ hedef: TopluHedef; tur: "indirim" | "siniflandirma" } | null>(null);
  const sayfadakiler = urunler.map((u) => u.id);
  const hepsiSecili = sayfadakiler.length > 0 && sayfadakiler.every((id) => secili.has(id));

  const degistir = (id: number) =>
    setSecili((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="flex flex-col gap-3" lang={b.dil}>
      <div className="flex flex-wrap items-center gap-2" data-toplu-cubugu="">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-sm text-ink-soft hover:bg-sunken">
          <input
            type="checkbox"
            className="size-5 cursor-pointer accent-accent"
            checked={hepsiSecili}
            onChange={() => setSecili((s) => (hepsiSecili ? new Set([...s].filter((id) => !sayfadakiler.includes(id))) : new Set([...s, ...sayfadakiler])))}
            data-sayfayi-sec=""
          />
          {m.sayfayiSec}
        </label>
        {secili.size > 0 ? (
          <>
            <span className="text-sm font-medium text-ink" data-secili={secili.size}>
              {m.seciliSayisi(secili.size)}
            </span>
            <Button variant="ghost" size="lg" onClick={() => setSecili(new Set())}>
              <X size={16} aria-hidden="true" />
              {m.secimiTemizle}
            </Button>
          </>
        ) : null}
        <div className="ml-auto flex flex-wrap gap-2">
          {etiket && (secili.size > 0 || toplam > 0) ? <EtiketDugmesi subeId={subeId} dil={b.dil} yerel={b.yerel} hedef={secili.size > 0 ? { ids: [...secili] } : { suzgec }} /> : null}
          {secili.size > 0 ? (
            <Button variant="secondary" size="lg" onClick={() => setPencere({ hedef: { tur: "secim", ids: [...secili] }, tur: "indirim" })} data-toplu-ac="secim">
              <ListChecks size={18} aria-hidden="true" />
              {m.topluIslem}
            </Button>
          ) : toplam > 0 ? (
            <Button variant="secondary" size="lg" onClick={() => setPencere({ hedef: { tur: "suzgec", suzgec, toplam }, tur: "indirim" })} data-toplu-ac="suzgec">
              <ListChecks size={18} aria-hidden="true" />
              {m.topluIslem}
            </Button>
          ) : null}
          {kategori && vergi.kra ? (
            <Button
              variant="ghost"
              size="lg"
              className="h-auto max-w-full min-h-11 py-2 text-left whitespace-normal"
              onClick={() => setPencere({ hedef: { tur: "suzgec", suzgec: { kategori: kategori.yol, durum: "acik" }, toplam: kategori.sayi, kategori: kategori.yol }, tur: "siniflandirma" })}
              data-kategori-siniflandirma=""
            >
              <Tag size={16} aria-hidden="true" />
              {m.siniflandirmaAta}
            </Button>
          ) : null}
        </div>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-urun-listesi="">
        {urunler.map((u) => (
          <li key={u.id} className="flex items-start gap-1 pr-2" data-urun-satiri={u.id} data-arsiv={u.arsivlendi ? "1" : "0"}>
            <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center pt-2">
              <input type="checkbox" className="size-5 cursor-pointer accent-accent" checked={secili.has(u.id)} onChange={() => degistir(u.id)} aria-label={m.sec(u.ad)} data-sec={u.id} />
            </label>
            <Link
              href={urunYolu(u.id)}
              className="grid min-h-16 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 pr-1 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none md:grid-cols-[minmax(0,1fr)_8rem_9rem_auto]"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium break-words text-ink">{u.ad}</span>
                  {u.arsivlendi || !u.aktif ? <DurumRozeti aktif={u.aktif} arsivlendi={u.arsivlendi} dil={b.dil} /> : null}
                </span>
                <Nitelikler n={u.nitelikler} />
                <span className="flex flex-wrap gap-x-3 text-xs break-all text-ink-mute">
                  {u.sku ? (
                    <span>
                      {m.skuKisa} {skuGosterimi(u.sku)}
                    </span>
                  ) : null}
                  {u.barkod ? <span>{u.barkod}</span> : null}
                  {u.vergiKodu ? (
                    <span>
                      {vergi.kodlu ? m.sutun.vergi : m.kdv.kisa} {kdvKoduGosterimi(u.vergiKodu, vergi.kodlu, b.dil)}
                    </span>
                  ) : null}
                </span>
                <StokBilgisi stok={u.stok} birim={u.satisBirimi} b={b} kisa className="md:hidden" />
              </span>
              <span className="max-md:hidden">
                <StokBilgisi stok={u.stok} birim={u.satisBirimi} b={b} kisa />
              </span>
              <span className="text-right max-md:hidden">
                <Fiyat fiyat={u.fiyat} liste={u.listeFiyati} b={b} className="justify-end" />
              </span>
              <span className="flex items-center gap-1 text-right">
                <Fiyat fiyat={u.fiyat} liste={u.listeFiyati} b={b} className="flex-col items-end gap-0 md:hidden" />
                <ChevronRight size={18} className="shrink-0 text-ink-mute" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {pencere ? (
        <TopluIslem
          open
          onClose={() => setPencere(null)}
          subeId={subeId}
          dil={b.dil}
          yerel={b.yerel}
          currency={b.currency}
          kesir={kesir}
          hedef={pencere.hedef}
          vergi={vergi}
          azVarsayilan={azVarsayilan}
          ilkTur={pencere.tur}
          etiket={etiket}
          onUygulandi={() => setSecili(new Set())}
        />
      ) : null}
    </div>
  );
}
