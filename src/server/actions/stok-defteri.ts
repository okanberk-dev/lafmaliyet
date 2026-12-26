"use server";

import { and, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { countFactor } from "@/lib/calc/engine";
import { businessDate } from "@/lib/cash-report";
import { monthLabel } from "@/lib/format"; // dil-sabit: işlem geçmişinin ay adı
import { dayAblativeTR } from "@/lib/reminders";
import { openingAdditionDoneText, openingAdditionLogText, resealDoneText, sheetCounts, startIssue, startsOnFor } from "@/lib/stok-defteri";
import { requireAdmin } from "@/server/auth/dal";
import { azHaberiEskit } from "@/server/az-kalan-durumu";
import { branchStockModel, loadLedgerView } from "@/server/data/stok-defteri";
import { assertMonthOpen } from "@/server/closed-period";
import { addToLedgerOpening, resealLedgerPeriod, sealLedgerPeriod } from "@/server/stok-defteri-muhur";
import { ledgerBranchLock } from "@/server/stok-defteri-muhurlu";
import { istekDili } from "@/server/dil";
import { getDb, schema as s } from "@/server/db";
import { kapsamKaydiKapisi } from "@/server/kapsam-kosulu";
import { invoiceSourceOf } from "@/server/parasut/accounts";

import { logActivity } from "./log";
import { runParasutSync } from "./parasut";
import { attempt, UserError, zMonth } from "./util";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { ekranAcikOlmali, paraAcikOlmali } from "@/server/ekran-tipi";
import { paraKaydiKilidi } from "@/server/para";

/**
 * Sürekli stok defterinin eylemleri (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §6, §17). Yalnız yönetici.
 * Defter yalnız kendi tablosuna (`stock_ledger_periods`) ve işlem geçmişine yazar: sayım, fatura, satış, zayi, ayar ve
 * Gelir-gider tablolarına hiçbir şey yazılmaz, hiçbir ayın rakamı değişmez (§6.2).
 */

const zBranch = z.string().trim().min(1, zMetin(stokHata, (m) => m.subeSecin)).max(40);

/** Aynı şubenin iki başlatma / durdurma isteği aynı anda işlenmesin (işlem bitince bırakılır; tek tanım, mühür ve elle stok hareketiyle aynı anahtar) */
const branchLock = ledgerBranchLock;

/**
 * Sürekli stoğu başlat: şubenin EN SON TAM sayımından yeni bir dönem açar (`starts_on` = sayım ayının ertesi ayının 1'i).
 * Daha eski ay seçilemez; açık dönem varken açılmaz; başlangıç geri alınamaz (yeniden başlatma yalnız daha yeni bir tam
 * sayımla); şubenin satışları o günden itibaren AsilPOS'tan gün gün gelmiyorsa reddedilir. Açılış katmanları burada
 * yazılmaz: sayım kesinleşene dek her okunuşta sayımdan hesaplanır (§6.3, ST1-6 kesinleştirir).
 */
export async function startStockLedger(input: { branchId: string; month: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    // Kapı seçili kapsama yukarıda bakar; defterin şubesi ayrıca (P3): öbür şube seçiliyken de para birimi Türk lirası
    // olmayan şubenin maliyet defteri yazılmaz
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const month = zMonth.parse(input.month);
    const view = await loadLedgerView(branchId, new Date(), { moves: false });
    if (startIssue({ ...view.start.check, month })) throw new UserError(ikiDilde((dil) => startIssue({ ...view.start.check, month }, dil)!));
    const startsOn = startsOnFor(month);
    const db = getDb();
    const row = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      // Defterin dönemi şubenin para kaydıdır: şube satırı kilitli (K-05; Eldeki stok yalnız Türk lirası şubede açık)
      await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branchId);
      // Kilidin içinde yeniden: arada başka bir başlatma açık dönem açtıysa ya da daha yeni bir başlangıç yazdıysa
      const rows = await tx
        .select({ status: s.stockLedgerPeriods.status, month: s.stockLedgerPeriods.openingCountMonth })
        .from(s.stockLedgerPeriods)
        .where(eq(s.stockLedgerPeriods.branchId, branchId))
        .orderBy(desc(s.stockLedgerPeriods.openingCountMonth));
      const again = (dil: Dil) => startIssue({ ...view.start.check, open: rows.some((r) => r.status === "acik"), lastOpening: rows[0]?.month ?? null, month }, dil);
      if (again("tr")) throw new UserError(ikiDilde((dil) => again(dil)!));
      const [created] = await tx
        .insert(s.stockLedgerPeriods)
        .values({ branchId, openingCountMonth: month, startsOn, status: "acik", createdBy: me.name })
        .returning({ id: s.stockLedgerPeriods.id, startsOn: s.stockLedgerPeriods.startsOn });
      return created;
    });
    const name = view.branch?.name ?? branchId;
    await logActivity(me, "Sürekli stok başlatıldı", `${name} · ${monthLabel(month)} sayımından, ${dayAblativeTR(startsOn, "tr")} itibaren`, { branchId });
    refresh();
    return row;
  });
}

