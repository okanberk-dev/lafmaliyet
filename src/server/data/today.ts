import "server-only";

import { and, count, eq } from "drizzle-orm";

import {
  businessDayRange,
  cashFlags,
  cashFlagsByBranch,
  dayContext,
  karaokeToday,
  systemIssues,
  type CashLite,
  type DayContext,
  type DayFacts,
  type KaraokeToday,
  type OrdersLite,
} from "@/app/panel/bugun/logic";
import { featureInScope, karaokeBranchOf } from "@/lib/branch-features";
import { adminLevel, cashAudience } from "@/lib/roles";
import { CALENDAR_GROUP, turkiyeCihaziOf } from "@/lib/branch-settings/groups";
import { selectedChannel, toplamaSubeleri, tumuMu } from "@/lib/branches";
import { shiftMonth } from "@/lib/calc/engine";
import { priceAlert } from "@/lib/calc/price-impact";
import { branchDayKey, businessDate } from "@/lib/cash-report";
import { pendingCashOutSummary } from "@/lib/cash-outs";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { switchDayFor } from "@/lib/pos/tills";
import { groupNewProposals } from "@/lib/recipe-change";
import type { UpcomingItem } from "@/lib/reminders";
import { dueGroup } from "@/lib/user-reminders";
import { anaParaBiriminde } from "@/lib/ekran-para";
import { subeParasi } from "@/lib/para";
import { isTuruOf } from "@/lib/sube-tipi";
import type { CurrentUser } from "@/server/auth/dal";
import { areaScope, currentBranchScope, currentPhysicalBranch, currentTillBranch, paraKutugu, sharedShownFor, withBranchScope } from "@/server/branch-scope";
import { resolveBranchSetting, resolveForTills } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { blindForStaff, cashReportsBetween, cashRevisionsFor, firstCashReportDate, previousCarryOver, previousCarryOverByBranch, type CashReportDTO } from "@/server/data/cash-reports";
import { ilkBeklenenGun } from "@/server/cash/rapor-baslangici";
import { closedYesterday } from "@/server/closed-days";
import { loadStaffLateEdits, loadUnpricedExtras } from "@/server/data/count-alerts";
import { loadChecklistDays } from "@/server/data/checklists";
import { loadOverduePayouts } from "@/server/data/commission";
import { loadModel } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { pendingHoldSummary } from "@/server/data/price-holds";
import { countStockOnlyReview } from "@/server/data/stock-only-invoices";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { countPendingRequests, loadReviewQueue } from "@/server/data/recipe-requests";
import { loadUnpricedIngredients } from "@/server/data/unpriced";
import { loadDueReminders, type UserReminderDTO } from "@/server/data/user-reminders";
import { asilposNoCountDays } from "@/server/data/asilpos-day";
import { dayWaste } from "@/server/data/waste";
import { countProgress } from "@/server/data/count-progress";
import { getDb, schema as s } from "@/server/db";
import { asilposBekoPhotoTexts, asilposIsBeko, asilposPhotoMarks } from "@/server/asilpos/foto";
import { isProductionRuntime, loadJobsOverview } from "@/server/jobs/alerts";
import { lastParasutSyncOkAt } from "@/server/jobs/runs";
import { loadSessions } from "@/server/karaoke/board";
import { karaokeSecret } from "@/server/karaoke/sync";
import { loadSwitchDays } from "@/server/pos/tills";
import { loadUpcoming } from "@/server/notify/digest";
import { countUnlinkedProducts } from "@/server/parasut/sync";
import { seciliPara } from "@/server/para";
import { readOrdersSnapshot, readOrdersState, type OrdersSnapshot, type OrdersSyncState } from "@/server/site-orders/sync";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { kisininKapsamParasi } from "@/server/ekran-tipi";
import { istekKapsamda, kapsamliKisiOf, ortakGorunur, takvimSubesi } from "@/server/kapsam-kosulu";
import { pendingByKindInScope } from "@/server/staff-requests/branch";

import { opsFacts } from "./today-ops";
import { safe } from "./today-safe";

