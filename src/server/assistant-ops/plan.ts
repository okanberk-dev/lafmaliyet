import "server-only";

import { KartReddi, QuestionError } from "@/lib/assistant/ask";
import { STANDING_CARD_MS } from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { confirmAmountsOf, OP_TTL_MS, type OpCard, type OpPlanStepCard } from "@/lib/assistant/ops";
import { OP_META, opAllowed, type OpRole } from "@/lib/assistant/op-contract";
import { kartSinifi, kisininSozu, planSinifi, tabloSinifi, yuksekSinif } from "@/lib/assistant/sorma-sinifi";
import { islemeCevir, IslemHatasi, OP_INPUTS, PLAN_KAYDI, PLAN_TOOL, type OpAracAdi, type OpName } from "@/lib/assistant/op-specs";
import { clashMessage, planCardBody, planClash, planReads, planShortId, readsWarning, stepRecords } from "@/lib/assistant/plan-card";
import { checkPlan } from "@/lib/assistant/plan-steps";
import type { AssistantTurn } from "@/lib/assistant/protocol";
import type { BranchRow, BranchScope } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { cleanName, ToolInputError } from "@/lib/mcp/answers/common";
import { todayTR } from "@/lib/reminders";
import { kartReddi } from "@/server/ai/arac-kapisi";
import { listBranches } from "@/server/branches";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";

import { izinKartiAcilir } from "./izin-kapisi";
import { PREVIEWS } from "./preview";
import { denemeNedeni, sesIsDenetimi, sesKartDenetimi, type SesKanali } from "./ses-kanali";
import { createPlan, createStepPlan } from "./store";
import type { Plan } from "./types";

/*
 * Sohbetin işlem aracı → plan ve onay kartı (docs/ASISTAN-ISLEMLER.md › Öneri ile yazım ayrıdır). Burada hiçbir eylem
 * çağrılmaz ve içe aktarılmaz (kaynak testi): önizleme salt okur, yalnız plan satırı yazılır. Yazım yalnız kartın
 * sunucu eyleminde (src/server/actions/assistant-ops.ts → confirm.ts). Kartın sorma sınıfı burada hesaplanır ve karta yazılır
 * (sorma-sinifi.ts): `hemen` için konuşma (`turns`) ve `temiz` gerekir; ikisi de verilmezse kart en az tek onay ister.
 */

/** `hic` sınıfındaki işin kartı açılmaz */
function hicDenetimi(name: OpName, dil: Dil): void {
  if (tabloSinifi(name) === "hic") throw new KartReddi(onizlemeMetin(dil).red.hicYapilmaz);
}

/**
 * Yüksek riskli işlemin kartı çift onaysız açılmaz (docs/planlar/asistan-2.md § 4.7; AS1-5): önizleme yeniden yazılacak
 * tutarı vermeliydi. Onay (confirm.ts) da tutarsız yüksek riskli kartı reddeder
 */
function doubleConfirm(name: OpName, card: Pick<OpCard, "confirmAmounts">, dil: Dil): void {
  if (OP_META[name].risk === "yuksek" && !confirmAmountsOf(card).length) throw new KartReddi(onizlemeMetin(dil).red.ciftOnaysiz);
}

export interface PlanUser {
  id: number;
  role: "admin" | "manager" | "staff";
  /** Müdürün şubesi (oturumdan; müdürde hep dolu). Yöneticide yok sayılır */
  branchId?: string | null;
}

/** Personelin (ve şubesi okunamayan müdürün) ret metni: hiçbir kart açılmaz */
export const ROLE_REFUSAL: string = onizlemeMetin.tr.red.rol;

/** Müdürün kartı başka şubeye düştüyse (kütük kendi şubesine daraldığı için olmamalı; ikinci denetim) */
export const OWN_BRANCH_ONLY: string = onizlemeMetin.tr.red.kendiSubesi;

/**
 * Rolün önizleme bağlamı (AS1-6, docs/ASISTAN-ISLEMLER.md § 1.19). Yönetici: seçili kapsam ve bütün şubeler. Müdür: kapsam
 * ve şube kütüğü kendi şubesine daralır (başka şubenin adı verilse de bulunamaz; "Tümü" sorusu da çıkmaz), önizleme müdürün
 * kurallarıyla çalışır (`role`: sayımda personelin ay kuralı, vardiyada ücretsiz kart). Personel ve şubesi etkin olmayan
 * müdür: ret.
 *
 * Şubelerle sınırlı yöneticide `isler`in (kart, planda planın kendisi ve adımları) her biri ona açık olmalı: kartı hangi kanal açarsa
 * açsın önizleme okunmadan burada sorulur. Şube kütüğünden sonra: o okuma oturumu da okur, kişi artık bellidir
 */
