import "server-only";

import { createHash } from "node:crypto";

import { and, asc, desc, eq, gt, inArray, isNull, like, notLike, or } from "drizzle-orm";

import { ALL_BRANCHES, type BranchRow, type BranchScope, kumeKapsami, silinmis, toplamaSubeleri, yabanciKasalar, tumuMu } from "@/lib/branches";
import { latestSalesMonth } from "@/lib/calc/insights";
import { priceLoss } from "@/lib/calc/price-loss";
import { cariHints, upcomingWithCari } from "@/lib/cari/upcoming";
import { digestItemBranch, scopeUpcoming, type InvoiceBranchRef } from "@/lib/upcoming-scope";
import { pendingCashOutSummary } from "@/lib/cash-outs";
import { PUSH_KEY_PREFIX } from "@/lib/checklist-alerts";
import { allDroppedSentence, ANA_GRUP_ADI, digestItemInGroup, droppedListText, droppedLogSuffix, emailKey, hasFirmDigestGroup, type DigestGroup, type DroppedRecipient } from "@/lib/notify-recipients";
import { epostasizKalemler, epostasizNotu, ozetBolumuAcik, SABAH_OZETI_EKRANLARI, yabanciOzetGruplari, yabanciOzetNotu, type OzetSubesi } from "@/lib/ozet-para";
import { epostaMarkasi, kapsaminMarkasi, markaAdi, markaliGonderen } from "@/lib/eposta-marka";
import { subeDili, type Dil } from "@/lib/dil";
import { alinanKalemler, type Alindi, type Alinanlar, belkiGidenler, belkiKalsin, belkiYaz, DIL_ONEKI, dileGoreGonder, eskiBelkileriSil, kalemeGore, kalemleriIsaretle } from "./dile-gore";
import { birDaha } from "@/server/jobs/bir-daha";
import { capped } from "@/server/jobs/capped";
import { hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { odemelerHata } from "@/lib/odemeler-hata-metin";
import { ozetEpostaMetin } from "@/lib/ozet-eposta-metin";
import { categoryName } from "@/lib/invoice-categories";
import { KONTROL_KUTUSU } from "@/lib/job-health";
import { dueNotifications, todayTR, type NotifyStage, type UpcomingItem } from "@/lib/reminders";
import { anaParaBicimi, subeParasi } from "@/lib/para";
import { logActivity } from "@/server/actions/log";
import { loadModel } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { pendingHoldSummary } from "@/server/data/price-holds";
import { stockOnlyIds } from "@/server/data/stock-only-invoices";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadCariIndex, type CariIndex } from "@/server/data/cari";
import { branchWhere, sharedShownFor, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { ayriBaglantiyla, getDb, schema as s } from "@/server/db";
import { baglantiSinifi } from "@/server/db/kapali";
import { loadInvoiceCategories } from "@/server/invoice-categories";
import { kiskac, ortakGorunur, satirGorunur } from "@/server/kapsam-kosulu";
import { latestParasutRun } from "@/server/jobs/runs";
import { isProductionRuntime, loadEmailProblems } from "@/server/jobs/alerts";

import { extrasNewsWithout, kutularDilde, loadDigestExtras, loadForeignDigestExtras, loadYalnizSubeExtras } from "./digest-extras";
import {
  DIGEST_EXTRA_ANAHTARI,
  digestHoldsPart,
  groupInvoiceSection,
  invoiceNewsOf,
  mergeGroupExtras,
  renderDigest,
  renderDigestPara,
  type DigestExtras,
  type DigestExtrasResult,
  type DigestInvoiceRefs,
  type DigestInvoices,
  type DigestPrices,
  yenidenDenenir,
} from "./digest-template";
import { activeDigestEmails, activeDigestRecipients, adresHedefi, sabahGruplari, sendableRecipients } from "./recipients";
import { isEmailConfigured, resolveFrom, sendFailureText } from "./resend";
import { loadNotifySettings } from "./settings";

export { APP_URL, invoiceNewsOf, renderDigest } from "./digest-template";

/**
 * Etkin hatırlatıcılar, ödenmemiş faturalar ve tedarikçilerin faturasız borçlarından (cari) yaklaşan ödemeler.
 * Vadesiz faturanın tahmini vadesi tedarikçinin cari kartındaki vade gününden (Tedarikçiler; kart adla ve vergi noyla
 * bulunur), yoksa genel ayardan. Tedarikçinin hesabındaki sayılmamış ödeme okuma anında vade sırasıyla düşülür
 * (src/lib/cari/upcoming.ts; tamamen karşılananlar `covered`). Faturasız alımın faturası olabilecek fatura ve kalanı bir
 * Kasa satırını tutan kalem (satır başına bir kalem) sessizdir (ipucuyla; sabah e-postası hatırlatmaz; cariHints). Zil
 * her açılışta çağırır: faturalar tek sorgu, cari hesap tek okuma (loadCariIndex; kayıt yokken kayıt sorguları boş döner).
 */
/**
 * Yaklaşan ödemeler: hatırlatıcılar, ödenmemiş faturalar ve faturasız borçlar. `opts.branch` tek şube verilirse
 * (Ödemeler ve faturalar alanının şube kipi, `areaScope("odemeler")`; docs/SUBE.md › Şube ayrımı) hatırlatıcılar o
 * şubenin ve işletme genelinin, faturalar şubenin ve işletme genelinin (şubesi seçilmemişler `unassigned` sayısında),
 * faturasız borçlar (cari) firmanın "İşletme geneli" bölümünde (`shared`; src/lib/upcoming-scope.ts). Mahsup firmanın
 * hesabıyla yapılır: liste bütün faturalarla kurulur, sonra süzülür. Verilmezse (sabah e-postası, haftalık özet)
 * bütün ödemeler. "Tümü"nde şubeye ait hatırlatıcının başlığına şubesi eklenir ("Kira · Marina"). `dil`: kalemlerin
 * ayrıntı ve ipucu satırının dili (ekranda kişinin, sabah e-postasında alıcının); hangi kalemin geleceği dilden bağımsızdır.
 */
export async function loadUpcoming(today = todayTR(), scope: { branch?: BranchScope; shared?: boolean; dil?: Dil } = {}) {
  const db = getDb();
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): kapsam verilmese de onun şubeleri (kıskaç; öbür hesaplarda ve istek dışında kendisi).
  // İşletme geneli onun değilse faturasız borç, hesap ipucu, cari özeti ve işletme geneli kalemlerin sayısı da yok
  const kapsam = kiskac(scope.branch ?? ALL_BRANCHES);
  const single = !tumuMu(kapsam) ? kapsam : null;
  const ortak = ortakGorunur();
  // İşletme geneli kayıtlar (şubesiz hatırlatıcı, "İşletme geneli" fatura, faturasız borç) şube kipinde yalnız İşletme geneli
  // kayıtlar alanı "Tutarla göster" kipindeyse listede; "Yalnız not" kipinde (varsayılan) listede değil, `sharedHidden` sayısında
  // (şube ayrımı 2, 2 Aralık 2026). `scope.shared` verilmezse kişinin tercihi (sharedShownFor); "Tümü"de hepsi
  const shared = single ? (scope.shared ?? (await sharedShownFor(single))) : true;
  // Bir kez çalışan söz (sorgu kurucusu her `then`de yeniden çalışırdı): liste ve cari okuması paylaşır
  const rowsP = Promise.resolve(
    db
      .select({
        id: s.invoices.id,
        supplier: s.invoices.supplier,
        invoiceNo: s.invoices.invoiceNo,
        date: s.invoices.date,
        dueDate: s.invoices.dueDate,
        payable: s.invoices.payable,
        outstanding: s.invoices.outstanding,
        allocated: s.invoices.allocated,
        ledgerBase: s.invoices.ledgerBase,
        supplierTaxNumber: s.invoices.supplierTaxNumber,
        branchId: s.invoices.branchId,
        companyWide: s.invoices.companyWide,
      })
      // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts); ödenmemiş faturalar Türk lirasıdır
      .from(s.invoices)
      .where(eq(s.invoices.unpaid, true)),
  );
  const acikFaturalarP = rowsP.then((r) => r.map((i) => ({ date: i.date, supplier: i.supplier, tax: i.supplierTaxNumber })));
  // Cari okuması bunu beklemeden düşerse sahipsiz ret sayılmasın; hata `rowsP`'den yine çağırana gider
  acikFaturalarP.catch(() => []);
  const [settings, okunan, rows, index] = await Promise.all([
    loadNotifySettings(),
    // Şube kipinde şubenin ve işletme geneli (şubesiz) hatırlatıcılar okunur; işletme geneli olanlar "Yalnız not" kipinde
    // aşağıda listeden çıkar ve sayılır (kalemin sayısı için okunmaları gerekir)
    db
      .select()
      .from(s.reminders)
      .where(single ? or(eq(s.reminders.branchId, single), isNull(s.reminders.branchId)) : undefined)
      .orderBy(asc(s.reminders.dueDate)),
    rowsP,
    loadCariIndex(today, { unpaid: acikFaturalarP }),
  ]);
  const invoices = rows.map(({ supplierTaxNumber, branchId: _b, companyWide: _c, ...i }) => ({
    ...i,
    termDays: i.dueDate ? null : index.termDays(i.supplier, supplierTaxNumber),
    cardId: index.resolveCard(i.supplier, supplierTaxNumber),
  }));
  const opts = { invoiceDaysBefore: settings.invoiceDaysBefore, invoiceTermDays: settings.invoiceTermDays, dil: scope.dil };
  const debts = (ortak ? index.openDebts : []).flatMap((d) => {
    const card = index.cards.get(d.supplierId);
    return card ? [{ ...d, supplier: card.name, remaining: d.remaining, cardId: card.id, termDays: card.paymentTermDays }] : [];
  });
  // Cari işletme geneli Türk lirası kayıt: ipucunun tutarı açıkça ana para biriminde
  // İpucu faturasız alımın açıklamasını yazar: işletme geneli onun değilse yalnız kendi kasasının satırları
  const hints = cariHints(ortak ? index : { ...index, strong: [] }, invoices, debts, scope.dil === "en" ? ortakBicim("en").paraBicimi(null) : subeParasi(null), scope.dil);
  // Bütün şubeler birlikteyken şubeye ait ödeme hangi şubenin, listede ve e-postada görünsün. Silinenler'deki şubenin
  // ödemeleri "Tümü"den düşer (docs/SUBE.md › Silme ve Silinenler): zil ve sabah e-postası onları hatırlatmaz
  const kutuk = !single && okunan.some((r) => r.branchId) ? await listBranches(db) : null;
  const silinenler = new Set((kutuk ?? []).filter(silinmis).map((b) => b.id));
  // yönetici-kapsamı: sube şubesiz satırı satirGorunur eler
  const reminders = (silinenler.size ? okunan.filter((r) => !r.branchId || !silinenler.has(r.branchId)) : okunan).filter((r) => satirGorunur(r.branchId));
  const branchNames = kutuk ? new Map(kutuk.map((b) => [b.id, b.name])) : null;
  const labelled = branchNames ? reminders.map((r) => (r.branchId ? { ...r, title: `${r.title} · ${branchNames.get(r.branchId) ?? r.branchId}` } : r)) : reminders;
  const up = upcomingWithCari({ reminders: labelled, invoices, debts, credit: index.credit, hints, hrefOf: index.hrefOf }, today, opts);
  // Faturanın şubesi: alanın şube kipinde süzmek ve sabah e-postasında kalemi şubesinin alıcısına göndermek için
  const invoiceBranches = new Map<number, InvoiceBranchRef>(rows.map((r) => [r.id, { branchId: r.branchId, companyWide: r.companyWide }]));
  const reminderBranches = new Map<number, string | null>(reminders.map((r) => [r.id, r.branchId]));
  const scoped = scopeUpcoming({ items: up.items, later: up.later, covered: up.covered }, kapsam, (id) => invoiceBranches.get(id), { shared, reminderBranch: (id) => reminderBranches.get(id) ?? null });
  const items = scoped.items;
  // Takvim için: vadesi listenin ufkundan sonra olan faturalar ve faturasız borçlar (listede ve e-postada yer almaz)
  const laterInvoices: UpcomingItem[] = scoped.later;
  return {
    today,
    settings,
    // Şube kipinde "Yalnız not": işletme geneli hatırlatıcılar şubenin hatırlatıcı listesinde de yok
    reminders: single && !shared ? reminders.filter((r) => r.branchId === single) : reminders,
    items,
    laterInvoices,
    covered: scoped.covered,
    shared: scoped.shared,
    /** "Yalnız not" kipinde şubenin listesine girmeyen işletme geneli kalem sayısı (tek satır not; tutar ve ad yok) */
    sharedHidden: ortak ? scoped.hidden : 0,
    /** `sharedHidden`in zamanı gelmiş (durumu "sonra" olmayan) ve gecikmiş olanları: zilin tek satırı bunları sayar */
    sharedHiddenDue: ortak ? scoped.hiddenDue : 0,
    sharedHiddenOverdue: ortak ? scoped.hiddenOverdue : 0,
    /** İşletme geneli kayıtlar bu okumada listede mi ("Tümü"de ve "Tutarla göster"de evet; şube ayrımı 2) */
    sharedShown: shared,
    unassigned: ortak ? scoped.unassigned : { count: 0, total: 0 },
    invoiceBranches,
    cari: ortak ? cariSummary(index, single) : BOS_CARI,
  };
}

