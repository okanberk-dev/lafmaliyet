import "server-only";

import { unstable_rethrow } from "next/navigation";

import { errorTag } from "@/lib/assistant/error-tag";
import { STANDING_CARD_MS } from "@/lib/assistant/kalici-izin";
import { OP_META, typedAmountMatches } from "@/lib/assistant/op-contract";
import {
  confirmAmountsOf,
  isVerifyState,
  OP_STATUS_LABEL,
  OP_UNDO_MS,
  repeatMessage,
  verifiedMessage,
  planStepsOf,
  type OpCard,
  type OpOutcome,
  type OpPlanStepCard,
  type OpStatus,
  type OpStepState,
  type OpUndoState,
  type OpVerify,
} from "@/lib/assistant/ops";
import { isOpName, OP_INPUTS, PLAN_INPUT, PLAN_TOOL, type OpName } from "@/lib/assistant/op-specs";
import { planDoneMessage, planRunMessage, planShortId, planUndoMessage, planVerify, stepRecords } from "@/lib/assistant/plan-card";
import { checkPlan, runPlan, undoPlan, type AppliedStep, type StepRunner } from "@/lib/assistant/plan-steps";
import { runViaAssistant, runViaAssistantPlan } from "@/server/activity-via";
import { withBranchScope } from "@/server/branch-scope";

import { canUse, CONTRACTS } from "./contract";
import { cancelPlan, claimUndo, closeSteps, consumePlan, expirePlan, finishPlan, finishUndo, getPlan, getSteps, parseOpId, saveVerify, setStep, settleStuck, undoMsOf, type OpRow } from "./store";
import type { ApplyCtx, OpApplier, OpPreview, OpVerifier } from "./types";

/*
 * Onay kartının düğmeleri (docs/ASISTAN-ISLEMLER.md › Onayda sunucuda yeniden doğrulama). Sunucu eylemleri
 * (src/server/actions/assistant-ops.ts) oturumu ve rolü alıp buraya verir; burada sıra:
 *
 * 1. Yalnız yönetici.
 * 2. Plan tek koşullu UPDATE ile tüketilir (sahibi bu kullanıcı, durumu bekliyor, süresi geçmemiş). Satır dönmezse
 *    hiçbir şey yapılmaz: başkasının kartı, ikinci dokunuş ve süresi dolan kart hiçbir şey yazmaz.
 * 3. Girdi aracın zod şemasıyla, sunucunun çözdüğü bağımsız değişkenler ve önceki değerler kendi şemalarıyla yeniden
 *    ayrıştırılır (veritabanındaki ham değer eyleme gitmez).
 * 4. Bayatlık: önizlemede okunan değer yeniden okunur; farklıysa iş yapılmaz ("değer değişti, yeniden bakın").
 * 5. Asıl eylem planın şubesiyle (withBranchScope) ve "asistan aracılığıyla" bağlamında (runViaAssistant) çağrılır;
 *    eylemin kendi yetki ve iş kuralları da çalışır. `ok: false` → failed; beklenmeyen hata → unknown (yazım olmuş
 *    olabilir, aynı plan yeniden onaylanamaz).
 * 6. Doğrulama (AS1-3): plan "done" yazıldıktan sonra yazılan kodla yeniden okunur (verify.ts), sonuç `result.verify`'a
 *    eklenir. Tutmazsa ya da okunamazsa kart bunu söyler; iş yine yapılmıştır, plan "failed" olmaz. "done" yazılırken
 *    doğrulama "okunamadı, sürüyor" ile başlar: yarıda kesilen ya da yazılamayan doğrulama "yapıldı" gibi görünmez.
 */

export interface OpUser {
  id: number;
  name: string;
  role: "admin" | "manager" | "staff";
  /** Müdürün şubesi (oturumdan; AS1-6). Yöneticide yok sayılır */
  branchId?: string | null;
}

const refused = (message: string): OpOutcome => ({ status: "refused", message, undoUntil: null });
const NOT_FOUND = "Kart bulunamadı (başka bir kullanıcının ya da silinmiş olabilir); hiçbir şey değişmedi.";
const ADMIN_ONLY = "Asistanın kartlarını yalnız yönetici ve şubesinde müdür onaylayabilir; hiçbir şey değişmedi.";
const MANAGER_OP = "Bu işlemi asistanla yalnız yönetici yapar; hiçbir şey değişmedi.";
const MANAGER_BRANCH = "Müdür yalnız kendi şubesinin kartını onaylar ve geri alır; hiçbir şey değişmedi.";