async function roleContext(me: PlanUser, scope: BranchScope, isler: readonly string[], dil: Dil): Promise<{ scope: BranchScope; branches: BranchRow[]; role: OpRole; subeler: BranchRow[] }> {
  const branches = await listBranches();
  for (const tool of isler) kapidanGecir({ tool }, dil);
  // Sözde geçen şube adı bütün etkin şubelerde aranır: müdür başka şubeyi söylediyse kart onun şubesine sormadan yazılmaz
  const subeler = branches.filter((b) => b.active);
  // yönetici-kapsamı: sube kütük sınırlı yöneticide yalnız kendi şubeleri (listBranches), kapsam kıskaçlı
  if (me.role === "admin") return { scope, branches, role: "admin", subeler };
  const own = me.role === "manager" && me.branchId ? branches.filter((b) => b.id === me.branchId && b.active) : [];
  if (!own.length) throw new ToolInputError(ROLE_REFUSAL);
  return { scope: own[0].id, branches: own, role: "manager", subeler };
}

/**
 * Müdürün kartında tutar yok (AS1-6; docs/ROLLER.md › Müdür: maaş, işçilik tutarı ve part-time'ın günlük ücreti ona
 * kapalı): Para etkisi ve kişiye bağlı satır düşer. Önizleme müdürde zaten hesaplamaz (NO_WAGES); bu ikinci kat. Yöneticinin
 * kartı aynı nesne (bayt bayt değişmez). Şubelerle sınırlı yöneticide kişiye bağlı satır ve kişiye bağlı Para etkisi düşer
 */
function forRole<C extends Pick<OpCard, "money" | "lines">>(role: OpRole, card: C, name: OpName): C {
  const sinirli = kapsamliKisiOf() !== null;
  // yönetici-kapsamı: muaf müdürün kartında tutar yok
  if (role === "admin" && !sinirli) return card;
  return { ...card, money: sinirli && !OP_META[name].moneyPersonal ? card.money : [], lines: card.lines.filter((l) => !l.personal) };
}

/** Kart şubelerle sınırlı yöneticiye kapalıysa (arac-kapisi.ts › kartReddi) ret; öbür hesaplarda hiçbir şey yapmaz */
function kapidanGecir(kart: Parameters<typeof kartReddi>[0], dil: Dil): void {
  const ret = kartReddi(kart, dil);
  if (ret) throw new ToolInputError(ret);
}

/** Kartın şubesi: müdürde yalnız kendi şubesi, şubelerle sınırlı yöneticide kendi şubeleri (işletme geneli yalnız onunsa); başkaysa ret */
function ownBranch(me: PlanUser, tool: OpName, branch: string | null, dil: Dil): void {
  // yönetici-kapsamı: sube sınırlı yöneticide kartReddi sorar
  if (me.role !== "admin" && branch !== me.branchId) throw new ToolInputError(OWN_BRANCH_ONLY);
  kapidanGecir({ tool, branch }, dil);
}

/** Gruplu araç → kart ve kendi girdisi (op-specs.ts › islemeCevir); çevrilemeyen girdinin metnini model okur */
function cevir(arac: OpAracAdi, raw: unknown): { name: OpName; input: unknown } {
  try {
    return islemeCevir(arac, raw);
  } catch (e) {
    throw e instanceof IslemHatasi ? new ToolInputError(`Girdi geçersiz: ${e.message}`) : e;
  }
}

/**
 * Modelin girdisinden onay kartı: rol, şema (yeniden), önizleme, plan satırı. `arac`: kartın adı ya da onu taşıyan gruplu
 * araç; saklanan plan her zaman kartın adını taşır. Kart açılamıyorsa (bulunamadı, değişiklik
 * yok) ToolInputError: metni asistana döner. Belirsizlikte (birden çok aday, şube, hafta sınırında gün, tekrar) onun alt
 * sınıfı QuestionError: seçenekli soruyu da taşır (src/lib/assistant/ask.ts). `turns`: konuşma, yalnız netleştirme için.
 * `dil`: kartın dili (isteyenin panel dili); İngilizce kart bunu `card.dil`de taşır, Türkçe kart eskisiyle aynıdır.
 * `oneri`: kartı asistanın önerisi açıyor (AS1-7; src/server/asistan-onerisi.ts): kart aynı yoldan, üstünde işaretiyle.
 * `temiz`: bu yanıtta ve geçmişinde dış metin okunmadı (dis-metin.ts); verilmezse okunmuş sayılır, kart kendiliğinden uygulanmaz.
 * `takip`: son ileti asistanın önerdiği cümleydi (takip önerisi düğmesi): kişinin sözü sayılmaz. `kanal`, `yalnizSube`: istek
 * sesli asistandan (ses-kanali.ts: ücret işi yok, deneme şubesi dışı yok)
 * `standing`: kartı kalıcı izin açıyor (§ 1.24; src/server/kalici-izin.ts): kart aynı yoldan, üstünde iznin kimliği; süresi 24
 * saat (sabah açılan kart gün içinde görülür), plan satırı izne bağlı (`standing_id`). Yalnız koşucunun bağlamında ve izne açık
 * üç işte (izin-kapisi.ts); sınıfı en az `birKez` yazılır, beklerse kişiye her zaman sorulur
 */
