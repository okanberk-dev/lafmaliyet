"use server";

import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { WITHHOLDING_OPTIONS, WITHHOLDINGS } from "@/lib/bordro/stopaj";
import { BRANCH_REQUIRED, costBranchDefault, EXPENSE_SHARED, yabanciParaKapsami } from "@/lib/branches";
import { activeFromRange, currentMonthTR, inRange, mealCardCarry, planVersionChange, shiftMonth } from "@/lib/calc/engine";
import { resolveMonths, tillMonths } from "@/lib/cash-month";
import { foldName } from "@/lib/cash-plan";
import { businessDate } from "@/lib/cash-report";
import { FIXED_VAT_RATES } from "@/lib/constants";
import { fixedChoicesLog } from "@/lib/fixed-expense-choices";
import { monthLabel, tl } from "@/lib/format"; // dil-sabit: işlem geçmişi Türkçe
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { YABANCI_GIDER_ALANI, yabanciParada } from "@/lib/yabanci-rapor";
import { addDays } from "@/lib/reminders";
import { ayniGiderKaydi, giderKaydi, zGiderKaydi, type GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { linkConflict, PERSON_REF_PATTERN, type LinkRow } from "@/lib/staff-link";
import { changedPayMonths, payAt, payOf, payTimelineChange, samePay, sameTimeline, timelineOf, type PayTimeline } from "@/lib/staff-pay";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { assertPeriodOpen, closedMonthsLocked } from "@/server/closed-period";
import { tillRows } from "@/server/data/cash-reports";
import { fixedReminderMessage, followFixedReminders, type FollowResult } from "@/server/data/fixed-follow";
import { lockStaffLinks } from "@/server/data/staff-links";
import { ALL_BRANCHES } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { giderHata } from "@/lib/giderler-hata-metin";
import { branchWhere, currentBranchScope, currentPhysicalBranch, paraBranchWhere, paraKutugu, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { istekDili } from "@/server/dil";
import { kapsamKaydiKapisi, kapsamKayitlariKapisi, kapsamliKisiOf, kapsamYazimKapisi } from "@/server/kapsam-kosulu";
import { ayniParaKaydi, paraKaydiKilidi } from "@/server/para";
import { applySettingChange } from "@/server/setting-versions";
import { advanceCounts } from "@/server/staff-advances";
import { dropStaffDocFiles, staffDocKeys } from "@/server/staff-docs";
import { assertLegalClosedKept, legalLockBefore } from "@/server/staff-legal-lock";
import { secilebilirHesap } from "@/server/yonetici-kapsami";

import { logActivity } from "./log";
import { attempt, UserError, zMonth, zOptText, zRate, zSettingEffective, zText } from "./util";
import { ekranAcikOlmali, paraAcikOlmali } from "@/server/ekran-tipi";

// ---------------------------------------------------------------- Geçmiş aylar (ortak)
//
// Kira, maaş gibi tutarlar "şu aydan itibaren" değişir; önceki aylar eski tutarla kalır (her ay
// kendi tutarını taşır). Kalemin hesaba girdiği aylar startMonth / endMonth ile sınırlanır.

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** "YYYY-MM" (o aydan itibaren) ya da "all" (bütün aylar: yanlış girilmiş tutarı düzeltmek için) */
const zEffective = z.union([zMonth, z.literal("all")], { message: zMetin(giderHata, (m) => m.gecerlilikAyiSecin) });
type Effective = z.infer<typeof zEffective>;

/** Kaydın sonucu: istemci ne olduğunu kullanıcıya söyleyebilsin */
type ChangeMode = "none" | "base" | "version";

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** "Temmuz–Eylül 2026", "Eylül 2026", "Aralık 2026 – Ocak 2027" */
function spanText(months: string[], dil: Dil = "tr"): string {
  const { monthLabel } = ortakBicim(dil);
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return monthLabel(first);
  if (first.slice(0, 4) === last.slice(0, 4)) return `${monthLabel(first).replace(/ \d{4}$/, "")}–${monthLabel(last)}`;
  return `${monthLabel(first)} – ${monthLabel(last)}`;
}

/**
 * Hesabı olan aylar: açık günü olan ay (elle yazılmış ya da kasa raporlarından; giderler/history-text.ts
 * closedDataMonths ile aynı etkin değer) ya da gelir-gider tablosunda elle giriş olan ay. `before` verilirse yalnızca o
 * aydan önceki (kapanmış) aylar. Kasa raporlarından açık günü gelen ay da veri ayıdır: maaş ve sabit gider sürümü onu
 * geriye dönük değiştirmesin.
 */
async function dataMonths(tx: Tx, before?: string, sube: string | null = null): Promise<string[]> {
  // ŞUBE SEÇİMİNDEN BAĞIMSIZ okunur (withBranchScope ile "hepsi"). Çıktısının gittiği her yer bir SİLME /
  // DEĞİŞTİRME ENGELİ: saveStaff, staffDeleteBlockers, deleteFixedExpense, fixedDeleteBlockers — artı ay
  // seçicisinin ilk veri ayı. Seçili şubeye göre süzülürse Marina seçiliyken `past` boşalır, staffUsedMonths
  // hiçbir ay bulmaz ve Tuzla'da maaş hesabına girmiş kişi silinebilir hale gelir (docs/SUBE.md › Neyi süzer,
  // neyi süzmez). Aynısı sabit gider için geçerli. tillRows de bu kapsamın içinde: o da ay rakamını getiriyor.
  // "Tümü" ana para biriminin aylarıdır (P4): yabancı para birimli şubenin (Nairobi) ayı Türkiye şubelerinin maaş ve
  // sabit gider engeline girmez (paraBranchWhere; tillRows da öyle okur). O şubenin sabit gideri (P10b) kendi aylarıyla
  if (sube !== null && yabanciParaKapsami(sube, await listBranches())) return ownDataMonths(tx, sube, before);
  // şube-ayrımı: costs.dataMonths
  return withBranchScope(ALL_BRANCHES, async () => {
    // Kütük istekte bir kez okunur (tillRows da aynısını okur), kasa satırlarıyla birlikte
    const [rows, till] = await Promise.all([
      paraKutugu(ALL_BRANCHES).then((branches) =>
        tx
          .select({
            month: s.months.month,
            openDays: s.months.openDays,
            posRevenue: s.months.posRevenue,
            discounts: s.months.discounts,
            offRevenue: s.months.offRevenue,
            cardShare: s.months.cardShare,
            note: s.months.note,
          })
          .from(s.months)
          .where(paraBranchWhere(s.months.branchId, ALL_BRANCHES, branches)),
      ),
      tillRows(tx),
    ]);
    const ms = resolveMonths(rows, tillMonths(till, addDays(businessDate(), -1)))
      .filter((m) => (m.openDays ?? 0) > 0 && (!before || m.month < before))
      .map((m) => ({ m: m.month }));
    const ps = await tx
      .selectDistinct({ m: s.pnlEntries.month })
      .from(s.pnlEntries)
      .where(before ? lt(s.pnlEntries.month, before) : undefined);
    return [...new Set([...ms, ...ps].map((r) => r.m))].sort();
  });
}

/**
 * Yabancı para birimli şubenin veri ayları (P10b): sabit gideri Sabit giderler'de kendi para biriminde yazılır, silme ve
 * değiştirme engeli o şubenin kendi aylarıyla kurulur: açık günü olan ayı (elle ya da kasa raporlarından) ve kendi sabit
 * giderlerinin elle hücreleri (Gelir-gider'in o şubedeki görünümü gibi, dataset.ts ownFixedCell; öteki elle hücreler
 * işletme geneli, Türk lirası). Türkiye şubelerinin ayı bu engele, bu şubenin ayı Türkiye'nin engeline (dataMonths) girmez.
 * Tek şubenin okuması: tillRows da o şubenin kasasını okur. Maaşı bu eylemlerle yazılamaz (Maaşlar "para"; paraYazilir)
 */
async function ownDataMonths(tx: Tx, sube: string, before?: string): Promise<string[]> {
  return withBranchScope(sube, async () => {
    const [rows, till, keys] = await Promise.all([
      tx
        .select({
          month: s.months.month,
          openDays: s.months.openDays,
          posRevenue: s.months.posRevenue,
          discounts: s.months.discounts,
          offRevenue: s.months.offRevenue,
          cardShare: s.months.cardShare,
          note: s.months.note,
        })
        .from(s.months)
        .where(eq(s.months.branchId, sube)),
      tillRows(tx),
      ownFixedCellKeys(tx, sube),
    ]);
    const ms = resolveMonths(rows, tillMonths(till, addDays(businessDate(), -1)))
      .filter((m) => (m.openDays ?? 0) > 0 && (!before || m.month < before))
      .map((m) => ({ m: m.month }));
    const ps = keys.length
      ? await tx
          .selectDistinct({ m: s.pnlEntries.month })
          .from(s.pnlEntries)
          .where(and(before ? lt(s.pnlEntries.month, before) : undefined, inArray(s.pnlEntries.rowKey, keys)))
      : [];
    return [...new Set([...ms, ...ps].map((r) => r.m))].sort();
  });
}

/**
 * Geçerlilik ayı vermeyen eski bir ekran, sürümlerden habersiz taban değeri geri gönderiyor mu?
 * (Liste taban değeri gösterip "pasif yap" gibi başka bir alan için kaydederse sürüm sessizce geri alınmasın.)
 * Tutar değiştirmek isteyen ekranlar her zaman effectiveFrom göndermelidir.
 */
function echoOfBase<T>(base: T, versions: unknown[], next: T, equal: (a: T, b: T) => boolean): boolean {
  return versions.length > 0 && equal(base, next);
}

function latestBefore<V extends { fromMonth: string }>(versions: V[], month: string): V | undefined {
  return versions.filter((v) => v.fromMonth < month).sort((a, b) => b.fromMonth.localeCompare(a.fromMonth))[0];
}

/**
 * Formdan gelen şube (docs/SUBE.md): kütükte ve açık olmalı; `physical` ise fiziksel şube (personel bir şubede
 * çalışır, online kanalın personeli yok). `EXPENSE_SHARED` ("isletme") işletme geneli (yalnız sabit gider ve yatırım),
 * undefined = değişmez. `fresh` (yeni kayıt; şube ayrımı 1, 2 Aralık 2026, docs/SUBE.md › Yeni kaydın şubesi): şube
 * seçilmediyse (undefined ya da null: eski sekme, "Tümü"de varsayılan işletme geneliydi) sessizce işletme geneli
 * yazılmaz; seçili şube, "Tümü"de tek etkin fiziksel şube varsa o, birden çoksa red ("Şubeyi seçin"). Boş dize ("") formun
 * "seçilmedi"si: her zaman red. Düzenlemede null işletme geneline alır (açık işlem)
 */
async function checkedBranch(raw: string | null | undefined, physical: boolean, fresh = false): Promise<string | null | undefined> {
  if (raw === EXPENSE_SHARED && !physical) return null;
  if (fresh && (raw === undefined || raw === null)) {
    const [scope, known] = await Promise.all([currentBranchScope(), listBranches()]);
    const d = costBranchDefault(scope, known);
    if ("ask" in d) throw new UserError(BRANCH_REQUIRED);
    return d.id;
  }
  if (raw === undefined || raw === null) return raw;
  // Boş seçim ("Tümü"de şube sorulan form): sessizce varsayılana düşülmez (şube kapsamı C P2-12)
  if (raw === "") throw new UserError(BRANCH_REQUIRED);
  const b = (await listBranches()).find((x) => x.id === raw && x.active);
  if (!b || (physical && b.kind !== "fiziksel")) throw new UserError(dilli(giderHata, (m) => m.secilenSubeBulunamadiYa));
  return b.id;
}

/** Formdaki şube değerinin sütunu: "isletme" şubesiz (null); boş ve gönderilmemiş değer henüz seçilmemiş (undefined, checkedBranch sorar) */
function giderSubesi(raw: string | null | undefined): string | null | undefined {
  return raw === EXPENSE_SHARED ? null : raw || undefined;
}

/** Şubenin kendi sabit giderlerinin Gelir-gider hücre anahtarları (`fixed:<id>`, `stopaj:<id>`; dataMonths'un yabancı şubesi) */
async function ownFixedCellKeys(tx: Tx, sube: string): Promise<string[]> {
  const rows = await tx.select({ id: s.fixedExpenses.id }).from(s.fixedExpenses).where(eq(s.fixedExpenses.branchId, sube));
  return rows.flatMap((f) => [`fixed:${f.id}`, `stopaj:${f.id}`]);
}

/**
 * Tutar şubenin para biriminde gösterilemiyorsa yazılmaz (P3; src/lib/ekran-para.ts): kaydın yazılacağı şube ve
 * düzeltmede bugünkü şubesi. İşletme geneli (şubesiz) kayıt Türk lirasıdır, serbest. Seçili kapsamdan bağımsızdır: Tuzla ya
 * da "Tümü" seçiliyken de yabancı para birimli şubenin kaydı yazılmaz. Bugün yalnız Maaşlar ("para"); Sabit giderler ve
 * yatırımlar P10b'den beri "hazir", kapıları ayniParaKaydi (kaydın para birimi seçiminkiyle aynı)
 */
async function paraYazilir(href: string, ...subeler: (string | null | undefined)[]): Promise<void> {
  for (const b of new Set(subeler)) if (b) await paraAcikOlmali(href, b);
}

// ---------------------------------------------------------------- Personel

const staffRowSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: zText(dilli(giderHata, (m) => m.personelAdi), 80),
  netSalary: z.number().finite().min(0),
  extras: z.number().finite().min(0),
  /** Yemek kartı (Faz 5): Ayarlar'daki günlük tutar × gün, brütleştirilmez. Verilmezse geçerlilik ayındaki değer kalır */
  mealCard: z.boolean().optional(),
  /** Tam zamanlı ya da part-time (Faz 5); verilmezse değişmez, yeni kişide tam zamanlı */
  kind: z.enum(["full_time", "part_time"]).optional(),
  /** Part-time günlük ücret (₺; SGK brütleştirmesi yok). Verilmezse geçerlilik ayındaki değer kalır */
  dailyWage: z.number().finite().min(0).max(100_000).optional(),
  /**
   * Vardiya / hesap bağlantısı (Faz 5): panel hesabı ya da hesabı olmayan Vardiya adı ("n:<ad>"); ikisi birden olmaz.
   * null = bağlantıyı kaldır, verilmezse değişmez. Yalnız açık seçim: sunucu kendiliğinden bağlamaz
   */
  userId: z.number().int().positive().nullable().optional(),
  personRef: z.string().regex(PERSON_REF_PATTERN, zMetin(giderHata, (m) => m.vardiyaKisisiGecersizSayfayi)).nullable().optional(),
  /** Eski kullanım: false → geçen ay sonunda bitir, true → bitiş ayını kaldır. Yeni ekranlar endStaff kullanır. */
  active: z.boolean().optional(),
  /** İşe başladığı ay (null = baştan beri). Yeni kişide verilmezse geçerlilik ayı (varsayılan bu ay). */
  startMonth: zMonth.nullable().optional(),
  /** Maaş değişikliği hangi aydan itibaren; verilmezse opts.effectiveFrom, o da yoksa bu ay */
  effectiveFrom: zEffective.optional(),
  /** Çalıştığı şube (maaşı o şubenin gideri); verilmezse değişmez, yeni kişide seçili şube ("Tümü"de Tuzla) */
  branchId: z.string().max(24).optional(),
});
const staffSchema = z.array(staffRowSchema).max(200);

