import { and, eq, inArray, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { DilKoku } from "@/components/dil/dil-koku";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { MonthPickerSkeleton } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { ButtonLink } from "@/components/ui/button";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { PageSkeleton } from "@/components/ui/misc";
import { ALL_BRANCHES, tillBranches, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { countFactor, shiftMonth } from "@/lib/calc/engine";
import { stockVatSummary } from "@/lib/calc/insights";
import { countGroupOptions } from "@/lib/count-item";
import { countGroupName, datasetCountGroups } from "@/lib/ingredient-lists";
import { STOCK_ESTIMATE_PATH } from "@/lib/stock-estimate";
import { STOCK_ENTRY_PATH } from "@/lib/stok-defteri/mal-girisi";
import { sealedCountNotice } from "@/lib/stok-defteri/muhur";
import { STOCK_LEDGER_PATH } from "@/lib/stok-defteri/turler";
import { adminActor } from "@/lib/roles";
import { acikAdres } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { areaScope, currentBranchScope, currentPhysicalBranch, gorunurSubeler, withBranchScope } from "@/server/branch-scope";
import { availableMonths, loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import { sealedClosingsOf, sealedCountMonths } from "@/server/stok-defteri-muhurlu";

import { counterLine, countComplete, countOpeningNote, countOpeningOf, countStatus, defaultCountMonth, staffCountMonths, stockOverrides } from "./logic";
import { CountMonthPicker, StockCountForm, type FormGroup } from "./stock-form";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { sayimMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => sayimMetin(dil).sayfa.stokSayimi);

/**
 * Sayım başlığı. Yükleme ekranı (`month` null) yüklenen sayfayla aynı boyda çizilir: açıklama aynı metin, ay adının
 * yerinde bir iskelet; ay seçicinin yerinde onun boyunda bir kutu. Böylece içerik gelince sekme satırı aşağı kaymaz,
 * telefonda sekmeye dokunan açıklamaya basmış olmaz (denetim B04 incelemesi, K1).
 */
async function StockHeader({ month, role, picker, branch }: { month: string | null; role: "admin" | "staff"; picker?: ReactNode; branch?: string | null }) {
  const dil = await istekDili();
  const soz = sayimMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  return (
    <PageHeader
      dil={dil}
      path="/panel/sayim"
      role={role}
      title={soz.sayfa.stokSayimi}
      description={
        month ? (
          `${branch ? `${branch} · ` : ""}${monthLabel(month)} ${soz.sayfa.aySonuSayimiAyin}`
        ) : (
          <>
            <span aria-hidden className="inline-block h-3.5 w-[4.5rem] animate-pulse rounded bg-panel align-middle" /> {soz.sayfa.aySonuSayimiAyin}
          </>
        )
      }
      actions={picker ?? <MonthPickerSkeleton />}
      tabs={<SectionTabs dil={dil} section="stok" current="/panel/sayim" role={role} />}
    />
  );
}

export default function StockPage({ searchParams }: PageProps<"/panel/sayim">) {
  return (
    <Suspense fallback={<PageSkeleton rows={12} />}>
      <DilKoku>
        <Suspense
          fallback={
            <>
              {/* Rol ve ay henüz bilinmiyor: iki rolün de gördüğü sekmeler (Sayım, Zayi & ikram), yöneticinin Tutarlılık'ı
                  içerik yüklenince eklenir; başlık yüklenen sayfanınkiyle aynı boyda, sekme satırı yer değiştirmez */}
              <StockHeader month={null} role="staff" />
              <PageSkeleton rows={12} />
            </>
          }
        >
          <StockContent searchParams={searchParams} />
        </Suspense>
      </DilKoku>
    </Suspense>
  );
}

async function StockContent({ searchParams }: { searchParams: PageProps<"/panel/sayim">["searchParams"] }) {
  const dil = await istekDili();
  const soz = sayimMetin(dil);
  const { monthLabel, monthShort } = ortakBicim(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi; şube currentPhysicalBranch
  const kapali = await tipKapisi("/panel/sayim", { admin: user.role === "admin" });
  if (kapali) {
    return <KapaliEkran path="/panel/sayim" baslik={<PageHeader dil={dil} path="/panel/sayim" role={user.role} title={soz.sayfa.stokSayimi} />} kart={kapali} />;
  }
  const sp = await searchParams;
  // Sayım şube başına (docs/SUBE.md): seçili fiziksel şubenin sayımı gösterilir ve ona yazılır ("Tümü" ya da online
  // kanal seçiliyken Tuzla). Birden çok açık şube varken başlık hangi şubenin sayıldığını söyler
  // Şube sorusu kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza ve yurt dışı
  // şubesinin düğmesi çıkmaz; görebildiği tek şube kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli personelde bugünkü gibi
  const [branch, g, scope] = await Promise.all([currentPhysicalBranch(), gorunurSubeler(), currentBranchScope()]);
  const gorunen = tillBranches(g.subeler);
  const branchLabel = gorunen.length > 1 ? branch.name : null;
  // Sorulan şubeler ekranın açık olduğu şubeler (`ekranAcikSubeler`, sayfanın kapısıyla aynı kural): kafe ekranı olan stok
  // sayfası mağazanın düğmesini kimseye (yönetici dahil) göstermez; düğme "bu şubede kullanılmıyor" kartına götürüyordu
  const tills = ekranAcikSubeler("/panel/sayim", g.subeler);
  // "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa sayım formu çizilmeden önce şube sorulur (şube kapsamı C
  // P1-6): önceden sessizce Tuzla'nın sayımı açılıyordu. Kilitli personelin seçimi zaten kendi şubesidir
  if (tills.length > 1 && !tills.some((b) => b.id === scope)) {
    const ay = Array.isArray(sp.ay) ? sp.ay[0] : sp.ay;
    return (
      <>
        <PageHeader dil={dil} path="/panel/sayim" role={user.role} title={soz.sayfa.stokSayimi} description={`${soz.sayfa.aySonuSayimiAyin.charAt(0).toLocaleUpperCase(dil === "en" ? "en" : "tr-TR")}${soz.sayfa.aySonuSayimiAyin.slice(1)}`} tabs={<SectionTabs dil={dil} section="stok" current="/panel/sayim" role={user.role} />} />
        <BranchChooser
          title={soz.sayfa.hangiSubeyiSayiyorsunuz}
          description={soz.sayfa.stokSayimiSubeBasina}
          path="/panel/sayim"
          params={{ ay }}
          branches={tills}
        />
      </>
    );
  }
  // yönetici-kapsamı: sube görünüm düzeyi; şube currentPhysicalBranch
  const isAdmin = user.role === "admin";
  // Stok değeri alanının kipi (şube ayrımı parça 5): şube kipinde FIFO havuzu şubenin ve işletme genelinin faturaları,
  // devir kartı şubenin kendi sayımı (Gelir-gider'e elle yazılan işletme geneli devir gösterilmez); firma kipinde bütün
  // faturalar ve işletme geneli devir (bugünkü gibi). Veri kümesi aynı kuralla okur (dataset.ts, sayılan şubenin kapsamında)
  const [model, valueScope] = await Promise.all([
    loadModel({ scope: branch.id }),
    // şube-ayrımı: alan.stok_degeri
    isAdmin && branchLabel !== null ? withBranchScope(branch.id, () => areaScope("stok_degeri")) : Promise.resolve(ALL_BRANCHES),
  ]);
  const branchValue = !tumuMu(valueScope);
  const ay = Array.isArray(sp.ay) ? sp.ay[0] : sp.ay;
  const requested = ay && /^\d{4}-(0[1-9]|1[0-2])$/.test(ay) ? ay : null;
  // Personel bu ayın sayımını, ayın ilk 10 gününde geçen ayınkini de değiştirebilir (sunucu da reddeder): başka ay
  // açılıp boşuna sayılmasın. Şubenin mühürlü stok dönemini kapatan ay personele kapalıdır (ST1-6 dilim 2a, plan §10.1)
  const sealedMonths = isAdmin ? [] : await sealedCountMonths(branch.id);
  const staffMonths = staffCountMonths().filter((m) => !sealedMonths.includes(m));
  const allowed = (m: string) => isAdmin || staffMonths.includes(m);
  if (!requested || !allowed(requested)) {
    // Adreste ay yoksa: ayın ilk 10 gününde geçen ayın sayımı tamamlanmamışsa geçen ay, değilse bu ay (iş günü, 05:00).
    // Ay adrese yazılır: kayıttan sonraki yenileme (gece yarısı geçse de) ayı değiştiremez. Personelin açamadığı ay
    // istendiyse sayfa bunu söyler (?izinsiz=). Varsayılan ay personele kapalıysa (mühürlü) bu ay: yönlendirme döngüye girmez
    const fallback = defaultCountMonth(new Date(), (m) => countComplete(model.stockSheet(m)));
    const month = allowed(fallback) ? fallback : businessDate().slice(0, 7);
    const q = new URLSearchParams({ ay: month });
    if (requested) q.set("izinsiz", requested);
    // Süzgeçler (?ara, ?durum, ?grup) kalır
    for (const [k, v] of Object.entries(sp)) if (k !== "ay" && k !== "izinsiz" && typeof v === "string") q.set(k, v);
    redirect(`/panel/sayim?${q}`);
  }
  const month = requested;
  const denied = typeof sp.izinsiz === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.izinsiz) && !allowed(sp.izinsiz) ? sp.izinsiz : null;
  const prevMonth = shiftMonth(month, -1);

  const db = getDb();
  const [counters, stockEntries, sealedHere] = await Promise.all([
    db
      .select({ by: s.stockCounts.countedBy, last: sql<Date | string | null>`max(${s.stockCounts.updatedAt})` })
      .from(s.stockCounts)
      .where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branch.id)))
      .groupBy(s.stockCounts.countedBy),
    // Gelir-giderde elle yazılan stok devirleri işletme genelidir: şubenin modeli onları görmez (branchPnlEntry), burada
    // ayrıca okunur (yalnız yönetici; 21 Kasım denetimi #20)
    isAdmin && !branchValue
      ? db
          .select({ month: s.pnlEntries.month, rowKey: s.pnlEntries.rowKey, amount: s.pnlEntries.amount })
          .from(s.pnlEntries)
          .where(and(inArray(s.pnlEntries.month, [month, prevMonth]), inArray(s.pnlEntries.rowKey, ["stock:closing", "stock:opening"])))
      : Promise.resolve([]),
    // Gösterilen ay bu şubenin mühürlü bir stok dönemini kapatıyor mu (yalnız yönetici; personele o ay zaten kapalı).
    // Sayım yöneticiye açık kalır, düzeltme mühürlü döneme kendiliğinden geçmez (ST1-6 dilim 6-3a)
    isAdmin ? sealedClosingsOf(db, month).then((list) => list.find((x) => x.branchId === branch.id) ?? null) : Promise.resolve(null),
  ]);

  const sheet = model.stockSheet(month);
  const prev = model.stockSheet(prevMonth);
  // Ayın alış KDV'leri (docs/AYARLAR.md): sayfanın toplamı (stockSheet) da ayın oranıyla
  const sm = model.settingsAt(month);
  const vat = stockVatSummary(sheet, sm);
  const prevById = new Map(prev.groups.flatMap((g) => g.lines.filter((l) => l.qty !== null).map((l) => [l.ingredient.id, { qty: l.qty as number, unit: l.countUnit }])));
  const ml = monthLabel(month);
  // Sayım düzeni: seçili ay dahil son 6 ayın sayımı tamam mı, yarım mı (countStatus: tek kural); personelin açamadığı
  // ay bağlantı olmaz
  const history = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5)).map((m) => {
    const sh = model.stockSheet(m);
    const st = countStatus(sh);
    return { month: m, short: monthShort(m), label: monthLabel(m), counted: st.counted, total: st.total, hasData: sh.hasData, open: allowed(m) };
  });
  // Gelir-giderde elle girilen stok bu sayımın yerine geçer: sayım ekranı bunu söylemeli. Açılış kâr-zararınki: geçen
  // ayın devreden malı ya da bu ayın "Önceki aydan devir"i elle değiştirilebilir (denetim E-30). Elle yazılan devir
  // işletme genelidir; sayfa şubenin modeliyle açıldığından (model o hücreleri görmez) ayrıca okunur, sayım tutarı
  // şubenin kalır (21 Kasım denetimi #20). Yalnız yönetici görür
  const overrides = stockOverrides(stockEntries, month);
  const opening = isAdmin ? countOpeningOf(overrides, model.closingStock(prevMonth).computed, prev.hasData) : null;

  // Grubun ekrandaki adı Ayarlar › Sayım grupları'ndan; sırası malzemelerin sırası (stockSheet)
  const countGroups = datasetCountGroups(model.ds);
  const groups: FormGroup[] = sheet.groups.map((g, gi) => ({
    key: g.name,
    name: countGroupName(countGroups, g.name, dil),
    rate: vat.groups[gi]?.rate ?? 0,
    mismatches: isAdmin ? (vat.groups[gi]?.mismatches ?? []).map((x) => ({ name: x.ingredient.name, vatRate: x.vatRate })) : [],
    lines: g.lines.map((l) => {
      const p = prevById.get(l.ingredient.id);
      return {
        id: l.ingredient.id,
        name: l.ingredient.name,
        packageDesc: l.ingredient.packageDesc,
        countUnit: l.countUnit,
        unitNow: l.ingredient.countUnit,
        archived: l.archived,
        archivedReason: !l.archived ? null : l.ingredient.active ? "sayilmaz" : "pasif",
        passiveInUse: l.passiveInUse,
        unitChanged: l.unitChanged,
        qty: l.qty,
        prevQty: p?.qty ?? null,
        prevUnit: p?.unit ?? null,
        unitPrice: isAdmin ? l.unitPrice : 0,
        // Yeni ya da değişen miktar bugünkü sayım birimiyle, ayın sonunda geçerli fiyatla (kayıttan sonraki değeriyle aynı)
        unitPriceNow: isAdmin ? model.unitCostAtMonthEnd(l.ingredient.id, month) * countFactor(l.ingredient.countUnit) : 0,
        vatRate: isAdmin ? l.ingredient.vatRate : 0,
        // FIFO (yalnız yönetici): kayıtlı tutar, havuz ve ay sonu fiyatı; formda değişen miktar sunucunun kuralıyla
        // değerlenir (logic.ts lineAmount). Personele fiyat, katman ve tutar gitmez
        amount: isAdmin ? l.amount : 0,
        pool: isAdmin ? l.pool : [],
        fallbackUnit: isAdmin ? l.fallbackUnit : 0,
        factor: l.factor,
        factorNow: countFactor(l.ingredient.countUnit),
      };
    }),
  }));

  return (
    <>
      <StockHeader
        month={month}
        role={user.role}
        branch={branchLabel}
        // Kaydedilmemiş sayım varken ay geçişi önce sorulur (form ay değişince baştan kurulur). Tahmini stok sayılan şubenin
        // (AsilPOS'a geçiş günü seçiliyken, her şubede aynı; docs/STOK-TAHMINI.md).
        // Kaydedilmemiş sayım varken bağlantıyı da form durdurup sorar (useLeaveGuard)
        picker={
          <>
            {model.settings.asilposGecisGunu ? (
              <ButtonLink href={STOCK_ESTIMATE_PATH} variant="secondary">
                {soz.sayfa.tahminiStok}
              </ButtonLink>
            ) : null}
            {/* Sürekli stok (docs/STOK-DEFTERI.md): başlat / durdur ve eldeki stok; bu sürümde yalnız yönetici */}
            {isAdmin ? (
              <ButtonLink href={STOCK_LEDGER_PATH} variant="secondary">
                {soz.sayfa.eldekiStok}
              </ButtonLink>
            ) : null}
            {/* Mal girişi (ST1-4): faturasız gelen mal; personel bugüne yazar, tutarı yalnız yönetici */}
            <ButtonLink href={STOCK_ENTRY_PATH} variant="secondary">
              {soz.sayfa.malGirisi}
            </ButtonLink>
            <CountMonthPicker months={[...new Set([...(isAdmin ? [...availableMonths(model), model.currentMonth] : staffMonths), month])].sort()} value={month} />
          </>
        }
      />
      {/* Şube seçiliyken: Stok değeri alanının kipi (şube ayrımı D); yalnız yöneticide (çip bütün şubeleri görene) */}
      <BranchViewChip area="stok_degeri" className="mb-4" dil={dil} />
      {/* Bu ayın sayımı ay sonunda yapılır; anlık stok Eldeki stok'ta (yalnız yönetici: Eldeki stok yöneticinin ekranı) */}
      {isAdmin && month === model.currentMonth ? (
        <Notice
          tone="neutral"
          size="sm"
          className="mb-4"
          title={soz.sayfa.buAyinSayimiAy}
          text={soz.sayfa.suAnNeKadar}
          action={<NoticeLink href={STOCK_LEDGER_PATH}>{soz.sayfa.eldekiStok}</NoticeLink>}
        />
      ) : null}
      {sealedHere ? <Notice tone="warn" size="sm" className="mb-4" {...sealedCountNotice(sealedHere.name, sealedHere.span, dil)} /> : null}
      <StockCountForm
        key={`${branch.id}:${month}`}
        branchId={branch.id}
        branchLabel={branchLabel}
        month={month}
        monthLabel={ml}
        prevMonthLabel={monthLabel(prevMonth)}
        isAdmin={isAdmin}
        hammaddelerAcik={acikAdres(user, "/panel/hammaddeler") !== null}
        groups={groups}
        extrasVatRate={sm.alisKdvGida}
        valuation={
          isAdmin
            ? {
                fifo: sheet.valuation === "fifo",
                covered: sheet.fifoCovered,
                total: sheet.total,
                start: model.fifoStart ? monthLabel(model.fifoStart) : null,
                shared: branchLabel !== null && !branchValue,
                lots: branchValue ? branch.name : null,
              }
            : null
        }
        extras={sheet.extras.map((e) => ({ name: e.name, unit: e.unit, qty: e.qty, unitPrice: isAdmin ? e.unitPrice : 0, priced: e.unitPrice > 0 }))}
        prevExtras={prev.extras.map((e) => ({ name: e.name, unit: e.unit, qty: e.qty, unitPrice: isAdmin ? e.unitPrice : 0, priced: e.unitPrice > 0 }))}
        hasPrev={prev.hasData}
        history={history}
        prevTotal={opening && (prev.hasData || opening.source !== "sayim") ? { value: opening.value, note: countOpeningNote(opening, month, branchLabel, dil) } : null}
        closingOverride={isAdmin ? overrides.closing : null}
        counter={counterLine(counters, dil)}
        me={user.name}
        denied={denied ? monthLabel(denied) : null}
        // "Listeye ekle": personel yalnız sayımını değiştirebildiği ayda (bu ay, ilk 10 günde geçen ay; sunucu da denetler)
        addItem={
          allowed(month)
            ? {
                groups: countGroupOptions(
                  sheet.groups.map((g) => g.name),
                  [...model.ds.ingredients].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
                  countGroups,
                ),
              }
            : null
        }
      />
    </>
  );
}
