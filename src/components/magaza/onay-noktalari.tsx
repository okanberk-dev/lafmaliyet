import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Checkbox } from "@/components/ui/form";
import { bekleyenOkutma, gerekenIsaretler, gorunenNoktalar, kasaBekleniyor, noktaIsareti, type BitirNoktalari, type OnayIsareti, type OnayNoktalari } from "@/lib/perakende/onay-noktalari";
import { onayNoktalariMetni } from "@/lib/perakende/onay-noktalari-metin";
import { belgeYolu } from "@/lib/perakende/magaza-ekranlari";
import { kasayiBekleyen, yanitBekleyen, type SonrakiBelge } from "@/lib/perakende/sayim-belgeleri";
import { cihazEtiketi, type NoktaSuzgeci } from "@/lib/perakende/sayim-onay";
import { onayMetinleri } from "@/lib/perakende/sayim-onay-metin";
import type { SayilmayanlarKarari } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";

import type { BelgeSorulari } from "./belge-yaniti";
import { belgeAdiYeriyle, OncekiKayitNotu, stokBelgesiAdi } from "./sayilmayan-notu";
import { Zaman } from "./zaman";

/*
 * "Onaylamadan önce bakın" (docs/MAGAZA-STOK.md; yalnız `stok.onay`, incelemede): onay kartında kararın altında, Onayla'nın
 * üstünde. Yalnız belgede olan noktalar; her biri ne olduğunu, ne yapılacağını, satırlarını ve (gerekiyorsa) işaretini taşır.
 * Hiçbir kutu işaretli gelmez. Neyin işaret istediğini sunucu bilir (src/lib/perakende/onay-noktalari.ts); burası yalnız gösterir
 */