/**
 * Şubelerle sınırlı yönetici: verilen kişilerin hepsi onun şubelerinde mi (docs/ROLLER.md); değilse ret, metin kişiyi ve
 * şubesini söylemez. Öbür hesaplarda sorgu açmaz
 */
async function kisilerKapsamda(tx: Tx, ids: readonly number[], me: CurrentUser): Promise<void> {
  if (!kapsamliKisiOf(me) || !ids.length) return;
  for (const row of await tx.select({ branchId: s.staff.branchId }).from(s.staff).where(inArray(s.staff.id, [...ids]))) kapsamKaydiKapisi(row.branchId, me);
}

interface StaffChange {
  id: number;
  name: string;
  mode: ChangeMode;
  fromMonth: string | null;
}

/**
 * Personel listesini kaydeder. Net maaş / ek ödeme değişikliği varsayılan olarak bu aydan itibaren geçerlidir
 * (geçmiş aylar eski maaşla kalır); `effectiveFrom: "all"` bütün ayları düzeltir. Geçmiş bir ayın maaş
 * hesabına girmiş kişi silinemez: bitiş ayı (endStaff) verilmelidir. Kapanmış bir hesap kuralı sürümü 3 ayının personel
 * rakamını değiştirecek kayıt reddedilir (src/server/staff-legal-lock.ts; sürüm 1 ve 2 aylarında bugünkü gibi).
 * Şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız kendi şubelerinin kişilerini yazar ve siler, kişiyi yalnız kendi
 * şubelerinden birine alır.
 */
