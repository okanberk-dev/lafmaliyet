import "server-only";

import { and, eq, gte, inArray } from "drizzle-orm";

import { ALL_BRANCHES, toplamaSubeleri, yabanciKasalar, type BranchRow } from "@/lib/branches";
import { aySonuOf } from "@/lib/calc/ay-sonu";
import { aySonuWeekly } from "@/lib/calc/ay-sonu-text";
import type { Model } from "@/lib/calc/engine";
import { consistency, latestSalesMonth } from "@/lib/calc/insights";
import { priceAlert } from "@/lib/calc/price-impact";
import { salesBasis } from "@/lib/calc/price-loss";
import { lineLabel } from "@/lib/cash-plan";
import { businessDate, carryChecksByBranch, historyOf } from "@/lib/cash-report";
import { dayRevenue } from "@/lib/cash-revenue";
import { isChannelKey } from "@/lib/commission/channels";
import { buildCommissionReport, commissionAlerts, groupOf, MEAL_LIMIT, rowOf, type CommissionAlert, type CommissionReport } from "@/lib/commission/report";
import { computeOccupancy, emptiestBlock, KARAOKE_ROOMS, periodBounds, resolvePeriod } from "@/lib/karaoke/occupancy";
import { hourRangeLabel, insightLines, weekdayRange } from "@/lib/karaoke/occupancy-text";
import { savedFields, suspiciousDiffs } from "@/lib/photo-read/kasa";
import { addDays, shiftMonth, todayTR } from "@/lib/reminders";
import { productLabel } from "@/lib/waste";
import { OZET_TABANI_GROUP } from "@/lib/branch-settings/groups";
import { ozetTabaniOf, parseWeeklyHistory, selectItems, VARSAYILAN_OZET_TABANI, weekInfo, WEEKLY_HISTORY_KEY, type OzetTabani, type WeekInfo, type WeeklyItem, type WeeklySource, type WeeklySummary } from "@/lib/weekly/core";
import { cashItem, checklistDayOf, checklistItem, commissionItems, karaokeItem, kasaItemPara, posPriceItem, salesLinePara, stockItem, wasteCost, wasteItem, zamItem, type KomisyonCand } from "@/lib/weekly/items";
import { haftalikEpostaMetin } from "@/lib/weekly/haftalik-eposta-metin";
import { emailKey } from "@/lib/notify-recipients";
import { haftalikGecmisAnahtari, haftalikHaberAnahtari, haftalikKaynakAcik, yabanciOzetGruplari, type OzetSubesi } from "@/lib/ozet-para";
import type { Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI, subeParasi } from "@/lib/para";
import { withBranchScope } from "@/server/branch-scope";
import { resolveBranchSetting } from "@/server/branch-settings";
import { featureHere, listBranches } from "@/server/branches";
import { loadCashPlan } from "@/server/data/cash-plan";
import { cashReportPhotoInfo } from "@/server/data/cash-photos";
import { cashReportsBetween, cashRevisionsFor, firstCashReportDate, tillRows, type CashReportDTO } from "@/server/data/cash-reports";
import { loadChecklistHistory } from "@/server/data/checklists";
import { loadCommissionInput } from "@/server/data/commission";
import { loadModel } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { loadPosChecklist } from "@/server/data/prices";
import { loadTillScopes } from "@/server/data/till-scope";
import { getDb, schema as s } from "@/server/db";
import { capped } from "@/server/jobs/capped";
import { loadOccupancySessions, readKaraokeHours } from "@/server/karaoke/occupancy";
import { loadSwitchDays } from "@/server/pos/tills";
import { alinanKalemler } from "@/server/notify/dile-gore";
import { loadUpcoming } from "@/server/notify/digest";
import { activeDigestRecipients, sabahGruplari, sendableRecipients } from "@/server/notify/recipients";

/*
 * Haftalık özetin kaynakları (docs/HAFTALIK-OZET.md). Her kaynak başka bir ekranın dışa açık yükleyicisini okur ve
 * sonucunu src/lib/weekly/items.ts'in dar girdisine çevirir; maddeyi yapıcı kurar. Kaynaklar aynı anda çalışır, her
 * biri kendi sınırında (en çok 4 sn); süresi dolan ya da hata veren kaynak yalnız kendi maddesini düşürür ve dipnota
 * "okunamadı" diye girer. Modeli okuyan beş kaynak tek loadModel()'i paylaşır. Hiçbir kaynak yazmaz; kişi adı (raporu
 * giren, sayan, listeyi dolduran) ve serbest not maddelere taşınmaz.
 */

