"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { zMetin } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { carryCheck, changesText, diffText } from "@/lib/cash-report";
import { approvalLine, CASH_REQUEST_TEXT, correctionLog, lateApprovalLine, lateLog, reasonLog } from "@/lib/cash-requests";
import { MAX_REPORT_PHOTOS } from "@/lib/photo-rules";
import { longDateTR } from "@/lib/reminders";
import { asActor, opsLevel } from "@/lib/roles";
import { emailErrorFor } from "@/lib/staff-errors";
import { HANDED_TO_MAX } from "@/lib/teslim";
import { requireCan } from "@/server/auth/dal";
import { reviewBranchRefusal } from "@/server/staff-requests/branch";
import { formTillBranch, withBranchScope } from "@/server/branch-scope";
import { proposeLateReport } from "@/server/cash/late";
import { emailReport, type CashEmailOutcome } from "@/server/cash/report-email";
import { okcFieldsIn, reportSchema } from "@/server/cash/report-store";
import { proposeCashCorrection, proposeCashDelete, reviewCashRequestCore } from "@/server/cash/requests";
import { cashReportIntegrity, nextReportAfter, toCashDTO } from "@/server/data/cash-reports";
import { assertMonthOpen } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { kayitParasi } from "@/server/para";
import { pushDecision, pushNewRequest } from "@/server/staff-requests/push";

import { istekDili } from "@/server/dil";
import { logActivity } from "./log";
import { attempt, UserError, zDate, zOptText } from "./util";

// Personelin kasa raporu istekleri ve yöneticinin kararı (docs/KASA-RAPORU.md › Sonradan düzeltme ve silme isteği, Geç
// rapor; docs/ONAYLAR.md). Kuralların çekirdeği src/server/cash/requests.ts ve late.ts; bu dosyada yalnız uçlar. "use server" dosyasındaki
// her dışa açık işlev bir uçtur: her biri kendi oturum ve rol denetimini yapar, yardımcı dışa verilmez. Geri çekme genel
// eylemle (src/server/actions/staff-requests.ts withdrawStaffRequest).

const clientKey = z
  .string()
  .min(8)
  .max(80)
  .nullish()
  .transform((v) => v ?? null);

/**
 * Formun gösterdiği kasa (docs/SUBE.md › Yazarken hangi şube): istek o şubenin gününe açılır, gönderim anındaki seçime
 * değil (formTillBranch). Göndermeyen eski sekmede seçili kasa
 */
const tillId = z.string().max(BRANCH_ID_MAX).nullish();

/**
 * İsteğin çekirdeği formun kasasının kapsamında: kilit, kapı ve okumalar o şubenin. Tutarlar o şubenin para biriminde
 * (küsuratsız para biriminde küsurat çekirdekte reddedilir); istek Onaylar'da aynı para biriminde karara bağlanır
 */
const inFormTill = async <T>(raw: string | null | undefined, fn: (till: string) => Promise<T>): Promise<T> => {
  const till = await formTillBranch(raw);
  return withBranchScope(till, () => fn(till));
};

const correctionSchema = z.object({
  date: zDate,
  baseRevision: z.number().int().min(1),
  branchId: tillId,
  fields: reportSchema.omit({ date: true, countedBy: true, revision: true, photos: true }),
  countedBy: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((v) => v ?? null),
  message: z.string().trim().min(5, zMetin(kasaHata, (m) => m.nedeniEnAz5Karakterle)).max(500, zMetin(kasaHata, (m) => m.nedenEnCok500Karakter)),
  clientKey,
});

/**
 * Personel: kayıtlı raporun düzeltme önerisi (kilitli gün ya da ertesi gün kasa alanı / sayan). Rapor onaya kadar
 * değişmez; aynı gün için bekleyen öneri varsa güncellenir. Dönüşte yalnız isteğin kimliği ve sürümü.
 */
export async function requestCashCorrection(input: z.input<typeof correctionSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz");
    // Yönetici ve müdür doğrudan düzeltir (src/lib/roles.ts › opsLevel)
    if (opsLevel(me.role) === "admin") throw new UserError(CASH_REQUEST_TEXT.adminDirect);
    const parsed = correctionSchema.parse(input);
    // Yazarkasa alanları kayıtlı biçime (kural formla aynı metinle; dalga 13)
    const data = { ...parsed, fields: okcFieldsIn(parsed.fields) };
    // Kapalı ayın raporu için öneri açılmaz (onayda da denetlenir; docs/DONEM-KAPANISI.md §2a); kilit yazımla aynı işlemde
    const { row, changes, created } = await inFormTill(parsed.branchId, () => proposeCashCorrection(getDb(), asActor(me, "staff"), data, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, data.date) }));
    pushNewRequest({ row, created });
    await logActivity(me, "Kasa düzeltmesi önerildi", correctionLog({ date: data.date, changes, reason: data.message }));
    refresh();
    return { id: row.id, version: row.version };
  });
}