export async function saveStaff(
  rows: z.input<typeof staffSchema>,
  removedIds: number[] = [],
  opts: { effectiveFrom?: Effective } = {},
) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const data = staffSchema.parse(rows);
    const removed = z.array(z.number().int().positive()).max(200).parse(removedIds);
    const defaultEff = zEffective.optional().parse(opts.effectiveFrom);
    const cur = currentMonthTR();
    const db = getDb();
    const changes: StaffChange[] = [];
    /** Silinen kişilerin belge dosyaları: satırlar kişiyle birlikte gider (cascade), dosyalar işlemden sonra silinir */
    let docKeys: string[] = [];
    /** Yemek kartı işaretinin taşındığı sonraki sürümler (kişi adı, aylar; inceleme bulgusu 8) */
    const carried: { name: string; months: string[] }[] = [];
    // Şubeler işlemden önce doğrulanır; yeni kişinin şubesi verilmezse seçili fiziksel şube
    const branchOf = new Map<number, string>();
    for (const [i, r] of data.entries()) {
      if (r.branchId) kapsamYazimKapisi(r.branchId, me);
      const b = await checkedBranch(r.branchId, true);
      if (b) branchOf.set(i, b);
    }
    const newcomerBranch = data.some((r, i) => !r.id && !branchOf.has(i)) ? (await currentPhysicalBranch()).id : null;
    for (const r of data) {
      if (r.userId && r.personRef) throw new UserError(dilli(giderHata, (m) => m.hemPanelHesabiHem(r.name)));
    }
    await db.transaction(async (tx) => {
      // Bağlantı denetimi ve yazım aynı kilit altında: eşzamanlı ikinci kayıt öbürünün yazdığını görür (inceleme bulgusu 6)
      await lockStaffLinks(tx);
      // Sürüm 3 kapalı ay koruması: kişilerin kayıttan önceki hâli (kapalı ay yoksa null, denetim yok)
      const touched = [...new Set([...data.flatMap((r) => (r.id ? [r.id] : [])), ...removed])];
      await kisilerKapsamda(tx, touched, me);
      const lock = await legalLockBefore(tx, touched);
      const past = await dataMonths(tx, cur);
      const firstData = (await dataMonths(tx))[0] ?? null;
      // Bağlantılar (Faz 5): hesap var mı, hesabın şubesi satırın şubesi mi, aynı kişi aynı ayda iki satırda mı
      await checkStaffLinks(tx, data, removed, (i, before) => branchOf.get(i) ?? before ?? newcomerBranch!, cur);
      const advances = await advanceCounts(tx, removed);
      for (const id of removed) {
        const [row] = await tx.select().from(s.staff).where(eq(s.staff.id, id));
        if (!row) continue;
        await paraYazilir("/panel/personel", row.branchId);
        const used = staffUsedMonths(row, past);
        if (used.length) {
          throw new UserError(
            ikiDilde((dil) => giderHata(dil).maasHesabinaGirdiSilinirse(row.name, spanText(used, dil))),
          );
        }
        // Avans hareketleri kişiyle birlikte giderdi (docs/PERSONEL-BELGE.md › Avans): önce hareketler silinir ya da bitiş ayı girilir
        if (advances.get(id)) throw new UserError(dilli(giderHata, (m) => m.icinAvansHareketiVar(row.name)));
        docKeys = [...docKeys, ...(await staffDocKeys(tx, [id]))];
        await tx.delete(s.staff).where(eq(s.staff.id, id));
      }
      for (const [i, r] of data.entries()) {
        const eff = r.effectiveFrom ?? defaultEff ?? cur;
        if (!r.id) {
          const startMonth = r.startMonth !== undefined ? r.startMonth : eff === "all" ? null : eff;
          const endMonth = r.active === false ? shiftMonth(cur, -1) : null;
          await paraYazilir("/panel/personel", branchOf.get(i) ?? newcomerBranch);
          // Maaş şubenin para kaydıdır: şube satırı kilitli (K-05; Maaşlar yalnız Türk lirası şubede açık)
          await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branchOf.get(i) ?? newcomerBranch);
          const [created] = await tx
            .insert(s.staff)
            .values({
              name: r.name,
              netSalary: r.netSalary,
              extras: r.extras,
              mealCard: r.mealCard ?? false,
              kind: r.kind ?? "full_time",
              dailyWage: r.dailyWage ?? 0,
              userId: r.userId ?? null,
              personRef: r.personRef ?? null,
              sortOrder: i + 1,
              startMonth,
              endMonth,
              active: activeFromRange(endMonth, cur),
              branchId: branchOf.get(i) ?? newcomerBranch!,
            })
            .returning({ id: s.staff.id });
          touched.push(created.id);
          changes.push({ id: created.id, name: r.name, mode: "base", fromMonth: startMonth });
          continue;
        }
        const [before] = await tx.select().from(s.staff).where(eq(s.staff.id, r.id));
        if (!before) throw new UserError(dilli(giderHata, (m) => m.personelBulunamadiSayfayiYenileyin(r.name)));
        // Tür sürümlenmez (Faz 5): maaş hesabına girmiş satırın türü değişirse geçmiş aylar başka kuralla hesaplanırdı
        if (r.kind !== undefined && r.kind !== before.kind && staffUsedMonths(before, past).length) {
          throw new UserError(dilli(giderHata, (m) => m.calismaTuruDegismezGecmis(r.name)));
        }
        const set: Partial<typeof s.staff.$inferInsert> = {
          name: r.name,
          sortOrder: i + 1,
          ...(branchOf.has(i) ? { branchId: branchOf.get(i)! } : {}),
          ...(r.kind !== undefined ? { kind: r.kind } : {}),
          // Bağlantı: verilen değer (biri seçilince öteki boşalır); verilmezse değişmez
          ...(r.userId !== undefined || r.personRef !== undefined ? { userId: r.userId ?? null, personRef: r.personRef ?? null } : {}),
        };
        let startMonth = before.startMonth;
        let endMonth = before.endMonth;
        if (r.startMonth !== undefined) startMonth = r.startMonth;
        if (r.active !== undefined) {
          const nowActive = activeFromRange(endMonth, cur);
          if (r.active && !nowActive) endMonth = null;
          if (!r.active && nowActive) endMonth = shiftMonth(cur, -1);
        }
        if (startMonth && endMonth && endMonth < startMonth && r.startMonth !== undefined) {
          throw new UserError(ikiDilde((dil) => giderHata(dil).baslangicAyiBitisAyindan(r.name, ortakBicim(dil).monthLabel(endMonth))));
        }
        Object.assign(set, { startMonth, endMonth, active: activeFromRange(endMonth, cur) });

        // Maaş: tabana mı, sürüme mi? (önceki aylar eski maaşla kalsın). Yemek kartı ve günlük ücret maaşla birlikte
        // sürümlenir (Faz 5); verilmezse geçerlilik ayındaki değer kalır
        const versions = await tx.select().from(s.staffVersions).where(eq(s.staffVersions.staffId, r.id));
        const atEff = eff === "all" ? before : ([...versions].sort((a, b) => b.fromMonth.localeCompare(a.fromMonth)).find((v) => v.fromMonth <= eff) ?? before);
        const pay = (x: { netSalary: number; extras: number; mealCard: boolean; dailyWage: number }) => ({ netSalary: x.netSalary, extras: x.extras, mealCard: x.mealCard, dailyWage: x.dailyWage });
        const next = { netSalary: r.netSalary, extras: r.extras, mealCard: r.mealCard ?? atEff.mealCard, dailyWage: r.dailyWage ?? atEff.dailyWage };
        const equalPay = (a: ReturnType<typeof pay>, b: ReturnType<typeof pay>) =>
          same(a.netSalary, b.netSalary) && same(a.extras, b.extras) && a.mealCard === b.mealCard && same(a.dailyWage, b.dailyWage);
        const echoesBase = r.effectiveFrom === undefined && defaultEff === undefined && echoOfBase(pay(before), versions, next, equalPay);
        const plan = echoesBase ? ({ action: "none" } as const) : planVersionChange({
          base: pay(before),
          versions,
          next,
          effectiveFrom: eff,
          startMonth,
          firstDataMonth: firstData,
          equal: equalPay,
        });
        // Maaşa dokunan değişiklik (tutar, şube, çalışma türü, başlangıç ya da bitiş ayı) kişinin eski ve yeni şubesinin para
        // biriminde gösterilebilmeli (P3); ad ve sıra serbest: "Tümü"de liste bütün olarak kaydedilir
        const moved = branchOf.has(i) && branchOf.get(i) !== before.branchId;
        if (plan.action !== "none" || moved || startMonth !== before.startMonth || endMonth !== before.endMonth || (r.kind !== undefined && r.kind !== before.kind)) {
          await paraYazilir("/panel/personel", before.branchId, branchOf.get(i));
        }
        // Başka şubeye taşınan kişi o şubenin para kaydı olur: şube satırı kilitli (K-05)
        if (moved) await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branchOf.get(i));
        let mode: ChangeMode = "none";
        let fromMonth: string | null = null;
        if (plan.action === "base") {
          Object.assign(set, next);
          if (plan.clearVersions) await tx.delete(s.staffVersions).where(eq(s.staffVersions.staffId, r.id));
          mode = "base";
          fromMonth = eff === "all" ? null : eff;
        } else if (plan.action === "upsert") {
          await tx
            .insert(s.staffVersions)
            .values({ staffId: r.id, fromMonth: plan.fromMonth, ...next })
            .onConflictDoUpdate({ target: [s.staffVersions.staffId, s.staffVersions.fromMonth], set: next });
          mode = "version";
          fromMonth = plan.fromMonth;
        } else if (plan.action === "delete") {
          // Bir önceki ayın değerine dönüldü: o aydaki değişiklik gereksiz
          await tx.delete(s.staffVersions).where(and(eq(s.staffVersions.staffId, r.id), eq(s.staffVersions.fromMonth, plan.fromMonth)));
          mode = "version";
          fromMonth = plan.fromMonth;
        }
        // Yemek kartı "şu aydan itibaren" açılıp kapanınca önceden girilmiş sonraki sürümler (ör. planlı zam) eski işareti
        // taşıyordu: kart o ayda sessizce düşerdi. İşaret, sahibin ayrıca değiştirdiği ilk sürüme kadar taşınır
        if (eff !== "all") {
          const carry = mealCardCarry(versions, eff, atEff.mealCard, next.mealCard);
          if (carry.length) {
            await tx.update(s.staffVersions).set({ mealCard: next.mealCard }).where(inArray(s.staffVersions.id, carry.map((v) => v.id)));
            carried.push({ name: r.name, months: carry.map((v) => v.fromMonth) });
          }
        }
        await tx.update(s.staff).set(set).where(eq(s.staff.id, r.id));
        if (mode !== "none") changes.push({ id: r.id, name: r.name, mode, fromMonth });
      }
      // Yazılanlar kapanmış bir sürüm 3 ayının personel rakamını değiştiriyorsa işlem geri alınır
      await assertLegalClosedKept(tx, lock, touched);
    });
    // Silinen kişilerin belge dosyaları (satırlar gitti; silinemezse günlüğe yazılır, kayıt bozulmaz)
    await dropStaffDocFiles(docKeys);
    const changed = changes.filter((c) => c.mode === "version" && c.fromMonth);
    const added = changes.filter((c) => !data.some((r) => r.id === c.id) && c.fromMonth);
    const message =
      [
        changed.length ? soz.maasDegisikligiItibariylaGecerli(spanText(changed.map((c) => c.fromMonth!), dil)) : "",
        added.length ? soz.itibariylaMaasHesabinaGirer(added.map((c) => c.name).join(", "), spanText(added.map((c) => c.fromMonth!), dil)) : "",
        ...carried.map(
          (c) =>
            soz.yemekKartiSonrakiMaas(carried.length > 1 ? `${c.name}: ` : "", c.months.length > 1 ? soz.degisikliklerine : soz.degisikligine, c.months.map((x) => ortakBicim(dil).monthLabel(x)).join(", ")),
        ),
      ]
        .filter(Boolean)
        .join(" ") || null;
    await logActivity(
      me,
      "Personel güncellendi",
      [
        data
          .map((r) => `${r.name} ${r.kind === "part_time" ? `günlük ${tl(r.dailyWage ?? 0)}` : tl(r.netSalary)}${r.mealCard ? " + yemek kartı" : ""}${r.userId ? " · hesaba bağlı" : r.personRef ? " · Vardiya adına bağlı" : ""}`)
          .join(", "),
        ...changes.filter((c) => c.mode !== "none").map((c) => `${c.name}: ${c.mode === "version" ? `${monthLabel(c.fromMonth!)} itibarıyla` : "bütün aylar"}`),
        removed.length ? `${removed.length} kişi silindi` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    refresh();
    return { changes, message };
  });
}

/**
 * Maaş satırlarının Vardiya / hesap bağlantısı (Faz 5; src/lib/staff-link.ts): seçilen hesap var mı ve şubesine kilitliyse
 * satırın şubesi mi; aynı şubede aynı hesap ya da aynı Vardiya adı aralığı çakışan iki satıra bağlanmış mı. Kayıttaki
 * yeni değerlerle (silinenler hariç) denetlenir. Dışa açılmaz ("use server" dosyasının her dışa verdiği bir uçtur)
 */
async function checkStaffLinks(
  tx: Tx,
  data: z.infer<typeof staffSchema>,
  removed: number[],
  branchFor: (index: number, before: string | null) => string,
  cur: string,
): Promise<void> {
  if (!data.some((r) => r.userId || r.personRef)) return;
  const userIds = [...new Set(data.flatMap((r) => (r.userId ? [r.userId] : [])))];
  const users = userIds.length ? await tx.select({ id: s.users.id, name: s.users.name, branchId: s.users.branchId, secilebilir: secilebilirHesap() }).from(s.users).where(inArray(s.users.id, userIds)) : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  const stored = await tx.select().from(s.staff);
  const byId = new Map(stored.map((x) => [x.id, x]));
  const rows: LinkRow[] = [];
  // Bağlantısı bu kayıtta değişen satırlar önce denetlenir: ret metni yeni seçilen satırı adlandırsın
  const changed = new Set<number>();
  for (const [i, r] of data.entries()) {
    const before = r.id ? byId.get(r.id) : undefined;
    const branch = branchFor(i, before?.branchId ?? null);
    const keep = r.userId === undefined && r.personRef === undefined;
    const userId = keep ? (before?.userId ?? null) : (r.userId ?? null);
    const personRef = keep ? (before?.personRef ?? null) : (r.personRef ?? null);
    if (userId !== null && !keep) {
      const u = userById.get(userId);
      // Şubelerle sınırlı yönetici yeni bağlantıyı yalnız listesindeki hesaba kurar (loadStaffLinkOptions ile aynı koşul)
      if (!u || (!u.secilebilir && userId !== (before?.userId ?? null))) throw new UserError(dilli(giderHata, (m) => m.secilenPanelHesabiBulunamadi(r.name)));
      if (u.branchId && u.branchId !== branch) throw new UserError(dilli(giderHata, (m) => m.hesabiBaskaBirSubeye(r.name, u.name)));
    }
    const startMonth = r.startMonth !== undefined ? r.startMonth : before ? before.startMonth : (r.effectiveFrom ?? cur) === "all" ? null : (r.effectiveFrom ?? cur);
    const endMonth = before ? before.endMonth : r.active === false ? shiftMonth(cur, -1) : null;
    if (!keep && (userId !== (before?.userId ?? null) || personRef !== (before?.personRef ?? null))) changed.add(i);
    rows.push({ id: r.id, name: r.name, branchId: branch, userId, personRef, startMonth, endMonth });
  }
  const others: LinkRow[] = stored
    .filter((x) => !removed.includes(x.id) && !data.some((r) => r.id === x.id))
    .map((x) => ({ id: x.id, name: x.name, branchId: x.branchId, userId: x.userId, personRef: x.personRef, startMonth: x.startMonth, endMonth: x.endMonth }));
  const order = [...rows.keys()].sort((a, b) => Number(changed.has(b)) - Number(changed.has(a)));
  for (const i of order) {
    if (linkConflict(rows[i], [...others, ...rows.filter((_, j) => j !== i)], "tr")) throw new UserError(ikiDilde((dil) => linkConflict(rows[i], [...others, ...rows.filter((_, j) => j !== i)], dil) ?? ""));
  }
}

/** Personelin maaş hesabına girdiği kapanmış veri ayları (doluysa silinemez; saveStaff ve staffDeleteBlockers aynı kural) */
function staffUsedMonths(row: { startMonth: string | null; endMonth: string | null; active: boolean }, closedMonths: string[]): string[] {
  return closedMonths.filter((m) => inRange(row, m));
}

