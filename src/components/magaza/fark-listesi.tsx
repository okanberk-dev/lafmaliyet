import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { fieldControl } from "@/components/ui/form";
import { FARK_SUZGECLERI, type FarkSuzgeci } from "@/lib/perakende/sayim-onay";
import { onayMetinleri, sayiYaz, type OnayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import type { FarkListesi as FarkListesiVerisi, FarkSatiri } from "@/server/perakende/stok-belgesi";

/*
 * Fark listesi (KP-48b; yalnız `stok.onay`, incelemeden sonra): ürün (ad, nitelik, barkod), sayılan, beklenen, fark. Süzgeçler,
 * arama ve sayfalar sunucuda (adres: ?suzgec=&ara=&sayfa=): 12.000 satırlık sayımda da sayfaya en çok 50 satır gelir, telefon
 * akıcı kalır (docs/MAGAZA-STOK.md › Bitiş ve onay ekranı › Ölçüm). Telefonda kart, sm ve üstünde tablo. Para değeri yok
 */

export function FarkListesi({ liste, dil, yol }: { liste: FarkListesiVerisi; dil: SubeDili; yol: string }) {
  const om = onayMetinleri(dil);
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
  const aciklama = om.suzgecAciklama[liste.suzgec];
  const suzgecler = FARK_SUZGECLERI.filter((x) => x === "hepsi" || x === liste.suzgec || liste.sayilar[x] > 0);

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
            <span className={cn("tabular-nums", x === liste.suzgec ? "text-on-solid/80" : "text-ink-mute")}>{s(liste.sayilar[x])}</span>
          </Link>
        ))}
      </nav>
      {aciklama ? <p className="text-sm text-ink-mute">{aciklama}</p> : null}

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

      {liste.suzgec === "bilinmeyen" ? (
        <Bilinmeyenler liste={liste} om={om} s={s} />
      ) : liste.satirlar.length === 0 ? (
        <p className="rounded-2xl bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{liste.ara ? om.bosArama : om.bos}</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line sm:hidden" data-fark-kartlari="">
            {liste.satirlar.map((x) => (
              <li key={x.urunId} className="flex flex-col gap-1.5 px-4 py-3" data-fark-satiri={x.urunId}>
                <UrunHucresi x={x} om={om} />
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <Sayi ad={om.sayilan} deger={x.sayilmadi ? "—" : s(x.sayilan)} />
                  <Sayi ad={om.beklenen} deger={x.beklenen == null ? "—" : s(x.beklenen)} />
                  <Sayi ad={om.fark} deger={farkYaz(x, s)} ton={farkTonu(x)} />
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-hidden rounded-2xl bg-surface ring-1 ring-line sm:block">
            <table className="w-full text-sm" data-fark-tablosu="">
              <thead className="bg-sunken text-left text-[13px] text-ink-mute">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    {om.urun}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {om.sayilan}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {om.beklenen}
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    {om.fark}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {liste.satirlar.map((x) => (
                  <tr key={x.urunId} data-fark-satiri={x.urunId}>
                    <td className="px-4 py-2.5 align-top">
                      <UrunHucresi x={x} om={om} />
                    </td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">{x.sayilmadi ? "—" : s(x.sayilan)}</td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">{x.beklenen == null ? "—" : s(x.beklenen)}</td>
                    <td className={cn("px-4 py-2.5 text-right align-top font-semibold tabular-nums", tonSinifi(farkTonu(x)))}>{farkYaz(x, s)}</td>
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

function farkYaz(x: FarkSatiri, s: (n: number) => string): string {
  if (x.fark == null) return "—";
  if (x.fark > 0) return `+${s(x.fark)}`;
  if (x.fark < 0) return `−${s(-x.fark)}`;
  return "0";
}

function UrunHucresi({ x, om }: { x: FarkSatiri; om: OnayMetinleri }) {
  const alt = [x.nitelik, x.barkod ?? x.sku].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-medium break-words text-ink">{x.ad}</span>
      {alt ? <span className="text-xs break-all text-ink-mute">{alt}</span> : null}
      {x.sayilmadi || x.ikiKez || x.kasadaYok || x.hareketGordu || x.kapsamDisi || x.uygulanmadi ? (
        <span className="flex flex-wrap gap-1">
          {x.sayilmadi ? <Badge tone="amber">{om.isaret.sayilmadi}</Badge> : null}
          {x.ikiKez ? <Badge tone="orange">{om.isaret.ikiKez}</Badge> : null}
          {x.kasadaYok ? <Badge tone="gray">{om.isaret.kasadaYok}</Badge> : null}
          {x.hareketGordu ? <Badge tone="blue">{om.isaret.hareket}</Badge> : null}
          {x.kapsamDisi ? <Badge tone="gray">{om.isaret.kapsamDisi}</Badge> : null}
          {x.uygulanmadi ? <Badge tone="red">{om.isaret.uygulanmadi[x.uygulanmadi] ?? om.suzgec.uygulanmadi}</Badge> : null}
        </span>
      ) : null}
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

function Kutu({ deger, ad, veri }: { deger: string; ad: string; veri: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse rounded-2xl bg-surface px-3 py-2.5 ring-1 ring-line" data-ozet={veri}>
      <dt className="text-xs break-words text-ink-mute">{ad}</dt>
      <dd className="text-xl font-semibold text-ink tabular-nums">{deger}</dd>
    </div>
  );
}

function Bilinmeyenler({ liste, om, s }: { liste: FarkListesiVerisi; om: OnayMetinleri; s: (n: number) => string }) {
  if (!liste.bilinmeyenler.length) return <p className="rounded-2xl bg-sunken px-4 py-6 text-center text-sm text-ink-mute">{liste.ara ? om.bosArama : om.bos}</p>;
  return (
    <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl bg-surface ring-1 ring-line" data-bilinmeyenler="">
      {liste.bilinmeyenler.map((x) => (
        <li key={x.barkod} className="flex items-center gap-3 px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1 font-medium break-all text-ink">{x.barkod}</span>
          <span className="shrink-0 text-ink-mute tabular-nums">
            {om.sayilan}: {s(x.sayilan)} · {om.okutma}: {s(x.okutma)}
          </span>
        </li>
      ))}
    </ul>
  );
}