interface WeeklyCtx {
  now: Date;
  /** Maddelerin dili (docs/BILDIRIMLER.md › Alıcının dili): seçim, anahtar ve lira değeri dilden bağımsız */
  dil: Dil;
  /** İş günü (businessDate; sabah 08:00'de bugün) */
  today: string;
  week: WeekInfo;
  /** Tek loadModel(), paylaşılan söz */
  model(): Promise<Model>;
  /** Son beş haftanın kasa raporları (geçen hafta ve önceki dört), paylaşılan */
  cashWeeks(): Promise<CashReportDTO[]>;
  /**
   * Kasaların biçimi (PN09): işletme geneli özette ana para birimi (subeParasi(null)), yabancı para birimli şubenin
   * özetinde şubenin. Kasa maddesi, kasa cirosu satırı ve düzeltme geçmişi bununla yazılır
   */
  para: ParaBicimi;
  /** Özetin kasaları: işletme genelinde ana para birimindeki kasalar (toplamaSubeleri), yabancı şubenin özetinde kendisi */
  tills(): Promise<Pick<BranchRow, "id" | "name" | "openedOn">[]>;
  /**
   * Maddelerin tabanı, `para`nın biriminde (PN09-taban): işletme geneli özette bugünkü sayılar (VARSAYILAN_OZET_TABANI),
   * yabancı şubenin özetinde şubenin ayarı (subeOzetTabani). Kasa eksiği ve stok farkı maddesi bununla kurulur
   */
  taban: OzetTabani;
}

type CollectResult = { items?: WeeklyItem[]; lines?: string[] };

interface Collector {
  /** "satir": yalnız bağlam satırı (okunamazsa dipnota girmez, satır düşer) */
  source: WeeklySource | "satir";
  timeoutMs: number;
  run(ctx: WeeklyCtx): Promise<CollectResult>;
}

const one = (item: WeeklyItem | null): CollectResult => ({ items: item ? [item] : [] });
const inLastWeek = (week: WeekInfo, day: string) => day >= week.lastFrom && day <= week.lastTo;

// ---------------------------------------------------------------- Kaynaklar

/** Zam etkisi (insight): fiyatına bakılacak ürünlerin ayda kâr kaybı, en büyük (ürün, hammadde) çifti */
const zam: Collector = {
  source: "zam",
  timeoutMs: 4_000,
  async run(ctx) {
    const pa = await loadPriceAlerts(await ctx.model());
    const actionable = new Set(pa.actionable.map((p) => p.productId));
    return one(
      zamItem({
        basisMonth: pa.loss.basis?.month ?? null,
        actionable: pa.actionable.length,
        title: priceAlert(pa.changes, pa.actionable, undefined, ctx.dil === "tr" ? ANA_PARA_BICIMI : paraDilde(ANA_PARA_BICIMI, ctx.dil), ctx.dil)?.title ?? "",
        products: pa.loss.products
          .filter((p) => actionable.has(p.productId) && p.monthly > 0)
          .map((p) => ({ productId: p.productId, name: p.name, monthly: p.monthly, drivers: p.drivers.map((d) => ({ ingredientId: d.ingredientId, name: d.name, monthly: d.monthly })) })),
      }, ctx.dil),
    );
  },
};

/** Nakit planı (insight): ilk eksi gün */
const nakit: Collector = {
  source: "nakit",
  timeoutMs: 4_000,
  async run(ctx) {
    // Planın bugünü özetin iş günü (sabah işinde aynı gün; ayrıca verilir: tek saat okunsun)
    const [model, upcoming] = await Promise.all([ctx.model(), loadUpcoming(ctx.today, { dil: ctx.dil })]);
    const { plan } = await loadCashPlan(model, upcoming);
    const n = plan.firstNegative;
    return one(
      cashItem({
        today: plan.today,
        opening: plan.opening ? { staleDays: plan.opening.staleDays } : null,
        firstNegative: n ? { date: n.date, balance: n.balance, top: n.top.map((l) => ({ title: lineLabel(l, ctx.dil), amount: l.amount })) } : null,
      }, ctx.dil),
    );
  },
};

/**
 * Ay sonu tahmini (docs/planlar/ay-sonu-tahmini.md §11.2): süren ay "Tümü" için zararla kapanacak gibiyse (ortak koşul:
 * ayın en az 7'si, orta tahmin eksi, zarar ≥ max(1.000 ₺, cironun %1'i)). Öteki model okuyucularıyla aynı modeli
 * paylaşır; hedef kâr özete girmez. Zarar sürdükçe her hafta gelir (lira değerli), ay dönünce anahtar değişir
 */
const aySonu: Collector = {
  source: "ay-sonu",
  timeoutMs: 4_000,
  async run(ctx) {
    const a = aySonuOf(await ctx.model(), { today: ctx.today, target: null });
    const w = a ? aySonuWeekly(a, ctx.dil) : null;
    return one(w ? { ...w, source: "ay-sonu" } : null);
  },
};

