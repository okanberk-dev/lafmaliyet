import "server-only";

import { and, count, eq, gte, inArray, lte } from "drizzle-orm";

import { branchDayKey } from "@/lib/cash-report";

import type { KasaEvidence } from "@/lib/cash-out-requests";
import { bankPosSchema, posDaySchema, posZSchema, type BankPos, type PosOffDevice, type PosOkc, type PosPayment } from "@/lib/asilpos/day";
import { iadelerOf } from "@/lib/asilpos/iadeler";
import { asilposDayDetail, type AsilposDayDetail } from "@/lib/asilpos/gun-ayrinti";
import { asilposDayOf, type AsilposDay } from "@/lib/asilpos/prefill";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { mobilParaAcik } from "@/lib/branch-features";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { subeninParasi } from "@/lib/para";
import { currentBranches, currentTillBranch } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadBranchSwitchDay } from "@/server/asilpos/branch";
import { loadCardExpenseLines } from "@/server/asilpos/card-expenses";
import { earliestSwitchDay, switchDayFor } from "@/lib/pos/tills";
import type { ParaBicimi } from "@/lib/format";
import { satirGorunur } from "@/server/kapsam-kosulu";
import { kayitParasi } from "@/server/para";
import { loadSwitchDays } from "@/server/pos/tills";

/**
 * Kasa raporunun okuduğu (docs/ASILPOS.md › Kasa raporu): yalnız AsilPOS günlerinde, yani geçiş günü seçili ve gün ondan
 * önce değilse (src/lib/asilpos/switch.ts). Geçiş günü boşken ya da önceki bir günde AsilPOS'un gönderdiği gün (deneme)
 * hiçbir role görünmez, bant çıkmaz, form bugünkü gibi ModPOS'a göre elle doldurulur (sahibin 26 Ekim kararı).
 */
export async function loadKasaAsilposDay(date: string, db: DB = getDb(), branchId?: string): Promise<AsilposDay | null> {
  return (await loadKasaAsilpos(date, db, branchId)).day;
}

/**
 * Günün kasası ve AsilPOS özeti birlikte: `asilpos` gün AsilPOS günü mü (geçiş günü seçili ve gün ondan önce değil; o
 * günün gönderimi gelmemiş olsa da), `day` gelen özet (yoksa ya da AsilPOS günü değilse null). Kasa formu ve geç rapor
 * ikisine de bakar: AsilPOS gününde ModPOS Z fotoğrafı istenmez; AsilPOS'un gönderimi yoksa yazarkasa Z'si kanıttır.
 * Kasa tek şubenindir (verilen şube, yoksa kasanın şubesi): geçiş günü yalnız AsilPOS'un şubesinin kasasına uygulanır,
 * ModPOS'ta kalan şubenin her günü ModPOS günüdür (çok şube: her kasa kendi geçiş günüyle; denetim 21 Kasım #5).
 */
export async function loadKasaAsilpos(date: string, db: DB = getDb(), branchId?: string, dil: Dil = "tr"): Promise<{ asilpos: boolean; day: AsilposDay | null }> {
  const sube = branchId ?? (await currentTillBranch());
  if (!isAsilposDay(date, await loadBranchSwitchDay(sube, db))) return { asilpos: false, day: null };
  return { asilpos: true, day: await loadAsilposDay(date, db, sube, dil) };
}

/**
 * Gün sonu geldi ama çekmece sayılmadı (AsilPOS'ta sayım yok, kasa raporu yazılmadı; src/server/asilpos/gun-sonu.ts
 * "no-count"): Bugün ve zil "Kasa sayılmadı, AsilPOS'ta sayın" der, yönetici "girilmedi"nin nedenini görür. Yalnız şubenin
 * AsilPOS günleri; rapor girildiyse (elle ya da sayım gelince) gün listede yok
 */
export async function asilposNoCountDays(dates: readonly string[], branchId: string, db: DB = getDb()): Promise<Set<string>> {
  const out = new Set<string>();
  const switchDay = await loadBranchSwitchDay(branchId, db);
  const days = dates.filter((d) => isAsilposDay(d, switchDay));
  if (!days.length) return out;
  const [pos, reports] = await Promise.all([
    db
      .select({ date: s.posDayReports.date, z: s.posDayReports.z })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.branchId, branchId), inArray(s.posDayReports.date, days))),
    db
      .select({ date: s.cashReports.date })
      .from(s.cashReports)
      .where(and(eq(s.cashReports.branchId, branchId), inArray(s.cashReports.date, days))),
  ]);
  const reported = new Set(reports.map((r) => r.date));
  for (const p of pos) {
    const z = posZSchema.safeParse(p.z);
    if (z.success && z.data.countedCash === null && !reported.has(p.date)) out.add(p.date);
  }
  return out;
}

