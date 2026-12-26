import { Banknote, CalendarClock, CreditCard, ListChecks, ShoppingBag } from "lucide-react";
import type { ReactNode } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import type { SalesLine } from "@/lib/calc/types";
import { type Dil, magazaYereli } from "@/lib/dil";
import { magazaSatisDurumu, magazaSatisGruplari } from "@/lib/perakende/satis-gruplari";
import { elleSatirNotu, magazaSatisMetinleri } from "@/lib/perakende/satislar-metin";
import { ALT_BIRIM } from "@/lib/perakende/katalog";
import { miktarMetni } from "@/lib/perakende/urun-ekrani";
import { fiyatMetni } from "@/lib/perakende/urun-metin";
import { ulkeOf } from "@/lib/sube-tipi";
import type { YabanciKartKomisyonu } from "@/lib/yabanci-rapor";
import { magazaDili } from "@/server/dil";
import { satisUrunleri } from "@/server/perakende/satis-urunleri";

import { MagazaSatisTablosu } from "./magaza-satis-tablosu";

/** Mağazanın Satışlar başlığı; ayın satırları okunurken `actions`suz çizilir (page.tsx) */
export function MagazaSatisBasligi({ dil, actions }: { dil: Dil; actions?: ReactNode }) {
  const m = magazaSatisMetinleri(dil);
  return <PageHeader title={m.baslik} path="/panel/satislar" dil={dil} description={m.aciklama} more={m.nasil} actions={actions} />;
}

/**
 * Yurt dışı mağazasının Satışlar'ı (docs/PARA-BICIMI.md › Mağazanın Satışlar'ı): satırlar AsilPOS'un gün sonlarından, perakende
 * ürün kimliğine göre toplanır (src/lib/perakende/satis-gruplari.ts); kimliksiz kalan "Bağsız satırlar" bölümünde. Elle satır
 * eklenmez: geçiş günü boşken satır yerine kurulumu söyleyen boş durum. O zaman kasa raporlarından gelenler yine çizilir: kart
 * komisyonu ve, elle ya da raporlardan değeri varsa, ay bilgisi formu (`ayBilgisi`). Önceden elle yazılmış satır bağsız
 * bölümde durur ve silinebilir; notu ayın durumuna göre (elleSatirNotu). Metinler ve sayı biçimi mağaza ekranlarının dilinde;
 * form kafeyle ortaktır, dilini buradaki dil kökünden alır (ay-bilgisi-metin.ts)
 */