/**
 * Bugün ekranının verisi (src/app/panel/bugun; satırların kuralları bugun/logic.ts, docs/BUGUN.md). İki rol için ortak
 * olgular (kasa, sayım, hatırlatıcılar, karaoke, uygulama siparişleri, bugünün ve dünün kontrol listeleri, kapalı gün)
 * ve rolün kendi olguları ayrı fonksiyonlarda: personel için yalnız staffFacts çalışır, yöneticinin olguları (ödemeler,
 * faturalar, maliyet modeli, fiyatlar, kasanın bütünlüğü, onaylar, günlük işler) ona hiç yüklenmez (tests/bugun.test.ts
 * kaynaktan denetler). Operasyonun olguları (kasadaki fiyatlar, Tükendi) src/server/data/today-ops.ts'te, iki
 * rolde; o dosyanın personel dalı yalnız personelin yükleyicilerini okur.
 */
export interface TodayData {
  facts: DayFacts;
  /** Geciken ve bugünkü hatırlatıcılar (en çok 50); null: okunamadı */
  reminders: UserReminderDTO[] | null;
  /** Yalnız yönetici: Yaklaşan ödemeler kartının listesi (DashboardPayments) */
  payments: UpcomingItem[] | null;
  /** Şube seçiliyken "Yalnız not" kipinde listeye girmeyen, zamanı gelmiş işletme geneli ödemelerin sayısı (kartta tek satır not; şube ayrımı 2) */
  paymentsSharedHidden: number;
  /** `karaokeHere`: karaoke seçili kapsamda açık (şube özelliği); değilse kartın "Bar ekranı" Siparişler'i açar */
  cafe: { karaoke: KaraokeToday | null; orders: OrdersLite | null; configured: boolean; karaokeHere: boolean };
  renderedAt: string;
}

/**
 * Uygulama siparişlerinden yalnız sayılar: müşteri adları (KVKK) ve tutarlar ekrana taşınmaz. "Teslime hazır" gel-al
 * tezgâhta bekleyendir (#9'dan beri listede kalır), ayrı sayılır. Listenin tazeliği son başarılı çekmeden: kopya yalnız
 * liste değişince yeniden yazılır (`at`), bar ekranının ya da sitenin pinginin her çekmesi onu doğrular; değişmeden
 * duran liste eski sayılmasın.
 */
function ordersLite(snapshot: OrdersSnapshot, state: OrdersSyncState): OrdersLite {
  return {
    at: state.lastOkAt ?? snapshot.at,
    open: snapshot.orders.filter((o) => o.stage !== "ready").length,
    ready: snapshot.orders.filter((o) => o.stage === "ready").length,
  };
}

const toLite = (r: CashReportDTO): CashLite => ({
  date: r.date,
  cashDiff: r.cashDiff,
  zTotal: r.zTotal,
  cash: r.cash,
  card: r.card,
  submittedByName: r.submittedByName,
  revision: r.revision,
  note: r.note,
  ...(r.blind ? { blind: true as const } : {}),
});

/**
 * Ay sonu sayımının ilerlemesi: bu ayın ve geçen ayın sayılan / sayılacak kalemi (countProgress) ve geçen ayın sayımı
 * var mı (sayım ya da ek kalem; stockSheet().hasData ile aynı kural). Geçen ayınki, sayımı ertesi güne kalan ayın
 * satırı için (bugun/logic.ts countPrevious).
 */
async function stockProgress(month: string, prevMonth: string): Promise<NonNullable<DayFacts["stock"]>> {
  const db = getDb();
  // Sayım ve ek kalemleri şube başına: sayım sayfasının şubesi (21 Kasım denetimi #19/#24)
  const sube = (await currentPhysicalBranch()).id;
  const [current, prev, [prevCount], [prevExtra]] = await Promise.all([
    countProgress(month),
    countProgress(prevMonth),
    db
      .select({ id: s.stockCounts.id })
      .from(s.stockCounts)
      .where(and(eq(s.stockCounts.month, prevMonth), eq(s.stockCounts.branchId, sube)))
      .limit(1),
    db
      .select({ id: s.stockExtras.id })
      .from(s.stockExtras)
      .where(and(eq(s.stockExtras.month, prevMonth), eq(s.stockExtras.branchId, sube)))
      .limit(1),
  ]);
  return { month, ...current, prevMonth, prevHasData: Boolean(prevCount || prevExtra), prevCounted: prev.counted, prevTotal: prev.total };
}