/**
 * Sürekli stoğu durdur (§17): şubenin açık dönemini kapatır (`durduruldu`); dönem ve açılışı okunur kalır. Yeniden
 * başlatma yalnız daha yeni bir tam sayımla. Hiçbir kayıt silinmez.
 */
export async function stopStockLedger(input: { branchId: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const db = getDb();
    const stopped = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      return tx
        .update(s.stockLedgerPeriods)
        .set({ status: "durduruldu", stoppedAt: new Date(), stoppedBy: me.name })
        .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
        .returning({ id: s.stockLedgerPeriods.id, month: s.stockLedgerPeriods.openingCountMonth });
    });
    if (!stopped.length) throw new UserError(dilli(stokHata, (m) => m.buSubedeAcikSurekliStok));
    const [branch] = await db.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId));
    await logActivity(me, "Sürekli stok durduruldu", `${branch?.name ?? branchId} · ${monthLabel(stopped[0].month)} sayımından açılan dönem`, { branchId });
    refresh();
    return { id: stopped[0].id };
  });
}

/**
 * Dönemi mühürle (yönetici; ST1-6, tasarım §10.1): sayım ertesi ayın 11'ini beklemeden kesinleşir ve şubenin açık dönemi
 * kapanış sayımıyla mühürlenir (src/server/stok-defteri-muhur.ts sealLedgerPeriod): hareketler ve sayım farkı saklanır, yeni
 * dönem sayımın kendi katmanlarıyla açılır. Kapanış sayımı açılıştan sonraki ilk TAM ay sonu sayımıdır ve ayı bitmiş olmalıdır.
 * Yalnız defterin kendi tablolarına yazar; hiçbir ayın rakamı değişmez. Yalnız yönetici (müdür ve personel çağıramaz).
 *
 * Düğme (Eldeki stok › Dönem mührü, ST1-6 dilim 2b) ekranda gösterilen açık dönemin kimliğini (`periodId`) ve kapatan sayımın
 * ayını (`closingMonth`) gönderir; ikisi de ZORUNLU. Sunucu ağır hesaptan önce mühürleyeceği dönem ve ayla aynı olduğuna bakar:
 * bayat sayfa ikinci bir dönemi ("zaten mühürlendi"), arada değişen sayım ekranın söylemediği bir ayı mühürlemez ("Ekrandaki
 * dönem değişti; sayfayı yenileyin"). Çift tıklamada ikinci istek kilidi bekler; kilidin içinde dönemin hâlâ açık olduğu yeniden
 * denetlenir, ilki mühürlediyse "zaten mühürlendi". Mühürlenemezse (`bekliyor`: engel, kilit
 * süresi, okunurken değişen dönem) neden kullanıcıya döner; yeniden denenmez
 */