/** Kart düğmelerine kimler basabilir: yönetici ve şubesi olan müdür (AS1-6); personel hiçbir karta */
const mayUse = (me: OpUser | null): me is OpUser => !!me && (me.role === "admin" || (me.role === "manager" && !!me.branchId));

/**
 * Satırın işlemi bu rolün mü (sözleşmenin `roles`'u) ve müdürde satırın şubesi onun şubesi mi (AS1-6, docs/ASISTAN-ISLEMLER.md
 * § 1.19). Asıl eylem kendi yetki ve şube kilidini yine çalıştırır; bu ilk kat. Yöneticide her zaman null
 */
function opRefusal(me: OpUser, name: OpName, branch: string | null): string | null {
  if (!canUse(name, me.role)) return me.role === "manager" ? MANAGER_OP : ADMIN_ONLY;
  if (me.role !== "admin" && branch !== me.branchId) return MANAGER_BRANCH;
  return null;
}
const UNDOING = "Geri alınıyor; sonucu birazdan burada yazar.";
/** Kalıcı iznin bıraktığı kartın süresi doldu (AS1-8; kart 24 saat bekler) */
export const STANDING_EXPIRED = "Kartın süresi doldu (24 saat); hiçbir şey değişmedi. Kalıcı izin sıradaki gününde yeniden dener; isterseniz asistandan isteyin.";
const UNKNOWN = "Beklenmeyen bir hata oldu; işlem yapılmış olabilir. Sonucu ilgili ekranda denetleyin, kart yeniden onaylanamaz.";

type Parts = { name: OpName; args: unknown; before: unknown; preview: OpPreview<OpName, unknown, unknown>; applier: OpApplier<unknown, unknown>; verify: OpVerifier<unknown, unknown> };

/** Planın parçaları kendi şemalarıyla; bozuksa null */
function partsOf(row: OpRow): Parts | null {
  if (!isOpName(row.tool)) return null;
  const name = row.tool;
  if (!OP_INPUTS[name].safeParse(row.input).success) return null;
  const contract = CONTRACTS[name] as unknown as { dryRun: OpPreview<OpName, unknown, unknown>; run: OpApplier<unknown, unknown>; verify: OpVerifier<unknown, unknown> };
  const preview = contract.dryRun;
  const stored = (row.preview ?? {}) as { args?: unknown; before?: unknown };
  const args = preview.args.safeParse(stored.args);
  const before = preview.before.safeParse(stored.before);
  if (!args.success || !before.success) return null;
  return { name, args: args.data, before: before.data, preview, applier: contract.run, verify: contract.verify };
}

/** Doğrulamanın en uzun süresi: yazım bitmiştir, kullanıcı okumayı beklemesin */
const VERIFY_MAX_MS = 8000;
/** Sürüyor denen doğrulama bundan sonra yarıda kalmıştır: "doğrulanamadı" */
const VERIFY_STALE_MS = VERIFY_MAX_MS + 4000;

/** Planın şimdiki durumu ve (yapılmışsa) geri al süresi: kart bunu gösterir */
function currentOf(row: OpRow, now: Date): NonNullable<OpOutcome["current"]> {
  const status = row.status as OpStatus;
  const undoable = status === "done" && row.undo !== null && row.undo !== undefined && row.doneAt;
  const verify = status === "done" ? verifyOf(row, now)?.state : undefined;
  return { status, undoUntil: undoable ? new Date(row.doneAt!.getTime() + undoMsOf(row)).toISOString() : null, ...(isVerifyState(verify) ? { verify } : {}) };
}

/** Planın saklanan doğrulaması (eski planlarda yok); süren doğrulama süresi içinde `checking`, sonra `unread` */
function verifyOf(row: OpRow, now: Date): OpVerify | undefined {
  const verify = ((row.result ?? {}) as { verify?: OpVerify }).verify;
  if (verify?.state !== "unread" || !verify.running) return verify;
  return row.doneAt && now.getTime() - row.doneAt.getTime() < VERIFY_STALE_MS ? { state: "checking" } : { state: "unread" };
}

