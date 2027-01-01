import "server-only";

import { and, eq, inArray, or } from "drizzle-orm";

import { HaftaKopyaReddi } from "@/lib/assistant/ask";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import type { OpMoney } from "@/lib/assistant/op-contract";
import { SHIFT_BATCH_MAX } from "@/lib/assistant/op-specs";
import type { OpCardLine } from "@/lib/assistant/ops";
import type { BranchRow } from "@/lib/branches";
import { inRange, isPartTime, staffCost, staffShiftRef } from "@/lib/calc/engine";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cozHata } from "@/lib/dil/hata";
import type { Dil } from "@/lib/dil";
import { subeParasi } from "@/lib/para";
import { cleanName, ToolInputError } from "@/lib/mcp/answers/common";
import { todayTR } from "@/lib/reminders";
import { formatShiftCell, gunKisaltmalari, hoursLabel, refUserId, rowMinutes, type ShiftCell, weekDays } from "@/lib/vardiya";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { assertPeriodOpen } from "@/server/closed-period";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { UserError } from "@/server/user-error";
import { loadShiftEntries } from "@/server/vardiya/store";

/*
 * Vardiya kartlarının ortak okuyucuları (SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2, AS1-2): haftanın taze hücreleri, kart
 * farkı (hücre hücre eski → yeni), kapalı ay denetimi ve part-time ücretinin farkı. Önizleme (preview.ts) ve uygulama
 * (apply.ts) aynı okumayı kullanır; burada hiçbir eylem çağrılmaz ve içe aktarılmaz.
 */

/** Bir kişinin haftası: anahtar (u:<id> ya da n:<ad>), ad, kayıttaki ve yazılacak yedi hücre */
export interface ShiftTarget {
  ref: string;
  name: string;
  old: (ShiftCell | null)[];
  next: (ShiftCell | null)[];
}

const empty7 = (): (ShiftCell | null)[] => Array<ShiftCell | null>(7).fill(null);

/** Hücre değişti mi (metin ve tür; ekranın ve tek kişi kartının kuralı) */
export const cellChanged = (a: ShiftCell | null, b: ShiftCell | null) => formatShiftCell(a, "tr") !== formatShiftCell(b, "tr") || (a?.kind ?? null) !== (b?.kind ?? null);

/**
 * Kalıcı iznin hafta kopyası (docs/ASISTAN-ISLEMLER.md § 1.24): yalnız boş hücre dolar. Dolu hücre (elle yazılmış vardiya, izin,
 * tatil) ve bugünden önceki gün hedefte olduğu gibi kalır; hiçbir hücre boşalmaz. Notlu izin ("izin rapor", "izin yıllık") o
 * haftanındır, kopyalanmaz; notsuz haftalık izin günü kopyalanır
 */
export function izinHucreleri(kaynak: readonly (ShiftCell | null)[], hedef: readonly (ShiftCell | null)[], monday: string, now: Date): (ShiftCell | null)[] {
  const bugun = todayTR(now);
  return weekDays(monday).map((gun, i) => hedef[i] ?? (gun < bugun || tekSeferlikIzin(kaynak[i]) ? null : (kaynak[i] ?? null)));
}

const tekSeferlikIzin = (c: ShiftCell | null | undefined): boolean => c?.kind === "off" && !!c.note;

/**
 * Kalıcı izin bu kişiyi bu güne yazabilir mi: Maaşlar'da bağlı kaydı olan kişi yalnız işe giriş ve ayrılış ayları arasında
 * yazılır (ayrılan kişi geçen haftanın planında duruyor olabilir). Hesabı olan kişinin kaydı hangi şubedeyse orada, hesabı
 * olmayanınki bu şubede aranır; bağlı kaydı olmayan kişi yazılır
 */