export async function planOp(
  me: PlanUser,
  arac: OpAracAdi,
  raw: unknown,
  ctx: { scope: BranchScope; now?: Date; signal?: AbortSignal; turns?: readonly AssistantTurn[]; temiz?: boolean; oneri?: true; takip?: true; standing?: { id: number }; dil?: Dil } & SesKanali,
): Promise<OpCard> {
  const dil = ctx.dil ?? "tr";
  const { red } = onizlemeMetin(dil);
  // Rol araç listesi kurulurken de denetlenir (uç personele kapalı, müdüre yalnız kendi araçları); burada ikinci kez,
  // sözleşmenin roles'uyla (AS1-6)
  // yönetici-kapsamı: muaf personelin reddi
  if (me.role !== "admin" && me.role !== "manager") throw new ToolInputError(ROLE_REFUSAL);
  const { name, input: girdi } = cevir(arac, raw);
  if (!opAllowed(name, me.role)) throw new KartReddi(red.rolBu);
  hicDenetimi(name, dil);
  if (!izinKartiAcilir(name, ctx.standing)) throw new KartReddi(izinMetin(dil).ret.kapali);
  sesIsDenetimi(name, ctx, dil);
  // dil-sabit: girdinin şeması
  const parsed = OP_INPUTS[name].safeParse(girdi);
  // Şemanın iletisini yalnız model okur (planSteps'te de öyle): İngilizce görene kisiyeRet'in genel sözü gider
  if (!parsed.success) throw new ToolInputError(`Girdi geçersiz: ${parsed.error.issues[0]?.message ?? "biçim"}`);
  const input = parsed.data;
  const now = ctx.now ?? new Date();
  const rc = await roleContext(me, ctx.scope, [name], dil);
  const previewed = await previewOf(name).preview(input, { userId: me.id, scope: rc.scope, branches: rc.branches, now, turns: ctx.turns, role: rc.role, dil, ...(ctx.standing ? { standing: true as const } : {}) });
  ownBranch(me, name, previewed.branch, dil);
  sesKartDenetimi(name, previewed, ctx, dil);
  const shown = forRole(rc.role, previewed.card, name);
  const takvim = todayTR(now);
  const { kayitSubesi, adlar = [shown.subject], karisan, sozluk, belirsiz, secenek, degerler, yon, alanlar, birim, durum, kapaliAy } = previewed;
  const karar = kartSinifi(name, {
    geriAlinir: shown.undoable,
    temiz: ctx.temiz,
    durum,
    kapaliAy,
    oneri: ctx.oneri,
    takip: ctx.takip,
    kayitSubesi,
    secili: rc.scope,
    subeler: rc.subeler,
    adlar,
    karisan,
    sozluk,
    belirsiz,
    secenek,
    degerler,
    yon,
    alanlar,
    birim,
    gun: { bugun: takvim, gece: businessDate(now) !== takvim },
    ingilizce: dil === "en",
    ...kisininSozu(ctx.turns),
  });
  // Ses kanalı sınıfı yalnız yükseltir: deneme modunda bütün işletmeyi etkileyen kayıt sorulmadan yazılmaz
  const neden = karar.sinif === "hemen" ? denemeNedeni(name, previewed, ctx) : null;
  // Kalıcı iznin kartı onay beklerse kişiye sorulur; nedeni kişinin sözü değil, kartın üstündeki izin satırı söyler
  const sorma = ctx.standing ? { sinif: yuksekSinif(karar.sinif, "birKez") } : neden ? { sinif: yuksekSinif(karar.sinif, "birKez"), neden } : karar;
  const plan = { ...previewed, card: { ...shown, ...(ctx.oneri ? { oneri: true as const } : {}), ...(ctx.standing ? { izin: ctx.standing.id } : {}), ...cardDil(dil), ...sorma, ...(ctx.kanal === "ses" && previewed.soz ? { soz: previewed.soz } : {}) } };
  doubleConfirm(name, plan.card, dil);
  // Aracın süresi doldu ya da yanıt durduruldu: plan satırı açılmaz (model başarısız saydı, kart gösterilmeyecek)
  if (ctx.signal?.aborted) throw new KartReddi(red.zaman);
  const expiresAt = new Date(now.getTime() + (ctx.standing ? STANDING_CARD_MS : OP_TTL_MS));
  const { id } = await createPlan({ userId: me.id, tool: name, input, preview: { card: plan.card, args: plan.args, before: plan.before }, branch: plan.branch, expiresAt, standingId: ctx.standing?.id });
  const note = (input as { not?: string }).not;
  return { ...plan.card, id, tool: name, note: note ? cleanName(note, 200) : null, expiresAt: expiresAt.toISOString() };
}

