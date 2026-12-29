import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { barkodDuzeltmeMetinleri } from "@/lib/perakende/barkod-duzeltme-metin";
import { skuGosterimi } from "@/lib/perakende/katalog";
import { satirdakiFark, type SatirNotu } from "@/lib/perakende/sayilmayan-satir";
import { FARK_SUZGECLERI, penceredeMaliyetsizAdet, type FarkSuzgeci } from "@/lib/perakende/sayim-onay";
import { degerYaz, farkDegeriniYaz, onayMetinleri, sayiYaz, type DegerMetni, type DegerParasi, type OnayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import { farkYaz as isaretliYaz, sayimToplaMetinleri } from "@/lib/perakende/sayim-topla-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import type { FarkListesi as FarkListesiVerisi, FarkSatiri } from "@/server/perakende/stok-belgesi";

import { OncekiKayitNotu, SayilmayanNotu } from "./sayilmayan-notu";
import { UrunEkleBaglantisi } from "./urun-ekle-baglantisi";

/*
 * Fark listesi (KP-48b; yalnız `stok.onay`, incelemeden sonra): ürün (ad, nitelik, barkod), sayılan, beklenen, fark. Süzgeçler,
 * arama ve sayfalar sunucuda (adres: ?suzgec=&ara=&sayfa=): 12.000 satırlık sayımda da sayfaya en çok 50 satır gelir, telefon
 * akıcı kalır (docs/MAGAZA-STOK.md › Bitiş ve onay ekranı › Ölçüm). Telefonda kart, sm ve üstünde tablo.
 *
 * Farkın para değeri (KP-24b) YALNIZ yöneticide: veri katmanı müdürün yanıtına değer koymaz, bu bileşen de değeri yalnız
 * `liste.ozet.deger` ve `para` varken çizer (özette eksiğin, fazlanın ve net değer; tabloda sütun, kartta satır). Müdürün ve
 * personelin ekranı değersiz haliyle aynı
 *
 * Önceki sayımların toplamasında (`liste.toplama`) sayılan ve beklenen yerine bölümlerin toplamı, sonra çıkan ve gelen, yeni toplam
 */

export function FarkListesi({ liste, dil, yol, para, urunEkle = false, notlar, yerel = dil === "en" ? "en-GB" : "tr-TR" }: { liste: FarkListesiVerisi; dil: SubeDili; yol: string; para?: DegerParasi; urunEkle?: boolean; /** Sayılmayan satırların açıklamaları */ notlar?: ReadonlyMap<number, SatirNotu>; /** Tarihlerin biçimi */ yerel?: string }) {
  const om = onayMetinleri(dil);
  const deger = liste.ozet.deger && para ? { ...liste.ozet.deger, para, metin: farkDegeriniYaz(liste.ozet.deger, para, om.deger) } : null;
  const tm = sayimToplaMetinleri(dil).belge;
  /** Farktan önceki sütunlar */
  const sutunlar: readonly { ad: string; deger: (x: FarkSatiri) => string }[] = liste.toplama
    ? [
        { ad: tm.bolumde, deger: (x) => s(x.sayilan) },
        { ad: tm.sonra, deger: (x) => (x.toplama?.sonra == null ? "—" : isaretliYaz(x.toplama.sonra, dil)) },
        { ad: tm.toplam, deger: (x) => (x.toplama?.toplam == null ? "—" : s(x.toplama.toplam)) },
      ]
    : [
        { ad: om.sayilan, deger: (x) => (x.sayilmadi ? "—" : s(x.sayilan)) },
        { ad: om.beklenen, deger: (x) => (x.beklenen == null ? "—" : s(x.beklenen)) },
      ];
  const s = (n: number) => sayiYaz(n, dil);
  const adres = (d: { suzgec?: FarkSuzgeci; ara?: string; sayfa?: number }) => {
    const q = new URLSearchParams();
    const suzgec = d.suzgec ?? liste.suzgec;
    const ara = d.ara ?? liste.ara;
    if (suzgec !== "hepsi") q.set("suzgec", suzgec);
    if (ara) q.set("ara", ara);
    if (d.sayfa && d.sayfa > 1) q.set("sayfa", String(d.sayfa));
    const t = q.toString();
    return `${yol}${t ? `?${t}` : ""}#fark`;
  };
  const sayfaSayisi = Math.max(1, Math.ceil(liste.toplam / liste.boy));
  const bas = liste.toplam ? (liste.sayfa - 1) * liste.boy + 1 : 0;
  const son = Math.min(liste.toplam, liste.sayfa * liste.boy);
  const aciklama = liste.bilinmeyenHali ? om.bilinmeyenAciklama[liste.bilinmeyenHali] : om.suzgecAciklama[liste.suzgec];
  const suzgecler = FARK_SUZGECLERI.filter((x) => x === "hepsi" || x === liste.suzgec || (liste.sayilar[x] ?? 0) > 0);

  return (
    <section id="fark" className="flex scroll-mt-20 flex-col gap-3" aria-labelledby="fark-baslik" data-fark-listesi="">
      <h2 id="fark-baslik" className="text-base font-semibold text-ink">
        {om.farkBaslik}
      </h2>

      <dl className="grid grid-cols-3 gap-2" data-fark-ozeti="">
        <Kutu deger={s(liste.ozet.farkOlan)} ad={om.ozet.farkOlan} veri="fark-olan" />
        <Kutu deger={s(liste.ozet.eksik)} ad={om.ozet.eksik} veri="eksik" />
        <Kutu deger={s(liste.ozet.fazla)} ad={om.ozet.fazla} veri="fazla" />
      </dl>
      {deger ? (
        <section className="flex flex-col gap-2" aria-label={om.deger.baslik} data-fark-degeri={deger.net}>
          <dl className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
            <Kutu deger={deger.metin.eksik} ad={om.deger.eksik} veri="eksik-deger" ton={deger.eksik > 0 ? "eksik" : "yok"} />
            <Kutu deger={deger.metin.fazla} ad={om.deger.fazla} veri="fazla-deger" ton={deger.fazla > 0 ? "fazla" : "yok"} />
            <Kutu deger={deger.metin.net} ad={om.deger.net} veri="net-deger" ton="yok" />
          </dl>
          <p className="text-sm text-ink-mute">{om.deger.not}</p>
          {deger.maliyetsiz > 0 ? (
            <p className="text-sm text-ink-soft" data-fark-maliyetsiz={deger.maliyetsiz}>
              {om.deger.maliyetsiz(deger.maliyetsiz, penceredeMaliyetsizAdet(deger, null))}
            </p>
          ) : null}
        </section>
      ) : null}

      <nav className="-mx-1 flex flex-wrap gap-1.5 px-1" aria-label={om.farkBaslik} data-fark-suzgecleri="">
        {suzgecler.map((x) => (
          <Link
            key={x}
            href={adres({ suzgec: x, sayfa: 1 })}
            scroll={false}
            aria-current={x === liste.suzgec ? "page" : undefined}
            data-suzgec={x}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] ring-1 ring-inset",
              x === liste.suzgec ? "bg-ink text-on-solid ring-ink" : "bg-surface text-ink ring-line-strong hover:bg-sunken",
            )}
          >
            {om.suzgec[x]}
            <span className={cn("tabular-nums", x === liste.suzgec ? "text-on-solid/80" : "text-ink-mute")}>{s(liste.sayilar[x] ?? 0)}</span>
          </Link>
        ))}
      </nav>
      {aciklama ? (
        <p className="text-sm text-ink-mute" data-suzgec-aciklamasi={liste.bilinmeyenHali}>
          {aciklama}
        </p>
      ) : null}
      {liste.taninan ? (
        <p className="text-sm font-medium text-ink" data-taninan-barkodlar={liste.taninan}>
          {om.bilinmeyenTaninan(liste.taninan, liste.sayilar.bilinmeyen ?? 0)}
        </p>
      ) : null}

      <form action={yol} method="get" className="flex flex-wrap items-end gap-2" role="search" data-fark-arama="">
        {liste.suzgec !== "hepsi" ? <input type="hidden" name="suzgec" value={liste.suzgec} /> : null}
        <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
          <span className="text-[13px] font-medium text-ink-soft">{om.ara}</span>
          <input type="search" name="ara" defaultValue={liste.ara} maxLength={80} placeholder={om.araYerTutucu} autoComplete="off" className={cn(fieldControl, "h-11")} />
        </label>
        <button type="submit" className={buttonClass("secondary", "lg")}>
          <Search size={16} aria-hidden="true" />
          {om.araDugme}
        </button>
        {liste.ara ? (
          <Link href={adres({ ara: "", sayfa: 1 })} scroll={false} className={buttonClass("ghost", "lg")}>
            {om.temizle}
          </Link>
        ) : null}
      </form>

      {liste.suzgec !== "bilinmeyen" && liste.satirlar.length && liste.belge.durum === "incelemede" && !liste.toplama ? (
        <p className="text-sm text-ink-mute" data-barkod-duzelt-notu="urun">
          {barkodDuzeltmeMetinleri(dil).urun.sayimKapali(om.saymayaDevam)}
        </p>
      ) : null}
      {liste.suzgec === "bilinmeyen" ? (
        <>
          {liste.bilinmeyenler.length && liste.belge.durum === "incelemede" ? (
            <p className="text-sm text-ink-mute" data-barkod-duzelt-notu="">
              {barkodDuzeltmeMetinleri(dil).sayimKapali(om.saymayaDevam)}
            </p>
          ) : null}
          <Bilinmeyenler liste={liste} om={om} s={s} ekleDili={urunEkle ? dil : null} />
        </>
      ) : liste.satirlar.length === 0 ? (
        <p className="rounded-card bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{liste.ara ? om.bosArama : om.bos}</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface ring-1 ring-line sm:hidden" data-fark-kartlari="">
            {liste.satirlar.map((x) => (
              <li key={x.urunId} className="flex flex-col gap-1.5 px-4 py-3" data-fark-satiri={x.urunId}>
                <UrunHucresi x={x} om={om} dil={dil} not={notlar?.get(x.urunId)} yerel={yerel} />
                <div className={cn("grid gap-2 text-sm", liste.toplama ? "grid-cols-[repeat(4,auto)]" : "grid-cols-3")}>
                  {sutunlar.map((y) => (
                    <Sayi key={y.ad} ad={y.ad} deger={y.deger(x)} />
                  ))}
                  <Sayi ad={om.fark} deger={farkYaz(satirdakiFark(liste.belge, x), s)} ton={farkTonu(x)} />
                </div>
                {deger ? (
                  <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm" data-satir-degeri="">
                    <span className="text-xs text-ink-mute">{om.deger.sutun}</span>
                    <span className={cn("font-semibold tabular-nums [overflow-wrap:anywhere]", tonSinifi(degerTonu(x)))}>{satirDegeriYaz(x, deger.para, om)}</span>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-hidden rounded-card bg-surface ring-1 ring-line sm:block">
            <table className="w-full text-sm" data-fark-tablosu="">
              <thead className="bg-sunken text-left text-[13px] text-ink-mute">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    {om.urun}
                  </th>
                  {sutunlar.map((y) => (
                    <th key={y.ad} scope="col" className="px-3 py-2 text-right font-medium">
                      {y.ad}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {om.fark}
                  </th>
                  {deger ? (
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      {om.deger.sutun}
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {liste.satirlar.map((x) => (
                  <tr key={x.urunId} data-fark-satiri={x.urunId}>
                    <td className="px-4 py-2.5 align-top">
                      <UrunHucresi x={x} om={om} dil={dil} not={notlar?.get(x.urunId)} yerel={yerel} />
                    </td>
                    {sutunlar.map((y) => (
                      <td key={y.ad} className="px-3 py-2.5 text-right align-top tabular-nums">
                        {y.deger(x)}
                      </td>
                    ))}
                    <td className={cn("px-4 py-2.5 text-right align-top font-semibold tabular-nums", tonSinifi(farkTonu(x)))}>{farkYaz(satirdakiFark(liste.belge, x), s)}</td>
                    {deger ? (
                      <td className={cn("px-4 py-2.5 text-right align-top font-semibold whitespace-nowrap tabular-nums", tonSinifi(degerTonu(x)))} data-satir-degeri="">
                        {satirDegeriYaz(x, deger.para, om)}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {liste.toplam > liste.boy ? (
        <nav className="flex flex-wrap items-center justify-between gap-2" aria-label={om.sayfa(liste.sayfa, sayfaSayisi)} data-fark-sayfalar="">
          <span className="text-sm text-ink-mute tabular-nums">{om.satirAraligi(bas, son, liste.toplam)}</span>
          <span className="flex gap-2">
            {liste.sayfa > 1 ? (
              <Link href={adres({ sayfa: liste.sayfa - 1 })} scroll={false} className={buttonClass("secondary", "lg")} rel="prev">
                <ChevronLeft size={16} aria-hidden="true" />
                {om.onceki}
              </Link>
            ) : null}
            {liste.sayfa < sayfaSayisi ? (
              <Link href={adres({ sayfa: liste.sayfa + 1 })} scroll={false} className={buttonClass("secondary", "lg")} rel="next" data-sonraki-sayfa="">
                {om.sonraki}
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            ) : null}
          </span>
        </nav>
      ) : null}
    </section>
  );
}

type Ton = "eksik" | "fazla" | "yok";

function farkTonu(x: FarkSatiri): Ton {
  if (x.sayilmadi || x.fark == null || x.fark === 0) return "yok";
  return x.fark < 0 ? "eksik" : "fazla";
}

function tonSinifi(t: Ton): string {
  return t === "eksik" ? "text-bad" : t === "fazla" ? "text-good" : "text-ink-mute";
}

function farkYaz(fark: number | null, s: (n: number) => string): string {
  if (fark == null) return "—";
  if (fark > 0) return `+${s(fark)}`;
  if (fark < 0) return `−${s(-fark)}`;
  return "0";
}

/** Satırın değerinin tonu: eksik kırmızı, fazla yeşil; maliyetsiz ve değere girmeyen soluk */
function degerTonu(x: FarkSatiri): Ton {
  const d = x.deger;
  if (!d || d.tur !== "tutar" || d.tutar === 0) return "yok";
  return d.tutar < 0 ? "eksik" : "fazla";
}

/** Satırın değeri: işaretli tutar, "Maliyet yok" ya da (değere girmeyen satırda) "—" */
function satirDegeriYaz(x: FarkSatiri, para: DegerParasi, om: OnayMetinleri): string {
  const d = x.deger;
  if (!d || d.tur === "yok") return "—";
  if (d.tur === "maliyetsiz") return om.deger.satirMaliyetsiz;
  return degerYaz(d.tutar, para, true);
}

function UrunHucresi({ x, om, dil, not, yerel }: { x: FarkSatiri; om: OnayMetinleri; dil: SubeDili; not?: SatirNotu; yerel: string }) {
  const yazilmadi = !!x.toplama && x.karar === "ret";
  const bolumler = x.toplama?.bolumler ?? x.bolumler ?? [];
  const alt = [x.nitelik, x.barkod ?? (x.sku ? skuGosterimi(x.sku) : null)].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-medium break-words text-ink">{x.ad}</span>
      {alt ? <span className="text-xs break-all text-ink-mute">{alt}</span> : null}
      {bolumler.length ? (
        <span className="text-xs text-ink [overflow-wrap:anywhere]" data-satirin-bolumleri="">
          {bolumler.map(([ad, n]) => `${ad}: ${sayiYaz(n, dil)}`).join(" · ")}
        </span>
      ) : null}
      {yazilmadi || x.sayilmadi || x.ikiKez || x.kasadaYok || x.hareketGordu || x.kapsamDisi || x.uygulanmadi ? (
        <span className="flex flex-wrap gap-1">
          {x.sayilmadi ? <Badge tone="amber">{om.isaret.sayilmadi}</Badge> : null}
          {x.ikiKez ? <Badge tone="orange">{om.isaret.ikiKez}</Badge> : null}
          {x.kasadaYok ? <Badge tone="gray">{om.isaret.kasadaYok}</Badge> : null}
          {yazilmadi ? <Badge tone="gray">{sayimToplaMetinleri(dil).belge.yazilmadi}</Badge> : null}
          {x.hareketGordu ? <Badge tone="blue">{om.isaret.hareket}</Badge> : null}
          {x.kapsamDisi ? <Badge tone="gray">{om.isaret.kapsamDisi}</Badge> : null}
          {x.uygulanmadi ? <Badge tone="red">{om.isaret.uygulanmadi[x.uygulanmadi] ?? om.suzgec.uygulanmadi}</Badge> : null}
        </span>
      ) : null}
      <SayilmayanNotu not={not} dil={dil} />
      {x.onceki ? <OncekiKayitNotu x={x.onceki} dil={dil} yerel={yerel} /> : null}
    </div>
  );
}

function Sayi({ ad, deger, ton = "yok" }: { ad: string; deger: string; ton?: Ton }) {
  return (
    <span className="flex flex-col">
      <span className="text-xs text-ink-mute">{ad}</span>
      <span className={cn("font-semibold tabular-nums", ton === "yok" ? "text-ink" : tonSinifi(ton))}>{deger}</span>
    </span>
  );
}

function Kutu({ deger: d, ad, veri, ton }: { deger: string | DegerMetni; ad: string; veri: string; ton?: Ton }) {
  const { metin: deger, bilinmez } = typeof d === "string" ? { metin: d, bilinmez: false } : d;
  return (
    <div className="flex min-w-0 flex-col-reverse rounded-card bg-surface px-3 py-2.5 ring-1 ring-line" data-ozet={veri}>
      <dt className="text-xs break-words text-ink-mute">{ad}</dt>
      {/* Ton yalnız değer kutularında (yönetici); adet kutuları bugünkü sınıfla. "hesaplanamadı" rakam değildir: küçük yazılır */}
      <dd className={bilinmez ? "text-sm font-medium text-ink-soft" : ton ? cn("text-xl font-semibold tabular-nums [overflow-wrap:anywhere]", ton === "yok" ? "text-ink" : tonSinifi(ton)) : "text-xl font-semibold text-ink tabular-nums"}>{deger}</dd>
    </div>
  );
}

/** `ekleDili`: katalog.yonet sahibinde "Ürün ekle" bağlantısının dili, yoksa null */
function Bilinmeyenler({ liste, om, s, ekleDili }: { liste: FarkListesiVerisi; om: OnayMetinleri; s: (n: number) => string; ekleDili: SubeDili | null }) {
  if (!liste.bilinmeyenler.length) return <p className="rounded-card bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{liste.ara ? om.bosArama : om.bos}</p>;
  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line" data-bilinmeyenler="">
      {liste.bilinmeyenler.map((x) => (
        <li key={x.barkod} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1 basis-40">
            <span className="block font-medium break-all text-ink">{x.barkod}</span>
            {x.urun ? (
              <span className="block text-[13px] text-ink-soft [overflow-wrap:anywhere]" data-artik-urunlerde="">
                {om.bilinmeyenUrunu(x.urun.ad, x.urun.arsiv, x.urun.adetsiz)}
              </span>
            ) : null}
          </span>
          <span className="shrink-0 text-ink-mute tabular-nums">
            {om.sayilan}: {s(x.sayilan)} · {om.okutma}: {s(x.okutma)}
          </span>
          {ekleDili && !x.urun ? <UrunEkleBaglantisi barkod={x.barkod} dil={ekleDili} /> : null}
        </li>
      ))}
    </ul>
  );
}