/**
 * Rolün kendi olguları ve (yalnız yönetici) kasanın bütünlük uyarıları: rapor gününe göre, "Tümü"de birden çok kasa
 * açıkken `branchDayKey(şube, gün)`a göre
 */
interface RoleFacts {
  facts: Partial<DayFacts>;
  cashFlags: Map<string, string[]> | null;
}

/**
 * Kasa satırlarının kasası (docs/SUBE.md › Kasa raporu: rapor, devir ve bütünlük şubenin kendi kasasınındır):
 * - personel kendi kasasını görür (`till`: kilitli şube, seçili fiziksel şube; "Tümü"de Tuzla), kasa sayfasının
 *   formu da ona yazar;
 * - yönetici "Tümü"de birden çok kasa açıkken her şubeyi ayrı (`tills`); değilse tek kasa (`till`): seçili fiziksel
 *   şube, tek kasa açıkken o (`currentTillBranch`). Online kanal seçiliyken kasa hiç okunmaz (şube ayrımı, 27 Kasım
 *   2026; loadToday › channel): kanalın kasası yok, önceden burada Tuzla'nınki görünüyordu. Zil (bell/kasa.ts bellTills) ve Kasa
 *   sayfası da aynı kasayı okur: online kanalın kasası olmaz, şubesiz okuma `branch_id = 'online'` arayıp hiç rapor
 *   bulamıyordu (dünün eksik raporu görünmüyor, bugünkü "Henüz girilmedi" kalıyordu; denetim 21 Kasım #26).
 */
interface CashView {
  till: string | null;
  tills: { id: string; name: string }[] | null;
}

async function cashView(admin: boolean): Promise<CashView> {
  if (!admin) return { till: await currentTillBranch(), tills: null };
  const [scope, branches, till] = await Promise.all([currentBranchScope(), listBranches(), currentTillBranch()]);
  // "Tümü"nün kasaları ana para birimindekiler (P4: yabancı para birimli şubenin kasası Tümü'de sayılmaz)
  const tills = toplamaSubeleri(branches);
  const many = tumuMu(scope) && tills.length > 1;
  return { till: many ? null : till, tills: many ? tills.map(({ id, name }) => ({ id, name })) : null };
}

/**
 * Yalnız personel: iş gününün zayi / ikram özeti (ikramın menü fiyatıyla değeri gösterilmez; maliyet modeli verilmez)
 */
async function staffFacts(c: DayContext, channel: boolean, dil: Dil): Promise<RoleFacts> {
  // Online kanalın zayisi yok (kasası ve stoğu yok)
  const [waste] = await Promise.all([channel ? null : safe(dayWaste(c.day, undefined, dil))]);
  return {
    // AsilPOS günü (geçiş günü seçili ve iş günü ondan önce değil): ürün ikramı kasada işaretlenir, satırın metni söyler
    facts: { waste: waste ? { count: waste.count, zayi: waste.zayi, ikram: waste.ikram, asilpos: waste.asilpos !== null } : null },
    cashFlags: null,
  };
}

/**
 * Yalnız yönetici; hepsi aynı anda. `cash`: ortak olguların kasa raporu okuması (bütünlük uyarıları onun üstüne).
 * `viewer`: bakan yönetici (kendi ertesi gün düzeltmesi uyarı sayılmaz; zil ile aynı kural). `view`: kasaların
 * görünümü ("Tümü"de birden çok kasa: zincir ve işaretler şube şube).
 */