/**
 * Kasa raporları (kasa, fotograf) ve kasa cirosu satırı: geçen haftanın eksikleri; açılışı devirle tutmayan gün, ertesi
 * gün düzeltilen rapor ve fotoğraftan farklı yazılan rapor ayrı ayrı okunur, okunamayan işaret gösterilmez
 */
const kasa: Collector = {
  source: "kasa",
  timeoutMs: 3_000,
  async run(ctx) {
    const quiet = <T>(p: Promise<T>, what: string) =>
      p.catch((e) => {
        console.error("[haftalik] kasa", what, e);
        return null;
      });
    // Kasa cirosu satırının kasa satırları raporlarla aynı anda okunur (süre sınırı kaynağın tamamı için)
    const tillP = quiet(Promise.all([tillRows(), loadSwitchDays()]), "ciro");
    const reports = await ctx.cashWeeks();
    const last = reports.filter((r) => inLastWeek(ctx.week, r.date));
    const [carry, late, photo] = await Promise.all([
      // Açılış ↔ devir zinciri pencerenin raporlarıyla (geçen haftanın ilk günü önceki haftanın son raporuna bakar), şube
      // şube: iki şubenin raporları birlikteyken Marina'nın açılışı Tuzla'nın deviriyle karşılaştırılmaz. Madde "N gün"
      // der: iki şubenin aynı günkü tutmazlığı bir gün (kasaItem'in eksik günleri gibi; denetim 21 Kasım #30)
      quiet(
        Promise.resolve().then(() => new Set([...carryChecksByBranch(reports, () => null).values()].filter((c) => inLastWeek(ctx.week, c.date)).map((c) => c.date)).size),
        "devir",
      ),
      quiet(
        cashRevisionsFor(last.filter((r) => r.revision > 1).map((r) => r.id)).then(
          (revs) => last.filter((r) => r.revision > 1 && historyOf(r, revs.filter((x) => x.reportId === r.id), ctx.para).entries.some((e) => e.late)).length,
        ),
        "düzeltme",
      ),
      quiet(
        cashReportPhotoInfo(last.map((r) => ({ id: r.id, date: r.date, branchId: r.branchId }))).then((info) => last.filter((r) => suspiciousDiffs(info.get(r.id)?.readings ?? [], savedFields(r)).length > 0).length),
        "fotoğraf",
      ),
    ]);
    // Birden çok kasa açıkken eksik maddesi şubeyi yazar ve o şubenin kasasına bağlanır (tek kasada şube yazılmaz). Özet
    // işletme genelidir ve yalnız ana para birimindeki kasaları toplar (P4, P6: toplamaSubeleri; raporlar da öyle okunur).
    // Yabancı para birimli şubenin özetinde (PN09) tek kasa, o şube; raporlar o şubenin kapsamıyla okunur
    const tills = await ctx.tills();
    const branchOf = (id: string) => (tills.length > 1 ? tills.find((b) => b.id === id) : undefined);
    // Ciro ay bilgisinin kuralıyla: Z toplamının içindeki ödenmez / ikram düşer (dayRevenue; denetim 13 Kasım HM-08)
    const rows = reports.map((r) => ({
      ...(branchOf(r.branchId) ? { branch: { id: r.branchId, name: branchOf(r.branchId)!.name } } : {}),
      date: r.date,
      zTotal: r.zTotal,
      revenue: dayRevenue({ zTotal: r.zTotal, offRevenue: r.offRevenue, payments: Math.round((r.cash + r.card + r.mealCard + r.online + r.other) * 100) / 100 }).revenue,
      cashDiff: r.cashDiff,
    }));
    // Kasa cirosu satırı Genel bakış'ın ay rakamıyla aynı kasa satırlarından (raporu olmayan AsilPOS günü gün sonundan) ve
    // aynı şube-gün eşlemesiyle (Kıyas kartı; bulgu 65): okunamazsa yalnız satır düşer
    const till = await tillP;
    const line = till
      ? salesLinePara({
          para: ctx.para,
          week: ctx.week,
          rows: till[0].filter((r) => r.date >= addDays(ctx.week.lastFrom, -28) && r.date <= ctx.week.lastTo),
          branches: tills.map((b) => ({ id: b.id, name: b.name, openedOn: b.openedOn })),
          switchDays: till[1],
        }, ctx.dil)
      : null;
    return { ...one(kasaItemPara({ para: ctx.para, taban: ctx.taban.madde, week: ctx.week, reports: rows, carryMismatch: carry, lateEdits: late, photoDiffs: photo }, ctx.dil)), lines: line ? [line] : [] };
  },
};