/** Okuyucu: veritabanı ya da işlem (yalnız select) */
type Reader = Pick<DB, "select">;

/**
 * Günün kasa kanıtı (G8, docs/ASILPOS.md › Kasa raporu): ModPOS gününde (geçiş günü boş ya da gün ondan önce) ModPOS Z
 * fotoğrafı ("modpos-z"); AsilPOS gününde o günün AsilPOS gün sonu geldiyse o ("asilpos": fotoğraf gerekmez), gelmediyse
 * yazarkasa (Banka POS) Z fotoğrafı ("okc-z"). Geç rapor ve fotoğraf kaldırma aynı kurala bakar; işlem içinden de.
 * Geçiş günü şubenin kendi kasasınındır (çok şube): ModPOS'ta kalan şubede hep "modpos-z"
 */
export async function kasaEvidence(db: Reader, date: string, branchId?: string): Promise<KasaEvidence> {
  // Gün sonu şubenin kasasınındır: başka şubenin AsilPOS günü bu kasanın kanıtı sayılmaz
  const sube = branchId ?? (await currentTillBranch());
  if (!isAsilposDay(date, await loadBranchSwitchDay(sube, db))) return "modpos-z";
  const [day] = await db
    .select({ date: s.posDayReports.date })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, sube)))
    .limit(1);
  return day ? "asilpos" : "okc-z";
}

/**
 * Rapor AsilPOS'un otomatik raporu mu (asilpos_day_ends.report_id bu rapor, otomatik değerler kayıtlı). İşlem içinden de
 * okunur (fotoğraf kaldırma isteği, src/server/cash-outs/requests.ts)
 */
export async function asilposAutoReportOf(db: Reader, reportId: number): Promise<boolean> {
  const [row] = await db.select({ autoValues: s.asilposDayEnds.autoValues }).from(s.asilposDayEnds).where(eq(s.asilposDayEnds.reportId, reportId)).limit(1);
  return Boolean(row?.autoValues);
}

/**
 * [from, to] içindeki günlerin kasası ve AsilPOS özetleri (yöneticinin ay görünümü, zil): `of(gün, şube)`
 * loadKasaAsilpos'un aynısını verir (geçiş gününden önceki günde ya da geçiş günü boşken `{ asilpos: false, day: null }`).
 * Gün sonları (şube, gün) ile tutulur: "Tümü"de iki şubenin aynı günü birbirine karışmaz; şube verilmezse kasanın
 * şubesi (seçili fiziksel şube, "Tümü"de Tuzla). Geçiş günü şubenin kendi kasasınındır (çok şube; okuma kasaların en erken
 * geçiş gününden). Ay görünümü ve zil yalnız "AsilPOS'tan farklı yazılan"ı okur (asilposDiffs mobil parayı karşılaştırmaz):
 * özette mobil para ön doldurması yok, ödemeler okunmaz (formun günü loadAsilposDay'den)
 */
export async function loadKasaAsilposDays(
  from: string,
  to: string,
  db: DB = getDb(),
): Promise<(date: string, branchId?: string | null) => { asilpos: boolean; day: AsilposDay | null }> {
  const out = new Map<string, AsilposDay>();
  const [switchDays, sube] = await Promise.all([loadSwitchDays(db), currentTillBranch()]);
  const of = (date: string, branchId?: string | null) => {
    const b = branchId ?? sube;
    return isAsilposDay(date, switchDayFor(switchDays, b)) ? { asilpos: true, day: out.get(branchDayKey(b, date)) ?? null } : { asilpos: false, day: null };
  };
  const switchDay = earliestSwitchDay(switchDays);
  if (switchDay === null || to < switchDay) return of;
  const start = from > switchDay ? from : switchDay;
  const gelen = await db
    .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, z: s.posDayReports.z, offDevice: s.posDayReports.offDevice, okc: s.posDayReports.okc, iadeler: s.posDayReports.iadeler, receivedAt: s.posDayReports.receivedAt })
    .from(s.posDayReports)
    .where(and(gte(s.posDayReports.date, start), lte(s.posDayReports.date, to)));
  // Şubelerle sınırlı yöneticide öbür şubenin gün sonu düşer (docs/ROLLER.md): para birimi onun kütüğünde yok
  const rows = gelen.filter((r) => satirGorunur(r.branchId));
  // Özetin metinleri günün şubesinin para biriminde
  const paraOf = new Map<string, ParaBicimi>();
  for (const b of new Set(rows.map((r) => r.branchId))) paraOf.set(b, await kayitParasi(b));
  for (const r of rows) {
    const z = posZSchema.safeParse(r.z);
    if (z.success) out.set(branchDayKey(r.branchId, r.date), asilposDayOf(z.data, r.receivedAt, paraOf.get(r.branchId)!, offDeviceOf(r.offDevice), okcOf(r.okc), iadelerOf(r.iadeler)));
  }
  return of;
}

