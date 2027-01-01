import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { unstable_rethrow } from "next/navigation";

import type { OnayBicimi } from "@/lib/activity-via";
import { errorTag } from "@/lib/assistant/error-tag";
import { OP_META, typedAmountMatches } from "@/lib/assistant/op-contract";
import {
  confirmAmountsOf,
  isVerifyState,
  kartDili,
  OP_IKINCI_EN_AZ_MS,
  OP_KENDILIGINDEN_EN_COK_MS,
  OP_TTL_MS,
  OP_UNDO_MS,
  repeatMessage,
  verifiedMessage,
  planStepsOf,
  type OnayIstegi,
  type OpCard,
  type OpOutcome,
  type OpPlanStepCard,
  type OpStatus,
  type OpStepState,
  type OpUndoState,
  type OpVerify,
} from "@/lib/assistant/ops";
import { isOpName, OP_INPUTS, PLAN_KAYDI, PLAN_TOOL, type OpName } from "@/lib/assistant/op-specs";
import { planDoneMessage, planRunMessage, planShortId, planUndoMessage, planVerify, stepRecords } from "@/lib/assistant/plan-card";
import { checkPlan, runPlan, undoPlan, type AppliedStep, type StepRunner } from "@/lib/assistant/plan-steps";
import { kartMetin } from "@/lib/assistant/kart-metin";
import { STANDING_CARD_MS } from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { sonucMetin } from "@/lib/assistant/sonuc-metin";
import { ikinciSoru, kisiselTutarVar } from "@/lib/assistant/sorma-sinifi";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { runViaAssistant, runViaAssistantPlan } from "@/server/activity-via";
import { kartReddi } from "@/server/ai/arac-kapisi";
import { withBranchScope } from "@/server/branch-scope";
import { kaliciIzinBaglami, siteYazimiBelirsizMi } from "@/server/kalici-izin-baglami";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";

import { canUse, CONTRACTS } from "./contract";
import { izinKartiOnaylanir, onaySinifi } from "./izin-kapisi";
import { cancelPlan, claimUndo, closeSteps, consumeIkinci, consumePlan, expirePlan, finishPlan, finishUndo, getPlan, getSteps, ilkOnayiYaz, parseOpId, saveVerify, setStep, settleStuck, undoMsOf, type OpRow } from "./store";
import type { ApplyCtx, OpApplier, OpPreview, OpVerifier } from "./types";

/*
 * Onay kartının düğmeleri (docs/ASISTAN-ISLEMLER.md › Onayda sunucuda yeniden doğrulama). Sunucu eylemleri
 * (src/server/actions/assistant-ops.ts) oturumu ve rolü alıp buraya verir; burada sıra:
 *
 * 1. Yönetici ve şubesi olan müdür; rol ve şube denetimi (kartın, planda her adımın) sorma aşamasından öncedir: yetkisi düşen
 *    kişiye ikinci soru ve tutar gitmez, kartta iz kalmaz. Şubelerle sınırlı yöneticide kartın işi ve şubesi her düğmede, her
 *    şeyden önce bugünkü kapsamıyla sorulur (kapsamRet): kart açıldıktan sonra sınırlanan hesap onu onaylayamaz, geri alamaz, okuyamaz;
 *    plan tüketilmez, bayatlık iletisi (güncel değeri taşır) kurulmaz, Geri al hakkı durur.
 * 2. Sorma sınıfı saklı karttan ve tablodan (izin-kapisi.ts › onaySinifi): kendiliğinden gelen çağrı yalnız yeni hazırlanmış
 *    (OP_KENDILIGINDEN_EN_COK_MS) `hemen` kartı uygular, ötekilerde hiçbir aşama yazılmaz. İki kez sorulan işte anahtarsız çağrı her zaman birinci onaydır: yalnız izi
 *    yazılır, yanıtta ikinci soru ve tek kullanımlık anahtar döner (saklanan yalnız özeti). Yüksek riskli kartın yeniden
 *    yazılan tutarı ikinci onayda denetlenir. Kalıcı iznin sabah işinde (§ 1.24) soru yoktur: izni asıl yönetici Ayarlar'da
 *    önceden vermiştir; yalnız o iznin kartı ve listedeki iş geçer (izinle). Aynı izinden kalan bekleyen kart kişiye sınıfıyla
 *    sorulur, hiçbir zaman kendiliğinden uygulanmaz.
 * 3. Plan tek koşullu UPDATE ile tüketilir (sahibi bu kullanıcı, durumu bekliyor, süresi geçmemiş; ikinci onayda anahtarı ve
 *    süresi de). Satır dönmezse hiçbir şey yapılmaz: başkasının kartı, ikinci dokunuş ve süresi dolan kart hiçbir şey yazmaz.
 * 4. Girdi aracın zod şemasıyla, sunucunun çözdüğü bağımsız değişkenler ve önceki değerler kendi şemalarıyla yeniden
 *    ayrıştırılır (veritabanındaki ham değer eyleme gitmez).
 * 5. Bayatlık: önizlemede okunan değer yeniden okunur; farklıysa iş yapılmaz ("değer değişti, yeniden bakın").
 * 6. Asıl eylem planın şubesiyle (withBranchScope) ve "asistan aracılığıyla" bağlamında (runViaAssistant) çağrılır;
 *    eylemin kendi yetki ve iş kuralları da çalışır. `ok: false` → failed; beklenmeyen hata → unknown (yazım olmuş
 *    olabilir, aynı plan yeniden onaylanamaz).
 * 7. Doğrulama (AS1-3): plan "done" yazıldıktan sonra yazılan kodla yeniden okunur (verify.ts), sonuç `result.verify`'a
 *    eklenir. Tutmazsa ya da okunamazsa kart bunu söyler; iş yine yapılmıştır, plan "failed" olmaz. "done" yazılırken
 *    doğrulama "okunamadı, sürüyor" ile başlar: yarıda kesilen ya da yazılamayan doğrulama "yapıldı" gibi görünmez.
 *
 * `dil` düğmeye basanın dilidir: yalnız iletilerin yazısını değiştirir. Hangi planın tüketildiği, bağımsız değişkenler, bayatlık,
 * yetki ve yazılan dile bakmaz; bir dilde hazırlanan kart öbür dilde açılıp bir kez onaylanır. Çift onayın tutarı kartın kendi
 * dilinde okunur (ops.ts kartDili). Eylemin Türkçe hatası `cozHata` ile çevrilir.
 */

