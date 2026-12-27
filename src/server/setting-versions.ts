import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";

import { DEFAULT_POS_RATE } from "@/lib/branches";
import { currentMonthTR } from "@/lib/calc/engine";
import type { Settings } from "@/lib/calc/types";
import { DEFAULT_SETTINGS, settingsFromRows } from "@/lib/constants";
import { ayarKaydiHata, ayarKaydiMetin } from "@/lib/ayar-kaydi-metin";
import { cozHata, dilli, ikiDilde, type DilliMetin } from "@/lib/dil/hata";
import { giderHata } from "@/lib/giderler-hata-metin";
import {
  BASE_MONTH,
  CALC_VERSION_KEY,
  changeLogText,
  closedMonthIn,
  fromMonthText,
  isMonth,
  isMonthSettingKey,
  nonDecreasing,
  planChange,
  POS_RATE_KEY,
  redundantMonths,
  removalEffect,
  valueAt,
  versionsOf,
  versionChangeProblem,
  versionValueText,
  versionValueValid,
  VERSION_KEY_INFO,
  versionDiff,
  type ChangeMode,
  type SettingVersion,
  type VersionKey,
} from "@/lib/month-settings";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { loadClosedPeriods } from "@/server/closed-period";
import { getDb, schema as s, type DB } from "@/server/db";
import { open, seal } from "@/server/secret-box";
import { UserError } from "@/server/user-error";

/*
 * Ay bazlı ayarların veritabanı tarafı (kurallar src/lib/month-settings.ts, docs/AYARLAR.md): sürümleri okur, bir
 * değişikliği "şu aydan itibaren" ya da "yalnız bu ay" olarak yazar, sürüm kaldırır. Kapalı aya dokunan değişiklik
 * reddedilir (docs/DONEM-KAPANISI.md): ayarın değişmesi kapalı ayın rakamını sessizce değiştirmesin.
 */

/** Okuma yapan her şey: veritabanı ya da açık bir işlem */
type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