/**
 * Ödemeler, zil ve Genel bakış için cari hesabın özeti: açık faturasız borçlar, hesaptaki para, işlenmemiş Kasa satırları,
 * uyarılar. Cari işletme genelidir; kasa satırı şubenindir (docs/SUBE.md › Ödemeler): tek şube (`single`) verilirse işlenmemiş
 * Kasa satırlarının sayısı yalnız o şubenin kasasını sayar. Liste (`index.kasaPending`) süzülmez: `cariHints` işletme
 * geneli faturaları onunla sessize alır, Tuzla'nın kasasından ödenmiş fatura Marina'da da ödenmiş görünür.
 */
function cariSummary(index: CariIndex, single: string | null = null) {
  const kasaLines = single ? index.kasaPending.filter((l) => l.branchId === single) : index.kasaPending;
  const cardName = (id: number) => index.cards.get(id)?.name ?? "";
  // Faturası gelmeyen alım: tutarı alımın kendisi (ödenmiş olsa da gideri yazılmadı)
  const late = index.lateDebts.map((d) => ({ id: d.id, cardId: d.supplierId, name: cardName(d.supplierId), date: d.date, description: d.description, amount: d.amount, href: index.hrefOf(d.supplierId) ?? null }));
  const strong = index.strong.map((c) => ({ cardId: c.cardId, name: cardName(c.cardId), invoiceId: c.invoiceId, debtIds: c.debtIds, href: index.hrefOf(c.cardId) ?? null }));
  return {
    debts: index.openDebts.length,
    debtTotal: Math.round(index.openDebts.reduce((a, d) => a + d.remaining, 0) * 100) / 100,
    credit: Math.round([...index.credit.values()].reduce((a, v) => a + v, 0) * 100) / 100,
    kasaPending: { count: kasaLines.length, total: Math.round(kasaLines.reduce((a, l) => a + l.amount, 0) * 100) / 100 },
    late,
    strong,
  };
}

/** İşletme geneli onun olmayan sınırlı yöneticinin cari özeti (cari işletme genelidir) */
const BOS_CARI: ReturnType<typeof cariSummary> = { debts: 0, debtTotal: 0, credit: 0, kasaPending: { count: 0, total: 0 }, late: [], strong: [] };

export type CariUpcomingSummary = ReturnType<typeof cariSummary>;

export type DigestResult =
  /** `boxes`: haber olan ek kutuların konu parçaları, parçası olmayanın adı (yalnız varsa; digest-extras.ts) */
  /** `partialError`: birden çok alıcı grubundan biri gidemedi (öbürleri gitti); düşen grubun içeriği günlüğe yazılmadı */
  /**
   * `paraAtlandi`: Türk lirası şubelerinin haberi vardı ama etkin adreslerin hepsi yabancı para birimli şubeye bağlı (adres
   * sayısı; PN09, yalnız varsa). O şubenin kendi özeti ayrıca gider; Türk lirası haberi kimseye gitmedi
   */
  /**
   * `epostasiz`: hiçbir e-postaya girmeyen ödeme kalemlerinin notu (şubesi Ödemeler'i kapalı yabancı para birimli kasa;
   * PN09-eksik, yalnız varsa; src/lib/ozet-para.ts epostasizNotu). Günlük işler bilgi notu olarak yazar
   */
  /**
   * `eksik`: sabah işinde okunamadığı için bu gönderime girmeyen bölümlerin adları (yalnız varsa). Öbür haberler gittiyse not,
   * hiçbir şey gitmediyse adımın hatasıdır: okunamayan bölüm "haber yok" demek değildir (src/lib/job-health.ts). `gecici`:
   * biri süre ya da veritabanı kesintisi yüzünden okunamadı, gün içinde yeniden denemek işe yarar
   */
  | { status: "sent"; count: number; recipients: number; invoices?: number; prices?: number; syncError?: boolean; system?: number; holds?: number; boxes?: string[]; partialError?: string; paraAtlandi?: number; epostasiz?: string; eksik?: string[] }
  /**
   * `off`: neden gitmedi. "disabled" e-posta kapalı, "nokey" Resend kurulmamış (gönderilecek bir şey olsa da gitmezdi);
   * "norecipient" gönderilecek bir şey vardı ama etkin bildirim adresi yok. Yoksa gönderilecek yeni bir şey yoktu.
   * `blocked`: etkin adresler vardı ama hepsi personel ya da pasif hesabın (droppedListText; Günlük işler nedeni yazar)
   */
  | { status: "skipped"; reason: string; off?: "disabled" | "nokey" | "norecipient"; blocked?: string; paraAtlandi?: number; epostasiz?: string; eksik?: string[] }
  | { status: "error"; error: string; epostasiz?: string; eksik?: string[]; gecici?: true };

/** Paraşüt bölümünün anahtarı: her gönderimde yeni satır; "son gönderimden bu yana" buna göre bulunur */
const INVOICE_LOG_PREFIX = "invoices:";
/** İlk kez (hiç gönderim yokken) geriye bakılan süre */
const FIRST_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/** Bölümün (önek) herkese giden son e-postasının anı; hiç yoksa null */
async function sonGonderim(onek: string): Promise<Date | null> {
  const [row] = await getDb()
    .select({ at: s.notificationLog.sentAt })
    .from(s.notificationLog)
    .where(and(like(s.notificationLog.key, `${onek}%`), eq(s.notificationLog.ok, true)))
    .orderBy(desc(s.notificationLog.sentAt))
    .limit(1);
  return row?.at ?? null;
}

/** Sabah e-postasının fatura bölümü ve onu şube grubuna süzmenin bilgisi */
export interface DigestInvoiceLoad {
  invoices: DigestInvoices;
  failedRunKey: string | null;
  sinceKey: string;
  cashOutState: CashOutState;
  refs: DigestInvoiceRefs;
}

/**
 * Sabah e-postasının Paraşüt bölümü: son Paraşüt bölümlü e-postadan bu yana eşitlemenin açtığı faturalar,
 * kontrol bekleyenlerin sayısı, (henüz bildirilmediyse) başarısız son eşitleme ve onay bekleyen hammadde fiyatları
 * (`fresh`: aynı andan bu yana onaya düşenler). `sinceKey` son Paraşüt bölümlü gönderimin anıdır (hiç yoksa ""):
 * aynı gün ikinci gönderimin Resend tekil anahtarı buna göre değişir. Okuma bütün şubelerin (firmaya giden e-posta);
 * şubeye bağlı alıcı grubunun bölümü `refs` ile süzülür (`groupDigestInvoices`). `alindi`: bölümü öbür dil düşerken almış
 * alıcılarınki o andan bu yana (kalanlar).
 */