/**
 * Günün AsilPOS özeti, geçiş gününe bakmadan (Kasa raporu loadKasaAsilposDay'den geçer): "AsilPOS'tan doldur"un verisi.
 * Yalnız Z özeti ve geliş anı okunur (sabit sütunlar); ödeme kanalları ve ikramlar okunmaz, personele gitmez. Gün
 * gelmediyse ya da özet okunamıyorsa null: düğme görünmez, form her zamanki gibi elle doldurulur.
 *
 * Mobil paralı şubede (mobilParaAcik; P12) günün ödemeleri ayrıca okunur ve yalnız mobil para toplamı ön doldurmaya girer
 * (otomatik raporun kuralı, autoMobileOf): ödeme satırları özete girmez, tarayıcıya gitmez. Mobil parası olmayan şubede
 * (Türkiye) okuma ve özet bugünkü gibi
 */
export async function loadAsilposDay(date: string, db: DB = getDb(), branchId?: string, dil: Dil = "tr"): Promise<AsilposDay | null> {
  // Tek kasanın günü: verilen şube, yoksa kasanın şubesi (seçili fiziksel şube, "Tümü"de Tuzla)
  const sube = branchId ?? (await currentTillBranch());
  const [row] = await db
    .select({ z: s.posDayReports.z, offDevice: s.posDayReports.offDevice, okc: s.posDayReports.okc, iadeler: s.posDayReports.iadeler, receivedAt: s.posDayReports.receivedAt })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, sube)))
    .limit(1);
  if (!row) return null;
  const z = posZSchema.safeParse(row.z);
  if (!z.success) return null;
  // Kütük isteğin belleğinden (kayitParasi'nin okuması): para birimi ve mobil para aynı satırdan
  const kutuk = await currentBranches();
  // Formun bilgi satırları (olması gereken, mobil para) ekranın dilinde
  const para = ortakBicim(dil).paraBicimi(subeninParasi(kutuk, sube).birim);
  const satir = kutuk.find((b) => b.id === sube);
  const mobil = satir && mobilParaAcik(satir) ? await dayPayments(db, date, sube) : null;
  return asilposDayOf(z.data, row.receivedAt, para, offDeviceOf(row.offDevice), okcOf(row.okc), iadelerOf(row.iadeler), mobil, dil);
}

/** Günün ödeme satırları (yalnız mobil paralı şubede; tür ve tutar), yoksa boş */
async function dayPayments(db: DB, date: string, branchId: string): Promise<Pick<PosPayment, "amount" | "kind">[]> {
  const [row] = await db
    .select({ payments: s.posDayReports.payments })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, branchId)))
    .limit(1);
  return (row?.payments ?? []).map((p) => ({ amount: p.amount, kind: p.kind }));
}

/**
 * Saklı `off_device` sütunu (Faz 2): gövdenin şemasıyla yeniden okunur; yoksa (eski gövde) ya da okunamıyorsa null.
 * Kasa raporunun kart, nakit ve toplam karşılaştırmaları bunu düşer (src/lib/asilpos/prefill.ts AsilposDay.offDevice)
 */
function offDeviceOf(raw: unknown): PosOffDevice | null {
  if (raw === null || raw === undefined) return null;
  return posDaySchema.shape.offDevice.parse(raw) ?? null;
}

/**
 * Saklı `okc` sütunu (gün sonu tam): yazarkasanın cihaz belgeleri; cihazda iptal edilen belge karşılaştırmalardan düşer
 * (asilposDayOf). Yoksa ya da okunamıyorsa null
 */
function okcOf(raw: unknown): PosOkc | null {
  if (raw === null || raw === undefined) return null;
  return posDaySchema.shape.okc.parse(raw) ?? null;
}

/**
 * Günün Pavo – AsilPOS kart karşılaştırması (src/lib/asilpos/bank-pos.ts), yalnız yöneticinin gün görünümü okur: gelmediyse
 * ya da okunamıyorsa null (kart görünmez)
 */
