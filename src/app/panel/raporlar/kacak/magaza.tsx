import { PackageSearch, TrendingDown, TrendingUp } from "lucide-react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MonthPicker } from "@/components/panel/month-picker";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import type { Dil } from "@/lib/dil";
import { ortakBicim, type OrtakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import type { MagazaKacakRaporu, MagazaKacakSatiri } from "@/lib/perakende/kacak";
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
  dil: Dil;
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
  const y: Yazim = { dil, m, b, para };
  const r = veri.durum === "ok" ? veri.rapor : null;
  const picker = veri.aylar.length ? <MonthPicker months={veri.aylar} value={veri.ay} /> : null;
  return (
    <DilKoku dil={dil}>
      <div lang={dil}>
        <ReportHeader path={PATH} title={m.baslik} description={m.aciklama} more={m.nasil} actions={picker} role="admin" tip={tip} para={para.birim} dil={dil} />
        {r ? <MagazaRaporu rapor={r} subeAdi={veri.subeAdi} y={y} /> : <MagazaKacakBos veri={veri} y={y} />}
      </div>
    </DilKoku>
  );
}

function MagazaRaporu({ rapor: r, subeAdi, y }: { rapor: MagazaKacakRaporu; subeAdi: string; y: Yazim }) {
  const { m, b, para } = y;
  return (
    <>
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {m.dayanak(subeAdi, b.monthLabel(r.ay), b.num(r.sayimSayisi))}
      </p>
      <MagazaUyarilari rapor={r} y={y} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={<TrendingDown />} label={m.kacak} value={tutar(para, -r.kacakToplam)} tone={r.kacakToplam < 0 ? "bad" : "default"} sub={m.kacakAlt(b.num(r.satirlar.filter((l) => (l.deger ?? 0) < 0).length))} />
        <Stat icon={<TrendingUp />} label={m.fazla} value={tutar(para, r.fazlaToplam)} sub={m.fazlaAlt} />
        <Stat icon={<PackageSearch />} label={m.net} value={tutar(para, r.net)} tone={r.net < 0 ? "bad" : "default"} sub={m.netAlt(b.num(r.satirlar.length))} />
      </div>
      {r.satirlar.length ? (
        <div className="space-y-6">
          <MagazaTablo metin={m.enCok} satirlar={r.kacaklar} y={y} />
          <MagazaTablo metin={m.fazlalar} satirlar={r.fazlalar} y={y} />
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

function MagazaUyarilari({ rapor: r, y: { m, b } }: { rapor: MagazaKacakRaporu; y: Yazim }) {
  const g = m.girmeyen;
  const notlar: string[] = [];
  if (r.sayilmayan) notlar.push(g.sayilmayan(b.num(r.sayilmayan)));
  if (r.kasadaYok) notlar.push(g.kasadaYok(b.num(r.kasadaYok)));
  if (r.reddedilen) notlar.push(g.reddedilen(b.num(r.reddedilen)));
  if (r.farkBilinmiyor) notlar.push(g.farkBilinmiyor(b.num(r.farkBilinmiyor)));
  if (r.maliyetsiz.length) notlar.push(g.maliyetsiz(b.num(r.maliyetsiz.length), `${r.maliyetsiz.slice(0, 5).join(", ")}${r.maliyetsiz.length > 5 ? " …" : ""}`));
  if (r.bagsizSatis.satir) {
    notlar.push(g.bagsiz(b.num(r.bagsizSatis.satir), `${r.bagsizSatis.adlar.join(", ")}${r.bagsizAdSayisi > r.bagsizSatis.adlar.length ? " …" : ""}`));
  }
  if (!notlar.length) return null;
  return (
    <Notice tone="neutral" size="sm" className="mb-4" title={g.baslik}>
      {notlar.join(" ")}
    </Notice>
  );
}

function MagazaTablo({ metin, satirlar, y }: { metin: Metin["enCok"]; satirlar: MagazaKacakSatiri[]; y: Yazim }) {
  return (
    <Card>
      <CardHeader title={metin.baslik} description={metin.aciklama} />
      {satirlar.length ? <MagazaSatirlari satirlar={satirlar} y={y} /> : <p className="px-5 pb-5 text-sm text-ink-mute">{metin.bos}</p>}
    </Card>
  );
}

function MagazaSatirlari({ satirlar, y: { dil, m, b, para } }: { satirlar: MagazaKacakSatiri[]; y: Yazim }) {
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
              <TD sticky className={dil === "en" ? "max-sm:min-w-36 sm:whitespace-nowrap" : "whitespace-nowrap"}>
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
              <TD numeric className={cn("font-semibold", (l.deger ?? 0) < 0 && "text-bad")}>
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