export async function loadDigestInvoices(alindi?: Date): Promise<DigestInvoiceLoad> {
  const db = getDb();
  const lastSent = alindi ?? (await sonGonderim(INVOICE_LOG_PREFIX));
  const since = lastSent ?? new Date(Date.now() - FIRST_LOOKBACK_MS);
  const [rows, review, [lastRun], holds, cashOuts, categories] = await Promise.all([
    db
      .select({
        supplier: s.invoices.supplier,
        date: s.invoices.date,
        payable: s.invoices.payable,
        category: s.invoices.category,
        needsReview: s.invoices.needsReview,
        unpaid: s.invoices.unpaid,
        dueDate: s.invoices.dueDate,
        branchId: s.invoices.branchId,
        companyWide: s.invoices.companyWide,
      })
      // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3); Paraşüt faturaları Türk lirasıdır
      .from(s.invoices)
      .where(and(eq(s.invoices.origin, "parasut"), gt(s.invoices.createdAt, since)))
      .orderBy(desc(s.invoices.date), desc(s.invoices.id)),
    // Kontrol bekleyenler: şubesiyle (şubeye bağlı alıcı grubu yalnız kendi faturalarını sayar)
    // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3)
    db.select({ id: s.invoices.id, branchId: s.invoices.branchId, companyWide: s.invoices.companyWide }).from(s.invoices).where(eq(s.invoices.needsReview, true)),
    // Tedarikçi geçmişi (tek tedarikçi, elle) günlük eşitlemenin sağlığına sayılmaz; hesap başına son çalışma, hatalı önce
    latestParasutRun(db).then((r) => (r ? [r] : [])),
    pendingHoldSummary().catch((e) => {
      console.error("Sabah e-postası fiyat onayları", e);
      return null;
    }),
    // Kasadan faturalı alımlar, faturası yok (E-42) ve faturası sonradan gelip iki kez sayılanlar
    loadCashOutInvoiceState(db).catch((e) => {
      console.error("Sabah e-postası kasadan faturalı alımlar", e);
      return { pending: [], duplicates: [] };
    }),
    loadInvoiceCategories(db),
  ]);
  // Kontrol bekleyenlerin kategorisi tahmin olmayanı: kalemi hammaddeye bağlı, mal alışı sayılmıyor (E-07)
  const stockOnly = new Set(
    await stockOnlyIds(
      db,
      review.map((r) => r.id),
    ).catch((e) => {
      console.error("Sabah e-postası mal alışı sayılmayan faturalar", e);
      return [] as number[];
    }),
  );
  const sinceIso = since.toISOString();
  const holdRefs = (holds?.items ?? []).map((i) => ({ name: i.name, pct: i.pct, branch: i.branch, fresh: i.createdAt > sinceIso }));
  const priceHolds = digestHoldsPart(holdRefs);
  let syncError: string | null = null;
  let failedRunKey: string | null = null;
  if (lastRun?.status === "error" && Date.now() - lastRun.startedAt.getTime() < 36 * 60 * 60 * 1000) {
    const key = `syncfail:${lastRun.id}`;
    const [already] = await db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(eq(s.notificationLog.key, key)).limit(1);
    if (!already) {
      syncError = (lastRun.message ?? "bilinmeyen hata").slice(0, 300);
      failedRunKey = key;
    }
  }
  // Hesaplanan `since` değil kayıt anı: ilk gönderimde "şimdi − 24 saat" her çağrıda değişir, eşzamanlı iki gönderim
  // (sabah işi + elle) aynı anahtarı paylaşmazdı
  const reviewRefs = review.map((r) => ({ branchId: r.branchId, companyWide: r.companyWide, stockOnly: stockOnly.has(r.id) }));
  return {
    invoices: {
      items: rows.map((r) => ({ supplier: r.supplier, date: r.date, payable: r.payable, category: categoryName(categories, r.category), needsReview: r.needsReview, unpaid: r.unpaid, dueDate: r.dueDate })),
      reviewCount: reviewRefs.length,
      stockOnlyCount: reviewRefs.filter((r) => r.stockOnly).length,
      cashOuts: cashOutPartOf(cashOuts),
      syncError,
      priceHolds,
    },
    failedRunKey,
    sinceKey: lastSent?.toISOString() ?? "",
    cashOutState: cashOuts,
    refs: { items: rows.map((r) => ({ branchId: r.branchId, companyWide: r.companyWide })), review: reviewRefs, holds: holdRefs },
  };
}

type CashOutState = Awaited<ReturnType<typeof loadCashOutInvoiceState>>;

/**
 * Şubeye bağlı alıcı grubunun fatura bölümü (şube ayrımı; sahibin isteği 27 Kasım 2026): yeni faturalar, kontrol
 * bekleyenler ve onay bekleyen fiyatlar grubun şubelerinin (`groupInvoiceSection`, saf kural digest-template.ts'te),
 * kasadan faturalı alımlar kasanın şubesinin (eşleştirme bütün şubelerle yapıldı; yalnız gösterim süzülür). Bütün
 * şubelerin grubunda (boş) olduğu gibi. Sabah e-postası ve önizlemesi
 */
/**
 * Fatura bölümünün kasadan faturalı alımları ana para birimindeki kasalarınkiler (P6): eşleştirme bütün şubelerle yapıldı
 * (loadCashOutInvoiceState), yabancı para birimli şubenin alımı firmaya giden e-postaya ve önizlemeye girmez (P4
 * scopeCashOutInvoiceState). Yabancı şube yokken yükleme olduğu gibi döner (aynı nesne)
 */
export function digestInvoicesInMainCurrency<L extends Pick<DigestInvoiceLoad, "invoices" | "cashOutState">>(load: L, branches: readonly BranchRow[]): L {
  const cashOutState = scopeCashOutInvoiceState(load.cashOutState, ALL_BRANCHES, branches);
  if (cashOutState === load.cashOutState) return load;
  return { ...load, cashOutState, invoices: { ...load.invoices, cashOuts: cashOutPartOf(cashOutState) } };
}

export function groupDigestInvoices(load: Pick<DigestInvoiceLoad, "invoices" | "cashOutState" | "refs">, branchIds: readonly string[], hasFirmGroup = true, yalnizSube = false, dil: Dil = "tr"): DigestInvoices {
  const { invoices, cashOutState, refs } = load;
  if (!branchIds.length) return dil === "tr" ? invoices : { ...invoices, cashOuts: cashOutPartOf(cashOutState, dil) };
  // Paraşüt hesabının hatası ve şubesi seçilmemiş faturanın fiyat önerisi işletme genelinin: işletme geneli onun olmayan sınırlı
  // yöneticinin e-postasına (`yalnizSube`; digestGroups) girmez
  const bolum = yalnizSube ? groupInvoiceSection({ ...invoices, syncError: null }, { ...refs, holds: refs.holds.filter((h) => h.branch !== null) }, branchIds) : groupInvoiceSection(invoices, refs, branchIds, hasFirmGroup);
  return {
    ...bolum,
    cashOuts: cashOutPartOf({ pending: cashOutState.pending.filter((r) => branchIds.includes(r.branchId)), duplicates: cashOutState.duplicates.filter((r) => branchIds.includes(r.branchId)) }, dil),
  };
}

function cashOutPartOf({ pending, duplicates }: CashOutState, dil: Dil = "tr"): DigestInvoices["cashOuts"] {
  return pending.length || duplicates.length
    ? { count: pending.length, summary: pendingCashOutSummary(pending, anaParaBicimi(dil), dil), ...(duplicates.length ? { duplicates: duplicates.length } : {}) }
    : null;
}

/**
 * Şubeye bağlı alıcı grubunun ek kutuları (şube kapsamı C P1-11): her şubenin kutuları kendi kapsamıyla, yalnız okunarak
 * (önizleme gibi). Birden çok şubeli grupta (üç ve daha çok kasa) aynı kutu bütün şubelerin verisinden yeniden kurulur
 * (mergeGroupExtras): konu, başlık ve satır sınırı toplamı söyler. Bütün şubeler grubunun kutuları bunu kullanmaz (bugünkü
 * tek yükleme)
 */
async function branchGroupExtras(today: string, branchIds: readonly string[], yalnizSube = false, dil?: Dil, gitmis?: ReadonlySet<string>): Promise<DigestExtrasResult> {
  return mergeGroupExtras(await Promise.all(branchIds.map((id) => (yalnizSube ? loadYalnizSubeExtras(today, id, dil, gitmis) : loadDigestExtras(today, { preview: true, scope: id, dil, gitmis })))));
}

/** Grubun e-postasının kapsam notu; verilmezse şube grubunun olağan notu (branchDigestNote), firmaya gidende not yok */
export function digestGrupNotu(g: Pick<DigestGroup, "ana" | "yalnizSube"> & { branch: string | null }, dil: Dil = "tr"): string | undefined {
  const m = ozetEpostaMetin(dil);
  if (g.ana) return m.anaGrupNotu;
  return g.yalnizSube ? m.yalnizSubeNotu(g.branch) : undefined;
}

/**
 * Alıcı grubunun ek kutuları (kontrol listesi, belge, onay): şubeye bağlı grupta branchGroupExtras; "Türk lirası şubeleri"
 * grubunda (K19) firmaya giden e-postanınki gibi tek yükleme, ama Türk lirası kasalarının kümesiyle (şubesi bilinmeyen kayıt
 * dahil): yabancı kasanın belgesi, listesi ve isteği girmez. Firmaya giden grupta null (çağıran kapsamsız yükler, bugünkü gibi)
 */
export function digestGroupExtras(today: string, g: Pick<DigestGroup, "branchIds" | "ana" | "yalnizSube">, tills: readonly { id: string }[], dil?: Dil, gitmis?: ReadonlySet<string>): Promise<DigestExtrasResult> | null {
  if (g.ana) return loadDigestExtras(today, { preview: true, scope: kumeKapsami(tills.map((t) => t.id), true), dil, gitmis });
  return g.branchIds.length ? branchGroupExtras(today, g.branchIds, g.yalnizSube, dil, gitmis) : null;
}

/** Zam bölümünün anahtarı: her gönderimde yeni satır; yalnız son zam e-postasından sonraki zamlar yeni sayılır */
const PRICE_LOG_PREFIX = "prices:";

/**
 * Sabah e-postasının zam bölümü: son zam bölümlü e-postadan (yoksa son 24 saatten) bu yana fiyatı artan
 * hammaddeler, bu yeni zamların ayda kaç lira kâr götürdüğü (son satış ayıyla; price-loss.ts) ve fiyatı hedefin
 * altında kalan ürünler. Yeni zam yoksa null (her sabah aynı zam yinelenmez). `alindi`: loadDigestInvoices'taki gibi.
 */
export async function loadDigestPrices(alindi?: Date): Promise<DigestPrices | null> {
  const since = (alindi ?? (await sonGonderim(PRICE_LOG_PREFIX)) ?? new Date(Date.now() - FIRST_LOOKBACK_MS)).toISOString();
  const model = await loadModel();
  const pa = await loadPriceAlerts(model);
  const fresh = pa.changes.filter((c) => c.pct > 0 && c.changedAt > since);
  if (!fresh.length) return null;
  // Yalnız yeni zamların etkisi (pencerenin bütün zamları Ürünler'de)
  const loss = priceLoss(model, fresh, latestSalesMonth(model));
  const monthlyOf = new Map(loss.ingredients.map((i) => [i.ingredientId, i.monthly]));
  return {
    changes: fresh.map((c) => ({ name: c.name, unit: c.unit, before: c.before, after: c.after, pct: c.pct, monthly: loss.basis ? (monthlyOf.get(c.ingredientId) ?? 0) : null })),
    products: pa.actionable.map((p) => ({ name: p.name, size: p.size, price: p.price, suggestedPrice: p.suggestedPrice, basis: p.basis, ratioBefore: p.ratioBefore, ratioAfter: p.ratioAfter })),
    productCount: pa.actionable.length,
    monthlyTotal: loss.basis ? loss.totalLoss : null,
    basisMonth: loss.basis?.month ?? null,
  };
}

