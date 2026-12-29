import { CalendarCheck, ChevronLeft, ChevronRight, ClipboardCheck, Info, Search, X } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { Uyari } from "@/components/magaza/sayim-bitir";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { bekleyenBagi, bekleyenCumlesi, bekleyenYolu } from "@/lib/perakende/bekleyen-belge";
import { bolumSorgusu, type BolumSuzgeci as BolumSecimi } from "@/lib/perakende/depo-bolumu";
import { bolumPayiAdi, depoBolumuMetinleri } from "@/lib/perakende/depo-bolumu-metin";
import { yerSorgusu, type YerSecimi } from "@/lib/perakende/ic-depo";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { magazaBolumleriMetinleri } from "@/lib/perakende/magaza-bolumleri-metin";
import { belgeYolu, MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_STOK_YOLU } from "@/lib/perakende/magaza-ekranlari";
import { niteliklerOzeti, skuGosterimi } from "@/lib/perakende/katalog";
import { ozetYokDurumu, STOK_SUZGECLERI, stokOzetiAdresi, type StokDurumu, type StokOzetiEkranVerisi as Veri, type StokOzetiSatiri, type StokSuzgeci } from "@/lib/perakende/stok-ozeti";
import { stokOzetiMetinleri } from "@/lib/perakende/stok-ozeti-metin";
import { anMetni, miktarMetni } from "@/lib/perakende/urun-ekrani";
import { birimAdi, fiyatMetni } from "@/lib/perakende/urun-metin";
import { cn } from "@/lib/utils";

import { AzVarsayilani } from "./az-varsayilani";
import { BolumAdetleri } from "./bolum-adetleri";
import { BolumPaylari, EksiBolumsuzNotu, MagazaAcikNotu, MagazaPaylari } from "./bolum-paylari";
import { BolumSuzgeci } from "./bolum-suzgeci";
import type { Bicim } from "./urun-parcalari";

/*
 * Mağazanın Stok özeti ekranı (KP-24a): sunucu bileşeni, durum yok. Sayfa veri katmanının yanıtını verir (yalnız sayfanın
 * satırları; müdürün yanıtında değer ve maliyet anahtarı hiç yok, bu bileşen de değeri yalnız `veri.deger` varken çizer).
 * Metinler şubenin dilinde, tutar şubenin para biriminde (fiyatMetni › paraBicimi), an şubenin saat diliminde. 320 px'te
 * yatay kaydırma yok: satır sarılır, kodlar alt satırda; dokunmatik hedefler en az 44 px. İç depolar: veri katmanı yer seçimi
 * verdiyse (`veri.yerler` dolu) "Yer" süzgeci (Tümü, Mağaza, depolar); süzgeç, arama ve sayfa seçilen yerde kalır.
 * Bölümü olan depoda (`veri.bolum`) "Bölüm" seçimi; bölüm seçili değilken satırda miktarın bölümlere dağılımı
 */

const DURUM_TONU: Record<StokDurumu, "green" | "amber" | "red"> = { kalan: "green", tukenen: "amber", eksi: "red" };

const hapSinifi = (secili: boolean) =>
  cn(
    "inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm ring-1 ring-inset focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none",
    secili ? "bg-ink font-medium text-on-solid ring-ink" : "bg-surface text-ink-soft ring-line-strong hover:bg-sunken",
  );