/** Kartın dili yalnız İngilizcede yazılır: Türkçe kartın kaydı ve ekrana gideni eskisiyle bayt bayt aynı */
const cardDil = (dil: Dil): Pick<OpCard, "dil"> => (dil === "en" ? { dil } : {});

type Built = Plan<unknown, unknown>;
const previewOf = (name: OpName) => PREVIEWS[name] as unknown as { preview(i: unknown, c: unknown): Promise<Built> };

/** Adımın hatası planın hatası olur: hangi adım olduğu öne eklenir (soru seçenekleriyle kalır) */
function stepError(e: unknown, k: number, name: OpName): unknown {
  if (e instanceof QuestionError) return new QuestionError(`${k}. adım (${name}): ${e.message} Plan kartı açılmadı; kullanıcının yanıtıyla bütün planı yeniden hazırla.`, e.question);
  // Tek kartın "kart açılmadı" sonu planınkiyle yer değiştirir (iki kez söylenmez)
  if (e instanceof ToolInputError) return new ToolInputError(`${k}. adım (${name}): ${e.message.replace(/[,;]?\s*[Kk]art açılmadı\.?\s*$/, ".").replace(/\.\.$/, ".")} Plan kartı açılmadı.`);
  return e;
}

/**
 * Çok adımlı plan (AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17): modelin adımlarından TEK plan kartı. Her adım tek kartın
 * yolundan geçer: rol (sözleşmeden), girdi aracın kendi zod şemasıyla, önizleme (salt okur; belirsizlikte soru, değişiklik
 * yoksa ya da kapalı aya düşüyorsa hata). Bir adımda soru ya da hata çıkarsa plan açılmaz (satır yazılmaz). Sonra planın
 * biçimi: en çok 8 adım ve 50 kayıt, geri alması olmayan adım yalnız sonda (checkPlan), iki adım aynı kayda (tedarikçinin
 * hesabındaki sayılmamış ödeme dahil) dokunmaz. Kartının hesabına giren kaydı başka adım değiştiren adımın kartı bunu en
 * üstte uyarır (ürün fiyatı ve reçetesindeki hammaddenin fiyatı). Planın satırı ve adımlarınınki tek işlemde yazılır.
 * Burada da hiçbir eylem çağrılmaz.
 */