/**
 * Sabah e-postasının kalemlerini almış adresler (bir dili düşmüş gönderimler; dile-gore.ts). Fatura ve zam bölümü bütün
 * bir bölümdür, kalemi değil anı vardır: sonradan herkese giden bölümden eski işaret düşer
 */
async function sabahAlinanlari(alinan: Alinanlar): Promise<Alinanlar> {
  if (!alinan.size) return alinan;
  const [inv, zam] = await Promise.all([sonGonderim(INVOICE_LOG_PREFIX), sonGonderim(PRICE_LOG_PREFIX)]);
  const sonu = new Map([["inv", inv], ["zam", zam]]);
  return new Map([...alinan].map(([e, k]) => [e, new Map([...k].filter(([id, a]) => a.an.getTime() > (sonu.get(id)?.getTime() ?? 0)))]));
}

/** Alınmış kalemlere, bugün gönderilip sonucu günlüğe geçmemiş olanlar da (dile-gore.ts › belkiGidenler) */
function belkilerle(alinan: Alinanlar, belki: Awaited<ReturnType<typeof belkiGidenler>>, gun: string): Alinanlar {
  const hepsi = new Map([...alinan].map(([e, k]) => [e, new Map(k)]));
  for (const b of belki) {
    for (const e of b.to) {
      if (!hepsi.has(e)) hepsi.set(e, new Map());
      // Eski bir iletinin belirsizliği, adresin sonradan kesin aldığını geri almaz
      const once = hepsi.get(e)!.get(b.kalem);
      if (!once || once.an < b.an) hepsi.get(e)!.set(b.kalem, { gun, an: b.an });
    }
  }
  return hepsi;
}

/** Sabah işinde fatura, zam ve günlük iş bölümlerinin her biri en çok bu kadar beklenir (ms); ek kutular kendi 4 saniyesinde */
export const BOLUM_SINIRI_MS = 8_000;

/** Okunamadığında notta geçen bölümler, nottaki sırayla */
const BOLUM_ADLARI = ["faturalar", "zamlar", "günlük işler"] as const;
type BolumAdi = (typeof BOLUM_ADLARI)[number];
/** Ek kutuların Günlük işler'in notundaki adları */ // dil-sabit-blok: kayda yazılır
const KUTU_ADI: Record<keyof DigestExtras, string> = {
  commission: "komisyon ve hakediş",
  kontrol: KONTROL_KUTUSU,
  approvals: "onay bekleyenler",
  staffDocs: "personel belgeleri",
  azKalan: "azalan ürünler",
};

/** Fatura bölümü okunamadığında: bölüm yazılmaz, günlüğe de işlenmez; o andan bu yana gelenler sonraki sabah söylenir */
const FATURASIZ: DigestInvoiceLoad = {
  invoices: { items: [], reviewCount: 0 },
  failedRunKey: null,
  sinceKey: "",
  cashOutState: { pending: [], duplicates: [] },
  refs: { items: [], review: [], holds: [] },
};

/** İkinci dilin okuması, gönderim sınırına bu kadar kala beklenmez: bütün grupların gönderimine kalan pay (ms) */
const DIL_GONDERIM_PAYI_MS = 8_000;

/**
 * Günlük sabah e-postası: bugün haber verilmesi gereken ve daha önce gitmemiş ödemeler, Paraşüt'ten gelen yeni
 * faturalar, kontrol bekleyenler, eşitleme hatası, yeni hammadde zamları, ek kutular (digest-extras.ts) ve (canlıda)
 * günlük işlerin sorunları (dünkü sabah işi, bu sabahki Paraşüt işi) tek iletide. Hiçbiri yoksa e-posta gitmez.
 * `syncedToday`: sabah işi bugün Paraşüt eşitlemesinin yapıldığını biliyorsa (verilmezse sorulur). `sendDeadlineAt`:
 * sabah işinin gönderim sınırı (jobStart + 48 sn, src/server/jobs/capped.ts); elle gönderimde yok (bugünkü gibi).
 *
 * E-posta işletmenin tamamı içindir (docs/SUBE.md › Neyi süzer): bütün okumalar seçiciden bağımsız "Tümü"yle
 * (`withBranchScope`). Sabah işinde şube seçimi yoktur; "Bugünküleri şimdi gönder" ise yöneticinin seçimiyle okuyordu:
 * Marina seçiliyken zammın "ayda ≈ X ₺"ı Marina'nın satışından hesaplanıp gidiyor, `prices:` kaydı da sabah işinin
 * işletme geneli rakamı göndermesini engelliyordu (denetim 21 Kasım #18).
 */
export async function runReminderDigest(trigger: "cron" | "manual", ctx: { syncedToday?: boolean; sendDeadlineAt?: number } = {}): Promise<DigestResult> {
  // şube-ayrımı: eposta.firma
  return withBranchScope(ALL_BRANCHES, () => sendReminderDigest(trigger, ctx));
}