/** Verilen personelden silinemeyecek olanlar ve nedeni (silme düğmesi pencere açılmadan "Durdur" önerebilsin) */
export async function staffDeleteBlockers(ids: number[]) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    await requireAdmin("sube");
    const list = z.array(z.number().int().positive()).max(500).parse(ids);
    if (!list.length) return {} as Record<number, string>;
    const cur = currentMonthTR();
    const db = getDb();
    return db.transaction(async (tx) => {
      // Şubelerle sınırlı yöneticide yalnız kendi şubelerinin kişileri; öbür hesaplarda koşul yok
      const rows = await tx.select().from(s.staff).where(and(inArray(s.staff.id, list), branchWhere(s.staff.branchId, ALL_BRANCHES)));
      const past = await dataMonths(tx, cur);
      const out: Record<number, string> = {};
      const advances = await advanceCounts(tx, list);
      for (const row of rows) {
        const used = staffUsedMonths(row, past);
        if (used.length) out[row.id] = soz.maasHesabinaGirdi(spanText(used, dil));
        else if (advances.get(row.id)) out[row.id] = soz.avansHareketiVar;
      }
      return out;
    });
  });
}

/**
 * Personelin son çalıştığı ayı girer (o aydan sonra maaş hesabına girmez). null = bitiş ayını kaldır (yeniden başladı).
 */
export async function endStaff(id: number, lastMonth: string | null) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const sid = z.number().int().positive().parse(id);
    const last = lastMonth === null ? null : zMonth.parse(lastMonth);
    const cur = currentMonthTR();
    const db = getDb();
    const row = await db.transaction(async (tx) => {
      // Bağlantı denetimi ve yazım saveStaff'la aynı kilit altında (lockStaffLinks, inceleme bulgusu 6)
      await lockStaffLinks(tx);
      await kisilerKapsamda(tx, [sid], me);
      const lock = await legalLockBefore(tx, [sid]);
      const [row] = await tx.select().from(s.staff).where(eq(s.staff.id, sid));
      if (!row) throw new UserError(dilli(giderHata, (m) => m.personelBulunamadi));
      await paraYazilir("/panel/personel", row.branchId);
      if (last && row.startMonth && last < row.startMonth) {
        throw new UserError(ikiDilde((dil) => giderHata(dil).bitisAyiBaslangicAyindan(ortakBicim(dil).monthLabel(row.startMonth ?? ""))));
      }
      // Bağlı satırın aralığı uzayınca aynı kişiye bağlı başka bir satırla çakışmasın (Faz 5; src/lib/staff-link.ts)
      if (row.userId !== null || row.personRef !== null) {
        const others = await tx.select().from(s.staff).where(ne(s.staff.id, sid));
        if (linkConflict({ ...row, endMonth: last }, others, "tr")) throw new UserError(ikiDilde((dil) => linkConflict({ ...row, endMonth: last }, others, dil) ?? ""));
      }
      await tx.update(s.staff).set({ endMonth: last, active: activeFromRange(last, cur) }).where(eq(s.staff.id, sid));
      // Bitiş ayı kapanmış sürüm 3 ayını aralıktan çıkarıyor ya da içine alıyorsa reddedilir (staff-legal-lock.ts)
      await assertLegalClosedKept(tx, lock, [sid]);
      return row;
    });
    const message = last
      ? soz.sonundaAyrildiVeSonrasinda(row.name, ortakBicim(dil).monthLabel(last), ortakBicim(dil).monthLabel(shiftMonth(last, 1)))
      : soz.yenidenAktifBitisAyi(row.name);
    await logActivity(me, last ? "Personel bitiş ayı" : "Personel yeniden aktif", `${row.name}${last ? `: son ay ${monthLabel(last)}` : ""}`);
    refresh();
    return { endMonth: last, message };
  });
}

// ---------------------------------------------------------------- Asistanın dar personel yolları (AS1-5)
//
// Asistanın personel kartları (docs/ASISTAN-ISLEMLER.md § 2.6) saveStaff'ı çağırmaz: o bütün listeyi yazar (sıra, bağlantı,
// silme) ve 'all' geçmişi değiştirir. Bu üç eylem TEK kişiye dokunur, öteki satırlara ve kişinin adına, şubesine,
// bağlantısına, başlangıç ve bitiş ayına dokunmaz. Yetki, ekran, para, kilit ve sürüm 3 koruması saveStaff'ınkiyle aynı;
// ayrıca dokunduğu ay kapalıysa (dönem kapanışı) yazılmaz. Ekranın kendisi bunları kullanmaz.

/** Yazımın ücretini değiştirdiği kapalı aylar varsa kapalı ay reddi (kapanışla sıraya girerek okunur) */
async function assertPayMonthsOpen(tx: Tx, months: readonly string[]): Promise<void> {
  if (!months.length) return;
  const closed = new Set(await closedMonthsLocked(tx));
  const hit = months.filter((m) => closed.has(m));
  if (hit.length) await assertPeriodOpen(tx, null, hit.map((m) => `${m}-01`));
}

/** Aydan bu aya kadar (en çok son 10 yıl): kapalı ay denetiminin aralığı (kapanan ay geçmiştedir) */
function monthsUntilNow(from: string, cur: string): string[] {
  const out: string[] = [];
  const floor = shiftMonth(cur, -119);
  for (let m = from > floor ? from : floor; m <= cur; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

const hireSchema = z.object({
  name: zText(dilli(giderHata, (m) => m.personelAdi), 80),
  kind: z.enum(["full_time", "part_time"]),
  netSalary: z.number().finite().min(0).max(10_000_000),
  extras: z.number().finite().min(0).max(10_000_000),
  mealCard: z.boolean(),
  dailyWage: z.number().finite().min(0).max(100_000),
  startMonth: zMonth,
  branchId: z.string().min(1).max(24),
});

/**
 * İşe giriş (asistanın kartı, AS1-5): tek yeni maaş satırı, verilen şubede ve başlangıç ayından itibaren; listenin sonuna
 * eklenir (öteki satırların sırası değişmez). Vardiya / hesap bağlantısı kurulmaz (Maaşlar ekranından). Başlangıç ayından bu
 * aya kadar kapalı ay varsa yazılmaz. Geri alması ekrandan (Maaşlar › kişi › Sil): asistan silmez
 */
export async function hireStaff(input: z.input<typeof hireSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const data = hireSchema.parse(input);
    kapsamYazimKapisi(data.branchId, me);
    const branch = await checkedBranch(data.branchId, true);
    if (!branch) throw new UserError(BRANCH_REQUIRED);
    await paraYazilir("/panel/personel", branch);
    const cur = currentMonthTR();
    const created = await getDb().transaction(async (tx) => {
      await lockStaffLinks(tx);
      // Maaş şubenin para kaydıdır: şube satırı kilitli (K-05; Maaşlar yalnız Türk lirası şubede açık)
      await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branch);
      await assertPayMonthsOpen(tx, monthsUntilNow(data.startMonth, cur));
      const [last] = await tx.select({ n: s.staff.sortOrder }).from(s.staff).orderBy(desc(s.staff.sortOrder)).limit(1);
      const [row] = await tx
        .insert(s.staff)
        .values({
          name: data.name,
          netSalary: data.kind === "full_time" ? data.netSalary : 0,
          extras: data.extras,
          mealCard: data.mealCard,
          kind: data.kind,
          dailyWage: data.kind === "part_time" ? data.dailyWage : 0,
          userId: null,
          personRef: null,
          sortOrder: (last?.n ?? 0) + 1,
          startMonth: data.startMonth,
          endMonth: null,
          active: true,
          branchId: branch,
        })
        .returning({ id: s.staff.id });
      return row;
    });
    const pay = data.kind === "part_time" ? `günlük ${tl(data.dailyWage)}` : tl(data.netSalary); // dil-sabit: işlem geçmişi Türkçe
    await logActivity(me, "Personel eklendi", `${data.name} ${pay}${data.mealCard ? " + yemek kartı" : ""} · ${monthLabel(data.startMonth)} itibarıyla`);
    refresh();
    return { id: created.id, message: `${data.name} ${monthLabel(data.startMonth)} itibarıyla maaş hesabına girer.` }; // dil-sabit: asistan kartının iletisi
  });
}

const payValues = z.object({ netSalary: z.number().finite().min(0), extras: z.number().finite().min(0), mealCard: z.boolean(), dailyWage: z.number().finite().min(0).max(100_000) });
const payTimelineSchema = z.object({ base: payValues, versions: z.array(payValues.extend({ fromMonth: zMonth })).max(240) });

const payChangeSchema = z.object({
  id: z.number().int().positive(),
  month: zMonth,
  onlyMonth: z.boolean(),
  netSalary: z.number().finite().min(0).max(10_000_000).optional(),
  extras: z.number().finite().min(0).max(10_000_000).optional(),
  dailyWage: z.number().finite().min(0).max(100_000).optional(),
  /** Kartın gördüğü çizelge: şimdiki farklıysa yazılmaz (bayat) */
  seen: payTimelineSchema,
});

/** Kişinin şimdiki ücret çizelgesi (işlemin içinden) */
async function storedPay(tx: Tx, id: number) {
  const [row] = await tx.select().from(s.staff).where(eq(s.staff.id, id));
  if (!row) throw new UserError(dilli(giderHata, (m) => m.personelBulunamadiSayfayiYenileyin2));
  kapsamKaydiKapisi(row.branchId);
  const versions = await tx.select().from(s.staffVersions).where(eq(s.staffVersions.staffId, id));
  return { row, timeline: timelineOf(row, versions) };
}

/** Çizelgeyi yazar: taban ve sürümler hedefteki gibi olur (yalnız bu kişinin satırı ve sürümleri) */
async function writePay(tx: Tx, id: number, from: PayTimeline, to: PayTimeline): Promise<void> {
  if (!samePay(from.base, to.base)) await tx.update(s.staff).set(payOf(to.base)).where(eq(s.staff.id, id));
  const keep = new Set(to.versions.map((v) => v.fromMonth));
  const gone = from.versions.filter((v) => !keep.has(v.fromMonth)).map((v) => v.fromMonth);
  if (gone.length) await tx.delete(s.staffVersions).where(and(eq(s.staffVersions.staffId, id), inArray(s.staffVersions.fromMonth, gone)));
  for (const v of to.versions) {
    const old = from.versions.find((x) => x.fromMonth === v.fromMonth);
    if (old && samePay(old, v)) continue;
    await tx
      .insert(s.staffVersions)
      .values({ staffId: id, fromMonth: v.fromMonth, ...payOf(v) })
      .onConflictDoUpdate({ target: [s.staffVersions.staffId, s.staffVersions.fromMonth], set: payOf(v) });
  }
}

/**
 * Kişinin aralığındaki aylardan ücreti değişenler (kapalı ay denetimi). Taban yalnız başlangıç ayı olan kişide değişir
 * (src/lib/staff-pay.ts); başlangıç ayı boşsa fark ilk sürümün ayından önce olamaz (taban yine de farklıysa son 10 yıl)
 */
function payChangedMonths(row: { startMonth: string | null; endMonth: string | null }, a: PayTimeline, b: PayTimeline, cur: string): string[] {
  const firstVersion = [...a.versions, ...b.versions].map((v) => v.fromMonth).sort()[0];
  const from = row.startMonth ?? (samePay(a.base, b.base) ? (firstVersion ?? cur) : shiftMonth(cur, -119));
  return changedPayMonths(a, b, monthsUntilNow(from, cur).filter((m) => inRange(row, m)));
}