export async function calismaAyi(branchId: string, refs: readonly string[]): Promise<(ref: string, gun: string) => boolean> {
  const t = s.staff;
  const ids = refs.flatMap((r) => refUserId(r) ?? []);
  const adlar = refs.filter((r) => refUserId(r) === null);
  const kosul = or(ids.length ? inArray(t.userId, ids) : undefined, adlar.length ? and(eq(t.branchId, branchId), inArray(t.personRef, adlar)) : undefined);
  const rows = kosul ? await getDb().select({ userId: t.userId, personRef: t.personRef, startMonth: t.startMonth, endMonth: t.endMonth }).from(t).where(kosul) : [];
  const araliklar = new Map<string, { startMonth: string | null; endMonth: string | null }[]>();
  for (const r of rows) {
    const ref = staffShiftRef(r);
    if (ref) araliklar.set(ref, [...(araliklar.get(ref) ?? []), r]);
  }
  return (ref, gun) => {
    const aralik = araliklar.get(ref);
    return !aralik || aralik.some((a) => inRange({ startMonth: a.startMonth, endMonth: a.endMonth }, gun.slice(0, 7)));
  };
}

/** Şubenin haftası kişi kişi, kayıttan (taze): anahtar → kayıttaki ad ve yedi hücre */
export async function weekCellsByRef(branchId: string, monday: string): Promise<Map<string, { name: string; cells: (ShiftCell | null)[] }>> {
  const { entries } = await loadShiftEntries(getDb(), branchId, monday);
  const days = weekDays(monday);
  const out = new Map<string, { name: string; cells: (ShiftCell | null)[] }>();
  for (const e of entries) {
    const i = days.indexOf(e.date);
    if (i < 0) continue;
    let row = out.get(e.ref);
    if (!row) out.set(e.ref, (row = { name: e.name, cells: empty7() }));
    row.cells[i] = e.cell;
  }
  return out;
}

/** Kişinin taze hücreleri metin olarak (kayıtta yoksa yedi boş) */
export async function weekTexts(branchId: string, monday: string): Promise<(ref: string) => string[]> {
  const fresh = await weekCellsByRef(branchId, monday);
  return (ref) => (fresh.get(ref)?.cells ?? empty7()).map((c) => formatShiftCell(c, "tr"));
}

/** Kapalı aya düşen gün varsa reddin metni (`dil`: kartın ya da onaylayanın dili) (docs/DONEM-KAPANISI.md › Kapalı aya yazım); yoksa null */
export async function closedMonthRefusal(dates: readonly string[], dil: Dil = "tr"): Promise<string | null> {
  if (!dates.length) return null;
  try {
    await assertPeriodOpen(getDb(), null, dates);
    return null;
  } catch (e) {
    if (e instanceof UserError) return cozHata(e.message, dil);
    throw e;
  }
}

/** İki metin haftasında farklı günler (yazımın dokunacağı günler) */
export function changedDates(monday: string, from: readonly string[], to: readonly string[]): string[] {
  const days = weekDays(monday);
  return days.filter((_, i) => (from[i] ?? "") !== (to[i] ?? ""));
}

export interface BatchDiff {
  /** Hücresi değişen kişiler (verilen sırayla) */
  changed: ShiftTarget[];
  /** Değişen hücre sayısı */
  cells: number;
  /** Değişen günler (sıralı) */
  dates: string[];
  lines: OpCardLine[];
  /** Boşaltılacak hücre var mı */
  clears: boolean;
}

/**
 * Kartın tam farkı: değişen her hücre bir satır ("Ayşe · Cum 5": eski → yeni; boşalan kırmızı), saati değişen kişinin
 * haftalık toplamı ayrı satır. Değişmeyen hücre ve kişi kartta yok
 */