/** Komisyonun uyarısından lira değeri (beklenen − gelen, %6'nın üstü, komisyon dışı kalemler) */
function commissionCand(report: CommissionReport, a: CommissionAlert, dil: Dil): KomisyonCand | null {
  const [, channel, month] = a.key.split(":");
  if (!month) return null;
  const base = { alertKey: a.key, kind: a.kind, month, href: a.href, due: null, rate: null, lineText: null };
  if (channel === "yemek-kartlari") {
    const g = groupOf(report, "meal", month);
    if (!g || g.rate === null || g.zTotal === null) return null;
    return { ...base, label: haftalikEpostaMetin(dil).komisyon.yemekKartlari, group: true, tl: g.feesTotal - MEAL_LIMIT * g.zTotal, rate: g.rate };
  }
  if (!isChannelKey(channel)) return null;
  const r = rowOf(report, channel, month);
  if (!r) return null;
  if (a.kind === "gecikti") {
    const p = r.payout;
    return { ...base, label: r.label, tl: p.expected !== null ? p.expected - (p.received ?? 0) : null, due: p.due };
  }
  if (a.kind === "oran") return r.sales && r.rate !== null ? { ...base, label: r.label, tl: r.feesTotal - MEAL_LIMIT * r.sales.amount, rate: r.rate } : null;
  return { ...base, label: r.label, tl: r.fees.yasak, lineText: a.body };
}

/** Komisyon ve hakediş (komisyon): hafif rapor (ekranın 13 ayı, `reportWindow`; yalnız okur, takibin başlangıcını yazmaz) */
const komisyon: Collector = {
  source: "komisyon",
  timeoutMs: 3_000,
  async run(ctx) {
    // Yemek kartı hiçbir şubede kullanılmıyorsa madde yok (şube özelliği; docs/SUBE.md › Şube özellikleri)
    if (!(await featureHere("yemek_karti", ALL_BRANCHES))) return one(null);
    // İşletme geneli (haftalık özet seçiciden bağımsız; docs/SUBE.md)
    // şube-ayrımı: eposta.firma
    const report = buildCommissionReport(await withBranchScope(ALL_BRANCHES, () => loadCommissionInput({ resolveNames: false, today: ctx.today })));
    const cands = commissionAlerts(report, ctx.today, Infinity, ctx.dil)
      .map((a) => commissionCand(report, a, ctx.dil))
      .filter((c): c is KomisyonCand => c !== null);
    return { items: commissionItems(cands, ctx.dil) };
  },
};

/**
 * Kasada eski fiyat (menu, insight dayanağı): ayda ModPOS'ta satılan adet salesBasis'in ölçeğiyle; online kafe
 * siparişi sitenin fiyatını öder, sayılmaz. Kasa şube başınadır (şube kapsamı A3): özet "Tümü"yle okur, birden çok kasa
 * açıkken her kasa ayrı madde ("Marina: …"; anahtar şubeyi taşır). Aylık adet işletmenin toplamıdır (şubeye bölünmez)
 */
const kasaFiyat: Collector = {
  source: "kasa-fiyat",
  timeoutMs: 4_000,
  async run(ctx) {
    // Bugünün kasaları: AsilPOS gününde liste yalnız siteye bağlı olmayan ürünler (denetim E-39)
    const tills = await loadTillScopes();
    const [model, lists] = await Promise.all([ctx.model(), Promise.all(tills.map((t) => loadPosChecklist(t)))]);
    if (!lists.some((l) => l.length)) return {};
    const month = latestSalesMonth(model);
    const basis = month ? salesBasis(model, month) : null;
    const sold = month ? model.soldByProduct(month) : new Map<number, number>();
    const items = tills.flatMap((scope, i) => {
      const item = posPriceItem({
        today: ctx.today,
        kdv: model.settings.kdv,
        rows: lists[i].map((p) => ({
          label: productLabel(p),
          price: p.price,
          posPrice: p.stalePrice,
          since: todayTR(new Date(p.since)),
          perMonth: basis ? (sold.get(p.productId) ?? 0) * basis.basis.scale : null,
        })),
        kasa: scope.kasa,
      }, ctx.dil);
      if (!item) return [];
      return [scope.name ? { ...item, key: `${item.key}-${scope.branchId}`, title: `${scope.name}: ${item.title}` } : item];
    });
    return { items };
  },
};

/**
 * Zayi ve ikram (kayıtlar): son beş haftanın malzeme maliyeti. Motorun saydığı kayıtlar: geçiş gününden itibaren
 * AsilPOS'un ikramı da (o günlerde panele girilmiş ürün ikramı yerine; geçiş günü boşken yalnız panel)
 */
