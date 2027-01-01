import "server-only";

import { acikIsler, bugunKartlari, cafeLines, dayTasks, daySummary, splitTasks, type DayTask } from "@/app/panel/bugun/logic";
import { soldOutLine } from "@/app/panel/bugun/rows-ops";
import { featureInScope, kapsamSubeTipi } from "@/lib/branch-features";
import { ALL_BRANCHES, branchScopeLabel, tumuMu } from "@/lib/branches";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { todayShiftText, VARDIYA_PATH } from "@/lib/vardiya";
import { sesGunOlgulari, sesOdemeSatiri } from "@/lib/kisisel-ucret";
import { kisiTutarsizOlgular, kisiTutarsizSatir, kisiTutarsizZil, zilHatirlaticisi } from "@/lib/kisiye-bagli-tutar";
import { dueGroup } from "@/lib/user-reminders";
import { posMatchKey } from "@/lib/calc/pos-paste";
import { cleanName } from "@/lib/mcp/oauth";
import { combineTillPos } from "@/lib/prices/pos";
import { productLabel } from "@/lib/waste";
import { stockLedgerAudience } from "@/lib/stok-defteri/gorunum";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { ToolInputError } from "@/lib/mcp/answers/common";
import { ekranTipteAcik, tipKapaliMetni, tipliEkran } from "@/lib/sube-tipi";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { kanalAcik } from "@/server/ai/asistan-kanali";
import { komisyonOkumasi, type IsletmeToolDeps } from "@/server/ai/assistant/isletme-tools";
import type { DayIkramRead, ReadToolDeps, TaskRead } from "@/server/ai/assistant/read-tools";
import type { StockToolDeps } from "@/server/ai/assistant/stok-tools";
import { loadPanelNotifications } from "@/server/actions/notifications";
import { getCurrentUser } from "@/server/auth/dal";
import { can } from "@/lib/roles";
import { kisiselCikis } from "@/lib/assistant/kisisel-kalem";
import { sinirliGunOlgulari } from "@/lib/assistant/sinirli-cikti";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { areaScope, currentBranches, currentBranchScope, sharedShownFor, staffBranchLock, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { cashOutsBetween } from "@/server/data/cash-outs";
import { loadAreaCashPlan } from "@/server/data/cash-plan";
import { tillRows } from "@/server/data/cash-reports";
import { loadCommissionReports } from "@/server/data/commission";
import { dailyBranchSalesFrom, legacyPosKeys } from "@/server/data/daily-sales";
import { loadDayAsilposIkram } from "@/server/data/asilpos-ikram";
import { loadAsilposDayEnd, loadAsilposZTotals } from "@/server/data/asilpos-day-end";
import { loadModel } from "@/server/data/dataset";
import { loadIcgoruler } from "@/server/data/icgoruler";
import { kisiyeBagliKayitlar } from "@/server/data/kisiye-bagli-hatirlatici";
import { loadKiyas } from "@/server/data/kiyas";
import { loadSoldOut } from "@/server/data/menu-status";
import { posPendingSummaries } from "@/server/data/prices";
import { loadStockEstimate } from "@/server/data/stock-estimate";
import { loadLedgerView } from "@/server/data/stok-defteri";
import { loadRecentEntries } from "@/server/data/stok-girisleri";
import { loadToday } from "@/server/data/today";
import { safe } from "@/server/data/today-safe";
import { loadDueReminders } from "@/server/data/user-reminders";
import { istekDili } from "@/server/dil";
import { kapsamKaydiKapisi, kapsamliKisiOf, kiskac } from "@/server/kapsam-kosulu";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { seciliPara } from "@/server/para";
import { getDb, schema as s } from "@/server/db";
import { loadAsilposCard } from "@/server/asilpos/status";
import { loadSwitchDays } from "@/server/pos/tills";
import { magazaAzListesi } from "@/server/perakende/az-kalan-haberi";
import { kisiselElek } from "@/server/personel-adlari";
import { loadShiftWeek, shiftsOn, todayShifts } from "@/server/vardiya/store";

/*
 * Panel asistanının AsilPOS ve operasyon okuma araçlarının gerçek okuyucuları (araçlar ve kuralları
 * src/server/ai/assistant/read-tools.ts; docs/ASISTAN.md). YALNIZ OKUR: buradaki her içe aktarım panelin mevcut okuma
 * işlevidir (tests/asistan-okuma.test.ts izin listesiyle denetler). AsilPOS'un yazıcıları (src/server/asilpos/gun-sonu.ts,
 * ingest.ts, status.ts'in handlePosDay / noteUnverified) içe aktarılmaz. Serbest metinler (ikram ve iptal gerekçesi,
 * vardiya ve hatırlatıcı notu) burada atılır: asistanın aracına hiç gelmez. Okumalar uçta seçili şubeyle
 * (withBranchScope) çalışır; şubeyi parametre alan okuyuculara şube açıkça verilir ve okuyucu şubelerle sınırlı yöneticide
 * kimliği kendisi de sınar (`kapsamKaydiKapisi`: araç yanlış kimlik verse de öbür şube okunmaz). Sürekli stok okuyucuları (ST1-7)
 * Eldeki stok ve Mal girişi sayfalarının okuyucularıdır; kim neyi görür sayfanın işlevinden ve oturumdaki gerçek rolden.
 */

const taskRead = (t: DayTask): TaskRead => ({ title: t.title, status: t.status, ...(t.badge ? { badge: t.badge } : {}), detail: t.detail, href: t.href });

function ikramRead(ik: Awaited<ReturnType<typeof loadDayAsilposIkram>>): DayIkramRead | null {
  if (!ik || !ik.received) return null;
  return {
    // Gerekçe (reason, detail) ve kişi türü okunmaz
    lines: ik.lines.map((l) => ({ name: l.name, kind: l.compKind ?? l.kind, qty: l.qty, menuValue: l.menuValue, iptal: Boolean(l.iptal) })),
    unprepared: ik.unprepared ? ik.unprepared.length : null,
  };
}

type ReadUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/**
 * Bugün ekranının özeti verilen kişi için (rol denetimi çağıranda: panel asistanında yalnız yönetici; ElevenLabs
 * asistanında kapı, src/server/asistan-ses). Okumalar uçta seçili ya da verilen şubeyle (withBranchScope).
 * `ses` (yalnız ElevenLabs asistanı; src/lib/kisisel-ucret.ts): Ödemeler satırı yalnız sayı; kasa raporu notu, kontrol
 * listesi sorunlarının metni ve kasadan çıkanların özeti yok. Panel asistanı vermez: çıktısı aynı; şubelerle sınırlı
 * yöneticide kendiliğinden dar.
 * Sayfayla aynı (P8): tutarlar okumanın kapsamının para biriminde, kapalı ekrana giden satır düşer (acikIsler), mağazada
 * "Bugün kafede" yok (bugunKartlari; vardiya satırı orada mağaza kartında)
 */
export async function todayFor(user: ReadUser, opts: { ses?: boolean } = {}): ReturnType<ReadToolDeps["today"]> {
  const [data, shifts, tip, birim, para] = await Promise.all([loadToday(user), safe(todayShifts()), seciliSubeTipi(), seciliParaBirimi(), seciliPara()]);
  // Şubelerle sınırlı yöneticide de dar: ödeme başlığı ve tutarı bir çalışanın ücreti olabilir (docs/ROLLER.md)
  const dar = opts.ses || kapsamliMi(user);
  // Kişiye bağlı hatırlatıcının tutarı modele gitmez (dar biçimde satırın hiç tutarı yok)
  const kisiye = new Set(dar ? [] : (await kisiyeBagliKayitlar((data.facts.payments ?? []).filter((i) => i.source === "reminder").map((i) => i.sourceId))).map((r) => r.id));
  const olgular = kapsamliMi(user) ? sinirliGunOlgulari(data.facts) : data.facts;
  const facts = dar ? sesGunOlgulari(olgular) : kisiTutarsizOlgular(olgular, kisiye);
  const tasks = acikIsler(
    dayTasks(facts, para).map((t) => (dar ? sesOdemeSatiri(t, facts.payments) : kisiTutarsizSatir(t, data.facts.payments, kisiye))),
    tip,
    birim,
  );
  const kart = bugunKartlari(tip, birim);
  const split = splitTasks(tasks);
  const summary = daySummary(tasks, data.reminders?.length ?? 0);
  const shiftText = todayShiftText(shifts ?? []);
  const extra = [shiftText ? { key: "vardiya" as const, text: shiftText, tone: "info" as const, href: VARDIYA_PATH } : null, soldOutLine(data.facts)].filter((l) => l !== null);
  // Sıradaki karaoke satırı misafirin adını taşır: gönderilmez. Mağazada "Bugün kafede" yok, vardiya satırı kalır
  const cafe = cafeLines(data.cafe, data.facts.now.getTime(), extra)
    .filter((l) => l.key !== "siradaki")
    .filter((l) => kart.kafe || l.key === "vardiya");
  return {
    headline: summary.headline,
    next: split.next ? taskRead(split.next) : null,
    now: split.now.map(taskRead),
    later: split.later.map(taskRead),
    done: split.done.map(taskRead),
    cafe: cafe.map((l) => ({ text: l.text, tone: l.tone, ...(l.href ? { href: l.href } : {}) })),
    reminders: data.reminders?.length ?? 0,
  };
}

/**
 * Bekleyen işler verilen kişi için: zilin satırları `notifications`'tan (panel asistanında oturumun zili
 * loadPanelNotifications; oturumsuz ElevenLabs asistanında verilmez), kişinin geciken ve bugünkü hatırlatıcıları. Kişiye
 * bağlı ödeme hatırlatıcısının tutarı satırdan düşer (zilin kendisi değişmez)
 */
export async function pendingFor(user: ReadUser, notificationsOf: () => Promise<Awaited<ReturnType<typeof loadPanelNotifications>>>): ReturnType<ReadToolDeps["pending"]> {
  const now = new Date();
  const [notifications, due] = await Promise.all([notificationsOf(), loadDueReminders(user.id)]);
  const kisiye = new Map((await kisiyeBagliKayitlar(notifications.flatMap((n) => zilHatirlaticisi(n.id) ?? []))).map((r) => [r.id, r]));
  const zil = notifications.map((n) => {
    const h = kisiye.get(zilHatirlaticisi(n.id) ?? 0);
    return h ? kisiTutarsizZil(n, h) : n;
  });
  return {
    notifications: zil.map((n) => ({ kind: n.kind, title: n.title, body: n.group === "hatirlatici" ? "" : n.body, timeLabel: n.timeLabel, href: n.href, ...(n.group ? { group: n.group } : {}) })),
    // Notu (serbest metin) okunmaz
    reminders: due.filter((r) => ["overdue", "today"].includes(dueGroup(r, now))).map((r) => ({ title: r.title, dueDate: r.dueDate, dueTime: r.dueTime })),
    ...(kapsamliMi(user) ? { yalnizSayi: true as const } : {}),
  };
}

/**
 * Yöneticinin okumaları: kişi OTURUMDAN okunur (araç bağlamına güvenilmez). Uç ve araçların kapısı zaten reddeder; okuyucu başka bir
 * yoldan çağrılırsa da veri dönmez. Şubelerle sınırlı yöneticide kanal açıksa geçer: okuma kıskaçla kendi şubelerine iner
 */
async function yonetici(ne = "İşletme okumaları"): Promise<ReadUser> {
  const user = await getCurrentUser();
  // yönetici-kapsamı: muaf personelin ve müdürün reddi; sınırlı yöneticinin kanalı aynı koşulda sorulur
  if (!user || user.role !== "admin" || !(await kanalAcik("yazili", user))) throw new Error(`${ne} yalnız yöneticiye`);
  return user;
}

/** Yalnız bütün şubelerin yöneticisine: komisyon ve içgörüler bütün işletmenin rakamıdır */
async function tamYonetici(): Promise<ReadUser> {
  const user = await yonetici();
  // yönetici-kapsamı: kapali araçları da ona kapalı (arac-kapsami.ts › SINIRLI_ARACLAR)
  if (kapsamliMi(user)) throw new Error("İşletme okumaları yalnız yöneticiye");
  return user;
}

/**
 * İçgörülerin nakit uyarısı için firmanın Nakit planı (Genel bakış'ın kartındaki plan): yalnız alan firmanın tamamını gösterirken,
 * şubenin akışında bakiye yok (docs/ICGORULER.md). Okunamazsa null, öteki notlar düşmez
 */
async function firmaninNakdi(model: Awaited<ReturnType<typeof loadModel>>, dil: Awaited<ReturnType<typeof istekDili>>) {
  try {
    // şube-ayrımı: alan.nakit
    const alan = await areaScope("nakit");
    return tumuMu(alan) ? await loadAreaCashPlan(alan, { model: model.ds.branchView ? undefined : model, dil }) : null;
  } catch (e) {
    console.error("[asistan] nakit planı", e);
    return null;
  }
}

export const assistantReads: ReadToolDeps & StockToolDeps & IsletmeToolDeps = {
  branches: async () => {
    const [scope, rows] = await Promise.all([currentBranchScope(), listBranches()]);
    return { scope, rows };
  },
  // Seçili kapsamda çıktı kapalı mı (P6): "Tümü"de kütük okunmaz; tek şubede isteğin kütüğü (currentBranches: seçim zaten okudu)
  kapali: async (cikti) => {
    const scope = await currentBranchScope();
    if (tumuMu(scope)) return null;
    const rows = await currentBranches();
    const metin = yabanciKapsamKapali(cikti, scope, rows);
    return metin ? { kapsam: branchScopeLabel(scope, rows), metin } : null;
  },
  switchDays: () => loadSwitchDays(),
  dayEnd: async (date, branchId) => {
    kapsamKaydiKapisi(branchId);
    const [end, ikram] = await Promise.all([loadAsilposDayEnd(date, branchId), loadDayAsilposIkram(date, getDb(), branchId)]);
    return { end, ikram: ikramRead(ikram) };
  },
  zTotals: async (dates, branchId) => {
    kapsamKaydiKapisi(branchId);
    return loadAsilposZTotals(dates, branchId);
  },
  dailySales: async (from, to, branchId) => {
    kapsamKaydiKapisi(branchId);
    const db = getDb();
    const sube = (await currentBranches()).find((b) => b.id === branchId);
    const [rows, products, legacy] = await Promise.all([
      dailyBranchSalesFrom(db, from, to, branchId),
      db.select({ id: s.products.id, name: s.products.name, size: s.products.size }).from(s.products),
      legacyPosKeys(db, sube),
    ]);
    const byId = new Map(products.map((p) => [p.id, p]));
    return rows.map((r) => {
      const p = r.productId !== null ? byId.get(r.productId) : undefined;
      // "Eski ürün" bırakılan ad eşleşmeyen sayılmaz (Satışlar'daki gibi; maliyeti tahmini)
      const settled = Boolean(p) || r.isService || legacy.has(posMatchKey(r.posName));
      return { date: r.date, name: p ? productLabel(p) : r.posName, matched: settled, qty: r.qty, revenue: r.revenue, gross: r.gross, isService: r.isService };
    });
  },
  // Kimliği verilen kasanın bölümü (çok şube): hangi kasaların okunacağını araç seçer ("Tümü"de ana para birimindeki her
  // AsilPOS kasası ayrı; src/server/ai/assistant/read-tools.ts asilpos_durumu)
  asilposCard: async (branchId) => {
    kapsamKaydiKapisi(branchId);
    return loadAsilposCard(undefined, branchId);
  },
  menu: async () => {
    // Şubelerle sınırlı yöneticide Tükenenler'in ekranının kuralı: kafesi olmayanın (mağaza) sorusuna ortak menü açılmaz
    const ekran = tipliEkran("/panel/siparisler");
    if (ekran && kapsamliKisiOf() && !ekranTipteAcik(ekran.href, await seciliSubeTipi())) throw new ToolInputError(tipKapaliMetni(ekran, await istekDili()).baslik);
    // Seçimin kasaları (şube kapsamı A3): tek şubede onunki, "Tümü"de birden çok kasa açıkken toplam ve kasa başına
    const [soldOut, tills] = await Promise.all([loadSoldOut(), posPendingSummaries()]);
    const pos = combineTillPos(tills);
    return {
      configured: soldOut.configured,
      entries: soldOut.entries.map((e) => ({ name: e.name, category: e.category, sizes: e.sizes, state: e.state, marker: e.marker })),
      pos: { count: pos.count, oldest: pos.oldest ? pos.oldest.toISOString() : null, kasa: pos.kasa, byBranch: pos.byBranch },
    };
  },
  shiftsOn: async (date, branchId) => {
    kapsamKaydiKapisi(branchId);
    return (await shiftsOn(getDb(), branchId, date)).map((x) => ({ name: x.name, startMin: x.startMin, endMin: x.endMin }));
  },
  shiftWeek: async (branch, monday) => {
    kapsamKaydiKapisi(branch.id);
    const w = await loadShiftWeek(getDb(), branch, monday, { roster: false });
    // Hücrenin notu (serbest metin) atılır
    return {
      branch: w.branch,
      monday: w.monday,
      rows: w.rows.map((r) => ({ name: r.name, cells: r.cells.map((c) => (c ? { ...c, note: null } : null)) })),
      updated: w.updated,
    };
  },
  today: async () => todayFor(await yonetici("Bugün özeti")),
  pending: async () => pendingFor(await yonetici("Bekleyen işler"), loadPanelNotifications),
  stock: async (branchId) => {
    kapsamKaydiKapisi(branchId);
    // Şubelerle sınırlı yöneticide Tahmini stok ekranının kuralı, sorulan şubenin tipiyle: mağazanın tahmini kafelerin hammadde
    // listesidir. Kafesi de olan kişi mağazasını sorunca da kapalı
    const ekran = tipliEkran("/panel/sayim/tahmini");
    if (ekran && kapsamliKisiOf() && !ekranTipteAcik(ekran.href, kapsamSubeTipi(branchId, await listBranches()))) throw new ToolInputError(tipKapaliMetni(ekran, await istekDili()).baslik);
    return loadStockEstimate(branchId);
  },
  // Sürekli stok (ST1-7; src/server/ai/assistant/stok-tools.ts): soranın düzeyi ve şube kilidi OTURUMDAN (gerçek rol,
  // stockLedgerAudience: Eldeki stok ve Mal girişi sayfalarının kuralı); veri sayfaların okuyucularından
  stockAccess: async () => {
    const [user, scope, branches, lock] = await Promise.all([getCurrentUser(), currentBranchScope(), listBranches(), staffBranchLock()]);
    if (!user || !(await kanalAcik("yazili", user))) throw new Error("Stok okuması oturum ister");
    return { audience: stockLedgerAudience(user.role), lock, scope, branches, magazaStogu: can(user.role, "stok.onay") };
  },
  // Stok özeti'nin az kalan süzgeciyle aynı liste (kapıyı araç koyar: stok.onay ve şubenin kilidi)
  magazaAzKalan: async (branchId) => {
    kapsamKaydiKapisi(branchId);
    return magazaAzListesi(getDb(), branchId);
  },
  // Eldeki stok'un okuyucusu; mühür durumu yalnız yöneticinin dönem sorusunda (sayfanın kendisi gibi)
  ledger: async (branchId, opts) => {
    kapsamKaydiKapisi(branchId);
    return loadLedgerView(branchId, new Date(), { seal: opts.seal });
  },
  // Mal girişi sayfasının Son kayıtlar listesi; tutar yalnız yöneticiye (withAmount)
  recentEntries: async (branchId, opts) => {
    kapsamKaydiKapisi(branchId);
    return loadRecentEntries(branchId, { withAmount: opts.withAmount, limit: opts.limit });
  },
  // İşletme okumaları (src/server/ai/assistant/isletme-tools.ts). Kasa ekranının satırları; yer, açıklama, fiş no ve kişi atılır
  cashOuts: async (from, to, branchId) => {
    await yonetici();
    if (branchId !== null) kapsamKaydiKapisi(branchId);
    // Şubelerle sınırlı yöneticide bir kişinin ücreti olabilecek satır toplamlardan önce düşer (kisisel-kalem.ts)
    const elek = kapsamliKisiOf() ? await kisiselElek() : null;
    return (await cashOutsBetween(from, to, branchId ?? undefined)).filter((r) => !elek || !kisiselCikis(r, elek.adlar, elek.personelKategorileri)).map((r) => ({
      id: r.id,
      date: r.date,
      kind: r.kind,
      amount: r.amount,
      category: r.categoryName,
      docType: r.docType,
      photo: r.photoId !== null,
      fromPos: r.asilposId !== null,
      awaitingCategory: r.asilposAwaitingCategory,
    }));
  },
  // Faturalar'ın "Kasadan faturalı alımlar" listesi (aynı süzgeç); yalnız gün, şube ve tutar
  cashOutInvoices: async (branchId) => {
    await yonetici();
    if (branchId !== null) kapsamKaydiKapisi(branchId);
    const [state, branches, elek] = await Promise.all([loadCashOutInvoiceState(), listBranches(), kapsamliKisiOf() ? kisiselElek() : null]);
    // Havuz bütün işletmenindir (kıskaçsız okunur): "Tümü" kişinin kendi şubelerine iner
    return scopeCashOutInvoiceState(state, kiskac(branchId ?? ALL_BRANCHES), branches)
      .pending.filter((r) => !elek || !kisiselCikis({ ...r, kind: "harcama" }, elek.adlar, elek.personelKategorileri))
      .map((r) => ({ date: r.date, branchId: r.branchId, amount: r.amount }));
  },
  // Komisyon & hakediş ekranının okuması ve kapıları (page.tsx): not, fatura no, tedarikçi ve kalem adı araca gelmez
  commission: async (branchId) => {
    await tamYonetici();
    const scope = branchId ?? ALL_BRANCHES;
    const branches = await listBranches();
    return withBranchScope(scope, async () => {
      const [{ all, branch, mode }, companyShown] = await Promise.all([loadCommissionReports(), sharedShownFor(scope)]);
      const tipKapali = !ekranTipteAcik("/panel/komisyonlar", kapsamSubeTipi(scope, branches));
      const acik = !tipKapali && featureInScope("yemek_karti", scope, branches);
      return {
        acik,
        ...(acik ? {} : { kapaliMetni: "Yemek kartı ve platformlar bu şubede kullanılmıyor" }),
        all: komisyonOkumasi(all),
        branch: branch && komisyonOkumasi(branch),
        mode,
        companyShown,
      };
    });
  },
  // Genel bakış'ın günlük cirosunun satırları (page.tsx › tillRows)
  dailyRevenue: async (branchId) => {
    await yonetici();
    return withBranchScope(branchId ?? ALL_BRANCHES, () => tillRows());
  },
  // Genel bakış'ın ay cirosu ve kaynağı (page.tsx › d.info): elle yazılan, yoksa kasa satırlarından; "Tümü" şubelerin toplamı
  monthRevenue: async (branchId, aylar) => {
    await yonetici();
    return withBranchScope(branchId ?? ALL_BRANCHES, async () => {
      // para-ağacı: modelden yalnız ay bilgisinin cirosu ve kaynağı okunur; tutar kapsamın para biriminde yazılır
      const { monthInfo } = await loadModel();
      return aylar.map((ay) => {
        const m = monthInfo.get(ay);
        const elle = Object.entries(m?.byBranch ?? {}).filter(([, x]) => x.sources?.posRevenue === "manual").map(([id]) => id);
        return { ay, ciro: m?.posRevenue ?? null, kaynak: m?.sources?.posRevenue ?? "none", elle };
      });
    });
  },
  comparison: async (branchId, now) => {
    await yonetici();
    return withBranchScope(branchId ?? ALL_BRANCHES, async () => (await loadKiyas(undefined, now))?.data ?? null);
  },
  // Genel bakış'ın İçgörüler kartı (page.tsx › IcgoruBolumu): ana para biriminde hesap motorunun olgularıyla ve Nakit planı
  // kartının planıyla (okunamazsa yalnız nakit uyarısı çıkmaz); yabancı para birimli şubede kasa satırlarından, şubenin
  // harcamalarından ve götürdüğü ekran o şubede açık olan notlar. Cümledeki adlar temizlenir (kart değişmez)
  insights: async (branchId, now) => {
    await tamYonetici();
    return withBranchScope(branchId ?? ALL_BRANCHES, async () => {
      const [dil, { birim }, tip] = await Promise.all([istekDili(), seciliPara(), seciliSubeTipi()]);
      if (!yabanciParada(birim)) {
        // para-ağacı: ana para birimli kapsamın modeli; notların tutarları şubenin para biriminde yazılır
        const model = await loadModel();
        const r = await loadIcgoruler({ model, nakit: await firmaninNakdi(model, dil), now, dil, ad: cleanName });
        return r && { items: r.items, veri: r.veri, dil };
      }
      const r = await loadIcgoruler({ giderModeli: await loadModel(), now, dil, ad: cleanName });
      return r && { items: r.items.filter((x) => ekranTipteAcik(x.href, tip) && ekranParadaAcik(x.href, birim, tip)), veri: r.veri, dil };
    });
  },
};