async function sendReminderDigest(trigger: "cron" | "manual", ctx: { syncedToday?: boolean; sendDeadlineAt?: number }): Promise<DigestResult> {
  const db = getDb();
  // şube-ayrımı: eposta.firma
  const { today, settings, items, reminders, invoiceBranches } = await loadUpcoming();
  if (!settings.emailEnabled) return { status: "skipped", reason: odemelerHata.tr.ePostalarKapali, off: "disabled" };
  if (!isEmailConfigured()) return { status: "skipped", reason: odemelerHata.tr.anahtarYok, off: "nokey" };

  // Ek kutular ötekilerle aynı anda yüklenir (her biri en çok 4 sn; hata fırlatmaz)
  const extrasP = loadDigestExtras(today);
  const due = dueNotifications(items);
  const sent = due.length ? await db.select({ key: s.notificationLog.key }).from(s.notificationLog).where(inArray(s.notificationLog.key, due.map((d) => d.key))) : [];
  const sentKeys = new Set(sent.map((r) => r.key));
  const fresh = due.filter((d) => !sentKeys.has(d.key));
  // Okunamayan tek bölüm e-postayı düşürmez (docs/BILDIRIMLER.md › Bölüm sınırı): sabah işinde her bölüm en çok 8 saniye
  // beklenir ve kendi bağlantısıyla okur (takılan bölüm ortak havuzu tutmasın), hata veren de atlanır. Veritabanına ulaşılamadıysa
  // fatura bölümünün hatası fırlar: sabah işi adımı bir kez daha dener (birDaha). Elle gönderimde sınır yok
  const eksik = new Set<string>();
  let gecici = false;
  /** Okunamayan bölümler; değeri yeniden denemenin işe yarayıp yaramadığı (süre ya da kesinti) */
  const dusenBolumler = new Map<BolumAdi, boolean>();
  const sinirli = ctx.sendDeadlineAt !== undefined;
  /** `yineler`: yedek boş değil, alıcının daha önce aldığı bölümdür; eksik sayılmaz */
  const bolum = async <T>(ad: BolumAdi, oku: () => Promise<T>, yedek: T, yineler = false): Promise<T> => {
    try {
      return sinirli ? await ayriBaglantiyla(BOLUM_SINIRI_MS, oku) : await oku();
    } catch (e) {
      if (ad === "faturalar" && (!sinirli || baglantiSinifi(e) !== null)) throw e;
      console.error(`Sabah e-postası ${ad} bölümü okunamadı; e-posta onsuz gidiyor`, e);
      if (!yineler) dusenBolumler.set(ad, yenidenDenenir(e));
    }
    return yedek;
  };
  const [invoiceLoadAll, prices, system] = await Promise.all([
    bolum("faturalar", () => loadDigestInvoices(), FATURASIZ),
    bolum("zamlar", () => loadDigestPrices(), null),
    // Günlük işlerin henüz e-postayla bildirilmemiş sorunları (yalnız canlıda; işler yalnız orada çalışır)
    isProductionRuntime() ? bolum("günlük işler", () => loadEmailProblems("digest", { syncedToday: ctx.syncedToday }), []) : [],
  ]);
  const { failedRunKey: hataAnahtari, sinceKey } = invoiceLoadAll;
  const extras = await extrasP;
  const kutuEksigi = (r: DigestExtrasResult) => {
    for (const k of r.okunamayan ?? []) eksik.add(KUTU_ADI[k]);
    gecici ||= !!r.gecici;
  };

  // Alıcı grupları (şube kapsamı C P1-11): şubesi seçilmemiş adresler bugünkü tek e-postayı alır; şubeye bağlı adresler o
  // şubenin başlığıyla ayrı e-posta (şubenin ve işletme genelinin ödemeleri, şubenin kontrol listeleri, onay bekleyen
  // istekleri, sayımı, ModPOS föyü ve kasasından çıkan faturalı alımları). Bütün grupların içeriği gönderimden ÖNCE
  // kurulur: bir grubun günlüğe yazdığı anahtar ("kontrol:<gün>") öbür grubun kutusunu düşürmesin. Şube grubunun
  // kutuları yalnız okunur (önizleme gibi)
  const [recipientRows, branchRows] = await Promise.all([activeDigestRecipients(db), listBranches(db)]);
  // Para birimi (P6, PN09; docs/BILDIRIMLER.md › Başka para birimli şubenin alıcısı): Türk lirası grupları ve "bütün
  // şubeler" ölçüsü ana para birimindeki kasalarla; kasadan faturalı alımlar da onlarınki. Para birimi Türk lirası olmayan
  // kasaya açıkça bağlı alıcı o şubenin AYRI e-postasını alır (aşağıda, yabancı gruplar). Yabancı şube yokken bugünkü gibi
  const tills = toplamaSubeleri(branchRows);
  const foreignTills = yabanciKasalar(branchRows);
  const invoiceLoad = digestInvoicesInMainCurrency(invoiceLoadAll, branchRows);
  const { invoices } = invoiceLoad;
  // Kontrol bekleyen ve eski onay bekleyen sayısı tek başına her gün e-posta göndermez; yeni fatura, hata ya da yeni
  // onaya düşen fiyat varsa bölümde yer alır. Ek kutulardan yalnız haber olanlar (tahmin değil) e-postayı gönderir
  const invoiceNews = invoiceNewsOf(invoices);
  const reminderBranch = new Map(reminders.map((r) => [r.id, r.branchId ?? null]));
  // Kalemin şubesi: hatırlatıcının ve şubeye seçilmiş faturanın (şube ayrımı parça 4); işletme geneli, şubesi seçilmemiş
  // fatura ve faturasız borç her gruba gider
  const itemBranch = (item: UpcomingItem) => digestItemBranch(item, (id) => reminderBranch.get(id) ?? null, (id) => invoiceBranches.get(id));
  // Şubesi yabancı para birimli kasa olan kalem Türk lirası e-postasına hiç girmez: tutarı o şubenin parasıdır (PN09;
  // bugün böyle hatırlatıcı açılamaz, Ödemeler o şubede kapalı). Yabancı kasa yokken `fresh`in kendisi
  const foreignIds = new Set(foreignTills.map((b) => b.id));
  const trFresh = foreignIds.size ? fresh.filter((f) => !foreignIds.has(itemBranch(f.item) ?? "")) : fresh;
  // Şubeleri açıkça yazılmış adres (K19): yabancı kasa varken "Türk lirası şubeleri" grubu; işletme geneli onun olmayan, şubelerle
  // sınırlı yöneticinin adresi (docs/ROLLER.md; hesabı ya da yazdığı adres) işletme geneli bölümleri olmayan şube e-postasını alır
  const recipientGroups = await sabahGruplari(db, recipientRows, tills, foreignTills.length > 0);
  const subeleri = new Map(recipientRows.map((r) => [emailKey(r.email), r.branchIds]));
  // Firmaya giden grup yoksa şubesiz kalemler (işletme geneli, şubesi seçilmemiş) şube gruplarına gider; kaçmasın
  const hasFirmGroup = hasFirmDigestGroup(recipientGroups);
  // `kalan`: içeriğin bir bölümünü öbür dil düşerken almış alıcılar (aşağıda, kalanIcerik); yoksa bütün içerik
  const grupIcerigi = async (g: (typeof recipientGroups)[number], kalan?: { gitmis: ReadonlySet<string>; imza: string; ayniGun: boolean; load: DigestInvoiceLoad; hataAnahtari: string | null; prices: DigestPrices | null }) => {
    const load = kalan?.load ?? invoiceLoad;
    const branch = g.branchIds.length ? g.branchIds.map((id) => tills.find((b) => b.id === id)?.name ?? id).join(", ") : null;
    const kutular = (await digestGroupExtras(today, g, tills, undefined, kalan?.gitmis)) ?? (kalan ? await loadDigestExtras(today, { preview: true, gitmis: kalan.gitmis }) : extras);
    const groupExtras = kalan?.ayniGun ? { ...kutular, news: kutular.logKeys.length > 0 } : kutular;
    // İşletme geneli bölümler (şubesiz kalem ve fatura, zam, günlük işler) yalnız sınırlı yöneticilerin grubunda yok
    const ortakGirer = hasFirmGroup || !!g.yalnizSube;
    const groupPrices = g.yalnizSube ? null : kalan ? kalan.prices : prices;
    const groupSystem = g.yalnizSube ? [] : kalan ? system.filter((p) => !kalan.gitmis.has(p.key)) : system;
    const kalanlar = kalan ? trFresh.filter((f) => !kalan.gitmis.has(f.key)) : trFresh;
    const groupFresh = g.branchIds.length ? kalanlar.filter((f) => digestItemInGroup(itemBranch(f.item), g.branchIds, ortakGirer)) : kalanlar;
    // Fatura bölümü grubun şubelerinin ve işletme genelinin; kasadan faturalı alımlar kasanın şubesinin (eşleştirme
    // bütün şubelerle yapıldı; yalnız gösterim süzülür). Grubun fatura haberi kendi bölümünden: öbür şubenin yeni
    // faturası bu grubun e-postasını göndermez
    const groupInvoices = groupDigestInvoices(load, g.branchIds, ortakGirer, g.yalnizSube);
    const groupInvoiceNews = g.branchIds.length || kalan ? invoiceNewsOf(groupInvoices) : invoiceNews;
    const news = groupFresh.length > 0 || groupInvoiceNews || !!groupPrices || groupSystem.length > 0 || groupExtras.news;
    return { ...g, branch, kalan, extras: groupExtras, fresh: groupFresh, invoices: groupInvoices, invoiceNews: groupInvoiceNews, prices: groupPrices, system: groupSystem, news };
  };
  const groups = await Promise.all(recipientGroups.map((g) => grupIcerigi(g)));
  // Yabancı para birimli kasaların grupları (PN09): kasaya açıkça bağlı adresler, o şubenin kapsamı ve parasıyla
  const foreignGroups = await Promise.all(
    yabanciOzetGruplari(recipientRows, foreignTills).map(async (g) => ({ ...(await foreignDigestContent(today, g.sube, fresh, itemBranch)), emails: g.emails })),
  );
  // Personel hesabının ya da pasif hesabın adresi düşer (E-53): özette ödemeler, fatura tutarları, zam ve kâr rakamları var.
  // Şubelerle sınırlı yöneticinin adresi, adresin şubeleri onun şubelerinden değilse de düşer (K19; docs/BILDIRIMLER.md)
  const gidebilen = new Map<readonly string[], ReturnType<typeof sendableRecipients>>();
  const alicilari = (g: { emails: string[] }) => {
    if (!gidebilen.has(g.emails)) gidebilen.set(g.emails, sendableRecipients(db, g.emails, (e) => adresHedefi(subeleri.get(emailKey(e)) ?? [], branchRows)));
    return gidebilen.get(g.emails)!;
  };
  // Okunamayan bölüm yalnız birinin e-postasına girecekse eksiktir: alıcısı olmayan ya da hiçbir adresine gidilemeyen grubun
  // yüklemesinin düşmesi kimseyi eksik bırakmaz. Zam ve günlük işler sınırlı yöneticinin e-postasında zaten yok
  for (const g of groups) {
    if ((!dusenBolumler.size && !g.extras.okunamayan) || !(await alicilari(g)).to.length) continue;
    for (const ad of BOLUM_ADLARI) {
      if (!dusenBolumler.has(ad) || (g.yalnizSube && ad !== "faturalar")) continue;
      eksik.add(ad);
      gecici ||= dusenBolumler.get(ad)!;
    }
    // Gidecek grubun kutusuna gönderirken bakılır: alıcıya kalan içerik yeniden okunurken kutu gelmiş olabilir
    if (!g.news) kutuEksigi(g.extras);
  }
  for (const g of foreignGroups) if (!g.news && g.extras.okunamayan && (await alicilari(g)).to.length) kutuEksigi(g.extras);
  // Hiçbir e-postaya girmeyen ödeme kalemleri (PN09-eksik): şubesi Ödemeler'i kapalı yabancı kasa. Türk lirası e-postasına
  // girmez (P6), şubenin özetinde Ödemeler yok; sonuç notla söyler (Günlük işler ve önizleme). Yabancı kasa yokken null
  const epostasiz = foreignIds.size ? epostasizNotu(epostasizKalemler(fresh, foreignTills, (f) => itemBranch(f.item))) : null;
  const notlu = <R extends DigestResult>(r: R): R => ({ ...r, ...(epostasiz ? { epostasiz } : {}), ...(eksik.size ? { eksik: [...eksik] } : {}) });
  // Okunamayan bölümde haber olabilir: "haber yok" ya da "zaten gönderildi" denmez. Sabah işinin adımı hatalı sayılır, geçici
  // nedense gün içinde yeniden denenir; elle gönderene yeniden denemesi söylenir
  const eksikVar = () => {
    if (!eksik.size) return null;
    const error = sinirli ? `okunamayan bölüm var: ${[...eksik].join(", ")}` : odemelerHata.tr.bolumOkunamadi; // dil-sabit: kayda yazılır
    return notlu({ status: "error" as const, error, ...(gecici ? { gecici: true as const } : {}) });
  };
  // Adres yokken de "gönderilecek bir şey var mı" bütün şubelerin içeriğiyle (bugünkü sıra: önce içerik, sonra adres). Ek
  // kutulardan, kendi e-postası olan yabancı kasaların kendi kayıtları (belge, kontrol listesi) çıkarılır (PN09-eksik): o
  // e-postayla giderler, Türk lirası haberi sayılmaz. Yabancı grup yokken `extras.news`in kendisi (bugünkü gibi)
  const foreignOwn = new Set(foreignGroups.map((g) => g.sube.id));
  const anyTrNews = groups.length ? groups.some((g) => g.news) : trFresh.length > 0 || invoiceNews || !!prices || system.length > 0 || extrasNewsWithout(extras, foreignOwn);
  if (!anyTrNews && !foreignGroups.some((g) => g.news)) {
    return eksikVar() ?? notlu({
      status: "skipped",
      reason: due.length ? odemelerHata.tr.zatenGonderildi : odemelerHata.tr.haberYok,
    });
  }
  // Türk lirası şubelerinin haberi var ama etkin adreslerin hepsi yabancı para birimli şubeye bağlı: o haber kimseye
  // gitmez; "adres yok" denmez, neden söylenir (o şubenin kendi e-postası haberi varsa gider). Yabancı şubenin kendi belge
  // ya da kontrol uyarısı `anyTrNews`e sayılmadığı için bu nedeni doğurmaz (PN09-eksik)
  const foreignOnly = anyTrNews && !groups.length && foreignGroups.length ? new Set(foreignGroups.flatMap((g) => g.emails)).size : 0;

  // Gönderilecek e-postalar: Türk lirası grupları (bugünkü içerik, tohum ve günlük anahtarları) ve yabancı kasaların
  // grupları (`sube`; foreignDigestMail). Gönderim, günlük ve hata kaydı ikisinde de aynı
  type SendGroup =
    | ((typeof groups)[number] & { sube: null })
    | (Pick<(typeof groups)[number], "emails" | "branchIds" | "branch" | "news" | "extras" | "fresh"> & { sube: OzetSubesi; ana?: undefined; kalan?: { gitmis: ReadonlySet<string>; imza: string } });
  const sendGroups: SendGroup[] = [
    ...groups.map((g) => ({ ...g, sube: null })),
    ...foreignGroups.map((g) => ({ emails: g.emails, branchIds: [g.sube.id], branch: g.sube.name, news: g.news, extras: g.extras, fresh: g.fresh, sube: g.sube })),
  ];
  // Alıcının dili (docs/BILDIRIMLER.md › Alıcının dili): neyin gideceğini, tekil anahtarı ve günlüğü yukarıdaki Türkçe okuma
  // belirler; Türkçe olmayan alıcı varsa aynı kalemlerin ve kutuların o dildeki metni yalnız okunarak yeniden yüklenir
  // Bu okuma gönderimin süresini yemez: sınırı olan işte (sabah işi) kalan süreyle beklenir, yetişmeyen metin Türkçe kalır
  const dilSonu = ctx.sendDeadlineAt === undefined ? null : ctx.sendDeadlineAt - DIL_GONDERIM_PAYI_MS;
  const sureli = async <T>(oku: () => Promise<T>, yedek: T): Promise<T> => {
    if (dilSonu === null) return oku();
    const kalan = dilSonu - Date.now();
    return kalan > 0 ? capped(oku(), kalan, yedek) : yedek;
  };
  const kalemler = new Map<Dil, Promise<Map<string, UpcomingItem>>>();
  const kalemlerDilde = async <T extends { item: UpcomingItem }>(rows: readonly T[], dil: Dil): Promise<T[]> => {
    if (!rows.length) return [];
    if (!kalemler.has(dil)) kalemler.set(dil, loadUpcoming(today, { dil }).then((u) => new Map(u.items.map((i) => [i.ref, i]))));
    const dilde = await kalemler.get(dil)!.catch((e) => {
      console.error("Sabah e-postasının kalemleri alıcının dilinde okunamadı", e);
      return new Map<string, UpcomingItem>();
    });
    return rows.map((r) => ({ ...r, item: dilde.get(r.item.ref) ?? r.item }));
  };
  const grupDilde = async (g: (typeof groups)[number], dil: Dil) => {
    const [rows, ekler, sorunlar] = await Promise.all([
      sureli(() => kalemlerDilde(g.fresh, dil), g.fresh),
      sureli<Pick<DigestExtrasResult, "extras">>(() => digestGroupExtras(today, g, tills, dil, g.kalan?.gitmis) ?? loadDigestExtras(today, { preview: true, dil, gitmis: g.kalan?.gitmis }), { extras: {} }),
      g.system.length ? sureli(() => loadEmailProblems("digest", { syncedToday: ctx.syncedToday, dil }).catch(() => []), []) : [],
    ]);
    const sorun = new Map(sorunlar.map((p) => [p.key, p]));
    return {
      fresh: rows,
      invoices: groupDigestInvoices(g.kalan?.load ?? invoiceLoad, g.branchIds, hasFirmGroup || !!g.yalnizSube, g.yalnizSube, dil),
      system: g.system.map((p) => sorun.get(p.key) ?? p),
      extras: { extras: kutularDilde(g.extras.extras, ekler.extras) },
    };
  };
  // Yabancı para birimli kasanın e-postası, alıcının dilinde
  const yabanciDilde = async (g: Extract<SendGroup, { sube: OzetSubesi }>, dil: Dil) => {
    if (dil === "tr") return g;
    const [rows, ekler] = await Promise.all([
      sureli(() => kalemlerDilde(g.fresh, dil), g.fresh),
      sureli<Pick<DigestExtrasResult, "extras">>(() => loadForeignDigestExtras(today, g.sube, dil, g.kalan?.gitmis), { extras: {} }),
    ]);
    return { fresh: rows, extras: { ...g.extras, extras: kutularDilde(g.extras.extras, ekler.extras) } };
  };
  // Panelde hesabı olmayan adresin dili: şubeye bağlı adres şubenin dilinde (hepsi aynı dildeyse), öteki adresler Türkçe
  const hesapsizDili = (branchIds: readonly string[]): Dil => (branchIds.length && branchIds.every((id) => subeDili(branchRows.find((b) => b.id === id)?.locale) === "en") ? "en" : "tr");
  // Türk lirası grubunun e-postası (bugünkü gibi): içerik, tekil anahtarın tohumu ve günlüğe yazılacak anahtarlar
  const trGroupMail = (g: (typeof groups)[number]) => {
    const { invoices, prices, system } = g;
    const failedRunKey = g.yalnizSube ? null : g.kalan ? g.kalan.hataAnahtari : hataAnahtari;
    const ileti = async (dil: Dil) => {
      const d = dil === "tr" ? g : await grupDilde(g, dil);
      return renderDigest(
        d.fresh,
        today,
        g.invoiceNews || invoices.reviewCount || invoices.priceHolds || invoices.cashOuts ? d.invoices : null,
        prices,
        system.length ? { items: d.system } : null,
        d.extras.extras,
        g.branch,
        digestGrupNotu(g, dil),
        kapsaminMarkasi(branchRows, g.branchIds),
        dil,
      );
    };
    // Tekil anahtar içerikten: yeniden deneme ve eşzamanlı gönderim tek e-posta olur. Fatura bölümü son gönderimin
    // anını da taşır; yoksa aynı gün aynı sayıda, aynı tarihli yeni fatura gelince anahtar tutar, Resend 409 döner
    const keySeed = [
      ...g.fresh.map((f) => f.key),
      `inv:${g.kalan?.load.sinceKey ?? sinceKey}:${invoices.items.length}:${invoices.items[0]?.date ?? ""}${invoices.priceHolds?.fresh ? `:h${invoices.priceHolds.fresh}` : ""}`,
      failedRunKey ?? "",
      prices ? `zam:${prices.changes.map((c) => `${c.name}:${c.after}`).join(",")}` : "",
      system.length ? `sys:${system.map((p) => p.key).join(",")}` : "",
      // Ek kutuların anahtarları yalnız varsa (yoksa tohum eskisiyle aynı)
      ...(g.extras.logKeys.length ? [`ek:${g.extras.logKeys.join(",")}`] : []),
      // Şubeye bağlı grubun e-postası ayrı ileti (bütün şubelerinkinin tohumu eskisiyle aynı)
      ...(g.branchIds.length ? [`sube:${g.branchIds.join(",")}${g.yalnizSube ? ":yalniz" : ""}`] : []),
      // "Türk lirası şubeleri" grubu da ayrı ileti
      ...(g.ana ? ["sube:ana"] : []),
      // Bir bölümünü daha önce almış alıcıların e-postası da ayrı ileti
      ...(g.kalan ? [`alan:${g.kalan.imza}`] : []),
    ].join("|");
    const keys: [string, string][] = [
      ...g.fresh.map((f): [string, string] => [f.key, f.key]),
      ...(g.invoiceNews ? [["inv", `${INVOICE_LOG_PREFIX}${today}:${Date.now()}`] as [string, string]] : []),
      ...(failedRunKey ? [[failedRunKey, failedRunKey] as [string, string]] : []),
      ...(prices ? [["zam", `${PRICE_LOG_PREFIX}${today}:${Date.now()}`] as [string, string]] : []),
      ...system.map((p): [string, string] => [p.key, p.key]),
      ...g.extras.logKeys.map((key): [string, string] => [key, key]),
    ];
    return { ileti, keySeed, keys };
  };

  // Kalan içerik (docs/BILDIRIMLER.md › İki dilde gönderim iki kez gitmez): e-postanın bir dili düştüyse kalemler günlüğe
  // yazılmaz ve yeniden gider; öbür dilde almış olana aldıkları çıkarılır, arada gelen yeni haber ona da gider. Aynı gün
  // yalnız anahtarlı haber gönderir (onay bekleyenler de günün anahtarıyla: o sabah alan yeniden almaz)
  const kalanIcerik = async (g: SendGroup, alinan: ReadonlyMap<string, Alindi>, imza: string): Promise<SendGroup> => {
    const gitmis = new Set(alinan.keys());
    const ayniGun = [...alinan.values()].some((a) => a.gun === today);
    if (g.sube) {
      const c = await foreignDigestContent(today, g.sube, fresh.filter((f) => !gitmis.has(f.key)), itemBranch, undefined, gitmis);
      return { ...g, fresh: c.fresh, extras: c.extras, news: ayniGun ? c.fresh.length > 0 || c.extras.logKeys.length > 0 : c.news, kalan: { gitmis, imza } };
    }
    const [inv, zam] = [alinan.get("inv"), alinan.get("zam")];
    // Okunamazsa aldığı bölüm yinelenir: kaybolmasından iyidir
    const [yukleme, kalanZam] = await Promise.all([
      inv ? bolum("faturalar", () => loadDigestInvoices(inv.an), invoiceLoadAll, true).then((r) => digestInvoicesInMainCurrency(r, branchRows)) : invoiceLoad,
      zam ? bolum("zamlar", () => loadDigestPrices(zam.an), prices, true) : prices,
    ]);
    const hataGitti = !!hataAnahtari && gitmis.has(hataAnahtari);
    const kalan = {
      gitmis,
      imza,
      ayniGun,
      load: hataGitti ? { ...yukleme, invoices: { ...yukleme.invoices, syncError: null } } : yukleme,
      hataAnahtari: hataGitti ? null : hataAnahtari,
      prices: kalanZam,
    };
    return { ...(await grupIcerigi(g, kalan)), sube: null };
  };
  // Tek e-postanın içeriği, tohumu ve günlüğe yazılacak anahtarları: yabancı para birimli kasanınki şubenin parasıyla (PN09)
  const mailOf = (g: SendGroup) => (g.sube ? foreignDigestMail(g.sube, today, g.fresh, g.extras, (dil) => yabanciDilde(g, dil), g.kalan?.imza) : trGroupMail(g));

  // Düşen adres yöneticinin zilinde ve Bildirim adresleri listesinde görünür
  const allDropped: DroppedRecipient[] = [];
  let recipients = 0;
  let error: string | null = null;
  const sentFresh = new Set<string>();
  const boxes = new Set<string>();
  // Günlüğe yazılacak anahtarlar, gönderilen her grubun içeriğinden. Bir anahtar (ortak ödeme, faturalar, zam, eşitleme
  // hatası, sistem, "kontrol:<gün>") birden çok grubun e-postasındadır: yalnız onu içeren BÜTÜN grupların e-postası
  // gittiyse yazılır (`ok` = `groups`). Biri almadıysa (e-postası düştü, bir dili düştü, kutusu okunamadı, e-postasına
  // sığmadı) alanlar kaleme işaretlenir, sonraki gönderim yalnız almayana gider. Fatura ve zam anahtarı gönderim anını taşır: mantıksal adı
  // ("inv", "zam") üzerinden eşlenir. Yabancı para birimli kasanın e-postasının ek kutu anahtarları şube eklidir
  // ("kontrol:<gün>:<şube>"; PN09-eksik): firmaya giden e-postanınkiyle ortak sayılmaz, biri düşerse öbürü kalemi yinelemez
  const planned = new Map<string, { key: string; subject: string; to: string[]; groups: number; ok: number; subeler: Set<string | null> }>();
  /** Grubun iletisi tek şubenin kaydıysa o şube; işletme geneli ve birden çok şubeli grupta null */
  const tekSube = (g: { branchIds: readonly string[] }) => (g.branchIds.length === 1 ? g.branchIds[0] : null);
  /** Giden e-postalar: kalemlerinden biri bile kendi satırını almazsa "Son gönderimler"de iletinin satırı olur */
  const gidenler: { anahtar: string; ids: string[]; subject: string; to: readonly string[]; branchId: string | null }[] = [];
  const kesin = await alinanKalemler(db);
  const alinan = await sabahAlinanlari(kesin);
  // Aynı gün ikinci çalışma (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa): bugün gönderilip sonucu günlüğe geçmemiş ileti aynı
  // içerikle aynı anahtarla yeniden sorulur (Resend ikinci kez göndermez, günlük tamamlanır); içerik değiştiyse o kalemler çıkar
  const belki = await belkiGidenler(db, today);
  const belkili = belki.length ? await sabahAlinanlari(belkilerle(kesin, belki, today)) : alinan;
  const iletiAnahtari = (g: SendGroup) => createHash("sha256").update(mailOf(g).keySeed).digest("hex").slice(0, 40);
  // Yalnız bu iletinin kalemleri: adresin yabancı kasa için aldığı ayrı e-posta başka bir ileti sayılmaz
  const baskaIletiyle = (e: string, g: SendGroup, kalemler: readonly string[]) => belki.some((b) => b.to.includes(emailKey(e)) && kalemler.includes(b.kalem) && b.anahtar !== iletiAnahtari(g));
  const bitenler: { anahtar: string; kalemler: string[]; to: readonly string[] }[] = [];
  /**
   * Fatura ve zam bir andan sonrası demektir: bir kısmının gittiği bilinmiyorken "aldı" yazılırsa o kısım hiç söylenmez.
   * Kalem → o kısmı belirsiz kalan adresler (emailKey); kesin alan öbürleri işaretlenir
   */
  const aniBilinmeyen = new Map<string, Set<string>>();
  let kalansiz = false;
  /** Kalem bu kutunun mu: yabancı para birimli kasanın özetinde anahtar şube eklidir, öbür e-postalarınkiyle karışmaz */
  const kutunun = (kalem: string, kutu: keyof DigestExtras, sube: string | null) => {
    const on = DIGEST_EXTRA_ANAHTARI[kutu];
    return !!on && kalem.startsWith(on) && (foreignTills.find((b) => kalem.endsWith(`:${b.id}`))?.id ?? null) === sube;
  };
  /** Bir grubun e-postasının söyleyemediği kalemler: kutusu okunamadı ya da kutusuna sığmadı */
  const ogrenilmeyen: ((kalem: string) => boolean)[] = [];
  const ogrenilmedi = (g: SendGroup) => {
    const { okunamayan, sigmayan } = g.extras;
    if (okunamayan) ogrenilmeyen.push((k) => okunamayan.some((kutu) => kutunun(k, kutu, g.sube?.id ?? null)));
    if (sigmayan) ogrenilmeyen.push((k) => sigmayan.includes(k));
  };
  for (const tam of sendGroups) {
    if (!tam.news) {
      if (tam.extras.okunamayan && (await alicilari(tam)).to.length) ogrenilmedi(tam);
      continue;
    }
    const { to: adresler, dropped } = await alicilari(tam);
    allDropped.push(...dropped);
    if (!adresler.length) continue;
    const tamKeys = new Map(mailOf(tam).keys);
    // Okunamayan ya da sığmayan kalemi alıcı daha önce almış olabilir: yeniden okuma onu bulursa ikinci kez söylenmesin
    const disarida = (k: string) => (tam.extras.okunamayan ?? []).some((kutu) => kutunun(k, kutu, tam.sube?.id ?? null)) || !!tam.extras.sigmayan?.includes(k);
    const tamKalemler = [...new Set([...tamKeys.keys(), ...adresler.flatMap((e) => [...(belkili.get(emailKey(e))?.keys() ?? [])].filter(disarida))])];
    const bolumler = kalemeGore(adresler, tamKalemler, alinan);
    const gidecek: { to: string[]; g: SendGroup }[] = [];
    for (const { to, gitmis, imza } of bolumler) {
      const g = gitmis.size ? await kalanIcerik(tam, gitmis, imza) : tam;
      if (!belki.length || !to.some((e) => baskaIletiyle(e, g, tamKalemler))) {
        gidecek.push({ to, g });
        continue;
      }
      for (const b of kalemeGore(to, tamKalemler, belkili)) {
        gidecek.push({ to: b.to, g: b.gitmis.size ? await kalanIcerik(tam, b.gitmis, b.imza) : tam });
        // Gidip gitmediği bilinmeyen kalem, öteki alıcılara gitti diye günlüğe yazılmaz: ertesi sabah yeniden söylenir
        for (const id of tamKalemler) {
          const belkiAn = b.gitmis.get(id)?.an;
          const kesinAn = gitmis.get(id)?.an;
          const anli = id === "inv" || id === "zam";
          // Fatura ve zamda daha önce kesin alınmış olması, sonradan belirsiz kalan kısmı kapsamaz
          if (!belkiAn || (kesinAn && !(anli && belkiAn > kesinAn))) continue;
          if (anli) aniBilinmeyen.set(id, new Set([...(aniBilinmeyen.get(id) ?? []), ...b.to.map(emailKey)]));
          const p = planned.get(id) ?? { key: tamKeys.get(id) ?? id, subject: "", to: [], groups: 0, ok: 0, subeler: new Set() };
          planned.set(id, { ...p, groups: p.groups + 1, subeler: new Set([...p.subeler, tekSube(g)]) });
        }
      }
    }
    // Ayrı bölümlerden gelip içeriği aynı çıkan iletiler tek gönderimdir: ayrı gitseler ikincisinin "belki" kaydı ilkininkini ezerdi
    const tekil = new Map<string, { to: string[]; g: SendGroup }>();
    for (const x of gidecek) {
      const k = iletiAnahtari(x.g);
      const once = tekil.get(k);
      if (once) once.to.push(...x.to);
      else tekil.set(k, { to: [...x.to], g: x.g });
    }
    for (const { to, g } of tekil.values()) {
      kutuEksigi(g.extras);
      ogrenilmedi(g);
      if (!g.news) {
        kalansiz = true;
        continue;
      }
      const { ileti, keys } = mailOf(g);
      const anahtar = iletiAnahtari(g);
      // Herkese kendi dilinde, dil başına bir ileti; hepsi Türkçeyken bugünkü tek gönderim. `subject` dilden bağımsız (Türkçe)
      const { res, subject, alanlar, belirsizler } = await dileGoreGonder(
        db,
        {
          // Grubun kapsadığı şubelerin markasıyla: yalnız mağazaya bağlı adresin özetinde L'Affogato yok
          from: markaliGonderen(resolveFrom(settings.from), kapsaminMarkasi(branchRows, g.branchIds)),
          to,
          hesapsiz: hesapsizDili(g.branchIds),
          ileti,
          idempotencyKey: `digest-${today}-${anahtar}`,
          branchId: tekSube(g),
          // Kalemler gönderimden ÖNCE yazılır: günlük aşağıda, bütün gruplar gidince yazılır; arada veritabanı kapanırsa o günün
          // ikinci çalışması gideni bilsin
          sahiplen: async (konu) => (await belkiYaz(db, today, anahtar, keys.map(([id]) => id), { subject: konu, to }), true),
        },
        ctx.sendDeadlineAt === undefined ? undefined : { deadlineAt: ctx.sendDeadlineAt },
      );
      for (const [id, key] of keys) {
        const p = planned.get(id) ?? { key, subject, to: [], groups: 0, ok: 0, subeler: new Set<string | null>() };
        p.groups += 1;
        p.subeler.add(tekSube(g));
        p.subject ||= subject;
        p.to.push(...alanlar);
        planned.set(id, p);
      }
      if (!belirsizler.length) bitenler.push({ anahtar, kalemler: keys.map(([id]) => id), to });
      if (!res.ok) {
        await belkiKalsin(db, today, anahtar, [...alanlar, ...belirsizler]);
        // Belirsiz gönderimde (zaman aşımı, ör. sabah işinin 48. saniyesi; ağ hatası; 409) ileti gitmiş olabilir: Son
        // gönderimler, bildirim ve Günlük işler bunu Türkçe söyler; ham hata yalnız sunucu günlüğünde
        const failed = sendFailureText(res);
        error = g.branch ? `${g.branch}: ${failed}` : failed;
        if (g.ana) error = `${ANA_GRUP_ADI}: ${failed}`;
        if (res.uncertain) console.error("Sabah e-postası gönderimi belirsiz:", res.error);
        await db
          .insert(s.notificationLog)
          // Tek şubeye bağlı grubun düşen e-postası o şubenin kaydı (Son gönderimler şube seçiliyken; şube ayrımı)
          .values({ key: `error:${today}:${Date.now()}${g.branchIds.length ? `:${g.branchIds.join(",")}` : ""}`, subject, recipients: to.filter((e) => !alanlar.includes(e)).join(", "), ok: false, error: failed, branchId: tekSube(g) })
          .onConflictDoNothing();
        // Bir dili giden ileti: gidenler kendi satırıyla görünür (kalemi bitirmez)
        if (alanlar.length) gidenler.push({ anahtar, ids: [], subject, to: alanlar, branchId: tekSube(g) });
        continue;
      }
      for (const [id] of keys) planned.get(id)!.ok += 1;
      gidenler.push({ anahtar, ids: keys.map(([id]) => id), subject, to, branchId: tekSube(g) });
      await logActivity(null, trigger === "cron" ? "Sabah e-postası (otomatik)" : "Sabah e-postası", `${subject} → ${to.length} adres${droppedLogSuffix(dropped)}`);
      recipients += to.length;
      for (const f of g.fresh) sentFresh.add(f.key);
      for (const b of g.extras.parts) boxes.add(b);
    }
  }
  // Bir grup kalemi öğrenmediyse anahtar bütün gruplar için bitmiş sayılmaz
  for (const [id, p] of planned) p.groups += ogrenilmeyen.filter((o) => o(id)).length;
  const bitti = (id: string) => planned.get(id)!.ok === planned.get(id)!.groups;
  // Kalem yalnız tek şubenin alıcılarına gittiyse o şubenin kaydı (Son gönderimler şube seçiliyken; şube ayrımı)
  const logRows = [
    ...[...planned.values()].filter((p) => p.ok === p.groups).map((p) => ({ key: p.key, subject: p.subject, recipients: [...new Set(p.to)].join(", "), ok: true, branchId: p.subeler.size === 1 ? [...p.subeler][0] : null })),
    // Kalemlerinin hiçbiri bitmemiş e-posta da gitti: "Son gönderimler" onu iletinin kendi satırıyla gösterir (kalemi bitirmez)
    // Anahtarda an var: aynı ileti sonraki çalışmada kalan adrese gidince o da kendi satırıyla görünür
    ...gidenler.filter((g) => !g.ids.some(bitti)).map((g) => ({ key: `ozet:${today}:${g.anahtar}:${Date.now()}`, subject: g.subject, recipients: g.to.join(", "), ok: true, branchId: g.branchId })),
  ];
  // İletiler gitti; günlük birkaç saniyelik kapanmada bir kez daha denenir
  const gunlugeYaz = <T,>(is: () => Promise<T>) => birDaha(is, { sonAn: ctx.sendDeadlineAt ?? Date.now() + 10_000 });
  /** Kalemin gittiği ya herkes için (kendi satırı) ya alanların işaretiyle yazılacak; yoksa "belki"si gün boyu durur */
  const kesinAlanlar = (id: string, to: readonly string[]) => to.filter((e) => !aniBilinmeyen.get(id)?.has(emailKey(e)));
  const yarimGitti = (id: string, p: { groups: number; ok: number; to: string[] }) => p.ok < p.groups && kesinAlanlar(id, p.to).length > 0;
  const gunlugeGecer = (id: string, to: readonly string[]) => {
    const p = planned.get(id);
    return !!p && (p.ok === p.groups || (yarimGitti(id, p) && kesinAlanlar(id, to).length === to.length));
  };
  if (logRows.length) await gunlugeYaz(async () => void (await db.insert(s.notificationLog).values(logRows).onConflictDoNothing()));
  await gunlugeYaz(() => kalemleriIsaretle(db, today, [...planned].filter(([id, p]) => yarimGitti(id, p)).map(([kalem, p]) => ({ kalem, subject: p.subject, to: kesinAlanlar(kalem, p.to) }))));
  // Sonucu günlüğe geçen iletilerin ve eski günlerin "belki"leri kalkar; silinemezse zararsız (yalnız bugün bakılır)
  await Promise.all([...bitenler.filter((b) => b.kalemler.every((id) => gunlugeGecer(id, b.to))).map((b) => belkiKalsin(db, today, b.anahtar, [])), eskiBelkileriSil(db, today)]).catch((e) => console.error("Sabah e-postasının işaretleri silinemedi", e));
  if (!recipients) {
    if (error) return notlu({ status: "error", error, ...(gecici ? { gecici: true as const } : {}) });
    if (kalansiz) return eksikVar() ?? notlu({ status: "skipped", reason: odemelerHata.tr.zatenGonderildi });
    // Adreslerin hepsi yabancı para birimli şubeye bağlı: "adres yok" denmez, neden söylenir
    if (!allDropped.length && foreignOnly) return notlu({ status: "skipped", reason: FOREIGN_ONLY_REASON, off: "norecipient", paraAtlandi: foreignOnly });
    if (!allDropped.length) return notlu({ status: "skipped", reason: odemelerHata.tr.etkinAdresYok, off: "norecipient" });
    return notlu({ status: "skipped", reason: hataKaydet(ikiDilde((d) => allDroppedSentence("Etkin bildirim adreslerinin", allDropped, d))), off: "norecipient", blocked: droppedListText(allDropped) });
  }
  return notlu({
    status: "sent",
    count: sentFresh.size,
    recipients,
    invoices: invoices.items.length,
    prices: prices?.changes.length ?? 0,
    syncError: Boolean(invoices.syncError),
    system: system.length,
    holds: invoices.priceHolds?.fresh ?? 0,
    ...(boxes.size ? { boxes: [...boxes] } : {}),
    // Bir grubun e-postası düştü (öbürleri gitti): Günlük işler ve "Şimdi gönder" bunu hata olarak söyler
    ...(error ? { partialError: error } : {}),
    // Yabancı şubenin e-postası gitti ama Türk lirası şubelerinin haberine adres yok (Günlük işler söyler)
    ...(foreignOnly ? { paraAtlandi: foreignOnly } : {}),
  });
}