const zayi: Collector = {
  source: "zayi",
  timeoutMs: 4_000,
  async run(ctx) {
    const model = await ctx.model();
    const from = addDays(ctx.week.lastFrom, -28);
    const nameOf = (e: { productId: number | null; ingredientId: number | null; name?: string }) => {
      const p = e.productId !== null ? model.productById.get(e.productId) : undefined;
      if (p) return productLabel(p);
      return (e.ingredientId !== null ? model.ingById.get(e.ingredientId)?.name : undefined) ?? e.name ?? haftalikEpostaMetin(ctx.dil).zayi.kayit;
    };
    const entries = model.countedWaste.filter((e) => e.date >= from && e.date <= ctx.week.lastTo).map((e) => ({ date: e.date, name: nameOf(e), cost: wasteCost(model, e) }));
    return one(wasteItem({ week: ctx.week, entries }, ctx.dil));
  },
};

/** Stok sayımı (tutarlılık): geçen ayın açıklanamayan farkı, ay başına bir kez */
const stok: Collector = {
  source: "stok",
  timeoutMs: 4_000,
  async run(ctx) {
    const model = await ctx.model();
    const month = shiftMonth(ctx.today.slice(0, 7), -1);
    const c = consistency(model, month);
    const top = c.rows.filter((r) => r.stock === "complete" && (r.unexplainedAmount ?? 0) > 0).sort((a, b) => b.unexplainedAmount! - a.unexplainedAmount!)[0];
    return one(stockItem({ month, comparable: c.hasStockComparison, unexplained: c.totalUnexplained, top: top ? { name: top.ingredient.name, amount: top.unexplainedAmount! } : null, taban: ctx.taban.stok }, ctx.dil));
  },
};

/** Karaoke doluluğu (doluluk): son 4 haftanın en boş bloğu (yükleyici ad ve not okumaz) */
const karaoke: Collector = {
  source: "karaoke",
  timeoutMs: 3_000,
  async run(ctx) {
    // Karaoke hiçbir şubede açık değilse madde yok (şube özelliği; docs/SUBE.md › Şube özellikleri)
    if (!(await featureHere("karaoke", ALL_BRANCHES))) return one(null);
    const { hours } = await readKaraokeHours();
    const period = resolvePeriod("4h", undefined, ctx.now.getTime());
    const { start, end } = periodBounds(period);
    const sessions = await loadOccupancySessions(new Date(start), new Date(end));
    const { grid, summary } = computeOccupancy(sessions, period, { hours, rooms: KARAOKE_ROOMS });
    const b = emptiestBlock(grid);
    return one(
      karaokeItem({
        ready: insightLines(grid, summary, period).reason === null,
        overall: summary.ratio,
        block: b ? { key: `${b.d0}-${b.d1}:${b.h0}-${b.h1}`, where: `${weekdayRange(b.d0, b.d1, ctx.dil)} ${hourRangeLabel(b.h0, b.h1)}`, ratio: b.ratio } : null,
      }, ctx.dil),
    );
  },
};

/**
 * Kontrol listeleri (kontrol): geçen haftanın günlük listeleri (Kontrol geçmişi'nin yükleyicisi). Yalnız liste adı ve
 * sorunun maddesi ile değeri gider; yanıt veren, not ve "Sorun var" notu okunmaz. Kasa raporu olmayan gün kapalı
 * sayılır (kasa raporu henüz kullanılmıyorsa her gün açık; sabah e-postasının kuralı). Yalnız özetin kasalarının listeleri
 * (ortak listenin şube kopyaları da): yabancı para birimli şubenin listeleri kendi özetinde
 */
const kontrol: Collector = {
  source: "kontrol",
  timeoutMs: 3_000,
  async run(ctx) {
    const [history, first, reports, tills] = await Promise.all([loadChecklistHistory(ctx.week.lastFrom, ctx.week.lastTo, "admin", ctx.now, ctx.dil), firstCashReportDate(), ctx.cashWeeks(), ctx.tills()]);
    const kasalar = new Set(tills.map((t) => t.id));
    // yönetici-kapsamı: genel özet isteğin kişisine değil kitleye; şubesiz kayıt işletme genelinin
    const ozetin = (branchId: string | null | undefined) => branchId == null || kasalar.has(branchId);
    // Kasalar okunamadıysa hangi listenin bu özette olduğu bilinmez: kaynak "okunamadı" sayılır
    if (!kasalar.size && history.some((d) => d.lists.length)) throw new Error("özetin kasaları okunamadı");
    // Kafe açık sayılan gün: özetin herhangi bir kasasının raporu var (günler tekil)
    const reported = new Set(reports.filter((r) => ozetin(r.branchId)).map((r) => r.date));
    return one(
      checklistItem({
        week: ctx.week,
        days: history.map(({ day, lists }) => checklistDayOf(day, reported.has(day) || first === null || first > day, lists.map((l) => l.lite).filter((l) => ozetin(l.branchId)), ctx.dil)),
      }, ctx.dil),
    );
  },
};

/** Sıra: bağlam satırları bu sırayla (satış tahmini 4 Kasım 2026'da kaldırıldı) */
export const COLLECTORS: Collector[] = [zam, nakit, aySonu, kasa, komisyon, kasaFiyat, zayi, stok, karaoke, kontrol];

