import { PackageSearch, TrendingDown, TrendingUp } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { ToplamdaYok } from "@/components/panel/toplamda-yok";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { tillBranches } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi } from "@/lib/dil/birim";
import type { LeakLine, LeakReport } from "@/lib/kacak";
import { stockEstimateOtherBranch, stockQty } from "@/lib/stock-estimate";
import { isTuruOf } from "@/lib/sube-tipi";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/auth/dal";
import { selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { monthParam } from "@/server/data/dataset";
import { loadLeakReport, type LeakData } from "@/server/data/kacak";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { hazirBaslik, istekDili, sayfaBasligi } from "@/server/dil";
import { kacakSayfaBasligi } from "@/server/magaza-basligi";

import { ReportHeader } from "../header";
import { raporlarMetin } from "../raporlar-metin";
import { MagazaKacak } from "./magaza";

/** Sekme başlığı mağazada mağaza ekranlarının dilinde; kafede, "Tümü"de ve şube okunamazsa kişinin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  const sube = await selectedBranchRow().catch(() => null);
  return sube && isTuruOf(sube.businessType) === "perakende" ? hazirBaslik(await kacakSayfaBasligi(sube)) : sayfaBasligi((dil) => raporlarMetin(dil).kacakRaporu);
}

const PATH = "/panel/raporlar/kacak";

export default function LeakPage(props: PageProps<"/panel/raporlar/kacak">) {
  return (
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/**
 * Yükleme iskeletinin açıklaması (PN13 artığı): iskelet seçili şubeyi bilmez; kafenin "TL olarak"ı mağazada bir an görünmesin
 * diye iki ekranın ortak cümlesi, "Nasıl çalışır?" yok, sekmelerin yerinde iskelet (mağazanın sekmeleri kafeninkinden az).
 * İçerik gelince başlık şubenin tipine göre (kafe `kacakAciklama`, mağaza ./magaza.tsx)
 */
async function DilliSayfa({ searchParams }: PageProps<"/panel/raporlar/kacak">) {
  const dil = await istekDili();
  const soz = raporlarMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <ReportHeader path={PATH} title={soz.kacakRaporu} description={soz.kacakYukleniyor} actions={<MonthPickerSkeleton />} role="admin" yukleniyor dil={dil} />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <LeakContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LeakContent({ searchParams }: { searchParams: PageProps<"/panel/raporlar/kacak">["searchParams"] }) {
  await requireAdmin("sube");
  const dil = await istekDili();
  const soz = raporlarMetin(dil);
  const { monthLabel, num, tl } = bicim(dil);
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  const kapali = await tipKapisi("/panel/raporlar/kacak", { admin: true });
  if (kapali) {
    // Kapalı kart yalnız Türk lirası olmayan kafede çıkar (Tuzla, Marina ve "Tümü"de bu dal çalışmaz): açıklamada kafenin
    // "TL"si yok (iskeletin ortak cümlesi) ve sekmeler şubenin tipine ve para birimine göre süzülür
    return (
      <>
        <ReportHeader path={PATH} title={soz.kacakRaporu} description={soz.kacakYukleniyor} role="admin" tip={await seciliSubeTipi()} para={await seciliParaBirimi()} dil={dil} />
        {kapali}
      </>
    );
  }
  const sp = await searchParams;
  // Mağaza şubesi (PN13, K-13): reçete ve hammadde yok; rapor mağazanın sayımlarından, şubenin para biriminde (./magaza.tsx).
  // Kafede (Tuzla, Marina), "Tümü"de ve online kanalda rapor bugünkü gibi
  const tip = await seciliSubeTipi();
  if (tip && isTuruOf(tip.businessType) === "perakende" && (await selectedBranchRow())?.kind !== "fiziksel") {
    // Şubelerle sınırlı, kafesi olmayan yöneticinin "Tümü"sü ya da online kanalı: rapor tek mağazanın, önce mağaza sorulur
    const magazalar = tillBranches(await listBranches());
    return (
      <>
        <ReportHeader path={PATH} title={soz.kacakRaporu} description={soz.kacakYukleniyor} role="admin" tip={tip} dil={dil} />
        {magazalar.length ? <BranchChooser title={soz.hangiSube} description={soz.kacakRaporuSubeBasina} path={PATH} params={{ ay: monthParam(sp.ay) ?? undefined }} branches={magazalar} /> : <EmptyState icon={<PackageSearch />} title={stockEstimateOtherBranch(dil)} description={soz.kacakRaporuStoguSayilan} />}
      </>
    );
  }
  if (tip && isTuruOf(tip.businessType) === "perakende") return <MagazaKacak ay={sp.ay} tip={tip} />;
  const data = await loadLeakReport(monthParam(sp.ay));
  const picker = data.months.length ? <MonthPicker months={data.months} value={data.month} /> : null;
  const header = <ReportHeader path={PATH} title={soz.kacakRaporu} description={soz.kacakAciklama} more={soz.kacakNasil} actions={picker} role="admin" toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />;
  if (data.state !== "ok" || !data.report) {
    return (
      <>
        {header}
        <LeakEmpty data={data} dil={dil} />
      </>
    );
  }
  const r = data.report;
  return (
    <>
      {header}
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {soz.sonuSayimiAyinSon(data.branchName, monthLabel(r.month))}
      </p>
      <LeakWarnings report={r} month={r.month} dil={dil} />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={<TrendingDown />} label={soz.kacakEksikCikan} value={tl(-r.leakTotal)} tone={r.leakTotal < 0 ? "bad" : "default"} sub={soz.kalem(num(r.lines.filter((l) => (l.value ?? 0) < 0).length))} />
        <Stat icon={<TrendingUp />} label={soz.fazlaCikan} value={tl(r.surplusTotal)} sub={soz.coguKezIsaretlenmemisFatura} />
        <Stat icon={<PackageSearch />} label={soz.netFark} value={tl(r.net)} tone={r.net < 0 ? "bad" : "default"} sub={soz.kalemKarsilastirildi(num(r.lines.length))} />
      </div>
      {r.lines.length ? (
        <div className="space-y-6">
          <LeakTable title={soz.enCokKacanKalemler} description={soz.sayimiTahmindenEnCok} lines={r.leaks} empty={soz.eksikCikanKalemYok} dil={dil} />
          <LeakTable title={soz.fazlaCikanlar} description={soz.sayimiTahmindenFazlaFaturasi} lines={r.surplus} empty={soz.fazlaCikanKalemYok} dil={dil} />
          <details className="rounded-card bg-panel">
            <summary className="cursor-pointer rounded-card px-5 py-4 text-sm font-semibold text-ink">{soz.butunKalemler(num(r.lines.length))}</summary>
            <LeakRows lines={r.lines} dil={dil} />
          </details>
        </div>
      ) : (
        <EmptyState icon={<PackageSearch />} title={soz.karsilastirilacakKalemYok} description={soz.buAySayilanMalzemelerin} />
      )}
    </>
  );
}

function LeakEmpty({ data, dil }: { data: LeakData; dil: Dil }) {
  const soz = raporlarMetin(dil);
  const { monthLabel, tarih } = bicim(dil);
  // "Tümü" ya da online kanal seçili ve birden çok kasa açık: şube sorulur
  if (data.state === "sube-sec") {
    return (
      <BranchChooser
        title={soz.hangiSube}
        description={soz.kacakRaporuSubeBasinaHesaplanir}
        path={PATH}
        params={{ ay: data.month }}
        branches={data.tills ?? []}
      />
    );
  }
  if (data.state === "asilpos-yok") {
    return (
      <EmptyState
        icon={<PackageSearch />}
        title={stockEstimateOtherBranch(dil)}
        description={soz.asilposAGecmediYa(data.branchName)}
      />
    );
  }
  if (data.state === "ay-bitmedi") {
    return (
      <EmptyState
        icon={<PackageSearch />}
        title={soz.ayBitmedi(monthLabel(data.month))}
        description={soz.kacakAySonuSayimiyla}
        action={
          data.months.length ? (
            <ButtonLink href={`${PATH}?ay=${data.months[data.months.length - 1]}`} variant="secondary">
              {monthLabel(data.months[data.months.length - 1])}
            </ButtonLink>
          ) : undefined
        }
      />
    );
  }
  return (
    <EmptyState
      icon={<PackageSearch />}
      title={soz.sayimiYok(data.branchName, monthLabel(data.month))}
      description={
        data.asilposFrom
          ? soz.kacakAyinSayimiTahminle(tarih(data.asilposFrom))
          : soz.kacakAyinSayimiTahminleKarsilastirilarak
      }
      action={
        <ButtonLink href={`/panel/sayim?ay=${data.month}`} variant="secondary">
          {soz.stokSayimi}
        </ButtonLink>
      }
    />
  );
}

function LeakWarnings({ report: r, month, dil }: { report: LeakReport; month: string; dil: Dil }) {
  const soz = raporlarMetin(dil);
  const { monthLabel, num, tarih } = bicim(dil);
  const notes: string[] = [];
  if (r.missingDays.length) {
    notes.push(
      soz.gunAsilposGunSonu(num(r.missingDays.length), r.missingDays.slice(0, 5).map((g) => tarih(g)).join(", "), r.missingDays.length > 5 ? " …" : ""),
    );
  }
  if (r.skippedLines) {
    notes.push(soz.satisZayiSatiriUrune(num(r.skippedLines), r.skippedNames.join(", ")));
  }
  if (r.unpriced.length) notes.push(soz.fiyatiOlmayanKaleminFarki(num(r.unpriced.length), r.unpriced.slice(0, 5).join(", "), r.unpriced.length > 5 ? " …" : ""));
  if (r.notCounted) notes.push(soz.tahminiOlanMalzemeSonunda(num(r.notCounted), monthLabel(month)));
  if (r.noEstimate) notes.push(soz.malzemeninTahminiYokOnceki(num(r.noEstimate)));
  if (!notes.length) return null;
  const risky = r.missingDays.length > 0 || r.skippedLines > 0;
  return (
    <Notice
      tone={risky ? "warn" : "neutral"}
      size="sm"
      className="mb-4"
      title={risky ? soz.kacakOldugundanBuyukGorunebilir : soz.raporaGirmeyenler}
      action={risky ? <NoticeLink href="/panel/sayim/tahmini">{soz.tahminiStok}</NoticeLink> : undefined}
    >
      {notes.join(" ")}
    </Notice>
  );
}

function LeakTable({ title, description, lines, empty, dil }: { title: string; description: string; lines: LeakLine[]; empty: string; dil: Dil }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {lines.length ? <LeakRows lines={lines} dil={dil} /> : <p className="px-5 pb-5 text-sm text-ink-mute">{empty}</p>}
    </Card>
  );
}

function LeakRows({ lines, dil }: { lines: LeakLine[]; dil: Dil }) {
  const soz = raporlarMetin(dil);
  const { monthLabel, pct, tl, tlUnit } = bicim(dil);
  return (
    <TableWrap>
      <Table>
        <THead>
          <tr>
            <TH sticky>{soz.kalem2}</TH>
            <TH numeric>{soz.tahmini}</TH>
            <TH numeric>{soz.sayilan}</TH>
            <TH numeric>{soz.fark}</TH>
            <TH numeric>{soz.birimMaliyet}</TH>
            <TH numeric>{soz.tl}</TH>
            <TH numeric>{soz.tahmineOrani}</TH>
          </tr>
        </THead>
        <tbody>
          {lines.map((l) => {
            const d = { unit: l.unit, factor: l.factor };
            return (
              <TR key={l.ingredientId}>
                {/* Döküm satırı telefonda kırılır, yoksa sabit sütun rakamları örter; 640 px ve üstünde tek satır */}
                <TD sticky className="max-sm:min-w-36 sm:whitespace-nowrap">
                  {l.name}
                  <span className="block text-xs text-ink-mute">
                    {soz.sayimindanAlisSatisZayi(monthLabel(l.countMonth), stockQty(l.purchased, d, dil), stockQty(l.sold, d, dil), stockQty(l.wasted, d, dil))}
                  </span>
                </TD>
                <TD numeric>{stockQty(l.expected, d, dil)}</TD>
                <TD numeric>{stockQty(l.actual, d, dil)}</TD>
                <TD numeric className={cn(l.diff < 0 && "text-bad")}>
                  {l.diff > 0 ? "+" : ""}
                  {stockQty(l.diff, d, dil)}
                </TD>
                <TD numeric className="text-ink-mute">
                  {l.unitCost === null ? soz.fiyatYok : `${tlUnit(l.unitCost * l.factor)} / ${birimAdi(l.unit, dil, 1)}`}
                </TD>
                <TD numeric className={cn("font-semibold", (l.value ?? 0) < 0 && "text-bad")}>
                  {l.value === null ? "—" : tl(l.value)}
                </TD>
                <TD numeric className="text-ink-mute">
                  {l.share === null ? "—" : pct(l.share, 0)}
                </TD>
              </TR>
            );
          })}
        </tbody>
      </Table>
    </TableWrap>
  );
}
