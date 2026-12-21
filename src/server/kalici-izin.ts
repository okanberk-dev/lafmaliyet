import "server-only";

import { eq } from "drizzle-orm";

import { needsTwoFactorSetup } from "@/lib/admin-security";
import { QuestionError } from "@/lib/assistant/ask";
import { errorTag } from "@/lib/assistant/error-tag";
import {
  describeStanding,
  isoWeekday,
  standingLabel,
  standingRunOf,
  standingBreach,
  standingEnd,
  standingInput,
  standingTemplateOf,
  standingToolRefusal,
  type StandingBreach,
  type StandingRun,
  type StandingRunStatus,
  type StandingTool,
} from "@/lib/assistant/kalici-izin";
import { moneyLines } from "@/lib/assistant/op-contract";
import { isOpStatus, type OpCard, type OpCardState } from "@/lib/assistant/ops";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { OP_INPUTS } from "@/lib/assistant/op-specs";
import { stepRecords } from "@/lib/assistant/plan-card";
import { ALL_BRANCHES, tillBranches } from "@/lib/branches";
import { ToolInputError } from "@/lib/mcp/answers/common";
import { ANA_PARA_BICIMI, subeParasi } from "@/lib/para";
import { todayTR } from "@/lib/reminders";
import { isRetiredRole } from "@/lib/roles";
import { confirmOp, readOp } from "@/server/assistant-ops/confirm";
import { planOp } from "@/server/assistant-ops/plan";
import { getPlan } from "@/server/assistant-ops/store";
import { withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kaliciIzinAdina } from "@/server/kalici-izin-baglami";

import { claimStanding, closeStanding, markStandingLate, openStanding, saveStandingRun, type StandingRow } from "./kalici-izin-kayit";

/*
 * Kalıcı iznin sabah işi (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21; tasarım docs/planlar/asistan-2.md § 4.9).
 * cron/gunluk her sabah bir kez çağırır. İzin tablosu boş başlar: yönetici Ayarlar'da izin vermedikçe burada hiçbir şey
 * yazılmaz (tests/asistan-kalici-izin-db.test.ts).
 *
 * Her açık izin için sırayla:
 * 1. Kapanış: süresi (en çok 90 gün) dolan, izni veren hesabı pasifleşen ya da kaldırılan, yöneticiliği düşen, şubesi
 *    kapanan ya da kalıbı bozuk izin kapanır (günü gelmese de). Kapanış zile düşer.
 * 2. Gün: haftanın günü seçili değilse ya da bugün çalıştıysa geçilir. Çalıştırma tek koşullu UPDATE ile üstlenilir: aynı
 *    izin aynı gün iki kez çalışmaz. Üstlenirken sonuç yerine "sonucu belirsiz" yazılır (çalıştırma yarıda kesilirse zilde ve
 *    Ayarlar'da öyle görünür); sonuç gelince üzerine yazılır.
 * 3. Kuru çalıştırma: kalıbın bugünkü girdisiyle sohbetin kart yolu (planOp: rol, girdinin şeması, önizleme; salt okur, yalnız
 *    bekleyen plan satırı yazar). Değişiklik yoksa ya da kart açılamıyorsa (bulunamadı, kapalı ay, soru) iş yok.
 * 4. Sınır: değişecek kayıt sayısı ve para etkisi iznin sınırını aşarsa YAZILMAZ: kart onay bekler (24 saat; zil "onayınızı
 *    bekliyor", Ayarlar'da "Kartı aç").
 * 5. Uygulama: kartın Onayla'sının yolu (confirmOp): planın tek kullanımlık tüketimi, yeniden ayrıştırma, bayatlık, asıl
 *    eylem kendi yetki, şube kilidi, kapalı ay ve mühür denetimleriyle, ardından doğrulama. İş izni verenin adına çalışır
 *    (kaliciIzinAdina: eylemin kapısı oturumu iznin sahibinden okur; rol bugünkü satırdan) ve işlem geçmişine "asistan
 *    aracılığıyla · kalıcı izin #…" düşer. Geri al 24 saat (zil ve Ayarlar).
 *
 * Asistanın acil kapatması (ASISTAN_KAPALI=1) açıkken adım hiçbir şey yapmaz. Hiçbir hata öteki izinleri ve sabah işinin
 * geri kalanını durdurmaz: her iznin sonucu kendi satırına (`last_run`) yazılır. Sabah işinin süresi yetmediği için bugün
 * başlanamayan izin de iz bırakır: "yapılamadı" sonucu (zil, Ayarlar) ve adımın notunda sayısı (`skipped`).
 */