export function StokOzetiEkrani({ veri, b, q, suzgec, deneme, azYazar }: { veri: Veri; b: Bicim; q: string; suzgec: StokSuzgeci; deneme: boolean; azYazar: boolean }) {
  const m = stokOzetiMetinleri(b.dil);
  const sayi = (n: number) => n.toLocaleString(b.yerel);
  const adres = (p: { q?: string; suzgec?: StokSuzgeci; sayfa?: number; deneme?: boolean; yer?: "tumu" | YerSecimi; bolum?: BolumSecimi }) =>
    stokOzetiAdresi(MAGAZA_STOK_YOLU, { q: p.q ?? q, suzgec: p.suzgec ?? suzgec, sayfa: p.sayfa, deneme: p.deneme ?? deneme, yer: p.yer === undefined ? veri.yer : p.yer, bolum: p.bolum === undefined && p.yer === undefined ? veri.bolum?.secili : p.bolum });
  const an = (iso: string) => anMetni(iso, b.yerel, b.saatDilimi);

  const sekmeler =
    veri.denemeVar || deneme ? (
      <nav aria-label={m.sekmeEtiket} className="flex flex-wrap gap-1.5" data-ozet-sekmeleri="">
        {([false, true] as const).map((d) => (
          <Link key={String(d)} href={stokOzetiAdresi(MAGAZA_STOK_YOLU, { deneme: d })} aria-current={d === deneme ? "page" : undefined} className={hapSinifi(d === deneme)} data-ozet-sekmesi={d ? "deneme" : "gercek"}>
            {d ? m.sekme.deneme : m.sekme.gercek}
          </Link>
        ))}
      </nav>
    ) : null;

  const sayimBilgisi = (
    <ul className="flex flex-col gap-1.5 text-sm text-ink-soft" data-sayim-bilgisi="">
      <li className="flex items-start gap-2">
        <ClipboardCheck size={16} className="mt-0.5 shrink-0 text-ink-mute" aria-hidden="true" />
        {veri.sonSayim ? (
          <span className="min-w-0 [overflow-wrap:anywhere]" data-son-sayim={veri.sonSayim.id}>
            {m.sonSayim(an(veri.sonSayim.an), veri.sonSayim.bolum, !!veri.sonSayim.bolumler)}{" "}
            <Link href={belgeYolu("sayim", veri.sonSayim.id)} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline-offset-2 hover:underline sm:min-h-0">
              {m.sonSayimiAc}
            </Link>
            {veri.sonSayim.bolumler ? <BolumAdetleri dil={b.dil} bolumler={veri.sonSayim.bolumler} /> : null}
          </span>
        ) : (
          <span data-son-sayim="">{m.sonSayimYok}</span>
        )}
      </li>
      <li className="flex items-start gap-2" data-acilis={veri.acilisYapildi ? "1" : "0"}>
        <CalendarCheck size={16} className="mt-0.5 shrink-0 text-ink-mute" aria-hidden="true" />
        <span>{veri.acilisYapildi ? m.acilisYapildi : m.acilisYok}</span>
      </li>
    </ul>
  );

  if (!veri.ozet) {
    const yok = ozetYokDurumu(veri, deneme);
    return (
      <div className="flex flex-col gap-4" data-ozet-yok={yok}>
        {sekmeler}
        <EmptyState icon={<Info size={22} aria-hidden="true" />} title={m[yok]} description={m[`${yok}Aciklama`]} />
        {sayimBilgisi}
      </div>
    );
  }

  const o = veri.ozet;
  const sayac = veri.sayaclar;
  const dm = icDepoMetinleri(b.dil).yer;
  const yerAdi = (id: number | null, ad: string) => (id === null ? dm.magaza : ad);
  const bm = depoBolumuMetinleri(b.dil);
  const bolum = veri.bolum;
  const seciliYer = veri.yer === "tumu" ? null : veri.yerler.find((y) => y.id === veri.yer);
  const yerSecimi = veri.yerler.length || bolum ? (
    <div className="flex flex-col gap-2" data-yer-secimi={veri.yerler.length ? "" : undefined}>
      {veri.yerler.length ? (
        <nav aria-label={dm.etiket} className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-sm font-medium text-ink-soft" aria-hidden="true">
            {dm.etiket}
          </span>
          {[{ id: "tumu" as const, ad: dm.tumu, arsiv: false }, ...veri.yerler].map((y) => (
            <Link key={String(y.id)} href={adres({ yer: y.id, sayfa: 1 })} aria-current={y.id === veri.yer ? "page" : undefined} className={hapSinifi(y.id === veri.yer)} data-yer={yerSorgusu(y.id) ?? "tumu"}>
              <span className="[overflow-wrap:anywhere]">{y.id === "tumu" ? y.ad : yerAdi(y.id, y.ad)}</span>
              {y.arsiv ? <span className="text-xs opacity-80">({m.arsiv})</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}
      {bolum && !bolum.deneme ? (
        <BolumSuzgeci
          etiket={bm.bolum}
          secili={bolumSorgusu(bolum.secili) ?? "tumu"}
          secenekler={[
            { deger: "tumu", ad: bm.tumu, adres: adres({ bolum: "tumu", sayfa: 1 }) },
            ...bolum.bolumler.map((x) => ({ deger: String(x.id), ad: bolumPayiAdi(x, bm), adres: adres({ bolum: x.id, sayfa: 1 }) })),
            { deger: "yok", ad: bolum.magaza ? magazaBolumleriMetinleri(b.dil).sayilmayan : bm.bolumsuz, adres: adres({ bolum: null, sayfa: 1 }) },
          ]}
        />
      ) : null}
      {seciliYer ? <p className="text-sm text-ink-mute">{dm.aciklama(yerAdi(seciliYer.id, seciliYer.ad))}</p> : null}
      {bolum?.deneme ? (
        <p className="text-sm text-ink-mute" data-deneme-bolum="">
          {bm.deneme}
        </p>
      ) : null}
    </div>
  ) : null;
  return (
    <div className="flex flex-col gap-4" data-stok-ozeti={o.deneme ? "deneme" : "gercek"}>
      {sekmeler}
      {o.deneme ? <Uyari ton="warn">{m.denemeNotu}</Uyari> : null}
      <section className="flex flex-col gap-2 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={m.baslik}>
        <p className="text-sm font-medium text-ink [overflow-wrap:anywhere]" data-kasa-ozeti={o.an}>
          {m.kasaOzeti(an(o.an), m.neden[o.neden] ?? o.neden)}
        </p>
        {sayimBilgisi}
        {o.disarida > 0 ? (
          <p className="text-sm text-ink-mute" data-disarida={o.disarida}>
            {m.disarida(o.disarida)}
          </p>
        ) : null}
        {veri.ozetteOlmayan > 0 ? (
          <p className="text-sm text-ink-mute" data-ozette-olmayan={veri.ozetteOlmayan}>
            {m.ozetteOlmayan(veri.ozetteOlmayan)}
          </p>
        ) : null}
      </section>

      {veri.eksi ? (
        <div className="flex flex-col gap-2" data-eksi-uyarisi={veri.eksi.urun}>
          <Uyari ton="warn">
            {veri.eksi.bekleyen
              ? m.eksiBekleyen(veri.eksi.urun, bekleyenCumlesi(veri.eksi.bekleyen.belgeler, b.dil), veri.eksi.urun - veri.eksi.bekleyen.duzelen, veri.eksi.depoda, veri.eksi.bekleyen.depoyaGelen)
              : m.eksiUyarisi(veri.eksi.urun, veri.eksi.depoda)}
          </Uyari>
          <div className="flex flex-wrap gap-2">
            {suzgec === "eksi" && (veri.yer === null || !veri.yerler.length) ? null : (
              <ButtonLink href={stokOzetiAdresi(MAGAZA_STOK_YOLU, { suzgec: "eksi", yer: null, deneme })} variant="secondary" size="lg">
                {m.eksiListesi}
              </ButtonLink>
            )}
            {veri.eksi.bekleyen ? (
              <ButtonLink href={bekleyenYolu(veri.eksi.bekleyen.belgeler)} variant="secondary" size="lg">
                {bekleyenBagi(veri.eksi.bekleyen.belgeler, b.dil)}
              </ButtonLink>
            ) : null}
            {veri.eksi.depoda ? (
              <ButtonLink href={MAGAZA_DEPO_TRANSFERI_YOLU} variant="secondary" size="lg">
                {m.depoTransferi}
              </ButtonLink>
            ) : null}
          </div>
        </div>
      ) : null}

      {yerSecimi}

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-sayaclar="">
        {(["urun", "kalan", "tukenen", "eksi"] as const).map((x) => (
          <div key={x} className="flex flex-col gap-1 rounded-card bg-panel p-4" data-sayac={x}>
            <dt className="text-sm text-ink-mute">{m.sayac[x]}</dt>
            <dd className={cn("text-2xl font-semibold tabular", x === "eksi" && sayac.eksi > 0 ? "text-bad" : "text-ink")}>{sayi(sayac[x])}</dd>
          </div>
        ))}
      </dl>
      {sayac.bilinmeyen > 0 || sayac.arsiv > 0 ? (
        <p className="text-sm text-ink-mute">{[sayac.bilinmeyen > 0 ? m.bilinmeyenSayisi(sayac.bilinmeyen) : null, sayac.arsiv > 0 ? m.arsivSayisi(sayac.arsiv) : null].filter(Boolean).join(" · ")}</p>
      ) : null}

      {veri.deger ? (
        <section className="flex flex-col gap-1 rounded-card bg-surface p-4 ring-1 ring-line" aria-label={m.degerBaslik} data-stok-degeri={veri.deger.hesaplanamaz ? "" : veri.deger.toplam}>
          <h2 className="text-sm font-semibold text-ink">{m.degerBaslik}</h2>
          <p className="text-2xl font-semibold text-ink tabular [overflow-wrap:anywhere]">{veri.deger.hesaplanamaz ? m.degerYok : fiyatMetni(veri.deger.toplam, b.currency, b.yerel)}</p>
          <p className="text-sm text-ink-mute">{m.degerAciklama}</p>
          {veri.deger.maliyetsiz > 0 ? (
            <p className="text-sm text-ink-soft" data-maliyetsiz={veri.deger.maliyetsiz}>
              {veri.deger.hesaplanamaz ? m.degerHesaplanamaz(veri.deger.hesaplanamaz.urun, veri.deger.hesaplanamaz.adet) : m.maliyetsiz(veri.deger.maliyetsiz)}
            </p>
          ) : null}
          {veri.deger.eksi > 0 ? (
            <p className="text-sm text-ink-soft" data-deger-eksi={veri.deger.eksi}>
              {m.eksiDegerde(veri.deger.eksi)}
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-col gap-3 md:flex-row md:items-end">
        <nav aria-label={m.suzgecEtiket} className="flex flex-wrap gap-1.5" data-durum-suzgeci="">
          {STOK_SUZGECLERI.map((x) => (
            <Link key={x} href={adres({ suzgec: x, sayfa: 1 })} aria-current={x === suzgec ? "page" : undefined} className={hapSinifi(x === suzgec)} data-durum={x}>
              {m.suzgec[x]}
              <span className="text-xs tabular opacity-80">{sayi(x === "tumu" ? sayac.urun : sayac[x])}</span>
            </Link>
          ))}
        </nav>
        <Form action={MAGAZA_STOK_YOLU} role="search" className="flex min-w-0 flex-1 gap-2 md:ml-auto md:max-w-md" data-stok-ara="">
          {suzgec !== "tumu" ? <input type="hidden" name="durum" value={suzgec} /> : null}
          {deneme ? <input type="hidden" name="ozet" value="deneme" /> : null}
          {yerSorgusu(veri.yer) ? <input type="hidden" name="yer" value={yerSorgusu(veri.yer) ?? ""} /> : null}
          {bolum && bolumSorgusu(bolum.secili) ? <input type="hidden" name="bolum" value={bolumSorgusu(bolum.secili) ?? ""} /> : null}
          <label htmlFor="stok-ara" className="sr-only">
            {m.araEtiket}
          </label>
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-mute" aria-hidden="true" />
            <input id="stok-ara" name="q" type="search" enterKeyHint="search" autoComplete="off" defaultValue={q} placeholder={m.araYerTutucu} maxLength={200} className={cn(fieldControl, "h-11 pr-11 pl-10")} />
            {q ? (
              <Link href={adres({ q: "", sayfa: 1 })} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-ink-mute hover:text-ink" aria-label={m.temizle}>
                <X size={16} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
          <Button type="submit" variant="dark" size="lg">
            {m.ara}
          </Button>
        </Form>
      </div>

      <p className="text-sm text-ink-mute" data-liste-toplam={veri.toplam}>
        {m.urunSayisi(veri.toplam)}
      </p>
      {suzgec === "az" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-mute" data-az-aciklama="">
            {m.azAciklama(veri.azVarsayilani.esik)}
          </p>
          {azYazar ? <AzVarsayilani key={veri.azVarsayilani.esik} subeId={veri.sube.id} dil={b.dil} esik={veri.azVarsayilani.esik} /> : null}
        </div>
      ) : null}
      {veri.satirlar.length === 0 ? (
        <EmptyState icon={<Info size={22} aria-hidden="true" />} title={m.bos} description={m.bosAciklama} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line" data-stok-listesi="">
          {veri.satirlar.map((x) => (
            <Satir key={x.id} x={x} b={b} esik={suzgec === "az" || x.azEsigi !== veri.azVarsayilani.esik} bolumsuz={bolum?.secili === null && !bolum.magaza} depo={typeof veri.yer === "number" ? veri.yer : undefined} />
          ))}
        </ul>
      )}

      {veri.sayfaSayisi > 1 ? (
        <nav className="flex items-center justify-between gap-2" aria-label={m.sayfa(veri.sayfa, veri.sayfaSayisi)} data-sayfalama="">
          {veri.sayfa > 1 ? (
            <ButtonLink href={adres({ sayfa: veri.sayfa - 1 })} variant="secondary" size="lg" data-onceki="">
              <ChevronLeft size={18} aria-hidden="true" />
              {m.onceki}
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className="text-sm text-ink-mute tabular" data-sayfa={veri.sayfa}>
            {m.sayfa(veri.sayfa, veri.sayfaSayisi)}
          </span>
          {veri.sayfa < veri.sayfaSayisi ? (
            <ButtonLink href={adres({ sayfa: veri.sayfa + 1 })} variant="secondary" size="lg" data-sonraki="">
              {m.sonraki}
              <ChevronRight size={18} aria-hidden="true" />
            </ButtonLink>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}

/**
 * Bir ürünün satırı: ad (ya da bilinmeyen ürün), rozetler, nitelikler ve kodlar; miktar ve durum; az kalan süzgecinde ve eşiği
 * mağazanınkinden farklı üründe geçen eşik (`esik`); yöneticide değer. `bolumsuz`: miktar Bölümsüz'ünkidir, eksiyse çözümü yazar
 * (`depo`: bölümler arası taşımayı ürünle açan bağlantı)
 */
function Satir({ x, b, esik, bolumsuz, depo }: { x: StokOzetiSatiri; b: Bicim; esik: boolean; bolumsuz: boolean; depo?: number }) {
  const yer = depo === undefined || x.ad === null ? undefined : { depo, urun: x.id };
  const m = stokOzetiMetinleri(b.dil);
  const nitelik = niteliklerOzeti(x.nitelikler);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3" data-stok-satiri={x.id} data-durum={x.durum} data-miktar={x.miktar}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("font-medium break-words", x.ad === null ? "text-ink-soft italic" : "text-ink")}>{x.ad ?? m.bilinmeyen(x.id)}</span>
          {x.arsiv ? <Badge tone="gray">{m.arsiv}</Badge> : null}
        </span>
        {x.ad === null ? <span className="text-xs text-ink-mute">{m.bilinmeyenAciklama}</span> : null}
        {nitelik ? <span className="text-sm text-ink-soft [overflow-wrap:anywhere]">{nitelik}</span> : null}
        {x.sku || x.barkod ? (
          <span className="flex flex-wrap gap-x-3 text-xs break-all text-ink-mute">
            {x.sku ? (
              <span>
                {m.skuKisa} {skuGosterimi(x.sku)}
              </span>
            ) : null}
            {x.barkod ? <span>{x.barkod}</span> : null}
          </span>
        ) : null}
        {x.bolumler ? (
          <span className="text-xs text-ink-soft tabular [overflow-wrap:anywhere]">
            <BolumPaylari paylar={x.bolumler} dil={b.dil} yerel={b.yerel} />
            <EksiBolumsuzNotu paylar={x.bolumler} dil={b.dil} yer={yer} />
          </span>
        ) : x.magaza ? (
          <span className="text-xs text-ink-soft tabular [overflow-wrap:anywhere]">
            <MagazaPaylari d={x.magaza} dil={b.dil} yerel={b.yerel} />
            <MagazaAcikNotu d={x.magaza} dil={b.dil} />
          </span>
        ) : bolumsuz ? (
          <EksiBolumsuzNotu paylar={[{ id: null, ad: "", arsiv: false, miktar: x.miktar }]} dil={b.dil} yer={yer} />
        ) : null}
      </span>
      <span className="flex flex-col items-end gap-1 text-right">
        <span className={cn("font-semibold tabular", x.durum === "eksi" ? "text-bad" : "text-ink")} aria-label={`${m.miktarSutun}: ${miktarMetni(x.miktar, b.yerel)} ${birimAdi(x.satisBirimi, b.dil, true, x.miktar)}`}>
          {miktarMetni(x.miktar, b.yerel)} <span className="text-xs font-normal text-ink-mute">{birimAdi(x.satisBirimi, b.dil, true, x.miktar)}</span>
        </span>
        {x.durum !== "kalan" ? <Badge tone={DURUM_TONU[x.durum]}>{m.durum[x.durum]}</Badge> : null}
        {esik ? (
          <span className="text-xs text-ink-mute tabular" data-satir-esigi={x.azEsigi}>
            {m.satirEsigi(x.azEsigi)}
          </span>
        ) : null}
        {x.deger ? (
          <span className="text-xs text-ink-mute tabular" data-satir-degeri={x.deger.tur === "tutar" ? x.deger.tutar : x.deger.tur}>
            {x.deger.tur === "tutar" ? `${m.degerSutun}: ${fiyatMetni(x.deger.tutar, b.currency, b.yerel)}` : x.deger.tur === "maliyetsiz" ? m.satirMaliyetsiz : m.satirEksi}
          </span>
        ) : null}
      </span>
    </li>
  );
}