export interface OpUser {
  id: number;
  name: string;
  role: "admin" | "manager" | "staff";
  /** Müdürün şubesi (oturumdan; AS1-6). Yöneticide yok sayılır */
  branchId?: string | null;
}

const refused = (message: string): OpOutcome => ({ status: "refused", message, undoUntil: null });
const soz = (dil: Dil) => sonucMetin(dil).onay;

/** Kart düğmelerine kimler basabilir: yönetici ve şubesi olan müdür (AS1-6); personel hiçbir karta */
// yönetici-kapsamı: kapali kart düğmelerinin eylemi sınırlı yöneticiyi geri çevirir (src/server/actions/assistant-ops.ts, sınıfsız kapı)
const mayUse = (me: OpUser | null): me is OpUser => !!me && (me.role === "admin" || (me.role === "manager" && !!me.branchId));

/**
 * Satırın işlemi bu rolün mü (sözleşmenin `roles`'u) ve müdürde satırın şubesi onun şubesi mi (AS1-6, docs/ASISTAN-ISLEMLER.md
 * § 1.19). Asıl eylem kendi yetki ve şube kilidini yine çalıştırır; bu ilk kat. Yöneticide her zaman null
 */
function opRefusal(me: OpUser, name: OpName, branch: string | null, dil: Dil): string | null {
  if (!canUse(name, me.role)) return me.role === "manager" ? soz(dil).mudurIslemi : soz(dil).yalnizYonetici;
  // yönetici-kapsamı: sube sınırlı yöneticide kapsamRet sorar
  if (me.role !== "admin" && branch !== me.branchId) return soz(dil).mudurSubesi;
  return null;
}

/**
 * Kart şubelerle sınırlı yöneticiye bugün kapalı mı (arac-kapisi.ts › kartReddi): nedeni ya da null. Çok adımlı planda planın kendisi
 * ve her adımı (planın şubesi sorulmaz: adımları ayrı şubelerdeyse boştur). Öbür hesaplarda sorgu açmaz, hep null
 */
async function kapsamRet(row: OpRow, dil: Dil): Promise<string | null> {
  if (!kapsamliKisiOf()) return null;
  const isler = row.tool === PLAN_TOOL ? [{ tool: row.tool }, ...(await getSteps(row.id))] : [row];
  return isler.map((r) => kartReddi(r, dil)).find((neden) => neden !== null) ?? null;
}

