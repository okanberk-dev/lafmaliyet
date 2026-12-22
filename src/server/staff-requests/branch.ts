import "server-only";

import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope, DEFAULT_BRANCH_ID } from "@/lib/branches";
import { cashSubjectBranch } from "@/lib/cash-requests";
import { closedRequestBranch } from "@/lib/closed-days";
import { RETIRED_REQUEST_KINDS, type StaffRequestKind } from "@/lib/staff-requests";
import { KAPSAM_METINLERI, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { karaokeBranchId } from "@/server/branches";
import { schema as s, type DB } from "@/server/db";
import { istekKapsamda, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { UserError } from "@/server/user-error";

/*
 * Bekleyen personel isteğinin şubesi (docs/SUBE.md › Onaylar; şube kapsamı C P1-1). İsteklerin şube sütunu yok: şube
 * türüne göre konudan, yükten ya da isteğin kaydından okunur. Onaylar, yöneticinin zili ve sabah e-postası tek şube
 * seçiliyken (ya da alıcı tek şubeye bağlıyken) yalnız o şubenin isteklerini gösterir (`requestInScope`):
 * - kasa düzeltmesi ve silmesi: konudaki şube (`gun:<gün>:<şube>`; şubesiz eski konu Tuzla);
 * - geç rapor, geç zayi / ikram, kasadan çıkan: yükteki şube (isteği açanın); yoksa kasadan çıkan satırın şubesi, o da
 *   yoksa Tuzla (onay da oraya yazar);
 * - kapalı gün: yük ya da konu (`closedRequestBranch`);
 * - fotoğraf kaldırma: fotoğrafın raporunun şubesi; zayi silme: silinecek kaydın şubesi (kayıt gitmişse bilinmez);
 * - karaoke sayacı: karaokenin şubesi (şube özelliği; karaoke hiçbir şubede açık değilse bilinmez); mal taslağı: işletme
 *   geneli (null).
 * Şubesi Silinenler'de olan bekleyen istek hiçbir kuyrukta görünmez ve karara bağlanmaz (`silinenSubeIstekleri`,
 * `silinenSubeKarari`); şube geri alınınca yeniden görünür.
 */

type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface RequestBranchRow {
  id: number;
  kind: string;
  subject: string;
  payload: unknown;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const pos = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
const field = (payload: unknown, key: string): unknown => (payload && typeof payload === "object" ? (payload as Record<string, unknown>)[key] : undefined);

/** İsteklerin şubeleri (kimlik → şube; bilinmiyorsa null). Fotoğraf, zayi ve kasadan çıkan satırları tek sorguyla okunur */
export async function requestBranches(db: Reader, rows: readonly RequestBranchRow[]): Promise<Map<number, string | null>> {
  const reportIds = new Set<number>();
  const wasteIds = new Set<number>();
  const outIds = new Set<number>();
  for (const r of rows) {
    if (r.kind === "foto-kaldir") {
      const id = pos(field(r.payload, "reportId"));
      if (id) reportIds.add(id);
    } else if (r.kind === "zayi-sil") {
      const id = pos(field(r.payload, "entryId"));
      if (id) wasteIds.add(id);
    } else if (r.kind === "kasa-cikan" && !str(field(r.payload, "branchId"))) {
      const id = pos(field(r.payload, "cashOutId"));
      if (id) outIds.add(id);
    }
  }
  const [reports, wastes, outs, karaoke] = await Promise.all([
    reportIds.size ? db.select({ id: s.cashReports.id, b: s.cashReports.branchId }).from(s.cashReports).where(inArray(s.cashReports.id, [...reportIds])) : [],
    wasteIds.size ? db.select({ id: s.wasteEntries.id, b: s.wasteEntries.branchId }).from(s.wasteEntries).where(inArray(s.wasteEntries.id, [...wasteIds])) : [],
    outIds.size ? db.select({ id: s.cashOuts.id, b: s.cashOuts.branchId }).from(s.cashOuts).where(inArray(s.cashOuts.id, [...outIds])) : [],
    rows.some((r) => r.kind === "karaoke-sil") ? karaokeBranchId(db) : null,
  ]);
  const reportOf = new Map(reports.map((x) => [x.id, x.b]));
  const wasteOf = new Map(wastes.map((x) => [x.id, x.b]));
  const outOf = new Map(outs.map((x) => [x.id, x.b]));
  const out = new Map<number, string | null>();
  for (const r of rows) out.set(r.id, branchOf(r, { reportOf, wasteOf, outOf, karaoke }));
  return out;
}

function branchOf(
  r: RequestBranchRow,
  m: { reportOf: Map<number, string>; wasteOf: Map<number, string>; outOf: Map<number, string>; karaoke: string | null },
): string | null {
  switch (r.kind) {
    case "kasa-duzeltme":
    case "kasa-silme":
      return cashSubjectBranch(r.subject);
    case "kasa-gec":
    case "zayi-gec":
      return str(field(r.payload, "branchId")) ?? DEFAULT_BRANCH_ID;
    case "kasa-cikan": {
      const own = str(field(r.payload, "branchId"));
      if (own) return own;
      const id = pos(field(r.payload, "cashOutId"));
      return (id ? m.outOf.get(id) : undefined) ?? DEFAULT_BRANCH_ID;
    }
    case "kapali-gun":
      return closedRequestBranch(r);
    case "foto-kaldir": {
      const id = pos(field(r.payload, "reportId"));
      return (id ? m.reportOf.get(id) : undefined) ?? null;
    }
    case "zayi-sil": {
      const id = pos(field(r.payload, "entryId"));
      return (id ? m.wasteOf.get(id) : undefined) ?? null;
    }
    case "karaoke-sil":
      return m.karaoke;
    default:
      return null;
  }
}

/**
 * Şubenin süresi dolmamış, kendi tutarını taşıyan bekleyen istekleri (geç kasa raporu, kasadan çıkan ekleme) için SQL
 * koşulu: tutar istendiği para biriminde, onayda yazılır (src/server/actions/branches.ts paraKaydiVar). Şube, `branchOf`
 * ile aynı kuralla yükten okunur; yükte yoksa varsayılan şubenindir
 */
export function bekleyenTutarliIstek(branchId: string, now: Date = new Date()): SQL {
  const r = s.staffRequests;
  return and(
    eq(r.status, "pending"),
    or(isNull(r.expiresAt), gt(r.expiresAt, now)),
    or(eq(r.kind, "kasa-gec"), and(eq(r.kind, "kasa-cikan"), sql`${r.payload}->>'op' = 'ekle'`)),
    sql`coalesce(nullif(${r.payload}->>'branchId', ''), ${DEFAULT_BRANCH_ID}) = ${branchId}`,
  )!;
}

/**
 * Seçili şubenin dışında bekleyen istek sayısı (Onaylar tek şube seçiliyken "Öbür şubelerde N istek daha"): onay bekleyen
 * iş seçici yüzünden gözden kaçmasın. "Tümü"de 0; Silinenler'deki şubenin istekleri sayılmaz (onlar "Tümü"de de yok)
 */
export async function pendingOutOfScope(db: Reader, scope: BranchScope, now: Date = new Date()): Promise<number> {
  // yönetici-kapsamı: sube genel "Tümü" süzülmez; kapsamlı yöneticinin kümesi istekKapsamda ile süzülür
  if (scope === ALL_BRANCHES && !kapsamliKisiOf()) return 0;
  const r = s.staffRequests;
  const rows = await db
    .select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload })
    .from(r)
    .where(and(eq(r.status, "pending"), or(isNull(r.expiresAt), gt(r.expiresAt, now)), notInArray(r.kind, [...RETIRED_REQUEST_KINDS])));
  if (!rows.length) return 0;
  const [branchOf, gizli] = await Promise.all([requestBranches(db, rows), silinenSubeIstekleri(db)]);
  // Şubelerle sınırlı yönetici: yalnız kendi öbür şubelerindekiler sayılır (kümenin dışındaki istek sayıyla da söylenmez)
  return rows.filter((x) => !gizli.has(x.id) && !istekKapsamda(branchOf.get(x.id) ?? null, scope) && istekKapsamda(branchOf.get(x.id) ?? null, ALL_BRANCHES)).length;
}

/**
 * Türüne göre bekleyen istekler ve en eskisinin anı, seçili kapsamda (şube ayrımı, 27 Kasım 2026; Bugün'ün Onaylar
 * satırı): "Tümü"de `countPendingByKind`'ın aynısı (Silinenler'deki şubenin istekleri hariç); tek şube seçiliyken yalnız o şubenin ve şubesi bilinmeyen istekler
 * (`requestInScope`). Önceden Bugün'ün satırı Marina seçiliyken Tuzla'nın kasa isteklerini de sayıyordu, Onaylar ise
 * yalnız Marina'nınkini gösteriyordu. `strict` (müdür): şubesi bilinmeyen istek de sayılmaz (kartı da müdüre çizilmez)
 */
export async function pendingByKindInScope(db: Reader, scope: BranchScope, now: Date = new Date(), strict = false): Promise<{ kind: StaffRequestKind; count: number; oldestAt: Date }[]> {
  const r = s.staffRequests;
  const rows = await db
    .select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload, createdAt: r.createdAt })
    .from(r)
    .where(and(eq(r.status, "pending"), or(isNull(r.expiresAt), gt(r.expiresAt, now)), notInArray(r.kind, [...RETIRED_REQUEST_KINDS])));
  if (!rows.length) return [];
  // yönetici-kapsamı: sube genel "Tümü" süzülmez; kapsamlı yöneticinin kümesi istekKapsamda ile süzülür
  const [branchOf, gizli] = await Promise.all([scope === ALL_BRANCHES && !kapsamliKisiOf() ? null : requestBranches(db, rows), silinenSubeIstekleri(db)]);
  const byKind = new Map<StaffRequestKind, { kind: StaffRequestKind; count: number; oldestAt: Date }>();
  for (const x of rows) {
    if (gizli.has(x.id)) continue;
    if (branchOf && !istekKapsamda(branchOf.get(x.id) ?? null, scope)) continue;
    if (strict && branchOf?.get(x.id) !== scope) continue;
    const g = byKind.get(x.kind);
    if (!g) byKind.set(x.kind, { kind: x.kind, count: 1, oldestAt: x.createdAt });
    else {
      g.count++;
      if (x.createdAt < g.oldestAt) g.oldestAt = x.createdAt;
    }
  }
  return [...byKind.values()];
}

