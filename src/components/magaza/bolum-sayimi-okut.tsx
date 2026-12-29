"use client";

import { Check, Loader2, MapPin, Plus, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { SayilanBolumler } from "@/lib/perakende/bolum-sayimi";
import { bolumSayimiMetinleri, type GorunenBolumDurumu } from "@/lib/perakende/bolum-sayimi-metin";
import { depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { bolumSayimiMetni } from "@/lib/perakende/magaza-bolum-sayimi-metin";
import type { SubeDili } from "@/lib/sube-tipi";

import { BolumListesi, type SecilecekBolum, type YeniBolumler } from "./bolum-secici";
import { Uyari } from "./sayim-bitir";

/*
 * Bölüm sayımının okutma ve Bitir parçaları (docs/MAGAZA-STOK.md › Bölüm sayımı). Sayan yalnız bölüm adlarını, durumlarını ve kendi
 * okuttuklarını görür: ürünün kayıtlı olduğu bölüm ve beklenen adet hiçbir yerde yazılmaz (kör sayım)
 */

type SayimdakiBolum = SayilanBolumler["bolumler"][number];

export function gorunenDurum(b: SayimdakiBolum): GorunenBolumDurumu {
  return b.durum === "sayiliyor" && !b.okutuldu ? "baslanmadi" : b.durum;
}

const TON: Record<GorunenBolumDurumu, "gray" | "green" | "amber"> = { baslanmadi: "gray", sayiliyor: "amber", bitti: "green", bos: "green", sayilmadi: "gray" };

/** Okutma kutusunun yerinde büyük düğmeler: bölüm seçilmeden okutma yazılmaz */
export function BolumSorusu({
  dil,
  bolumler,
  sonlar,
  aradan,
  yeni,
  eklenebilir,
  onSec,
}: {
  dil: SubeDili;
  bolumler: readonly SecilecekBolum[];
  sonlar: readonly number[];
  /** Uzun aradan sonra yeniden soruluyor */
  aradan: boolean;
  yeni?: YeniBolumler;
  /** Yerin sayımda olmayan bölümleri */
  eklenebilir?: readonly SecilecekBolum[];
  onSec: (id: number) => void;
}) {
  const m = bolumSayimiMetinleri(dil).okut;
  return (
    <section className="flex flex-col gap-3 rounded-card bg-accent-soft p-4 ring-1 ring-accent" aria-labelledby="bolum-sorusu" data-bolum-sorusu="">
      <div>
        <h2 id="bolum-sorusu" className="flex items-center gap-2 text-lg font-semibold text-ink">
          <MapPin size={20} className="shrink-0" aria-hidden="true" />
          {m.soru}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{aradan ? m.aradan : m.soruAciklama}</p>
      </div>
      <BolumListesi dil={dil} bolumler={bolumler} sonlar={sonlar} bolumsuzYok {...(yeni ? { yeni } : {})} {...(eklenebilir ? { eklenebilir } : {})} onSec={(id) => id !== null && onSec(id)} />
    </section>
  );
}

/** Sayılan bölümler ve durumları; bölümü bitirme, sürdürme ve sayıma bölüm ekleme */
export function SayilanBolumlerKarti({
  dil,
  veri,
  acik,
  bekliyor,
  magaza = false,
  onDurum,
  onEkle,
}: {
  dil: SubeDili;
  veri: SayilanBolumler;
  acik: boolean;
  bekliyor: boolean;
  /** Mağaza'nın sayımı: cümleler "depo" demez */
  magaza?: boolean;
  onDurum: (id: number, durum: "bitti" | "sayiliyor") => void;
  onEkle?: () => void;
}) {
  const m = bolumSayimiMetni(dil, magaza).okut;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="sayilan-bolumler">
      <h2 id="sayilan-bolumler" className="text-base font-semibold text-ink">
        {m.baslik}
      </h2>
      <p className="text-sm text-ink-mute">{m.aciklama}</p>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-sayilan-bolumler="">
        {veri.bolumler.map((b) => {
          const d = gorunenDurum(b);
          return (
            <li key={b.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2" data-sayilan-bolum={b.id} data-bolum-durumu={d}>
              <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-2">
                <span className="font-medium text-ink [overflow-wrap:anywhere]">{b.ad}</span>
                <Badge tone={TON[d]}>{m.durum[d]}</Badge>
              </span>
              {!acik ? null : d === "sayiliyor" ? (
                <Button variant="secondary" size="sm" disabled={bekliyor} onClick={() => onDurum(b.id, "bitti")} aria-label={m.bittiAd(b.ad)} data-bolum-bitti={b.id}>
                  <Check size={14} aria-hidden="true" />
                  {m.bitti}
                </Button>
              ) : d === "bitti" ? (
                <Button variant="ghost" size="sm" disabled={bekliyor} onClick={() => onDurum(b.id, "sayiliyor")} aria-label={`${b.ad}: ${m.yenidenSay}`} data-bolum-surdur={b.id}>
                  <RotateCcw size={14} aria-hidden="true" />
                  {m.yenidenSay}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {acik && onEkle ? (
        <Button variant="secondary" size="lg" className="self-start" disabled={bekliyor} onClick={onEkle} data-bolum-ekle="">
          <Plus size={18} aria-hidden="true" />
          {m.bolumEkle}
        </Button>
      ) : null}
    </section>
  );
}

/** Sayıma eklenecek bölümün seçimi */
export function BolumEklePenceresi({ dil, bolumler, bekliyor, hata, uyari, onAcik, onKapat, onSec }: { dil: SubeDili; bolumler: readonly { id: number; ad: string }[]; bekliyor: boolean; hata: string | null; uyari: string | null; onAcik: (acik: boolean) => void; onKapat: () => void; onSec: (id: number) => void }) {
  const m = bolumSayimiMetinleri(dil).okut;
  return (
    <Dialog open onClose={() => !bekliyor && onKapat()} title={m.bolumEkle} description={m.bolumEkleAciklama} closeLabel={depoBolumuMetinleri(dil).secici.kapat}>
      <div lang={dil} className="flex flex-col gap-3" data-bolum-ekle-penceresi="">
        {hata ? (
          <Uyari ton="bad" alert>
            {hata}
          </Uyari>
        ) : null}
        {bekliyor ? <Loader2 size={18} className="animate-spin text-ink-mute" aria-hidden="true" /> : null}
        <BolumListesi dil={dil} bolumler={bolumler} bolumsuzYok disabled={bekliyor} uyari={uyari} onAcik={onAcik} onSec={(id) => id !== null && onSec(id)} />
      </div>
    </Dialog>
  );
}

/**
 * Baştan sayılacak ürünler: yalnız ad ve "bu sayımın bütün bölümlerinde". Ürünün hangi bölümde kayıtlı olduğu yazılmaz (beklenen
 * stoğu söylerdi). Yeniden okutulan ya da hiçbirinde olmadığı söylenen ürün işaretlenir
 */
export function YenidenSayilacaklar({ dil, liste, acik, bekliyor, onYok }: { dil: SubeDili; liste: SayilanBolumler["yeniden"]; acik: boolean; bekliyor: boolean; onYok: (urunId: number, yok: boolean) => void }) {
  const m = bolumSayimiMetinleri(dil).yeniden;
  if (!liste.length) return null;
  return (
    <section className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3" aria-labelledby="yeniden-sayilacaklar" data-yeniden-sayilacaklar={liste.length}>
      <h2 id="yeniden-sayilacaklar" className="text-base font-semibold text-ink">
        {m.baslik}
      </h2>
      <p className="text-sm text-ink">{m.aciklama}</p>
      <ul className="flex flex-col divide-y divide-line-strong">
        {liste.map((x) => (
          <li key={x.urunId} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1.5" data-yeniden-urun={x.urunId} data-tamam={x.tamam ? "" : undefined}>
            <span className="min-w-0 flex-1 basis-40 text-sm font-medium text-ink [overflow-wrap:anywhere]">{x.ad}</span>
            {x.tamam ? <Badge tone="green">{x.yok ? m.yokDenildi : m.okutuldu}</Badge> : null}
            {acik && (!x.tamam || x.yok) ? (
              <Button variant="secondary" size="sm" disabled={bekliyor} onClick={() => onYok(x.urunId, !x.yok)} aria-label={x.yok ? `${x.ad}: ${m.geriAl}` : m.yokAd(x.ad)} data-hicbirinde-yok={x.urunId}>
                {x.yok ? m.geriAl : m.yok}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export type BosYaniti = "bos" | "sayilmadi";

/** Bitir'in yanıt bekleyen bölümleri: okutması olmayanlar; daha önce söylenmiş yanıt seçili gelir */
export function yanitlanacakBolumler(veri: SayilanBolumler): { id: number; ad: string; yanit: BosYaniti | null }[] {
  return veri.bolumler.filter((b) => !b.okutuldu).map((b) => ({ id: b.id, ad: b.ad, yanit: b.durum === "bos" || b.durum === "sayilmadi" ? b.durum : null }));
}

/** Okutma olmayan her bölüm için "Boş mu, sayılmadı mı?" */
export function BosBolumSorusu({ dil, bolumler, yanitlar, onYanit }: { dil: SubeDili; bolumler: readonly { id: number; ad: string }[]; yanitlar: ReadonlyMap<number, BosYaniti>; onYanit: (id: number, y: BosYaniti) => void }) {
  const m = bolumSayimiMetinleri(dil).bitir;
  if (!bolumler.length) return null;
  return (
    <section className="flex flex-col gap-2" data-bos-bolumler={bolumler.length}>
      <div>
        <h3 className="text-sm font-semibold text-ink">{m.baslik}</h3>
        <p className="text-sm text-ink-mute">{m.aciklama}</p>
      </div>
      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card ring-1 ring-line">
        {bolumler.map((b) => (
          <li key={b.id}>
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2" data-bos-bolum={b.id}>
              <legend className="float-left min-w-0 basis-full text-sm sm:flex-1 sm:basis-40 font-medium text-ink [overflow-wrap:anywhere]">{b.ad}</legend>
              {(["bos", "sayilmadi"] as const).map((y) => (
                <label key={y} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                  <input type="radio" name={`bos-${b.id}`} value={y} checked={yanitlar.get(b.id) === y} onChange={() => onYanit(b.id, y)} className="size-5 accent-[var(--color-accent)]" data-bos-yaniti={y} />
                  {m[y]}
                </label>
              ))}
            </fieldset>
          </li>
        ))}
      </ul>
    </section>
  );
}