const deleteSchema = z.object({
  date: zDate,
  baseRevision: z.number().int().min(1),
  branchId: tillId,
  message: z.string().trim().min(3, zMetin(kasaHata, (m) => m.nedeniniYazin)).max(500, zMetin(kasaHata, (m) => m.nedenEnCok500Karakter)),
  clientKey,
});

/** Personel: raporun silinmesini ister (bugün ya da dün); rapor silinene kadar yerinde kalır */
export async function requestCashDelete(input: z.input<typeof deleteSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz");
    if (opsLevel(me.role) === "admin") throw new UserError(CASH_REQUEST_TEXT.adminDirect);
    const data = deleteSchema.parse(input);
    const { row, created } = await inFormTill(data.branchId, () => proposeCashDelete(getDb(), asActor(me, "staff"), data, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, data.date) }));
    pushNewRequest({ row, created });
    await logActivity(me, "Kasa raporunun silinmesi istendi", [longDateTR(data.date, "tr"), reasonLog(data.message)].filter(Boolean).join(" · "));
    refresh();
    return { id: row.id, version: row.version };
  });
}

const lateSchema = reportSchema.omit({ countedBy: true, revision: true, photos: true }).extend({
  zNo: z.string().trim().min(1, zMetin(kasaHata, (m) => m.zNoGerekli)).max(30),
  reason: z.string().trim().min(3, zMetin(kasaHata, (m) => m.gecGirmeNedeniniYazin)).max(300, zMetin(kasaHata, (m) => m.nedenEnCok300Karakter)),
  requestVersion: z.number().int().min(0),
  // En az kaç fotoğraf: günün kasasına göre çekirdekte (ModPOS Z; AsilPOS gününde gün sonu geldiyse hiç, gelmediyse yazarkasa Z)
  photoIds: z.array(z.number().int().positive()).max(MAX_REPORT_PHOTOS),
  handedTo: z.discriminatedUnion("kind", [z.object({ kind: z.literal("user"), id: z.number().int().positive() }), z.object({ kind: z.literal("banka") }), z.object({ kind: z.literal("ad"), name: z.string().trim().min(1).max(HANDED_TO_MAX) })]).nullable(),
  branchId: tillId,
  clientKey,
});

/**
 * Personel: dünden eski, son 14 günün raporu girilmemiş bir gününü Z fotoğrafı ve Z no ile onaya gönderir (geç rapor).
 * Rapor onaya kadar hiçbir hesaba girmez; aynı gün için bekleyen isteği varsa güncellenir. Dönüşte isteğin kimliği,
 * sürümü ve kişinin kendi yazdığı sayılardan kasa farkı.
 */
export async function requestLateCashReport(input: z.input<typeof lateSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz");
    if (opsLevel(me.role) === "admin") throw new UserError(CASH_REQUEST_TEXT.adminDirect);
    const { reason, requestVersion, photoIds, handedTo, clientKey: key, branchId, ...form } = lateSchema.parse(input);
    const fields = okcFieldsIn(form);
    const { out, para } = await inFormTill(branchId, async (till) => ({
      out: await proposeLateReport(getDb(), asActor(me, "staff"), { fields, reason, requestVersion, photoIds, handedTo, clientKey: key }, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, fields.date) }),
      para: await kayitParasi(till),
    }));
    pushNewRequest(out);
    if (out.created || out.row.version > 1) {
      await logActivity(me, "Geç kasa raporu onaya gönderildi", lateLog({ date: fields.date, zTotal: fields.zTotal, cashDiff: out.cashDiff, reason }, para));
    }
    refresh();
    return { id: out.row.id, version: out.row.version, cashDiff: out.cashDiff };
  });
}

const reviewSchema = z.object({
  id: z.number().int().positive(),
  seenVersion: z.number().int().min(1),
  seenRevision: z.number().int().min(0).nullable(),
  decision: z.enum(["approve", "reject", "close"]),
  note: zOptText(300),
  /** Geç rapor, "Düzeltip onayla": yöneticinin değerleri */
  fields: reportSchema.omit({ date: true, countedBy: true, revision: true, photos: true }).nullish(),
  /** Geç rapor: teslimi aldım / bankada gördüm */
  handoverSeen: z.boolean().optional(),
});

/**
 * Yönetici: kasa isteğini karara bağlar (Onaylar › Kasa). Düzeltme onayında rapor yeni sürümle kaydedilir ve alıcılara
 * onay satırıyla e-postalanır; silme onayında rapor silinir; geç rapor onayında rapor isteyenin adıyla girilir ("Düzeltip
 * onayla": yöneticinin değerleri 2. sürüm) ve yalnız onayda e-postalanır. Not personele görünür (tutar yazılmaz).
 */