// ---------------------------------------------------------------- Toplama ve seçim

const TIMEOUT = Symbol("süre doldu");

/**
 * Bütün kaynaklar aynı anda, her biri en çok min(kendi sınırı, `budgetMs`). Süresi dolan ya da hata veren madde
 * kaynağı `failed`'a girer (günlüğe yazılır); satır kaynağı yalnız satırını düşürür. Geç kalan sorgu arka planda biter,
 * beklenmez. `ran`: madde kaynağı sayısı.
 *
 * Özet işletmenin tamamı içindir (docs/SUBE.md › Ödemeler: haftalık özet işletme geneli): kaynaklar seçiciden bağımsız
 * "Tümü"yle okur (`withBranchScope`). Pazartesi işinde şube seçimi yoktur; "Haftalık özeti önizle" ve "Örneği bana
 * gönder" ise yöneticinin seçimiyle okuyordu: Marina seçiliyken nakit planı Marina'nın cirosuyla işletmenin bütün
 * ödemelerini karşılaştırıp "para yetmeyebilir" diyebiliyor, kasa maddesi yalnız Marina'yı sayıyordu (denetim 21 Kasım
 * #18).
 */
export async function collectWeekly(now: Date, o: { budgetMs: number }): Promise<WeeklyToplanan> {
  const r = weeklyRunner(now, o, { para: subeParasi(null), tills: () => listBranches().catch(() => []).then(toplamaSubeleri), taban: VARSAYILAN_OZET_TABANI });
  // şube-ayrımı: eposta.firma
  const results = await withBranchScope(ALL_BRANCHES, () =>
    Promise.all(
      COLLECTORS.map((c) => r.run(c)),
    ),
  );
  return {
    ...r.gather(COLLECTORS, results),
    // şube-ayrımı: eposta.firma
    dilde: (dil, budgetMs) => withBranchScope(ALL_BRANCHES, () => Promise.all(COLLECTORS.map((c) => r.run(c, dil, budgetMs)))).then((x) => r.gather(COLLECTORS, x)),
  };
}

/**
 * Yabancı para birimli şubenin haftalık özetinin tabanları (PN09-taban): şube ayarı `ozet.taban` (Şube ayarları › Haftalık
 * özetin tabanı), girilmemiş taban bugünkü sayı (100 ve 500, şubenin parasıyla; para dönüşümü yok)
 */
export async function subeOzetTabani(subeId: string): Promise<OzetTabani> {
  return ozetTabaniOf((await resolveBranchSetting(OZET_TABANI_GROUP, subeId)).value);
}

/**
 * Yabancı para birimli kasanın haftalık özetinin kaynakları (PN09; src/lib/ozet-para.ts): o şubenin kapsamıyla, şubenin
 * biçimiyle, şubenin tabanıyla (`taban`: subeOzetTabani) ve yalnız ekranı o para biriminde açık kaynaklar (bugün kasa
 * raporları ve kontrol listeleri). Zam, nakit planı, komisyon, kasada eski fiyat, stok ve karaoke kapalı ekranların; ay
 * sonu tahmini ve zayi maliyeti Türk lirasıdır
 */
export async function collectForeignWeekly(now: Date, sube: OzetSubesi & Pick<BranchRow, "openedOn">, taban: OzetTabani, o: { budgetMs: number }): Promise<WeeklyToplanan> {
  const r = weeklyRunner(now, o, { para: subeParasi(sube), tills: async () => [sube], taban });
  const collectors = COLLECTORS.filter((c) => c.source !== "satir" && haftalikKaynakAcik(c.source, sube));
  const results = await withBranchScope(sube.id, () => Promise.all(collectors.map((c) => r.run(c))));
  return {
    ...r.gather(collectors, results),
    dilde: (dil, budgetMs) => withBranchScope(sube.id, () => Promise.all(collectors.map((c) => r.run(c, dil, budgetMs)))).then((x) => r.gather(collectors, x)),
  };
}

type WeeklyCollected = { week: WeekInfo; items: WeeklyItem[]; lines: string[]; failed: WeeklySource[]; ran: number };
/**
 * `dilde`: aynı kaynaklar başka dilde (model ve kasa raporları paylaşılır; yalnız o dilde alıcı varsa çağrılır). `budgetMs`:
 * bu okumanın kendi sınırı, verilmezse ilk okumanınki
 */
type WeeklyToplanan = WeeklyCollected & { dilde: (dil: Dil, budgetMs?: number) => Promise<WeeklyCollected> };

/**
 * Bir özetin kaynak koşucusu: bağlam (hafta, paylaşılan model ve kasa okuması, biçim, kasalar), kaynağın sınırlı
 * çalıştırılması ve sonuçların toplanması. İşletme geneli ve yabancı kasanın özeti ortak; kapsamı çağıran verir
 */