/**
 * Kimliği bilinen isteklerden seçili kapsamdakiler (sabah e-postasının "Onay bekleyenler"i, şubeye bağlı alıcı): konu ve
 * yük yalnız şube için okunur; çağıranın satırları (başlık, ad) olduğu gibi döner
 */
export async function requestsInScope<T extends { id: number }>(db: Reader, rows: T[], scope: BranchScope): Promise<T[]> {
  // yönetici-kapsamı: sube genel "Tümü" süzülmez; kapsamlı yöneticinin kümesi istekKapsamda ile süzülür
  if ((scope === ALL_BRANCHES && !kapsamliKisiOf()) || !rows.length) return rows;
  const branchOf = await isteklerinSubeleri(db, rows);
  return rows.filter((x) => istekKapsamda(branchOf.get(x.id) ?? null, scope));
}

/** Yalnız kimliği bilinen isteklerin şubeleri (`requestBranches`; konu ve yük burada okunur) */
export async function isteklerinSubeleri(db: Reader, rows: readonly { id: number }[]): Promise<Map<number, string | null>> {
  if (!rows.length) return new Map();
  const r = s.staffRequests;
  const full = await db
    .select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload })
    .from(r)
    .where(inArray(r.id, rows.map((x) => x.id)));
  return requestBranches(db, full);
}