async function adminFacts(now: Date, viewer: number, cash: Promise<CashReportDTO[] | null>, view: Promise<CashView | null>, dil: Dil): Promise<RoleFacts> {
  // Seçili kapsam (şube ayrımı, 27 Kasım 2026): faturaların, eşlenmemiş ürünlerin, onayların ve ödemelerin sayısı yalnız
  // seçili şubenin (ve işletme genelinin); "Tümü"de hepsi
  const scope = await currentBranchScope();
  // İşletme geneli faturalar şube kipinde yalnız İşletme geneli kayıtlar alanı "Tutarla göster" kipindeyse sayılır (şube ayrımı 2)
  const sharedOn = await sharedShownFor(scope);
  // Yemek kartı seçili kapsamda kullanılıyor mu (şube özelliği; okunamazsa bugünkü gibi var sayılır)
  const commissionHere = Promise.all([currentBranchScope(), listBranches()])
    .then(([scope, branches]) => featureInScope("yemek_karti", scope, branches))
    .catch(() => true);
  const db = getDb();
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): sistemin sorunları gösterilmez; işletme geneli olgular (Paraşüt, hammadde,
  // reçete önerileri, komisyon) yalnız bütün Türk lirası şubeleri onunsa okunur
  const kapsamli = kapsamliKisiOf();
  const isletme = ortakGorunur();
  // Maliyet modeli yalnız zam uyarısı için (personelde hiç kurulmaz). Yabancı para birimli şubede kurulmaz: zam satırı
  // orada düşer (acikIsler; Ürünler kapalı)
  const anaP = listBranches()
    .then((branches) => anaParaBiriminde(kisininKapsamParasi(scope, branches)))
    .catch(() => true);
  // para-ağacı: modelden yalnız sayı okunur; bordro ve yemek kartı bilgi metinleri bu ekranda yazılmaz
  const modelP = anaP.then((ana) => (ana && isletme ? loadModel() : null));
  const month = businessDate(now).slice(0, 7);
  const prevMonth = shiftMonth(month, -1);
  const [system, upcoming, review, unlinked, unpriced, approvals, holds, prices, flags, overdue, countAlerts] = await Promise.all([
    // Günlük işlerin ciddi sorunları (yalnız canlıda; Genel bakış şeridinin "danger" kümesi). Paraşüt işinin hatası,
    // sonradan başarılı bir eşitleme olana kadar (bugun/logic.ts systemIssues; fatura satırı eşitlemeyi sormaz,
    // docs/planlar/CRITIQUE.md §3 today)
    isProductionRuntime() && !kapsamli
      ? safe(Promise.all([loadJobsOverview(now), lastParasutSyncOkAt()]).then(([o, okAt]) => systemIssues(o, now, okAt, dil)))
      : Promise.resolve([]),
    // Şube seçiliyken o şubenin ve işletme genelinin ödemeleri ve faturaları (docs/SUBE.md › Ödemeler); kişinin şube
    // görünümü "Firma geneli" ise bütün şubelerin (şube ayrımı parça 4). Müdürde hep şubesi
    // şube-ayrımı: alan.odemeler
    safe(areaScope("odemeler").then((branch) => loadUpcoming(undefined, { branch }))),
    // Kontrol bekleyen faturalar seçili şubenin ve işletme genelinin (Faturalar'ın süzgeciyle aynı: invoiceScopeWhere);
    // şubesi seçilmemiş fatura tek şubede sayılmaz, "Tümü"de sayılır
    safe(
      Promise.all([
        db
          .select({ n: count() })
          .from(s.invoices)
          .where(and(eq(s.invoices.needsReview, true), invoiceScopeWhere(scope, sharedOn))),
        countStockOnlyReview(db, scope, sharedOn),
        // Kasadan faturalı alımlar, faturası yok (E-42) ve faturası sonradan gelip iki kez sayılanlar; okunamazsa satır
        // yalnız faturaları söyler. Seçili şubenin kasasından çıkanlar (docs/SUBE.md › Ödemeler)
        Promise.all([loadCashOutInvoiceState(db), currentBranchScope().then(async (scope) => [scope, await paraKutugu(scope)] as const)])
          .then(([state, [scope, branches]]) => scopeCashOutInvoiceState(state, scope, branches))
          .catch(() => ({ pending: [], duplicates: [] })),
      ]).then(([[r], stockOnly, { pending, duplicates }]) => ({
        review: r?.n ?? 0,
        stockOnly,
        cashOuts:
          pending.length || duplicates.length
            ? // Faturalar işletme geneli, Türk lirası ("Tümü"de yalnız Türk lirası kasaları); satır yabancı şubede acikIsler ile düşer
              { count: pending.length, summary: pendingCashOutSummary(pending, ortakBicim(dil).paraBicimi(subeParasi(null).birim), dil), ...(duplicates.length ? { duplicates: duplicates.length } : {}) }
            : null,
      })),
    ),
    // Seçili şubenin ve işletme genelinin faturalarındaki eşlenmemiş ürünler (Paraşüt ekranının "Bekleyen" sayısıyla aynı)
    isletme ? safe(countUnlinkedProducts(scope, sharedOn)) : null,
    isletme ? safe(loadUnpricedIngredients()) : null,
    // Onay bekleyenler: reçete değişiklikleri ve yeni ürünler (boyları tek öneri), ilk ürün adları; personel istekleri
    // türüne göre (docs/ONAYLAR.md) ve hepsinin en eskisi
    safe(
      (async () => {
        const [recipe, requests] = await Promise.all([
          (async () => {
            // Reçete önerileri önerenin şubesine göre (proposerScopeWhere)
            if (!isletme || !(await countPendingRequests(scope))) return { changes: 0, newProducts: 0, names: [] as string[], oldest: null };
            const { pending } = await loadReviewQueue(0, scope);
            const changes = pending.filter((r) => r.kind === "change");
            // Öneriden yalnız ad ve sayı okunur (fiyatsız öneride tutar metni kurulmaz); menü Türkiye'nin
            const proposals = groupNewProposals(pending.filter((r) => r.kind === "new").map((r) => ({ id: r.id, name: r.productName, size: r.size, by: r.requestedByName, message: r.message })), subeParasi(null));
            const names = [...new Set([...changes.map((r) => r.productName), ...proposals.map((p) => p.name)])];
            return { changes: changes.length, newProducts: proposals.length, names, oldest: pending[0]?.createdAt ?? null };
          })(),
          // Personel istekleri seçili şubenin (Onaylar'ın kartlarıyla aynı: istekKapsamda)
          pendingByKindInScope(db, scope, now),
        ]);
        const oldest = [recipe.oldest, ...requests.map((r) => r.oldestAt)].filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];
        return {
          changes: recipe.changes,
          newProducts: recipe.newProducts,
          names: recipe.names,
          requests: requests.map(({ kind, count }) => ({ kind, count })),
          oldestAt: oldest?.toISOString() ?? null,
        };
      })(),
    ),
    // Fiyat önerisi seçimle (şube ayrımı parça 5): öbür şubenin faturasından gelen öneri bu şubede sayılmaz
    safe(pendingHoldSummary(scope).then((h) => ({ count: h.count, items: h.items.map(({ name, pct }) => ({ name, pct })) }))),
    // Hammadde zammı: Genel bakış ve zil ile aynı metin (ayda Türk lirası etkisiyle; hammadde fiyatı işletme geneli kayıt,
    // satır yabancı şubede acikIsler ile düşer); personelde ve yabancı şubede model hiç kurulmaz
    safe(
      (async () => {
        const model = await modelP;
        if (!model) return null;
        const pa = await loadPriceAlerts(model);
        const alert = priceAlert(pa.changes, pa.actionable, pa.loss.totalLoss, ortakBicim(dil).paraBicimi(subeParasi(null).birim), dil);
        return alert ? { detail: alert.detail, href: alert.href, count: pa.actionable.length } : null;
      })(),
    ),
    // Kasanın bütünlüğü (kasa'nın kuralları, zil ile aynı; bugun/logic.ts cashFlags): açılış önceki devirle tutmuyor;
    // rapor iş günü kapandıktan sonra kasa alanı değiştirilerek düzeltildi. Zincir
    // listenin en eski gününden önceki son rapordan başlar (en eski gün sıraya güvenmeden bulunur). "Tümü"de birden çok
    // kasa açıkken zincir şube şube, işaretler (şube, gün) anahtarıyla: Marina'nın açılışı Tuzla'nın deviriyle
    // karşılaştırılmaz
    safe(
      cash.then(async (reports) => {
        if (!reports?.length) return new Map<string, string[]>();
        const oldest = reports.map((r) => r.date).sort()[0];
        const v = await view;
        const tills = v?.tills ?? null;
        // Tek kasada devir de o kasanın (raporlar gibi; online kanalda Tuzla)
        // İşaretlerin tutarı seçili şubenin para biriminde (P8a: Kenya'nın kasa satırı KES; Tümü'de ana para birimi)
        const [before, beforeOf, revisions, para] = await Promise.all([
          tills ? null : previousCarryOver(oldest, v?.till ?? undefined),
          tills ? previousCarryOverByBranch(oldest, tills.map((b) => b.id)) : null,
          cashRevisionsFor(reports.filter((r) => r.revision > 1).map((r) => r.id)),
          seciliPara(),
        ]);
        return beforeOf ? cashFlagsByBranch(reports, beforeOf, revisions, viewer, para) : cashFlags(reports, before, revisions, viewer, para);
      }),
    ),
    // Geciken hakedişler (hafif okuma: ekranın 13 ayının Komisyon faturaları ve işaretler; docs/KOMISYON.md). Yemek kartı
    // seçili şubede kullanılmıyorsa satır yok (şube özelliği; docs/SUBE.md › Şube özellikleri)
    // para-ağacı: hakedişten yalnız ad ve tarih okunur; komisyon tutar metinleri bu ekranda yazılmaz
    commissionHere.then((on) => (on && isletme ? safe(loadOverduePayouts()) : null)),
    // Sayımın uyarıları (zil ile aynı; src/server/data/count-alerts.ts): fiyatsız ek kalemler, personelin geç kaydı
    safe(
      Promise.all([loadUnpricedExtras([month, prevMonth]), loadStaffLateEdits(prevMonth)]).then(([extras, edits]) => ({ extras, late: { month: prevMonth, edits } })),
    ),
  ]);
  return {
    facts: { system, payments: upcoming?.items ?? null, paymentsSharedHidden: upcoming?.sharedHiddenDue ?? 0, commission: overdue ? { overdue } : null, invoices: review, unlinked, unpriced, approvals, holds, prices, countAlerts },
    cashFlags: flags,
  };
}