const toVersion = (r: typeof s.settingVersions.$inferSelect): SettingVersion => ({
  id: r.id,
  key: r.key,
  branchId: r.branchId,
  fromMonth: r.fromMonth,
  value: r.value,
  note: r.note,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Sürümler (ayarlar ve şubelerin POS oranı), anahtar, şube ve aya göre sıralı. `branchId` verilirse (tek şube görünümü) genel ayarların sürümleri ile yalnız o şubenin sürümleri gelir:
 * öbür şubenin POS oranı geçmişi o şubenin görünümüne girmez (şube ayrımı, tests/sube-ayrimi-db.test.ts).
 */
export async function loadSettingVersions(db: Reader = getDb(), branchId?: string): Promise<SettingVersion[]> {
  const rows = await db
    .select()
    .from(s.settingVersions)
    .where(branchId === undefined ? undefined : inArray(s.settingVersions.branchId, ["", branchId]))
    .orderBy(asc(s.settingVersions.key), asc(s.settingVersions.branchId), asc(s.settingVersions.fromMonth));
  return rows.map(toVersion);
}

/** Anahtarın taban değeri: genel ayarda settings satırı (yoksa varsayılan), POS oranında şubenin sütunu */
async function baseValue(db: Reader, key: VersionKey, branchId: string): Promise<number> {
  if (key === POS_RATE_KEY) {
    const [b] = await db.select({ posRate: s.branches.posRate }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
    if (!b) throw new UserError(dilli(ayDegeriMetin, (m) => m.ayarSubesiYok));
    return b.posRate ?? DEFAULT_POS_RATE;
  }
  const rows = await db.select().from(s.settings).where(eq(s.settings.key, key));
  return (settingsFromRows(rows) as Settings)[key] ?? DEFAULT_SETTINGS[key];
}

export interface SettingChange {
  key: VersionKey;
  /** Şubenin POS oranında şubenin kimliği; genel ayarda boş */
  branchId?: string;
  value: number;
  month: string;
  mode: ChangeMode;
  by: string;
  note?: string | null;
}

/**
 * Değişiklikten önceki ve sonraki sürüm listesi ("Geri al"): geri alma sürümleri tam önceki hâline döndürür (seçilen
 * ayın eski değeri, ertesi aya yazılan "yalnız bu ay" sürümü ve silinen gereksiz sürümler dahil)
 */
export interface VersionSnapshot {
  key: VersionKey;
  branchId: string;
  before: { fromMonth: string; value: number }[];
  after: { fromMonth: string; value: number }[];
  affected: { from: string; through: string | null };
  /**
   * Önceki sürümlerin asıl gireni, notu ve tarihi, sunucunun mührüyle (secret-box "settings-undo"): değişikliğin sildiği
   * ya da üzerine yazdığı sürüm geri gelirken bunlarla yazılır, geri alan kişiyle değil. İstemci değiştiremez; mühür
   * açılmazsa ya da başka bir değişikliğinse geri alan kişi, "Geri alındı" ve şimdi yazılır
   */
  authors?: string | null;
}

interface SnapshotAuthors {
  key: string;
  branchId: string;
  /** Mührün ait olduğu önceki liste (başka bir değişikliğin mührü kullanılamaz) */
  before: { fromMonth: string; value: number }[];
  rows: { fromMonth: string; createdBy: string | null; note: string | null; createdAt: string }[];
}

export interface AppliedChange {
  key: VersionKey;
  branchId: string;
  before: number;
  after: number;
  affected: { from: string; through: string | null };
  /** İşlem geçmişinin satırı (Türkçe) */
  text: string;
  /** Aynı satır iki dilde: kaydeden kişiye kendi dilindeki gösterilir */
  soz: DilliMetin;
  undo: VersionSnapshot;
}

const listOf = (rows: readonly { fromMonth: string; value: number }[]) =>
  [...rows].sort((a, b) => a.fromMonth.localeCompare(b.fromMonth)).map((r) => ({ fromMonth: r.fromMonth, value: r.value }));

/** Mühürlü yazar listesini açar; anahtar, şube ya da önceki liste tutmuyorsa ya da mühür bozuksa boş */
function openAuthors(snap: VersionSnapshot, branchId: string): Map<string, SnapshotAuthors["rows"][number]> {
  const raw = snap.authors ? open(snap.authors, "settings-undo") : null;
  if (!raw) return new Map();
  try {
    const a = JSON.parse(raw) as SnapshotAuthors;
    if (a.key !== snap.key || a.branchId !== branchId || !Array.isArray(a.rows)) return new Map();
    if (JSON.stringify(listOf(a.before ?? [])) !== JSON.stringify(listOf(snap.before))) return new Map();
    return new Map(a.rows.map((r) => [r.fromMonth, r]));
  } catch {
    return new Map();
  }
}

/** Anahtarın sürümleri satır kilidiyle (işlemin içinde) */
async function lockedVersions(tx: Reader, key: VersionKey, branchId: string) {
  return tx
    .select()
    .from(s.settingVersions)
    .where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, branchId)))
    .for("update");
}

/**
 * Bir ayarı ayından itibaren (ya da yalnız o ay) değiştirir. Değer o ayda zaten aynıysa null (yazılmaz). Değiştirdiği
 * aylardan biri kapalıysa UserError. İşlemin (tx) içinde çağrılır; anahtarın sürümleri satır kilidiyle okunur
 */
