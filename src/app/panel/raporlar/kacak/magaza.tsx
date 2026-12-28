import { PackageSearch, TrendingDown, TrendingUp } from "lucide-react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MonthPicker } from "@/components/panel/month-picker";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { ortakBicim, type OrtakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { KACAK_LISTESI, type MagazaKacakRaporu, type MagazaKacakSatiri } from "@/lib/perakende/kacak";
import { kacakMetin } from "@/lib/perakende/kacak-metin";
import { ALT_BIRIM, skuGosterimi } from "@/lib/perakende/katalog";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import type { SubeTipi } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { currentBranchScope, selectedBranchRow } from "@/server/branch-scope";
import { monthParam } from "@/server/data/dataset";
import { magazaDili } from "@/server/dil";
import { seciliPara } from "@/server/para";
import { magazaKacakOku, type MagazaKacakVerisi } from "@/server/perakende/kacak";

import { ReportHeader } from "../header";
import { RaporIndir } from "../rapor-indir";
import { magazaKacakGizlenen, magazaKacakNotlari, magazaKacakOzeti, type KacakOzetSatiri } from "./magaza-notlari";

/**
 * Kaçak raporu mağazada (PN13, K-13; docs/RAPORLAR.md › Kaçak raporu › Mağazada): kafenin raporu reçete, hammadde ve genel
 * fire üstündedir, mağazada bunlar yoktur. Rapor mağazanın sayımlarından: kasanın beklenen stoğu ile sayılan arasındaki fark,
 * ürünün alış maliyetiyle, şubenin para biriminde (seciliPara; KES tam şilin). Kafeye özgü kavramlar (reçete, genel fire,
 * zayi ve ikram, AsilPOS gün sonu gelmeyen gün, Tahmini stok ve Stok sayımı bağlantıları) burada yok: mağazanın karşılıkları
 * mal kabul, satış ve stok çıkışıdır. Sayfanın kapısı (yönetici, tip ve para birimi) page.tsx'te; bu bileşen yalnız seçili tek
 * mağaza şubesinde çizilir. Türk lirası yazan biçimleyici (tl ailesi) kullanılmaz (tests/kacak-magaza.test.ts)
 */

const PATH = "/panel/raporlar/kacak";
type Metin = typeof kacakMetin.tr;

/** Raporun yazımı: metinler, sayılar ve tutarlar mağaza ekranlarının dilinde, para birimi şubenin */
interface Yazim {
  m: Metin;
  b: OrtakBicim;
  para: ParaBicimi;
}

export async function MagazaKacak({ ay, tip }: { ay: string | string[] | undefined; tip: SubeTipi }) {
  const [scope, secili, sube] = await Promise.all([currentBranchScope(), seciliPara(), selectedBranchRow()]);
  const [veri, dil] = await Promise.all([magazaKacakOku(scope, monthParam(ay)), magazaDili(sube)]);
  const m = kacakMetin(dil);
  const b = ortakBicim(dil);
  const para = dil === "en" ? b.paraBicimi(secili.birim) : secili;
  const y: Yazim = { m, b, para };
  const r = veri.durum === "ok" ? veri.rapor : null;
  const actions = veri.aylar.length ? (
    <>
      <MonthPicker months={veri.aylar} value={veri.ay} />
      {r ? <RaporIndir rapor="kacak" ad={m.baslik} dil={dil} ay={veri.ay} /> : null}
    </>
  ) : null;
  return (
    <DilKoku dil={dil}>
      <div lang={dil}>
        <ReportHeader path={PATH} title={m.baslik} description={m.aciklama} more={m.nasil} actions={actions} role="admin" tip={tip} para={para.birim} dil={dil} />
        {r ? <MagazaRaporu rapor={r} subeAdi={veri.subeAdi} y={y} /> : <MagazaKacakBos veri={veri} y={y} />}
      </div>
    </DilKoku>
  );
}

function MagazaRaporu({ rapor: r, subeAdi, y }: { rapor: MagazaKacakRaporu; subeAdi: string; y: Yazim }) {
  const { m, b, para } = y;
  const oz = magazaKacakOzeti(r, m, b);
  const gizlenen = magazaKacakGizlenen(r, m, b);
  // Değer hesaplanamıyorsa (alış maliyeti yok) 0 değil adet yazılır, nedeni kutunun altında
  const deger = (x: KacakOzetSatiri) => (x.deger === null ? x.adetMetni : tutar(para, x.deger));
  return (
    <>
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {m.dayanak(subeAdi, b.monthLabel(r.ay), b.num(r.sayimSayisi))}
      </p>
      <MagazaUyarilari rapor={r} y={y} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={<TrendingDown />} label={m.kacak} value={deger(oz.kacak)} tone={r.eksikYon.urun ? "bad" : "default"} sub={oz.kacak.alt} />
        <Stat icon={<TrendingUp />} label={m.fazla} value={deger(oz.fazla)} sub={oz.fazla.alt} />
        <Stat icon={<PackageSearch />} label={m.net} value={deger(oz.net)} tone={(oz.net.deger ?? oz.net.adet) < 0 ? "bad" : "default"} sub={oz.net.alt} />
      </div>
      {r.satirlar.length ? (
        <div className="space-y-6">
          <MagazaTablo metin={m.enCok} satirlar={r.kacaklar} gizlenen={gizlenen.kacak} y={y} />
          <MagazaTablo metin={m.fazlalar} satirlar={r.fazlalar} gizlenen={gizlenen.fazla} y={y} />
          <details className="rounded-card bg-panel">
            <summary className="cursor-pointer rounded-card px-5 py-4 text-sm font-semibold text-ink">{m.hepsi(b.num(r.satirlar.length))}</summary>
            <MagazaSatirlari satirlar={r.satirlar} y={y} />
          </details>
        </div>
      ) : (
        <EmptyState icon={<PackageSearch />} title={m.satirYok.baslik} description={m.satirYok.aciklama} />
      )}
    </>
  );
}