export async function sealStockLedger(input: { branchId: string; periodId: number; closingMonth: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const periodId = z.number().int().positive().parse(input.periodId);
    const closingMonth = zMonth.parse(input.closingMonth);
    const res = await sealLedgerPeriod(branchId, { by: me.name, manual: true, expect: { periodId, closingMonth } });
    if (res.status !== "muhurlendi") throw new UserError(res.reason);
    // Mühür yazıldı: bundan sonrası (şube adı, işlem geçmişi) hata verse de kullanıcıya hata dönmez; şube adı okunamazsa
    // geçmişe kimliğiyle yazılır
    let name = branchId;
    try {
      const [branch] = await getDb().select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId));
      name = branch?.name ?? branchId;
    } catch (e) {
      console.error("Sürekli stok mührü yazıldı; şube adı okunamadı", e);
    }
    try {
      await logActivity(
        me,
        "Sürekli stok dönemi mühürlendi",
        `${name} · ${monthLabel(res.openingMonth)} → ${monthLabel(res.closingMonth)} sayımı; yeni dönem ${dayAblativeTR(startsOnFor(res.closingMonth), "tr")} itibaren`,
        { branchId },
      );
    } catch (e) {
      console.error("Sürekli stok mührü yazıldı; işlem geçmişine yazılamadı", e);
    }
    refresh();
    return { periodId: res.periodId, nextPeriodId: res.nextPeriodId, closingMonth: res.closingMonth, endsOn: res.endsOn, moves: res.moves };
  });
}

/**
 * "Yeniden mühürle" (yalnız yönetici; ST1-6 dilim 6-3b, docs/STOK-DEFTERI.md §10d): şubenin son mühürlü dönemini kapatan ayın
 * bugünkü sayımıyla yeniden mühürler (`resealLedgerPeriod`). Ekran dönemi ve onay penceresinin gösterdiği değişikliğin
 * anahtarını gönderir; sunucunun hesabı farklıysa (bu arada sayım değişti) yazmaz. Yazılmazsa neden kullanıcıya döner
 */
export async function resealStockLedger(input: { branchId: string; periodId: number; key: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const periodId = z.number().int().positive().parse(input.periodId);
    const key = z.string().max(200_000).parse(input.key);
    const res = await resealLedgerPeriod(branchId, { by: me.name, periodId, expectKey: key });
    if (res.status !== "yeniden_muhurlendi") throw new UserError(res.reason);
    let name = branchId;
    try {
      const [branch] = await getDb().select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId));
      name = branch?.name ?? branchId;
    } catch (e) {
      console.error("Sürekli stok yeniden mühürlendi; şube adı okunamadı", e);
    }
    try {
      await logActivity(me, "Sürekli stok dönemi yeniden mühürlendi", `${name} · ${monthLabel(res.closingMonth)} sayımı; ${res.sealNo}. mühür. ${resealDoneText(res)}`, { branchId });
    } catch (e) {
      console.error("Sürekli stok yeniden mühürlendi; işlem geçmişine yazılamadı", e);
    }
    refresh();
    return { periodId: res.periodId, closingMonth: res.closingMonth, sealNo: res.sealNo, changed: res.changed, moves: res.moves, text: resealDoneText(res, await istekDili()) };
  });
}

/**
 * "Açılışa ekle" (yönetici, onaylı; docs/STOK-DEFTERI.md §10d): açık dönemin dondurulmuş açılışına, açılış ayının sayımına
 * sonradan eklenip sayılan kalemleri yalnız ekleyerek geçirir (src/server/stok-defteri-muhur.ts addToLedgerOpening). `key`:
 * onay penceresinin gösterdiği ekleme; sunucunun hesabı farklıysa yazmaz. İşlem geçmişine eklenen kalemler ve değer yazılır.
 */