/**
 * Adreslerin hepsi yabancı para birimli şubeye bağlıyken Türk lirası şubelerinin haberinin gitmeme nedeni (P6, PN09):
 * yabancı şubenin kendi özeti ayrıca gider
 */
export const FOREIGN_ONLY_REASON = odemelerHata.tr.yalnizYabanci;

/**
 * Yabancı para birimli şubenin sabah özetinin içeriği (PN09; src/lib/ozet-para.ts): yalnız o para biriminde açık ekranların
 * bölümleri. Ödemeler açıksa yalnız şubenin kendi kalemleri (işletme geneli ve şubesiz kalemler Türk lirasıdır, girmez);
 * ek kutular yalnız şubenin kapsamıyla ve ekranı açık olanlar. Faturalar, fiyat onayı, zam ve günlük işler bu şubede
 * kapalı ekranların bölümüdür, hiç okunmaz. Gönderim ve önizleme ortak (previewDigest)
 */
export async function foreignDigestContent<T extends { item: UpcomingItem; key: string }>(
  today: string,
  sube: OzetSubesi,
  due: readonly T[],
  itemBranch: (item: UpcomingItem) => string | null,
  dil?: Dil,
  gitmis?: ReadonlySet<string>,
): Promise<{ sube: OzetSubesi; fresh: T[]; extras: DigestExtrasResult; news: boolean }> {
  const fresh = ozetBolumuAcik(SABAH_OZETI_EKRANLARI.odemeler, sube) ? due.filter((d) => itemBranch(d.item) === sube.id) : [];
  const extras = await loadForeignDigestExtras(today, sube, dil, gitmis);
  return { sube, fresh, extras, news: fresh.length > 0 || extras.news };
}

