"use client";

import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { useBarkodOkuyucu } from "@/components/barkod/use-barkod-okuyucu";
import { eylemSonucu, useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { Checkbox, fieldControl } from "@/components/ui/form";
import { Segmented } from "@/components/ui/segmented";
import { BOLUM_ADI_HATASI } from "@/lib/perakende/depo-bolumu";
import { depoBolumuHatasi } from "@/lib/perakende/depo-bolumu-metin";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { sayiYaz } from "@/lib/perakende/sayim-onay-metin";
import { ayniYer, birakilanNumara, bolumleriTazele, bolumSec, bolumSecenekleri, ekranGirdisi, ilkSecim, yanitla, yeniSorulanlar, type AyniYerdekiler, type EkranSecimi, type EkranYaniti, type SecilenBolum, type SupheGrubu, type ToplanmamaNedeni } from "@/lib/perakende/sayim-topla";
import { farkYaz, sayimToplaMetinleri, type SayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { denemeHatasi, yeniDeneme } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";
import { sayimlariTopla, sayimToplamasiOnizle } from "@/server/actions/magaza-sayim-topla";
import type { OnizlemeSatiri, ToplamaEkrani, ToplamaOnizlemesi, ToplamaSayimSatiri, Toplanmayan } from "@/server/perakende/sayim-topla";

import { BolumSecici } from "./bolum-secici";
import { GecToplama } from "./gec-toplama";
import { useHataMetni } from "./hata-metni";
import { Uyari } from "./sayim-bitir";
import { Zaman } from "./zaman";

/*
 * Önceki sayımları toplama (docs/MAGAZA-STOK.md › Önceki sayımları toplama; `stok.onay`). Tek sayfa, tek onay: üstte sayımlar ve
 * bölümleri, altında gerekiyorsa sorular, sonra önizleme, en altta "Stoğu topla". Önizleme her değişiklikten sonra sunucuda
 * yeniden hesaplanır; düğme yalnız ekranda duran seçimin önizlemesi gelince açılır ve onun özetini gönderir: arada bir şey
 * değiştiyse sunucu hiçbir şey yazmaz, ekran yeni önizlemeyi gösterir. Bölüm yazılmaz, sayımdaki listeden seçilir
 * (bolum-secici.tsx). Bitmemiş sayım varken önizleme çalışır, düğme kapalı durur ve ne yapılacağı yazar
 */

const ILK_SATIR = 10;
const SATIR_BOYU = 50;
const ISARET_BEKLEMESI = 350;
const yok = () => {};

type Hesap = { anahtar: string; veri: ToplamaOnizlemesi };

export function SayimTopla({ sube, yer, yerAdi, dil, yerel, okuyucu, ekran, ilk }: { sube: string; yer: number | null; yerAdi: string; dil: SubeDili; yerel: string; okuyucu: boolean; ekran: ToplamaEkrani; ilk: ToplamaOnizlemesi | null }) {
  const m = sayimToplaMetinleri(dil);
  const router = useRouter();
  const hataMetni = useHataMetni();
  const [secilen, setSecilen] = useState<EkranSecimi>(() => ilkSecim(ekran, dil));
  const secim = useMemo(() => bolumleriTazele(secilen, ekran, dil), [secilen, ekran, dil]);
  const anahtar = useMemo(() => JSON.stringify(ekranGirdisi(secim)), [secim]);
  const [hesap, setHesap] = useState<Hesap | null>(() => (ilk && !ilk.listeEski ? { anahtar, veri: ilk } : null));
  /** Önizlemenin hatası; o seçime aittir */
  const [hata, setHata] = useState<{ anahtar: string; metin: string } | { anahtar: string; listeEski: true } | null>(null);
  const [onayHatasi, setOnayHatasi] = useState<string | null>(null);
  const [toplaniyor, basla] = useActionTransition();
  /** Ürünler art arda işaretlenir: önizleme sonuncusundan sonra bir kez istenir */
  const [bekleme, setBekleme] = useState(0);
  // Burada okutma yoktur: kod yutulur (sonundaki Enter odaktaki düğmeye basmasın), hata sesi verir
  useBarkodOkuyucu({ etkin: okuyucu, onOkut: yok, almaz: () => true, tekrarSustur: false });

  const secili = secim.secilen.length > 0;
  const guncel = secili && hesap?.anahtar === anahtar;
  const hatali = hata?.anahtar === anahtar;
  const bekliyor = secili && !guncel && !hatali;
  useEffect(() => {
    if (!bekliyor) return;
    let birak = false;
    const z = setTimeout(async () => {
      const r = await eylemSonucu(() => sayimToplamasiOnizle(sube, yer, JSON.parse(anahtar)), "oku");
      if (birak) return;
      if (r.ok && !r.data.listeEski) return setHesap({ anahtar, veri: r.data });
      if (!r.ok) return setHata({ anahtar, metin: r.error });
      setHata({ anahtar, listeEski: true });
      // Yenilenen listede seçim değişir, önizleme yeniden istenir
      router.refresh();
    }, bekleme);
    return () => {
      birak = true;
      clearTimeout(z);
    };
  }, [bekliyor, anahtar, sube, yer, router, bekleme]);

  const degistir = (yeni: Parameters<Degistir>[0], ms = 0) => {
    setBekleme(ms);
    setOnayHatasi(null);
    setHata(null);
    // Ekranda görünenin üstüne: sonradan gelen sayımın gösterilen bölümü de seçimde dursun
    setSecilen((s) => yeni(bolumleriTazele(s, ekran, dil)));
  };
  const yanit = (y: EkranYaniti) => degistir((s) => yanitla(s, y), y.soru === "fisUrunu" ? ISARET_BEKLEMESI : 0);
  const topla = () => {
    if (!hesap || !guncel || toplaniyor) return;
    setOnayHatasi(yeniDeneme);
    basla(async () => {
      const r = await eylemSonucu(() => sayimlariTopla(sube, yer, JSON.parse(anahtar), hesap.veri.oz), "kayit");
      if (r.ok) {
        router.push(`${MAGAZA_SAYIM_YOLU}/${r.data.id}`);
        return;
      }
      setOnayHatasi(denemeHatasi(hataMetni(r.error, dil)));
      // Önizleme eskimiş ya da başka biri sayım açmış olabilir
      setHesap(null);
      router.refresh();
    });
  };

  const v = secili ? (hesap?.veri ?? null) : null;
  return (
    <div className="flex flex-col gap-5" data-sayim-topla="" data-guncel={guncel || undefined}>
      {ekran.gec ? <GecToplama id={ekran.gec} dil={dil} /> : null}
      <Sayimlar ekran={ekran} secim={secim} onceki={secilen} m={m} dil={dil} yerel={yerel} hatalar={guncel ? hesap.veri.hatalar : []} degistir={degistir} />
      {guncel && hesap.veri.geriAlinan.length ? <p className="text-sm text-ink-mute" data-geri-alinan="">{m.secim.geriAlinan(hesap.veri.geriAlinan.join(", "))}</p> : null}
      {v ? <Sorular v={v} secim={secim} m={m} dil={dil} yerel={yerel} yanit={yanit} /> : null}
      {!secili ? (
        <p className="rounded-card bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{m.secim.bos}</p>
      ) : (
        <section className="flex flex-col gap-3" aria-label={m.onizleme.baslik} aria-busy={bekliyor || undefined} data-onizleme="">
          <h2 className="flex min-h-6 flex-wrap items-center gap-x-2 text-base font-semibold text-ink">
            {m.onizleme.baslik}
            <span role="status" className="text-sm font-normal text-ink-mute" data-hesaplaniyor={bekliyor || undefined}>
              {bekliyor ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                  {m.onizleme.hesaplaniyor}
                </span>
              ) : null}
            </span>
          </h2>
          {hatali ? (
            <div className="flex flex-col items-start gap-2" data-onizleme-hatasi="">
              <Uyari ton="bad" alert>
                {"listeEski" in hata ? m.onizleme.listeEski : hataMetni(hata.metin, dil)}
              </Uyari>
              <Button variant="secondary" size="lg" onClick={() => setHata(null)}>
                {m.onizleme.yenidenDene}
              </Button>
            </div>
          ) : v && !v.hatalar.length ? (
            <div className={cn("flex flex-col gap-3", bekliyor && "opacity-60")}>
              <Onizleme v={v} yerAdi={yerAdi} m={m} dil={dil} yerel={yerel} />
            </div>
          ) : null}
        </section>
      )}
      <OnayKutusu m={m} ekran={ekran} v={guncel ? hesap.veri : null} secili={secili} hata={onayHatasi} toplaniyor={toplaniyor} onTopla={topla} />
    </div>
  );
}

// ---------------------------------------------------------------- Sayımlar ve bölümleri

type Degistir = (yeni: (s: EkranSecimi) => EkranSecimi) => void;

function Sayimlar({ ekran, secim, onceki, m, dil, yerel, hatalar, degistir }: { ekran: ToplamaEkrani; secim: EkranSecimi; /** Sayfa yenilenmeden önceki seçim */ onceki: EkranSecimi; m: SayimToplaMetinleri; dil: SubeDili; yerel: string; hatalar: ToplamaOnizlemesi["hatalar"]; degistir: Degistir }) {
  const baslik = useId();
  const hataOf = new Map(hatalar);
  const secenekler = bolumSecenekleri(secim, ekran, dil);
  return (
    <section className="flex flex-col gap-3" aria-labelledby={baslik}>
      <div className="flex flex-col gap-1">
        <h2 id={baslik} className="text-base font-semibold text-ink">
          {m.secim.baslik}
        </h2>
        <p className="text-sm text-ink-mute">{m.secim.aciklama}</p>
        {ekran.onceki && ekran.onceki !== ekran.acik?.id ? <p className="text-sm text-ink-mute">{ekran.oncekiYazilmadi ? m.secim.oncekiYazilmadi(ekran.onceki) : m.secim.onceki(ekran.onceki)}</p> : null}
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-toplanacaklar="">
        {ekran.sayimlar.map((x) => {
          const isaretli = secim.secilen.includes(x.id);
          return (
            <li key={x.id} className="grid gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]" data-toplanacak={x.id} data-secilir={x.secim.secilir || undefined}>
              <SayimBilgisi
                x={x}
                m={m}
                dil={dil}
                yerel={yerel}
                isaretli={isaretli}
                onDegis={(secildi) => degistir((s) => ({ ...s, secilen: secildi ? [...s.secilen, x.id] : s.secilen.filter((y) => y !== x.id) }))}
              />
              {isaretli ? (
                <BolumAlani belge={x.id} ayni={ayniYer(secim, x.id, ekran.adlar)} secenekler={secenekler} birakilan={birakilanNumara(onceki, secim, x.id)} hata={hataOf.get(x.id) ?? null} m={m} dil={dil} onSec={(b) => degistir((s) => bolumSec(s, x.id, b))} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SayimBilgisi({ x, m, dil, yerel, isaretli, onDegis }: { x: ToplamaSayimSatiri; m: SayimToplaMetinleri; dil: SubeDili; yerel: string; isaretli: boolean; onDegis: (secildi: boolean) => void }) {
  const notlar = [
    x.taninan ? m.secim.taninan(x.taninan.barkod, x.taninan.adet) : null,
    x.bekleyen ? m.secim.bekleyen(x.bekleyen.barkod, x.bekleyen.adet) : null,
    x.acilis ? m.secim.acilis : null,
    x.kapsam === "kategori" ? m.secim.kategori(x.kategoriler.join(", ")) : null,
    x.secim.secilir ? (x.secim.stoksuz ? (x.durum === "iptal" ? m.secim.iptal : m.secim.geriCekildi) : null) : m.secim.neden[x.secim.neden],
  ].filter(Boolean);
  const govde = (
    <span className="min-w-0 text-sm">
      <span className={cn("block font-medium", x.secim.secilir ? "text-ink" : "text-ink-mute")}>
        {sayimMetinleri(dil).belgeAdi(x.id)} · <Zaman iso={x.an} yerel={yerel} />
      </span>
      <span className="block text-sm text-ink-mute">{m.secim.adet(x.urun, x.adet)}</span>
      {notlar.map((n) => (
        <span key={n} className="block text-sm text-ink-mute [overflow-wrap:anywhere]">
          {n}
        </span>
      ))}
    </span>
  );
  if (!x.secim.secilir) return <div className="flex min-h-11 items-start pl-8">{govde}</div>;
  return <Checkbox label={govde} checked={isaretli} onChange={(e) => onDegis(e.target.checked)} className="min-h-11 items-start gap-3 [&>input]:mt-0.5 [&>input]:size-5" data-toplanacak-isareti={x.id} />;
}

/** İşaretli sayımın bölümü, sayımdaki listeden. Aynı yer iki kez sayıldıysa hangisinin geçerli olduğu altında yazar */
function BolumAlani({ belge, ayni, secenekler, birakilan, hata, m, dil, onSec }: { belge: number; ayni: AyniYerdekiler | null; secenekler: ReturnType<typeof bolumSecenekleri>; birakilan: string | null; hata: keyof typeof BOLUM_ADI_HATASI | null; m: SayimToplaMetinleri; dil: SubeDili; onSec: (b: SecilenBolum) => void }) {
  const { belgeAdi } = sayimMetinleri(dil);
  const { bolumler, yeni } = secenekler;
  const secili = bolumler.find((x) => x.sayimlar.includes(belge));
  const id = useId();
  const yazilar = [hata ? `${id}h` : "", birakilan ? `${id}n` : "", ayni ? `${id}a` : ""].filter(Boolean).join(" ");
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-bolum-yeri={belge}>
      <BolumSecici
        dil={dil}
        etiket={belgeAdi(belge)}
        aciklama={m.secim.liste}
        altYazi={yazilar || undefined}
        bolumler={bolumler.map((x) => ({ id: x.id, ad: x.ad, ...(x.sayimlar.length ? { not: x.sayimlar.map(belgeAdi).join(", ") } : {}) }))}
        sonlar={[]}
        secili={secili?.id ?? null}
        ad={secili?.ad ?? ""}
        disabled={ayni?.kilitli}
        bolumsuzYok
        yeni={{ adlar: [yeni], onSec }}
        onSec={(id) => {
          const b = bolumler.find((x) => x.id === id);
          if (b) onSec(b.id > 0 ? b.id : b.ad);
        }}
      />
      {hata ? (
        <p id={`${id}h`} role="alert" className="text-sm text-bad" data-bolum-hatasi={hata}>
          {depoBolumuHatasi(dil, BOLUM_ADI_HATASI[hata])}
        </p>
      ) : null}
      {birakilan ? (
        <p id={`${id}n`} role="status" className="text-sm text-ink" data-birakilan-numara={belge}>
          {m.secim.numaraAlindi(birakilan)}
        </p>
      ) : null}
      {ayni ? (
        <p id={`${id}a`} role="status" className="text-sm text-ink" data-ayni-yer={belge}>
          {m.secim.ayniYer(ayni.sayimlar, belge)}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Sorular

function Sorular({ v, secim, m, dil, yerel, yanit }: { v: ToplamaOnizlemesi; secim: EkranSecimi; m: SayimToplaMetinleri; dil: SubeDili; yerel: string; yanit: (y: EkranYaniti) => void }) {
  const { ayni, fisler, secilmeyen } = v.sorular;
  if (!ayni.length && !fisler.length && !secilmeyen.length) return null;
  return (
    <section className="flex flex-col gap-3" aria-label={m.soru.baslik} data-sorular={v.yanitsiz}>
      <h2 className="text-base font-semibold text-ink">{m.soru.baslik}</h2>
      {ayni.map((x) => (
        <Soru
          key={`a${x.eski}-${x.yeni}`}
          kim={`ayni-${x.eski}-${x.yeni}`}
          soru={m.soru.ayni(x.eski, x.yeni, x.ortak)}
          secili={secim.ayni.find((y) => y[0] === x.eski && y[1] === x.yeni)?.[2]}
          secenekler={[["ayni", m.soru.ayniEvet], ["ayri", m.soru.ayniHayir]]}
          onSec={(c) => yanit({ soru: "ayni", eski: x.eski, yeni: x.yeni, yanit: c })}
        />
      ))}
      {fisler.map((x) => {
        const verilen = secim.fisler.find((y) => y[0] === x.belge);
        const yeniler = yeniSorulanlar(verilen, x.urunler);
        return (
          <Soru
            key={`f${x.belge}`}
            kim={`fis-${x.belge}`}
            soru={
              <>
                <Zaman iso={x.an} yerel={yerel} /> · {m.soru.fis(x.tur, x.belge, x.urun, x.adet, x.yer)}
                {yeniler.length ? <span className="mt-1 block font-medium" data-yeni-urun={yeniler.length}>{m.soru.yeniUrun(yeniler.slice(0, 3).map(urunAdi), yeniler.length)}</span> : null}
              </>
            }
            secili={yeniler.length ? undefined : verilen?.[1]}
            secenekler={[["yerine", m.soru.fisEvet(x.tur === "duzeltme")], ["gelen", m.soru.fisHayir(x.tur === "duzeltme")]]}
            onSec={(c) => yanit({ soru: "fis", belge: x.belge, yanit: c, urunler: x.urunler })}
          >
            {verilen && !yeniler.length ? <UrunUrun x={x} verilen={verilen} m={m} dil={dil} onIsaret={(urun) => yanit({ soru: "fisUrunu", belge: x.belge, urun })} /> : null}
          </Soru>
        );
      })}
      {secilmeyen.map((x) => (
        <Soru
          key={`s${x.belge}`}
          kim={`secilmeyen-${x.belge}`}
          soru={m.soru.secilmeyen(x.belge, x.urun, !!x.silindi)}
          secili={secim.secilmeyen.find((y) => y[0] === x.belge)?.[1]}
          secenekler={[["gecerli", m.soru.gecerli], ["yoksay", m.soru.yoksay]]}
          onSec={(c) => yanit({ soru: "secilmeyen", belge: x.belge, yanit: c })}
        />
      ))}
    </section>
  );
}

/** Yanıtlanmış belgede yanıtı ayrılan ürünler: teslimatın bir kısmı sayılmış, bir kısmı sayılmamış rafa konmuş olabilir */
function UrunUrun({ x, verilen, m, dil, onIsaret }: { x: ToplamaOnizlemesi["sorular"]["fisler"][number]; verilen: EkranSecimi["fisler"][number]; m: SayimToplaMetinleri; dil: SubeDili; onIsaret: (urun: number) => void }) {
  const [boy, setBoy] = useState(SATIR_BOYU);
  const [ara, setAra] = useState("");
  const aciklama = useId();
  const ayrilan = new Set(verilen[2]);
  const q = ara.trim().toLocaleLowerCase(dil);
  const uyan = x.urunler.filter((u) => !q || `${urunAdi(u)} ${u.barkod ?? ""}`.toLocaleLowerCase(dil).includes(q));
  const n = x.urunler.filter((u) => ayrilan.has(u.urunId)).length;
  // Tek ürün kaldıysa belgenin yanıtı yeter; işaretliyse görünür, yoksa yanıtın tersi hesaplanır ve kişi bilmez
  if (x.urunler.length < 2 && !n) return null;
  return (
    <Katlanir baslik={m.soru.urunUrun(n)} veri={{ "data-urun-urun": x.belge, "data-ayrilan": n }}>
      <div className="flex flex-col gap-2">
        <p id={aciklama} className="text-sm text-ink-mute">
          {m.soru.isaretle(verilen[1] === "yerine", x.tur === "duzeltme")}
        </p>
        {x.urunler.length > ILK_SATIR ? <UrunArama deger={ara} m={m} onAra={setAra} veri={{ "data-fis-urunu-ara": x.belge }} /> : null}
        {uyan.length ? (
          <ul className="flex flex-col divide-y divide-line" aria-describedby={aciklama}>
            {uyan.slice(0, boy).map((u) => (
              <li key={u.urunId}>
                <Checkbox
                  label={
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium text-ink [overflow-wrap:anywhere]">{urunAdi(u)}</span>
                      <span className="block text-ink-mute tabular-nums">{m.soru.geldiSayildi(u.adet, u.sayilan)}</span>
                    </span>
                  }
                  checked={ayrilan.has(u.urunId)}
                  onChange={() => onIsaret(u.urunId)}
                  className="min-h-11 items-start gap-3 py-2 [&>input]:mt-0.5 [&>input]:size-5"
                  data-fis-urunu={u.urunId}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-mute">{m.onizleme.bosArama}</p>
        )}
        {uyan.length > boy ? <DahaFazla m={m} onDaha={() => setBoy(boy + SATIR_BOYU)} /> : null}
      </div>
    </Katlanir>
  );
}

function Soru<T extends string>({ kim, soru, secili, secenekler, onSec, children }: { kim: string; soru: ReactNode; secili: T | undefined; secenekler: readonly (readonly [T, string])[]; onSec: (x: T) => void; children?: ReactNode }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-2 rounded-card px-4 py-3", secili ? "bg-surface ring-1 ring-line" : "bg-warn-soft")} data-soru={kim} data-yanit={secili}>
      <p id={id} className="text-sm text-ink [overflow-wrap:anywhere]">
        {soru}
      </p>
      <div role="radiogroup" aria-labelledby={id} className="grid gap-2 sm:grid-cols-2">
        {secenekler.map(([deger, metin]) => (
          <label key={deger} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-card bg-surface px-4 py-2 text-sm font-medium text-ink ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
            <input type="radio" name={`${id}-${kim}`} value={deger} checked={secili === deger} onChange={() => onSec(deger)} className="size-5 shrink-0 accent-[var(--color-accent)]" data-yanit-secenegi={deger} />
            {metin}
          </label>
        ))}
      </div>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Önizleme

function Onizleme({ v, yerAdi, m, dil, yerel }: { v: ToplamaOnizlemesi; yerAdi: string; m: SayimToplaMetinleri; dil: SubeDili; yerel: string }) {
  const o = m.onizleme;
  const { sayilar: n, suphe } = v;
  const grup = (g: SupheGrubu) => v.satirlar.filter((x) => x.grup === g);
  const cok = grup("cok");
  const ozet = [o.urun(n.urun), n.artan ? o.artan(n.artan, n.artanAdet) : null, n.azalan ? o.azalan(n.azalan, n.azalanAdet) : null, n.ayni ? o.ayni(n.ayni) : null].filter(Boolean);
  return (
    <>
      <div className="flex flex-col gap-1 rounded-card bg-surface px-4 py-3 text-sm ring-1 ring-line">
        <p className="font-semibold text-ink [overflow-wrap:anywhere]" data-yazilacak-yer="">
          {o.yazilacakYer(yerAdi)}
        </p>
        <p className="font-medium text-ink" data-toplama-ozeti="">
          {ozet.join(" · ")}
        </p>
        {v.taninan ? (
          <p className="text-ink" data-taninan-barkodlar="">
            {o.taninan(v.taninan.barkod, v.taninan.adet)}
          </p>
        ) : null}
        <p className="text-ink-mute">{o.yerAciklama}</p>
      </div>
      {v.acikMal.length ? (
        <div className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm font-medium text-ink" data-acik-mal="">
          {v.acikMal.map((x) => (
            <p key={x.belge} className="[overflow-wrap:anywhere]">
              {o.acikMal(x.transfer, x.belge, x.urun, x.adet)}
            </p>
          ))}
        </div>
      ) : null}
      {suphe.cok ? (
        <div className="flex flex-col gap-3 rounded-card bg-warn-soft px-4 py-3" data-suphe="cok">
          <p className="text-sm font-medium text-ink">{o.cok(suphe.cok)}</p>
          <SupheListesi l={cok} m={m} dil={dil} />
          {cok.some((x) => x.nedenler.includes("mal")) ? <p className="text-sm text-ink-soft">{o.gelenMal}</p> : null}
        </div>
      ) : null}
      {suphe.sayarken ? (
        <Katlanir baslik={o.sayarken(suphe.sayarken)} veri={{ "data-suphe": "sayarken" }}>
          <SupheListesi l={grup("sayarken")} m={m} dil={dil} />
        </Katlanir>
      ) : null}
      {suphe.ayni_yer ? (
        <Katlanir baslik={o.ayniYer(suphe.ayni_yer)} veri={{ "data-suphe": "ayni_yer" }}>
          <SupheListesi l={grup("ayni_yer")} m={m} dil={dil} />
        </Katlanir>
      ) : null}
      {suphe.tek ? (
        <Katlanir baslik={o.tek(suphe.tek, v.tekFazla)} veri={{ "data-suphe": "tek" }}>
          <SupheListesi l={grup("tek")} m={m} dil={dil} />
        </Katlanir>
      ) : null}
      {v.toplanmayanSayisi ? (
        <Katlanir baslik={o.toplanmayan(v.toplanmayanSayisi)} veri={{ "data-suphe": "toplanmayan" }}>
          <Toplanmayanlar l={v.toplanmayan} sayisi={v.toplanmayanSayisi} m={m} dil={dil} />
        </Katlanir>
      ) : null}
      <p className="text-sm text-ink-mute">
        {suphe.cok + suphe.tek + suphe.sayarken + suphe.ayni_yer > 0 ? `${o.gerisi}. ` : ""}
        {o.kural}
      </p>
      <Urunler v={v} m={m} dil={dil} yerel={yerel} />
    </>
  );
}

function Katlanir({ baslik, veri, children }: { baslik: string; veri: Record<`data-${string}`, string | number>; children: ReactNode }) {
  return (
    <details className="group rounded-card bg-surface ring-1 ring-line" {...veri}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-card px-4 py-3 text-sm font-medium text-ink focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{baslik}</span>
        <ChevronDown size={18} className="shrink-0 text-ink-mute transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-4 pb-3">{children}</div>
    </details>
  );
}

const urunAdi = (x: { ad?: string; nitelik?: string }) => [x.ad, x.nitelik].filter(Boolean).join(" · ");

/** Kesin olmayan ürünler: yazılacak en az, olabilecek en çok ve nedeni */
function SupheListesi({ l, m, dil }: { l: readonly OnizlemeSatiri[]; m: SayimToplaMetinleri; dil: SubeDili }) {
  const [boy, setBoy] = useState(SATIR_BOYU);
  const o = m.onizleme;
  const s = (n: number) => sayiYaz(n, dil);
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-line">
        {l.slice(0, boy).map((x) => (
          <li key={x.urunId} className="grid gap-x-4 gap-y-0.5 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]" data-suphe-satiri={x.urunId}>
            <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{urunAdi(x)}</span>
            <span className="text-ink tabular-nums sm:text-right">{x.fark === x.enCokFark ? (x.toplam === null ? `${o.fark} ${farkYaz(x.fark, dil)}` : `${o.toplam} ${s(x.toplam)}`) : x.toplam !== null && x.enCok !== null ? o.aralik(s(x.toplam), s(x.enCok)) : o.farkAraligi(farkYaz(x.fark, dil), farkYaz(x.enCokFark, dil))}</span>
            <span className="text-ink-mute sm:col-span-2">
              {[...x.nedenler.filter((n) => n !== "ayni_yer" || !x.ayniYer).map((n) => o.neden[n]), ...(x.ayniYer ? [o.ayniYerSatiri(x.ayniYer.yeni, x.ayniYer.eski)] : [])].join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      {l.length > boy ? <DahaFazla m={m} onDaha={() => setBoy(boy + SATIR_BOYU)} /> : null}
    </div>
  );
}

function DahaFazla({ m, onDaha }: { m: SayimToplaMetinleri; onDaha: () => void }) {
  return (
    <Button variant="outline" size="lg" className="self-start" onClick={onDaha} data-daha-fazla="">
      {m.onizleme.dahaFazla}
    </Button>
  );
}

/** Nedenine göre: her nedenin altında ürünleri ya da barkodları */
function Toplanmayanlar({ l, sayisi, m, dil }: { l: readonly Toplanmayan[]; sayisi: number; m: SayimToplaMetinleri; dil: SubeDili }) {
  const o = m.onizleme;
  const gruplar = new Map<ToplanmamaNedeni, Toplanmayan[]>();
  for (const x of l) gruplar.set(x.neden, [...(gruplar.get(x.neden) ?? []), x]);
  return (
    <div className="flex flex-col gap-3">
      {[...gruplar].map(([neden, satirlar]) => (
        <div key={neden} data-toplanmayan-neden={neden}>
          <h3 className="text-sm font-medium text-ink">{o.toplanmamaNedeni[neden]}</h3>
          <ul className="mt-1 flex flex-col gap-1 text-sm text-ink-mute">
            {satirlar.map((x) => (
              <li key={`${x.urunId ?? x.barkod}-${x.belge ?? ""}`} className="[overflow-wrap:anywhere]">
                {[x.urunId ? urunAdi(x) : x.barkod, x.belge ? o.sayimda(x.belge) : null, x.adet ? o.adet(x.adet) : null].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {sayisi > l.length ? <p className="text-sm text-ink-mute">… {sayiYaz(sayisi - l.length, dil)}</p> : null}
    </div>
  );
}

function UrunArama({ deger, m, onAra, veri }: { deger: string; m: SayimToplaMetinleri; onAra: (x: string) => void; veri: Record<`data-${string}`, string | number> }) {
  return (
    <div className="relative min-w-0 flex-1 basis-56">
      <Search size={16} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
      <input type="search" value={deger} onChange={(e) => onAra(e.target.value)} aria-label={m.onizleme.ara} placeholder={m.onizleme.ara} autoComplete="off" className={cn(fieldControl, "h-11 pl-10")} {...veri} />
    </div>
  );
}

function Urunler({ v, m, dil, yerel }: { v: ToplamaOnizlemesi; m: SayimToplaMetinleri; dil: SubeDili; yerel: string }) {
  const o = m.onizleme;
  const degisen = v.satirlar.filter((x) => x.fark !== 0);
  const [suzgec, setSuzgec] = useState<"degisen" | "hepsi">("degisen");
  const [ara, setAra] = useState("");
  const [boy, setBoy] = useState(ILK_SATIR);
  const adlar = new Map(v.adlar);
  const q = ara.trim().toLocaleLowerCase(dil);
  const uyan = (suzgec === "degisen" ? degisen : v.satirlar).filter((x) => !q || `${x.ad} ${x.nitelik} ${x.barkod ?? ""}`.toLocaleLowerCase(dil).includes(q));
  const baslik = "text-xs font-medium text-ink-mute";
  return (
    <section className="flex flex-col gap-3" aria-label={o.tablo} data-toplama-urunleri="">
      <h3 className="text-base font-semibold text-ink">{o.tablo}</h3>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label={o.tablo}
          value={suzgec}
          onChange={(x) => {
            setSuzgec(x);
            setBoy(ILK_SATIR);
          }}
          options={[
            { value: "degisen", label: o.degisen, count: degisen.length },
            { value: "hepsi", label: o.hepsi, count: v.satirlar.length },
          ]}
        />
        <UrunArama deger={ara} m={m} onAra={setAra} veri={{ "data-urun-ara": "" }} />
      </div>
      <p className="text-sm text-ink-mute">
        {v.ozetAn ? (
          <>
            {o.ozetAn}: <Zaman iso={v.ozetAn} yerel={yerel} />
          </>
        ) : (
          o.ozetYok
        )}
      </p>
      {uyan.length === 0 ? (
        <p className="rounded-card bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{q ? o.bosArama : o.bosListe}</p>
      ) : (
        <div className="overflow-hidden rounded-card bg-surface ring-1 ring-line">
          <div aria-hidden="true" className={cn(baslik, "hidden gap-x-4 bg-sunken px-4 py-2 md:grid", SUTUNLAR)}>
            <span>{o.urunBasligi}</span>
            <span>{o.bolumler}</span>
            <span className="text-right">{o.sonra}</span>
            <span className="text-right">{o.toplam}</span>
            <span className="text-right">{o.bugun}</span>
            <span className="text-right">{o.fark}</span>
          </div>
          <ul className="divide-y divide-line">
            {uyan.slice(0, boy).map((x) => (
              <UrunSatiri key={x.urunId} x={x} adlar={adlar} m={m} dil={dil} />
            ))}
          </ul>
        </div>
      )}
      {uyan.length > boy ? <DahaFazla m={m} onDaha={() => setBoy(boy + SATIR_BOYU)} /> : null}
      {v.kisaldi && uyan.length <= boy ? <p className="text-sm text-ink-mute">{o.kisaldi(v.kisaldi)}</p> : null}
    </section>
  );
}

const SUTUNLAR = "md:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_repeat(4,minmax(0,1fr))]";

/** Bölümler + sonra çıkan ve gelen = toplam; toplam = bugünkü stok + fark. Telefonda rakamlar adlarıyla alt alta gelir */
function UrunSatiri({ x, adlar, m, dil }: { x: OnizlemeSatiri; adlar: ReadonlyMap<number, string>; m: SayimToplaMetinleri; dil: SubeDili }) {
  const o = m.onizleme;
  const s = (n: number | null) => (n === null ? "—" : sayiYaz(n, dil));
  const rakam = (ad: string, deger: string, veri: string, ek = "") => (
    <span className="flex min-w-0 flex-col justify-between md:block md:text-right">
      <span className="text-xs text-ink-mute md:sr-only">{ad}</span>
      <span className={cn("font-semibold tabular-nums", ek || "text-ink")} data-rakam={veri}>
        {deger}
      </span>
    </span>
  );
  return (
    <li className={cn("grid grid-cols-1 gap-x-4 gap-y-1.5 px-4 py-3 text-sm md:items-start", SUTUNLAR)} data-toplama-satiri={x.urunId}>
      <span className="min-w-0">
        <span className="block font-medium text-ink [overflow-wrap:anywhere]">{x.ad}</span>
        {x.nitelik || x.barkod ? <span className="block text-xs text-ink-mute [overflow-wrap:anywhere]">{[x.nitelik, x.barkod].filter(Boolean).join(" · ")}</span> : null}
      </span>
      <span className="min-w-0 text-ink [overflow-wrap:anywhere]" data-satirin-bolumleri="">
        {x.bolumler.map(([id, n]) => `${adlar.get(id) ?? id}: ${s(n)}`).join(" · ")}
        {x.taninan ? (
          <>
            {" "}
            <span className="block text-xs text-ink-mute" data-taninan-satiri="">
              {o.taninanSatiri(x.taninan)}
            </span>
          </>
        ) : null}
      </span>
      <span className="grid grid-cols-4 gap-2 md:contents">
        {rakam(o.sonra, x.sonra === null ? "—" : farkYaz(x.sonra, dil), "sonra")}
        {rakam(o.toplam, s(x.toplam), "toplam")}
        {rakam(o.bugun, s(x.bugun), "bugun")}
        {rakam(o.fark, farkYaz(x.fark, dil), "fark", x.fark > 0 ? "text-good" : x.fark < 0 ? "text-bad" : "text-ink-mute")}
      </span>
    </li>
  );
}

// ---------------------------------------------------------------- Onay

function OnayKutusu({ m, ekran, v, secili, hata, toplaniyor, onTopla }: { m: SayimToplaMetinleri; ekran: ToplamaEkrani; v: ToplamaOnizlemesi | null; secili: boolean; hata: string | null; toplaniyor: boolean; onTopla: () => void }) {
  const { acik, deneme } = ekran;
  const eksik = !secili ? m.secim.bos : !v ? null : v.hatalar.length ? m.onay.adlar : v.yanitsiz ? m.onay.yanitla(v.yanitsiz) : !v.yazilacak ? m.onay.degismez : null;
  const engel = deneme ? m.onay.deneme : acik ? m.onay.acik(acik) : v?.bekleyen ? m.onay.bekleyen(v.bekleyen.id, v.bekleyen.ad) : null;
  const etkin = v !== null && !eksik && !engel && !toplaniyor;
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={m.onay.dugme} data-toplama-onayi="">
      {engel ? (
        <div className="flex flex-col items-start gap-2" data-toplama-engeli={deneme ? "deneme" : acik ? acik.durum : "bekleyen"}>
          <Uyari ton="warn">{engel}</Uyari>
          {acik && !deneme ? (
            <Link href={`${MAGAZA_SAYIM_YOLU}/${acik.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-accent-ink underline underline-offset-2">
              {m.onay.acigaGit(acik.id)}
            </Link>
          ) : null}
        </div>
      ) : null}
      {eksik ? (
        <p className="text-sm font-medium text-ink" data-toplama-eksigi="">
          {eksik}
        </p>
      ) : null}
      {!eksik && !engel ? <p className="text-sm text-ink">{m.onay.uyari}</p> : null}
      <p className="text-sm text-ink-mute">{m.onay.geriAlma}</p>
      {v?.kalan ? <p className="text-sm text-ink">{m.onay.kalan(v.kalan)}</p> : null}
      {hata ? (
        <Uyari ton="bad" alert>
          {hata}
        </Uyari>
      ) : null}
      <Button variant="primary" size="lg" className="max-sm:w-full sm:self-start" disabled={!etkin} aria-busy={toplaniyor || undefined} onClick={onTopla} data-stogu-topla="">
        {toplaniyor ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
        {toplaniyor ? m.onay.bekliyor : m.onay.dugme}
      </Button>
    </section>
  );
}