/**
 * Ücret değişikliği (asistanın kartı, AS1-5): TEK kişinin net maaşı, günlük ücreti ya da ek ödemesi bir aydan itibaren ya
 * da yalnız o ay (src/lib/staff-pay.ts › payTimelineChange; Maaşlar ekranının "şu aydan itibaren" kuralı, hiçbir zaman
 * "bütün aylar"). Kartın gördüğü çizelge değiştiyse yazılmaz. Döner: önceki ve sonraki çizelge (kartın Geri al'ı)
 */
export async function setStaffPay(input: z.input<typeof payChangeSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const data = payChangeSchema.parse(input);
    if (data.netSalary === undefined && data.extras === undefined && data.dailyWage === undefined) throw new UserError(dilli(giderHata, (m) => m.degisecekTutarYok));
    const cur = currentMonthTR();
    const out = await getDb().transaction(async (tx) => {
      await lockStaffLinks(tx);
      const lock = await legalLockBefore(tx, [data.id]);
      const { row, timeline } = await storedPay(tx, data.id);
      await paraYazilir("/panel/personel", row.branchId);
      if (!sameTimeline(timeline, data.seen)) throw new UserError(dilli(giderHata, (m) => m.maasiBuAradaDegisti(row.name)));
      if (!inRange(row, data.month)) throw new UserError(ikiDilde((dil) => giderHata(dil).ayindaCalismiyorBaslangicYa(row.name, ortakBicim(dil).monthLabel(data.month))));
      if ((row.kind === "part_time" && data.netSalary !== undefined) || (row.kind !== "part_time" && data.dailyWage !== undefined)) {
        throw new UserError(dilli(giderHata, (m) => `${row.name}: ${row.kind === "part_time" ? m.partTimeCalisiyorNet : m.tamZamanliCalisiyorGunluk}`));
      }
      const next = payTimelineChange(timeline, {
        month: data.month,
        onlyMonth: data.onlyMonth,
        pay: { netSalary: data.netSalary, extras: data.extras, dailyWage: data.dailyWage },
        startMonth: row.startMonth,
      });
      if (sameTimeline(timeline, next)) throw new UserError(dilli(giderHata, (m) => m.ucretZatenBuDegisiklik(row.name)));
      await assertPayMonthsOpen(tx, payChangedMonths(row, timeline, next, cur));
      await writePay(tx, data.id, timeline, next);
      // Yazılanlar kapanmış bir sürüm 3 ayının personel rakamını değiştiriyorsa işlem geri alınır
      await assertLegalClosedKept(tx, lock, [data.id]);
      return { name: row.name, before: timeline, after: next };
    });
    const span = data.onlyMonth ? `yalnız ${monthLabel(data.month)}` : `${monthLabel(data.month)} itibarıyla`; // dil-sabit: işlem geçmişi Türkçe
    const now = payAt(out.after, data.month);
    await logActivity(me, "Maaş değişikliği", `${out.name}: ${span} · ${data.dailyWage !== undefined ? `günlük ${tl(now.dailyWage)}` : tl(now.netSalary)}${data.extras !== undefined ? ` + ek ${tl(now.extras)}` : ""}`);
    refresh();
    return {
      before: out.before,
      after: out.after,
      message: data.onlyMonth
        ? `${out.name}: ücret yalnız ${monthLabel(data.month)} için değişti; ${monthLabel(shiftMonth(data.month, 1))} ve sonrası eski tutarla kaldı.` // dil-sabit: asistan kartının iletisi
        : `${out.name}: ücret ${monthLabel(data.month)} itibarıyla değişti; önceki aylar eski tutarla kaldı.`, // dil-sabit: asistan kartının iletisi
    };
  });
}

const payRestoreSchema = z.object({ id: z.number().int().positive(), expected: payTimelineSchema, restore: payTimelineSchema });

/**
 * Asistanın ücret kartının Geri al'ı (AS1-5): kişinin çizelgesi kartın yazdığıysa (`expected`) önceki hâline (`restore`) döner;
 * bu arada değiştiyse dokunulmaz. setStaffPay'in denetimleriyle (kapalı ay, sürüm 3, para)
 */
export async function restoreStaffPay(input: z.input<typeof payRestoreSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const data = payRestoreSchema.parse(input);
    const cur = currentMonthTR();
    const name = await getDb().transaction(async (tx) => {
      await lockStaffLinks(tx);
      const lock = await legalLockBefore(tx, [data.id]);
      const { row, timeline } = await storedPay(tx, data.id);
      await paraYazilir("/panel/personel", row.branchId);
      if (!sameTimeline(timeline, data.expected)) throw new UserError(dilli(giderHata, (m) => m.maasiBuAradaYeniden(row.name)));
      const target = timelineOf(data.restore.base, data.restore.versions);
      if (sameTimeline(timeline, target)) return row.name;
      await assertPayMonthsOpen(tx, payChangedMonths(row, timeline, target, cur));
      await writePay(tx, data.id, timeline, target);
      await assertLegalClosedKept(tx, lock, [data.id]);
      return row.name;
    });
    await logActivity(me, "Maaş değişikliği geri alındı", name);
    refresh();
    return { message: `${name}: ücret değişikliği geri alındı; önceki tutarlar geçerli.` }; // dil-sabit: asistan kartının iletisi
  });
}

/**
 * Bir maaş değişikliğini geri alır (o aydan itibaren bir önceki tutar geçerli olur). Değişiklik yemek kartını açıp
 * kapattıysa saveStaff'ın sonraki sürümlere taşıdığı işaret de geri alınır (inceleme bulgusu LM-4 2. tur, 3): taşımanın
 * tersi aynı kuralla (mealCardCarry), sahibin işareti ayrıca değiştirdiği ilk sürümde durur
 */
export async function deleteStaffVersion(versionId: number) {
  return attempt(async () => {
    const dil = await istekDili();
    const me = await requireAdmin("sube");
    await ekranAcikOlmali("/panel/personel");
    const vid = z.number().int().positive().parse(versionId);
    const db = getDb();
    const { v, row, prev, uncarried } = await db.transaction(async (tx) => {
      const [v] = await tx.select().from(s.staffVersions).where(eq(s.staffVersions.id, vid));
      if (!v) throw new UserError(dilli(giderHata, (m) => m.degisiklikBulunamadiSayfayiYenileyin));
      const lock = await legalLockBefore(tx, [v.staffId]);
      const [row] = await tx.select().from(s.staff).where(eq(s.staff.id, v.staffId));
      kapsamKaydiKapisi(row?.branchId, me);
      await paraYazilir("/panel/personel", row?.branchId);
      const others = (await tx.select().from(s.staffVersions).where(eq(s.staffVersions.staffId, v.staffId))).filter((x) => x.id !== vid);
      const prev = latestBefore(others, v.fromMonth) ?? row;
      const uncarried = prev ? mealCardCarry(others, v.fromMonth, v.mealCard, prev.mealCard) : [];
      await tx.delete(s.staffVersions).where(eq(s.staffVersions.id, vid));
      if (uncarried.length) await tx.update(s.staffVersions).set({ mealCard: prev!.mealCard }).where(inArray(s.staffVersions.id, uncarried.map((x) => x.id)));
      // Geri alınan maaş kapanmış bir sürüm 3 ayında ya da onun yıl içi matrahında geçerliyse reddedilir
      await assertLegalClosedKept(tx, lock, [v.staffId]);
      return { v, row, prev, uncarried };
    });
    const yazi = (d: Dil) => {
      const soz = giderHata(d);
      return [
      soz.degisikligiGeriAlindiO(row?.name ?? soz.personel, ortakBicim(d).monthLabel(v.fromMonth), bicim(d).tl(prev?.netSalary ?? 0)),
      uncarried.length
        ? soz.yemekKartiSonrakiMaasDe(uncarried.length > 1 ? soz.degisikliklerinden : soz.degisikliginden, uncarried.map((x) => ortakBicim(d).monthLabel(x.fromMonth)).join(", "))
        : "",
      ]
        .filter(Boolean)
        .join(" ");
    };
    await logActivity(me, "Maaş değişikliği geri alındı", yazi("tr"));
    refresh();
    return { message: yazi(dil) };
  });
}

const rateSchema = z
  .object({ isciSgk: zRate, isciIssizlik: zRate, isverenSgk: zRate, isverenIssizlik: zRate })
  // brüt = net ÷ (1 − işçi kesintileri): toplam %100'e ulaşırsa brüt maaş sonsuz / negatif olur
  .refine((r) => r.isciSgk + r.isciIssizlik < 1, zMetin(giderHata, (m) => m.isciKesintileriToplami100));

/**
 * Dört SGK oranı, seçilen aydan itibaren ya da yalnız o ay (docs/AYARLAR.md; verilmezse bu aydan itibaren): önceki aylar
 * kendi oranıyla kalır. Değişmeyen oran yazılmaz; değiştirdiği aylardan biri kapalıysa hiçbiri yazılmaz
 */
export async function saveStaffRates(input: z.input<typeof rateSchema>, effective?: z.input<typeof zSettingEffective>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await ekranAcikOlmali("/panel/personel");
    const data = rateSchema.parse(input);
    const eff = zSettingEffective.parse(effective ?? { mode: "from", month: currentMonthTR() });
    const db = getDb();
    const changes = await db.transaction(async (tx) => {
      const out: string[] = [];
      for (const key of ["isciSgk", "isciIssizlik", "isverenSgk", "isverenIssizlik"] as const) {
        const done = await applySettingChange(tx, { key, value: data[key], month: eff.month, mode: eff.mode, by: me.name });
        if (done) out.push(done.text);
      }
      return out;
    });
    if (changes.length) {
      await logActivity(me, "SGK oranları", changes.join(", "));
      refresh();
    }
    return { changes };
  });
}

// ---------------------------------------------------------------- Sabit giderler

const fixedSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: zText(dilli(giderHata, (m) => m.giderAdi), 120),
  section: z.enum(["personel", "faturalar", "kira", "genel"]),
  period: z.enum(["aylik", "gunluk", "haftalik", "yillik"]),
  amount: z.number().finite().min(0),
  /**
   * Faturadaki KDV (yalnız nakit planı; gelir-gider KDV hariç kalır). Verilmezse değişmez (yeni kalemde bölümün
   * varsayılanı); null bölümün varsayılanına döndürür
   */
  vatRate: z
    .number()
    .refine((v) => FIXED_VAT_RATES.some((r) => Math.abs(r.value - v) < 1e-9), zMetin(giderHata, (m) => m.kdvOrani01))
    .nullable()
    .optional(),
  note: zOptText(1000),
  /** Eski kullanım: false → geçen ay sonunda bitir, true → bitiş ayını kaldır. Yeni ekranlar endFixedExpense kullanır. */
  active: z.boolean().optional(),
  /** Tutar / dönem değişikliği hangi aydan itibaren ("all" = bütün aylar, düzeltme). Varsayılan bu ay. */
  effectiveFrom: zEffective.optional(),
  /** Kalemin başladığı ay (null = baştan beri). Yeni kalemde verilmezse geçerlilik ayı (varsayılan bu ay). */
  startMonth: zMonth.nullable().optional(),
  /** Kira: resmi (sözleşmedeki) aylık kira ve brüt / net (yalnız kira bölümünde; verilmezse değişmez) */
  officialAmount: z.number().finite().positive().max(1e9).nullable().optional(),
  officialBasis: z.enum(["brut", "net"]).nullable().optional(),
  /**
   * Kira: ev sahibi şahıs mı şirket mi (Faz 5; yalnız kira bölümünde, verilmezse değişmez). Şahıs: KDV yok, stopaj resmi
   * kiradan; şirket: %20 KDV, stopaj yok
   */
  landlordType: z.enum(["sahis", "sirket"]).nullable().optional(),
  /**
   * Ödemeden kesilen stopaj ya da yurt dışı hizmet (yalnız nakit planı ve Ödemeler; src/lib/bordro/stopaj.ts). Verilmezse
   * değişmez; null kaldırır
   */
  taxWithholding: z.enum(WITHHOLDINGS).nullable().optional(),
  /** Açık güne göre oranla (verilmezse değişmez; yeni kalemde kira tam ay, ötekiler oranlı) */
  prorate: z.boolean().optional(),
  /**
   * Genel bakış'ın "Para nereye gitti?" grubu (DP7; kalem kartında seçilir). Verilmezse değişmez (yeni kalemde boş: addan
   * bulunur); null seçimi kaldırır (yine addan)
   */
  panelGroup: z.enum(["kira", "personel", "reklam", "diger"]).nullable().optional(),
  /**
   * Kalem kira stopajının kendisi mi (DP7; çift sayım uyarısı, tutar değişmez). Verilmezse değişmez (yeni kalemde boş: addan);
   * null seçimi kaldırır. Yabancı para birimli şubede işaretlenmez (Türkiye'nin vergisi)
   */
  rentStopajItem: z.boolean().nullable().optional(),
  /**
   * Şube (docs/SUBE.md): "isletme" (EXPENSE_SHARED) = işletme geneli, yalnız açıkça seçilince; verilmezse düzenlemede değişmez,
   * yeni kalemde seçili şube ("Tümü"de tek etkin fiziksel şube varsa o, birden çoksa red; Yeni kaydın şubesi)
   */
  branchId: z.string().max(24).nullable().optional(),
});

/**
 * Yalnız asistanın kartı gönderir (ekran göndermez). `gorulen`: kartın gördüğü kayıt, satır kilidi altında karşılaştırılır;
 * `tek`: yeni kayıt, aynısı bu arada açıldıysa ikincisi açılmaz
 */
const zGiderKarti = z.object({ gorulen: zGiderKaydi.optional(), tek: z.literal(true).optional() }).optional();

/** Kilitlenmiş satırın kaydı, sürümleriyle */
async function kilitliGider(tx: Tx, id: number): Promise<{ row: typeof s.fixedExpenses.$inferSelect; kayit: GiderKaydi }> {
  const [row] = await tx.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)).for("update");
  if (!row) throw new UserError(dilli(giderHata, (m) => m.giderBulunamadiSayfayiYenileyin));
  return { row, kayit: giderKaydi(row, await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, id))) };
}

/** Kalemin kapalı bir ayın hesabını değiştirecek değişikliği (bölüm, bitiş ayı) yazılmaz; yalnız asistanın kartında */
async function kapaliAyDegismez(tx: Tx, degisir: (month: string) => boolean): Promise<void> {
  const aylar = (await closedMonthsLocked(tx)).filter(degisir);
  if (aylar.length) throw new UserError(ikiDilde((dil) => giderHata(dil).kapaliAyDegisir(spanText(aylar, dil))));
}

/** Günlüğün stopaj notu: " · stopaj: Serbest meslek makbuzu", kaldırılınca " · stopaj yok"; verilmediyse boş */
function withholdingLog(w: z.infer<typeof fixedSchema>["taxWithholding"]): string {
  if (w === undefined) return "";
  return w === null || w === "yok" ? " · stopaj yok" : ` · stopaj: ${WITHHOLDING_OPTIONS.find((o) => o.value === w)?.label ?? w}`; // dil-sabit: işlem geçmişi Türkçe
}

/**
 * Sabit gideri kaydeder. Tutar ya da dönem değişirse varsayılan olarak bu aydan itibaren geçerlidir:
 * geçmiş aylar eski tutarla kalır. `effectiveFrom: "YYYY-MM"` başka bir ay, `"all"` bütün ayları düzeltir
 * (tabanı yeniden yazar, değişiklik geçmişini siler). Ad, bölüm ve not her zaman bütün aylar için değişir.
 */