export function batchDiff(monday: string, targets: readonly ShiftTarget[], dil: Dil = "tr"): BatchDiff {
  const m = onizlemeMetin(dil);
  const gunler = gunKisaltmalari(dil);
  const days = weekDays(monday);
  const changed: ShiftTarget[] = [];
  const dates = new Set<string>();
  const lines: OpCardLine[] = [];
  let cells = 0;
  let clears = false;
  for (const t of targets) {
    const idx = days.flatMap((_, i) => (cellChanged(t.old[i], t.next[i]) ? [i] : []));
    if (!idx.length) continue;
    changed.push(t);
    cells += idx.length;
    const who = cleanName(t.name);
    for (const i of idx) {
      dates.add(days[i]);
      if (t.next[i] === null) clears = true;
      lines.push({ label: `${who} · ${gunler[i]} ${Number(days[i].slice(8, 10))}`, from: formatShiftCell(t.old[i], dil) || m.vardiya.planlanmadi, to: t.next[i] ? formatShiftCell(t.next[i], dil) : m.vardiya.bosaltilacak, danger: t.next[i] === null });
    }
    const before = rowMinutes({ cells: t.old });
    const after = rowMinutes({ cells: t.next });
    if (before !== after) lines.push({ label: m.etiket.haftalik(who), from: hoursLabel(before, dil), to: hoursLabel(after, dil) });
  }
  return { changed, cells, dates: [...dates].sort(), lines, clears };
}

/**
 * Yabancı para birimli şubenin vardiya kartındaki uyarı (Para etkisi satırının yerine): part-time ücreti Türkiye'nin
 * ayarlarıyla (günlük ücret, yemek kartı) hesaplanır, ülkeye göre bordro yok; o rakam şubenin para birimiyle de Türk
 * lirasıyla da yazılmaz (docs/PARA-BICIMI.md › PN10)
 */
export const YABANCI_PART_TIME_NOTU: string = onizlemeMetin.tr.vardiya.yabanciPartTime;

/**
 * Part-time ücretinin farkı (Para etkisi; docs/VARDIYA.md › Maaş satırının bağlantısı ve part-time): Vardiya'ya bağlı part-time
 * maaş satırının ayı, o ayın bütün planıyla (vergi bordrosu ve nakit planının sayımı, `planned`), motorun kendi işlevleriyle
 * (calledDaysOf, staffAtMonth, staffCost: günlük ücret ve yemek kartı). Tam zamanlının aylık maaşı vardiyayla değişmez.
 * Yabancı para birimli şubede (şubenin profilinden, `yabanciParada`) satır çizilmez, yalnız not: hesap Türkiye bordrosu.
 * `note`: kartın uyarısı (etki yoksa neden)
 */
export async function partTimeMoney(branch: Pick<BranchRow, "id" | "currency">, monday: string, changed: readonly ShiftTarget[], dil: Dil = "tr"): Promise<{ money: OpMoney[]; note: string | null }> {
  // Şubelerle sınırlı yöneticide de ücret yok (docs/ROLLER.md): asistan bir kişinin ücretini ona söylemez
  if (kapsamliKisiOf()) return NO_WAGES;
  const m = onizlemeMetin(dil).vardiya;
  if (yabanciParada(subeParasi(branch).birim)) return { money: [], note: m.yabanciPartTime };
  const branchId = branch.id;
  const refs = changed.map((t) => t.ref);
  const uids = refs.flatMap((r) => refUserId(r) ?? []);
  const named = refs.filter((r) => r.startsWith("n:"));
  const linked = await getDb()
    .select({ id: s.staff.id })
    .from(s.staff)
    .where(
      and(
        eq(s.staff.branchId, branchId),
        eq(s.staff.kind, "part_time"),
        or(uids.length ? inArray(s.staff.userId, uids) : undefined, named.length ? inArray(s.staff.personRef, named) : undefined),
      ),
    );
  if (!linked.length) return { money: [], note: m.partTimeYok };
  const ids = new Set(linked.map((r) => r.id));
  const model = await loadModel({ scope: branchId });
  const days = weekDays(monday);
  const byRef = new Map(changed.map((t) => [t.ref, t]));
  const work = (cells: readonly (ShiftCell | null)[], month: string) => days.filter((d, i) => d.startsWith(month) && cells[i]?.kind === "work").length;
  const money: OpMoney[] = [];
  for (const month of [...new Set(days.map((d) => d.slice(0, 7)))]) {
    let delta = 0;
    for (const x of model.ds.staff) {
      if (!ids.has(x.id) || !inRange(x, month)) continue;
      const at = model.staffAtMonth(x, month);
      const ref = staffShiftRef(x);
      const t = ref ? byRef.get(ref) : undefined;
      if (!t || !isPartTime(at)) continue;
      const st = model.settingsAt(month);
      const before = model.calledDaysOf(x, month, { planned: true }) ?? 0;
      const after = Math.max(0, before - work(t.old, month) + work(t.next, month));
      delta += staffCost(at, st, { calledDays: after }).total - staffCost(at, st, { calledDays: before }).total;
    }
    if (Math.abs(delta) >= 0.005) money.push({ label: m.partTimeUcreti(ortakBicim(dil).monthLabel(month)), delta, month });
  }
  return { money, note: money.length ? null : m.partTimeAyni };
}

