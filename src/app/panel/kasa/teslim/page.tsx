import { ArrowLeft, HandCoins } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { tillBranches, tumuMu } from "@/lib/branches";
import { shiftMonth } from "@/lib/calc/engine";
import { businessDate } from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import { kutukParasi, subeParaBirimi } from "@/lib/para";
import { dayMonthTR } from "@/lib/reminders";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { ledgerByCurrency, type HandoverRow, type LedgerCurrency, handedToText, handoverText } from "@/lib/teslim";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { handoverFirstDate, handoverLedger } from "@/server/data/handover-ledger";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { kasaMetin } from "@/app/panel/kasa/metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kasaMetin(dil).teslim.teslimDefteri);

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Teslim defteri (/panel/kasa/teslim; Dalga 2, 25 Kasım 2026; docs/KASA-RAPORU.md › Teslim defteri), yalnız yönetici:
 * ayın teslimleri tarih, şube, tutar, alan ve kaydedenle. Şube panelin seçicisinden ("Tümü"de şubeler birlikte, şube
 * sütunuyla); ay ?ay= ile. Kaynaklar src/server/data/handover-ledger.ts, kurallar src/lib/teslim.ts. Satır kendi
 * şubesinin para biriminde; toplam ve alana göre özet para birimi başına (lira ile şilin toplanmaz)
 */
export default function HandoverLedgerPage({ searchParams }: PageProps<"/panel/kasa/teslim">) {
  return (
    <Suspense fallback={<PageSkeleton rows={5} />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: defter okunurken de görünür */
async function DilliSayfa({ searchParams }: { searchParams: PageProps<"/panel/kasa/teslim">["searchParams"] }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader dil={dil} path="/panel/kasa/teslim" title={soz.teslim.teslimDefteri} description={soz.teslim.kasadanTeslimEdilenNakit} actions={<MonthPickerSkeleton />} />
          <PageSkeleton rows={5} />
        </>
      }
    >
      <EkranKapisi path="/panel/kasa/teslim" baslik={<PageHeader dil={dil} path="/panel/kasa/teslim" title={soz.teslim.teslimDefteri} description={soz.teslim.kasadanTeslimEdilenNakit} />}>
        <HandoverLedgerContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function HandoverLedgerContent({ searchParams }: { searchParams: PageProps<"/panel/kasa/teslim">["searchParams"] }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const { monthLabel, paraBicimi } = ortakBicim(dil);
  // Yönetici ve müdür (müdürde yalnız şubesinin teslimleri: okumalar şube kapsamıyla, kapsamı kilitli)
  const me = await requireCan("isletme.yonet", "sube");
  const sp = await searchParams;
  const current = businessDate().slice(0, 7);
  const ay = pick(sp.ay);
  const month = ay && /^\d{4}-(0[1-9]|1[0-2])$/.test(ay) && ay <= current ? ay : current;
  const [rows, first, scope, branches] = await Promise.all([handoverLedger(month), handoverFirstDate(), currentBranchScope(), listBranches()]);
  const months: string[] = [];
  for (let m = first ? first.slice(0, 7) : current; m <= current && months.length < 60; m = shiftMonth(m, 1)) months.push(m);
  // "Tümü"de (ya da kasası birden çok şubenin satırı varken) şube sütunu; tek şube seçiliyken gereksiz
  const many = tumuMu(scope) && tillBranches(branches).length > 1;
  const nameOf = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  const scopeName = tumuMu(scope) ? null : nameOf(scope);
  const birimOf = (id: string) => {
    const b = branches.find((x) => x.id === id);
    return b ? subeParaBirimi(b) : null;
  };
  const gruplar = ledgerByCurrency(rows, birimOf);
  // "Tümü"nün başlığı toplamın şubeleri: kişinin gördüğü, toplamla aynı para birimindeki kasalar
  const kasalar = tillBranches(branches).filter((b) => yoneticiSubeyiGorur(me, b.id) && subeParaBirimi(b) === (gruplar[0]?.birim ?? ANA_PARA_BIRIMI));
  const tumunun = kasalar.length === 1 ? kasalar[0].name : kasalar.length === 2 ? soz.teslim.ikiSube : soz.teslim.sube(kasalar.length);
  const baslik = monthLabel(month);
  return (
    <>
      <PageHeader
        dil={dil}
        path="/panel/kasa/teslim"
        title={soz.teslim.teslimDefteri}
        description={soz.teslim.kasadanTeslimEdilenNakit}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MonthPicker months={months} value={month} />
            <ButtonLink href="/panel/kasa" variant="ghost" size="sm">
              <ArrowLeft size={14} aria-hidden="true" />{" "}{soz.teslim.kasaRaporu}
            </ButtonLink>
          </div>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4">
        {gruplar.length > 1 ? (
          // Birden çok para birimi: her birinin toplamı kendi kartında, şubelerinin adıyla
          gruplar.map((g) => <Toplam key={g.birim ?? ""} baslik={`${baslik} · ${g.subeler.map(nameOf).join(", ")}`} grup={g} />)
        ) : (
          <Toplam baslik={`${baslik}${scopeName ? ` · ${scopeName}` : many ? ` · ${tumunun}` : ""}`} grup={gruplar[0] ?? null} />
        )}
        {rows.length ? (
          <Card>
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <LedgerRow key={"report" in r.ref ? `r${r.ref.report}` : `o${r.ref.cashOut}`} row={r} para={paraBicimi(kutukParasi(branches, r.branchId).birim)} branch={many ? nameOf(r.branchId) : null} />
              ))}
            </ul>
          </Card>
        ) : (
          <EmptyState
            icon={<HandCoins />}
            title={soz.teslim.buAyTeslimYok}
            description={soz.teslim.kasaRaporundaSayimdanSonra}
          />
        )}
      </div>
    </>
  );
}