const undoState = (undoUntil: string | null, now: Date): OpUndoState => (undoUntil === null ? false : Date.parse(undoUntil) > now.getTime() || "late");

/**
 * Yazılanı planın şubesiyle yeniden okur ve sonucu plana ekler. Hiçbir koşulda hata fırlatmaz: okuma düşerse ya da uzarsa
 * "doğrulanamadı" (yazım yapılmıştır, sonucu değişmez)
 */
async function verifyDone(row: OpRow, parts: Parts, r: { undo: unknown; made?: { id: number } }, canUndo: boolean): Promise<OpVerify> {
  let verify: OpVerify;
  let undo: unknown;
  let timer: NodeJS.Timeout | undefined;
  try {
    const found = await Promise.race([
      scoped(row, () => parts.verify(parts.args, parts.before, { opId: row.id, branch: row.branch, made: r.made?.id ?? null, undo: r.undo })),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("doğrulama süresi doldu")), VERIFY_MAX_MS);
      }),
    ]);
    const diffs = Array.isArray(found) ? found : found.diffs;
    verify = diffs.length ? { state: "mismatch", diffs } : { state: "match" };
    if (diffs.length && canUndo && !Array.isArray(found)) undo = found.undo;
  } catch (e) {
    console.error("[asistan] doğrulama", parts.name, errorTag(e));
    verify = { state: "unread" };
  } finally {
    clearTimeout(timer);
  }
  await saveVerify(row.id, verify, undo).catch((e: unknown) => console.error("[asistan] doğrulama yazılamadı", parts.name, errorTag(e)));
  return verify;
}

/** Plan zaten işlenmiş: hiçbir şey yapılmaz, kart gerçek durumu ve tutmayan doğrulamanın farkını gösterir */
function already(row: OpRow, tail: string, now: Date): OpOutcome {
  const label = OP_STATUS_LABEL[row.status as OpStatus] ?? row.status;
  const current = currentOf(row, now);
  const verify = current.status === "done" ? verifyOf(row, now) : undefined;
  return { status: "refused", message: repeatMessage(`Bu kart zaten ${label}${tail}`, verify, undoState(current.undoUntil, now)), undoUntil: null, current };
}

/** Planın şubesiyle (şubesiz işte isteğin seçimi) */
const scoped = <T>(row: OpRow, fn: () => Promise<T>) => (row.branch ? withBranchScope(row.branch, fn) : fn());

const RETYPE_MISMATCH = "Yazdığınız tutar kartınkiyle aynı değil; hiçbir şey değişmedi. Tutarı karttaki gibi yeniden yazın.";
const RETYPE_OLD = "Bu kart çift onaydan önce açılmış; hiçbir şey değişmedi. Asistandan yeniden isteyin.";

/**
 * Çift onay (docs/planlar/asistan-2.md § 4.7; AS1-5): yüksek riskli kartta (tek kart ya da planın bir adımı) kullanıcının
 * Onayla'dan sonra yeniden yazdığı tutarlar kartınkiyle kuruşu kuruşuna aynı olmalı; değilse reddin metni (plan tüketilmez,
 * kart yeniden denenebilir). Tutarları sunucu saklı karttan okur: tarayıcının gönderdiği kart değil. Yüksek riskli olup
 * tutarı olmayan (çift onaydan önce açılmış) kart reddedilir. Kart beklemiyorsa (süresi doldu, işlendi) null: tüketim kendi
 * yanıtını verir
 */
async function retypeRefusal(id: string, userId: number, typed: readonly unknown[], now: Date): Promise<string | null> {
  const row = await getPlan(id, userId);
  if (!row || row.status !== "pending" || row.expiresAt <= now) return null;
  const card: Pick<OpCard, "confirmAmounts" | "steps"> = ((row.preview ?? {}) as { card?: Pick<OpCard, "confirmAmounts" | "steps"> }).card ?? {};
  const amounts = confirmAmountsOf(card);
  const tools = row.tool === PLAN_TOOL ? planStepsOf(card).map((st) => st.tool) : [row.tool];
  const high = tools.some((t) => isOpName(t) && OP_META[t].risk === "yuksek");
  if (!amounts.length) return high ? RETYPE_OLD : null;
  return amounts.every((a, i) => typedAmountMatches(typed[i], a.amount)) ? null : RETYPE_MISMATCH;
}