export async function applySettingChange(tx: Reader, c: SettingChange, branchName?: string | null): Promise<AppliedChange | null> {
  const branchId = c.key === POS_RATE_KEY ? (c.branchId ?? "") : "";
  if (c.key === POS_RATE_KEY && !branchId) throw new UserError(dilli(ayDegeriMetin, (m) => m.subeSecilmedi));
  if (!isMonth(c.month)) throw new UserError(dilli(ayDegeriMetin, (m) => m.gecerliAySecin));
  if (!versionValueValid(c.key, c.value)) throw new UserError(ikiDilde((dil) => ayDegeriMetin(dil).gecersizDeger(cozHata(VERSION_KEY_INFO[c.key].label, dil))));
  const rows = await lockedVersions(tx, c.key, branchId);
  let sorted = versionsOf(rows.map(toVersion), c.key, branchId);
  const beforeList = listOf(sorted);
  const authors: SnapshotAuthors = {
    key: c.key,
    branchId,
    before: beforeList,
    rows: rows.map((r) => ({ fromMonth: r.fromMonth, createdBy: r.createdBy, note: r.note, createdAt: new Date(r.createdAt).toISOString() })),
  };
  const base = await baseValue(tx, c.key, branchId);
  // Hesap kuralı sürümü: yalnız "şu aydan itibaren", geriye dönmez (kapalı aya dokunma aşağıda closedMonthIn ile)
  const problem = versionChangeProblem(c.key, sorted, base, c.value, c.month, c.mode, "tr");
  if (problem) throw new UserError(ikiDilde((dil) => versionChangeProblem(c.key, sorted, base, c.value, c.month, c.mode, dil) ?? problem));
  const plan = planChange(sorted, base, c.value, c.month, c.mode);
  if (!plan) return null;
  // Sürümü olmayan anahtarın (göçten sonra açılan şube, ayar satırı olmayan anahtar) ilk değişikliği tabanı da başlangıç
  // sürümü olarak yazar: taban (şubenin sütunu) sonradan değişse de önceki aylar bugünkü değerinde kalır
  if (!sorted.length && c.month > BASE_MONTH) {
    // dil-sabit: sürümün saklanan notu
    await tx.insert(s.settingVersions).values({ key: c.key, branchId, fromMonth: BASE_MONTH, value: base, note: "Başlangıç değeri", createdBy: c.by }).onConflictDoNothing();
    sorted = [{ key: c.key, branchId, fromMonth: BASE_MONTH, value: base }];
  }
  const closed = closedMonthIn(plan.affected, Object.keys((await loadClosedPeriods(tx)).months));
  if (closed) {
    throw new UserError(ikiDilde((dil) => ayDegeriMetin(dil).kapaliAyDegisirdi(fromMonthText(closed, dil))));
  }
  for (const u of plan.upserts) {
    await tx
      .insert(s.settingVersions)
      .values({ key: c.key, branchId, fromMonth: u.fromMonth, value: u.value, note: c.note ?? null, createdBy: c.by })
      .onConflictDoUpdate({
        target: [s.settingVersions.key, s.settingVersions.branchId, s.settingVersions.fromMonth],
        set: { value: u.value, note: c.note ?? null, createdBy: c.by, createdAt: new Date() },
      });
  }
  if (plan.deletes.length) {
    await tx
      .delete(s.settingVersions)
      .where(and(eq(s.settingVersions.key, c.key), eq(s.settingVersions.branchId, branchId), inArray(s.settingVersions.fromMonth, plan.deletes)));
  }
  const afterList = listOf(await lockedVersions(tx, c.key, branchId));
  const soz = ikiDilde((dil) => changeLogText(c.key, plan.before, c.value, plan.affected, branchName, dil));
  return {
    key: c.key,
    branchId,
    before: plan.before,
    after: c.value,
    affected: plan.affected,
    text: soz.tr,
    soz,
    undo: { key: c.key, branchId, before: beforeList, after: afterList, affected: plan.affected, authors: seal(JSON.stringify(authors), "settings-undo") },
  };
}

/**
 * "Geri al": anahtarın sürümlerini değişiklikten önceki hâline döndürür. Sürümler bu arada başka bir kayıtla değiştiyse
 * (liste değişiklikten sonraki hâli değil) ya da değeri değişecek aylardan biri kapalıysa reddedilir. Etkilenen aylar
 * istemcinin bildirdiğinden değil, sunucuda önceki ve sonraki listenin farkından hesaplanır. Yalnız eklenen, silinen ya
 * da değeri değişen sürüm yazılır: öbürlerinin kimin girdiği, notu ve tarihi korunur; değişikliğin sildiği ya da üzerine
 * yazdığı sürüm asıl giren, not ve tarihle (sunucunun mühründen) geri gelir. İşlemin içinde. Dönüş işlem geçmişinin satırı,
 * iki dilde
 */