export function OnayNoktalariBlogu({
  noktalar,
  karar,
  isaretli,
  isaretle,
  dil,
  yerel,
  yol,
  onGor,
  isaretOf,
  sorular,
}: {
  noktalar: OnayNoktalari;
  /** Sayılmayanlar için seçim; Sıfırla'nın noktası yalnız o seçiliyken */
  karar: SayilmayanlarKarari | null;
  isaretli: readonly string[];
  isaretle: (isaret: string, secili: boolean) => void;
  dil: SubeDili;
  yerel: string;
  /** Sayımın sayfası: satırlar fark listesinin süzgecinde */
  yol: string;
  /** Bölüm sayımı: satırlar aynı ekranın listesinde, adres değişmez */
  onGor?: (suzgec: GorulenSatirlar) => void;
  /** Bölüm sayımının işaretleri ürünlere de bağlıdır (src/lib/perakende/bolum-onayi.ts) */
  isaretOf?: (ad: OnayIsareti) => string | null;
  /** Sayımdan sonra tamamlanan belgelerin yanıtı; yoksa soru çizilmez */
  sorular?: BelgeSorulari;
}) {
  const m = onayNoktalariMetni[dil];
  const om = onayMetinleri(dil);
  const n = gorunenNoktalar(noktalar, karar);
  if (!n) return null;
  /** İşaret isteyen nokta yoksa kart bilgidir: uyarı rengi de simgesi de yok */
  const uyari = gerekenIsaretler(noktalar, karar).length > 0 || yanitBekleyen(n.sonraki) || kasaBekleniyor(noktalar, karar);
  const kutu = (ad: OnayIsareti, etiket: string) => {
    const isaret = isaretOf ? isaretOf(ad) : noktaIsareti(n, ad);
    return isaret ? <Checkbox label={etiket} checked={isaretli.includes(isaret)} onChange={(e) => isaretle(isaret, e.target.checked)} className="min-h-11 py-1 font-medium" data-onay-isareti={ad} /> : null;
  };
  return (
    <section className={cn("flex flex-col gap-2 rounded-card px-4 py-3 text-sm text-ink", uyari ? "bg-warn-soft" : "bg-sunken")} aria-labelledby="onay-noktalari-baslik" data-onay-noktalari="">
      <h3 id="onay-noktalari-baslik" className="flex items-start gap-2 text-base font-semibold">
        {uyari ? <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> : null}
        {m.baslik}
      </h3>
      {sorular && n.sonraki ? <KopukSoruHatasi sonraki={n.sonraki} sorular={sorular} /> : (sorular?.hata?.uyari ?? null)}
      <ul className="flex flex-col divide-y divide-line-strong">
        {sorular && n.sonraki ? <SoruSatirlari sonraki={n.sonraki} sorular={sorular} dil={dil} yerel={yerel} /> : null}
        {n.azalan ? (
          <Nokta ad="azalan" cumle={m.azalan.cumle(n.azalan.urun, n.azalan.adet)} oneri={m.azalan.oneri}>
            <Satirlar yol={yol} onGor={onGor} suzgec="azalan">
              {m.azalan.gor}
            </Satirlar>
            {kutu("azalan", m.azalan.isaret(n.azalan.urun))}
          </Nokta>
        ) : null}
        {n.artan ? (
          <Nokta ad="artan" cumle={m.artan.cumle(n.artan.urun)}>
            <Satirlar yol={yol} onGor={onGor} suzgec="artan">
              {m.artan.gor}
            </Satirlar>
          </Nokta>
        ) : null}
        {n.bilinmeyen ? (
          <Nokta ad="bilinmeyen" cumle={m.bilinmeyen.cumle(n.bilinmeyen.kod, n.bilinmeyen.adet)} oneri={m.bilinmeyen.oneri}>
            <Satirlar yol={yol} onGor={onGor} suzgec="bilinmeyen">
              {m.bilinmeyen.gor}
            </Satirlar>
            {kutu("bilinmeyen", m.bilinmeyen.isaret(n.bilinmeyen.adet))}
          </Nokta>
        ) : null}
        {n.kasadaYok ? (
          <Nokta ad="kasada_yok" cumle={m.kasadaYok.cumle(n.kasadaYok.urun)} oneri={m.kasadaYok.oneri}>
            <Satirlar yol={yol} onGor={onGor} suzgec="kasada_yok">
              {m.kasadaYok.gor}
            </Satirlar>
            {kutu("kasada_yok", m.kasadaYok.isaret(n.kasadaYok.urun))}
          </Nokta>
        ) : null}
        {n.hesapsiz ? (
          <Nokta ad="hesapsiz" cumle={m.hesapsiz.cumle(n.hesapsiz.urun)} oneri={m.hesapsiz.oneri}>
            <Satirlar yol={yol} onGor={onGor} suzgec="hesapsiz">
              {m.hesapsiz.gor}
            </Satirlar>
            {kutu("hesapsiz", m.hesapsiz.isaret(n.hesapsiz.urun))}
          </Nokta>
        ) : null}
        {n.karisik ? (
          <Nokta ad="karisik" cumle={m.karisik.cumle(n.karisik.urun)} oneri={m.karisik.oneri(n.karisik.urun)}>
            <Satirlar yol={yol} onGor={onGor} suzgec="karisik">
              {m.karisik.gor}
            </Satirlar>
            {kutu("karisik", m.karisik.isaret(n.karisik.urun))}
          </Nokta>
        ) : null}
        {n.sifirla ? (
          <Nokta ad="sifirla" cumle={m.sifirla.cumle(n.sifirla.urun, n.sifirla.adet)} oneri={m.sifirla.oneri}>
            {n.sifirla.sayimlar.length ? (
              <div className="flex flex-wrap items-center gap-x-4">
                <span>{m.sifirla.sayimlar}</span>
                {n.sifirla.sayimlar.map((x) => (
                  <Link key={x.id} href={belgeYolu("sayim", x.id)} className={BAGLANTI} data-nokta-belgesi={x.id}>
                    {m.sifirla.sayim(belgeAdiYeriyle(x, dil), x.urun)}
                  </Link>
                ))}
              </div>
            ) : null}
            <Satirlar yol={yol} onGor={onGor} suzgec="sayilmayan">
              {m.sifirla.gor}
            </Satirlar>
            {kutu("sifirla", m.sifirla.isaret(n.sifirla.urun))}
          </Nokta>
        ) : null}
        {n.sifirlaBekler ? <Nokta ad="sifirla_bekler" cumle={m.sifirlaBekler} /> : null}
        {n.telefon ? (
          <Nokta ad="telefon" cumle={m.telefon.cumle(n.telefon.length)} oneri={m.telefon.oneri}>
            <ul className="flex flex-col gap-1">
              {n.telefon.map((x) => (
                <li key={`${x.kisi}:${x.cihaz}`} data-bekleyen-telefon={x.cihaz}>
                  {[x.kisi, cihazEtiketi(x, om.kasa, om.telefon)].filter(Boolean).join(" · ")}: {om.kuyruktaBekleyen(x.kuyrukta)}, {om.sonTemas.toLocaleLowerCase(dil)} <Zaman iso={x.sonTemas} yerel={yerel} />
                </li>
              ))}
            </ul>
            {kutu("telefon", m.telefon.isaret(bekleyenOkutma(n.telefon)))}
          </Nokta>
        ) : null}
        {n.yolda ? (
          <Nokta ad="yolda" cumle={m.yolda.cumle(n.yolda.sayi)}>
            <div className="flex flex-wrap gap-x-4">
              {n.yolda.belgeler.map((x) => (
                <Link key={x.id} href={belgeYolu(x.tur, x.id)} className={BAGLANTI} data-nokta-belgesi={x.id}>
                  {stokBelgesiAdi(x.tur, x.id, dil)}
                </Link>
              ))}
            </div>
          </Nokta>
        ) : null}
      </ul>
    </section>
  );
}