export interface StandingSummary {
  /** Bugün çalışan izin */
  ran: number;
  applied: number;
  cards: number;
  /** Değişiklik yoktu, kart açılamadı ya da yapılamadı / sonucu belirsiz */
  idle: number;
  failed: number;
  closed: number;
  /** Günü gelmişti ama sabah işinin süresi yetmediği için başlanamadı (sonucu "yapılamadı" yazıldı) */
  skipped: number;
}

interface Owner {
  id: number;
  name: string;
  role: string;
  active: boolean;
  totpEnabled: boolean;
  branchId: string | null;
}

async function ownerOf(userId: number): Promise<Owner | null> {
  const [u] = await getDb()
    .select({ id: s.users.id, name: s.users.name, role: s.users.role, active: s.users.active, totpEnabled: s.users.totpEnabled, branchId: s.users.branchId })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  return u ?? null;
}

/**
 * İzin kapanmalı mı: nedeni ya da null. `tills`: kütükte etkin fiziksel şubelerin kimlikleri; şubeli iznin şubesi aralarında
 * değilse (pasife alındı, fiziksel değil) izin kapanır: önizleme şubeyi bulamaz, her seçili sabah yapılamazdı
 */
export function closeReasonOf(row: Pick<StandingRow, "tool" | "template" | "branch" | "createdAt" | "expiresAt">, owner: Owner | null, now: Date, tills: ReadonlySet<string>): string | null {
  if (standingEnd(row).getTime() <= now.getTime()) return "Süresi doldu";
  if (!owner || !owner.active || isRetiredRole(owner.role)) return "İzni veren hesap pasif";
  if (owner.role !== "admin") return "İzni verenin rolü değişti (artık yönetici değil)";
  if (standingToolRefusal(row.tool) || !standingTemplateOf(row.tool, row.template).ok) return "İzin artık geçerli değil";
  if (row.branch && !tills.has(row.branch)) return "Şubesi kapalı";
  return null;
}

/**
 * Önizlemenin sorusu (QuestionError: birden çok ürün eşleşti …) modele yazılmıştır ("Kullanıcıya sor"); sabah işinde
 * soracak kimse yok. Zile ve Ayarlar'a bu sabit metin yazılır
 */
export const STANDING_AMBIGUOUS = "İzin bugün tek bir kayda çözülemedi (ör. ürünün adı birden çok ürüne uyuyor); hiçbir şey yazılmadı. İzni kapatıp daha açık bir adla yeniden verin.";

/** Üstlenilen çalıştırmanın sonuç gelene dek yazılan hâli: işlev yarıda kesilirse zilde ve Ayarlar'da bu görünür */
export const STANDING_INTERRUPTED = "Çalıştırma yarıda kesildi, sonucu yazılamadı; iş yapılmış olabilir. İlgili ekranda ya da Kartı aç ile denetleyin.";

/** Sabah işinin süresi yetmediği için başlanamayan iznin sonucu (gün üstlenilmez: aynı gün yeniden çalıştırılan sabah işi dener) */
export const STANDING_LATE = "Sabah işinin süresi yetmediği için bugün çalışmadı; hiçbir şey yazılmadı. İzin, seçili bir sonraki gününde yeniden denenir.";

const run = (day: string, now: Date, status: StandingRunStatus, message: string, opId?: string): StandingRun => ({ day, at: now.toISOString(), status, message, ...(opId ? { opId } : {}) });

/** Sınır aşımının metni (para, iznin şubesinin para biriminde; şubesiz işte ana para birimi) */
function breachText(b: StandingBreach, currency: Parameters<typeof subeParasi>[0]): string {
  if (b.kind === "kayit") return `${b.value} kayıt değişecekti, izninizin sınırı ${b.limit}: yazılmadı, kart onayınızı bekliyor.`;
  const p = currency ? subeParasi(currency) : ANA_PARA_BICIMI;
  return `Para etkisi ${p.money(b.value)}, izninizin sınırı ${p.money(b.limit)}: yazılmadı, kart onayınızı bekliyor.`;
}

/** Değişecek kayıt sayısı, planın saklanan verisinden (okunamazsa sonsuz: sınır aşılmış sayılır, yalnız kart) */
async function recordsOf(tool: StandingTool, opId: string, userId: number): Promise<number> {
  const row = await getPlan(opId, userId);
  if (!row) return Number.POSITIVE_INFINITY;
  const stored = (row.preview ?? {}) as { args?: unknown; before?: unknown };
  return stepRecords(tool, stored.args, stored.before);
}

