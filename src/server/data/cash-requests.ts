import "server-only";

import { and, asc, count, eq, inArray } from "drizzle-orm";

import { mobilParaAcik } from "@/lib/branch-features";
import { turkiyeCihaziOf } from "@/lib/branch-settings/groups";
import { ALL_BRANCHES, type BranchRow, type BranchScope, tillBranches } from "@/lib/branches";
import { businessDate, carryCheck, CHANGE_LABELS, computeCash, diffText, revisionChanges, type CashRevisionData, type FieldChange, changeLabels } from "@/lib/cash-report";
import {
  cashDaySubject,
  cashSubjectBranch,
  correctionBell,
  CorrectionPayload,
  deleteBell,
  DeletePayload,
  fieldValue,
  proposalChanges,
  proposalSummary,
  resultLines,
  type CashRequestKind,
  type CorrectionPayloadT,
  type ProposedFields,
} from "@/lib/cash-requests";
import type { ParaBicimi } from "@/lib/format";
import { odemeAlanlari, TUM_ODEME_ALANLARI } from "@/lib/kasa-alanlari";
import { unreceiptedCashOut } from "@/lib/asilpos/prefill";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { dayMonthTR, monthTitleTR } from "@/lib/reminders";
import { waitedText, type StaffRequestKind, type StaffRequestStatus } from "@/lib/staff-requests";
import { currentBranches, currentTillBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { mergedOf, type MergeBase } from "@/server/cash/requests";
import { closedDayCards, type ClosedDayCard } from "@/server/closed-days";
import { lateBellRows, lateCards, type LateCard } from "@/server/data/cash-late";
import { cashOutCards, type CashOutCard, type PhotoRemovalCard } from "@/server/data/cash-out-requests";
import { cashOutsOn } from "@/server/data/cash-outs";
import { nextReportAfter, otomatikCikisNotu, otomatikRaporu } from "@/server/data/cash-reports";
import { loadKasaAsilpos } from "@/server/data/asilpos-day";
import { getDb, schema as s } from "@/server/db";
import { istekKapsamda, satirGorunur } from "@/server/kapsam-kosulu";
import { kayitParasi } from "@/server/para";
import { silinenSubeIstekleri } from "@/server/staff-requests/branch";
import { ownRequests } from "@/server/staff-requests/core";
import { kurus } from "@/lib/money";
import { onayKasaEkMetin } from "@/lib/onaylar-kasa-ek-metin";
import { kutukParasi, subeParaBirimi } from "@/lib/para";

/*
 * Kasa isteklerinin okuyucuları (docs/KASA-RAPORU.md › Sonradan düzeltme ve silme isteği; docs/ONAYLAR.md). Personelin
 * okuyucuları sabit sütunla ve beyaz listeyle: kişinin kendi isteğinde kendi yazdığı rapor alanları, başkasınınkinde
 * yalnız tür, ad ve an (tests/personel-sizinti-kasa.test.ts). Yöneticinin kartları (loadCashRequestQueue) raporun
 * şimdiki hâliyle karşılaştırma, sonraki raporun açılışı, fişler ve ay bilgisini taşır; yalnız Onaylar'da.
 */

/** Personelin kasa sayfasındaki istek türleri (bu gün için bekleyenler) */
const DAY_KINDS = ["kasa-duzeltme", "kasa-silme"] as const;
/** İsteklerim kartındaki türler */
export const MY_CASH_KINDS: readonly CashRequestKind[] = ["kasa-duzeltme", "kasa-silme", "kasa-gec", "kasa-cikan", "foto-kaldir", "kapali-gun"];

/** Personelin kendi bekleyen düzeltme önerisi: kendi yazdığı alanlar ve özeti */
export interface OwnCorrection {
  id: number;
  kind: "kasa-duzeltme";
  version: number;
  createdAt: string;
  message: string | null;
  gate: "kilitli" | "gec";
  baseRevision: number;
  proposed: ProposedFields;
  lines: string[];
  result: string | null;
  carry: string | null;
}

export interface OwnDelete {
  id: number;
  kind: "kasa-silme";
  version: number;
  createdAt: string;
  message: string | null;
}

/** Başkasının bekleyen isteği: yalnız türü, adı ve anı (sayıları gitmez) */
export interface OtherPending {
  kind: StaffRequestKind;
  requestedByName: string;
  createdAt: string;
}

/**
 * Bu günün raporu için bekleyen düzeltme ve silme istekleri (personelin kasa sayfası): kişinin kendi istekleri tam
 * (kendi yazdığı alanlar), başkalarınınki yalnız tür, ad ve an.
 */
export async function pendingCashForDay(day: string, me: { id: number }, dil: Dil = "tr"): Promise<{ own: (OwnCorrection | OwnDelete)[]; others: OtherPending[] }> {
  // Kasanın şubesinin günü (seçili fiziksel şube, "Tümü"de Tuzla): başka şubenin aynı gündeki istekleri bu formda yok
  const branchId = await currentTillBranch();
  const rows = await getDb()
    .select({
      id: s.staffRequests.id,
      kind: s.staffRequests.kind,
      version: s.staffRequests.version,
      createdAt: s.staffRequests.createdAt,
      message: s.staffRequests.message,
      payload: s.staffRequests.payload,
      requestedBy: s.staffRequests.requestedBy,
      requestedByName: s.staffRequests.requestedByName,
    })
    .from(s.staffRequests)
    .where(and(eq(s.staffRequests.status, "pending"), eq(s.staffRequests.subject, cashDaySubject(day, branchId)), inArray(s.staffRequests.kind, [...DAY_KINDS])))
    .orderBy(asc(s.staffRequests.createdAt));
  const mine = (r: (typeof rows)[number]) => r.requestedBy === me.id;
  const notMine = (r: (typeof rows)[number]) => r.requestedBy !== me.id;
  // Rapor öneriden sonra değiştiyse "Öneriyi düzenle" önerinin değiştirdiği alanları raporun şimdiki hâline uygular:
  // arada yöneticinin yaptığı düzeltme formda geri alınmış görünmez (onaydaki birleştirmenin aynısı)
  const report = rows.some((r) => mine(r) && r.kind === "kasa-duzeltme") ? (await getDb().select(MERGE_COLUMNS).from(s.cashReports).where(and(eq(s.cashReports.date, day), eq(s.cashReports.branchId, branchId))).limit(1))[0] : undefined;
  // Önerinin satırları kasanın şubesinin para biriminde
  const kayit = rows.some(mine) ? await kayitParasi(branchId) : null;
  // Satırlar ekranın dilinde; öneriyi rapora uygulayan hesap paranın yazımına bakmaz
  const para = kayit && ortakBicim(dil).paraBicimi(kayit.birim);
  const own = rows.filter(mine).flatMap((r): (OwnCorrection | OwnDelete)[] => {
    const common = { id: r.id, version: r.version, createdAt: r.createdAt.toISOString(), message: r.message };
    if (r.kind === "kasa-silme") return [{ ...common, kind: "kasa-silme" }];
    const p = CorrectionPayload.safeParse(r.payload);
    if (!p.success || !para) return [];
    const summary = proposalSummary(p.data.base, p.data.proposed, para, dil);
    return [{ ...common, kind: "kasa-duzeltme", gate: p.data.gate, baseRevision: p.data.baseRevision, proposed: proposedNow(report, p.data, para), lines: summary.lines, result: summary.result, carry: summary.carry }];
  });
  return {
    own,
    others: rows.filter(notMine).map((r) => ({ kind: r.kind, requestedByName: r.requestedByName, createdAt: r.createdAt.toISOString() })),
  };
}

/** Raporun birleştirmeye giden sütunları (sabit liste; personelin kendi gününün raporu) */
const MERGE_COLUMNS = {
  date: s.cashReports.date,
  zNo: s.cashReports.zNo,
  receipts: s.cashReports.receipts,
  zTotal: s.cashReports.zTotal,
  cash: s.cashReports.cash,
  card: s.cashReports.card,
  mealCard: s.cashReports.mealCard,
  online: s.cashReports.online,
  other: s.cashReports.other,
  // Mobil para (Kenya; Diğer'in içindeki pay): önerilmediyse raporun şimdiki değeri
  mobileMoney: s.cashReports.mobileMoney,
  openingCash: s.cashReports.openingCash,
  cashIn: s.cashReports.cashIn,
  cashOut: s.cashReports.cashOut,
  cashOutNote: s.cashReports.cashOutNote,
  countedCash: s.cashReports.countedCash,
  handedOver: s.cashReports.handedOver,
  bankPos: s.cashReports.bankPos,
  offRevenue: s.cashReports.offRevenue,
  discounts: s.cashReports.discounts,
  note: s.cashReports.note,
  // Yazarkasa alanları (formun; sunucu sütunları, kümülatif ve yazarkasa dışı tahsilat personele gitmez)
  okcZNo: s.cashReports.okcZNo,
  okcReceipts: s.cashReports.okcReceipts,
  okcTotal: s.cashReports.okcTotal,
  okcVatTotal: s.cashReports.okcVatTotal,
  okcVat: s.cashReports.okcVat,
  okcCash: s.cashReports.okcCash,
  okcCard: s.cashReports.okcCard,
  okcMealCard: s.cashReports.okcMealCard,
  okcOther: s.cashReports.okcOther,
  cashDiff: s.cashReports.cashDiff,
  countedBy: s.cashReports.countedBy,
  countedByName: s.cashReports.countedByName,
  submittedBy: s.cashReports.submittedBy,
  submittedByName: s.cashReports.submittedByName,
  revision: s.cashReports.revision,
} as const;

/** Önerinin formdaki hâli: rapor öneriden sonra değiştiyse önerinin değiştirdiği alanlar raporun şimdiki hâlinde */
function proposedNow(report: MergeBase | undefined, p: CorrectionPayloadT, para: ParaBicimi): ProposedFields {
  if (!report || report.revision === p.baseRevision) return p.proposed;
  const { merged } = mergedOf(report, p, para);
  const { date: _date, ...fields } = merged.fields;
  void _date;
  return { ...fields, discounts: fields.discounts ?? null, countedBy: merged.countedBy ?? p.proposed.countedBy, countedByName: merged.countedByName ?? p.proposed.countedByName };
}

/** Yöneticinin formundaki bant: bu gün için bekleyen kasa istekleri (kimlik Onaylar'daki karta götürür) */
export async function pendingCashForDayAdmin(day: string): Promise<{ id: number; kind: "kasa-duzeltme" | "kasa-silme" | "kasa-gec"; requestedByName: string; createdAt: string }[]> {
  // Formun kasası: seçili fiziksel şube ("Tümü"de Tuzla)
  const subject = cashDaySubject(day, await currentTillBranch());
  const rows = await getDb()
    .select({ id: s.staffRequests.id, kind: s.staffRequests.kind, requestedByName: s.staffRequests.requestedByName, createdAt: s.staffRequests.createdAt })
    .from(s.staffRequests)
    .where(and(eq(s.staffRequests.status, "pending"), eq(s.staffRequests.subject, subject), inArray(s.staffRequests.kind, ["kasa-duzeltme", "kasa-silme", "kasa-gec"])))
    .orderBy(asc(s.staffRequests.createdAt));
  return rows.map((r) => ({ id: r.id, kind: r.kind as "kasa-duzeltme" | "kasa-silme" | "kasa-gec", requestedByName: r.requestedByName, createdAt: r.createdAt.toISOString() }));
}

/** İsteklerim (personelin kasa sayfası, son 7 gün): başlık, durum, yöneticinin notu; yük yok */
export interface MyCashRequest {
  id: number;
  kind: CashRequestKind;
  title: string;
  day: string | null;
  status: StaffRequestStatus;
  reviewNote: string | null;
  reviewedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function myCashRequests(userId: number): Promise<MyCashRequest[]> {
  const rows = await ownRequests(getDb(), userId, MY_CASH_KINDS, 7);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as CashRequestKind,
    title: r.title,
    day: r.day,
    status: r.status,
    reviewNote: r.reviewNote,
    reviewedByName: r.reviewedByName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/**
 * Onaylanan düzeltme önerilerinin önerenleri, rapora ve sürüme göre ("Değişiklikler" geçmişi, ertesi gün zili): onayın
 * ürettiği sürüm isteğin sonucunda (result.revision)
 */
export async function proposedByForReports(reportIds: readonly number[]): Promise<Map<number, Map<number, string>>> {
  const out = new Map<number, Map<number, string>>();
  if (!reportIds.length) return out;
  const rows = await getDb()
    .select({ resultId: s.staffRequests.resultId, result: s.staffRequests.result, requestedByName: s.staffRequests.requestedByName })
    .from(s.staffRequests)
    .where(and(eq(s.staffRequests.kind, "kasa-duzeltme"), eq(s.staffRequests.status, "approved"), inArray(s.staffRequests.resultId, [...reportIds])));
  for (const r of rows) {
    const revision = Number((r.result as { revision?: unknown } | null)?.revision);
    if (r.resultId === null || !Number.isInteger(revision)) continue;
    const m = out.get(r.resultId) ?? new Map<number, string>();
    m.set(revision, r.requestedByName);
    out.set(r.resultId, m);
  }
  return out;
}

// ---------------------------------------------------------------- Yöneticinin kartları (Onaylar › Kasa)

interface CardBase {
  id: number;
  version: number;
  date: string;
  /**
   * İsteğin kasası (birden çok şube açıkken; tek şubede null): kart başlığında adı, rapora bağlantıda `?sube=`. Onay
   * yöneticinin seçimine değil buna (isteğin raporuna) yazar
   */
  branch?: { id: string; name: string } | null;
  /** İsteğin şubesinin para birimi (loadCashRequestQueue doldurur); kütükte olmayan şubede null: sayfanınki */
  birim?: string | null;
  requestedByName: string;
  createdAt: string;
  /** "2 gündür" */
  waited: string;
  message: string | null;
}

/** Üç sütun (istekten sonra rapor değiştiyse): öneri anı / şimdi / onaydan sonra */
export interface ThreeColRow {
  label: string;
  atProposal: string;
  now: string;
  after: string;
}

export interface CorrectionCard extends CardBase {
  kind: "kasa-duzeltme";
  /** Raporun şimdiki sürümü (onay bununla gider) */
  reportRevision: number;
  gate: "kilitli" | "gec";
  /** Raporun şimdiki hâlinden onaydan sonraki hâline */
  changes: FieldChange[];
  threeCols: ThreeColRow[] | null;
  result: string | null;
  carry: string | null;
  /** Sonraki raporun açılışı bu devirle tutacak mı */
  next: { date: string; opening: number; holds: boolean } | null;
  /**
   * "Gün içinde çıkan" değişiyorsa: fişlerin sayısı ve toplamı, fişsiz kalan; AsilPOS gününde farkın AsilPOS'taki teslim
   * kadarı fişsiz sayılmaz (`asilposHanded`, E-35)
   */
  receipts: { count: number; total: number; unreceipted: number | null; asilposHanded?: number | null } | null;
  /** Raporun ayı geçti */
  monthPassed: string | null;
}

export interface DeleteCard extends CardBase {
  kind: "kasa-silme";
  reportRevision: number;
  summary: string;
  next: string | null;
}

export type CashRequestCard = CorrectionCard | DeleteCard | LateCard | CashOutCard | PhotoRemovalCard | ClosedDayCard;

/**
 * "Düzeltip onayla" formunun şubeye bağlı alanları (Kasa sayfasınınkiyle aynı kural): mobil para ve ülkenin ödeme alanları.
 * yurt dışında ayrıca yazarkasa ve fiş fotoğrafı yok. Türkiye'nin formunda anahtar yok
 */
export function formAlanlari(b: BranchRow | undefined): Pick<LateCard, "mobilPara" | "odemeler" | "turkiyeCihazi"> {
  if (!b) return {};
  const odemeler = odemeAlanlari(b);
  return { ...(mobilParaAcik(b) ? { mobilPara: true } : {}), ...(odemeler === TUM_ODEME_ALANLARI ? {} : { odemeler }), ...(turkiyeCihaziOf(b.country) ? {} : { turkiyeCihazi: false }) };
}

/**
 * Bekleyen kasa isteklerinin kartları (düzeltme, silme, geç rapor, kasadan çıkan, fotoğraf kaldırma), en eski gün önce
 * (yönetici ve müdür). `allCategories` false (müdür; docs/ROLLER.md): kasadan çıkan kartı yöneticinin kategorisinin adını
 * ve öteki şubenin, yöneticinin kategorisinin kayıtlarını taşımaz (`cashOutCards`)
 */
export async function loadCashRequestQueue(now = new Date(), scope: BranchScope = ALL_BRANCHES, strict = false, allCategories = true, dil: Dil = "tr"): Promise<CashRequestCard[]> {
  const [day, gec, outs, closed, branches, gizli] = await Promise.all([dayRequestCards(now, dil), lateCards(now, dil), cashOutCards(now, allCategories, dil), closedDayCards(dil), listBranches(), silinenSubeIstekleri(getDb())]);
  // Birden çok kasa açıkken kasa günü kartları şubesini adıyla söyler; kasadan çıkan ve fotoğraf kaldırma kartları da
  // (önceden şubesizdi, "Günü aç" yöneticinin seçili kasasını açıyordu; denetim 21 Kasım #29)
  const many = tillBranches(branches).length > 1;
  // Para birimi isteğin şubesinin (kasa bileşenleri `birim`); kütükte olmayan şubede null: Onaylar sayfasınınki
  const named = <T extends { branchId: string | null }>(c: T): T & { branch: { id: string; name: string } | null; birim: string | null } => {
    const b = branches.find((x) => x.id === c.branchId);
    return { ...c, branch: many && b ? { id: b.id, name: b.name } : null, birim: b ? subeParaBirimi(b) : null };
  };
  // Geç raporun "Düzeltip onayla" formu şubesinin alanlarıyla
  const late = gec.map((c) => ({ ...c, ...formAlanlari(branches.find((b) => b.id === c.branchId)) }));
  // Tek şube seçiliyken yalnız o şubenin kartları (şube kapsamı C P1-1); "Tümü"de hepsi, şube adıyla. Silinenler'deki
  // şubenin istekleri hiçbir kapsamda yok (silinenSubeIstekleri; geri alınınca döner)
  return [...day.map(named), ...late.map(named), ...outs.map(named), ...closed.map(named)]
    // `strict` (müdür, docs/ROLLER.md): şubesi bilinmeyen kart da düşer, yalnız kapsamın şubesininkiler
    .filter((c) => !gizli.has(c.id) && istekKapsamda(c.branchId, scope) && (!strict || c.branchId === scope))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

/** Kayıtlı raporun düzeltme ve silme isteklerinin kartları; tutarlar raporun şubesinin para biriminde */
async function dayRequestCards(now: Date, dil: Dil): Promise<((CorrectionCard | DeleteCard) & { branchId: string })[]> {
  const db = getDb();
  const m = onayKasaEkMetin(dil);
  const branches = await currentBranches();
  const rows = await db
    .select({
      id: s.staffRequests.id,
      kind: s.staffRequests.kind,
      version: s.staffRequests.version,
      day: s.staffRequests.day,
      payload: s.staffRequests.payload,
      message: s.staffRequests.message,
      requestedByName: s.staffRequests.requestedByName,
      createdAt: s.staffRequests.createdAt,
    })
    .from(s.staffRequests)
    .where(and(eq(s.staffRequests.status, "pending"), inArray(s.staffRequests.kind, [...DAY_KINDS])))
    .orderBy(asc(s.staffRequests.day), asc(s.staffRequests.createdAt));
  if (!rows.length) return [];
  // İsteğin raporu yükteki kimlikle: günle eşlenseydi "Tümü"de aynı günün öteki şubesinin raporu gösterilirdi
  const reportIdOf = (payload: unknown): number | null => {
    const p = CorrectionPayload.safeParse(payload);
    if (p.success) return p.data.reportId;
    const d = DeletePayload.safeParse(payload);
    return d.success ? d.data.reportId : null;
  };
  const ids = [...new Set(rows.flatMap((r) => reportIdOf(r.payload) ?? []))];
  const reports = ids.length ? await db.select({ rapor: s.cashReports, not: otomatikCikisNotu }).from(s.cashReports).leftJoin(s.asilposDayEnds, otomatikRaporu).where(inArray(s.cashReports.id, ids)) : [];
  const byId = new Map(reports.map((r) => [r.rapor.id, r.rapor]));
  const otomatikNot = new Map(reports.map((r) => [r.rapor.id, r.not]));
  const thisMonth = businessDate(now).slice(0, 7);
  const cards: ((CorrectionCard | DeleteCard) & { branchId: string })[] = [];
  for (const r of rows) {
    const id = reportIdOf(r.payload);
    const report = id !== null ? byId.get(id) : undefined;
    // Şubelerle sınırlı yöneticide öbür şubenin raporunun kartı kurulmaz (docs/ROLLER.md)
    if (!report || !r.day || report.date !== r.day || !satirGorunur(report.branchId)) continue;
    const para = ortakBicim(dil).paraBicimi(kutukParasi(branches, report.branchId).birim);
    const base: CardBase & { branchId: string } = {
      branchId: report.branchId,
      id: r.id,
      version: r.version,
      date: r.day,
      requestedByName: r.requestedByName,
      createdAt: r.createdAt.toISOString(),
      waited: waitedText(r.createdAt, now, dil),
      message: r.message,
    };
    const nextReport = await nextReportAfter(r.day, report.branchId);
    if (r.kind === "kasa-silme") {
      if (!DeletePayload.safeParse(r.payload).success) continue;
      const [{ n }] = await db.select({ n: count() }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.reportId, report.id));
      const summary = [
        `Z ${para.money(report.zTotal)}`,
        m.sayilan(para.money(report.countedCash)),
        diffText(report.cashDiff, para, dil),
        m.sayan(report.countedByName ?? report.submittedByName),
        n ? m.fotograf(n) : null,
      ]
        .filter(Boolean)
        .join(" · ");
      cards.push({
        ...base,
        kind: "kasa-silme",
        reportRevision: report.revision,
        summary,
        next: nextReport ? m.acilisDayaniyor(dayMonthTR(nextReport.date, dil)) : null,
      });
      continue;
    }
    const parsed = CorrectionPayload.safeParse(r.payload);
    if (!parsed.success) continue;
    const p = parsed.data;
    const { current, merged, changes } = mergedOf(report, p, para, dil);
    const after: CashRevisionData = { ...merged.fields, discounts: merged.fields.discounts ?? null, cashDiff: computeCash(merged.fields).cashDiff, countedByName: merged.countedByName };
    const lines = resultLines(current.data, after, para, dil);
    const threeCols =
      report.revision !== p.baseRevision
        ? threeColumns(p.base, current.data, after, [
            ...proposalChanges(p.base, p.proposed, para, dil).map((c) => c.key),
            // Öneriden sonra değişen alanlar da (yöneticinin arada yaptığı düzeltme: onayda korunur)
            ...revisionChanges(p.base, current.data, para, dil).map((c) => c.key),
            ...changes.map((c) => c.key),
          ], para, dil, otomatikNot.get(report.id) ?? null)
        : null;
    let receipts: CorrectionCard["receipts"] = null;
    if (changes.some((c) => c.key === "cashOut")) {
      const [outs, asilpos] = await Promise.all([cashOutsOn(r.day, report.branchId), loadKasaAsilpos(r.day, undefined, report.branchId)]);
      // Fişsiz çıkışın tek hesabı (raporun Kontrol listesi, ay listesi, e-posta ve zil de bununla)
      const u = unreceiptedCashOut(after.cashOut, outs, asilpos.day?.till ?? null, r.day);
      receipts = { count: outs.length, total: u.total, unreceipted: u.unreceipted || null, asilposHanded: u.asilposHanded };
    }
    const carryAfter = kurus(after.countedCash - after.handedOver);
    cards.push({
      ...base,
      kind: "kasa-duzeltme",
      reportRevision: report.revision,
      gate: p.gate,
      changes,
      threeCols,
      result: lines.result,
      carry: lines.carry,
      next: nextReport ? { date: nextReport.date, opening: nextReport.openingCash, holds: carryCheck(nextReport.date, nextReport.openingCash, { date: r.day, amount: carryAfter }) === null } : null,
      receipts,
      monthPassed: r.day.slice(0, 7) < thisMonth ? m.ayGecti(monthTitleTR(r.day.slice(0, 7), dil).split(" ")[0]) : null,
    });
  }
  return cards;
}

/** Üç sütunun satırları: öneri anı, şimdi ve onaydan sonra (yalnız herhangi birinde değişen alanlar, form sırasıyla) */
function threeColumns(atProposal: CashRevisionData, now: CashRevisionData, after: CashRevisionData, keys: readonly FieldChange["key"][], para: ParaBicimi, dil: Dil, otomatikNot: string | null): ThreeColRow[] {
  const wanted = new Set(keys);
  return (Object.keys(CHANGE_LABELS) as FieldChange["key"][])
    .filter((k) => wanted.has(k))
    .map((k) => ({ label: changeLabels(dil)[k], atProposal: fieldValue(k, atProposal, para, dil, otomatikNot), now: fieldValue(k, now, para, dil, otomatikNot), after: fieldValue(k, after, para, dil, otomatikNot) }));
}

// ---------------------------------------------------------------- Zil (yönetici)

/**
 * Yöneticinin zilinde bekleyen kasa istekleri (düzeltme, silme, geç rapor): istek başına satır (başlık ve gövde yükten).
 * `scope`: tek şube seçiliyken yalnız o şubenin kasasının istekleri (şube kapsamı C P1-1; konudaki ya da yükteki şube).
 * Tutarlar isteğin şubesinin para biriminde ("Tümü"de de satır satır; P8)
 */
export async function pendingCashBellRows(scope: BranchScope = ALL_BRANCHES, dil: Dil = "tr"): Promise<{ id: number; bumpedAt: Date; createdAt: Date; title: string; body: string; branchId: string }[]> {
  const [day, late, gizli] = await Promise.all([dayBellRows(dil), lateBellRows(dil), silinenSubeIstekleri(getDb())]);
  return [...day, ...late].filter((r) => !gizli.has(r.id) && istekKapsamda(r.branchId, scope)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

async function dayBellRows(dil: Dil): Promise<{ id: number; bumpedAt: Date; createdAt: Date; title: string; body: string; branchId: string }[]> {
  const branches = await currentBranches();
  const rows = await getDb()
    .select({
      id: s.staffRequests.id,
      kind: s.staffRequests.kind,
      day: s.staffRequests.day,
      subject: s.staffRequests.subject,
      payload: s.staffRequests.payload,
      message: s.staffRequests.message,
      requestedByName: s.staffRequests.requestedByName,
      bumpedAt: s.staffRequests.bumpedAt,
      createdAt: s.staffRequests.createdAt,
    })
    .from(s.staffRequests)
    .where(and(eq(s.staffRequests.status, "pending"), inArray(s.staffRequests.kind, [...DAY_KINDS])))
    .orderBy(asc(s.staffRequests.createdAt));
  return rows.flatMap((r) => {
    if (!r.day) return [];
    const branchId = cashSubjectBranch(r.subject);
    const para = paraDilde(kutukParasi(branches, branchId), dil);
    if (r.kind === "kasa-silme") return [{ id: r.id, bumpedAt: r.bumpedAt, createdAt: r.createdAt, branchId, ...deleteBell({ date: r.day, by: r.requestedByName, reason: r.message }, dil) }];
    const p = CorrectionPayload.safeParse(r.payload);
    if (!p.success) return [];
    const changes = proposalChanges(p.data.base, p.data.proposed, para, dil);
    const after = computeCash({ ...p.data.proposed }).cashDiff;
    return [{ id: r.id, bumpedAt: r.bumpedAt, createdAt: r.createdAt, branchId, ...correctionBell({ date: r.day, by: r.requestedByName, changes, before: computeCash(p.data.base).cashDiff, after }, para, dil) }];
  });
}