export async function MagazaSatislari({
  sube,
  aylar,
  month,
  gecisGunu,
  satirlar,
  toplam,
  komisyon,
  oranBiliniyor,
  ayBilgisi,
  ayBilgisiVar,
  gecisUrl,
}: {
  sube: { id: string; name: string; country?: string | null; currency?: string | null; locale?: string | null };
  aylar: string[];
  month: string;
  gecisGunu: string | null;
  satirlar: readonly SalesLine[];
  toplam: { qty: number; revenue: number };
  komisyon: YabanciKartKomisyonu | null;
  /** Ülkenin KDV oranı biliniyor: KDV hariç ciro ve kâr Genel bakış'ta ve Gelir-gider'de var */
  oranBiliniyor: boolean;
  ayBilgisi: ReactNode;
  /** Ayın elle ya da kasa raporlarından gelen bir değeri var */
  ayBilgisiVar: boolean;
  /** Geçiş gününün girildiği yer (şubenin konsol sayfası); yalnız asıl yöneticide, öbüründe null: kimden isteyeceği yazar */
  gecisUrl: string | null;
}) {
  const dil = await magazaDili(sube);
  const m = magazaSatisMetinleri(dil);
  const yerel = magazaYereli(dil, sube);
  const currency = sube.currency ?? ulkeOf(sube.country).paraBirimi;
  const tutar = (n: number) => fiyatMetni(n * ALT_BIRIM, currency, yerel);
  const tarih = (gun: string, bicim: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(dil === "tr" ? "tr-TR" : yerel, { ...bicim, timeZone: "UTC" }).format(new Date(`${gun}T00:00:00Z`));
  const durum = magazaSatisDurumu(month, gecisGunu);
  const { cesitler, bagsiz } = magazaSatisGruplari(satirlar, await satisUrunleri(sube.id, satirlar));
  const satirVar = satirlar.length > 0;
  const sayac = durum !== "gecis-yok" || satirVar;
  const gecisMetni = gecisGunu === null ? null : tarih(gecisGunu, { day: "numeric", month: "long", year: "numeric" });
  const elleNotu = bagsiz.some((b) => b.elle) ? elleSatirNotu(m, durum, gecisMetni) : null;

  const bos =
    durum === "gecis-yok" ? (
      <EmptyState
        icon={<CalendarClock />}
        title={m.gecisYok}
        description={gecisUrl ? m.gecisYokAciklama : m.gecisYokIstenir}
        action={
          gecisUrl ? (
            <ButtonLink href={gecisUrl} variant="secondary">
              {m.gecisGir}
            </ButtonLink>
          ) : undefined
        }
      />
    ) : durum === "once" ? (
      <EmptyState icon={<CalendarClock />} title={m.once} description={m.onceAciklama(gecisMetni!)} />
    ) : (
      <EmptyState icon={<ListChecks />} title={m.satirYok} description={m.satirYokAciklama} />
    );

  return (
    <DilKoku dil={dil}>
      <div lang={dil}>
        <MagazaSatisBasligi dil={dil} actions={<MonthPicker months={aylar} value={month} />} />

        {elleNotu ? <Notice tone={elleNotu.tone} size="sm" className="mb-4" title={m.elleBaslik} text={elleNotu.text} /> : null}

        {sayac || komisyon ? (
          <>
            {sayac ? <Notice tone="neutral" size="sm" className="mb-4" title={m.notBaslik} text={oranBiliniyor ? m.notOranli : m.not} /> : null}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-6">
              {sayac ? (
                <>
                  <Stat
                    icon={<Banknote />}
                    label={m.ciro}
                    value={tutar(toplam.revenue)}
                    sub={m.ciroAlt(tarih(`${month}-01`, { month: "long", year: "numeric" }), cesitler.length + bagsiz.length)}
                  />
                  <Stat icon={<ShoppingBag />} label={m.satilan} value={miktarMetni(toplam.qty, yerel)} suffix={m.adet(toplam.qty)} sub={m.satilanAlt(cesitler.length)} />
                </>
              ) : null}
              <Stat
                icon={<CreditCard />}
                label={m.komisyon}
                value={komisyon ? tutar(komisyon.tutar) : "–"}
                sub={
                  komisyon
                    ? m.komisyonAlt(tutar(komisyon.kart), komisyon.oran === null ? null : (komisyon.oran * 100).toLocaleString(yerel, { maximumFractionDigits: 2 }))
                    : m.komisyonYok
                }
              />
            </div>
          </>
        ) : null}

        {durum !== "gecis-yok" || ayBilgisiVar ? (
          <div className="mt-4 grid gap-4 lg:mt-6 lg:gap-6 xl:grid-cols-12">
            {ayBilgisi}
          </div>
        ) : null}

        {/* Geçiş günü boşken boş durum elle yazılmış satırın üstünde de kalır: ne beklendiğini söyler */}
        {!satirVar || durum === "gecis-yok" ? <Card className="mt-4 lg:mt-6">{bos}</Card> : null}
        {satirVar ? (
          <div className="mt-4 lg:mt-6">
            <MagazaSatisTablosu cesitler={cesitler} bagsiz={bagsiz} toplam={toplam} dil={dil} yerel={yerel} currency={currency} />
          </div>
        ) : null}
      </div>
    </DilKoku>
  );
}