export async function loadAsilposBankPos(date: string, db: DB = getDb(), branchId?: string): Promise<BankPos | null> {
  const sube = branchId ?? (await currentTillBranch());
  const [row] = await db
    .select({ bankPos: s.posDayReports.bankPos })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, sube)))
    .limit(1);
  if (!row?.bankPos) return null;
  const b = bankPosSchema.safeParse(row.bankPos);
  return b.success ? b.data : null;
}

/**
 * Günün AsilPOS ayrıntısı (Faz 2; src/lib/asilpos/gun-ayrinti.ts), yalnız yöneticinin gün görünümü okur: yazarkasadan
 * geçmeyen, ödeme iptalleri, iptal edilen kalemler, yazarkasa Z no, KDV dökümü, gönderim sırası ve düzeltme; kaç kez
 * gönderildiği sürüm geçmişinden (pos_day_revisions). Gün gelmediyse ya da Z okunamıyorsa null; eski AsilPOS'un gününde
 * bölümler boş. `dil`: ekranın dili (bölüm başlıkları, etiketler, tutar ve gün yazımı). `turkiyeCihazi`: false
 * iken yazarkasa satırları ve başlığı yok (`loadCihazsizGunAyrintisi`)
 */
export async function loadAsilposDayDetail(date: string, db: DB = getDb(), branchId?: string, dil: Dil = "tr", turkiyeCihazi = true): Promise<(AsilposDayDetail & { sends: number }) | null> {
  const sube = branchId ?? (await currentTillBranch());
  const where = and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, sube));
  const [[row], sends] = await Promise.all([
    db
      .select({
        z: s.posDayReports.z,
        offDevice: s.posDayReports.offDevice,
        refunds: s.posDayReports.refunds,
        iptal: s.posDayReports.iptal,
        revision: s.posDayReports.revision,
        correction: s.posDayReports.correction,
        cashMoves: s.posDayReports.cashMoves,
        companyCardExpenses: s.posDayReports.companyCardExpenses,
        okc: s.posDayReports.okc,
        collections: s.posDayReports.collections,
        shiftCounts: s.posDayReports.shiftCounts,
        discountLines: s.posDayReports.discountLines,
        iadeler: s.posDayReports.iadeler,
      })
      .from(s.posDayReports)
      .where(where)
      .limit(1),
    db.select({ n: count() }).from(s.posDayRevisions).where(and(eq(s.posDayRevisions.date, date), eq(s.posDayRevisions.branchId, sube))),
  ]);
  if (!row) return null;
  const z = posZSchema.safeParse(row.z);
  if (!z.success) return null;
  const sh = posDaySchema.shape;
  const detail = asilposDayDetail({
    z: z.data,
    offDevice: row.offDevice ? sh.offDevice.parse(row.offDevice) : undefined,
    refunds: row.refunds ? sh.refunds.parse(row.refunds) : undefined,
    iptal: row.iptal ? sh.iptal.parse(row.iptal) : undefined,
    revision: row.revision ?? undefined,
    correction: row.correction ? sh.correction.parse(row.correction) : undefined,
    cashMoves: row.cashMoves ? sh.cashMoves.parse(row.cashMoves) : undefined,
    // Şirket kartı (kasa hareketlerinden ayrı): saklı liste ve Aylık harcamalar'daki kayıtlar
    companyCard: await loadCardExpenseLines(db, date, sube, row.companyCardExpenses ? sh.companyCardExpenses.parse(row.companyCardExpenses) : undefined),
    okc: okcOf(row.okc) ?? undefined,
    ...(turkiyeCihazi ? {} : { turkiyeCihazi: false }),
    collections: row.collections ? sh.collections.parse(row.collections) : undefined,
    shiftCounts: row.shiftCounts ? sh.shiftCounts.parse(row.shiftCounts) : undefined,
    discountLines: row.discountLines ? sh.discountLines.parse(row.discountLines) : undefined,
    iadeler: iadelerOf(row.iadeler) ?? undefined,
  }, ortakBicim(dil).paraBicimi((await kayitParasi(sube)).birim), dil);
  return { ...detail, sends: Number(sends[0]?.n ?? 0) };
}

/** Türkiye'nin cihazı olmayan şubenin gün ayrıntısı: yazarkasa satırları ve başlığı yok (`turkiyeCihaziOf`; ekran `view.turkiyeCihazi` ile seçer) */
export const loadCihazsizGunAyrintisi = (date: string, sube: string, dil: Dil, db: DB = getDb()) => loadAsilposDayDetail(date, db, sube, dil, false);