/**
 * Yabancı para birimli kasanın gönderilecek e-postası: içerik, tekil anahtarın tohumu (şubeyi ve para birimini taşır;
 * Türk lirası gruplarınınkiyle tutmaz) ve günlüğe yazılacak anahtarlar (kalemler ve ek kutular)
 */
function foreignDigestMail(sube: OzetSubesi, today: string, fresh: readonly { item: UpcomingItem; stage: NotifyStage; key: string }[], extras: DigestExtrasResult, dilde: (dil: Dil) => Promise<{ fresh: readonly { item: UpcomingItem; stage: NotifyStage }[]; extras: DigestExtrasResult }>, imza?: string) {
  const ileti = async (dil: Dil) => {
    const d = await dilde(dil);
    return renderForeignDigest(sube, today, [...d.fresh], d.extras, dil);
  };
  const keySeed = [...fresh.map((f) => f.key), ...(extras.logKeys.length ? [`ek:${extras.logKeys.join(",")}`] : []), `sube:${sube.id}`, `para:${sube.currency ?? ""}`, ...(imza ? [`alan:${imza}`] : [])].join("|");
  const keys: [string, string][] = [...fresh.map((f): [string, string] => [f.key, f.key]), ...extras.logKeys.map((key): [string, string] => [key, key])];
  return { ileti, keySeed, keys };
}