/** Müdürün öteki şubenin isteğine karar vermeye çalışması */
export const OTHER_BRANCH_REVIEW = "Bu istek başka bir şubenin; yalnız kendi şubenizin isteklerini karara bağlayabilirsiniz";

/**
 * Karar eyleminin başında (docs/ROLLER.md): yönetici her isteği, müdür yalnız KENDİ şubesinin isteğini karara bağlar.
 * İsteğin şubesi `requestBranches`'tan; şubesi bilinmeyen istek müdüre kapalı (varsayılan kapalı). Öteki roller hiç
 * (eylem zaten requireCan("onay") ister). İstek arada değişirse çekirdeğin sürüm denetimi (lockForReview) reddeder.
 * Şubelerle sınırlı yönetici yalnız kendi şubelerinin isteğini (docs/ROLLER.md › Şubelerle sınırlı yönetici); şubesi bilinmeyen
 * istek ona yalnız bütün Türk lirası şubeleri onunsa açık. Kapsam kişide, kişi taşımıyorsa isteğin tutucusunda.
 * Engel yoksa null, varsa kullanıcıya gösterilecek metin.
 */
export async function reviewBranchRefusal(
  db: Reader,
  me: { role: string; branchId?: string | null; subeKapsami?: readonly string[] | null; anaIsletme?: boolean },
  id: number,
): Promise<string | null> {
  // yönetici-kapsamı: sube kişinin kapsamı
  const kapsam = me.role === "admin" ? kapsamliKisiOf(me) : null;
  // yönetici-kapsamı: sube sınırlı yönetici aşağıda isteğin şubesiyle
  if (me.role === "admin" && !kapsam) return null;
  // yönetici-kapsamı: muaf müdürün kuralı
  if (!kapsam && (me.role !== "manager" || !me.branchId)) return OTHER_BRANCH_REVIEW;
  const r = s.staffRequests;
  const [row] = await db.select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload }).from(r).where(eq(r.id, id)).limit(1);
  if (!row) return null;
  const branch = (await requestBranches(db, [row])).get(row.id) ?? null;
  if (kapsam) return yoneticiSubeyiGorur(kapsam, branch) ? null : KAPSAM_METINLERI.tr.KAYIT;
  return branch === me.branchId ? null : OTHER_BRANCH_REVIEW;
}