export async function reviewCashRequest(input: z.input<typeof reviewSchema>) {
  return attempt(async () => {
    // Yönetici ve müdür (yalnız şubesinin isteği; reviewBranchRefusal)
    const me = await requireCan("onay", "sube");
    const parsed = reviewSchema.parse(input);
    const branchRefusal = await reviewBranchRefusal(getDb(), me, parsed.id);
    if (branchRefusal) throw new UserError(branchRefusal);
    const data = { ...parsed, fields: parsed.fields ? okcFieldsIn(parsed.fields) : parsed.fields };
    // Onay kapalı aya rapor yazar ya da siler: istek açıldıktan sonra kapanan ayda onay reddedilir (ret ve kapatma serbest);
    // kilit onayla aynı işlemde
    const out = await reviewCashRequestCore(getDb(), asActor(me, opsLevel(me.role)), data, undefined, {
      beforeWrite: async (tx) => {
        if (parsed.decision !== "approve") return;
        const [req] = await tx.select({ day: s.staffRequests.day }).from(s.staffRequests).where(eq(s.staffRequests.id, parsed.id)).limit(1);
        await assertMonthOpen(tx, req?.day);
      },
    });
    pushDecision(out.request);
    const who = out.request.requestedByName;
    const note = out.request.reviewNote ? ` · not: ${out.request.reviewNote}` : "";
    let email: CashEmailOutcome | null = null;
    let revision: number | null = null;
    let next: { date: string; opening: number } | null = null;
    let nextBroken = false;
    if (out.status === "approved" && out.kind === "kasa-duzeltme") {
      const date = out.report.date;
      revision = out.report.revision;
      email = await emailReport(out.report.id, { approval: (dil) => approvalLine(who, me.name, dil) });
      await logActivity(me, "Kasa düzeltmesi onaylandı", `${longDateTR(date, "tr")} (${who} önerdi): ${changesText(out.changes, "tr")}${note}`);
      const [integrity, nextReport] = await Promise.all([cashReportIntegrity(toCashDTO(out.report), await istekDili()), nextReportAfter(date, out.report.branchId)]);
      next = integrity.next ? { date: integrity.next.date, opening: integrity.next.opening } : null;
      nextBroken = Boolean(
        integrity.next && nextReport && out.prevCarry !== null && !carryCheck(nextReport.date, nextReport.openingCash, { date, amount: out.prevCarry }),
      );
    } else if (out.status === "approved" && out.kind === "kasa-silme") {
      const r = out.removed.row;
      // Tutarlar raporun şubesinin para biriminde
      const para = await kayitParasi(r.branchId);
      const { money } = para;
      await logActivity(
        me,
        "Kasa raporu silindi",
        [longDateTR(r.date, "tr"), `Z ${money(r.zTotal)}`, `sayılan ${money(r.countedCash)}`, diffText(r.cashDiff, para, "tr"), r.countedByName ?? r.by, out.removed.photos ? `${out.removed.photos} fotoğraf` : null, `${who} istedi`]
          .filter(Boolean)
          .join(" · "),
      );
    } else if (out.status === "approved" && out.kind === "kasa-gec") {
      const date = out.report.date;
      revision = out.report.revision;
      // Yalnız onayda e-posta: anahtar isteğe bağlı (aynı günün başka bir sürümüyle çakışmaz)
      email = await emailReport(out.report.id, {
        approval: (dil) => lateApprovalLine({ requester: who, requestedAt: out.request.createdAt, approver: me.name, corrected: out.corrected }, dil),
        idempotencyKey: `cash-${date}-r${out.report.revision}-gec${out.request.id}`,
      });
      await logActivity(
        me,
        out.corrected ? "Geç kasa raporu düzeltilip onaylandı" : "Geç kasa raporu onaylandı",
        `${lateLog({ date, zTotal: out.report.zTotal, cashDiff: out.report.cashDiff, reason: null }, await kayitParasi(out.report.branchId))} (${who} girdi)${out.skippedPhotos ? ` · ${out.skippedPhotos} fotoğraf bağlanamadı` : ""}${note}`,
      );
      const integrity = await cashReportIntegrity(toCashDTO(out.report), await istekDili());
      next = integrity.next ? { date: integrity.next.date, opening: integrity.next.opening } : null;
    } else if (out.status === "rejected") {
      const action = out.kind === "kasa-duzeltme" ? "Kasa düzeltmesi reddedildi" : out.kind === "kasa-gec" ? "Geç kasa raporu reddedildi" : "Kasa raporunun silinmesi reddedildi"; // dil-sabit: işlem geçmişi
      await logActivity(me, action, `${out.request.title} (${who} istedi)${note}`);
    } else {
      await logActivity(me, "Kasa düzeltmesi kapatıldı", `${out.request.title} (${who} önerdi) · rapor zaten bu hâlde`);
    }
    refresh();
    // E-postanın neden gitmediği (Resend anahtarı, alıcı listesi) yalnız yöneticiye; onaylayan müdür sabit metni alır (bulgu 9)
    const emailOut = email && { ...email, error: emailErrorFor(me.role, email.error, await istekDili()) };
    return { status: out.status, revision, next, nextBroken, email: emailOut, skippedPhotos: out.status === "approved" && out.kind === "kasa-gec" ? out.skippedPhotos : 0 };
  });
}