export async function restoreSettingVersions(tx: Reader, snap: VersionSnapshot, by: string, branchName?: string | null): Promise<DilliMetin> {
  const branchId = snap.key === POS_RATE_KEY ? snap.branchId : "";
  if (snap.key === POS_RATE_KEY && !branchId) throw new UserError(dilli(ayDegeriMetin, (m) => m.subeSecilmedi));
  for (const list of [snap.before, snap.after]) {
    const bad = list.some((v) => !isMonth(v.fromMonth) || !versionValueValid(snap.key, v.value));
    if (bad || new Set(list.map((v) => v.fromMonth)).size !== list.length) throw new UserError(dilli(ayDegeriMetin, (m) => m.geriAlinamadiGecersiz));
  }
  const label = VERSION_KEY_INFO[snap.key].label;
  const rows = await lockedVersions(tx, snap.key, branchId);
  if (JSON.stringify(listOf(rows)) !== JSON.stringify(listOf(snap.after))) {
    throw new UserError(ikiDilde((dil) => ayDegeriMetin(dil).buAradaDegisti(cozHata(label, dil))));
  }
  const base = await baseValue(tx, snap.key, branchId);
  const asVersions = (l: readonly { fromMonth: string; value: number }[]) => listOf(l).map((v) => ({ key: snap.key, branchId, ...v }));
  const before = asVersions(snap.before);
  const after = asVersions(snap.after);
  // Hesap kuralı sürümü geriye dönmez: elle hazırlanmış bir "önceki" liste düşen bir sürüm dizisi kuramaz
  if (snap.key === CALC_VERSION_KEY && !nonDecreasing(before, base)) throw new UserError(dilli(ayDegeriMetin, (m) => m.geriAlinamadiGecersiz));
  const diff = versionDiff(before, after, base);
  const closed = diff ? Object.keys((await loadClosedPeriods(tx)).months).filter(diff.differs).sort()[0] : undefined;
  if (closed) throw new UserError(ikiDilde((dil) => ayDegeriMetin(dil).kapaliAyGeriAlma(fromMonthText(closed, dil))));
  const want = new Map(before.map((v) => [v.fromMonth, v.value]));
  const gone = rows.filter((r) => !want.has(r.fromMonth)).map((r) => r.id);
  if (gone.length) await tx.delete(s.settingVersions).where(inArray(s.settingVersions.id, gone));
  const have = new Map(rows.map((r) => [r.fromMonth, r]));
  // Geri gelen sürüm asıl girenle, notuyla ve tarihiyle (sunucunun mühründen; yoksa geri alan kişi, "Geri alındı", şimdi)
  const authorOf = openAuthors(snap, branchId);
  const restored = (fromMonth: string) => {
    const m = authorOf.get(fromMonth);
    const at = m ? new Date(m.createdAt) : null;
    // dil-sabit: sürümün saklanan notu
    return m && at && !Number.isNaN(at.getTime()) ? { note: m.note, createdBy: m.createdBy, createdAt: at } : { note: "Geri alındı", createdBy: by, createdAt: new Date() };
  };
  for (const [fromMonth, value] of want) {
    const r = have.get(fromMonth);
    if (!r) await tx.insert(s.settingVersions).values({ key: snap.key, branchId, fromMonth, value, ...restored(fromMonth) });
    else if (r.value !== value) await tx.update(s.settingVersions).set({ value, ...restored(fromMonth) }).where(eq(s.settingVersions.id, r.id));
  }
  if (snap.key === POS_RATE_KEY) await syncBranchPosRate(tx, branchId);
  const range = diff ?? { from: snap.affected.from, through: snap.affected.through };
  const name = snap.key === POS_RATE_KEY ? (branchName ?? (await branchNameOf(tx, branchId))) : branchName;
  return ikiDilde((dil) => ayarKaydiMetin(dil).geriAlindi(changeLogText(snap.key, valueAt(after, base, range.from), valueAt(before, base, range.from), range, name, dil)));
}

/**
 * Şubenin POS oranı sütununu bu ayın sürümdeki oranına çeker (Şubeler listesi ve şube formu sütunu gösterir; hesap
 * sürümlerden okur). Sürüm kaldırılınca ya da geri alınınca çağrılır: sütun eski kalsaydı şube formunun bir sonraki
 * kaydı kaldırılan oranı bu aydan itibaren yeniden yazardı
 */
export async function syncBranchPosRate(tx: Reader, branchId: string): Promise<number> {
  const rate = await settingValueAt(tx, POS_RATE_KEY, currentMonthTR(), branchId);
  await tx.update(s.branches).set({ posRate: rate, updatedAt: new Date() }).where(eq(s.branches.id, branchId));
  return rate;
}