/** Bir iznin bugünkü çalıştırması (izni verenin adına); hiçbir koşulda fırlatmaz */
async function runOne(row: StandingRow, owner: Owner, day: string, now: Date): Promise<StandingRun> {
  const tool = row.tool as StandingTool;
  const tpl = standingTemplateOf(tool, row.template);
  if (!tpl.ok) return run(day, now, "yapilamadi", "İznin ayrıntısı okunamadı; hiçbir şey yazılmadı.");
  const input = standingInput(tool, tpl.value, day);
  if (!OP_INPUTS[tool].safeParse(input).success) return run(day, now, "yapilamadi", "İznin bugünkü girdisi geçersiz; hiçbir şey yazılmadı.");
  const scope = row.branch ?? ALL_BRANCHES;
  const me = { id: owner.id, name: owner.name, role: "admin" as const };
  try {
    return await kaliciIzinAdina({ userId: owner.id, standingId: row.id }, () =>
      withBranchScope(scope, async () => {
        let cardId: string;
        let money: ReturnType<typeof moneyLines>;
        try {
          const card = await planOp(me, tool, input, { scope, now, standing: { id: row.id } });
          cardId = card.id;
          money = moneyLines(card.money);
        } catch (e) {
          // Kart açılmadı (değişiklik yok, bulunamadı, kapalı ay, soru): hiçbir şey yazılmadı. Sorunun metni modele yazılmıştır
          if (e instanceof QuestionError) return run(day, now, "yapilamadi", STANDING_AMBIGUOUS);
          if (e instanceof ToolInputError) return run(day, now, /değişiklik yok/.test(e.message) ? "degisiklik-yok" : "yapilamadi", e.message.slice(0, 300));
          throw e;
        }
        // Kart açıldı: yarıda kesilirse "Kartı aç" bu kartı bulsun (yazılamazsa üstlenirken yazılan sonuç kalır; iş sürer)
        await saveStandingRun(row.id, run(day, now, "belirsiz", STANDING_INTERRUPTED, cardId)).catch((e: unknown) => console.error("[kalıcı izin] ara sonuç", row.id, errorTag(e)));
        const breach = standingBreach(row, await recordsOf(tool, cardId, owner.id), money);
        if (breach) {
          const branch = row.branch ? ((await listBranches()).find((b) => b.id === row.branch) ?? null) : null;
          return run(day, now, "kart", breachText(breach, branch), cardId);
        }
        const out = await confirmOp(me, cardId, now);
        if (out.status === "done") return run(day, now, "yapildi", out.message.slice(0, 300), cardId);
        if (out.status === "unknown") return run(day, now, "belirsiz", out.message.slice(0, 300), cardId);
        return run(day, now, "yapilamadi", out.message.slice(0, 300), cardId);
      }),
    );
  } catch (e) {
    // Asıl eylemin kapısı (requireUser, requireAdmin, requireCan) yazmadan önce yönlendirir: iznin sahibi kuru
    // çalıştırmadan sonra pasifleşti ya da rolü düştü. Hiçbir şey yazılmadı (eylem kapıdan geçmedi)
    if (isRedirect(e)) return run(day, now, "yapilamadi", GATE_REFUSED);
    console.error("[kalıcı izin] çalıştırma", row.id, errorTag(e));
    return run(day, now, "belirsiz", "Beklenmeyen bir hata oldu; iş yapılmış olabilir. İlgili ekranda denetleyin.");
  }
}

export const GATE_REFUSED = "İzni veren asıl eylemin yetki denetiminden geçmedi (hesabı ya da rolü değişti); hiçbir şey yazılmadı.";

/** Next'in yönlendirmesi (redirect(): ileti "NEXT_REDIRECT", özet "NEXT_REDIRECT;…") */
const isRedirect = (e: unknown): boolean =>
  e instanceof Error && (e.message === "NEXT_REDIRECT" || String((e as { digest?: unknown }).digest ?? "").startsWith("NEXT_REDIRECT"));

/**
 * Sabah işinin adımı: bugünün (İstanbul takvim günü) izinlerini çalıştırır. `deadline` (ms, Date.now ölçeğinde) geçince yeni
 * izne başlanmaz (başlamış olan biter): günü gelmiş kalanların sonucu "yapılamadı" yazılır (zil, Ayarlar), sayısı `skipped`
 */
