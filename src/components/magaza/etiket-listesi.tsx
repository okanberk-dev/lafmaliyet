"use client";

import { Loader2, Minus, Plus, Printer, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { OkutmaKutusu } from "@/components/barkod/okutma-kutusu";
import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import type { OkutmaYaniti } from "@/lib/barkod/yanit";
import { ETIKET_EN_COK, KALEM_EN_COK, KOPYA_EN_COK } from "@/lib/perakende/etiket";
import { etiketListesiOku, listeyeEkle, type EtiketSatiri } from "@/lib/perakende/etiket-listesi";
import { etiketMetinleri } from "@/lib/perakende/etiket-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import { MAGAZA_URUNLER_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { ADLA_EN_AZ } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { cn } from "@/lib/utils";
import { magazaUrunAdlaBul, magazaUrunBul } from "@/server/actions/magaza-urun";
import type { PerakendeUrunu } from "@/server/perakende/katalog";
import type { AdlaBulunanlar } from "@/server/perakende/urun-bul";

import { EtiketDugmesi } from "./etiket-penceresi";
import { useHataMetni } from "./hata-metni";
import { dusenOdagiKoy } from "./odak";
import { Uyari } from "./sayim-bitir";
import { SonucListesi } from "./urun-bul-ekrani";
import type { Bicim } from "./urun-parcalari";

/*
 * Etiketler sayfası (KP-52; docs/PERAKENDE-KATALOG.md §9.10): okutulan ya da adıyla seçilen ürünler listede toplanır, yanında kaç
 * etiket basılacağı yazar; aynı ürün yeniden okutulunca bir artar. "Etiket bas" öbür ekranların penceresini listeyle açar (boy,
 * görünüş, PDF). Liste yalnız bu sekmede durur (sessionStorage): sayfa yenilenince kaybolmaz, sekme kapanınca biter. Fiyat listede
 * yazmaz: etiketinki basılırken sunucudan okunur. Arşivdeki ve fiyatı 0 olan ürün listeye girmez, nedeni yazar (PDF de basmaz)
 */

export function EtiketListesi({ subeId, kisiId, b, okuyucu }: { subeId: string; kisiId: number; b: Bicim; okuyucu: boolean }) {
  const m = etiketMetinleri(b.dil);
  const um = urunMetinleri(b.dil);
  const hataMetni = useHataMetni();
  const anahtar = `asilpos.etiket.liste:${subeId}:${kisiId}`;
  const [liste, setListe] = useState<readonly EtiketSatiri[]>([]);
  /** Yanıtı sonra gelen okutma güncel listeye eklensin */
  const guncel = useRef<readonly EtiketSatiri[]>([]);
  const cikarildi = useRef(false);
  const [haber, setHaber] = useState<{ iyi: boolean; metin: string } | null>(null);
  const [bekleyen, setBekleyen] = useState(0);
  const [ad, setAd] = useState("");
  const [sonuclar, setSonuclar] = useState<(AdlaBulunanlar & { q: string }) | null>(null);
  const listeBasligi = useRef<HTMLHeadingElement>(null);
  // Çıkarılan satırın ve kalkan "Listeyi boşalt"ın odağı listenin başlığına döner
  useEffect(() => {
    if (cikarildi.current) dusenOdagiKoy(listeBasligi.current);
    cikarildi.current = false;
  }, [liste.length]);

  const yaz = (l: readonly EtiketSatiri[]) => {
    guncel.current = l;
    setListe(l);
    try {
      sessionStorage.setItem(anahtar, JSON.stringify(l));
    } catch {
      // depolama dolu ya da kapalı: liste yalnız bellekte
    }
  };
  // Sekmenin listesi sayfa açılınca okunur (sunucu çiziminde depo yok: ilk çizim boş liste)
  useEffect(() => {
    const t = setTimeout(() => {
      if (guncel.current.length) return;
      try {
        guncel.current = etiketListesiOku(JSON.parse(sessionStorage.getItem(anahtar) ?? "[]"));
        setListe(guncel.current);
      } catch {
        // bozuk kayıt: boş liste
      }
    }, 0);
    return () => clearTimeout(t);
  }, [anahtar]);

  const ekle = (u: PerakendeUrunu): OkutmaYaniti => {
    const urunAdi = [u.ad, niteliklerOzeti(u.nitelikler)].filter(Boolean).join(" ");
    const r = u.arsivlendi ? "arsivde" : u.fiyat <= 0 ? "fiyatsiz" : listeyeEkle(guncel.current, { id: u.id, ad: u.ad, nitelik: niteliklerOzeti(u.nitelikler), kod: u.barkod ?? "" });
    if (typeof r === "string") {
      const metin = r === "cokUrun" ? m.sayfa.cokUrun : m.sayfa[r](urunAdi);
      setHaber({ iyi: false, metin });
      return { tur: "ret", metin };
    }
    yaz(r.liste);
    const metin = m.sayfa.eklendi(urunAdi, r.kopya.toLocaleString(b.yerel));
    setHaber({ iyi: true, metin });
    return { tur: "kabul", ad: metin };
  };

  const okut = async (kod: string): Promise<OkutmaYaniti> => {
    setBekleyen((n) => n + 1);
    setSonuclar(null);
    try {
      const r = await magazaUrunBul(subeId, kod);
      if (r.ok && r.kart) return ekle(r.kart.urun);
      const metin = r.ok ? m.sayfa.bulunamadi(kod.trim()) : hataMetni(r.metin, b.dil);
      setHaber({ iyi: false, metin });
      return { tur: "ret", metin };
    } catch {
      setHaber({ iyi: false, metin: um.bulHatasi });
      return { tur: "ret", metin: um.bulHatasi };
    } finally {
      setBekleyen((n) => n - 1);
    }
  };
  const adlaAra = async () => {
    const q = ad.trim();
    if (q.length < ADLA_EN_AZ) return;
    setBekleyen((n) => n + 1);
    setHaber(null);
    try {
      const r = await magazaUrunAdlaBul(subeId, q);
      if (r.ok) setSonuclar({ ...r.sonuc, q });
      else setHaber({ iyi: false, metin: hataMetni(r.metin, b.dil) });
    } catch {
      setHaber({ iyi: false, metin: um.adlaHatasi });
    } finally {
      setBekleyen((n) => n - 1);
    }
  };

  // Etiket penceresi açıkken okutulan listeye girmez, pencerenindir (pencere-okuyucusu.ts): o, açıldığı andaki listeyi basar
  const okuyucudan = (kod: string) => (kod.trim() ? okut(kod) : undefined);
  useBarkodOkuyucu({ etkin: okuyucu, onOkut: (o) => okuyucudan(o.kod), onHata: (h) => okuyucudan(h.kod), tekrarSustur: false });

  const cikar = (kalir: (x: EtiketSatiri) => boolean) => {
    cikarildi.current = true;
    yaz(guncel.current.filter(kalir));
  };
  const kopyaYaz = (id: number, kopya: number | null) => yaz(guncel.current.map((x) => (x.id === id ? { ...x, kopya: kopya === null ? null : Math.min(Math.max(kopya, 1), KOPYA_EN_COK) } : x)));
  const toplam = liste.reduce((n, x) => n + (x.kopya ?? 0), 0);
  const eksik = liste.some((x) => x.kopya === null);

  return (
    <div className="flex flex-col gap-5" lang={b.dil} data-etiket-listesi={liste.length}>
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-medium text-ink-soft">{m.sayfa.okut}</span>
        <OkutmaKutusu
          dil={b.dil}
          onOkut={(o) => okut(o.kod)}
          onHata={(h) => (h.kaynak !== "kamera" && h.kod.trim() ? okut(h.kod) : undefined)}
          tekrarSustur={false}
          id="etiket-kutu"
          kamera={okuyucu}
          kameraGorunumu={{ kip: "surekli", durumSatiri: liste.length ? m.sayfa.bas(toplam.toLocaleString(b.yerel)) : undefined }}
        />
      </div>
      <form
        role="search"
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void adlaAra();
        }}
        data-etiket-ara=""
      >
        <label htmlFor="etiket-ad" className="text-[13px] font-medium text-ink-soft">
          {um.adlaAra}
        </label>
        <div className="flex min-w-0 gap-2">
          <input id="etiket-ad" type="search" enterKeyHint="search" autoComplete="off" maxLength={200} value={ad} onChange={(e) => setAd(e.target.value)} className={cn(fieldControl, "h-12 min-w-0 flex-1")} />
          <Button type="submit" variant="secondary" size="lg" className="h-12" disabled={ad.trim().length < ADLA_EN_AZ}>
            <Search size={18} aria-hidden="true" />
            {um.ara}
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="flex flex-col gap-3">
        {bekleyen ? (
          <p className="flex items-center gap-2 text-sm text-ink-mute">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            {m.sayfa.araniyor}
          </p>
        ) : null}
        {haber ? haber.iyi ? <p className="text-sm font-medium text-ink" data-etiket-eklendi="">{haber.metin}</p> : <Uyari ton="warn">{haber.metin}</Uyari> : null}
      </div>
      {sonuclar ? (
        <SonucListesi
          s={sonuclar}
          b={b}
          onAc={(id) => {
            const u = sonuclar.urunler.find((x) => x.urun.id === id)?.urun;
            if (u) ekle(u);
          }}
        />
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="etiket-liste-basligi">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id="etiket-liste-basligi" ref={listeBasligi} tabIndex={-1} className="text-base font-semibold text-ink outline-none">
            {m.sayfa.liste}
          </h2>
          {liste.length ? (
            <Button variant="ghost" size="lg" onClick={() => (cikar(() => false), setHaber(null))} data-etiket-bosalt="">
              {m.sayfa.bosalt}
            </Button>
          ) : null}
        </div>
        {liste.length === 0 ? (
          <EmptyState icon={<Printer size={22} aria-hidden="true" />} title={m.sayfa.bos} description={m.sayfa.bosAciklama} />
        ) : (
          <>
            <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line">
              {liste.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-etiket-satiri={x.id}>
                  <span className="flex min-w-0 flex-1 basis-48 flex-col">
                    <span className="text-sm font-medium break-words text-ink">{x.ad}</span>
                    <span className="text-xs break-all text-ink-mute">{[x.nitelik, x.kod].filter(Boolean).join(" · ")}</span>
                  </span>
                  <div className="flex items-center gap-1" role="group" aria-label={`${[x.ad, x.nitelik].filter(Boolean).join(" ")}: ${m.sayfa.kopya}`}>
                    <Button variant="secondary" size="icon" onClick={() => kopyaYaz(x.id, (x.kopya ?? 1) - 1)} disabled={(x.kopya ?? 1) <= 1} aria-label={m.sayfa.azalt}>
                      <Minus size={18} aria-hidden="true" />
                    </Button>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={3}
                      value={x.kopya ?? ""}
                      onChange={(e) => {
                        const y = e.target.value.replace(/\D/g, "");
                        kopyaYaz(x.id, Number(y) ? Number(y) : null);
                      }}
                      onBlur={() => x.kopya === null && kopyaYaz(x.id, 1)}
                      aria-label={m.sayfa.kopya}
                      className={cn(fieldControl, "h-11 w-16 text-center tabular")}
                      data-barkod-yok=""
                      data-etiket-satir-kopyasi={x.id}
                    />
                    <Button variant="secondary" size="icon" onClick={() => kopyaYaz(x.id, (x.kopya ?? 0) + 1)} disabled={(x.kopya ?? 0) >= KOPYA_EN_COK} aria-label={m.sayfa.artir}>
                      <Plus size={18} aria-hidden="true" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => cikar((y) => y.id !== x.id)} aria-label={m.sayfa.cikar([x.ad, x.nitelik].filter(Boolean).join(" "))} data-etiket-cikar={x.id}>
                      <X size={18} aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {toplam > ETIKET_EN_COK ? <Uyari ton="warn">{m.cokEtiket(ETIKET_EN_COK.toLocaleString(b.yerel))}</Uyari> : null}
            <div className="flex">
              <EtiketDugmesi
                birincil
                subeId={subeId}
                dil={b.dil}
                yerel={b.yerel}
                hedef={{ kalemler: liste.map((x) => ({ id: x.id, kopya: x.kopya ?? 1 })) }}
                ad={eksik ? undefined : m.sayfa.bas(toplam.toLocaleString(b.yerel))}
              />
            </div>
          </>
        )}
      </section>
      <div className="flex flex-col items-start gap-2 text-sm text-ink-mute">
        <p>{liste.length >= KALEM_EN_COK ? m.sayfa.cokUrun : m.sayfa.cokEtiket}</p>
        <ButtonLink href={MAGAZA_URUNLER_YOLU} variant="ghost" size="lg">
          {m.sayfa.urunler}
        </ButtonLink>
      </div>
    </div>
  );
}
