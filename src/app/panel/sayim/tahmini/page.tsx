import { Boxes, ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs, SectionTabsSkeleton } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import type { BranchRow } from "@/lib/branches";
import type { SubeTipi } from "@/lib/sube-tipi";
import { addDays, dayAblativeTR, dayMonthTR, shiftMonth } from "@/lib/reminders";
import { siteBranchOf } from "@/lib/site-sales/calc";
import {
  daysLeftText,
  LEAD_DAY_CHOICES,
  MIN_AVG_DAYS,
  parseLeadDays,
  receiptListNote,
  receiptsElsewhereText,
  SAFETY_DAYS,
  STOCK_ESTIMATE_PATH,
  stockQty,
  thresholdInputValue,
  type EstimateOnlineSummary,
  type SkippedRows,
  type StockEstimateLine,
  stockEstimateOtherBranch,
} from "@/lib/stock-estimate";
import { INVOICE_SHARED } from "@/lib/invoice-branch";
import { cn } from "@/lib/utils";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { loadReceiptInvoices, loadStockEstimate, pickStockBranch, type ReceiptList } from "@/server/data/stock-estimate";
import { readBranchSalesState, type BranchSalesSyncState } from "@/server/site-sales/sync";

import { OnlineRefresh } from "./online-refresh";
import { ReceiptChoice } from "./receipt-choice";
import { ThresholdInput } from "./threshold-input";
import type { Dil } from "@/lib/dil";
import { siteSatisHatasi } from "@/lib/site-menu/site-hata-metin";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { birimAdi } from "@/lib/dil/birim";
import { DilKoku } from "@/components/dil/dil-koku";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { tahminiMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => tahminiMetin(dil).sayfa.tahminiStok);


/**
 * Başlık ve Stok sekmeleri (ekran Stok sayımı'nın alt ekranı: sekmede Sayım seçili). Yüklenirken (`yukleniyor`) rol,
 * şubenin tipi ve para birimi bilinmez: sekme yerine aynı boyda iskelet (SectionTabsSkeleton; tipsiz çizilen sekmeler
 * Kenya şubesinde bir an kapalı ekranları gösteriyordu); sekmeler içerik gelince.
 */
async function Header({
  role,
  meta,
  branch,
  tip,
  para,
  yukleniyor = false,
}: {
  role: "admin" | "staff";
  meta?: ReactNode;
  branch?: string;
  tip?: SubeTipi | null;
  para?: string | null;
  yukleniyor?: boolean;
}) {
  const dil = await istekDili();
  const m = tahminiMetin(dil);
  return (
    <PageHeader
      dil={dil}
      path={STOCK_ESTIMATE_PATH}
      role={role}
      title={m.sayfa.tahminiStok}
      description={branch ? `${branch} · ${m.sayfa.sonSayimdanBeriGelen}` : m.sayfa.sonSayimdanBeriGelen}
      meta={meta}
      // Seçili şubenin tipinde ya da para biriminde kapalı sekme yok (KP-10, P3): Kenya'da Sayım, Zayi & ikram ve Tutarlılık
      // kapalı, sekme kalmayınca çubuk çizilmez
      tabs={yukleniyor ? <SectionTabsSkeleton /> : <SectionTabs dil={dil} section="stok" current="/panel/sayim" role={role} tip={tip} para={para} />}
    />
  );
}

/**
 * Tahmini stok (docs/STOK-TAHMINI.md): seçili şubenin (Tuzla ve Marina aynı kuralla, kendi verisiyle), AsilPOS'a geçildiyse.
 * "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa önce şube sorulur (Stok sayımı gibi). İki rol açar (Stok sayımı'nın alt
 * ekranı); eşik, eşik önerisi, online siparişleri yenileme ve faturanın şubesi yalnız yöneticide. Ekranda para yok: tutar,
 * fiyat ve fatura tutarı gösterilmez. `?tedarik=` eşik önerisinin tedarik süresidir (gün; LEAD_DAY_CHOICES).
 */
export default function StockEstimatePage({ searchParams }: PageProps<"/panel/sayim/tahmini">) {
  return (
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <DilKoku>
        <Suspense
          fallback={
            <>
              <Header role="staff" yukleniyor />
              <PageSkeleton rows={10} />
            </>
          }
        >
          <StockEstimateContent searchParams={searchParams} />
        </Suspense>
      </DilKoku>
    </Suspense>
  );
}