/** Kartın planı: sunucunun çözdüğü satırlar ve kartın gördüğü hafta (onayda kendi şemalarıyla yeniden ayrıştırılır) */
export interface BatchPlan {
  diff: BatchDiff;
  money: OpMoney[];
  warnings: string[];
  args: { branchId: string; monday: string; rows: { ref: string; name: string; cells: string[] }[] };
  before: { rows: { ref: string; cells: string[] }[] };
}

/**
 * Müdürün kartı (AS1-6): part-time ücretinin farkı hiç hesaplanmaz, kartta ne satırı ne notu olur (Maaşlar, işçilik tutarı
 * ve günlük ücret müdüre kapalı; docs/ROLLER.md › Müdür). Hangi kişinin part-time olduğu da söylenmez
 */
export const NO_WAGES: { money: OpMoney[]; note: string | null } = { money: [], note: null };

/**
 * Toplu vardiya kartının ortak yarısı: fark, sınır (en çok SHIFT_BATCH_MAX hücre), kapalı ay, part-time farkı, uyarılar.
 * Değişiklik yoksa, sınır aşılırsa ya da kapalı aya düşen gün varsa kart açılmaz (ToolInputError). `wages` false ise
 * (müdürün kartı) ücret farkı ve ücreti anan uyarı yok (NO_WAGES)
 */
export async function batchPlan(
  branch: Pick<BranchRow, "id" | "currency">,
  monday: string,
  targets: readonly ShiftTarget[],
  noChange: string,
  now: Date,
  // dil-sabit: model okur
  limitHint = "İsteği bölün (ör. kişi kişi ya da gün gün).",
  wages = true,
  dil: Dil = "tr",
): Promise<BatchPlan> {
  const m = onizlemeMetin(dil).vardiya;
  const diff = batchDiff(monday, targets, dil);
  if (!diff.cells) throw new ToolInputError(`${noChange}; değişiklik yok, kart açılmadı.`);
  if (diff.cells > SHIFT_BATCH_MAX) throw new HaftaKopyaReddi(`Bu istek ${diff.cells} hücreyi değiştirir; bir kartta en çok ${SHIFT_BATCH_MAX}. ${limitHint}`, { kod: "cokHucre", deger: diff.cells, sinir: SHIFT_BATCH_MAX });
  const closed = await closedMonthRefusal(diff.dates, "tr");
  if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
  const { money, note } = wages ? await partTimeMoney(branch, monday, diff.changed, dil) : NO_WAGES;
  const warnings: string[] = [m.tekOnay, m.personel];
  if (note) warnings.push(note);
  // Yabancı para birimli şubede part-time ücreti, yemek kartı ve bordro yok (YABANCI_PART_TIME_NOTU): uyarı onları anmaz
  const gecmis = !wages || kapsamliKisiOf() || yabanciParada(subeParasi(branch).birim) ? m.gecmis : m.gecmisUcret;
  if (diff.dates.some((d) => d < todayTR(now))) warnings.unshift(gecmis);
  if (diff.clears) warnings.unshift(m.kirmiziHucre);
  return {
    diff,
    money,
    warnings,
    args: { branchId: branch.id, monday, rows: diff.changed.map((t) => ({ ref: t.ref, name: t.name.slice(0, 80), cells: t.next.map((c) => formatShiftCell(c, "tr")) })) },
    before: { rows: diff.changed.map((t) => ({ ref: t.ref, cells: t.old.map((c) => formatShiftCell(c, "tr")) })) },
  };
}