function weeklyRunner(now: Date, o: { budgetMs: number }, k: { para: ParaBicimi; tills: WeeklyCtx["tills"]; taban: OzetTabani }) {
  const today = businessDate(now);
  const week = weekInfo(today);
  let modelP: Promise<Model> | null = null;
  let cashP: Promise<CashReportDTO[]> | null = null;
  const ctx: WeeklyCtx = {
    now,
    dil: "tr",
    today,
    week,
    model: () => (modelP ??= loadModel()),
    cashWeeks: () => (cashP ??= cashReportsBetween(addDays(week.lastFrom, -28), week.lastTo)),
    para: k.para,
    tills: k.tills,
    taban: k.taban,
  };
  const run = async (c: Collector, dil: Dil = "tr", budgetMs = o.budgetMs): Promise<CollectResult | null> => {
    const budget = Math.max(0, budgetMs);
    try {
      const r = await capped<CollectResult | typeof TIMEOUT>(Promise.resolve().then(() => c.run(dil === "tr" ? ctx : { ...ctx, dil, para: paraDilde(ctx.para, dil) })), Math.min(c.timeoutMs, budget), TIMEOUT);
      if (r === TIMEOUT) console.error("[haftalik]", c.source, `${Math.min(c.timeoutMs, budget) / 1000} sn içinde okunamadı`);
      return r === TIMEOUT ? null : r;
    } catch (e) {
      console.error("[haftalik]", c.source, e);
      return null;
    }
  };
  const gather = (collectors: readonly Collector[], results: readonly (CollectResult | null)[]): WeeklyCollected => {
    const items: WeeklyItem[] = [];
    const lines: string[] = [];
    const failed: WeeklySource[] = [];
    collectors.forEach((c, i) => {
      const r = results[i];
      if (!r) {
        if (c.source !== "satir") failed.push(c.source);
        return;
      }
      items.push(...(r.items ?? []));
      lines.push(...(r.lines ?? []));
    });
    return { week, items, lines, failed, ran: collectors.filter((c) => c.source !== "satir").length };
  };
  return { run, gather };
}

/**
 * Kurulan özet. `ozetDilde`: aynı seçimin (aynı maddeler, aynı sıra) verilen dildeki metni; Türkçesi `summary`nin kendisi,
 * o dilde okunamayan madde Türkçe kalır (hiçbir madde düşmez) ve hata fırlatmaz. `budgetMs`: ikinci okumanın sınırı; süre
 * kalmadıysa (0 ya da altı) hiç okunmaz
 */
export type KurulanOzet = { summary: WeeklySummary; allFailed: boolean; ozetDilde: (dil: Dil, budgetMs?: number) => Promise<WeeklySummary> };

/**
 * Haftanın özeti: kaynaklar, sonra seçim (selectItems). Geçmiş (haftalik.gecmis): bir kez gösterilenler bu hafta
 * dışındaki bütün haftalardan, değersiz maddeler geçen haftadan. Sabah e-postasının bugün (İstanbul gece yarısından
 * beri) başarıyla gönderdiği anahtarlar notification_log'dan (bir alıcı grubu daha almamış olsa da). `allFailed`: hiçbir madde kaynağı okunamadı (özet
 * "her şey yolunda" demesin; gönderilmez).
 */
export async function buildWeekly(now: Date, o: { budgetMs: number }): Promise<KurulanOzet> {
  return selectWeekly(now, await collectWeekly(now, o), WEEKLY_HISTORY_KEY, async () => (await isletmeGeneliGruplar(await activeDigestRecipients())).flatMap((g) => g.emails));
}

/**
 * Yabancı para birimli kasanın haftalık özeti (PN09): kaynakları collectForeignWeekly, seçimi işletme geneli özetle aynı,
 * tabanı şubenin (PN09-taban; kaynaklardan önce okunur, kasa maddesi onunla kurulur);
 * geçmişi ayrı tutulur ("haftalik.gecmis:<şube>": maddelerin anahtarları işletme geneli özetinkiyle aynı olabilir).
 * "Sabah e-postası bugün bildirdi" denetimi şubenin olgusunu taşıyan e-postanın anahtarıyla (haftalikHaberAnahtari,
 * PN09-eksik): şubenin kendi sabah özeti varsa şube ekli anahtar ("kontrol:<gün>:<şube>"), yoksa firmaya giden e-postanınki
 */