/**
 * Bölüm sayımının soruları: yanıt her rakamı değiştirdiği için onayın ilk kutusudur, öbür seçimler ondan sonra gelir
 * (bolum-onay-paneli.tsx). Yanıtı reddedilen belge artık sorulmuyorsa yalnız hata yazar
 */
export function BolumBelgeSorulari({ sonraki, sorular, dil, yerel }: { sonraki: readonly SonrakiBelge[]; sorular: BelgeSorulari; dil: SubeDili; yerel: string }) {
  const m = onayNoktalariMetni[dil].sonraki.bolum;
  if (!sonraki.length) return sorular.hata?.uyari ?? null;
  const yanitsiz = yanitBekleyen(sonraki);
  const baslik = m.baslik(sonraki.length, !!yanitsiz);
  return (
    <section className={cn("flex flex-col gap-2 rounded-card px-4 py-3 text-sm text-ink", yanitsiz || kasayiBekleyen(sonraki) ? "bg-warn-soft" : "bg-sunken")} aria-label={baslik} data-onay-kutusu="sonraki">
      <div>
        <h3 className="text-base font-semibold">{baslik}</h3>
        <p className="text-ink-soft">{m.aciklama}</p>
      </div>
      <KopukSoruHatasi sonraki={sonraki} sorular={sorular} />
      <ul className="flex flex-col divide-y divide-line-strong">
        <SoruSatirlari sonraki={sonraki} sorular={sorular} dil={dil} yerel={yerel} />
      </ul>
    </section>
  );
}

/** Yanıtı reddedilen belge artık sorulmuyorsa hatası soruların üstünde yazar */
const KopukSoruHatasi = ({ sonraki, sorular }: { sonraki: readonly SonrakiBelge[]; sorular: BelgeSorulari }) => (sorular.hata && !sonraki.some((x) => x.id === sorular.hata?.belge) ? sorular.hata.uyari : null);

