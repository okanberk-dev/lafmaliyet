"use client";

import { Archive, ArchiveRestore, ArrowLeftRight, LayoutGrid, PackagePlus, Pencil, Plus, RotateCw, ScanBarcode, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { KodluSatir } from "@/components/panel/kapali-metni";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink, iconButtonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { bolumAdiMetinleri } from "@/lib/perakende/bolum-adi-metin";
import { bolumSayimiMetinleri } from "@/lib/perakende/bolum-sayimi-metin";
import { BOLUM_AD_EN_COK, BOLUM_SAYISI_EN_COK, eklenemeyenlerdenCikar, tasimaAdresi, type EklenemeyenBolum } from "@/lib/perakende/depo-bolumu";
import { depoBolumuMetinleri, depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { depoMaketiMetinleri } from "@/lib/perakende/depo-maketi-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { bolumlerYolu, bolumSayimiYolu, MAGAZA_BOLUMLER_ARASI_YOLU, MAGAZA_STOK_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { stokOzetiAdresi } from "@/lib/perakende/stok-ozeti";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { magazaDepoBolumuArsivle, magazaDepoBolumuGeriAl, magazaDepoBolumuKaydet } from "@/server/actions/magaza-depo-bolumu";
import { useAdOkutmasi } from "./ad-okutmasi";
import { BolumTopluEkle } from "./bolum-toplu-ekle";
import { DepoMaketi, type MaketBolumu } from "./depo-maketi";

/*
 * Yerin bölümleri (docs/MAGAZA-STOK.md › Depo görünümü): en üstte üç boyutlu depo (depo-maketi.tsx). Orada ya da listede seçilen
 * bölüm listeden görünümün yanındaki "Seçili bölüm" kartına geçer, işleri ve içindekilerin bağlantısıyla; listede yeri işaretli kalır.
 *
 * Deponun bölümleri (docs/MAGAZA-STOK.md › Depo bölümleri): tek alanlı "Bölüm ekle" (Enter ekler, kutu boşalır ve odak kalır:
 * raflar art arda yazılır; kayıt sürerken yazılan ad sıraya girer, eklenemeyen adlar eklenene ya da çıkarılana kadar listede durur), altında bölümler ürün ve adediyle, Bölümsüz satırı, kapalı "Arşivdekiler". Bölümün "Taşı"sı bölümler arası taşımayı o bölümden açar; içinde
 * stok olduğu için arşivlenemeyen bölümün reddi de. "Bu bölümü say" o bölüm işaretli sayım formunu açar. Yalnız `stok.onay` açar;
 * kural sunucuda, cümle şubenin dilinde.
 *
 * Mağaza'nın bölümleri (`depo.id` null; docs/MAGAZA-STOK.md › Mağaza'nın bölümleri): taşıma ve Bölümsüz satırı yok (satış bölüm
 * söylemez), satırda son sayım günü var, arşivlemeden önce sorulur. Bölümü bilinmeyen çıkış ve henüz bir bölümde sayılmayan mal
 * sıfır değilse altta birer satırdır
 */

interface Satir {
  id: number;
  ad: string;
  arsiv: boolean;
  urun: number;
  adet: number;
  /** Mağaza'da son sayım günü; hiç sayılmadıysa null */
  gun?: string | null;
}

export interface DepoBolumleriVerisi {
  depo: { id: number | null; arsiv: boolean };
  bolumler: Satir[];
  bolumsuz: { urun: number; adet: number; eksi: number } | null;
  /** Mağaza: kasanın özetinden; özet yoksa null */
  acik?: { bilinmeyen: { urun: number; adet: number }; sayilmayan: { urun: number; adet: number } } | null;
}

type Hata = { yer: number; metin: string };
/** Yeni iş başlıyor: sonucu belirsiz satırlar ("yapılmış olabilir") kendi bölümlerinde durur, ötekiler kalkar */
const belirsizler = (l: Hata[]): Hata[] => l.filter((x) => yeniDeneme(x) !== null);

/** Ad yeniden deneniyor: satırı kalkar, sonucu belirsizse ("kayıt yapılmış olabilir") yeni sonuç gelene dek durur */
const denenecekler = (liste: EklenemeyenBolum[], ad: string): EklenemeyenBolum[] => {
  const oteki = eklenemeyenlerdenCikar(liste, ad);
  return liste.filter((x) => oteki.includes(x) || yeniDeneme(x) !== null);
};

/** Görünümde seçilen: bölüm, "yok" bölümü olmayan mal */
type BolumSecimi = number | "yok" | null;
/** Adresteki `?bolum=`; tanınmayan kimlik ve arşivdeki bölüm seçili sayılmaz (`secili`) */
const secimOku = (v: string | null | undefined): BolumSecimi => (v === "yok" ? "yok" : v && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : null);

export function DepoBolumleri({ sube, dil, okuyucu, veri, yer = "" }: { sube: string; dil: SubeDili; okuyucu: boolean; veri: DepoBolumleriVerisi; yer?: string }) {
  const m = depoBolumuMetinleri(dil);
  const sm = bolumSayimiMetinleri(dil);
  const mb = magazaBolumleriMetinleri(dil);
  const mk = depoMaketiMetinleri(dil);
  const router = useRouter();
  const depo = veri.depo.id;
  const magaza = depo === null;
  /** Mağaza'da arşivlenmeden önce sorulan bölüm */
  const [arsivlenecek, setArsivlenecek] = useState<Satir | null>(null);
  const [ad, setAd] = useState("");
  const [duzenlenen, setDuzenlenen] = useState<{ id: number; ad: string } | null>(null);
  const [hatalar, setHatalar] = useState<Hata[]>([]);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [bekliyor, basla] = useActionTransition();
  const [ekleniyor, eklemeyeBasla] = useActionTransition();
  const [eklenemeyen, setEklenemeyen] = useState<EklenemeyenBolum[]>([]);
  const ekleKutusu = useRef<HTMLInputElement>(null);
  /** Yazılıp henüz kaydedilmemiş adlar; `calisan`: sırayı bir gönderim boşaltıyor */
  const sira = useRef<{ adlar: string[]; calisan: boolean }>({ adlar: [], calisan: false });
  const etkin = veri.bolumler.filter((b) => !b.arsiv);
  const arsiv = veri.bolumler.filter((b) => b.arsiv);
  const dolu = veri.bolumler.length >= BOLUM_SAYISI_EN_COK;
  const { okutulan, temizle } = useAdOkutmasi(okuyucu);
  const kodAlinmadi = bolumAdiMetinleri(dil).kodAlinmadi;
  // Seçim adrestedir: geri dönünce, başka yere geçince ve menüden gelince adresteki açılır
  const adresteki = secimOku(useSearchParams()?.get("bolum"));
  const [istenen, setIstenen] = useState<BolumSecimi>(adresteki);
  const [oncekiAdres, setOncekiAdres] = useState(adresteki);
  if (oncekiAdres !== adresteki) {
    setOncekiAdres(adresteki);
    setIstenen(adresteki);
  }
  const ust = useRef<HTMLDivElement>(null);
  const kartim = useRef<HTMLElement>(null);
  const raflar = useMemo<MaketBolumu[]>(() => {
    // Yerdeki palet: depoda Bölümsüz, Mağaza'da henüz bir bölümde sayılmayan mal
    const yok = magaza ? veri.acik?.sayilmayan : veri.bolumsuz;
    const adlar = magaza ? depoMaketiMetinleri(dil).palet : depoBolumuMetinleri(dil).bolumsuz;
    return [
      ...veri.bolumler.filter((b) => !b.arsiv).map((b) => ({ id: b.id, ad: b.ad, urun: b.urun, adet: b.adet })),
      ...(yok && yok.adet > 0 ? [{ id: "yok" as const, ad: adlar, urun: yok.urun, adet: yok.adet }] : []),
    ];
  }, [veri, magaza, dil]);
  /** Bu arada arşivlenen bölüm seçili kalmaz */
  const secili = raflar.some((r) => r.id === istenen) ? istenen : null;
  const seciliBolum = etkin.find((b) => b.id === secili);
  const sec = useCallback(
    (id: BolumSecimi) => {
      setIstenen(id);
      window.history.replaceState(null, "", bolumlerYolu(depo, id ?? undefined));
      if (id === null) return;
      // Telefonda kart görünümün altındadır, listeden seçilince de yukarıda kalır: görünecek kadar kaydırılır
      requestAnimationFrame(() => kartim.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
    },
    [depo],
  );
  const raftanSec = useCallback((id: number | "yok") => sec(id === secili ? null : id), [sec, secili]);
  /** Dokunulan düğme ekrandan kalkıyor: odak listeden seçince karta, kapatınca görünümdeki rafa geçer */
  const listedenSec = (id: number) => {
    sec(id);
    requestAnimationFrame(() => kartim.current?.focus({ preventScroll: true }));
  };
  const kapat = () => {
    const raf = secili;
    sec(null);
    requestAnimationFrame(() => ust.current?.querySelector<SVGGElement>(`[data-maket-rafi="${raf}"]`)?.focus({ preventScroll: true }));
  };
  const kodSatiri = (yer: string) =>
    okutulan === yer ? (
      <p role="alert" className="w-full text-sm text-bad" data-kod-alinmadi={yer}>
        {kodAlinmadi}
      </p>
    ) : null;

  const calistir = (yer: number, is: () => Promise<{ ok: true; data: { ad: string } } | { ok: false; error: string }>, basari: (ad: string) => string, sonra?: () => void) => {
    setHatalar(belirsizler);
    setBilgi(null);
    basla(async () => {
      const r = await eylemSonucu(is, "kayit");
      if (!r.ok) {
        const yeni = { yer, metin: depoBolumuHatasi(dil, r.error) };
        setHatalar((l) => [...l.filter((x) => x.yer !== yer), denemeHatasi(yeni)(l.find((x) => x.yer === yer) ?? null)]);
        return;
      }
      setHatalar((l) => l.filter((x) => x.yer !== yer));
      setBilgi(basari(r.data.ad));
      sonra?.();
      router.refresh();
    });
  };
  /** Adlar sırayla kaydedilir; yalnız denenen adın hata satırı kalkar, öteki eklenemeyenler listede kalır */
  const siraya = (adlar: string[]) => {
    const s = sira.current;
    s.adlar.push(...adlar);
    setEklenemeyen((l) => adlar.reduce(denenecekler, l));
    if (s.calisan) return;
    s.calisan = true;
    setHatalar(belirsizler);
    setBilgi(null);
    eklemeyeBasla(async () => {
      try {
        for (let yazilan = s.adlar.shift(); yazilan !== undefined; yazilan = s.adlar.shift()) {
          const denenen = yazilan;
          const r = await eylemSonucu(() => magazaDepoBolumuKaydet(sube, depo, { ad: denenen }), "kayit");
          if (r.ok) {
            setBilgi(m.eklendi(r.data.ad));
            setEklenemeyen((l) => eklenemeyenlerdenCikar(l, r.data.ad));
            router.refresh();
          } else {
            const yeni = { ad: denenen.trim(), metin: depoBolumuHatasi(dil, r.error) };
            setEklenemeyen((l) => {
              const oteki = eklenemeyenlerdenCikar(l, denenen);
              return [...oteki, denemeHatasi(yeni)(l.find((x) => !oteki.includes(x)) ?? null)];
            });
            // Kutu boşsa ad geri gelir; başka ad yazılıyorsa o kalır, eklenemeyen adıyla hata satırındadır
            setAd((simdiki) => simdiki || denenen);
          }
        }
      } finally {
        s.calisan = false;
      }
    });
  };
  /** Kutu hemen boşalır, ad sıraya girer: ilki kaydedilirken yazılan sonraki ad kaybolmaz */
  const ekle = () => {
    const s = sira.current;
    ekleKutusu.current?.focus();
    // Kayıt sürerken boş kutuda Enter (çift basış) bir şey yapmaz; boştayken sunucu "adını yazın" der
    if (s.calisan && !ad.trim()) return;
    siraya([ad]);
    setAd("");
  };
  /** Eklenemeyen adların hepsi yeniden sıraya girer */
  const yenidenDene = () => {
    const adlar = eklenemeyen.map((x) => x.ad).filter(Boolean);
    ekleKutusu.current?.focus();
    siraya(adlar);
    // Kutuya dönmüş ad da deneniyor: ikinci kez gönderilmesin
    setAd((simdiki) => (adlar.includes(simdiki.trim()) ? "" : simdiki));
  };
  const hataSatiri = (yer: number) => {
    const hata = hatalar.find((x) => x.yer === yer);
    return hata ? (
      <div role="alert" className="w-full text-sm text-bad" data-bolum-hatasi="">
        <p>
          <KodluSatir metin={hata.metin} />
        </p>
        {hata.metin === m.hata.dolu && !magaza ? (
          <Link href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { depo, kaynak: yer })} className="inline-flex min-h-11 items-center font-medium underline" data-hepsini-tasi="">
            {m.tasima.hepsini}
          </Link>
        ) : null}
      </div>
    ) : null;
  };

  /** Bölümler arası taşımayı bu yerden (null: Bölümsüz) açar */
  const tasiDugmesi = (kaynak: number | null, yerAdi: string) => (
    <ButtonLink href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { depo: depo ?? undefined, kaynak })} variant="secondary" size="sm" aria-label={`${yerAdi}: ${m.tasima.satirdan}`} data-bolumden-tasi={kaynak ?? "yok"}>
      <ArrowLeftRight size={14} aria-hidden="true" />
      {m.tasima.satirdan}
    </ButtonLink>
  );

  /** Bölümsüz'de bölüme alınabilecek mal var */
  const yerlestirilir = !magaza && !veri.depo.arsiv && !!veri.bolumsuz && veri.bolumsuz.urun > veri.bolumsuz.eksi;

  const arsivle = (b: Satir) => calistir(b.id, () => magazaDepoBolumuArsivle(sube, depo, b.id), m.arsivlendi);

  /** Mağaza'nın bölüme yazılmayan malı: ürünleri Stok özeti'nde */
  const acikSatiri = (metin: string, suzgec: "sayilmayan" | "bilinmeyen") => (
    <li className="px-4 py-1" data-magaza-acigi={suzgec}>
      {suzgec === "sayilmayan" ? (
        <Link href={stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: null, bolum: null })} className="inline-flex min-h-11 items-center text-sm text-ink underline underline-offset-2">
          {metin}
        </Link>
      ) : (
        <span className="flex min-h-11 items-center text-sm text-ink">{metin}</span>
      )}
    </li>
  );

  const satir = (b: Satir) => (
    <li key={b.id} data-depo-bolumu={b.id} data-arsiv={b.arsiv ? "" : undefined}>
      {duzenlenen?.id === b.id ? (
        <form
          className="flex flex-wrap items-center gap-2 px-4 py-3"
          data-ad-yeri={b.id}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            calistir(b.id, () => magazaDepoBolumuKaydet(sube, depo, duzenlenen), m.kaydedildi, () => setDuzenlenen(null));
          }}
        >
          <input
            value={duzenlenen.ad}
            onChange={(e) => setDuzenlenen({ id: b.id, ad: e.target.value })}
            maxLength={BOLUM_AD_EN_COK}
            aria-label={m.ad}
            autoComplete="off"
            autoFocus
            className={cn(fieldControl, "h-11 min-w-0 flex-1 basis-48")}
            data-bolum-adi=""
          />
          <Button type="submit" size="lg" disabled={bekliyor}>
            {m.kaydet}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={bekliyor}
            onClick={() => {
              setDuzenlenen(null);
              setHatalar(belirsizler);
            }}
          >
            {m.vazgec}
          </Button>
          {kodSatiri(String(b.id))}
          {hataSatiri(b.id)}
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-40">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {b.arsiv || b.id === secili ? (
                <span className={cn("font-medium [overflow-wrap:anywhere]", b.arsiv ? "text-ink-mute" : "text-ink")}>{b.ad}</span>
              ) : (
                <button type="button" onClick={() => listedenSec(b.id)} title={mk.goster(b.ad)} className="-my-2 inline-flex min-h-11 min-w-11 cursor-pointer items-center text-left font-medium text-ink underline-offset-2 hover:underline" data-bolum-sec={b.id}>
                  <span className="[overflow-wrap:anywhere]">{b.ad}</span>
                </button>
              )}
              {b.arsiv ? <Badge tone="gray">{m.arsivde}</Badge> : null}
            </div>
            <p className="mt-0.5 text-xs text-ink-mute tabular-nums" data-bolum-stogu={b.adet}>
              {magaza ? `${b.gun ? mb.sonSayim(b.gun) : mb.hicSayilmadi}${b.urun ? ` · ${m.urunAdet(b.urun, b.adet)}` : ""}` : b.urun ? m.urunAdet(b.urun, b.adet) : m.stokYok}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {yerlestirilir && !b.arsiv ? (
              <ButtonLink href={tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, { depo, kaynak: null, hedef: b.id })} variant="secondary" size="sm" aria-label={`${b.ad}: ${m.buraya}`} data-bolume-yerlestir={b.id}>
                <PackagePlus size={14} aria-hidden="true" />
                {m.buraya}
              </ButtonLink>
            ) : null}
            {b.arsiv || veri.depo.arsiv ? null : (
              <ButtonLink href={bolumSayimiYolu(depo, b.id)} variant="secondary" size="sm" aria-label={`${b.ad}: ${sm.ac.buBolumuSay}`} data-bolumu-say={b.id}>
                <ScanBarcode size={14} aria-hidden="true" />
                {sm.ac.buBolumuSay}
              </ButtonLink>
            )}
            {b.urun && !magaza ? tasiDugmesi(b.id, b.ad) : null}
            {b.arsiv ? null : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={bekliyor}
                onClick={() => {
                  setDuzenlenen({ id: b.id, ad: b.ad });
                  setHatalar((l) => belirsizler(l).filter((x) => x.yer !== b.id));
                  setBilgi(null);
                }}
                data-bolum-duzenle=""
              >
                <Pencil size={14} aria-hidden="true" />
                {m.duzenle}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={bekliyor}
              onClick={() => (b.arsiv ? calistir(b.id, () => magazaDepoBolumuGeriAl(sube, depo, b.id), m.geriAlindi) : magaza ? setArsivlenecek(b) : arsivle(b))}
              data-bolum-arsiv={b.arsiv ? "geri" : "arsivle"}
            >
              {b.arsiv ? <ArchiveRestore size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
              {b.arsiv ? m.geriAl : m.arsivle}
            </Button>
          </div>
          {hataSatiri(b.id)}
        </div>
      )}
    </li>
  );
  const bolumsuzSatiri = (
    <li className="flex flex-wrap items-center gap-3 bg-sunken px-4 py-3" data-bolumsuz={veri.bolumsuz?.adet ?? ""}>
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
        <span className="font-medium text-ink">{m.bolumsuz}</span>
        <span className={cn("text-xs tabular-nums", veri.bolumsuz?.eksi ? "text-bad" : "text-ink-mute")}>
          {veri.bolumsuz === null ? m.dagilimYok : veri.bolumsuz.urun ? m.urunAdet(veri.bolumsuz.urun, veri.bolumsuz.adet) : m.stokYok}
        </span>
        {veri.bolumsuz?.eksi ? (
          <>
            <span className="text-xs text-bad">{m.eksi}</span>
            <Link href={stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: depo, bolum: null, suzgec: "eksi" })} className="inline-flex min-h-11 items-center text-sm text-bad underline" data-eksi-urunler="">
              {m.tasima.duzelt}
            </Link>
          </>
        ) : null}
      </div>
      {/* Arşivdeki deponun bölümüne taşınmaz: Bölümsüz'ünden taşınacak yer yok */}
      {yerlestirilir ? tasiDugmesi(null, m.bolumsuz) : null}
    </li>
  );
  /** Seçili bölümün listedeki yeri */
  const yerTutucu = (b: Satir) => (
    <li key={b.id} className="flex min-h-11 flex-wrap items-center gap-x-2 bg-accent-soft px-4 py-2 text-sm" data-secili-yeri={b.id}>
      <span className="font-medium text-ink [overflow-wrap:anywhere]">{b.ad}</span>
      <span className="text-ink-soft">{mk.yukarida}</span>
    </li>
  );
  const listeSinifi = "divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line";

  const kart = (icerik: ReactNode, icindekiler: string | null) => (
    <section ref={kartim} tabIndex={-1} aria-label={mk.secili} className="flex scroll-mt-20 scroll-mb-24 flex-col overflow-hidden rounded-card bg-surface ring-1 ring-line" data-secili-bolum={secili}>
      <div className="flex items-center gap-2 border-b border-line py-0.5 pr-1 pl-4">
        <h2 className="min-w-0 flex-1 text-[13px] font-medium text-ink-soft">{mk.secili}</h2>
        <button type="button" className={cn(iconButtonClass(), "size-11")} aria-label={mk.secimiKaldir} title={mk.secimiKaldir} onClick={kapat} data-secimi-kaldir="">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ul>{icerik}</ul>
      {icindekiler ? (
        <Link href={icindekiler} className="mx-4 mb-2 inline-flex min-h-11 items-center self-start text-sm font-medium text-accent-ink underline underline-offset-2" data-icindekiler="">
          {mk.icindekiler}
        </Link>
      ) : null}
    </section>
  );
  const icindekiAdres = (bolum: number | null) => stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: depo, bolum });
  const seciliKart = () => {
    if (seciliBolum) return kart(satir(seciliBolum), seciliBolum.urun ? icindekiAdres(seciliBolum.id) : null);
    if (secili !== "yok") return null;
    if (!magaza) return kart(bolumsuzSatiri, icindekiAdres(null));
    return kart(veri.acik ? acikSatiri(mb.sayilmayanlar(veri.acik.sayilmayan.urun, veri.acik.sayilmayan.adet), "sayilmayan") : null, null);
  };

  return (
    <div className="flex flex-col gap-4" onChange={temizle} data-bolumler-sayfasi="">
      {etkin.length ? (
        <div ref={ust} className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <DepoMaketi dil={dil} yer={yer} bolumler={raflar} secili={secili} onSec={raftanSec} />
          {seciliKart() ?? (
            <div className="rounded-card bg-surface px-4 py-3 ring-1 ring-line" data-bolum-secilmedi="">
              <p className="font-medium text-ink">{mk.secin}</p>
              <p className="mt-0.5 text-sm text-ink-mute">{mk.secinAciklama}</p>
            </div>
          )}
        </div>
      ) : null}
      {veri.depo.arsiv ? null : (
        <form
          className="flex flex-wrap items-end gap-2"
          data-bolum-ekle-formu=""
          data-ad-yeri="ekle"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            ekle();
          }}
        >
          <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1 sm:max-w-sm">
            <span className="text-[13px] font-medium text-ink-soft">{m.ad}</span>
            <input
              ref={ekleKutusu}
              value={ad}
              onChange={(e) => setAd(e.target.value)}
              maxLength={BOLUM_AD_EN_COK}
              placeholder={magaza ? mb.ornek : m.adYerTutucu}
              autoComplete="off"
              enterKeyHint="done"
              disabled={dolu}
              className={cn(fieldControl, "h-11")}
              data-yeni-bolum=""
            />
          </label>
          <Button type="submit" size="lg" disabled={dolu} aria-busy={ekleniyor || undefined} data-bolum-ekle="">
            <Plus size={18} aria-hidden="true" />
            {m.ekle}
          </Button>
          <span className="pb-3 text-sm text-ink-mute tabular-nums">{m.sinir(veri.bolumler.length, BOLUM_SAYISI_EN_COK)}</span>
          {kodSatiri("ekle")}
          {eklenemeyen.length ? (
            <div className="flex w-full flex-col items-start gap-1" data-eklenemeyenler={eklenemeyen.length}>
              <ul role="alert" className="flex w-full flex-col gap-1 text-sm text-bad" data-bolum-hatasi="">
                {eklenemeyen.map((x) => (
                  <li key={x.ad} className="flex items-center gap-2">
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <KodluSatir metin={x.ad ? `${x.ad}: ${x.metin}` : x.metin} />
                    </span>
                    <button
                      type="button"
                      className={cn(iconButtonClass(), "size-11")}
                      aria-label={m.listedenCikar(x.ad)}
                      title={m.listedenCikar(x.ad)}
                      onClick={() => setEklenemeyen((l) => l.filter((y) => y !== x))}
                      data-listeden-cikar=""
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {eklenemeyen.some((x) => x.ad) ? (
                <Button type="button" variant="secondary" size="lg" disabled={ekleniyor} onClick={yenidenDene} data-yeniden-dene="">
                  <RotateCw size={16} aria-hidden="true" />
                  {m.yenidenDene}
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>
      )}
      <p role="status" className={cn("text-sm text-ink", !bilgi && "sr-only")} data-bolum-bilgi="">
        {bilgi}
      </p>
      {veri.depo.arsiv ? null : <BolumTopluEkle sube={sube} depo={depo} dil={dil} mevcut={veri.bolumler} okutma={okutulan === "toplu" ? kodAlinmadi : null} />}
      {dolu ? <p className="text-sm text-ink-mute">{m.hata.cok}</p> : null}
      {etkin.length ? (
        <>
          <p className="text-sm text-ink-mute" data-ilk-adimlar="">
            {magaza ? mb.kural : m.ilkAdimlar}
          </p>
          <ul className={listeSinifi} data-bolum-satirlari="">
            {etkin.map((b) => (b.id === secili ? yerTutucu(b) : satir(b)))}
            {magaza || secili === "yok" ? null : bolumsuzSatiri}
          </ul>
          {magaza && veri.acik && (veri.acik.bilinmeyen.adet || (veri.acik.sayilmayan.adet && secili !== "yok")) ? (
            <ul className={listeSinifi} data-magaza-aciklari="">
              {veri.acik.bilinmeyen.adet ? acikSatiri(mb.bilinmeyenCikis(veri.acik.bilinmeyen.urun, veri.acik.bilinmeyen.adet), "bilinmeyen") : null}
              {veri.acik.sayilmayan.adet && secili !== "yok" ? acikSatiri(mb.sayilmayanlar(veri.acik.sayilmayan.urun, veri.acik.sayilmayan.adet), "sayilmayan") : null}
            </ul>
          ) : null}
          {magaza && !veri.acik ? <p className="text-sm text-ink-mute">{mb.ozetYok}</p> : null}
        </>
      ) : (
        <EmptyState icon={<LayoutGrid size={22} aria-hidden="true" />} title={m.bos} description={magaza ? mb.bos : m.ilkAdimlar} />
      )}
      {arsiv.length ? (
        <details data-bolum-arsivi="">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-soft">{m.arsivdekiler(arsiv.length)}</summary>
          <ul className={cn(listeSinifi, "mt-2")}>{arsiv.map(satir)}</ul>
        </details>
      ) : null}
      {magaza ? (
        <ConfirmDialog
          open={arsivlenecek !== null}
          onClose={() => setArsivlenecek(null)}
          onConfirm={() => {
            if (arsivlenecek) arsivle(arsivlenecek);
            setArsivlenecek(null);
          }}
          title={m.arsivle}
          description={arsivlenecek ? mb.arsivOnayi(arsivlenecek.ad, arsivlenecek.adet) : null}
          confirmLabel={m.arsivle}
          tone="primary"
        />
      ) : null}
    </div>
  );
}
