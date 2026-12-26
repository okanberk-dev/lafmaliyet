import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { SectionTabs } from "@/components/panel/section-tabs";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { fixedMonthly, monthOfDate, shiftMonth } from "@/lib/calc/engine";
import { panelGroupOf } from "@/lib/calc/insights";
import type { Role } from "@/lib/constants";
import { categoryName, datasetCategories, isMappableCategory } from "@/lib/invoice-categories";
import { anaParaSubesi, costBranchFormDefault, sortBranches, tillBranches } from "@/lib/branches";
import { cardTwinIds } from "@/lib/asilpos/card-expenses";
import { subeParaBirimi } from "@/lib/para";
import { subeYeri, yabanciKayitNotu, yabanciParada } from "@/lib/yabanci-rapor";
import { acikAdres, genelYazimRet, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadUnwrittenCardExpenses } from "@/server/asilpos/card-expenses";
import { availableMonths, loadModel } from "@/server/data/dataset";
import { expenseExtras } from "@/server/data/expense-extras";
import { supplierSlugOf } from "@/server/data/suppliers";
import { getDb } from "@/server/db";
import type { SubeTipi } from "@/lib/sube-tipi";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { seciliPara } from "@/server/para";

import { harcamaMetin } from "./harcama-metin";
import { expenseSplit } from "./summary";

import { MonthlyExpenses, type CardMissingRow, type CategoryRow, type EntryRow, type FixedCandidate, type InvoiceItem } from "./monthly-expenses";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => harcamaMetin(dil).aylikHarcamalar);

/**
 * `role`: kişinin rolü (ekranı yalnız yönetici açar); `para` seçili şubenin para birimi (P10b: para biriminde kapalı sekme
 * düşer; Türkiye'de ve "Tümü"de null)
 */
async function Header({ actions, role, tip, para }: { actions?: React.ReactNode; role: Role; tip?: SubeTipi | null; para?: string | null }) {
  const dil = await istekDili();
  const m = harcamaMetin(dil);
  return (
    <PageHeader
      path="/panel/harcamalar"
      title={m.aylikHarcamalar}
      description={m.herAyDegisenVe}
      more={para && yabanciParada(para) ? m.girdiginizTutarSubeninPara : m.girdiginizTutarOAyin}
      role={role}
      tabs={<SectionTabs section="giderler" current="/panel/harcamalar" role={role} tip={tip} para={para} dil={dil} />}
      actions={actions}
      dil={dil}
    />
  );
}