function SoruSatirlari({ sonraki, sorular, dil, yerel }: { sonraki: readonly SonrakiBelge[]; sorular: BelgeSorulari; dil: SubeDili; yerel: string }) {
  return sonraki.map((x) => (
    <BelgeSorusu key={x.id} x={x} dil={dil} yerel={yerel} yanit={sorular.yazilan?.belge === x.id ? sorular.yazilan.icinde : x.icinde} kapali={sorular.kapali} hata={sorular.hata?.belge === x.id ? sorular.hata.uyari : null} yanitla={(icinde) => sorular.yanitla(x.id, icinde)} />
  ));
}

/** Ürünler okutulduktan sonra tamamlanan belge: malın sayılan adetlerde olup olmadığını yalnız onaylayan bilir, seçili gelmez */
function BelgeSorusu({ x, dil, yerel, yanit, kapali, hata, yanitla }: { x: SonrakiBelge; dil: SubeDili; yerel: string; yanit: boolean | null; kapali: boolean; hata: ReactNode; yanitla: (icinde: boolean) => void }) {
  const m = onayNoktalariMetni[dil].sonraki;
  // Bölüm sayımında çıkan malın "Evet"i öbür yanıttır: sayılmadan önce, sayılan bölümlerden çıktı
  const ters = !!x.bolumde && !x.giris;
  const sm = !x.bolumde ? { soru: m.soru, ...m[x.giris ? "giris" : "cikis"] } : x.giris ? { soru: m.soru, ...m.giris, hayir: m.bolum.gelisHayir, hayirAciklama: m.bolum.gelisHayirAciklama } : m.bolum.cikis;
  const fazla = x.urun - x.ornekler.length;
  const kasada = !!kasayiBekleyen([{ ...x, icinde: yanit }]);
  const aciklama = (genel: string, disarida = 0) => (disarida ? [...(disarida < x.urun ? [genel] : []), (x.bolumde ? m.bolum.bastan : m.disarida)(disarida, x.urun)].join(" ") : genel);
  const secenek = (icinde: boolean, ad: string, aciklama: string) => (
    <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-card bg-surface px-4 py-3 ring-1 ring-line has-[:checked]:bg-accent-soft has-[:checked]:ring-accent has-[:focus-visible]:ring-2">
      <input type="radio" name={`sonraki-belge-${x.id}`} checked={yanit === icinde} aria-disabled={kapali || undefined} onChange={() => (kapali ? undefined : yanitla(icinde))} className="mt-1 size-5 accent-[var(--color-accent)]" data-belge-yaniti={`${x.id}:${icinde !== ters ? "evet" : "hayir"}`} />
      <span className="min-w-0">
        <span className="block font-medium">{ad}</span>
        <span className="block text-ink-soft">{aciklama}</span>
      </span>
    </label>
  );
  return (
    <li className="flex flex-col gap-2 py-3 [overflow-wrap:anywhere] first:pt-1 last:pb-0" data-onay-noktasi="sonraki" data-sonraki-belge={x.id}>
      <p className="font-medium">
        {m.cumle(stokBelgesiAdi(x.tur, x.id, dil), x.urun, x.adet, x.giris)} <Zaman iso={x.an} yerel={yerel} />
      </p>
      <ul className="flex flex-col gap-1">
        {x.ornekler.map((o, i) => (
          <li key={i}>{m.satir(o.ad, o, x.giris, x.bolumde)}</li>
        ))}
        {fazla > 0 ? <li>{m.fazla(fazla)}</li> : null}
      </ul>
      <Link href={belgeYolu(x.tur, x.id)} className={cn(BAGLANTI, "self-start")} data-nokta-belgesi={x.id}>
        {stokBelgesiAdi(x.tur, x.id, dil)}
      </Link>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">{sm.soru}</legend>
        {secenek(!ters, sm.evet, [aciklama(sm.evetAciklama, x.disarida?.[ters ? "hayir" : "evet"]), ...(x.gelipGecen ? [m.giris.gelipGecen] : [])].join(" "))}
        {secenek(ters, sm.hayir, aciklama(sm.hayirAciklama, x.disarida?.[ters ? "evet" : "hayir"]))}
      </fieldset>
      {hata}
      {kasada ? (
        <p className="text-ink" data-belge-kasada={x.id}>
          {m.bekliyor}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Bitir penceresinin kısa hâli (yalnız onaylayana; sayanın yanıtında veri yok): stoğu azalacak ürünler, önceki sayının yerine
 * geçenler ve yoldaki belgeler. Uyarır, engellemez: saymaya devam etmenin en kolay anı bitirmeden öncedir
 */
export function BitirNoktalariKarti({ n, dil, yerel }: { n: BitirNoktalari; dil: SubeDili; yerel: string }) {
  const m = onayNoktalariMetni[dil];
  const fazla = n.azalan ? n.azalan.urun - n.azalan.ornekler.length : 0;
  return (
    <section className={cn("flex flex-col gap-2 rounded-card px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]", n.azalan ? "bg-warn-soft" : "bg-sunken")} aria-labelledby="bitir-noktalari-baslik" data-bitir-noktalari="">
      <h3 id="bitir-noktalari-baslik" className="font-semibold">
        {m.bitir.baslik}
      </h3>
      {n.azalan ? (
        <div className="flex flex-col gap-1" data-bitir-noktasi="azalan">
          <p>{m.bitir.azalan(n.azalan.urun, n.azalan.adet)}</p>
          <ul className="flex flex-col gap-1">
            {n.azalan.ornekler.map((x, i) => (
              <li key={i}>
                <span className="block font-medium">{m.bitir.satir(x.ad, x.stok, x.sayilan)}</span>
                <OncekiKayitNotu x={x.onceki} dil={dil} yerel={yerel} baglantisiz />
              </li>
            ))}
            {fazla > 0 ? <li>{m.bitir.fazla(fazla)}</li> : null}
          </ul>
        </div>
      ) : null}
      {n.artan ? <p data-bitir-noktasi="artan">{m.artan.cumle(n.artan.urun)}</p> : null}
      {(n.azalan || n.artan) && n.an ? (
        <p className="text-ink-soft">
          {m.bitir.bildirim} <Zaman iso={n.an} yerel={yerel} />
        </p>
      ) : null}
      {n.yolda ? (
        <p data-bitir-noktasi="yolda">
          {m.yolda.cumle(n.yolda.sayi)} {n.yolda.belgeler.map((x) => stokBelgesiAdi(x.tur, x.id, dil)).join(", ")}
        </p>
      ) : null}
    </section>
  );
}

const BAGLANTI = "inline-flex min-h-11 items-center font-medium text-accent-ink underline underline-offset-2";

function Nokta({ ad, cumle, oneri, children }: { ad: string; cumle: string; oneri?: string; children?: ReactNode }) {
  return (
    <li className="flex flex-col items-start gap-1 py-3 [overflow-wrap:anywhere] first:pt-1 last:pb-0" data-onay-noktasi={ad}>
      <p className="font-medium">{cumle}</p>
      {oneri ? <p>{oneri}</p> : null}
      {children}
    </li>
  );
}

export type GorulenSatirlar = NoktaSuzgeci | "bilinmeyen" | "kasada_yok" | "sayilmayan";

function Satirlar({ yol, onGor, suzgec, children }: { yol: string; onGor?: (suzgec: GorulenSatirlar) => void; suzgec: GorulenSatirlar; children: ReactNode }) {
  if (onGor)
    return (
      <button type="button" onClick={() => onGor(suzgec)} className={cn(BAGLANTI, "cursor-pointer")} data-nokta-satirlari={suzgec}>
        {children}
      </button>
    );
  return (
    <Link href={`${yol}?suzgec=${suzgec}#fark`} className={BAGLANTI} data-nokta-satirlari={suzgec}>
      {children}
    </Link>
  );
}