export async function saveFixedExpense(input: z.input<typeof fixedSchema>, kart?: z.input<typeof zGiderKarti>) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    const me = await requireAdmin("sube");
    const { id, active, effectiveFrom, startMonth: startInput, officialAmount, officialBasis, landlordType, prorate, branchId: branchInput, ...data } = fixedSchema.parse(input);
    const { gorulen, tek } = zGiderKarti.parse(kart) ?? {};
    // Şubelerle sınırlı yönetici: kalem onun şubelerinden birinin; yazılacağı şube de (işletme geneli yalnız bütün Türk lirası
    // şubeleri onunsa)
    await kapsamKayitlariKapisi(getDb(), s.fixedExpenses, [id], me);
    kapsamYazimKapisi(giderSubesi(branchInput), me);
    const branchId = await checkedBranch(branchInput, false, !id);
    kapsamYazimKapisi(branchId, me);
    const branchSet = branchId !== undefined ? { branchId } : {};
    const [onceki] = id ? await getDb().select({ branchId: s.fixedExpenses.branchId }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)).limit(1) : [];
    // Sabit giderler P10b'den beri yabancı para birimli şubede de açık ("hazir"; P3'ün para kapısı reddetmez): kalemin
    // yazılacağı şube ve düzeltmede bugünkü şubesi seçimin para biriminde olmalı (Tuzla seçiliyken Kenya'nın kalemine lira,
    // Kenya seçiliyken Türkiye'nin ya da işletme genelinin kalemine şilin yazılmaz; şubeler arası taşıma da aynı para
    // biriminde). Kuruşsuz para biriminde (KES) küsurat reddedilir; Türkiye'ye özgü alanlar (ev sahibi, resmi kira, KDV,
    // ödemeden kesilen stopaj) yabancı şubenin kalemine yazılmaz
    const para = await ayniParaKaydi(branchId, onceki?.branchId);
    const yabanci = yabanciParada(para.birim);
    if (kesirAsar(data.amount, para)) throw new UserError(KESIRSIZ_TUTAR);
    if (yabanci && (officialAmount || landlordType || (data.taxWithholding && data.taxWithholding !== "yok") || (data.vatRate !== undefined && data.vatRate !== null) || data.rentStopajItem === true)) {
      throw new UserError(YABANCI_GIDER_ALANI);
    }
    // Resmi kira yalnız kira bölümünde (başka bölüme taşınınca silinir)
    const official =
      data.section !== "kira"
        ? { officialAmount: null, officialBasis: null }
        : officialAmount !== undefined
          ? { officialAmount, officialBasis: officialAmount ? (officialBasis ?? "brut") : null }
          : {};
    // Ev sahibi türü yalnız kira bölümünde (başka bölüme taşınınca silinir; Faz 5)
    const landlord = data.section !== "kira" ? { landlordType: null } : landlordType !== undefined ? { landlordType } : {};
    const prorateSet = prorate !== undefined ? { prorate } : {};
    const cur = currentMonthTR();
    const eff: Effective = effectiveFrom ?? cur;
    const db = getDb();
    type Result = {
      id: number;
      mode: ChangeMode;
      fromMonth: string | null;
      previous: { period: string; amount: number } | null;
      /** "Sabit giderlerden ekle" ile açılmış hatırlatıcılar: tutarı izleyenler ve elle yazılmış farklı tutarlar (E-46) */
      reminders: FollowResult;
      /** İşlem geçmişinin kart seçimleri notu (grup, kira stopajı kalemi; değiştiyse) */
      choices: string;
      /** Kartın yazdığı kayıt (Geri al bununla karşılaştırır); ekranda yok */
      kayit?: GiderKaydi;
    };
    const noReminders: Result["reminders"] = { updated: [], manual: [], later: [] };
    const result = await db.transaction(async (tx): Promise<Result> => {
      // Kalemin şubesi (yeni kalemde ya da taşınınca) satırı kilitli, para birimi kapının gördüğü (K-05)
      await paraKaydiKilidi(tx, para.birim, branchId);
      let mode: ChangeMode = "none";
      let fromMonth: string | null = null;
      let previous: Result["previous"] = null;
      if (!id) {
        if (tek) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`sabit-gider:${foldName(data.name)}`}))`);
          // para-kapsamı: yalnız ad, şube ve bitiş ayı okunur; tutar okunmaz
          const acik = await tx.select({ name: s.fixedExpenses.name, branchId: s.fixedExpenses.branchId, endMonth: s.fixedExpenses.endMonth }).from(s.fixedExpenses);
          if (acik.some((r) => foldName(r.name) === foldName(data.name) && r.branchId === (branchId ?? null) && activeFromRange(r.endMonth, cur))) {
            throw new UserError(dilli(giderHata, (m) => m.sabitGiderVar(data.name)));
          }
        }
        // para-kapsamı: yeni kalemin sıra numarası, tutar okunmaz
        const all = await tx.select({ o: s.fixedExpenses.sortOrder }).from(s.fixedExpenses);
        const startMonth = startInput !== undefined ? startInput : eff === "all" ? null : eff;
        const endMonth = active === false ? shiftMonth(cur, -1) : null;
        const [row] = await tx
          .insert(s.fixedExpenses)
          .values({
            ...data,
            ...official,
            ...landlord,
            ...branchSet,
            prorate: prorate ?? data.section !== "kira",
            startMonth,
            endMonth,
            active: activeFromRange(endMonth, cur),
            sortOrder: Math.max(0, ...all.map((r) => r.o)) + 1,
          })
          .returning({ id: s.fixedExpenses.id });
        return { id: row.id, mode: "base", fromMonth: startMonth, previous: null, reminders: noReminders, choices: fixedChoicesLog(null, data) };
      }
      if (gorulen) {
        const simdi = await kilitliGider(tx, id);
        if (!ayniGiderKaydi(simdi.kayit, gorulen)) throw new UserError(dilli(giderHata, (m) => m.sabitGiderDegisti));
        if (simdi.row.section !== data.section) await kapaliAyDegismez(tx, (m) => inRange(simdi.row, m));
      }
      const [before] = await tx.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id));
      if (!before) throw new UserError(dilli(giderHata, (m) => m.giderBulunamadiSayfayiYenileyin));
      const set: Partial<typeof s.fixedExpenses.$inferInsert> = {
        name: data.name,
        section: data.section,
        note: data.note,
        ...(data.vatRate !== undefined ? { vatRate: data.vatRate } : {}),
        ...(data.taxWithholding !== undefined ? { taxWithholding: data.taxWithholding } : {}),
        // Kart seçimleri (DP7): verilmezse değişmez
        ...(data.panelGroup !== undefined ? { panelGroup: data.panelGroup } : {}),
        ...(data.rentStopajItem !== undefined ? { rentStopajItem: data.rentStopajItem } : {}),
        ...official,
        ...landlord,
        ...prorateSet,
        ...branchSet,
      };
      const startMonth = startInput !== undefined ? startInput : before.startMonth;
      let endMonth = before.endMonth;
      if (active !== undefined) {
        const nowActive = activeFromRange(endMonth, cur);
        if (active && !nowActive) endMonth = null;
        if (!active && nowActive) endMonth = shiftMonth(cur, -1);
      }
      if (startInput !== undefined && startMonth && endMonth && endMonth < startMonth) {
        throw new UserError(ikiDilde((dil) => giderHata(dil).baslangicAyiBitisAyindanSonra(ortakBicim(dil).monthLabel(endMonth))));
      }
      Object.assign(set, { startMonth, endMonth, active: activeFromRange(endMonth, cur) });

      // Tutar / dönem: tabana mı, sürüme mi? (önceki aylar eski tutarla kalsın)
      const versions = await tx
        .select()
        .from(s.fixedExpenseVersions)
        .where(eq(s.fixedExpenseVersions.fixedExpenseId, id))
        .orderBy(asc(s.fixedExpenseVersions.fromMonth));
      // Yabancı para birimli şubenin kalemi kendi aylarıyla (dataMonths)
      const firstData = (await dataMonths(tx, undefined, branchId !== undefined ? branchId : before.branchId))[0] ?? null;
      const atFrom = eff === "all" ? before : ([...versions].reverse().find((v) => v.fromMonth <= eff) ?? before);
      const echoesBase =
        effectiveFrom === undefined && echoOfBase(
          { period: before.period, amount: before.amount },
          versions,
          { period: data.period, amount: data.amount },
          (a, b) => a.period === b.period && same(a.amount, b.amount),
        );
      const plan = echoesBase ? ({ action: "none" } as const) : planVersionChange({
        base: { period: before.period, amount: before.amount },
        versions,
        next: { period: data.period, amount: data.amount },
        effectiveFrom: eff,
        startMonth,
        firstDataMonth: firstData,
        equal: (a, b) => a.period === b.period && same(a.amount, b.amount),
      });
      if (plan.action !== "none") previous = { period: atFrom.period, amount: atFrom.amount };
      if (plan.action === "base") {
        Object.assign(set, { period: data.period, amount: data.amount });
        if (plan.clearVersions) await tx.delete(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, id));
        mode = "base";
        fromMonth = eff === "all" ? null : eff;
      } else if (plan.action === "upsert") {
        await tx
          .insert(s.fixedExpenseVersions)
          .values({ fixedExpenseId: id, fromMonth: plan.fromMonth, period: data.period, amount: data.amount })
          .onConflictDoUpdate({
            target: [s.fixedExpenseVersions.fixedExpenseId, s.fixedExpenseVersions.fromMonth],
            set: { period: data.period, amount: data.amount },
          });
        mode = "version";
        fromMonth = plan.fromMonth;
      } else if (plan.action === "delete") {
        await tx
          .delete(s.fixedExpenseVersions)
          .where(and(eq(s.fixedExpenseVersions.fixedExpenseId, id), eq(s.fixedExpenseVersions.fromMonth, plan.fromMonth)));
        mode = "version";
        fromMonth = plan.fromMonth;
      }
      await tx.update(s.fixedExpenses).set(set).where(eq(s.fixedExpenses.id, id));
      // Ödemeler'in hatırlatıcıları işletme geneli Türk lirasıdır: yabancı para birimli şubenin kalemi hatırlatıcıya bağlanmaz,
      // şilin tutarı lira hatırlatıcısına yazılmaz
      const reminders = yabanci
        ? noReminders
        : // para-ağacı: hatırlatıcılar (Ödemeler) işletme geneli Türk lirası; yabancı şubenin kalemi buraya girmez (üstteki koşul)
          await followFixedReminders(tx, before, versions, { ...before, ...set });
      return { id, mode, fromMonth, previous, reminders, choices: fixedChoicesLog(before, { ...before, ...set }), ...(gorulen ? { kayit: (await kilitliGider(tx, id)).kayit } : {}) };
    });
    const { mode, fromMonth } = result;
    const prevAmount = result.previous?.amount;
    const base =
      mode === "version" && fromMonth
        ? soz.itibariylaOncekiAylarDegismedi(ortakBicim(dil).monthLabel(fromMonth), ortakBicim(dil).paraBicimi(para.birim).tl(data.amount), prevAmount !== undefined ? soz.once(ortakBicim(dil).paraBicimi(para.birim).tl(prevAmount)) : "")
        : mode === "base" && id && effectiveFrom === "all"
          ? soz.butunAylardaOlarakDuzeltildi(ortakBicim(dil).paraBicimi(para.birim).tl(data.amount))
          : !id && fromMonth
            ? soz.itibariylaHesabaGirerOnceki(ortakBicim(dil).monthLabel(fromMonth))
            : null;
    // para-ağacı: hatırlatıcı cümlesi Ödemeler'in Türk lirası tutarıyla; yabancı şubenin kaleminde hatırlatıcı yok (boş döner)
    const reminderText = fixedReminderMessage(result.reminders, dil);
    const message = [base, reminderText].filter(Boolean).join(" ") || null;
    for (const u of result.reminders.updated) {
      await logActivity(me, "Hatırlatıcı tutarı sabit gidere uydu", `${u.title}: ${para.tl(u.from)} → ${u.to === null ? "tutar yazılmaz (Giderler'i izler)" : para.tl(u.to)}`);
    }
    await logActivity(
      me,
      id ? "Sabit gider düzenlendi" : "Sabit gider eklendi",
      `${data.name}: ${para.tl(data.amount)} (${data.period})${data.vatRate ? ` + %${Math.round(data.vatRate * 100)} KDV` : ""}${landlordType ? ` · ev sahibi ${landlordType === "sahis" ? "şahıs" : "şirket"}` : ""}${withholdingLog(data.taxWithholding)}${result.choices}${mode === "version" && fromMonth ? ` · ${monthLabel(fromMonth)} itibarıyla` : mode === "base" && id ? " · bütün aylar" : ""}`,
    );
    refresh();
    // Kimlik döner: istemci yeni ya da düzenlenen satırı listede vurgulayabilsin
    return { id: result.id, mode, fromMonth, message, reminders: result.reminders.updated.length, ...(result.kayit ? { kayit: result.kayit } : {}) };
  });
}

const giderGeriSchema = z.object({ id: z.number().int().positive(), beklenen: zGiderKaydi, eski: zGiderKaydi });

/**
 * Asistanın sabit gider kartının Geri al'ı (ekran çağırmaz): kalem kartın yazdığı gibiyse (`beklenen`) adı, bölümü, notu,
 * tutarı ve değişiklik geçmişi önceki hâline (`eski`) döner, izleyen hatırlatıcılar da. Bu arada değiştiyse dokunulmaz.
 * Başlangıç ve bitiş ayı, şube ve kiraya özgü alanlar yazılmaz: kart onları değiştirmez
 */
export async function restoreFixedExpense(input: z.input<typeof giderGeriSchema>) {
  return attempt(async () => {
    const dil = await istekDili();
    const me = await requireAdmin("sube");
    const { id, beklenen, eski } = giderGeriSchema.parse(input);
    await kapsamKayitlariKapisi(getDb(), s.fixedExpenses, [id], me);
    const para = await ayniParaKaydi(beklenen.branchId);
    if ([eski, ...eski.surumler].some((x) => x.amount < 0 || kesirAsar(x.amount, para))) throw new UserError(KESIRSIZ_TUTAR);
    const reminders = await getDb().transaction(async (tx) => {
      const { row, kayit } = await kilitliGider(tx, id);
      if (!ayniGiderKaydi(kayit, beklenen)) throw new UserError(dilli(giderHata, (m) => m.sabitGiderDegisti));
      if (row.section !== eski.section) await kapaliAyDegismez(tx, (m) => inRange(row, m));
      const surumler = await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, id)).orderBy(asc(s.fixedExpenseVersions.fromMonth));
      const set = { name: eski.name, section: eski.section, note: eski.note, period: eski.period, amount: eski.amount };
      await tx.update(s.fixedExpenses).set(set).where(eq(s.fixedExpenses.id, id));
      await tx.delete(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, id));
      if (eski.surumler.length) await tx.insert(s.fixedExpenseVersions).values(eski.surumler.map((v) => ({ fixedExpenseId: id, ...v })));
      if (yabanciParada(para.birim)) return null;
      // para-ağacı: hatırlatıcılar (Ödemeler) işletme geneli Türk lirası; yabancı şubenin kalemi buraya girmez (üstteki koşul)
      return followFixedReminders(tx, row, surumler, { ...row, ...set });
    });
    for (const u of reminders?.updated ?? []) {
      await logActivity(me, "Hatırlatıcı tutarı sabit gidere uydu", `${u.title}: ${para.tl(u.from)} → ${u.to === null ? "tutar yazılmaz (Giderler'i izler)" : para.tl(u.to)}`);
    }
    await logActivity(me, "Sabit gider değişikliği geri alındı", eski.name);
    refresh();
    // para-ağacı: hatırlatıcı cümlesi Ödemeler'in Türk lirası tutarıyla; yabancı şubenin kaleminde hatırlatıcı yok
    return { message: [giderHata(dil).sabitGiderGeriAlindi, reminders ? fixedReminderMessage(reminders, dil) : null].filter(Boolean).join(" ") };
  });
}

/**
 * Sabit giderin son geçerli ayını girer (o aydan sonra hesaba girmez, önceki aylar korunur).
 * null = bitiş ayını kaldır (yeniden başlat). `gorulen`: asistanın kartı gördüğü ayları verir (ekran vermez); bu arada
 * değiştiyse ya da kapalı bir ayın hesabı değişecekse yazılmaz.
 */
export async function endFixedExpense(id: number, lastMonth: string | null, gorulen?: { startMonth: string | null; endMonth: string | null }) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    const me = await requireAdmin("sube");
    const fid = z.number().int().positive().parse(id);
    const last = lastMonth === null ? null : zMonth.parse(lastMonth);
    const cur = currentMonthTR();
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.fixedExpenses, [fid], me);
    const [row] = await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, fid));
    if (!row) throw new UserError(dilli(giderHata, (m) => m.giderBulunamadi));
    // Bitiş ayı kalemin hangi aylarda tutar yazdığını değiştirir: kalemin şubesi seçimin para biriminde olmalı
    // (saveFixedExpense ve deleteFixedExpenseVersion gibi; P10c). Türkiye kalemleri Türkiye seçimlerinde bugünkü gibi
    await ayniParaKaydi(row.branchId);
    if (last && row.startMonth && last < row.startMonth) {
      throw new UserError(ikiDilde((dil) => giderHata(dil).bitisAyiBaslangicAyindan(ortakBicim(dil).monthLabel(row.startMonth ?? ""))));
    }
    const gordu = z.object({ startMonth: zMonth.nullable(), endMonth: zMonth.nullable() }).optional().parse(gorulen);
    const yaz = (x: Pick<typeof db, "update">) => x.update(s.fixedExpenses).set({ endMonth: last, active: activeFromRange(last, cur) }).where(eq(s.fixedExpenses.id, fid));
    if (gordu) {
      await db.transaction(async (tx) => {
        const { row: simdi } = await kilitliGider(tx, fid);
        if (simdi.endMonth !== gordu.endMonth || simdi.startMonth !== gordu.startMonth) throw new UserError(dilli(giderHata, (m) => m.sabitGiderDegisti));
        await kapaliAyDegismez(tx, (m) => inRange(simdi, m) !== inRange({ startMonth: simdi.startMonth, endMonth: last }, m));
        await yaz(tx);
      });
    } else await yaz(db);
    const overridesAfter = last
      ? (
          await db
            .select({ m: s.pnlEntries.month })
            .from(s.pnlEntries)
            .where(and(eq(s.pnlEntries.rowKey, `fixed:${fid}`), gt(s.pnlEntries.month, last)))
        ).length
      : 0;
    const message = last
      ? soz.sonundaBittiVeSonrasinda(row.name, ortakBicim(dil).monthLabel(last), ortakBicim(dil).monthLabel(shiftMonth(last, 1))) +
        (overridesAfter ? soz.sonrakiAylardaElleGirilmis(overridesAfter) : "")
      : soz.yenidenAktifBitisAyi(row.name);
    await logActivity(me, last ? "Sabit gider bitiş ayı" : "Sabit gider yeniden aktif", `${row.name}${last ? `: son ay ${monthLabel(last)}` : ""}`);
    refresh();
    return { endMonth: last, overridesAfter, message };
  });
}

/** Bir tutar değişikliğini geri alır (o aydan itibaren bir önceki tutar geçerli olur) */
export async function deleteFixedExpenseVersion(versionId: number) {
  return attempt(async () => {
    const dil = await istekDili();
    const me = await requireAdmin("sube");
    const vid = z.number().int().positive().parse(versionId);
    const db = getDb();
    const [v] = await db.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.id, vid));
    if (!v) throw new UserError(dilli(giderHata, (m) => m.degisiklikBulunamadiSayfayiYenileyin));
    await kapsamKayitlariKapisi(db, s.fixedExpenses, [v.fixedExpenseId], me);
    const [row] = await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, v.fixedExpenseId));
    // Geri alma kalemin tutarını değiştirir: kalemin şubesi seçimin para biriminde olmalı (saveFixedExpense gibi; P10b)
    const para = await ayniParaKaydi(row?.branchId ?? null);
    const others = (await db.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, v.fixedExpenseId))).filter(
      (x) => x.id !== vid,
    );
    const prev = latestBefore(others, v.fromMonth) ?? row;
    await db.delete(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.id, vid));
    const yazi = (d: Dil) => giderHata(d).degisikligiGeriAlindiOAydan(row?.name ?? giderHata(d).gider, ortakBicim(d).monthLabel(v.fromMonth), ortakBicim(d).paraBicimi(para.birim).tl(prev?.amount ?? 0));
    await logActivity(me, "Sabit gider değişikliği geri alındı", yazi("tr"));
    refresh();
    return { message: yazi(dil) };
  });
}

/**
 * Sabit gideri siler. Geçmiş (kapanmış) bir ayın hesabına girmiş ya da gelir-gider tablosunda elle tutarı olan
 * kalem silinmez: silmek o ayların kârını değiştirirdi. Bunun yerine bitiş ayı verilir (endFixedExpense).
 */
export async function deleteFixedExpense(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const fid = z.number().int().positive().parse(id);
    const cur = currentMonthTR();
    const db = getDb();
    // Silme kalemin bütün aylarındaki tutarını kaldırır: kalemin şubesi seçimin para biriminde olmalı (P10c). Kapı
    // işlemden önce (kütük okuması işlemin bağlantısını beklemesin). Arada kalemin para birimi değişmez: kalem yalnız aynı
    // para birimli şubeye taşınır (saveFixedExpense iki şubeyi de denetler), kalemi olan şubenin para birimi kilitli
    await kapsamKayitlariKapisi(db, s.fixedExpenses, [fid], me);
    const [once] = await db.select({ branchId: s.fixedExpenses.branchId }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, fid));
    if (once) await ayniParaKaydi(once.branchId);
    const deleted = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, fid));
      if (!row) return null;
      const overrides = await tx
        .select({ m: s.pnlEntries.month })
        .from(s.pnlEntries)
        .where(eq(s.pnlEntries.rowKey, `fixed:${fid}`));
      if (overrides.length) {
        throw new UserError(
          ikiDilde((dil) => giderHata(dil).icinGelirGiderTablosunda(row.name, spanText(overrides.map((o) => o.m), dil))),
        );
      }
      // Yabancı para birimli şubenin kalemi kendi aylarıyla (dataMonths)
      const used = (await dataMonths(tx, cur, row.branchId)).filter((m) => inRange(row, m));
      if (used.length) {
        throw new UserError(
          ikiDilde((dil) => giderHata(dil).karZararHesabinaGirdi(row.name, spanText(used, dil))),
        );
      }
      await tx.delete(s.fixedExpenses).where(eq(s.fixedExpenses.id, fid));
      return row;
    });
    if (deleted) await logActivity(me, "Sabit gider silindi", deleted.name);
    refresh();
    return null;
  });
}

// ---------------------------------------------------------------- Tek seferlik yatırımlar

const investmentSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: zText(dilli(giderHata, (m) => m.yatirimAdi), 160),
  amount: z.number().finite().min(0),
  date: zOptText(10),
  note: zOptText(1000),
  /**
   * Yatırımın şubesi (şube ayrımı, migration 0101): etkin bir şube ya da "isletme" (işletme geneli, yalnız açıkça seçilince).
   * Verilmezse (tek şube açıkken form sormaz) düzenlemede kayıtlı şube kalır, yenisi seçili şube ("Tümü"de tek etkin
   * fiziksel şube varsa o, birden çoksa red)
   */
  branchId: z.string().max(24).nullable().optional(),
});

/** Yalnız asistanın kartı gönderir (zGiderKarti gibi): düzeltmede kartın gördüğü kayıt, yenide aynısının ikinci kez açılmaması */
const zYatirimKarti = z
  .object({ gorulen: z.object({ name: z.string(), amount: z.number(), date: z.string().nullable(), note: z.string().nullable(), branchId: z.string().nullable() }).optional(), tek: z.literal(true).optional() })
  .optional();

export async function saveInvestment(input: z.input<typeof investmentSchema>, kart?: z.input<typeof zYatirimKarti>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { id, branchId: branchInput, ...data } = investmentSchema.parse(input);
    const { gorulen, tek } = zYatirimKarti.parse(kart) ?? {};
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.investments, [id], me);
    kapsamYazimKapisi(giderSubesi(branchInput), me);
    const branchId = await checkedBranch(branchInput, false, !id);
    kapsamYazimKapisi(branchId, me);
    const branchSet = branchId !== undefined ? { branchId } : {};
    const [onceki] = id ? await db.select({ branchId: s.investments.branchId }).from(s.investments).where(eq(s.investments.id, id)).limit(1) : [];
    // Yatırım tutarı yatırımın şubesinin para biriminde (saveFixedExpense'in kapısı; P10b): seçimle aynı para birimi,
    // kuruşsuz para biriminde küsurat yok
    const para = await ayniParaKaydi(branchId, onceki?.branchId);
    if (kesirAsar(data.amount, para)) throw new UserError(KESIRSIZ_TUTAR);
    // Yatırımın şubesi (yeni kayıtta ya da taşınınca) satırı kilitli, para birimi kapının gördüğü (K-05)
    const yazim = (x: Pick<typeof db, "insert" | "update">) =>
      id
        ? x.update(s.investments).set({ ...data, ...branchSet }).where(eq(s.investments.id, id)).returning({ id: s.investments.id, branchId: s.investments.branchId })
        : x.insert(s.investments).values({ ...data, ...branchSet }).returning({ id: s.investments.id, branchId: s.investments.branchId });
    const denetle = async (tx: Tx) => {
      if (gorulen && id) {
        const [v] = await tx.select().from(s.investments).where(eq(s.investments.id, id)).for("update");
        const ayni = v && v.name === gorulen.name && same(v.amount, gorulen.amount) && v.date === gorulen.date && v.note === gorulen.note && v.branchId === gorulen.branchId;
        if (!ayni) throw new UserError(dilli(giderHata, (m) => m.yatirimDegisti));
      }
      if (tek && !id) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`yatirim:${foldName(data.name)}`}))`);
        // para-kapsamı: aynı şubede aynı kayıt var mı; tutar yalnız karşılaştırılır, toplanmaz
        const kayitli = await tx.select().from(s.investments).where(eq(s.investments.amount, data.amount));
        if (kayitli.some((v) => foldName(v.name) === foldName(data.name) && v.date === data.date && v.branchId === (branchId ?? null))) throw new UserError(dilli(giderHata, (m) => m.yatirimVar(data.name)));
      }
    };
    const [row] = branchId || gorulen || tek
      ? await db.transaction(async (tx) => {
          await paraKaydiKilidi(tx, para.birim, branchId);
          await denetle(tx);
          return yazim(tx);
        })
      : await yazim(db);
    if (!row) throw new UserError(dilli(giderHata, (m) => m.yatirimBulunamadiSayfayiYenileyin));
    await logActivity(me, "Yatırım kaydı", `${data.name}: ${para.tl(data.amount)}`, { branchId: row.branchId });
    refresh();
    return { id: row.id };
  });
}