/** `typed`: yüksek riskli kartta kullanıcının yeniden yazdığı tutarlar, kartın sırasıyla (öteki kartlarda boş) */
export async function confirmOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), typed: readonly unknown[] = []): Promise<OpOutcome> {
  if (!mayUse(me)) return refused(ADMIN_ONLY);
  const id = parseOpId(rawId);
  if (!id) return refused(NOT_FOUND);
  const retype = await retypeRefusal(id, me.id, typed, now);
  if (retype) return refused(retype);
  const row = await consumePlan(id, me.id, now);
  if (!row) {
    const existing = await getPlan(id, me.id);
    if (!existing) return refused(NOT_FOUND);
    if (existing.status === "pending" && existing.expiresAt <= now) {
      await expirePlan(id, now);
      if (existing.tool === PLAN_TOOL) await closeSteps(id, "expired");
      // Kalıcı iznin kartı (AS1-8) 24 saat bekler; iletisi de öyle (öteki kartların iletisi aynı)
      if (existing.standingId !== null) return { status: "expired", message: STANDING_EXPIRED, undoUntil: null };
      return { status: "expired", message: "Kartın süresi doldu (10 dakika); hiçbir şey değişmedi. Asistandan yeniden isteyin.", undoUntil: null };
    }
    return withSteps(existing, already(existing, "; ikinci kez uygulanmaz.", now), now);
  }
  if (row.tool === PLAN_TOOL) return confirmSteps(me, row, now);
  const parts = partsOf(row);
  const roleNo = parts ? opRefusal(me, parts.name, row.branch) : null;
  if (roleNo) {
    await finishPlan(id, "failed", { message: roleNo });
    return { status: "failed", message: roleNo, undoUntil: null };
  }
  if (!parts) {
    await finishPlan(id, "failed", { message: "Kartın verisi geçersiz" });
    return { status: "failed", message: "Kartın verisi geçersiz; hiçbir şey değişmedi. Asistandan yeniden isteyin.", undoUntil: null };
  }
  const ctx: ApplyCtx = { opId: id, me: { id: me.id, name: me.name } };
  try {
    const stale = await scoped(row, () => parts.preview.stale(parts.args, parts.before));
    if (stale) {
      const message = `Değer değişti, yeniden bakın: ${stale} Hiçbir şey yazılmadı.`;
      await finishPlan(id, "failed", { message });
      return { status: "failed", message, undoUntil: null };
    }
    const r = await runViaAssistant(() => scoped(row, () => parts.applier.apply(parts.args, parts.before, ctx)));
    if (!r.ok) {
      await finishPlan(id, "failed", { message: r.error });
      return { status: "failed", message: r.error, undoUntil: null };
    }
    const undo = parts.applier.undo && r.undo !== null && r.undo !== undefined ? r.undo : null;
    await finishPlan(id, "done", { message: r.message, verify: { state: "unread", running: true } }, undo);
    const verify = await verifyDone(row, parts, r, undo !== null);
    return {
      status: "done",
      message: verifiedMessage(r.message, verify, undo !== null),
      undoUntil: undo ? new Date(now.getTime() + undoMsOf(row)).toISOString() : null,
      ...(isVerifyState(verify.state) ? { verify: verify.state } : {}),
    };
  } catch (e) {
    await finishPlan(id, "unknown", { message: UNKNOWN }).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] işlem", parts.name, errorTag(e));
    return { status: "unknown", message: UNKNOWN, undoUntil: null };
  }
}

/** Vazgeç: bekleyen plan "cancelled" olur; başka durumda hiçbir şey yapılmaz */
export async function cancelOp(me: OpUser | null, rawId: unknown, now: Date = new Date()): Promise<OpOutcome> {
  if (!mayUse(me)) return refused(ADMIN_ONLY);
  const id = parseOpId(rawId);
  if (!id) return refused(NOT_FOUND);
  if (await cancelPlan(id, me.id)) {
    // Planın adımları da kapanır (tek kartta adım satırı yok: hiçbir şey yapmaz)
    await closeSteps(id, "cancelled");
    return { status: "cancelled", message: "Vazgeçildi; hiçbir şey değişmedi.", undoUntil: null };
  }
  const existing = await getPlan(id, me.id);
  return existing ? withSteps(existing, already(existing, ".", now), now) : refused(NOT_FOUND);
}