/** Düğmeye basılan kart, şubelerle sınırlı yöneticide kapısıyla; öbür hesaplarda okunmaz (sorgu açmaz) */
async function sinirliKart(id: string, userId: number, dil: Dil): Promise<string | null> {
  const row = kapsamliKisiOf() ? await getPlan(id, userId) : null;
  return row ? kapsamRet(row, dil) : null;
}

type Parts = { name: OpName; args: unknown; before: unknown; preview: OpPreview<OpName, unknown, unknown>; applier: OpApplier<unknown, unknown>; verify: OpVerifier<unknown, unknown> };

/** Planın parçaları kendi şemalarıyla; bozuksa null */
function partsOf(row: OpRow): Parts | null {
  if (!isOpName(row.tool)) return null;
  const name = row.tool;
  // dil-sabit: girdinin şeması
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
async function verifyDone(row: OpRow, parts: Parts, r: { undo: unknown; made?: { id: number } }, canUndo: boolean, dil: Dil): Promise<OpVerify> {
  let verify: OpVerify;
  let undo: unknown;
  let timer: NodeJS.Timeout | undefined;
  try {
    const found = await Promise.race([
      scoped(row, () => parts.verify(parts.args, parts.before, { opId: row.id, branch: row.branch, made: r.made?.id ?? null, undo: r.undo, dil })),
      new Promise<never>((_, reject) => {
        // dil-sabit: sunucu kaydı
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
function already(row: OpRow, ikinci: boolean, now: Date, dil: Dil): OpOutcome {
  const label = kartMetin(dil).durum[row.status as OpStatus] ?? row.status;
  const current = currentOf(row, now);
  const verify = current.status === "done" ? verifyOf(row, now) : undefined;
  return { status: "refused", message: repeatMessage((ikinci ? soz(dil).zatenIkinci : soz(dil).zaten)(label), verify, undoState(current.undoUntil, now), dil), undoUntil: null, current };
}

/** Planın şubesiyle (şubesiz işte isteğin seçimi) */
const scoped = <T>(row: OpRow, fn: () => Promise<T>) => (row.branch ? withBranchScope(row.branch, fn) : fn());

/** Planın saklı kartı: sorma sınıfı, ikinci sorunun metni ve tutarlar buradan okunur, tarayıcının gönderdiği karttan değil */
const sakliKart = (row: OpRow): Partial<OpCard> => ((row.preview ?? {}) as { card?: Partial<OpCard> }).card ?? {};

/**
 * Yüksek riskli kartın (tek kart ya da planın bir adımı) yeniden yazılan tutarı (docs/planlar/asistan-2.md § 4.7; AS1-5):
 * kartınkiyle kuruşu kuruşuna aynı olmalı; değilse reddin metni (plan tüketilmez, kart yeniden denenebilir). Yalnız ikinci
 * onayda denetlenir; tutarı olmayan (çift onaydan önce açılmış) yüksek riskli kart ise birincide de reddedilir
 */
function retypeRefusal(row: OpRow, typed: readonly unknown[] | null, dil: Dil): string | null {
  const card = sakliKart(row);
  const amounts = confirmAmountsOf(card);
  const tools = row.tool === PLAN_TOOL ? planStepsOf(card).map((st) => st.tool) : [row.tool];
  const high = tools.some((t) => isOpName(t) && OP_META[t].risk === "yuksek");
  if (!amounts.length) return high ? soz(dil).eskiKart : null;
  return !typed || amounts.every((a, i) => typedAmountMatches(typed[i], a.amount, kartDili(card))) ? null : soz(dil).tutarFarkli;
}

const ozetOf = (anahtar: string) => createHash("sha256").update(anahtar).digest("base64url");

/** Kartın hazırlandığı an: bitiş süresi oradan sayılır (plan.ts; kalıcı iznin kartında 24 saat) */
const hazirlandi = (row: OpRow) => row.expiresAt.getTime() - (row.standingId ? STANDING_CARD_MS : OP_TTL_MS);

/** Kişinin rolü ya da şubesi kartın işini (planda herhangi bir adımını) yapamıyorsa nedeni */
async function yetkiReddi(me: OpUser, row: OpRow, dil: Dil): Promise<string | null> {
  const isler = row.tool === PLAN_TOOL ? await getSteps(row.id) : [row];
  return isler.map((r) => (isOpName(r.tool) ? opRefusal(me, r.tool, r.branch, dil) : null)).find((neden) => neden !== null) ?? null;
}

/**
 * Bekleyen planın sorma aşaması: tüketilen satır ve kaç kez sorulduğu, hiçbir şey yazılmadan dönülecek yanıt ya da null
 * (tüketilemedi)
 */
async function sor(me: OpUser, row: OpRow, typed: readonly unknown[], now: Date, dil: Dil, istek: OnayIstegi): Promise<{ row: OpRow | null; onay?: OnayBicimi } | { yanit: OpOutcome }> {
  const m = soz(dil);
  const sinif = onaySinifi(row);
  const iz = { saat: now.getTime(), kanal: istek.kanal ?? "ekran" };
  const yetkiNo = await yetkiReddi(me, row, dil);
  if (yetkiNo) return { yanit: refused(yetkiNo) };
  if (sinif === "hic") return { yanit: refused(m.hicYapilmaz) };
  if ((istek.niyet ?? "onay") !== "onay") {
    if (sinif !== "hemen" || now.getTime() - hazirlandi(row) > OP_KENDILIGINDEN_EN_COK_MS) return { yanit: { ...refused(m.sorulmali), sorulmali: true } };
    return { row: await consumePlan(row.id, row.userId, now, { kendiliginden: iz }), onay: "sormadan" };
  }
  if (sinif !== "ikiKez") return { row: await consumePlan(row.id, row.userId, now, { onay: iz }), onay: "bir-onay" };
  const no = retypeRefusal(row, istek.anahtar ? typed : null, dil);
  if (no) return { yanit: refused(no) };
  if (istek.anahtar) return { row: await consumeIkinci(row.id, row.userId, now, ozetOf(istek.anahtar), iz), onay: "iki-onay" };
  const anahtar = randomBytes(24).toString("base64url");
  if (!(await ilkOnayiYaz(row.id, row.userId, now, { ...iz, ozet: ozetOf(anahtar) }))) return { row: null };
  const card = { title: "", ...sakliKart(row) };
  const soru = ikinciSoru(card, dil);
  // Kişiye bağlı tutar yalnız ekrandaki soruda: ileti başka kanalda (ses) okunabilir
  const kisisel = kisiselTutarVar(row.tool, card);
  return { yanit: { ...refused(m.ilkOnay(kisisel ? ikinciSoru(card, dil, { tutarsiz: true }) : soru)), ikinci: { anahtar, soru, ...(kisisel ? { kisisel: true as const } : {}) } } };
}

/**
 * Kalıcı iznin onayı (§ 1.24): kişi o an dokunmadı, onay Ayarlar'da önceden verilen iznin kendisidir; iki aşama sorulmaz. Kartı
 * izinKartiOnaylanir geçirmiştir; rol ve şube burada, öteki denetimler (bayatlık, asıl eylemin kendi kapıları) ortak yolda
 */
async function izinle(me: OpUser, row: OpRow, standingId: number, now: Date, dil: Dil): Promise<{ row: OpRow | null; onay?: OnayBicimi } | { yanit: OpOutcome }> {
  const yetkiNo = await yetkiReddi(me, row, dil);
  return yetkiNo ? { yanit: refused(yetkiNo) } : { row: await consumePlan(row.id, row.userId, now, { kaliciIzin: { saat: now.getTime(), izin: standingId } }) };
}

/** İkinci onay planı tüketemedi ama plan hâlâ bekliyor: yalnız erken gelmişse anahtar geçerlidir, yoksa baştan sorulur */
function ikinciTutmadi(row: OpRow, anahtar: string, now: Date, dil: Dil): OpOutcome {
  const onay = ((row.result ?? {}) as { onay?: { saat?: unknown; ozet?: unknown } }).onay;
  const erken = onay?.ozet === ozetOf(anahtar) && typeof onay.saat === "number" && now.getTime() - onay.saat < OP_IKINCI_EN_AZ_MS;
  return erken ? refused(soz(dil).erken) : { ...refused(soz(dil).bastan), bastan: true };
}

/**
 * Kartın onayı. `typed`: yüksek riskli kartta ikinci onaydan önce yeniden yazılan tutarlar, kartın sırasıyla (öteki kartlarda
 * boş). `istek`: niyet, ikinci onayın anahtarı ve kanal; verilmezse kişinin dokunuşu, birinci aşama
 */
export async function confirmOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), typed: readonly unknown[] = [], dil: Dil = "tr", istek: OnayIstegi = {}): Promise<OpOutcome> {
  const m = soz(dil);
  if (!mayUse(me)) return refused(m.yalnizYonetici);
  const id = parseOpId(rawId);
  if (!id) return refused(m.bulunamadi);
  const plan = await getPlan(id, me.id);
  const kapsamNo = plan && (await kapsamRet(plan, dil));
  if (kapsamNo) return refused(kapsamNo);
  const izin = kaliciIzinBaglami();
  // Kalıcı iznin sabah işi: yalnız bu iznin, bu kişinin kartı ve izne açık iş; başkası bekliyor da olsa dokunulmaz
  if (izin && (!plan || !izinKartiOnaylanir(plan))) return refused(m.bulunamadi);
  const asama = plan?.status === "pending" && plan.expiresAt > now ? await (izin ? izinle(me, plan, izin.standingId, now, dil) : sor(me, plan, typed, now, dil, istek)) : { row: null };
  if ("yanit" in asama) return asama.yanit;
  const { row, onay } = asama;
  if (!row) {
    const existing = await getPlan(id, me.id);
    if (!existing) return refused(m.bulunamadi);
    if (existing.status === "pending" && existing.expiresAt <= now) {
      await expirePlan(id, now);
      if (existing.tool === PLAN_TOOL) await closeSteps(id, "expired");
      return { status: "expired", message: existing.standingId ? m.suresiDolduIzin : m.suresiDoldu, undoUntil: null };
    }
    if (existing.status === "pending" && istek.anahtar) return ikinciTutmadi(existing, istek.anahtar, now, dil);
    return withSteps(existing, already(existing, true, now, dil), now);
  }
  if (row.tool === PLAN_TOOL) return confirmSteps(me, row, now, dil, onay);
  const parts = partsOf(row);
  const roleNo = parts ? opRefusal(me, parts.name, row.branch, dil) : null;
  if (roleNo) {
    await finishPlan(id, "failed", { message: roleNo });
    return { status: "failed", message: roleNo, undoUntil: null };
  }
  if (!parts) {
    await finishPlan(id, "failed", { message: m.gecersiz });
    return { status: "failed", message: m.gecersizUzun, undoUntil: null };
  }
  const ctx: ApplyCtx = { opId: id, me: { id: me.id, name: me.name }, dil };
  try {
    const stale = await scoped(row, () => parts.preview.stale(parts.args, parts.before, dil));
    if (stale) {
      const message = m.degerDegisti(stale);
      await finishPlan(id, "failed", { message });
      return { status: "failed", message, undoUntil: null };
    }
    const r = await runViaAssistant(() => scoped(row, () => parts.applier.apply(parts.args, parts.before, ctx)), onay);
    if (!r.ok) {
      // Kalıcı izin: site yazmış ama yanıtı gelmemiş olabilir. Ekranda kişi iletiyi okuyup bakar, sabah kimse yoktur
      const status = siteYazimiBelirsizMi() ? "unknown" : "failed";
      const message = status === "unknown" ? izinMetin(dil).neden.siteBelirsiz : cozHata(r.error, dil);
      await finishPlan(id, status, { message });
      return { status, message, undoUntil: null };
    }
    const undo = parts.applier.undo && r.undo !== null && r.undo !== undefined ? r.undo : null;
    await finishPlan(id, "done", { message: r.message, verify: { state: "unread", running: true } }, undo);
    const verify = await verifyDone(row, parts, r, undo !== null, dil);
    return {
      status: "done",
      message: verifiedMessage(r.message, verify, undo !== null, dil),
      undoUntil: undo ? new Date(now.getTime() + undoMsOf(row)).toISOString() : null,
      ...(isVerifyState(verify.state) ? { verify: verify.state } : {}),
    };
  } catch (e) {
    await finishPlan(id, "unknown", { message: m.belirsiz }).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] işlem", parts.name, errorTag(e));
    return { status: "unknown", message: m.belirsiz, undoUntil: null };
  }
}

/** Vazgeç: bekleyen plan "cancelled" olur; başka durumda hiçbir şey yapılmaz */
export async function cancelOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), dil: Dil = "tr"): Promise<OpOutcome> {
  const m = soz(dil);
  if (!mayUse(me)) return refused(m.yalnizYonetici);
  const id = parseOpId(rawId);
  if (!id || (await sinirliKart(id, me.id, dil))) return refused(m.bulunamadi);
  if (await cancelPlan(id, me.id)) {
    // Planın adımları da kapanır (tek kartta adım satırı yok: hiçbir şey yapmaz)
    await closeSteps(id, "cancelled");
    return { status: "cancelled", message: m.vazgecildi, undoUntil: null };
  }
  const existing = await getPlan(id, me.id);
  return existing ? withSteps(existing, already(existing, false, now, dil), now) : refused(m.bulunamadi);
}

/**
 * Kartın durumu (salt okur; sekmeden geri yüklenen, işlem sürerken kalmış kart için). Yarıda kalan plan önce "unknown"
 * olur (settleStuck). Dönen `current` planın gerçek durumudur; iletisi sonuç iletisidir (doğrulama notu yalnız "done"da).
 */
export async function readOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), dil: Dil = "tr"): Promise<OpOutcome> {
  const m = soz(dil);
  if (!mayUse(me)) return refused(m.yalnizYonetici);
  const id = parseOpId(rawId);
  if (!id) return refused(m.bulunamadi);
  await settleStuck(id, me.id, now);
  const row = await getPlan(id, me.id);
  // Saklı ileti kartın değerlerini taşır: kişiye kapalı kart yok gibidir
  if (!row || (await kapsamRet(row, dil))) return refused(m.bulunamadi);
  const result = (row.result ?? {}) as { message?: unknown; undoMessage?: unknown };
  const current = currentOf(row, now);
  const done = typeof result.message === "string" ? result.message : "";
  const undone = typeof result.undoMessage === "string" ? result.undoMessage : null;
  let message = undone ?? done;
  if (current.status === "undoing") message = m.geriAliniyor;
  else if (current.status === "done") {
    const verify = verifyOf(row, now);
    const undo = undoState(current.undoUntil, now);
    // Geri al reddedildiyse neden olmadığı, ardından doğrulamanın farkı: ikinci Geri al görülmeyen değere basılmasın
    message = undone !== null ? repeatMessage(m.geriAlinamadi(undone), verify, undo, dil) : verify && done ? verifiedMessage(done, verify, undo, dil) : done;
  }
  return withSteps(row, { status: "refused", message: message || m.kartDurumu(kartMetin(dil).durum[current.status] ?? current.status), undoUntil: null, current }, now);
}