export async function deleteInvestment(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const db = getDb();
    // Silme yatırımın tutarını kaldırır: yatırımın şubesi seçimin para biriminde olmalı (saveInvestment gibi; P10c).
    // Bulunamayan kimlik bugünkü gibi boş yanıt
    await kapsamKayitlariKapisi(db, s.investments, [id], me);
    const [once] = await db.select({ branchId: s.investments.branchId }).from(s.investments).where(eq(s.investments.id, id));
    if (once) await ayniParaKaydi(once.branchId);
    const [d] = await db.delete(s.investments).where(eq(s.investments.id, id)).returning();
    if (d) await logActivity(me, "Yatırım silindi", d.name, { branchId: d.branchId });
    refresh();
    return null;
  });
}

/** Verilen sabit giderlerden silinemeyecek olanlar ve nedeni (silme penceresi açılmadan gösterilebilir) */
export async function fixedExpenseDeleteBlockers(ids: number[]) {
  return attempt(async () => {
    const dil = await istekDili();
    const soz = giderHata(dil);
    const me = await requireAdmin("sube");
    const list = z.array(z.number().int().positive()).max(500).parse(ids);
    if (!list.length) return {} as Record<number, string>;
    const cur = currentMonthTR();
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.fixedExpenses, list, me);
    return db.transaction(async (tx) => {
      const rows = await tx.select().from(s.fixedExpenses).where(inArray(s.fixedExpenses.id, list));
      // Yabancı para birimli şubenin kalemi kendi aylarıyla (dataMonths); Türkiye kalemleri bugünkü gibi işletmenin aylarıyla
      const branches = await listBranches();
      const pastOf = new Map<string, string[]>();
      const pastFor = async (branchId: string | null) => {
        const key = branchId !== null && yabanciParaKapsami(branchId, branches) ? branchId : ALL_BRANCHES;
        // yönetici-kapsamı: muaf haritanın anahtarı (kapsam değil)
        if (!pastOf.has(key)) pastOf.set(key, await dataMonths(tx, cur, key === ALL_BRANCHES ? null : key));
        return pastOf.get(key)!;
      };
      const ovs = await tx
        .select({ k: s.pnlEntries.rowKey, m: s.pnlEntries.month })
        .from(s.pnlEntries)
        .where(inArray(s.pnlEntries.rowKey, list.map((i) => `fixed:${i}`)));
      const out: Record<number, string> = {};
      for (const row of rows) {
        const o = ovs.filter((x) => x.k === `fixed:${row.id}`).map((x) => x.m);
        const used = (await pastFor(row.branchId)).filter((m) => inRange(row, m));
        if (o.length) out[row.id] = soz.elleGirilmisTutarVar(spanText(o, dil));
        else if (used.length) out[row.id] = soz.hesabinaGirdi(spanText(used, dil));
      }
      return out;
    });
  });
}