export async function addToStockLedgerOpening(input: { branchId: string; periodId: number; key: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const periodId = z.number().int().positive().parse(input.periodId);
    const key = z.string().max(200_000).parse(input.key);
    const res = await addToLedgerOpening(branchId, { by: me.name, periodId, expectKey: key });
    if (res.status !== "eklendi") throw new UserError(res.reason);
    const text = openingAdditionDoneText({ count: res.added.length, previousValue: res.previousValue, value: res.value }, await istekDili());
    let name = branchId;
    try {
      const [branch] = await getDb().select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId));
      name = branch?.name ?? branchId;
    } catch (e) {
      console.error("Sürekli stok açılışına kalem eklendi; şube adı okunamadı", e);
    }
    try {
      const detail = openingAdditionLogText({ branch: name, month: res.month, names: res.added.map((a) => a.name), previousValue: res.previousValue, value: res.value });
      await logActivity(me, "Sürekli stok açılışına kalem eklendi", detail, { branchId });
    } catch (e) {
      console.error("Sürekli stok açılışına kalem eklendi; işlem geçmişine yazılamadı", e);
    }
    refresh();
    return { periodId: res.periodId, count: res.added.length, value: res.value, text };
  });
}

// ---------------------------------------------------------------- ST1-5a: eksik sayım, fatura kabulü, "Faturaları şimdi çek"

/** Yalnız GEÇMİŞ ayın sayımı sıfırlanır: bu ayın sayımı ay sonunda yapılır, ileri tarihli deneme sayımı da sıfırlanmaz */
function assertCountMonth(month: string, now: Date) {
  const thisMonth = businessDate(now).slice(0, 7);
  if (month > thisMonth) throw new UserError(dilli(stokHata, (m) => m.ileriTarihliBirAyinSayimi));
  if (month === thisMonth) throw new UserError(dilli(stokHata, (m) => m.buAyinSayimiAySonunda));
}

/**
 * "Kalan kalemleri 0 say" (yönetici, onaylı; ST1-5a): eksik bir sayımda (`stock_counts`) sayılmayan, boş kalan her arşivsiz
 * kalemi 0 yazar. Boş "sayılmadı"dır; tam sayım yoksa sürekli stok başlamaz, 0 ise o kalem açılışa 0 ile girer (ilk satışta
 * eksiye düşer, ilk faturayla kapanır). Yalnız BOŞ satırlara yazar (zaten sayılmışa ve bu arada başkasının yazdığına
 * dokunmaz) ve neyin sıfırlandığını `stock_count_zero_fills`a yazar: "Geri al" yalnız bu satırları, hâlâ o anki sıfırken
 * (sonradan düzeltilmemişken) boşa döndürür. Sayım hiç başlamamışsa (tek kalem sayılmamış) ve sürekli stok o sayımdan
 * açıldıysa reddedilir.
 */
export async function zeroRemainingCounts(input: { branchId: string; month: string }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const month = zMonth.parse(input.month);
    const now = new Date();
    assertCountMonth(month, now);
    const model = await branchStockModel(branchId);
    const counts = sheetCounts(model.stockSheet(month));
    if (!counts.total) throw new UserError(dilli(stokHata, (m) => m.buAyinSayimListesiBos));
    if (counts.counted === 0) throw new UserError(dilli(stokHata, (m) => m.buAyinSayimiHicBaslamadi));
    if (!counts.missing.length) throw new UserError(dilli(stokHata, (m) => m.buAyinSayimiZatenTam));
    const db = getDb();
    const filledAt = new Date();
    const done = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      // Sayım satırı yazar: kapalı ayda yapılmaz (docs/DONEM-KAPANISI.md §2a); kilit yazımla aynı işlemde
      await assertMonthOpen(tx, month);
      const [opened] = await tx
        .select({ id: s.stockLedgerPeriods.id })
        .from(s.stockLedgerPeriods)
        .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.openingCountMonth, month)))
        .limit(1);
      if (opened) throw new UserError(dilli(stokHata, (m) => m.surekliStokBuSayimdanAcildi));
      const ids = counts.missing.map((m) => m.ingredientId);
      const ings = await tx.select({ id: s.ingredients.id, countUnit: s.ingredients.countUnit }).from(s.ingredients).where(inArray(s.ingredients.id, ids));
      await tx.insert(s.months).values({ month, branchId }).onConflictDoNothing();
      // Yalnız hâlâ boş olan satırlara (arada başkası sayıp kaydettiyse çakışma o satırı atlar)
      const inserted = await tx
        .insert(s.stockCounts)
        .values(ings.map((i) => ({ month, branchId, ingredientId: i.id, qty: 0, factor: countFactor(i.countUnit), countedBy: me.name, updatedAt: filledAt })))
        .onConflictDoNothing({ target: [s.stockCounts.month, s.stockCounts.branchId, s.stockCounts.ingredientId] })
        .returning({ id: s.stockCounts.ingredientId });
      if (!inserted.length) throw new UserError(dilli(stokHata, (m) => m.bosKalemKalmadiAradaBaskasi));
      const [fill] = await tx
        .insert(s.stockCountZeroFills)
        .values({ branchId, month, ingredientIds: inserted.map((r) => r.id), filledAt, filledBy: me.name })
        .returning({ id: s.stockCountZeroFills.id });
      return { id: fill.id, count: inserted.length };
    });
    const name = (await db.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId)))[0]?.name ?? branchId;
    await logActivity(me, "Stok sayımı", `${name} · ${monthLabel(month)}: kalan ${done.count} kalem 0 sayıldı (boştular)`, { branchId });
    refresh();
    return done;
  });
}