/**
 * Kartın durumu (salt okur; sekmeden geri yüklenen, işlem sürerken kalmış kart için). Yarıda kalan plan önce "unknown"
 * olur (settleStuck). Dönen `current` planın gerçek durumudur; iletisi sonuç iletisidir (doğrulama notu yalnız "done"da).
 */
export async function readOp(me: OpUser | null, rawId: unknown, now: Date = new Date()): Promise<OpOutcome> {
  if (!mayUse(me)) return refused(ADMIN_ONLY);
  const id = parseOpId(rawId);
  if (!id) return refused(NOT_FOUND);
  await settleStuck(id, me.id, now);
  const row = await getPlan(id, me.id);
  if (!row) return refused(NOT_FOUND);
  const result = (row.result ?? {}) as { message?: unknown; undoMessage?: unknown };
  const current = currentOf(row, now);
  const done = typeof result.message === "string" ? result.message : "";
  const undone = typeof result.undoMessage === "string" ? result.undoMessage : null;
  let message = undone ?? done;
  if (current.status === "undoing") message = UNDOING;
  else if (current.status === "done") {
    const verify = verifyOf(row, now);
    const undo = undoState(current.undoUntil, now);
    // Geri al reddedildiyse neden olmadığı, ardından doğrulamanın farkı: ikinci Geri al görülmeyen değere basılmasın
    message = undone !== null ? repeatMessage(`Geri alınamadı: ${undone}`, verify, undo) : verify && done ? verifiedMessage(done, verify, undo) : done;
  }
  return withSteps(row, { status: "refused", message: message || `Kart ${OP_STATUS_LABEL[current.status] ?? current.status}.`, undoUntil: null, current }, now);
}

/**
 * Sonuç kartının Geri al'ı: yalnız katalogda geri alması tanımlı ve süresi (1 saat) geçmemiş işlemde, bir kez. `diffSeen`: kart
 * tutmayan doğrulamanın farkını gösteriyor; göstermiyorsa geri alınmaz, fark döner (başkasının yazdığı değer görülmeden ezilmesin)
 */
export async function undoOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), diffSeen = true): Promise<OpOutcome> {
  if (!mayUse(me)) return refused(ADMIN_ONLY);
  const id = parseOpId(rawId);
  if (!id) return refused(NOT_FOUND);
  const row = await claimUndo(id, me.id, new Date(now.getTime() - OP_UNDO_MS), diffSeen, new Date(now.getTime() - STANDING_CARD_MS));
  if (!row) {
    // Geri alınmadı. Plan ilerlediyse (yanıtı kaybolan ya da süren ilk Geri al) kart gerçek durumu gösterir
    const existing = await getPlan(id, me.id);
    if (existing?.status !== "done") return readOp(me, id, now);
    const current = currentOf(existing, now);
    const undo = undoState(current.undoUntil, now);
    const why = undo === true ? "Henüz geri alınmadı." : "Bu işlem kartla geri alınamaz (süresi geçti, zaten geri alındı ya da geri alması yok).";
    return withSteps(existing, { ...refused(repeatMessage(why, verifyOf(existing, now), undo)), current }, now);
  }
  if (row.tool === PLAN_TOOL) return undoSteps(me, row, now);
  const parts = partsOf(row);
  // Rolü ya da şubesi değişen müdür (AS1-6): Geri al da yalnız kendi işleminde ve şubesinde
  const roleNo = parts ? opRefusal(me, parts.name, row.branch) : null;
  if (roleNo) {
    await finishUndo(id, "done", roleNo);
    return refused(roleNo);
  }
  if (!parts?.applier.undo) {
    await finishUndo(id, "done", "Geri alma tanımlı değil");
    return refused("Bu işlemin kartla geri alması yok.");
  }
  const undoUntil = row.doneAt ? new Date(row.doneAt.getTime() + undoMsOf(row)).toISOString() : null;
  try {
    const r = await runViaAssistant(() => scoped(row, () => parts.applier.undo!(parts.args, parts.before, row.undo, { opId: id, me: { id: me.id, name: me.name } })));
    if (!r.ok) {
      await finishUndo(id, "done", r.error);
      return { status: "done", message: `Geri alınamadı: ${r.error}`, undoUntil };
    }
    await finishUndo(id, "undone", r.message);
    return { status: "undone", message: r.message, undoUntil: null };
  } catch (e) {
    await finishUndo(id, "unknown", UNKNOWN).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] geri al", parts.name, errorTag(e));
    return { status: "unknown", message: UNKNOWN, undoUntil: null };
  }
}