/**
 * Sonuç kartının Geri al'ı: yalnız katalogda geri alması tanımlı ve süresi (1 saat; kalıcı iznin kartında 24 saat) geçmemiş işlemde, bir kez. `diffSeen`: kart
 * tutmayan doğrulamanın farkını gösteriyor; göstermiyorsa geri alınmaz, fark döner (başkasının yazdığı değer görülmeden ezilmesin)
 */
export async function undoOp(me: OpUser | null, rawId: unknown, now: Date = new Date(), diffSeen = true, dil: Dil = "tr"): Promise<OpOutcome> {
  const m = soz(dil);
  if (!mayUse(me)) return refused(m.yalnizYonetici);
  const id = parseOpId(rawId);
  if (!id) return refused(m.bulunamadi);
  const kapsamNo = await sinirliKart(id, me.id, dil);
  if (kapsamNo) return refused(kapsamNo);
  const row = await claimUndo(id, me.id, new Date(now.getTime() - OP_UNDO_MS), diffSeen, new Date(now.getTime() - STANDING_CARD_MS));
  if (!row) {
    // Geri alınmadı. Plan ilerlediyse (yanıtı kaybolan ya da süren ilk Geri al) kart gerçek durumu gösterir
    const existing = await getPlan(id, me.id);
    if (existing?.status !== "done") return readOp(me, id, now, dil);
    const current = currentOf(existing, now);
    const undo = undoState(current.undoUntil, now);
    const why = undo === true ? m.henuzGeriAlinmadi : m.kartlaGeriAlinmaz;
    return withSteps(existing, { ...refused(repeatMessage(why, verifyOf(existing, now), undo, dil)), current }, now);
  }
  if (row.tool === PLAN_TOOL) return undoSteps(me, row, now, dil);
  const parts = partsOf(row);
  // Rolü ya da şubesi değişen müdür (AS1-6): Geri al da yalnız kendi işleminde ve şubesinde
  const roleNo = parts ? opRefusal(me, parts.name, row.branch, dil) : null;
  if (roleNo) {
    await finishUndo(id, "done", roleNo);
    return refused(roleNo);
  }
  if (!parts?.applier.undo) {
    await finishUndo(id, "done", m.geriAlmaTanimsiz);
    return refused(m.geriAlmasiYok);
  }
  const undoUntil = row.doneAt ? new Date(row.doneAt.getTime() + undoMsOf(row)).toISOString() : null;
  try {
    const r = await runViaAssistant(() => scoped(row, () => parts.applier.undo!(parts.args, parts.before, row.undo, { opId: id, me: { id: me.id, name: me.name }, dil })));
    if (!r.ok) {
      const neden = cozHata(r.error, dil);
      await finishUndo(id, "done", neden);
      return { status: "done", message: m.geriAlinamadi(neden), undoUntil };
    }
    await finishUndo(id, "undone", r.message);
    return { status: "undone", message: r.message, undoUntil: null };
  } catch (e) {
    await finishUndo(id, "unknown", m.belirsiz).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] geri al", parts.name, errorTag(e));
    return { status: "unknown", message: m.belirsiz, undoUntil: null };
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
  // dil-sabit: girdinin şeması
  if (!PLAN_KAYDI.safeParse(row.input).success) return null;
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

async function confirmSteps(me: OpUser, row: OpRow, now: Date, dil: Dil, onay?: OnayBicimi): Promise<OpOutcome> {
  const m = soz(dil);
  const id = row.id;
  const fail = async (status: "failed" | "unknown", message: string, shown = message): Promise<OpOutcome> => {
    await finishPlan(id, status, { message });
    await closeSteps(id, "cancelled");
    return withSteps({ ...row, status }, { status, message: shown, undoUntil: null }, now);
  };
  const steps = await stepsOf(row);
  if (!steps) return fail("failed", m.gecersiz, m.gecersizUzun);
  const roleNo = steps.map((st) => opRefusal(me, st.parts.name, st.row.branch, dil)).find((neden) => neden !== null);
  if (roleNo) return fail("failed", roleNo);
  const n = steps.length;
  const short = planShortId(id);
  const who = { id: me.id, name: me.name };
  const made = new Map<number, { id: number } | undefined>();
  let thrown: unknown = null;
  const staleOf = (st: Step) => scoped(st.row, () => st.parts.preview.stale(st.parts.args, st.parts.before, dil));
  const runner: StepRunner<Step> = {
    undoable: (st) => st.card.undoable && !!st.parts.applier.undo,
    async apply(st, i) {
      await setStep(st.row.id, { status: "running" });
      try {
        // Önceki adım bu adımın okuduğunu değiştirmiş olabilir: hemen öncesinde yeniden
        const stale = await staleOf(st);
        if (stale) {
          const error = m.degerDegistiAdim(stale);
          await setStep(st.row.id, { status: "failed", result: { message: error } });
          return { ok: false, error };
        }
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.apply(st.parts.args, st.parts.before, { opId: st.row.id, me: who, dil })), onay);
        if (!r.ok) {
          const error = cozHata(r.error, dil);
          await setStep(st.row.id, { status: "failed", result: { message: error } });
          return { ok: false, error };
        }
        const undo = st.parts.applier.undo && r.undo !== null && r.undo !== undefined ? r.undo : null;
        made.set(i, r.made);
        await setStep(st.row.id, { status: "done", result: { message: r.message, verify: { state: "unread", running: true } }, undo, doneAt: new Date() });
        return { ok: true, message: r.message, undo };
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan adımı", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { message: m.belirsiz } }).catch(() => {});
        // İleti ayrıntı taşımaz (kullanıcıya ve modele gitmez)
        throw new Error(m.adimHatasi);
      }
    },
    async undo(st, undo, i) {
      try {
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.undo!(st.parts.args, st.parts.before, undo, { opId: st.row.id, me: who, dil })));
        if (r.ok) {
          await setStep(st.row.id, { status: "undone", result: { undoMessage: r.message }, undoneAt: new Date() });
          return r;
        }
        const error = cozHata(r.error, dil);
        await setStep(st.row.id, { status: "done", result: { undoMessage: error } });
        return { ok: false, error };
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan adımı geri al", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { undoMessage: m.belirsiz } }).catch(() => {});
        // İleti ayrıntı taşımaz (kullanıcıya ve modele gitmez)
        throw new Error(m.adimHatasi);
      }
    },
  };
  try {
    // Bayatlık önce bütün adımlarda: biri bayatsa hiçbir adım yazılmaz
    for (const [i, st] of steps.entries()) {
      const stale = await staleOf(st);
      if (stale) {
        const message = m.degerDegistiPlan(i + 1, stale);
        await setStep(st.row.id, { status: "failed", result: { message } });
        return fail("failed", message);
      }
    }
    const run = await runPlan(steps, runner, dil);
    if (run.status !== "done") {
      const applied = (await getSteps(id)).filter((r) => r.step !== null && r.step < run.failedAt && r.status === "undone").length;
      const out = await fail(run.status, planRunMessage(run, applied, dil));
      if (thrown) unstable_rethrow(thrown);
      return out;
    }
    const anyUndo = run.applied.some((a) => a.undo !== null && a.undo !== undefined);
    const message = planDoneMessage(n, dil);
    await finishPlan(id, "done", { message, verify: { state: "unread", running: true } }, anyUndo ? { steps: run.applied.map((a) => a.index) } : null);
    // Her adım kendi doğrulamasıyla (yan yana; her biri en çok VERIFY_MAX_MS), sonuç adımın satırına ve planınkine
    const verifies = await Promise.all(steps.map((st, i) => verifyDone(st.row, st.parts, { undo: run.applied[i].undo, made: made.get(i) }, run.applied[i].undo !== null, dil)));
    const verify = planVerify(verifies, dil);
    await saveVerify(id, verify).catch((e: unknown) => console.error("[asistan] plan doğrulaması yazılamadı", errorTag(e)));
    return withSteps(
      { ...row, status: "done" },
      {
        status: "done",
        message: verifiedMessage(message, verify, anyUndo, dil),
        undoUntil: anyUndo ? new Date(now.getTime() + OP_UNDO_MS).toISOString() : null,
        ...(isVerifyState(verify.state) ? { verify: verify.state } : {}),
      },
      now,
    );
  } catch (e) {
    await finishPlan(id, "unknown", { message: m.belirsiz }).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] plan", errorTag(e));
    return withSteps({ ...row, status: "unknown" }, { status: "unknown", message: m.belirsiz, undoUntil: null }, now).catch(() => ({ status: "unknown" as const, message: m.belirsiz, undoUntil: null }));
  }
}