/**
 * Bugün ekranının bütün verisi. Şimdiki zaman oturum okumasından (requireUser, çerez) sonra okunur: Cache Components
 * önceden render ederken saat okumaz; sayfa zaten isteğe göre çizilir.
 */
export async function loadToday(user: CurrentUser, dil: Dil = "tr"): Promise<TodayData> {
  const now = new Date();
  const c = dayContext(now);
  // yönetici-kapsamı: sube okumalar isteğin kapsamıyla; işletme geneli olgular adminFacts'te ayrıca kapalı
  const admin = user.role === "admin";
  const range = businessDayRange(c.day);
  const configured = Boolean(karaokeSecret());
  // Karaoke yalnız karaokenin şubesinde (docs/SUBE.md › Şube özellikleri): "Tümü" ya da karaokenin şubesi seçiliyken;
  // başka şube seçiliyken (şubesine kilitli personelde hep kendi şubesi) ya da karaoke hiçbir şubede açık değilken
  // karaoke satırı yok. Uygulama siparişlerinin satırı da yalnız siparişi açık şubede (ya da "Tümü"de biri açıkken)
  const [karaokeScope, featureRows] = await Promise.all([currentBranchScope(), listBranches()]);
  const karaokeAt = karaokeBranchOf(featureRows);
  const karaokeHere = karaokeAt !== null && istekKapsamda(karaokeAt, karaokeScope);
  const ordersHere = featureInScope("siparis", karaokeScope, featureRows);
  // Kasa satırlarının kasası (CashView): personel kendi kasasını okur; yönetici "Tümü"de iki şubenin raporunu birlikte
  // okur, satırlar şube şube kurulur (ilk raporun günü de şubenin); değilse tek kasanın (online kanalda Tuzla'nın)
  // Online kanal seçiliyken (şube ayrımı, 27 Kasım 2026) kanalın kasası ve stoğu yok: kasa ve sayım okunmaz, satırların
  // yerinde "Bu kanalın kasası ve stoğu yok" (bugun/logic.ts channelRow). Önceden kanal seçiliyken Tuzla'nın kasası okunuyordu
  const channel = selectedChannel(karaokeScope, featureRows);
  const viewP = channel ? Promise.resolve(null) : safe(cashView(admin));
  const tillScoped = <T>(fn: () => Promise<T>) => viewP.then((v) => (v?.till ? withBranchScope(v.till, fn) : fn()));
  // Kör kasa (bulgu 0): personelin AsilPOS günü raporu sayımsız (fark satırda yok)
  const cashP = channel ? Promise.resolve(null) : safe(tillScoped(() => cashReportsBetween(c.yesterday, c.day).then((r) => blindForStaff(r, cashAudience(user.role)))));
  // Kasa raporunun beklendiği saat seçili şubenin (şube ayarı isletme.takvim; "Tümü"de ve online kanalda varsayılan şubenin)
  const eveningHourP = safe(resolveBranchSetting(CALENDAR_GROUP, takvimSubesi(karaokeScope, featureRows)).then((r) => r.value.eveningHour));
  // "Tümü"de kasa satırları her kasanın kendi saatiyle (zil gibi kasa kasa)
  const tillHoursP = safe(viewP.then((v) => (v?.tills?.length ? resolveForTills(CALENDAR_GROUP) : null)));
  const [reports, firstDate, view, tillFirsts, tillClosed, stock, due, sessions, orders, checklists, closed, ops, own, asilposSwitch, switchRaw, noCounts] = await Promise.all([
    cashP,
    // İlk rapor ile raporun beklendiği ilk günün geç olanı (şubenin açılışından önceki gün eksik sayılmaz)
    channel
      ? null
      : safe(tillScoped(() => firstCashReportDate())).then(async (ilk) => {
          const v = await viewP;
          return v?.till ? ilkBeklenenGun(v.till, ilk) : ilk;
        }),
    viewP,
    safe(viewP.then((v) => Promise.all((v?.tills ?? []).map((b) => withBranchScope(b.id, () => firstCashReportDate()).then((ilk) => ilkBeklenenGun(b.id, ilk)))))),
    // Her şubenin dünkü kapalı gün durumu (kapalı gün şubenin): bir şubenin kapalı günü ötekinin satırını gizlemez
    safe(viewP.then((v) => Promise.all((v?.tills ?? []).map((b) => closedYesterday(user, now, b.id))))),
    channel ? null : safe(stockProgress(c.month, c.prevMonth)),
    safe(loadDueReminders(user.id, c.today)),
    karaokeHere ? safe(loadSessions(range.from, range.to, { admin })) : Promise.resolve(null),
    configured && ordersHere ? safe(Promise.all([readOrdersSnapshot(), readOrdersState()]).then(([snapshot, state]) => ordersLite(snapshot, state))) : Promise.resolve(null),
    // Bugünün ve dünün kontrol listeleri tek okumada (iki rol; personel yalnız kendi doldurabildiklerini alır)
    // yönetici-kapsamı: sube düzey; okuma isteğin kapsamıyla
    safe(loadChecklistDays([c.day, c.yesterday], adminLevel(user.role), now)),
    // Dün kafe kapalı mıydı (onaylı ya da onay bekleyen bildirim; kasa ve liste satırları buna bakar)
    safe(closedYesterday(user, now)),
    // Operasyonun olguları (kasadaki fiyatlar, Tükendi, taslak): iki rolde, rolün kendi yükleyicileriyle
    opsFacts(user, now),
    admin ? adminFacts(now, user.id, cashP, viewP, dil) : staffFacts(c, channel !== null, dil),
    // AsilPOS'a geçiş günü: yalnız metinler (günün kasası; okunamazsa ModPOS, bugünkü gibi). Kasanın şubesinin geçiş
    // günü (çok şube): ModPOS'ta kalan şubede metinler ModPOS der
    safe(Promise.all([loadSwitchDays(), currentTillBranch()]).then(([d, b]) => switchDayFor(d, b))),
    // "Tümü"de her şubenin kendi geçiş günü (metinler şubenin kasasına göre)
    safe(loadSwitchDays()),
    // AsilPOS gün sonu geldi ama çekmece sayılmadı (rapor yok): dün ve bugün, kasa başına (tek kasada view.till)
    safe(viewP.then((v) => Promise.all((v?.tills ?? (v?.till ? [{ id: v.till }] : [])).map((b) => asilposNoCountDays([c.yesterday, c.day], b.id).then((d) => [...d]))))),
  ]);

  // Personel: AsilPOS'un otomatik raporunda tek iş gün sonu fotoğrafı (gün sonu tam; src/server/asilpos/foto.ts)
  const photoMarks = !admin && reports?.length ? await safe(asilposPhotoMarks(getDb(), reports.map((r) => r.id))) : null;
  // Tuzla'nın Beko'sunda bekleyen fotoğrafın metni Beko'dan alınan Z raporu (öbür cihazda alan yok: eski Pavo metni)
  const pendingIds = photoMarks && reports ? reports.filter((r) => photoMarks.get(r.id) === "pending").map((r) => r.id) : [];
  const bekoTexts = pendingIds.length ? await safe(asilposBekoPhotoTexts(getDb(), pendingIds, dil)) : null;
  // Günün raporu; şube verilince o şubenin (işaretler de branchDayKey'le)
  const lite = (date: string, branchId?: string): CashLite | null => {
    const r = reports?.find((x) => x.date === date && (branchId === undefined || x.branchId === branchId));
    if (!r) return null;
    const flags = own.cashFlags?.get(branchId === undefined ? date : branchDayKey(branchId, date));
    const mark = photoMarks?.get(r.id);
    const text = bekoTexts?.get(r.id);
    const base = mark ? { ...toLite(r), asilposPhoto: mark, ...(text ? { asilposPhotoText: text } : {}) } : toLite(r);
    return flags?.length ? { ...base, flags } : base;
  };
  const tillHours = await tillHoursP;
  // Gün sonundan önceki akşam metni için şubenin cihazı (Beko'da Pavo anılmaz); okunamazsa eski metin
  const bekoOf = new Map<string, boolean>();
  if (!admin) {
    const ids = view?.tills ? view.tills.map((b) => b.id) : view?.till ? [view.till] : [];
    await Promise.all(ids.map(async (id) => bekoOf.set(id, (await safe(asilposIsBeko(getDb(), id))) === true)));
  }
  // Mağazanın satırı "kafe" yerine "mağaza" der; kafede anahtar yok
  const magazaMi = (id: string | null | undefined) => {
    const isTuru = isTuruOf(featureRows.find((b) => b.id === id)?.businessType);
    return isTuru === "kafe" ? null : { isTuru };
  };
  // Türkiye'nin cihazları olmayan şubede akşam metni fotoğraf istemez; öbür şubede anahtar yok
  const cihazsizMi = (id: string | null | undefined) => (turkiyeCihaziOf(featureRows.find((b) => b.id === id)?.country) ? null : { cihazsiz: true as const });
  const tills = view?.tills
    ? view.tills.map((b, i) => ({
        ...b,
        today: lite(c.day, b.id),
        yesterday: lite(c.yesterday, b.id),
        firstDate: tillFirsts ? (tillFirsts[i] ?? null) : firstDate,
        ...(tillClosed ? { closed: tillClosed[i]?.yesterday ?? null } : {}),
        ...(noCounts ? { noCount: noCounts[i] ?? [] } : {}),
        ...(bekoOf.get(b.id) ? { beko: true } : {}),
        ...cihazsizMi(b.id),
        ...magazaMi(b.id),
        ...(switchRaw !== null ? { asilposSwitch: switchDayFor(switchRaw, b.id) } : {}),
        ...(tillHours?.get(b.id) ? { eveningHour: tillHours.get(b.id)!.value.eveningHour } : {}),
      }))
    : null;
  const eveningHour = (await eveningHourP) ?? undefined;
  const facts: DayFacts = {
    ...own.facts,
    ...ops,
    // yönetici-kapsamı: sube düzey; okuma isteğin kapsamıyla
    role: adminLevel(user.role),
    now,
    eveningHour,
    asilposSwitch,
    channel: channel?.name ?? null,
    cash: reports
      ? {
          today: tills ? (tills[0]?.today ?? null) : lite(c.day),
          yesterday: tills ? (tills[0]?.yesterday ?? null) : lite(c.yesterday),
          firstDate,
          ...(tills ? { tills } : {}),
          ...(!tills && noCounts?.[0]?.length ? { noCount: noCounts[0] } : {}),
          ...(!tills && view?.till && bekoOf.get(view.till) ? { beko: true } : {}),
          ...(tills ? null : { ...cihazsizMi(view?.till), ...magazaMi(view?.till) }),
        }
      : null,
    stock,
    checklists: checklists ? { day: c.day, lists: checklists.get(c.day) ?? [] } : null,
    checklistsYesterday: checklists ? { day: c.yesterday, lists: checklists.get(c.yesterday) ?? [] } : null,
    closed,
  };
  return {
    facts,
    reminders: due
      ? due
          .filter((r) => {
            const g = dueGroup(r, now);
            return g === "overdue" || g === "today";
          })
          .slice(0, 50)
      : null,
    payments: admin ? (facts.payments ?? null) : null,
    paymentsSharedHidden: admin ? (facts.paymentsSharedHidden ?? 0) : 0,
    cafe: {
      karaoke: sessions ? karaokeToday(sessions, c.day, now.getTime()) : null,
      orders,
      configured,
      karaokeHere,
    },
    renderedAt: now.toISOString(),
  };
}