/**
 * "Kalan kalemleri 0 say"ı geri al (yönetici): kaydın malzemelerinden hâlâ o anki sıfır kaydı olanları (sonradan değişmemiş:
 * `updated_at` sıfırlama anında) siler, yani boşa döndürür. Sonradan sayılıp düzeltilmiş satıra dokunulmaz. Sürekli stok o
 * aydan açıldıysa reddedilir (sayım açılışa girdi). Kayıt silinmez, `undone_at` dolar
 */
export async function undoZeroFill(input: { branchId: string; fillId: number }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const fillId = z.number().int().positive().parse(input.fillId);
    const db = getDb();
    const res = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      const [fill] = await tx
        .select()
        .from(s.stockCountZeroFills)
        .where(and(eq(s.stockCountZeroFills.id, fillId), eq(s.stockCountZeroFills.branchId, branchId), isNull(s.stockCountZeroFills.undoneAt)))
        .for("update");
      if (!fill) throw new UserError(dilli(stokHata, (m) => m.geriAlinacakKayitBulunamadiZaten));
      await assertMonthOpen(tx, fill.month);
      const [opened] = await tx
        .select({ id: s.stockLedgerPeriods.id })
        .from(s.stockLedgerPeriods)
        .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.openingCountMonth, fill.month)))
        .limit(1);
      if (opened) throw new UserError(dilli(stokHata, (m) => m.surekliStokBuSayimdanAcildi2));
      const removed = await tx
        .delete(s.stockCounts)
        .where(
          and(
            eq(s.stockCounts.month, fill.month),
            eq(s.stockCounts.branchId, branchId),
            inArray(s.stockCounts.ingredientId, fill.ingredientIds),
            eq(s.stockCounts.qty, 0),
            lte(s.stockCounts.updatedAt, fill.filledAt),
          ),
        )
        .returning({ id: s.stockCounts.ingredientId });
      await tx.update(s.stockCountZeroFills).set({ undoneAt: new Date(), undoneBy: me.name }).where(eq(s.stockCountZeroFills.id, fill.id));
      return { month: fill.month, removed: removed.length, kept: fill.ingredientIds.length - removed.length };
    });
    const name = (await db.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId)))[0]?.name ?? branchId;
    await logActivity(me, "Stok sayımı", `${name} · ${monthLabel(res.month)}: 0 sayılan ${res.removed} kalem boşa döndürüldü${res.kept ? ` (${res.kept} kalem sonradan değiştiği için kaldı)` : ""}`, { branchId });
    refresh();
    return res;
  });
}

/**
 * Bekleyen faturayı stoğa ekle (yönetici; ST1-5a): şubenin "Faturayla stok girişi" ayarı faturanın gününde kapalıyken
 * "Stoğa ekle bekliyor" duran faturaları KABUL eder (`stock_invoice_accepts`): kalemler kabul gününden deftere girer. Satır
 * satır (`invoiceIds`) ya da toplu (`null`: bekleyenlerin hepsi). Kaynak tablolara (fatura, kalem) yazılmaz; yalnız açık
 * dönemde. Aynı fatura iki kez kabul edilmez (ikinci istek boşa geçer)
 */