export async function runStandingPermissions(now: Date = new Date(), opts: { deadline?: number } = {}): Promise<StandingSummary> {
  const day = todayTR(now);
  const summary: StandingSummary = { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 };
  // Asistanın acil kapatması (ASISTAN_KAPALI=1) kalıcı izinleri de durdurur: hiçbir izin çalışmaz, hiçbiri kapanmaz
  if (!assistantEnabled()) return summary;
  const rows = await openStanding(day);
  if (!rows.length) return summary;
  const tills = new Set(tillBranches(await listBranches()).map((b) => b.id));
  for (const [i, row] of rows.entries()) {
    if (opts.deadline !== undefined && Date.now() > opts.deadline) {
      // Süre yetmedi: günü gelmiş kalanlar iz bıraksın (tek UPDATE; gün üstlenilmez, bugün başka bir koşu alabilir)
      const late = rows.slice(i).filter((r) => r.weekdays.includes(isoWeekday(day)));
      try {
        summary.skipped += await markStandingLate(
          late.map((r) => r.id),
          day,
          run(day, now, "yapilamadi", STANDING_LATE),
        );
      } catch (e) {
        console.error("[kalıcı izin] süre", errorTag(e));
        summary.skipped += late.length;
      }
      break;
    }
    try {
      const owner = await ownerOf(row.userId);
      const reason = closeReasonOf(row, owner, now, tills);
      if (reason) {
        if (await closeStanding(row.id, reason, null, now, run(day, now, "kapandi", `Kalıcı izin kapandı: ${reason.toLocaleLowerCase("tr-TR")}. ${describeStanding(row.tool, row.template)}.`))) summary.closed++;
        continue;
      }
      if (!row.weekdays.includes(isoWeekday(day))) continue;
      // İki adımlıyı kurmamış yönetici (zorunluluk açıkken) paneli kullanamaz; izni de çalışmaz (kapanmaz: kurunca sürer)
      if (needsTwoFactorSetup(owner!)) {
        if (await claimStanding(row.id, day, run(day, now, "belirsiz", STANDING_INTERRUPTED))) {
          await saveStandingRun(row.id, run(day, now, "yapilamadi", "İki adımlı doğrulamayı kurmadan kalıcı izin çalışmaz; hiçbir şey yazılmadı."));
          summary.failed++;
        }
        continue;
      }
      const claimed = await claimStanding(row.id, day, run(day, now, "belirsiz", STANDING_INTERRUPTED));
      if (!claimed) continue;
      summary.ran++;
      const r = await runOne(claimed, owner!, day, now);
      await saveStandingRun(row.id, r);
      if (r.status === "yapildi") summary.applied++;
      else if (r.status === "kart") summary.cards++;
      else if (r.status === "degisiklik-yok") summary.idle++;
      else summary.failed++;
    } catch (e) {
      console.error("[kalıcı izin]", row.id, errorTag(e));
      summary.failed++;
    }
  }
  return summary;
}

/**
 * Ayarlar'daki "Kartı aç" (yalnız izni veren yönetici): iznin son çalıştırmasının kartı ve bugünkü durumu (readOp: salt
 * okur). Kart sohbete düşer; Onayla, Vazgeç ve Geri al kartın kendi düğmeleridir (confirmOp, undoOp), burada hiçbir şey
 * yazılmaz
 */
export async function standingCardFor(me: { id: number; name: string }, standingId: number, now: Date = new Date()): Promise<{ ok: true; label: string; state: OpCardState } | { ok: false; message: string }> {
  const [row] = await getDb().select().from(s.assistantStanding).where(eq(s.assistantStanding.id, standingId)).limit(1);
  if (!row || row.userId !== me.id) return { ok: false, message: "Bu iznin kartını yalnız izni veren açar." };
  const opId = standingRunOf(row.lastRun)?.opId;
  if (!opId) return { ok: false, message: "Bu iznin açılacak bir kartı yok." };
  const plan = await getPlan(opId, me.id);
  const stored = ((plan?.preview ?? {}) as { card?: Omit<OpCard, "id" | "tool" | "expiresAt" | "note"> }).card;
  if (!plan || !stored) return { ok: false, message: "Kart bulunamadı." };
  const card: OpCard = { ...stored, id: plan.id, tool: plan.tool, note: null, expiresAt: plan.expiresAt.toISOString() };
  const out = await readOp({ id: me.id, name: me.name, role: "admin" }, opId, now);
  const current = out.current;
  if (!current || !isOpStatus(current.status)) return { ok: false, message: out.message };
  const state: OpCardState = {
    card,
    status: current.status,
    ...(current.status === "pending" ? {} : { message: out.message }),
    undoUntil: current.undoUntil,
    ...(current.status === "done" && current.verify ? { verify: current.verify } : {}),
  };
  return { ok: true, label: standingLabel(row.tool), state };
}
