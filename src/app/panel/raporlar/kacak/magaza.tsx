import { PackageSearch, TrendingDown, TrendingUp } from "lucide-react";

import { MonthPicker } from "@/components/panel/month-picker";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { locativeTR, monthLabel, num, pct, type ParaBicimi } from "@/lib/format";
import type { MagazaKacakRaporu, MagazaKacakSatiri } from "@/lib/perakende/kacak";
import { ALT_BIRIM, skuGosterimi } from "@/lib/perakende/katalog";
import { MAGAZA_SAYIM_YOLU } from "@/lib/perakende/magaza-ekranlari";
import type { SubeTipi } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { currentBranchScope } from "@/server/branch-scope";
import { monthParam } from "@/server/data/dataset";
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
const TITLE = "Kaçak raporu";
const DESCRIPTION = "Mağazanın sayımıyla kasanın beklenen stoğu arasındaki fark, şubenin para biriminde.";
const MORE =
  "Beklenen stok kasanın kaydıdır: önceki sayım + mal kabul − satış − stok çıkışı. Sayılan bundan azsa fark kaçaktır, fazlaysa çoğu kez okutulmamış bir mal kabuldür. Değer ürünün bugünkü alış maliyetiyle; açılış sayımı ve deneme kipindeki sayım rapora girmez.";

export async function MagazaKacak({ ay, tip }: { ay: string | string[] | undefined; tip: SubeTipi }) {
  const [scope, para] = await Promise.all([currentBranchScope(), seciliPara()]);
  const veri = await magazaKacakOku(scope, monthParam(ay));
  const picker = veri.aylar.length ? <MonthPicker months={veri.aylar} value={veri.ay} /> : null;
  const header = <ReportHeader path={PATH} title={TITLE} description={DESCRIPTION} more={MORE} actions={picker} role="admin" tip={tip} para={para.birim} />;
  if (veri.durum !== "ok" || !veri.rapor) {
    return (
      <>
        {header}
        <MagazaKacakBos veri={veri} />
      </>
    );
  }
  const r = veri.rapor;
  return (
    <>
      {header}
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {veri.subeAdi} · {monthLabel(r.ay)} · {num(r.sayimSayisi)} onaylı sayım ↔ kasanın beklenen stoğu.
      </p>
      <MagazaUyarilari rapor={r} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={<TrendingDown />} label="Kaçak (eksik çıkan)" value={tutar(para, -r.kacakToplam)} tone={r.kacakToplam < 0 ? "bad" : "default"} sub={`${num(r.satirlar.filter((l) => (l.deger ?? 0) < 0).length)} ürün`} />
        <Stat icon={<TrendingUp />} label="Fazla çıkan" value={tutar(para, r.fazlaToplam)} sub="Çoğu kez okutulmamış mal kabul" />
        <Stat icon={<PackageSearch />} label="Net fark" value={tutar(para, r.net)} tone={r.net < 0 ? "bad" : "default"} sub={`${num(r.satirlar.length)} ürün karşılaştırıldı`} />
      </div>
      {r.satirlar.length ? (
        <div className="space-y-6">
          <MagazaTablo title="En çok kaçan ürünler" description="Sayımı beklenenden en çok değerle eksik çıkanlar." satirlar={r.kacaklar} bos="Eksik çıkan ürün yok." para={para} />
          <MagazaTablo title="Fazla çıkanlar" description="Sayımı beklenenden fazla: çoğu kez mal kabulü okutulmamış koli ya da başka yerden getirilen mal." satirlar={r.fazlalar} bos="Fazla çıkan ürün yok." para={para} />
          <details className="rounded-card bg-panel">
            <summary className="cursor-pointer rounded-card px-5 py-4 text-sm font-semibold text-ink">Bütün ürünler ({num(r.satirlar.length)})</summary>
            <MagazaSatirlari satirlar={r.satirlar} para={para} />
          </details>
        </div>
      ) : (
        <EmptyState icon={<PackageSearch />} title="Karşılaştırılacak ürün yok" description="Bu ayın sayımlarında kasanın farkını bildirdiği ürün yok." />
      )}
    </>
  );
}

/** Alt birimdeki tutar şubenin para biriminde (KES tam şilin) */
function tutar(para: ParaBicimi, altBirim: number | null): string {
  return para.tl(altBirim === null ? null : altBirim / ALT_BIRIM);
}