/**
 * Şubenin bütün personel istekleri (her durumda; şubenin kuralı requestBranches): kalıcı silme siler, dışa aktarma yazar.
 * Karaoke sayacının isteği şubenin değil: karaoke kayıtları şubeyle silinmez, şubesi yalnız bugünkü ayardan okunur
 */
export async function subeninIstekleri(db: Reader, id: string): Promise<{ id: number; bekleyen: boolean; photoIds: number[] }[]> {
  const r = s.staffRequests;
  const rows = await db.select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload, status: r.status, photoIds: r.photoIds }).from(r).where(ne(r.kind, "karaoke-sil")).orderBy(asc(r.id));
  const subeler = await requestBranches(db, rows);
  return rows.filter((x) => subeler.get(x.id) === id).map((x) => ({ id: x.id, bekleyen: x.status === "pending", photoIds: x.photoIds }));
}

/** Silinenler'deki şubenin isteğine karar verilmeye çalışılması (onay da ret de) */
export const SILINEN_SUBE_ISTEGI = "Bu isteğin şubesi Silinenler'de: karar vermek için önce şubeyi geri alın";

/**
 * Silinenler'deki şubelerin bekleyen istekleri (kimlikler; şube `requestBranches`'tan). Onaylar'ın kuyrukları, yöneticinin
 * zili, Bugün'ün Onaylar satırı, sabah e-postası ve telefon bildirimi bunları göstermez; şube geri alınınca yeniden
 * görünürler (istek değişmez, yalnız gizlenir). Karaoke sayacının isteği şubenin değil (`subeninIstekleri` gibi):
 * gizlenmez. Silinen şube yoksa (çoğu an) istekler okunmaz, boş küme döner.
 */
export async function silinenSubeIstekleri(db: Reader): Promise<Set<number>> {
  const silinen = await db.select({ id: s.branches.id }).from(s.branches).where(isNotNull(s.branches.deletedAt));
  if (!silinen.length) return new Set();
  const subeler = new Set(silinen.map((x) => x.id));
  const r = s.staffRequests;
  const rows = await db.select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload }).from(r).where(and(eq(r.status, "pending"), ne(r.kind, "karaoke-sil")));
  if (!rows.length) return new Set();
  const branchOf = await requestBranches(db, rows);
  return new Set(
    rows.filter((x) => {
      const b = branchOf.get(x.id);
      return !!b && subeler.has(b);
    }).map((x) => x.id),
  );
}

/** Satırlardan Silinenler'deki şubenin isteklerini düşürür (`silinenSubeIstekleri`); silinen şube yoksa satırlar aynen döner */
export async function silinenSubeIstekleriniDusur<T extends { id: number }>(db: Reader, rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  const gizli = await silinenSubeIstekleri(db);
  return gizli.size ? rows.filter((x) => !gizli.has(x.id)) : rows;
}

/**
 * Karar işleminin İLK adımı (onay ve ret; docs/SUBE.md › Silme ve Silinenler): isteğin şubesinin satırı paylaşımlı
 * kilitlenir (`for key share`, para kaydının kilidi: önce şube satırı, sonra dönem; PN14) ve şube Silinenler'deyse
 * reddedilir. Silinenler'e taşıma şube satırını `for update` kilitler: karar önce kilitlerse taşıma kararın bitmesini
 * bekler, taşıma önce bittiyse karar silinmeyi görür. Şubesi bilinmeyen ve karaoke isteği serbest.
 */
export async function silinenSubeKarari(tx: Reader, id: number): Promise<void> {
  const r = s.staffRequests;
  const [row] = await tx.select({ id: r.id, kind: r.kind, subject: r.subject, payload: r.payload }).from(r).where(eq(r.id, id)).limit(1);
  if (!row || row.kind === "karaoke-sil") return;
  const sube = (await requestBranches(tx, [row])).get(row.id);
  if (!sube) return;
  const [b] = await tx.select({ deletedAt: s.branches.deletedAt }).from(s.branches).where(eq(s.branches.id, sube)).for("key share");
  if (b?.deletedAt) throw new UserError(SILINEN_SUBE_ISTEGI);
}