async function StockEstimateContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/tahmini">["searchParams"] }) {
  const dil = await istekDili();
  const m = tahminiMetin(dil);
  const { monthLabel, num, tarih: dateTR } = ortakBicim(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/tahmini", { admin: user.role === "admin" });
  if (kapali) {
    return <KapaliEkran path="/panel/sayim/tahmini" baslik={<PageHeader dil={dil} path="/panel/sayim/tahmini" role={user.role} title={m.sayfa.tahminiStok} />} kart={kapali} />;
  }
  const [tip, para] = await Promise.all([seciliSubeTipi(), seciliParaBirimi()]);
  const leadDays = parseLeadDays((await searchParams).tedarik);
  // yönetici-kapsamı: sube görünüm düzeyi
  const admin = user.role === "admin";
  // Şube: seçili şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa sorulur. Şubesine kilitli personelin
  // seçimi zaten kendi şubesidir (docs/SUBE.md › Personel hesabının şubesi): başka şubenin stoğunu görmez
  const pick = await pickStockBranch(undefined, { ekran: STOCK_ESTIMATE_PATH });
  if ("ask" in pick) {
    return (
      <>
        <Header role={user.role} tip={tip} para={para} />
        <BranchChooser
          title={m.sayfa.hangiSubeninTahminiStogu}
          description={m.sayfa.tahminiStokSubeBasina}
          path={STOCK_ESTIMATE_PATH}
          params={{ tedarik: String(leadDays) }}
          branches={pick.tills}
        />
      </>
    );
  }
  const branchId = pick.id;
  const data = await loadStockEstimate(branchId, undefined, undefined, { leadDays });
  if (!data) {
    return (
      <>
        <Header role={user.role} branch={pick.name} tip={tip} para={para} />
        <Notice
          tone="neutral"
          title={stockEstimateOtherBranch(dil)}
          text={m.sayfa.asilposGecmediYaDa(pick.name)}
        />
      </>
    );
  }
  const { estimate, today, asilposFrom } = data;
  // Faturanın şubesi kartı yalnız yöneticide ve tahmin başladıysa (dönemin faturaları)
  const siteBranch = siteBranchOf(branchId);
  const [receipts, branches, onlineState] = await Promise.all([
    // Şubenin (şube ayrımı parça 5): şubenin ve şubesi seçilmemiş faturalar, öbürü sayı olarak
    admin && estimate.from ? loadReceiptInvoices(estimate.from, today, undefined, undefined, branchId, dil) : Promise.resolve<ReceiptList>({ invoices: [], total: 0, unassigned: 0 }),
    admin ? listBranches() : Promise.resolve<BranchRow[]>([]),
    admin && estimate.online?.missingMonths.length && siteBranch ? readBranchSalesState(siteBranch) : Promise.resolve<BranchSalesSyncState | null>(null),
  ]);
  const physical = branches.filter((b) => b.active && b.kind === "fiziksel").map((b) => ({ id: b.id, name: b.name }));
  // Sayaç bütün dönemden (liste en çok 100 faturayı gösterir; bulgu 42)
  const unassigned = receipts.unassigned;
  const listNote = receiptListNote(receipts.invoices.length, receipts.total, receipts.unassigned, dil);
  const elsewhereNote = receiptsElsewhereText(receipts.elsewhere, dil);
  const meta =
    estimate.from !== null
      ? m.sayfa.bugununSatisiGunSonuyla(estimate.lastDay ? m.sayfa.sonGunSonu(dayMonthTR(estimate.lastDay, dil)) : m.sayfa.henuzGunSonuGelmedi)
      : undefined;
  // Tahmin hiç başlamadıysa hangi sayımla başlayacağı: AsilPOS'un sayıldığı ilk günü kapsayan ay ya da bitmiş son ay
  const firstMonth = addDays(asilposFrom, -1).slice(0, 7);
  const lastFinished = shiftMonth(today.slice(0, 7), -1);
  const startMonth = lastFinished > firstMonth ? lastFinished : firstMonth;
  const online = estimate.online;
  const skipped = estimate.unmatched.lines + estimate.noRecipe.lines + (online?.unmatched.lines ?? 0);
  // Ortalama yeterli günden: "kaç gün yeter" ve eşik önerisi var
  const hasAverage = estimate.avgDays >= MIN_AVG_DAYS;
  const leadHref = (n: number) => `${STOCK_ESTIMATE_PATH}?tedarik=${n}`;

  return (
    <>
      <Header role={user.role} meta={meta} branch={pick.name} tip={tip} para={para} />
      <div className="space-y-4">
        {estimate.counts.tahmin === 0 ? (
          <Notice
            tone="neutral"
            title={m.sayfa.tahminSayimiGirilinceBaslar(monthLabel(startMonth))}
            text={
              asilposFrom > today
                ? m.sayfa.asilposSatisiItibarenSayilacak(dayAblativeTR(asilposFrom, dil))
                : m.sayfa.asilposSatisiBeriGun(dayAblativeTR(asilposFrom, dil))
            }
          />
        ) : null}
        {admin && unassigned > 0 ? (
          <Notice
            tone="neutral"
            title={m.sayfa.faturaninSubesiSecilmedi(num(unassigned))}
            text={m.sayfa.buSubeyeGelenFaturayi}
            action={<NoticeLink href="#faturalar">{m.sayfa.faturalaraGit}</NoticeLink>}
          />
        ) : null}
        {admin && estimate.missingDays.length ? (
          <Notice tone="neutral" title={m.sayfa.gununAsilposGunSonu(num(estimate.missingDays.length))} text={m.sayfa.oGunlerinSatisiTahmine}>
            <p>
              {m.sayfa.asilposKasaGecmisGunler(estimate.missingDays.map((d) => dayMonthTR(d, dil)).join(", "))}
            </p>
          </Notice>
        ) : null}
        {admin && online?.missingMonths.length ? (
          <Notice
            tone="neutral"
            title={m.sayfa.onlineSiparislerAlinmadi(online.missingMonths.map(monthLabel).join(", "))}
            text={m.sayfa.oAylarinKasadanGecmeyen}
            action={<OnlineRefresh months={online.missingMonths.slice(-6)} branchId={branchId} />}
          >
            <p>
              {m.sayfa.gunlukIsBuAyi(onlineState?.lastError ? m.sayfa.sonDeneme(siteSatisHatasi(onlineState.lastError, dil) ?? "") : "")}
            </p>
          </Notice>
        ) : null}
        {admin && skipped ? (
          <Notice tone="neutral" title={m.sayfa.satirTuketimeGirmedi(num(skipped))} text={m.sayfa.uruneBagliOlmayanYa}>
            {estimate.unmatched.lines ? <p>{m.sayfa.ayarlarAsilposKasaBaglanir(skippedText(m.sayfa.uruneBagliDegil, estimate.unmatched, dil))}</p> : null}
            {online?.unmatched.lines ? <p>{m.sayfa.urunlerSiteMenusuBaglanir(skippedText(m.sayfa.onlinePanelUrununeBagli, online.unmatched, dil))}</p> : null}
            {estimate.noRecipe.lines ? <p>{m.sayfa.urunlerKarlilikReceteYazilir(skippedText(m.sayfa.recetesiBos, estimate.noRecipe, dil))}</p> : null}
          </Notice>
        ) : null}

        <Card>
          <CardHeader
            icon={<Boxes />}
            title={m.sayfa.malzemeler}
            description={m.sayfa.rakamlarTahminidirGercekStok}
            meta={
              <>
                <span className="tabular">{m.sayfa.malzeme(num(estimate.lines.length))}</span>
                {estimate.critical.length ? (
                  <Badge tone="red" dot>
                    {m.sayfa.kritik(num(estimate.critical.length))}
                  </Badge>
                ) : null}
                {estimate.counts["sayim-yok"] ? <span className="tabular">{m.sayfa.sayimYok(num(estimate.counts["sayim-yok"]))}</span> : null}
              </>
            }
          />
          <CardContent className="px-3 sm:px-5">
            {estimate.counts.tahmin ? (
              <div className="space-y-3 pb-3 text-[13px] text-ink-mute">
                {online ? <p>{onlineText(online, dil)}</p> : null}
                {admin ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="font-medium text-ink">{m.sayfa.esikOnerisiTedarikSuresi}</span>
                    <SegmentedLinks label={m.sayfa.tedarikSuresi} value={String(estimate.leadDays)} options={LEAD_DAY_CHOICES.map((n) => ({ value: String(n), label: m.sayfa.gun(n), href: leadHref(n) }))} />
                    <span className="basis-full">
                      {hasAverage
                        ? m.sayfa.oneriSonGununGunluk(num(estimate.avgWindow), num(estimate.leadDays), num(SAFETY_DAYS))
                        : m.sayfa.kacGunYetecegiVe(num(estimate.avgWindow), num(MIN_AVG_DAYS))}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
            {/* Geniş ekranda tablo, telefonda kart (docs/TASARIM.md §6) */}
            <TableWrap className="-mx-2 max-md:hidden">
              <Table>
                <THead>
                  <tr>
                    <TH>{m.sayfa.malzeme2}</TH>
                    <TH numeric>{m.sayfa.sonSayim}</TH>
                    <TH numeric>{m.sayfa.gelen}</TH>
                    <TH numeric>{m.sayfa.satis}</TH>
                    {online ? <TH numeric>{m.sayfa.online}</TH> : null}
                    <TH numeric>{m.sayfa.zayiVeIkram}</TH>
                    <TH numeric>{m.sayfa.tahmini}</TH>
                    <TH numeric>{m.sayfa.yeter}</TH>
                    <TH>{m.sayfa.kritikEsik}</TH>
                  </tr>
                </THead>
                <tbody>
                  {estimate.lines.map((l) => (
                    <TR key={l.ingredientId}>
                      <TD>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{l.name}</span>
                          <StatusBadge line={l} />
                        </span>
                      </TD>
                      <TD numeric>{countText(l, dil)}</TD>
                      <TD numeric>{signed(l.purchased, l, "+", dil)}</TD>
                      <TD numeric>{signed(l.sold, l, "−", dil)}</TD>
                      {online ? <TD numeric>{signed(l.online, l, "−", dil)}</TD> : null}
                      <TD numeric>{signed(l.wasted, l, "−", dil)}</TD>
                      <TD numeric>
                        <EstimateValue line={l} />
                      </TD>
                      <TD numeric>
                        <DaysLeft line={l} />
                      </TD>
                      <TD>{admin ? <Threshold line={l} branchId={branchId} /> : thresholdText(l, dil)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <ul className="divide-y divide-line-strong/70 md:hidden">
              {estimate.lines.map((l) => (
                <li key={l.ingredientId} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-ink">{l.name}</span>
                      <StatusBadge line={l} />
                    </span>
                    <span className="shrink-0 text-right">
                      <EstimateValue line={l} />
                      {l.daysLeft !== null ? (
                        <span className="block text-[12px] text-ink-mute">
                          <DaysLeft line={l} />{" "}{m.sayfa.yeter2}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {l.status === "tahmin" ? (
                    <p className="text-[13px] text-ink-mute tabular">
                      {m.sayfa.sayimGelenSatisZayi(countText(l, dil), signed(l.purchased, l, "+", dil), signed(l.sold, l, "−", dil), online ? m.sayfa.online2(signed(l.online, l, "−", dil)) : "", signed(l.wasted, l, "−", dil))}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2 text-[13px] text-ink-mute">
                    <span>{m.sayfa.kritikEsik}</span>
                    {admin ? <Threshold line={l} branchId={branchId} /> : <span className="text-ink tabular">{thresholdText(l, dil)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {admin && estimate.from ? (
          <Card id="faturalar" className="scroll-mt-20">
            <CardHeader
              icon={<ReceiptText />}
              title={m.sayfa.buSubeyeGelenFaturalar}
              description={m.sayfa.faturaninSubesiBuSubeye}
              meta={<span className="tabular">{m.sayfa.buguneFatura(dayAblativeTR(estimate.from, dil), num(receipts.total))}</span>}
            />
            <CardContent className="px-3 sm:px-5">
              {receipts.invoices.length ? (
                <ul className="divide-y divide-line-strong/70">
                  {/* Şubesi seçilmeyenler önce (sunucu sıralar), sonra şubesi ya da işletme geneli seçilmişler; ikisi de en yeni önce */}
                  {receipts.invoices.map((inv) => (
                    <li key={inv.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                      <span className="min-w-0">
                        <span className="block font-medium text-ink">
                          {inv.supplier} <span className="font-normal text-ink-mute tabular">· {dateTR(inv.date)}</span>
                        </span>
                        <span className="block text-[13px] text-ink-mute">
                          {inv.items.join(", ")}
                          {inv.more ? m.sayfa.veKalemDaha(num(inv.more)) : ""}
                        </span>
                      </span>
                      <ReceiptChoice invoiceId={inv.id} label={`${inv.supplier} ${dateTR(inv.date)}`} value={inv.companyWide ? INVOICE_SHARED : inv.branchId} branches={physical} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pb-1 text-[13px] text-ink-mute">{m.sayfa.buDonemdeHammaddeyeBagli}</p>
              )}
              {listNote ? <p className="border-t border-line-strong/70 pt-3 pb-1 text-[13px] text-ink-mute">{listNote}</p> : null}
              {elsewhereNote ? <p className="border-t border-line-strong/70 pt-3 pb-1 text-[13px] text-ink-mute">{elsewhereNote}</p> : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}

/** "Online: kasadan geçmeyen 34 sipariş düşüldü · kasada ödenen 5 sipariş AsilPOS satışında sayıldı · bu ayın kaydı 9 Aralık gününe kadar." */
function onlineText(o: EstimateOnlineSummary, dil: Dil): string {
  const m = tahminiMetin(dil);
  const { num } = ortakBicim(dil);
  const parts = [m.sayfa.onlineKasadanGecmeyenSiparis(num(o.orders))];
  if (o.tillOrders) parts.push(m.sayfa.kasadaOdenenSiparisAsilpos(num(o.tillOrders)));
  if (o.through) parts.push(m.sayfa.buAyinKaydiGunune(dayMonthTR(o.through, dil)));
  return `${parts.join(" · ")}.`;
}

/** "Ürüne bağlı değil (2 satır, 4 adet): PUMPKIN LATTE, TADIM." */
function skippedText(head: string, s: SkippedRows, dil: Dil): string {
  const m = tahminiMetin(dil);
  const { num } = ortakBicim(dil);
  const rest = s.names > s.top.length ? m.sayfa.veAdDaha(num(s.names - s.top.length)) : "";
  return m.sayfa.satirAdet(head, num(s.lines), num(s.qty, 1), s.top.join(", "), rest);
}

/** Sayılan miktar ve ayı: "10 LT · Kas" */
function countText(l: StockEstimateLine, dil: Dil): string {
  const { monthShort } = ortakBicim(dil);
  if (l.counted === null || !l.countMonth) return "–";
  return `${stockQty(l.counted, l, dil)} · ${monthShort(l.countMonth)}`;
}

/** Hareket: "+12 LT", "−2,1 LT"; tahmin yoksa ya da hareket yoksa "–" */
function signed(v: number | null, l: StockEstimateLine, sign: "+" | "−", dil: Dil): string {
  if (v === null || Math.abs(v) < 1e-9) return "–";
  const text = stockQty(Math.abs(v), l, dil);
  // Eksi alış (iade fazla) ve eksi zayi olmaz; alışta eksi işaretle yazılır
  return v < 0 ? `−${text}` : `${sign}${text}`;
}

function thresholdText(l: StockEstimateLine, dil: Dil): string {
  const m = tahminiMetin(dil);
  return l.threshold === null ? m.sayfa.yok : stockQty(l.threshold, l, dil);
}

async function StatusBadge({ line }: { line: StockEstimateLine }) {
  const dil = await istekDili();
  const m = tahminiMetin(dil);
  if (line.critical)
    return (
      <Badge tone="red" dot>
        {m.sayfa.kritik2}
      </Badge>
    );
  if (line.status === "sayim-yok") return <Badge tone="gray">{m.sayfa.sayimYok2}</Badge>;
  if (line.status === "asilpos-oncesi") return <Badge tone="gray">{m.sayfa.sayimAsilposOnce}</Badge>;
  return null;
}

/** Tahmini miktar: "≈ 16,8 LT"; kritikse kırmızı ve kalın, tahmin yoksa "–" */
async function EstimateValue({ line }: { line: StockEstimateLine }) {
  const dil = await istekDili();
  if (line.estimate === null) return <span className="text-ink-quiet">–</span>;
  return (
    <span className={cn("font-semibold tabular", line.critical ? "text-bad" : "text-ink")}>
      ≈ {line.estimate < 0 ? `−${stockQty(-line.estimate, line, dil)}` : stockQty(line.estimate, line, dil)}
    </span>
  );
}

/** Kaç gün yeter: "≈ 4 gün"; eşiğin altındaysa ya da 3 günden azsa kırmızı; bilinmiyorsa "–" */
async function DaysLeft({ line }: { line: StockEstimateLine }) {
  const dil = await istekDili();
  if (line.daysLeft === null) return <span className="text-ink-quiet">–</span>;
  return <span className={cn("tabular", line.critical || line.daysLeft < 3 ? "font-medium text-bad" : "text-ink")}>{daysLeftText(line.daysLeft, dil)}</span>;
}

async function Threshold({ line, branchId }: { line: StockEstimateLine; branchId: string }) {
  const dil = await istekDili();
  const initial = thresholdInputValue(line.threshold, line.factor, dil);
  const suggestion = line.suggestedThreshold !== null ? thresholdInputValue(line.suggestedThreshold, line.factor, dil) : null;
  return <ThresholdInput key={line.threshold ?? "yok"} branchId={branchId} ingredientId={line.ingredientId} name={line.name} unit={birimAdi(line.unit, dil)} factor={line.factor} initial={initial} suggestion={suggestion} />;
}