/** Yabancı para birimli şubenin sabah özeti: şubenin biçimi, adı, markası ve kapsam notuyla (renderDigestPara) */
export function renderForeignDigest(sube: OzetSubesi, today: string, rows: Parameters<typeof renderDigestPara>[0]["rows"], extras: DigestExtrasResult, dil: Dil = "tr") {
  return renderDigestPara({ para: subeParasi(sube), rows, today, extras: extras.extras, branch: sube.name, note: yabanciOzetNotu(sube, dil), marka: epostaMarkasi(sube), dil });
}

/**
 * Son gönderimler (ekrandaki günlük). `scope`: tek şube seçiliyken yalnız o şubenin kayıtları (gün sonu, AsilPOS, vardiya,
 * şubeye bağlı alıcının e-postası); şubesiz kayıtlar (firmaya giden e-postalar, 0101'den önceki) şubenin listesinde değil,
 * Tümü'de (şube ayrımı 3, 2 Aralık 2026; önceden her şubede görünüyordu: Marina'da Tuzla'nın eski gün sonu e-postaları).
 * "Tümü"de hepsi. Kontrol listesi bildiriminin sahiplenmesi (kişi ve saat başına bir satır) listelenmez: liste e-postalarındır,
 * günde onlarca satır onları iterdi
 */
export async function recentNotifications(limit = 12, scope: BranchScope = ALL_BRANCHES) {
  // Yarım kalan çok dilli gönderimin işareti (dile-gore.ts) gönderim değildir: iletinin kendi kaydı var
  return getDb().select().from(s.notificationLog).where(and(branchWhere(s.notificationLog.branchId, scope), notLike(s.notificationLog.key, `${DIL_ONEKI}%`), notLike(s.notificationLog.key, `${PUSH_KEY_PREFIX}:%`))).orderBy(desc(s.notificationLog.sentAt)).limit(limit);
}

/** Deneme e-postası: kayıtlı gönderenle, etkin adreslere (personel ya da pasif hesabın adresi düşer; `skipped` onlar) */
export async function sendTestEmail(): Promise<{ ok: true; recipients: number; skipped: string | null } | { ok: false; error: string }> {
  const db = getDb();
  const settings = await loadNotifySettings();
  const { to, dropped } = await sendableRecipients(db, await activeDigestEmails(db));
  if (!to.length) return { ok: false, error: dropped.length ? allDroppedSentence("Etkin bildirim adreslerinin", dropped) : odemelerHata.tr.adresEkleyin };
  const today = todayTR();
  const sample = (m: ReturnType<typeof ozetEpostaMetin>["deneme"]): UpcomingItem => ({
    ref: "test:0",
    source: "reminder",
    sourceId: 0,
    kind: "odeme",
    title: m.baslik,
    detail: m.ayrinti,
    amount: 1234,
    dueDate: today,
    daysLeft: 0,
    status: "today",
    remindDaysBefore: 0,
    repeat: "none",
  });
  // Deneme de alıcının dilinde: gerçek e-postanın göründüğü gibi
  const ileti = (dil: Dil) => {
    const m = ozetEpostaMetin(dil).deneme;
    return { ...renderDigest([{ item: sample(m), stage: "due" }], today, null, null, null, null, null, undefined, undefined, dil), subject: m.konu(markaAdi("laffogato", dil)) };
  };
  const { res } = await dileGoreGonder(db, { from: resolveFrom(settings.from), to, hesapsiz: "tr", ileti });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, recipients: to.length, skipped: dropped.length ? hataKaydet(ikiDilde((d) => droppedListText(dropped, d))) : null };
}