// ---------------------------------------------------------------- Çok adımlı plan (AS1-4)
/*
 * Planın onayı ve Geri al'ı (docs/ASISTAN-ISLEMLER.md § 1.17; tasarım docs/planlar/asistan-2.md § 4.3 ve § 4.6). Plan tek
 * satırdır, tek kullanımlık onayı tek kartınkiyle aynı (consumePlan); adımları ayrı satırlar. Her adım tek kartın yolundan
 * geçer: girdi ve kartın verisi kendi şemalarıyla yeniden ayrıştırılır, rol sözleşmeden denetlenir, bayatlık önce bütün
 * adımlar için (biri bayatsa hiçbir şey yazılmaz), sonra her adımın hemen öncesinde yeniden (önceki adım onu etkilemiş
 * olabilir) okunur; asıl eylem adımın şubesiyle ve "asistan aracılığıyla · plan #… · adım k/n" bağlamında çağrılır.
 * Sıra ve telafi plan-steps.ts'te: adım düşerse yapılmışlar ters sırayla geri alınır (failed); beklenmeyen hata ya da
 * yarım kalan telafi `unknown`. Yapılan plan her adımı ayrı doğrular. Geri al yapılmış adımları ters sırayla geri alır;
 * biri geri alınamazsa durur, plan yapılmış kalır (yeniden denenebilir).
 */

type Step = { row: OpRow; parts: Parts; card: OpPlanStepCard };

/** Beklenmeyen hatanın adımdaki iletisi (ayrıntısı kullanıcıya ve modele gitmez) */
const STEP_THREW = "beklenmeyen bir hata oldu";

/** Adımların durumu (kart adımların yanında gösterir); tek kartta yok */
async function stepStates(row: OpRow, now: Date): Promise<OpStepState[] | undefined> {
  if (row.tool !== PLAN_TOOL) return undefined;
  const rows = await getSteps(row.id);
  const live = row.status === "running" || row.status === "undoing";
  return rows.map((r): OpStepState => {
    let status = r.status as OpStatus;
    // Plan bitti ama adım işlenirken kaldı (süreç kesildi): sonucu belirsiz; sırası gelmeyen adım yapılmadı
    if (!live && (status === "running" || status === "undoing")) status = "unknown";
    if (row.status !== "pending" && !live && status === "pending") status = "cancelled";
    const result = (r.result ?? {}) as { message?: unknown; undoMessage?: unknown };
    const message = typeof result.undoMessage === "string" ? result.undoMessage : typeof result.message === "string" ? result.message : undefined;
    const verify = status === "done" ? verifyOf(r, now)?.state : undefined;
    return { status, ...(message ? { message } : {}), ...(isVerifyState(verify) ? { verify } : {}) };
  });
}

/** Planın yanıtına adımların durumu eklenir (tek kartta yanıt aynen) */
async function withSteps(row: OpRow, out: OpOutcome, now: Date): Promise<OpOutcome> {
  const steps = await stepStates(row, now);
  return steps ? { ...out, steps } : out;
}

/** Planın adımları kendi şemalarıyla; biri bozuksa, eksikse ya da planın biçimi bozulduysa null */
async function stepsOf(row: OpRow): Promise<Step[] | null> {
  if (!PLAN_INPUT.safeParse(row.input).success) return null;
  const n = ((row.preview ?? {}) as { steps?: unknown }).steps;
  const rows = await getSteps(row.id);
  if (typeof n !== "number" || rows.length !== n || rows.some((r, i) => r.step !== i || r.userId !== row.userId)) return null;
  const steps: Step[] = [];
  for (const r of rows) {
    const parts = partsOf(r);
    const card = ((r.preview ?? {}) as { card?: OpPlanStepCard }).card;
    if (!parts || !card || typeof card !== "object" || typeof card.undoable !== "boolean") return null;
    steps.push({ row: r, parts, card });
  }
  const records = steps.reduce((k, st) => k + stepRecords(st.parts.name, st.parts.args, st.parts.before), 0);
  return checkPlan(steps, { undoable: (st) => st.card.undoable && !!st.parts.applier.undo }, records) ? null : steps;
}