async function branchNameOf(tx: Reader, branchId: string): Promise<string | null> {
  const [b] = await tx.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  return b?.name ?? null;
}

/** Anahtarın ayda geçerli değeri (işlemin içinde, yazılan sürümlerle) */
export async function settingValueAt(tx: Reader, key: VersionKey, month: string, branchId = ""): Promise<number> {
  const rows = await tx
    .select()
    .from(s.settingVersions)
    .where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, key === POS_RATE_KEY ? branchId : "")));
  return valueAt(versionsOf(rows.map(toVersion), key, branchId), await baseValue(tx, key, branchId), month);
}

/**
 * Genel ayarın sürümleri (ay sırasıyla) ve taban değeri, salt okur (kilitsiz): asistanın ay bazlı ayar kartı önizlemede
 * ve onaydaki bayatlıkta okur (src/server/assistant-ops/preview.ts). Yazım applySettingChange'te, kilidin içinde
 */
export async function settingVersionState(db: Reader, key: VersionKey): Promise<{ sorted: SettingVersion[]; base: number }> {
  const rows = await db
    .select()
    .from(s.settingVersions)
    .where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, "")));
  return { sorted: versionsOf(rows.map(toVersion), key), base: await baseValue(db, key, "") };
}

/**
 * Sürümü kaldırır ("Geri al"): o aydan sonraki sürüme kadar önceki değer geçer. Başlangıç sürümü (ilk sürüm, göçün
 * yazdığı) kaldırılmaz; değiştirdiği aylardan biri kapalıysa UserError. Dönüş işlem geçmişinin satırı, iki dilde
 */
export async function removeSettingVersion(tx: Reader, id: number): Promise<{ key: VersionKey; branchId: string; soz: DilliMetin }> {
  const [row] = await tx.select().from(s.settingVersions).where(eq(s.settingVersions.id, id)).for("update");
  if (!row || !(row.key === POS_RATE_KEY || isMonthSettingKey(row.key))) throw new UserError(dilli(giderHata, (m) => m.degisiklikBulunamadiSayfayiYenileyin));
  const key = row.key as VersionKey;
  const rows = await tx
    .select()
    .from(s.settingVersions)
    .where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, row.branchId)));
  const sorted = versionsOf(rows.map(toVersion), key, row.branchId);
  if (row.fromMonth <= BASE_MONTH) throw new UserError(dilli(ayarKaydiHata, (m) => m.baslangicKaldirilamaz));
  const base = await baseValue(tx, key, row.branchId);
  const eff = removalEffect(sorted, base, row.fromMonth);
  const closed = closedMonthIn(eff, Object.keys((await loadClosedPeriods(tx)).months));
  if (closed) throw new UserError(ikiDilde((dil) => ayarKaydiHata(dil).kapaliAyKaldirma(fromMonthText(closed, dil))));
  await tx.delete(s.settingVersions).where(eq(s.settingVersions.id, row.id));
  // Kaldırınca önceki sürümle aynı kalan sonraki sürüm gereksizdir (değer değişmez): silinir
  const rest = new Map(sorted.filter((v) => v.id !== row.id).map((v) => [v.fromMonth, v.value]));
  const extra = redundantMonths(rest);
  if (extra.length) {
    await tx
      .delete(s.settingVersions)
      .where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, row.branchId), inArray(s.settingVersions.fromMonth, extra)));
  }
  // Şubenin POS oranında sütun bu ayın oranına çekilir (Şubeler listesi ve formu kaldırılan oranı göstermesin, formun
  // sonraki kaydı onu yeniden yazmasın); işlem geçmişi şubenin adını taşır
  const who = key === POS_RATE_KEY ? await branchNameOf(tx, row.branchId) : null;
  if (key === POS_RATE_KEY) await syncBranchPosRate(tx, row.branchId);
  return {
    key,
    branchId: row.branchId,
    soz: ikiDilde((dil) =>
      ayarKaydiMetin(dil).kaldirildi(
        `${who ? `${who} ` : ""}${cozHata(VERSION_KEY_INFO[key].label, dil)}`,
        fromMonthText(row.fromMonth, dil),
        versionValueText(key, row.value, dil),
        versionValueText(key, eff.back, dil),
      ),
    ),
  };
}