export async function planSteps(me: PlanUser, raw: unknown, ctx: { scope: BranchScope; now?: Date; signal?: AbortSignal; turns?: readonly AssistantTurn[]; dil?: Dil } & SesKanali): Promise<OpCard> {
  const dil = ctx.dil ?? "tr";
  // yönetici-kapsamı: muaf personelin reddi
  if (me.role !== "admin" && me.role !== "manager") throw new ToolInputError(ROLE_REFUSAL);
  // dil-sabit: girdinin şeması
  const parsed = PLAN_KAYDI.safeParse(raw);
  if (!parsed.success) throw new ToolInputError(`Girdi geçersiz: ${parsed.error.issues[0]?.message ?? "biçim"}`);
  const steps: { name: OpName; input: unknown }[] = [];
  for (const [i, adim] of parsed.data.adimlar.entries()) {
    const k = i + 1;
    let ham: unknown;
    try {
      ham = JSON.parse(adim.girdi);
    } catch {
      throw new ToolInputError(`${k}. adımın girdisi (${adim.islem}) tek bir JSON nesnesi olmalı.`);
    }
    // Gruplu aracın adı önce karta çevrilir; rol, şema ve saklanan adım kartın adıyladır
    let a: { islem: OpName };
    let json: unknown;
    try {
      const c = islemeCevir(adim.islem, ham);
      a = { islem: c.name };
      json = c.input;
    } catch (e) {
      throw e instanceof IslemHatasi ? new ToolInputError(`${k}. adımın girdisi geçersiz (${adim.islem}): ${e.message}`) : e;
    }
    if (!opAllowed(a.islem, me.role)) throw new ToolInputError(`${k}. adım (${a.islem}): bu işlemin kartını bu rol açamaz.`);
    hicDenetimi(a.islem, dil);
    sesIsDenetimi(a.islem, ctx, dil);
    // dil-sabit: girdinin şeması
    const input = OP_INPUTS[a.islem].safeParse(json);
    if (!input.success) {
      const issue = input.error.issues[0];
      throw new ToolInputError(`${k}. adımın girdisi geçersiz (${a.islem}): ${issue ? `${issue.path.join(".") || "girdi"}: ${issue.message}` : "biçim"}`);
    }
    steps.push({ name: a.islem, input: input.data });
  }
  const now = ctx.now ?? new Date();
  const rc = await roleContext(me, ctx.scope, [PLAN_TOOL, ...steps.map((st) => st.name)], dil);
  const built: Built[] = [];
  // Sırayla: soru ilk belirsiz adımdan gelir, kullanıcı tek tek yanıtlar
  for (const [i, st] of steps.entries()) {
    try {
      const b = await previewOf(st.name).preview(st.input, { userId: me.id, scope: rc.scope, branches: rc.branches, now, turns: ctx.turns, role: rc.role, dil });
      ownBranch(me, st.name, b.branch, dil);
      sesKartDenetimi(st.name, b, ctx, dil);
      built.push({ ...b, card: forRole(rc.role, b.card, st.name) });
      doubleConfirm(st.name, built[i].card, dil);
    } catch (e) {
      throw stepError(e, i + 1, st.name);
    }
    if (ctx.signal?.aborted) throw new KartReddi(onizlemeMetin(dil).red.zaman);
  }
  const records = built.reduce((n, b, i) => n + stepRecords(steps[i].name, b.args, b.before), 0);
  const shape = checkPlan(built, { undoable: (b) => b.card.undoable }, records);
  if (shape) throw new ToolInputError(`${shape} Plan kartı açılmadı: sırayı değiştir ya da o işi ayrı kartla iste.`);
  const keyed = steps.map((st, i) => ({ name: st.name, args: built[i].args, keys: built[i].keys, touches: built[i].touches, reads: built[i].reads }));
  const clash = planClash(keyed);
  if (clash) throw new ToolInputError(clashMessage(clash));
  if (ctx.signal?.aborted) throw new KartReddi(onizlemeMetin(dil).red.zaman);
  const reads = planReads(keyed);
  const stepCards: OpPlanStepCard[] = built.map((b, i) => ({
    ...b.card,
    ...(reads[i].length ? { warnings: [readsWarning(steps[i].name, reads[i], dil), ...b.card.warnings] } : {}),
    tool: steps[i].name,
  }));
  const body = { ...planCardBody(stepCards, dil), ...cardDil(dil), sinif: yuksekSinif(planSinifi(steps.map((st) => st.name)), built.some((b) => b.kapaliAy) ? "ikiKez" : "birKez") };
  const expiresAt = new Date(now.getTime() + OP_TTL_MS);
  const common = new Set(built.map((b) => b.branch));
  const { id } = await createStepPlan({
    userId: me.id,
    tool: PLAN_TOOL,
    // Saklanan plan kartların adını ve kendi girdilerini taşır (gruplu aracın adı ve `is` değeri değil)
    input: { ...parsed.data, adimlar: steps.map((st) => ({ islem: st.name, girdi: JSON.stringify(st.input) })) },
    preview: { card: body, steps: steps.length },
    // Bütün adımlar aynı şubedeyse o (kalıcı silme planı onunla bulur); değilse boş, her adım kendi şubesiyle
    branch: common.size === 1 ? [...common][0] : null,
    expiresAt,
    steps: steps.map((st, i) => ({ tool: st.name, input: st.input, preview: { card: stepCards[i], args: built[i].args, before: built[i].before }, branch: built[i].branch })),
  });
  const note = parsed.data.not;
  return { ...body, subject: `${body.subject} · plan #${planShortId(id)}`, id, tool: PLAN_TOOL, note: note ? cleanName(note, 200) : null, expiresAt: expiresAt.toISOString() };
}