export default function ExpensesMonthPage(props: PageProps<"/panel/harcamalar">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/harcamalar">) {
  const dil = await istekDili();
  const m = harcamaMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          {/* Ekranı yalnız yönetici açar (docs/ROLLER.md) */}
          <Header role="admin" />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <EkranKapisi path="/panel/harcamalar" baslik={<PageHeader path="/panel/harcamalar" title={m.aylikHarcamalar} description={m.herAyDegisenVe} dil={dil} />}>
        {/* İstemci bileşenleri (kartlar, liste, pencereler) tutarı sayfanın para birimiyle yazar (P10b) */}
        <SayfaParasi>
          <SayfaIsYeri>
            <Content searchParams={searchParams} />
          </SayfaIsYeri>
        </SayfaParasi>
      </EkranKapisi>
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/panel/harcamalar">["searchParams"] }) {
  const dil = await istekDili();
  // Yalnız yönetici (docs/ROLLER.md); açamayacağı ekrana bağlantı çizilmez (acikAdres)
  const viewer = await requireCan("muhasebe.oku", "sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): işletme geneli harcama ve tedarikçi sayfaları yalnız bütün Türk lirası şubeleri onunsa
  const ortak = yoneticiSubeyiGorur(viewer, null);
  const sp = await searchParams;
  // Seçili şubenin para birimi (P10b): yabancı para birimli şubede yalnız şubenin kendi harcamaları, şubenin para biriminde.
  // Faturalar, cari borçlar ve işletme geneli harcamalar (Türk lirası) orada çizilmez, bağlantıları da (Faturalar ve
  // Tedarikçiler o şubede kapalı)
  const para = await seciliPara();
  const yabanci = yabanciParada(para.birim);
  // para-ağacı: modelden bu sayfaya harcama kayıtları, kategoriler ve sabit gider kalemleri gelir; motorun yemek kartı, komisyon ve bordro metinleri çizilmez
  const model = await loadModel();
  const raw = Array.isArray(sp.ay) ? sp.ay[0] : sp.ay;
  // Varsayılan: bu ay (harcamalar genelde süren ay için girilir)
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : model.currentMonth;
  const prev = shiftMonth(month, -1);
  const months = [...new Set([...availableMonths(model), model.currentMonth, month])].sort();

  const amounts = model.expenseAmounts(month);
  const allEntries = model.ds.expenseEntries ?? [];
  // Şube seçiliyken toplam şubenin kendi kayıtlarıdır; şubesi boş kayıtlar ve bağlı faturalar işletme geneli, ayrı
  // gösterilir (şube kapsamı C P1-4; Gelir-gider'in harcama hücresiyle aynı kural, expenseSplit)
  const branchView = model.ds.branchView?.id ?? null;
  // İşletme geneli giderler alanı "Yalnız not" kipinde (şube ayrımı parça 6): işletme geneli kayıtlar ve faturalar listede
  // ve tutarda yok, yalnız not
  const sharedHidden = Boolean(branchView && model.ds.sharedCostsHidden);
  const split = expenseSplit(allEntries.filter((e) => monthOfDate(e.date) === month), branchView);
  const prevSplit = expenseSplit(allEntries.filter((e) => monthOfDate(e.date) === prev), branchView);
  const prevAmounts = new Map(model.expenseAmounts(prev).map((x) => [x.cat.id, branchView ? (prevSplit.get(x.cat.id)?.own ?? 0) : x.total]));
  const usage = new Map<number, number>();
  for (const e of allEntries) usage.set(e.categoryId, (usage.get(e.categoryId) ?? 0) + 1);

  const invoiceCats = datasetCategories(model.ds);
  const categories: CategoryRow[] = amounts.map(({ cat, entries, invoices, invoicesOwn, invoicesShared, total }) => ({
    id: cat.id,
    name: cat.name,
    section: cat.section,
    panelGroup: cat.panelGroup,
    invoiceCategory: cat.invoiceCategory,
    invoiceCategoryName: cat.invoiceCategory && categoryName(invoiceCats, cat.invoiceCategory),
    monthly: cat.monthly,
    active: cat.active,
    expected: model.expenseExpected(cat, month),
    entryCount: usage.get(cat.id) ?? 0,
    monthEntries: branchView ? (split.get(cat.id)?.own ?? 0) : entries,
    // Yabancı şubede fatura (Türk lirası, işletme geneli) yok: kartı ve satırları çizilmez
    monthInvoices: yabanci ? 0 : sharedHidden ? invoicesOwn : invoices,
    monthTotal: branchView ? (split.get(cat.id)?.own ?? 0) : total,
    prevTotal: prevAmounts.get(cat.id) ?? 0,
    sharedTotal: branchView && !sharedHidden ? (split.get(cat.id)?.shared ?? 0) + invoices : 0,
    ...(sharedHidden && !yabanci && (split.get(cat.id)?.shared ?? 0) + invoicesShared > 0 ? { sharedNote: true } : {}),
  }));

  // Kasadan çıkan fişten yazılan kayıtların fotoğrafı ve kasa günü (veri kümesi dosyalarına dokunmadan)
  const extras = await expenseExtras(month);
  // Cari borcun gideri: "Cari · Sütaş" rozeti tedarikçinin sayfasına götürür (tutar, gün ve kategori orada düzeltilir)
  const cariCards = [...new Set([...extras.values()].flatMap((x) => (x.cariCardId !== null ? [x.cariCardId] : [])))];
  const cariHref = new Map(await Promise.all(cariCards.map(async (id) => [id, await supplierSlugOf(id)] as const)));
  // Şirket kartı (AsilPOS) kayıtları ve olası çift kayıt: aynı gün, aynı tutar ve kategoride elle girilmiş eşi olan kart
  // kaydı ile o elle kayıt işaretlenir; hiçbiri silinmez, birleştirilmez (src/lib/asilpos/card-expenses.ts cardTwinIds)
  const catActive = new Map(amounts.map(({ cat }) => [cat.id, cat.active]));
  const twins = cardTwinIds(
    allEntries
      .filter((e) => monthOfDate(e.date) === month)
      .map((e) => ({
        id: e.id,
        date: e.date,
        branchId: e.branchId ?? null,
        amount: e.amount,
        categoryId: e.categoryId,
        asilposId: extras.get(e.id)?.asilposId ?? null,
        cashOutId: extras.get(e.id)?.cashOutId ?? null,
      })),
  );
  const entries: EntryRow[] = allEntries
    // Yabancı para birimli şubede işletme geneli kayıt zaten gizli (veri kümesi: sharedCostsHidden; P4)
    .filter((e) => monthOfDate(e.date) === month && !(sharedHidden && (e.branchId ?? null) === null))
    .map((e) => {
      const x = extras.get(e.id);
      const card = Boolean(x?.asilposId);
      return {
        id: e.id,
        date: e.date,
        categoryId: e.categoryId,
        description: e.description,
        amount: e.amount,
        paymentMethod: e.paymentMethod,
        note: e.note,
        photoId: x?.photoId ?? null,
        vat: x?.vat ?? null,
        cashOutId: x?.cashOutId ?? null,
        cashOutDate: x?.cashOutDate ?? null,
        cari: x?.cariCardId
          ? { name: x.cariName ?? "", href: !yabanci && cariHref.get(x.cariCardId) ? acikAdres(viewer, `/panel/tedarikciler/${cariHref.get(x.cariCardId)}?sekme=hareketler`) : null }
          : null,
        branchId: e.branchId ?? null,
        shared: Boolean(branchView) && (e.branchId ?? null) === null,
        ...(card ? { companyCard: true, passiveCategory: catActive.get(e.categoryId) === false } : {}),
        ...(twins.has(e.id) ? { twin: true } : {}),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const mapped = new Map(categories.filter((c) => c.invoiceCategory).map((c) => [c.invoiceCategory!, c.id]));
  const invoices: InvoiceItem[] = model.ds.invoices
    .filter((i) => !yabanci && monthOfDate(i.date) === month && mapped.has(i.category) && !(sharedHidden && i.branchId !== branchView))
    .map((i) => ({ id: i.id, date: i.date, supplier: i.supplier, net: i.amount - i.discount, categoryId: mapped.get(i.category)!, invoiceCategory: categoryName(invoiceCats, i.category) }))
    .sort((a, b) => b.date.localeCompare(a.date));

  // Bu ay her ay aynı tutarla sayılan sabit giderler: reklam grubu önce (aylık girişe çevrilebilir)
  const fixed: FixedCandidate[] = model
    .fixedInMonth(month)
    .map((fe) => ({ id: fe.id, name: fe.name, section: fe.section, group: panelGroupOf(fe), amount: fixedMonthly(fe, model.settings) }))
    .filter((f) => f.amount > 0)
    .sort((a, b) => Number(b.group === "reklam") - Number(a.group === "reklam") || b.amount - a.amount);

  // Harcamanın şubesi (docs/SUBE.md › Yazarken hangi şube): form seçer, gönderim anındaki seçim değil. Varsayılan seçili
  // şube; "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa şube sorulur (şube ayrımı 1: sessiz işletme geneli yok).
  // Tek şube açıkken seçim çizilmez
  const [scope, branchRows] = await Promise.all([currentBranchScope(), listBranches()]);
  // Yabancı para birimli şubede harcama yalnız aynı para birimli şubeye yazılır; işletme geneli seçeneği yok (Türk lirası;
  // eylem de reddeder: src/server/para.ts ayniParaKaydi)
  const open = sortBranches(branchRows.filter((b) => b.active && (!yabanci || subeParaBirimi(b) === para.birim)));
  // Aylık harcamalar'a yazılamamış şirket kartı harcamaları (kategorisiz ya da kategorisi panelde yok): yalnız uyarı,
  // hiçbir toplama girmez. Şube seçiliyken yalnız o şubenin; "Tümü"de ve online kanalda ana para birimli şubelerin (tutar
  // Türk lirasıyla yazılır; yabancı para birimli şubenin şilin tutarı burada görünmez, P4). Her satır o günün kasa
  // görünümüne götürür
  const branchNames = new Map(branchRows.map((b) => [b.id, b.name]));
  const cardMissing: CardMissingRow[] = (await loadUnwrittenCardExpenses(getDb(), month, branchView ? [branchView] : branchRows.filter(anaParaSubesi).map((b) => b.id))).map((x) => ({
    id: x.id,
    date: x.date,
    branchName: branchView ? null : (branchNames.get(x.branchId) ?? x.branchId),
    amount: x.amount,
    description: x.description,
    reason: x.reason,
    href: acikAdres(viewer, `/panel/kasa?gun=${x.date}&sube=${encodeURIComponent(x.branchId)}`),
  }));
  const branches = {
    options: open.map((b) => ({ id: b.id, name: b.name })),
    defaultId: costBranchFormDefault(scope, branchRows),
    ask: yabanci ? tillBranches(open).length > 1 : tillBranches(branchRows).length > 1,
    ...(yabanci || !ortak ? { noShared: true as const } : {}),
  };
  const note = yabanci ? yabanciKayitNotu("harcamalar", subeYeri(scope, branchRows, dil), para.birim, dil) : null;

  return (
    <>
      <Header actions={<MonthPicker months={months} value={month} />} role={viewer.role} tip={await seciliSubeTipi()} para={await seciliParaBirimi()} />
      {/* İşletme geneli giderler alanının çipi (şube ayrımı parça 6) */}
      <BranchViewChip area="ortak_gider" className="mb-4" dil={dil} />
      {note ? <Notice tone="neutral" size="sm" className="mb-4" title={note.title} text={note.text} /> : null}
      {/* Ay değişince form baştan kurulur: tarih yeni ayın tarihi olur (yalnız ?ay= değişince istemci durumu korunurdu) */}
      <MonthlyExpenses
        key={month}
        month={month}
        isCurrent={month === model.currentMonth}
        categories={categories}
        entries={entries}
        invoices={invoices}
        fixed={fixed}
        // Harcamaya bağlanabilenler (mal, komisyon ve kafe dışı faturalar zaten ayrı sayılır); pasif olan yalnız bağlıysa
        invoiceCategories={invoiceCats.filter((c) => isMappableCategory(invoiceCats, c.key) && (c.active || mapped.has(c.key))).map((c) => ({ key: c.key, name: c.name }))}
        branches={branches}
        branchName={model.ds.branchView?.name ?? null}
        sharedHidden={sharedHidden}
        cardMissing={cardMissing}
        // Kategoriler bütün şubelere (her kasaya) uygulanır: şubelerle sınırlı yönetici okur, değiştirmez
        kategoriNotu={genelYazimRet(viewer, dil)}
      />
    </>
  );
}