export async function buildForeignWeekly(now: Date, sube: OzetSubesi & Pick<BranchRow, "openedOn">, o: { budgetMs: number }): Promise<KurulanOzet> {
  const taban = await subeOzetTabani(sube.id);
  const [c, recipients] = await Promise.all([collectForeignWeekly(now, sube, taban, o), activeDigestRecipients()]);
  // Kendi özeti: şubeye bağlı ve gidebilen (personel, müdür ya da pasif hesabın olmayan) adres; sabah e-postası öbürlerini
  // gönderimde düşürür (sendableRecipients), adresleri düşen şubenin e-postası gitmez, şube ekli anahtar yazılmaz
  const grup = yabanciOzetGruplari(recipients, [sube])[0];
  const kendiOzetiVar = !!grup && (await sendableRecipients(getDb(), grup.emails, { subeler: [sube.id] })).to.length > 0;
  const items = c.items.map((i) => (i.newsKeys ? { ...i, newsKeys: i.newsKeys.map((k) => haftalikHaberAnahtari(k, sube.id, kendiOzetiVar)) } : i));
  // Şubenin kendi özeti yoksa haberini firmaya giden e-posta taşır; `ana` grubununki yabancı kasayı anlatmaz
  const duyan = async () => (kendiOzetiVar ? grup.emails : (await isletmeGeneliGruplar(recipients)).filter((g) => !g.ana).flatMap((g) => g.emails));
  return selectWeekly(now, { ...c, items }, haftalikGecmisAnahtari(WEEKLY_HISTORY_KEY, sube.id), duyan, taban);
}

/** Sabah e-postasının bütün şubeleri anlatan alıcı grupları */
async function isletmeGeneliGruplar(recipients: Awaited<ReturnType<typeof activeDigestRecipients>>) {
  const kutuk = await listBranches();
  return (await sabahGruplari(getDb(), recipients, toplamaSubeleri(kutuk), yabanciKasalar(kutuk).length > 0)).filter((g) => !g.branchIds.length);
}

/**
 * Seçim (selectItems) ve özet; `taban` verilmezse bugünkü sayılar (işletme geneli özet). `duyan`: bu özetin anlattığı şubelerin
 * hepsini anlatan sabah e-postasının adresleri. "kontrol:<gün>" gibi bir anahtar birden çok şubenin olabilir: yalnız bir şubenin
 * alıcısı aldıysa öbürününki söylenmemiştir
 */
async function selectWeekly(now: Date, c: WeeklyToplanan, historyKey: string, duyan: () => Promise<string[]>, taban: OzetTabani = VARSAYILAN_OZET_TABANI): Promise<KurulanOzet> {
  const newsKeys = [...new Set(c.items.flatMap((i) => i.newsKeys ?? []))];
  const db = getDb();
  const [[historyRow], sent, alinan] = await Promise.all([
    db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, historyKey)).limit(1),
    newsKeys.length
      ? db
          .select({ key: s.notificationLog.key })
          .from(s.notificationLog)
          .where(and(inArray(s.notificationLog.key, newsKeys), eq(s.notificationLog.ok, true), gte(s.notificationLog.sentAt, new Date(`${todayTR(now)}T00:00:00+03:00`))))
      : Promise.resolve([]),
    // Bir alıcı grubu daha almadığı için bitmemiş kalem de, bu özetin şubelerini anlatan e-postayla gittiyse bu sabah söylendi (dile-gore.ts)
    newsKeys.length ? Promise.all([alinanKalemler(db), duyan()]) : null,
  ]);
  const bugun = todayTR(now);
  const sentToday = new Set([...sent.map((r) => r.key), ...(alinan ? alinan[1].flatMap((e) => [...(alinan[0].get(emailKey(e)) ?? [])].filter(([, a]) => a.gun === bugun).map(([kalem]) => kalem)) : [])]);
  const history = parseWeeklyHistory(historyRow?.value);
  const seenBefore = new Set(Object.entries(history.weeks).flatMap(([id, w]) => (id === c.week.id ? [] : w.keys)));
  const lastWeek = new Set(history.weeks[c.week.prevId]?.keys ?? []);
  const items = selectItems(c.items, { sentToday, seenBefore, lastWeek, taban });
  const summary: WeeklySummary = { week: c.week, items, lines: c.lines, failed: c.failed };
  const ozetDilde = async (dil: Dil, budgetMs?: number): Promise<WeeklySummary> => {
    if (dil === "tr" || (budgetMs !== undefined && budgetMs <= 0)) return summary;
    const d = await c.dilde(dil, budgetMs).catch((e) => {
      console.error("[haftalik] alıcının dilinde okunamadı", e);
      return null;
    });
    if (!d) return summary;
    const metni = new Map(d.items.map((i) => [i.key, i]));
    const cevir = (i: WeeklyItem): WeeklyItem => {
      const e = metni.get(i.key);
      return e ? { ...i, title: e.title, detail: e.detail, action: e.action } : i;
    };
    return { ...summary, items: items.map(cevir), lines: d.lines.length === c.lines.length ? d.lines : c.lines };
  };
  return { summary, allFailed: c.failed.length === c.ran, ozetDilde };
}