export async function acceptInvoicesToStock(input: { branchId: string; invoiceIds: number[] | null }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const wanted = input.invoiceIds === null ? null : z.array(z.number().int().positive()).min(1).max(500).parse(input.invoiceIds);
    const view = await loadLedgerView(branchId);
    if (view.current?.status !== "acik") throw new UserError(dilli(stokHata, (m) => m.buSubedeAcikSurekliStok));
    const waiting = view.pending.filter((e) => e.kind === "kabul");
    const targets = waiting.filter((e) => wanted === null || wanted.includes(Number(e.key)));
    if (!targets.length) throw new UserError(dilli(stokHata, (m) => m.stogaEklenecekBekleyenFaturaYok));
    const today = businessDate(new Date());
    const db = getDb();
    const added = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      await azHaberiEskit(tx, [branchId]);
      return tx
        .insert(s.stockInvoiceAccepts)
        .values(targets.map((e) => ({ invoiceId: Number(e.key), branchId, acceptedOn: today, acceptedBy: me.name })))
        .onConflictDoNothing({ target: [s.stockInvoiceAccepts.invoiceId, s.stockInvoiceAccepts.branchId] })
        .returning({ id: s.stockInvoiceAccepts.invoiceId });
    });
    const name = view.branch?.name ?? branchId;
    const shown = targets.slice(0, 3).map((e) => e.title.split(" · ")[0]);
    await logActivity(
      me,
      "Faturalar stoğa eklendi",
      `${name} · ${added.length} fatura (${shown.join(", ")}${targets.length > 3 ? "…" : ""}), ${dayAblativeTR(today, "tr")} itibaren`,
      { branchId },
    );
    refresh();
    return { added: added.length };
  });
}

/** Elle çekimler arasındaki en kısa süre (saniye): Paraşüt'ü kasmamak için (günlük cron aynen sürer) */
const PULL_MIN_GAP_SECONDS = 120;

/**
 * "Faturaları şimdi çek" (yönetici; ST1-5a): şubenin Paraşüt hesabının eşitlemesini bekletmeden çalıştırır (mevcut `runParasutSync`
 * eylemi, günlük cron'un çalıştırdığı eşitlemeyle aynı; cron aynen sürer). HIZ SINIRI: aynı hesabın iki elle çekimi arası
 * en az 2 dakika; sürmekte olan bir eşitleme varsa Paraşüt'ün kendi "zaten sürüyor" iletisi. Şubede fatura bağlantısı
 * yoksa reddedilir.
 */
export async function pullInvoicesNow(input: { branchId: string }) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/sayim/eldeki");
    const branchId = zBranch.parse(input.branchId);
    kapsamKaydiKapisi(branchId, me);
    await paraAcikOlmali("/panel/sayim/eldeki", branchId);
    const source = await invoiceSourceOf(branchId);
    if (!source.linked) throw new UserError(dilli(stokHata, (m) => m.buSubedeFaturaBaglantisiYok));
    const [last] = await getDb()
      .select({ at: s.parasutSyncRuns.startedAt })
      .from(s.parasutSyncRuns)
      .where(and(eq(s.parasutSyncRuns.account, source.account), eq(s.parasutSyncRuns.trigger, "manual")))
      .orderBy(desc(s.parasutSyncRuns.startedAt))
      .limit(1);
    const wait = last ? Math.ceil(PULL_MIN_GAP_SECONDS - (Date.now() - last.at.getTime()) / 1000) : 0;
    if (wait > 0) throw new UserError(dilli(stokHata, (m) => m.faturalarAzOnceCekildiSaniye(wait)));
    const res = await runParasutSync(null, source.account);
    if (!res.ok) throw new UserError(res.error);
    const name = (await getDb().select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId)))[0]?.name ?? branchId;
    await logActivity(me, "Faturalar çekildi", `${name} · ${res.data.summary}`, { branchId });
    refresh();
    return res.data;
  });
}