/** Planın tek Geri al'ı: yapılmış adımlar ters sırayla; geri alınamayan adımda durur (plan yapılmış kalır, yeniden denenebilir) */
async function undoSteps(me: OpUser, row: OpRow, now: Date, dil: Dil): Promise<OpOutcome> {
  const m = soz(dil);
  const id = row.id;
  const undoUntil = row.doneAt ? new Date(row.doneAt.getTime() + OP_UNDO_MS).toISOString() : null;
  const steps = await stepsOf(row);
  if (!steps) {
    await finishUndo(id, "done", m.gecersiz);
    return refused(m.gecersizGeri);
  }
  const roleNo = steps.map((st) => opRefusal(me, st.parts.name, st.row.branch, dil)).find((neden) => neden !== null);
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
    apply: async () => ({ ok: false, error: m.uygulamaYok }),
    async undo(st, undo, i) {
      await setStep(st.row.id, { status: "undoing" });
      try {
        const r = await runViaAssistantPlan(short, i + 1, n, () => scoped(st.row, () => st.parts.applier.undo!(st.parts.args, st.parts.before, undo, { opId: st.row.id, me: who, dil })));
        if (r.ok) {
          await setStep(st.row.id, { status: "undone", result: { undoMessage: r.message }, undoneAt: new Date() });
          return r;
        }
        const error = cozHata(r.error, dil);
        await setStep(st.row.id, { status: "done", result: { undoMessage: error } });
        return { ok: false, error };
      } catch (e) {
        thrown ??= e;
        console.error("[asistan] plan geri al", st.parts.name, errorTag(e));
        await setStep(st.row.id, { status: "unknown", result: { undoMessage: m.belirsiz } }).catch(() => {});
        throw new Error(m.adimHatasi);
      }
    },
  };
  try {
    const r = await undoPlan(steps, applied, runner, dil);
    const message = planUndoMessage(r, steps.map((st) => ({ tool: st.parts.name, undo: st.card.undo })), dil, kartDili(((row.preview ?? {}) as { card?: Pick<OpCard, "dil"> }).card ?? {}));
    if (r.status === "undone") {
      await finishUndo(id, "undone", message);
      return withSteps({ ...row, status: "undone" }, { status: "undone", message, undoUntil: null }, now);
    }
    // Biri geri alınamadı: plan yapılmış kalır (uygulanmış adımlar var); beklenmeyen hatada sonucu belirsiz
    await finishUndo(id, thrown ? "unknown" : "done", message);
    if (thrown) unstable_rethrow(thrown);
    return withSteps({ ...row, status: thrown ? "unknown" : "done" }, { status: thrown ? "unknown" : "done", message: m.geriAlinamadi(message), undoUntil: thrown ? null : undoUntil }, now);
  } catch (e) {
    await finishUndo(id, "unknown", m.belirsiz).catch(() => {});
    unstable_rethrow(e);
    console.error("[asistan] plan geri al", errorTag(e));
    return { status: "unknown", message: m.belirsiz, undoUntil: null };
  }
}