/** Alt birimdeki tutar şubenin para biriminde (KES tam şilin) */
function tutar(para: ParaBicimi, altBirim: number | null): string {
  return para.tl(altBirim === null ? null : altBirim / ALT_BIRIM);
}

function MagazaKacakBos({ veri, y: { m, b } }: { veri: MagazaKacakVerisi; y: Yazim }) {
  if (veri.durum === "stok-kapali") {
    return <EmptyState icon={<PackageSearch />} title={m.stokKapali.baslik} description={m.stokKapali.aciklama} />;
  }
  return (
    <EmptyState
      icon={<PackageSearch />}
      title={m.sayimYok.baslik(veri.subeAdi, b.monthLabel(veri.ay))}
      description={m.sayimYok.aciklama}
      action={
        <ButtonLink href={MAGAZA_SAYIM_YOLU} variant="secondary">
          {m.sayimYok.sayim}
        </ButtonLink>
      }
    />
  );
}

function MagazaUyarilari({ rapor, y: { m, b } }: { rapor: MagazaKacakRaporu; y: Yazim }) {
  return magazaKacakNotlari(rapor, m, b).map((not) => (
    <Notice key={not.baslik} tone="neutral" size="sm" className="mb-4" title={not.baslik}>
      {not.metin}
    </Notice>
  ));
}

function MagazaTablo({ metin, satirlar, gizlenen, y }: { metin: Metin["enCok"]; satirlar: MagazaKacakSatiri[]; gizlenen: string | null; y: Yazim }) {
  return (
    <Card>
      <CardHeader title={metin.baslik} description={metin.aciklama(y.b.num(KACAK_LISTESI))} />
      {satirlar.length ? <MagazaSatirlari satirlar={satirlar} y={y} /> : <p className="px-5 pb-5 text-sm text-ink-mute">{metin.bos}</p>}
      {gizlenen ? <p className="px-5 pt-3 pb-5 text-sm text-pretty text-ink-mute">{gizlenen}</p> : null}
    </Card>
  );
}

function MagazaSatirlari({ satirlar, y: { m, b, para } }: { satirlar: MagazaKacakSatiri[]; y: Yazim }) {
  return (
    <TableWrap>
      <Table>
        <THead>
          <tr>
            <TH sticky>{m.sutun.urun}</TH>
            <TH numeric>{m.sutun.beklenen}</TH>
            <TH numeric>{m.sutun.sayilan}</TH>
            <TH numeric>{m.sutun.fark}</TH>
            <TH numeric>{m.sutun.maliyet}</TH>
            <TH numeric>{m.sutun.deger}</TH>
            <TH numeric>{m.sutun.oran}</TH>
          </tr>
        </THead>
        <tbody>
          {satirlar.map((l) => (
            <TR key={l.urunId}>
              <TD sticky className="max-sm:min-w-36 sm:whitespace-nowrap">
                {l.ad}
                <span className="block text-xs text-ink-mute">
                  {l.sku ? `${skuGosterimi(l.sku)} · ` : ""}
                  {l.sayim > 1 ? `${m.sayimda(b.num(l.sayim))} · ` : ""}
                  {l.sifirlandi ? `${m.sifirlandi} · ` : ""}
                  {m.hareket(b.num(l.hareket.malKabul), b.num(l.hareket.satis), b.num(l.hareket.cikis))}
                </span>
              </TD>
              <TD numeric>{b.num(l.beklenen)}</TD>
              <TD numeric>{b.num(l.sayilan)}</TD>
              <TD numeric className={cn(l.fark < 0 && "text-bad")}>
                {l.fark > 0 ? "+" : ""}
                {b.num(l.fark)}
              </TD>
              <TD numeric className="text-ink-mute">
                {l.maliyet === null ? m.maliyetYok : para.tl2(l.maliyet / ALT_BIRIM)}
              </TD>
              <TD numeric className={l.deger === null ? "text-ink-mute" : cn("font-semibold", l.deger < 0 && "text-bad")}>
                {l.deger === null ? "—" : tutar(para, l.deger)}
              </TD>
              <TD numeric className="text-ink-mute">
                {l.oran === null ? "—" : b.pct(l.oran, 0)}
              </TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}