async function confirmSteps(me: OpUser, row: OpRow, now: Date): Promise<OpOutcome> {
  const id = row.id;
  const fail = async (status: "failed" | "unknown", message: string, shown = message): Promise<OpOutcome> => {
    await finishPlan(id, status, { message });
    await closeSteps(id, "cancelled");
    return withSteps({ ...row, status }, { status, message: shown, undoUntil: null }, now);
  };
  const steps = await stepsOf(row);
  if (!steps) return fail("failed", "Kartın verisi geçersiz", "Kartın verisi geçersiz; hiçbir şey değişmedi. Asistandan yeniden isteyin.");
  const roleNo = steps.map((st) => opRefusal(me, st.parts.name, st.row.branch)).find((m) => m !== null);
  if (roleNo) return fail("failed", roleNo);
  const n = steps.length;
  const short = planShortId(id);
  const who = { id: me.id, name: me.name };
  const made = new Map<number, { id: number } | undefined>();
  let thrown: unknown = null;
  const staleOf = (st: Step) => scoped(st.row, () => st.parts.preview.stale(st.parts.args, st.parts.before));
  const runner: StepRunner<Step> = {
    undoable: (st) => st.card.undoable && !!st.parts.applier.undo,
    async apply(st, i) {
      await setStep(st.row.id, { status: "running" });
      try {
        // Önceki adım bu adımın okuduğunu değiştirmiş olabilir: hemen öncesinde yeniden
        const stale = await staleOf(st);
        if (stale) {
          const error = `Değer değişti, yeniden bakın: ${stale}`;
          await setStep(st.row.id, { status: "failed", result: { message: error } });
          return { ok: false, error };
        }
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.apply(st.parts.args, st.parts.before, { opId: st.row.id, me: who })));
        if (!r.ok) {
          await setStep(st.row.id, { status: "failed", result: { message: r.error } });
          return r;
        }
        const undo = st.parts.applier.undo && r.undo !== null && r.undo !== undefined ? r.undo : null;
        made.set(i, r.made);
        await setStep(st.row.id, { status: "done", result: { message: r.message, verify: { state: "unread", running: true } }, undo, doneAt: new Date() });
        return { ok: true, message: r.message, undo };
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan adımı", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { message: UNKNOWN } }).catch(() => {});
        throw new Error(STEP_THREW);
      }
    },
    async undo(st, undo, i) {
      try {
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.undo!(st.parts.args, st.parts.before, undo, { opId: st.row.id, me: who })));
        if (r.ok) await setStep(st.row.id, { status: "undone", result: { undoMessage: r.message }, undoneAt: new Date() });
        else await setStep(st.row.id, { status: "done", result: { undoMessage: r.error } });
        return r;
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan adımı geri al", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { undoMessage: UNKNOWN } }).catch(() => {});
        throw new Error(STEP_THREW);
      }
    },
  };
  try {
    // Bayatlık önce bütün adımlarda: biri bayatsa hiçbir adım yazılmaz
    for (const [i, st] of steps.entries()) {
      const stale = await staleOf(st);
      if (stale) {
        const message = `Değer değişti, yeniden bakın (${i + 1}. adım): ${stale} Hiçbir şey yazılmadı.`;
        await setStep(st.row.id, { status: "failed", result: { message } });
        return fail("failed", message);
      }
    }
    const run = await runPlan(steps, runner);
    if (run.status !== "done") {
      const applied = (await getSteps(id)).filter((r) => r.step !== null && r.step < run.failedAt && r.status === "undone").length;
      const out = await fail(run.status, planRunMessage(run, applied));
      if (thrown) unstable_rethrow(thrown);
      return out;
    }
    const anyUndo = run.applied.some((a) => a.undo !== null && a.undo !== undefined);
    const message = planDoneMessage(n);
    await finishPlan(id, "done", { message, verify: { state: "unread", running: true } }, anyUndo ? { steps: run.applied.map((a) => a.index) } : null);
    // Her adım kendi doğrulamasıyla (yan yana; her biri en çok VERIFY_MAX_MS), sonuç adımın satırına ve planınkine
    const verifies = await Promise.all(steps.map((st, i) => verifyDone(st.row, st.parts, { undo: run.applied[i].undo, made: made.get(i) }, run.applied[i].undo !== null)));
    const verify = planVerify(verifies);
    await saveVerify(id, verify).catch((e: unknown) => console.error("[asistan] plan doğrulaması yazılamadı", errorTag(e)));
    return withSteps(
      { ...row, status: "done" },
      {
        status: "done",
        message: verifiedMessage(message, verify, anyUndo),
        undoUntil: anyUndo ? new Date(now.getTime() + OP_UNDO_MS).toISOString() : null,
        ...(isVerifyState(verify.state) ? { verify: verify.state } : {}),
      },
      now,
    );
  } catch (e) {
    await finishPlan(id, "unknown", { message: UNKNOWN }).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] plan", errorTag(e));
    return withSteps({ ...row, status: "unknown" }, { status: "unknown", message: UNKNOWN, undoUntil: null }, now).catch(() => ({ status: "unknown" as const, message: UNKNOWN, undoUntil: null }));
  }
}