/** Bir para biriminin toplamı ve alana göre özeti */
async function Toplam({ baslik, grup }: { baslik: string; grup: LedgerCurrency | null }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  const { money } = ortakBicim(dil).paraBicimi(grup?.birim);
  return (
    <Card>
      <CardHeader icon={<HandCoins />} title={baslik} description={grup ? soz.teslim.teslim2(grup.count, money(grup.total)) : soz.teslim.buAyTeslimYok} />
      {grup ? (
        <ul className="flex flex-wrap gap-2 px-5 pb-5" aria-label={soz.teslim.alanaGore}>
          {grup.byRecipient.map((r) => (
            <li key={r.to ?? ""}>
              <Badge tone={r.to ? "gray" : "amber"}>
                {r.to ? handedToText(r.to, dil) : handoverText(dil).noRecipient}: {money(r.amount)}
                {r.count > 1 ? ` (${r.count})` : ""}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/** Tek satır: telefonda iki satır (üstte gün, şube ve tutar; altta alan, kaydeden, tür) */
async function LedgerRow({ row, para, branch }: { row: HandoverRow; para: ParaBicimi; branch: string | null }) {
  const dil = await istekDili();
  const soz = kasaMetin(dil);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
      <span className="min-w-0 font-medium text-ink">
        {dayMonthTR(row.date, dil)}
        {branch ? <span className="font-normal text-ink-mute"> · {branch}</span> : null}
      </span>
      <span className="font-semibold text-ink tabular">{para.money(row.amount)}</span>
      <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-ink-mute">
        <span className={row.to ? "text-ink" : "text-warn"}>{soz.teslim.kime(row.to ? handedToText(row.to, dil) : soz.teslim.yazilmamis)}</span>
        <span>{soz.teslim.kaydeden(yazarDilinde(row.by, dil))}</span>
        <Badge tone={row.asilpos ? "blue" : "gray"}>{row.asilpos ? "AsilPOS" : row.kind === "sayim" ? soz.teslim.sayimdanSonra : soz.teslim.gunIcinde}</Badge>
      </span>
    </li>
  );
}