function MagazaKacakBos({ veri }: { veri: MagazaKacakVerisi }) {
  if (veri.durum === "stok-kapali") {
    return <EmptyState icon={<PackageSearch />} title="Bu mağazada stok kapalı" description="Kaçak, mağazanın sayımlarından çıkar: şube ayarlarında Stok özelliği açılınca sayım yapılır ve rapor gelir." />;
  }
  return (
    <EmptyState
      icon={<PackageSearch />}
      title={`${locativeTR(veri.subeAdi)} ${monthLabel(veri.ay)} sayımı yok`}
      description="Kaçak, onaylanan sayımın kasanın beklenen stoğuyla farkından çıkar. Açılış sayımı ve deneme kipindeki sayım rapora girmez."
      action={
        <ButtonLink href={MAGAZA_SAYIM_YOLU} variant="secondary">
          Sayım
        </ButtonLink>
      }
    />
  );
}

function MagazaUyarilari({ rapor: r }: { rapor: MagazaKacakRaporu }) {
  const notlar: string[] = [];
  if (r.sayilmayan) notlar.push(`Sayımın kapsamında olup sayılmayan ${num(r.sayilmayan)} ürün rapora girmedi.`);
  if (r.kasadaYok) notlar.push(`Kasada karşılığı olmayan ${num(r.kasadaYok)} ürün rapora girmedi.`);
  if (r.reddedilen) notlar.push(`Onayda reddedilen ${num(r.reddedilen)} satır rapora girmedi.`);
  if (r.farkBilinmiyor) notlar.push(`Kasanın farkını bildirmediği ${num(r.farkBilinmiyor)} satır rapora girmedi.`);
  if (r.maliyetsiz.length) {
    notlar.push(`Alış maliyeti girilmemiş ${num(r.maliyetsiz.length)} ürünün farkı değere çevrilmedi: ${r.maliyetsiz.slice(0, 5).join(", ")}${r.maliyetsiz.length > 5 ? " …" : ""}.`);
  }
  if (r.bagsizSatis.satir) {
    notlar.push(
      `Ayın ${num(r.bagsizSatis.satir)} satış satırı kataloğa bağlı değil (${r.bagsizSatis.adlar.join(", ")}${r.bagsizAdSayisi > r.bagsizSatis.adlar.length ? " …" : ""}): ürünlerin satış sütununa girmedi. Beklenen stok kasanın kaydından, fark bundan etkilenmez.`,
    );
  }
  if (!notlar.length) return null;
  return (
    <Notice tone="neutral" size="sm" className="mb-4" title="Rapora girmeyenler">
      {notlar.join(" ")}
    </Notice>
  );
}

function MagazaTablo({ title, description, satirlar, bos, para }: { title: string; description: string; satirlar: MagazaKacakSatiri[]; bos: string; para: ParaBicimi }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {satirlar.length ? <MagazaSatirlari satirlar={satirlar} para={para} /> : <p className="px-5 pb-5 text-sm text-ink-mute">{bos}</p>}
    </Card>
  );
}

function MagazaSatirlari({ satirlar, para }: { satirlar: MagazaKacakSatiri[]; para: ParaBicimi }) {
  return (
    <TableWrap>
      <Table>
        <THead>
          <tr>
            <TH sticky>Ürün</TH>
            <TH numeric>Beklenen</TH>
            <TH numeric>Sayılan</TH>
            <TH numeric>Fark</TH>
            <TH numeric>Alış maliyeti</TH>
            <TH numeric>Değer</TH>
            <TH numeric>Beklenene oranı</TH>
          </tr>
        </THead>
        <tbody>
          {satirlar.map((l) => (
            <TR key={l.urunId}>
              <TD sticky className="whitespace-nowrap">
                {l.ad}
                <span className="block text-xs text-ink-mute">
                  {l.sku ? `${skuGosterimi(l.sku)} · ` : ""}
                  {l.sayim > 1 ? `${num(l.sayim)} sayımda · ` : ""}
                  {l.sifirlandi ? "sayılmadı, onayda sıfırlandı · " : ""}ay içinde mal kabul {num(l.hareket.malKabul)} · satış {num(l.hareket.satis)} · stok çıkışı {num(l.hareket.cikis)}
                </span>
              </TD>
              <TD numeric>{num(l.beklenen)}</TD>
              <TD numeric>{num(l.sayilan)}</TD>
              <TD numeric className={cn(l.fark < 0 && "text-bad")}>
                {l.fark > 0 ? "+" : ""}
                {num(l.fark)}
              </TD>
              <TD numeric className="text-ink-mute">
                {l.maliyet === null ? "maliyet yok" : para.tl2(l.maliyet / ALT_BIRIM)}
              </TD>
              <TD numeric className={cn("font-semibold", (l.deger ?? 0) < 0 && "text-bad")}>
                {l.deger === null ? "—" : tutar(para, l.deger)}
              </TD>
              <TD numeric className="text-ink-mute">
                {l.oran === null ? "—" : pct(l.oran, 0)}
              </TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}