/** Planın tek Geri al'ı: yapılmış adımlar ters sırayla; geri alınamayan adımda durur (plan yapılmış kalır, yeniden denenebilir) */
async function undoSteps(me: OpUser, row: OpRow, now: Date): Promise<OpOutcome> {
  const id = row.id;
  const undoUntil = row.doneAt ? new Date(row.doneAt.getTime() + OP_UNDO_MS).toISOString() : null;
  const steps = await stepsOf(row);
  if (!steps) {
    await finishUndo(id, "done", "Kartın verisi geçersiz");
    return refused("Kartın verisi geçersiz; geri alınamadı. İlgili ekranlarda düzeltin.");
  }
  const roleNo = steps.map((st) => opRefusal(me, st.parts.name, st.row.branch)).find((m) => m !== null);
  if (roleNo) {
    await finishUndo(id, "done", roleNo);
    return refused(roleNo);
  }
  const n = steps.length;
  const short = planShortId(id);
  const who = { id: me.id, name: me.name };
  let thrown: unknown = null;
  const applied: AppliedStep[] = steps.flatMap((st, i) => (st.row.status === "done" ? [{ index: i, message: "", undo: st.row.undo }] : []));
  const runner: StepRunner<Step> = {
    undoable: (st) => st.card.undoable && !!st.parts.applier.undo,
    apply: async () => ({ ok: false, error: "Geri almada uygulama yok" }),
    async undo(st, undo, i) {
      await setStep(st.row.id, { status: "undoing" });
      try {
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.undo!(st.parts.args, st.parts.before, undo, { opId: st.row.id, me: who })));
        if (r.ok) await setStep(st.row.id, { status: "undone", result: { undoMessage: r.message }, undoneAt: new Date() });
        else await setStep(st.row.id, { status: "done", result: { undoMessage: r.error } });
        return r;
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan geri al", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { undoMessage: UNKNOWN } }).catch(() => {});
        throw new Error(STEP_THREW);
      }
    },
  };
  try {
    const r = await undoPlan(steps, applied, runner);
    const message = planUndoMessage(r, steps.map((st) => st.card));
    if (r.status === "undone") {
      await finishUndo(id, "undone", message);
      return withSteps({ ...row, status: "undone" }, { status: "undone", message, undoUntil: null }, now);
    }
    // Biri geri alınamadı: plan yapılmış kalır (uygulanmış adımlar var); beklenmeyen hatada sonucu belirsiz
    await finishUndo(id, thrown ? "unknown" : "done", message);
    if (thrown) unstable_rethrow(thrown);
    return withSteps({ ...row, status: thrown ? "unknown" : "done" }, { status: thrown ? "unknown" : "done", message: `Geri alınamadı: ${message}`, undoUntil: thrown ? null : undoUntil }, now);
  } catch (e) {
    await finishUndo(id, "unknown", UNKNOWN).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] plan geri al", errorTag(e));
    return { status: "unknown", message: UNKNOWN, undoUntil: null };
  }
}
