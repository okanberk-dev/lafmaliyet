import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { dilli, hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { sortBranches, type BranchRow } from "@/lib/branches";
import { branchSettingGroup, groupReadIds, legacyOwnerId, plainFields, type BranchSettingGroup } from "@/lib/branch-settings/groups";
import { ayarGrubuCumlede, subeAyariMetin } from "@/lib/branch-settings/metin";
import { settingCloseError, settingLinkError, settingMode, settingSource, type SettingLink, type SettingMode } from "@/lib/branch-settings/rules";
import { OBUR_SUBE, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { UserError } from "@/server/actions/util";
import { currentVia } from "@/server/activity-via";
import { kutukPaylasiliyor, listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { genelYazimKapisi, gorunenSubeAdi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { open, seal } from "@/server/secret-box";

/*
 * Şube başına ayarların okunması ve yazılması (docs/SUBE.md › Şube başına ayarlar; tablo branch_settings, gruplar
 * src/lib/branch-settings/groups.ts, kurallar src/lib/branch-settings/rules.ts).
 *
 * Çözüm sırası: şubenin kendi satırı; bağlıysa ("aynı") hedefin satırı; değerin okunduğu şube eski genel kaydın sahibiyse
 * eski kayıt (integration_state › cash.settings); yoksa ortam değişkeni ya da grubun varsayılanı (group.read). Veri göçü
 * yok: ilk kayıtta satır yazılır, eski kayıt bırakılır (geri dönüş güvenli).
 *
 * Yazımlar tek işlemdir; aynı grubun yazımları sıraya girer (grup başına işlem kilidi) ki iki sekme aynı anda birbirine
 * bağlanıp döngü kurmasın. Yetki çağıranda (yalnız yönetici; src/server/actions/branch-settings.ts, cash-report.ts).
 */

/** Okuma yapan her şey: veritabanı ya da açık bir işlem (yalnız select) */
type Reader = Pick<DB, "select">;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

type Row = typeof s.branchSettings.$inferSelect;

/** Gizli alanın durumu: kayıtlı, kayıtlı ama açılamıyor (AUTH_SECRET değişti), yok */
export type SecretState = "saved" | "unreadable" | "none";

export interface ResolvedSetting<T> {
  /** Kullanılan değer (gizli alanlar açılmış; yalnız sunucuda) */
  value: T;
  mode: SettingMode;
  /** Değerin okunduğu şube */
  from: string;
  /** Gizli alanların durumu (istemciye giden tek bilgi) */
  secrets: Record<string, SecretState>;
}

async function branchesOf(db: Reader): Promise<BranchRow[]> {
  // Zil gibi kütüğü tek okumayla paylaşan iş (tekKutukle; PN16): ayrı sorgu yok, aynı satırlar (sıralı)
  // Şubelerle sınırlı yöneticide paylaşılan kütük yalnız onun şubeleri: bağın hedefi başka şubeyse değer yanlış şubeden okunurdu
  if (db === getDb() && kutukPaylasiliyor() && !kapsamliKisiOf()) return listBranches();
  const rows = await db
    .select({
      id: s.branches.id,
      name: s.branches.name,
      kind: s.branches.kind,
      posSource: s.branches.posSource,
      active: s.branches.active,
      openedOn: s.branches.openedOn,
      sortOrder: s.branches.sortOrder,
      // Örtük bağın kuralı şubenin ülkesine ve iş türüne bakar (KP-10; src/lib/branch-settings/rules.ts settingMode)
      country: s.branches.country,
      businessType: s.branches.businessType,
      // Silinenler'deki şube kapalılar arasında da okunmaz (resolveForTills `closed`; kasa anahtarı onda hiç geçmez)
      deletedAt: s.branches.deletedAt,
    })
    .from(s.branches)
    .orderBy(asc(s.branches.sortOrder), asc(s.branches.name));
  return sortBranches(rows);
}

/**
 * Grubun satırları. Ad değişikliği (grubun `readIds`'i, AsilPOS): yeni adlı satırlar da okunur, bir şubede ikisi varsa
 * yeni adlı geçer; satırların `grp`'si grubun yazılan adına (`id`) çevrilir
 */
async function rowsOf(db: Reader, grp: string): Promise<Row[]> {
  const group = branchSettingGroup(grp);
  const ids = group ? groupReadIds(group) : [grp];
  if (ids.length === 1) return db.select().from(s.branchSettings).where(eq(s.branchSettings.grp, grp));
  const rows = await db.select().from(s.branchSettings).where(inArray(s.branchSettings.grp, ids));
  const rank = (r: Row) => ids.indexOf(r.grp);
  const best = new Map<string, Row>();
  for (const r of rows) {
    const prev = best.get(r.branchId);
    if (!prev || rank(r) < rank(prev)) best.set(r.branchId, r);
  }
  return [...best.values()].map((r) => ({ ...r, grp: group!.id }));
}

/** Eski genel kayıt: integration_state'teki anahtar ve (varsa) settings tablosundaki alanlar */
async function legacyRaw(db: Reader, group: Pick<BranchSettingGroup, "legacyKey" | "legacySettings" | "legacySettingsNew">): Promise<Record<string, unknown>> {
  // Ad değişikliği: alanın yeni settings anahtarı (legacySettingsNew) önce okunur, yoksa eskisi
  const fields = Object.entries(group.legacySettings ?? {}).flatMap(([field, key]) => {
    const yeni = group.legacySettingsNew?.[field];
    return yeni ? [[field, key] as const, [field, yeni] as const] : [[field, key] as const];
  });
  const [state, settings] = await Promise.all([
    group.legacyKey ? db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, group.legacyKey)).limit(1) : Promise.resolve([]),
    fields.length ? db.select({ key: s.settings.key, value: s.settings.value }).from(s.settings).where(inArray(s.settings.key, fields.map(([, k]) => k))) : Promise.resolve([]),
  ]);
  const v = state[0]?.value;
  const out: Record<string, unknown> = v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {};
  for (const [field, key] of fields) {
    const row = settings.find((r) => r.key === key);
    if (row) out[field] = row.value;
  }
  return out;
}

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Satırın gizli alanları açılmış hâli ve her alanın durumu */
function openSecrets(group: BranchSettingGroup, row: Row | undefined): { plain: Record<string, string>; state: Record<string, SecretState> } {
  const sealed = asObject(row?.secrets);
  const plain: Record<string, string> = {};
  const state: Record<string, SecretState> = {};
  for (const f of group.secretFields) {
    const v = sealed[f];
    if (typeof v !== "string" || !v) {
      state[f] = "none";
      continue;
    }
    const opened = open(v, "branch-settings");
    if (opened === null) state[f] = "unreadable";
    else {
      plain[f] = opened;
      state[f] = "saved";
    }
  }
  return { plain, state };
}

/** Saf çözüm: satırlar, şubeler ve (gerekirse) eski kayıtla */
async function resolveWith<T extends Record<string, unknown>>(
  db: Reader,
  group: BranchSettingGroup<T>,
  branchId: string,
  rows: readonly Row[],
  branches: readonly BranchRow[],
): Promise<ResolvedSetting<T>> {
  const { from, mode } = settingSource(group, branchId, rows, branches);
  const own = rows.find((r) => r.branchId === from && !r.sameAs);
  let raw: Record<string, unknown> = {};
  let secrets: Record<string, SecretState> = Object.fromEntries(group.secretFields.map((f) => [f, "none" as const]));
  if (own) {
    const opened = openSecrets(group, own);
    raw = { ...asObject(own.value), ...opened.plain };
    secrets = opened.state;
  } else if (from === legacyOwnerId(group)) {
    // Eski genel kayıt (geçiş): yalnız sahibi şube ve ona bağlı şubeler okur. Eski kaydın gizli alanı yok sayılır
    raw = plainFields(group, await legacyRaw(db, group));
  }
  // Ortamın varsayılanı (CASH_REPORT_RECIPIENTS) eski kaydın sahibi şubenin (ve ona bağlıların): kendi kaydı olmayan
  // başka şube onu almaz (yeni şubenin raporu ortamdaki adreslere gitmesin)
  return { value: group.read(raw, from === legacyOwnerId(group) ? process.env : {}), mode, from, secrets };
}

/** Grubun bu şubedeki değeri (docs/SUBE.md › Şube başına ayarlar; çözüm sırası dosyanın başında) */
export async function resolveBranchSetting<T extends Record<string, unknown>>(group: BranchSettingGroup<T>, branchId: string, db: Reader = getDb()): Promise<ResolvedSetting<T>> {
  const [rows, branches] = await Promise.all([rowsOf(db, group.id), branchesOf(db)]);
  return resolveWith(db, group, branchId, rows, branches);
}

/**
 * Grubun açık şubelerdeki değerleri (ekranlar, "bu adres hangi listede"): şube kimliği → çözüm. `closed`: kapalı
 * fiziksel şubeler de (eski kayıtları okuyan hesaplar, ör. ModPOS föyünün ay yedeği); Silinenler'deki şube hiçbirinde
 * yok (kasa anahtarı: src/server/asilpos/branch.ts readKeys)
 */
export async function resolveForTills<T extends Record<string, unknown>>(group: BranchSettingGroup<T>, db: Reader = getDb(), opts: { closed?: boolean } = {}): Promise<Map<string, ResolvedSetting<T>>> {
  const [rows, branches] = await Promise.all([rowsOf(db, group.id), branchesOf(db)]);
  const out = new Map<string, ResolvedSetting<T>>();
  for (const b of branches.filter((x) => x.kind === "fiziksel" && (x.active || (opts.closed && !x.deletedAt)))) out.set(b.id, await resolveWith(db, group, b.id, rows, branches));
  return out;
}

/** Grubun bağ bilgisi (şube → bağlı olduğu şube): ekrandaki "aynı" seçimi ve kapatma denetimi */
export async function settingLinks(grp: string, db: Reader = getDb()): Promise<SettingLink[]> {
  return (await rowsOf(db, grp)).map((r) => ({ branchId: r.branchId, sameAs: r.sameAs }));
}

/**
 * Yazımın öncesi: grubun yazımları sıraya girer (iki sekme aynı anda bağlayıp döngü kurmasın). Önceki değeri kilit
 * altında okumak isteyen yazım (işlem geçmişinin "eski → yeni" metni) bunu önce kendisi çağırır; aynı işlemde ikinci
 * kez almak serbesttir
 */
export async function lockGroup(tx: Tx, grp: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`branch_settings:${grp}`}))`);
}

/** Ayarın yazılabileceği şube: fiziksel (online kanalın kasası ve ayarı yok) */
async function settingBranch(tx: Tx, branchId: string): Promise<{ branch: BranchRow; branches: BranchRow[] }> {
  const branches = await branchesOf(tx);
  const branch = branches.find((b) => b.id === branchId);
  // Silinenler'deki şubenin ayarı yazılmaz (sayfası yalnız Silinenler durumunu gösterir)
  if (!branch || branch.deletedAt) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadi));
  if (branch.kind !== "fiziksel") throw new UserError(dilli(kasaHata, (m) => m.subeAyarlariYalnizFizikselSubede));
  return { branch, branches };
}

/**
 * Şubenin satırını yazar: grubun yazılan adıyla (`id`). Ad değişikliği: aynı şubenin yeni adlı satırı (`readIds`; temizlik
 * PR'ı A3 yazar, oradan geri dönülürse kalır) varsa o da aynı değeri alır. Okuma onu önce okur (rowsOf): yalnız eski
 * adlıya yazılsaydı değişiklik sessizce görünmezdi
 */
async function writeRow(tx: Tx, group: Pick<BranchSettingGroup, "id" | "readIds">, branchId: string, set: { value: Record<string, unknown>; secrets: Record<string, string> | null; sameAs: string | null }, by: string) {
  const now = new Date();
  const fields = { value: set.value, secrets: set.secrets, sameAs: set.sameAs, updatedBy: by, updatedAt: now };
  await tx
    .insert(s.branchSettings)
    .values({ branchId, grp: group.id, ...fields })
    .onConflictDoUpdate({ target: [s.branchSettings.branchId, s.branchSettings.grp], set: fields });
  if (group.readIds?.length) {
    await tx
      .update(s.branchSettings)
      .set(fields)
      .where(and(eq(s.branchSettings.branchId, branchId), inArray(s.branchSettings.grp, [...group.readIds])));
  }
}

/**
 * İşlem geçmişi, yazımla aynı işlemde (yalnız ayarın adı ve ne olduğu; değer yazılmaz). `branchId`: ayarın şubesi (şube
 * ayrımı: İşlem geçmişi şube seçiliyken o şubenin kayıtlarını gösterir); null = işletme geneli ayar
 */
export async function logSetting(tx: Tx, me: { id?: number; name: string }, action: string, detail: string, branchId: string | null) {
  await tx.insert(s.activityLog).values({ userName: me.name, userId: typeof me.id === "number" ? me.id : null, action, detail: detail.slice(0, 500), via: currentVia(), branchId });
}

/**
 * Şubenin kendi değerini yazar (verilmeyen alan eskisi kalır; gizli alan: metin şifrelenir, null silinir, verilmezse
 * kalır). Şube başka şubenin ayarını kullanıyorsa yazmaz: önce "aynı" kapatılır (eski sekmeden gelen kayıt bağlı şubenin
 * değerini sessizce ayırmasın). Bu şubenin ayarını kullanan bir şube, şubelerle sınırlı yöneticinin değilse de yazmaz: değer
 * o şubede de değişirdi (docs/ROLLER.md › Şubelerle sınırlı yönetici).
 */
export async function putBranchSetting<T extends Record<string, unknown>>(
  tx: Tx,
  group: BranchSettingGroup<T>,
  branchId: string,
  change: { [K in keyof T]?: T[K] | null },
  by: string,
): Promise<T> {
  await lockGroup(tx, group.id);
  const { branch, branches } = await settingBranch(tx, branchId);
  const rows = await rowsOf(tx, group.id);
  const mode = settingMode(group, branch, rows);
  if (mode.kind === "linked") {
    const to = gorunenSubeAdi(mode.to, branches);
    if (to === OBUR_SUBE) throw new UserError(ikiDilde((dil) => kasaHata(dil).buSubeIcinBaskaBir(ayarGrubuCumlede(group, dil))));
    throw new UserError(ikiDilde((dil) => kasaHata(dil).buSubeIcinSubesininAyarini(ayarGrubuCumlede(group, dil), to, to)));
  }
  const kisi = kapsamliKisiOf();
  if (kisi && ayariOkuyanlar(group, branchId, rows, branches).some((b) => !yoneticiSubeyiGorur(kisi, b.id))) genelYazimKapisi();
  const current = await resolveWith(tx, group, branchId, rows, branches);
  const sealed = { ...(asObject(rows.find((r) => r.branchId === branchId)?.secrets) as Record<string, string>) };
  const plain: Record<string, unknown> = plainFields(group, current.value);
  // Yalnız grubun bilinen alanları yazılır: istemciden gelen başka anahtar (ör. "__proto__") nesneye hiç girmez
  const known = new Set([...Object.keys(group.read({}, process.env)), ...group.secretFields]);
  for (const [k, v] of Object.entries(change)) {
    if (v === undefined || !known.has(k) || isUnsafeKey(k)) continue;
    if (group.secretFields.includes(k)) {
      if (typeof v === "string" && v.trim()) sealed[k] = seal(v.trim(), "branch-settings");
      else delete sealed[k];
    } else plain[k] = v;
  }
  const value = group.read({ ...plain }, process.env);
  await writeRow(tx, group, branchId, { value: plainFields(group, value), secrets: Object.keys(sealed).length ? sealed : null, sameAs: null }, by);
  return value;
}

/** Değeri bu şubeden okunan öbür açık şubeler: bağlı olanlar ve hedefi geçersiz kalıp varsayılan şubeye düşenler */
function ayariOkuyanlar(group: BranchSettingGroup, branchId: string, rows: readonly Row[], branches: readonly BranchRow[]): BranchRow[] {
  if (!group.linkable) return [];
  return branches.filter((b) => b.id !== branchId && b.kind === "fiziksel" && b.active && settingSource(group, b.id, rows, branches).from === branchId);
}

/** Nesne prototipine dokunan anahtarlar: hiçbir alanın adı olamaz */
function isUnsafeKey(k: string): boolean {
  return k === "__proto__" || k === "constructor" || k === "prototype";
}

/** "Diğer şubeyle aynı": şubenin kendi değeri silinir, değer bundan sonra hedeften okunur */
export async function linkBranchSetting(tx: Tx, group: BranchSettingGroup, branchId: string, target: string, by: string) {
  await lockGroup(tx, group.id);
  const { branches: kutuk } = await settingBranch(tx, branchId);
  // Ret metninde adı geçen şube şubelerle sınırlı yöneticinin değilse "başka bir şube"
  const branches = kutuk.map((b) => ({ ...b, name: gorunenSubeAdi(b.id, kutuk) }));
  const rows = await rowsOf(tx, group.id);
  const err = (dil: Dil) => settingLinkError(group, branchId, target, rows, branches, undefined, dil);
  if (err("tr")) throw new UserError(ikiDilde((dil) => err(dil)!));
  await writeRow(tx, group, branchId, { value: {}, secrets: null, sameAs: target }, by);
}

/**
 * "Aynı" kapatılır: o anki değer (bağlandığı şubeninki) şubeye kopyalanır, sonra ayrı düzenlenir. Gizli alanlar
 * kopyalanmaz (şartname: bir şubenin sırrı öbürüne taşınmaz), yeniden girilir. Döner: gizli alan kopyalanmadı mı
 */
export async function unlinkBranchSetting(tx: Tx, group: BranchSettingGroup, branchId: string, by: string): Promise<{ secretsLeft: string[] }> {
  await lockGroup(tx, group.id);
  const { branch, branches } = await settingBranch(tx, branchId);
  const rows = await rowsOf(tx, group.id);
  if (settingMode(group, branch, rows).kind === "own") throw new UserError(dilli(kasaHata, (m) => m.buSubeninZatenKendiAyari));
  const current = await resolveWith(tx, group, branchId, rows, branches);
  await writeRow(tx, group, branchId, { value: plainFields(group, current.value), secrets: null, sameAs: null }, by);
  return { secretsLeft: group.secretFields.filter((f) => current.secrets[f] === "saved") };
}

/**
 * Şube kapatılmadan ya da silinmeden önce: bu şubenin ayarını kullanan açık şube varsa ret metni (bağ tek adımlı
 * olduğu için bağlı şube değersiz kalırdı; silmede yabancı anahtar da reddeder)
 */
export async function branchSettingsCloseError(db: Reader, branch: Pick<BranchRow, "id" | "name">, groups: readonly BranchSettingGroup[]): Promise<string | null> {
  if (!groups.length) return null;
  const [rows, branches] = await Promise.all([
    db
      .select({ grp: s.branchSettings.grp, branchId: s.branchSettings.branchId, sameAs: s.branchSettings.sameAs })
      .from(s.branchSettings)
      .where(inArray(s.branchSettings.grp, groups.flatMap((g) => groupReadIds(g)))),
    branchesOf(db),
  ]);
  const byGroup = new Map<string, SettingLink[]>();
  // Yeni adlı satır grubun yazılan adına sayılır (ad değişikliği; groupReadIds)
  const idOf = (grp: string) => groups.find((g) => groupReadIds(g).includes(grp))?.id ?? grp;
  for (const r of rows) byGroup.set(idOf(r.grp), [...(byGroup.get(idOf(r.grp)) ?? []), r]);
  // Metin Türkçe döner; İngilizcesi kayıt defterinde (eylem isteğin diline çevirir)
  const err = (dil: Dil) => settingCloseError(groups, branch, byGroup, branches, undefined, dil);
  if (err("tr")) return hataKaydet(ikiDilde((dil) => err(dil)!));
  // Kapalı şubeye bağlı satır kalmasın (kapalı şubeden de olsa: silmede yabancı anahtar reddeder)
  const [linked] = await db
    .select({ branchId: s.branchSettings.branchId })
    .from(s.branchSettings)
    .where(eq(s.branchSettings.sameAs, branch.id))
    .limit(1);
  if (linked) {
    const who = branches.find((b) => b.id === linked.branchId)?.name ?? linked.branchId;
    return hataKaydet(dilli(subeAyariMetin, (m) => m.kapatRetBag(who, branch.name)));
  }
  return null;
}
