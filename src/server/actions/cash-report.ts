"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { subeDili, type Dil } from "@/lib/dil";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { BRANCH_ID_MAX, DEFAULT_BRANCH_ID, namedTill, tillBranches, zFormBranch } from "@/lib/branches";
import { businessDate, carryCheck, changesText, diffText, parseEmails, staffCanReport, waPhone, type CashReportFields } from "@/lib/cash-report";
import type { Role } from "@/lib/constants";
import { epostaMarkasiOf, markaliGonderen, type EpostaMarkasi } from "@/lib/eposta-marka";
import { adresReddi, allDroppedSentence, droppedListText, recipientRefusal, type DroppedRecipient } from "@/lib/notify-recipients";
import { longDateTR } from "@/lib/reminders";
import { emailErrorFor, epostaNedeni } from "@/lib/staff-errors";
import { adminActor, asActor, cashAudience, opsLevel } from "@/lib/roles";
import { bolumTipteAcik, isTuruOf } from "@/lib/sube-tipi";
import { requireAdmin, requireCan, requireUser } from "@/server/auth/dal";
import { formTillBranch, staffBranchRefusal, withBranchScope } from "@/server/branch-scope";
import { logSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { lockCashCountCore } from "@/server/cash/blind-count";
import { emailReport, raporIletisi, type CashEmailOutcome } from "@/server/cash/report-email";
import { clearOkcCumulativeCore, isAsilposTillDay, removeCashReport, reportSchema, saveCashReport } from "@/server/cash/report-store";
import { cashWhatsapp } from "@/server/cash/whatsapp";
import { cashReportIntegrity, cashReportsBetween, getCashReport, loadCashSettings, nextReportAfter, saveCashSettings, toCashDTO } from "@/server/data/cash-reports";
import { getDb, schema as s } from "@/server/db";
import { kapsamKaydiKapisi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { renderCashReport } from "@/server/notify/cash-report-template";
import { blockedAccounts, sendableRecipients } from "@/server/notify/recipients";
import { dileGoreGonder, type DilinIletisi } from "@/server/notify/dile-gore";
import { isEmailConfigured, resolveFrom, type EmailAttachment, type SendResult } from "@/server/notify/resend";
import { raporMetni } from "@/lib/rapor-metni-metin";
import { loadNotifySettings } from "@/server/notify/settings";
import { istekDili } from "@/server/dil";
import { subeninParasi } from "@/server/para";
import { attachAsilposDayPhotoCore, refreshDayPhotoCheck, setAsilposBankPosCore } from "@/server/asilpos/foto";
import { dayEndTestMessage, sendPhotoEmail } from "@/server/asilpos/gun-sonu";
import { readUnreadDayPhotos } from "@/server/photo-read/asilpos";
import { fetchTillOnlineRow } from "@/server/site-sales/sync";

import { logActivity } from "./log";
import { attempt, UserError, zAmount, zDate } from "./util";
import { assertMonthOpen } from "@/server/closed-period";

// Gün sonu kasa raporu: personel (ve yönetici) her akşam girer; kayıt iş günü başına bir tane, yeniden gönderilince
// güncellenir. Gönderilince kasa raporu alıcılarına e-posta gider; WhatsApp metni ekranda hazırlanır (docs/KASA-RAPORU.md).
// Yazım yolu src/server/cash/report-store.ts, e-posta src/server/cash/report-email.ts; bu dosyada yalnız uçlar.

/**
 * E-postanın sonucu okuyana göre (E-64): personel neden gitmediğini (Resend anahtarı, alıcı listesi) görmez, sabit metni
 * görür ("E-posta gitmedi; yöneticiye haber verin…"); yönetici olduğu gibi. Kayıtlı raporun satırı da aynı kuralla
 * (toCashDTO).
 */
const outcomeFor = (role: Role, e: CashEmailOutcome, dil: Dil): CashEmailOutcome => ({ ...e, error: emailErrorFor(role, e.error, dil) });

const submitSchema = reportSchema.extend({
  /** Formun gösterdiği kasa (docs/SUBE.md › Yazarken hangi şube); göndermeyen eski sekmede seçili kasa */
  branchId: z.string().max(BRANCH_ID_MAX).nullish(),
});

/**
 * Raporu kaydeder (yoksa ekler, varsa günceller), alıcılara e-postalar; WhatsApp metnini ve bağlantısını döner.
 * Personelin değişikliği yöneticinin onayını gerektiriyorsa (ertesi gün kasa alanı ya da sayan, kilitli gün) hiçbir şey
 * yazılmaz, `needsApproval` döner: form yazılanları korur ve "Onaya gönder"e geçer (requestCashCorrection). Rapor
 * formun gösterdiği kasaya yazılır (formTillBranch), gönderim anındaki seçime değil.
 */
export async function submitCashReport(input: z.input<typeof submitSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    const { branchId, ...data } = submitSchema.parse(input);
    const till = await formTillBranch(branchId);
    // laffogato.net'in o günkü online satışı e-postaya bilgi satırı olarak girer: istek kayıtla aynı anda başlar, site
    // yavaşsa e-posta en çok 8 saniye bekler, ulaşılamazsa satırsız gider (kasa rakamlarına hiç girmez)
    const site = fetchTillOnlineRow(data.date, till);
    // Kayıt formun kasasının kapsamında: başka sekmede seçici değiştiyse de Tuzla'nın formu Tuzla'ya yazar
    // Kapalı aya panelden kasa raporu yazılmaz (L7; kilit çekirdeğin yazım işleminde, beforeWrite); kasanın gün paketi bu yoldan
    // geçmez, kabul edilir
    const out = await withBranchScope(till, () => saveCashReport(getDb(), asActor(me, opsLevel(me.role)), data, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, data.date) }));
    if (out.kind === "needsApproval") return { needsApproval: true as const, request: out.request, gate: out.gate };
    const { row: saved, changes, prevCarry } = out;
    const cashDiff = saved.cashDiff;
    const email = await emailReport(saved.id, { site });
    // İşlem geçmişi raporun şubesinin para biriminde (Kenya'da KES)
    const branches = await listBranches();
    const para = subeninParasi(branches, saved.branchId);
    await logActivity(
      me,
      saved.revision > 1 ? "Kasa raporu güncellendi" : "Kasa raporu",
      `${longDateTR(data.date, "tr")}: ${diffText(cashDiff, para, "tr")}${changes.length ? ` · ${changesText(changes, "tr")}` : ""}`,
      { branchId: saved.branchId },
    );
    refresh();
    const dto = toCashDTO(saved);
    // Yanıttaki WhatsApp metni gönderene, kayıtlı rapor yoluyla aynı kuralla (src/server/cash/whatsapp.ts: kör kasa, müdüre
    // yöneticinin kategorisindeki satır yalnız tutarıyla)
    const blind = cashAudience(me.role) !== "admin" && (await isAsilposTillDay(getDb(), data.date, saved.branchId));
    // WhatsApp metni yalnız Türkiye şubesinde (KP-10; Türkçe kasa metni, Türk lirası)
    const own = branches.find((b) => b.id === saved.branchId);
    const whatsappHere = own ? bolumTipteAcik("kasaWhatsapp", own) : false;
    const [whatsapp, integrity, nextReport] = await Promise.all([
      whatsappHere ? cashWhatsapp(dto, me, { blind }) : Promise.resolve(null),
      cashReportIntegrity(dto, await istekDili()),
      nextReportAfter(data.date, saved.branchId),
    ]);
    return {
      needsApproval: false as const,
      id: saved.id,
      revision: saved.revision,
      cashDiff,
      email: outcomeFor(me.role, email, await istekDili()),
      whatsapp,
      next: integrity.next ?? null,
      // Bu düzeltmeyle mi bozuldu: sonraki raporun açılışı önceki sürümün devriyle tutuyordu
      nextBroken: Boolean(
        integrity.next && nextReport && prevCarry !== null && !carryCheck(nextReport.date, nextReport.openingCash, { date: data.date, amount: prevCarry }),
      ),
    };
  });
}

const countSchema = z.object({
  date: zDate,
  amount: zAmount,
  /** Değişikliğin nedeni (ilk kör sayımda gerekmez; kural sunucuda) */
  reason: z.string().max(300).nullish(),
  /** Formun kasası (docs/SUBE.md › Yazarken hangi şube) */
  branchId: z.string().max(BRANCH_ID_MAX).nullish(),
});

/**
 * Kör sayım (docs/KASA-RAPORU.md › Kör sayım): çekmecede sayılan nakdi kilitler ya da nedeniyle değiştirir. Formun
 * kasasına yazar; olması gereken ve kasa farkı form tarafında ancak bundan sonra görünür. Yanıt yalnız kilidin kendisi
 * (sayılan, an, kim): fark ve olması gereken dönmez
 */
export async function lockCashCount(input: z.input<typeof countSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    const { branchId, ...data } = countSchema.parse(input);
    const till = await formTillBranch(branchId);
    // İşlem geçmişi sayımla aynı işlemde (lockCashCountCore); kapalı ay kilidi de (L7)
    const lock = await lockCashCountCore(getDb(), asActor(me, opsLevel(me.role)), { ...data, branchId: till }, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, data.date) });
    refresh();
    return lock;
  });
}

/**
 * E-posta gitmediyse yeniden dener (yönetici ya da raporu gönderen, raporun günü geçmeden; şubesine kilitli personel
 * yalnız kendi şubesinin raporunu, staffBranchRefusal)
 */
export async function resendCashReportEmail(id: number) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    const [row] = await getDb().select().from(s.cashReports).where(eq(s.cashReports.id, z.number().int().positive().parse(id))).limit(1);
    if (!row) throw new UserError(dilli(kasaHata, (m) => m.raporBulunamadi));
    const otherBranch = await staffBranchRefusal(me, row.branchId);
    if (otherBranch) throw new UserError(otherBranch);
    if (opsLevel(me.role) !== "admin" && (row.submittedBy !== me.id || !staffCanReport(row.date))) throw new UserError(dilli(kasaHata, (m) => m.buRaporuYalnizYoneticiYeniden));
    const email = await emailReport(row.id);
    refresh();
    return outcomeFor(me.role, email, await istekDili());
  });
}

/** Yönetici ve müdür (yalnız şubesinin raporu; staffBranchRefusal oturumdaki kilide bakar) */
export async function deleteCashReport(id: number) {
  return attempt(async () => {
    const me = await requireCan("isletme.yonet", "sube");
    const reportId = z.number().int().positive().parse(id);
    const [own] = await getDb().select({ branchId: s.cashReports.branchId }).from(s.cashReports).where(eq(s.cashReports.id, reportId)).limit(1);
    const otherBranch = own ? await staffBranchRefusal(me, own.branchId) : null;
    if (otherBranch) throw new UserError(otherBranch);
    // Yanlışlıkla silinen raporun fotoğrafları 30 gün daha saklanır (bağları raporla birlikte silinir). Kapalı ayın raporu
    // silinmez (L7; kilit silmeyle aynı işlemde)
    const { row, photos } = await getDb().transaction(async (tx) => {
      const [cur] = await tx.select({ date: s.cashReports.date }).from(s.cashReports).where(eq(s.cashReports.id, reportId)).for("update").limit(1);
      await assertMonthOpen(tx, cur?.date);
      return removeCashReport(tx, reportId);
    });
    // Birden çok kasa açıkken kaydın kasası adıyla (şube kapsamı C P2-4): "24 Kasım Pazartesi · Marina · Z …"
    const branches = await listBranches();
    const till = namedTill(branches, row.branchId)?.name ?? null;
    // Tutarlar raporun şubesinin para biriminde
    const para = subeninParasi(branches, row.branchId);
    const { money } = para;
    await logActivity(
      me,
      "Kasa raporu silindi",
      [longDateTR(row.date, "tr"), till, `Z ${money(row.zTotal)}`, `sayılan ${money(row.countedCash)}`, diffText(row.cashDiff, para, "tr"), row.countedByName ?? row.by, photos ? `${photos} fotoğraf` : null]
        .filter(Boolean)
        .join(" · "),
      { branchId: row.branchId },
    );
    refresh();
    return null;
  });
}

/**
 * Yönetici: yanlış okunup saklanmış yazarkasa kümülatifini temizler (docs/planlar/okc-z.md §3.7, §6.1). Raporun sürümü
 * değişmez, işlem geçmişine düşer (çekirdekte, aynı işlemde)
 */
export async function clearOkcCumulative(id: number) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin("sube"));
    const reportId = z.number().int().positive().parse(id);
    await clearOkcCumulativeCore(getDb(), me, reportId, {
      beforeWrite: async (tx) => {
        const [cur] = await tx.select({ date: s.cashReports.date, branchId: s.cashReports.branchId }).from(s.cashReports).where(eq(s.cashReports.id, reportId)).limit(1);
        if (cur) kapsamKaydiKapisi(cur.branchId, me);
        await assertMonthOpen(tx, cur?.date);
      },
    });
    refresh();
    return null;
  });
}

const asilposPhotoSchema = z.object({ date: zDate, branchId: z.string().max(BRANCH_ID_MAX), photoId: z.number().int().positive() });

/**
 * AsilPOS gününün gün sonu fotoğrafı (docs/ASILPOS.md › Gün sonu otomasyonu): personelin tek işi. Fotoğraf otomatik rapora
 * bağlanır (rapor yoksa bekler); kayıt, sürüm, sayan ve onay yok. Şubesine kilitli personel yalnız kendi şubesinin
 */
export async function attachAsilposDayPhoto(input: z.input<typeof asilposPhotoSchema>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    const data = asilposPhotoSchema.parse(input);
    const refusal = await staffBranchRefusal(me, data.branchId);
    if (refusal) throw new UserError(refusal);
    const res = await attachAsilposDayPhotoCore(getDb(), asActor(me, opsLevel(me.role)), data);
    // Yanıttan sonra: yüklenirken okunamayan fotoğraf bir kez daha okunur (readUnreadDayPhotos), karşılaştırma yenilenir,
    // sonra yöneticiye fotoğraf e-postası (okunan, karşılaştırma, fotoğrafın kendisi; uyumlu fotoğrafta da). Düşerse
    // günlük iş yeniden dener. Personele hiçbir şey gitmez
    const deadlineAt = Date.now() + 45_000;
    // yönetici-kapsamı: kapali fırsatçı iş değil: yalnız bu günün ve bu şubenin fotoğrafı
    after(async () => {
      const db = getDb();
      try {
        if ((await readUnreadDayPhotos(db, data.date, data.branchId, { deadlineAt })) > 0) await refreshDayPhotoCheck(db, data.date, data.branchId);
      } catch (e) {
        console.error("[asilpos] okunmamış gün sonu fotoğrafı", data.date, e instanceof Error ? e.message : e);
      }
      // para-ağacı: fotoğraf e-postası gün sonuna bağlı, günün şubesinin biçimiyle; yabancı şubede (Pavo ve yazarkasa yok) gün sonu fotoğrafı istenmez (P12)
      await sendPhotoEmail(db, data.date, data.branchId).catch((e) => console.error("[asilpos] fotoğraf e-postası", data.date, e));
    });
    refresh();
    return res;
  });
}

const asilposBankSchema = z.object({ date: zDate, branchId: z.string().max(BRANCH_ID_MAX), amount: z.number().finite().min(0).max(100_000_000) });

/** Yönetici: Pavo alınamadığı gün fotoğrafta okunan banka toplamını raporun Banka POS'una yazar */
export async function setAsilposBankPos(input: z.input<typeof asilposBankSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin("sube"));
    const data = asilposBankSchema.parse(input);
    kapsamKaydiKapisi(data.branchId, me);
    await setAsilposBankPosCore(getDb(), me, data, undefined, { beforeWrite: (tx) => assertMonthOpen(tx, data.date) });
    refresh();
    return null;
  });
}

const settingsSchema = z.object({
  /**
   * Ayarın şubesi (şube başına ayar; docs/SUBE.md › Şube başına ayarlar). Göndermeyen eski sekme eski kaydın sahiplerine
   * yazar: alıcılar varsayılan şubenin ("aynı" şubeler de kullanır), çalışan listesi AsilPOS'un şubesinin
   */
  branchId: z.string().max(BRANCH_ID_MAX).nullish(),
  /** Alıcılar: şube başka şubeninkini kullanıyorsa ("Tuzla ile aynı") gönderilmez, yalnız çalışan listesi yazılır */
  recipients: z.string().max(2000).optional(),
  emailEnabled: z.boolean().optional(),
  whatsapp: z.string().max(40).optional(),
  /**
   * Çalışan listesi: kartta alanı olan şubede (AsilPOS'lu ya da listesi dolu) gönderilir; gönderilmezse dokunulmaz (ModPOS'lu
   * şubenin kartı, eski kaydın sahibi olmayan tek şubeli kurulum)
   */
  staffRecipients: z.string().max(2000).optional(),
  staffAmounts: z.boolean().optional(),
});

export async function updateCashSettings(input: z.input<typeof settingsSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin("sube"));
    const data = settingsSchema.parse(input);
    const branchId = data.branchId || undefined;
    // Şubelerle sınırlı yönetici yalnız kendi şubelerinin ayarını (şubesiz eski sekme varsayılan şubenin ayarına yazar)
    kapsamKaydiKapisi(branchId ?? DEFAULT_BRANCH_ID, me);
    const report = data.recipients !== undefined;
    const { valid, invalid } = parseEmails(data.recipients ?? "");
    if (invalid.length) throw new UserError(dilli(kasaHata, (m) => m.gecersizEPosta(invalid.slice(0, 3).join(", "))));
    if (valid.length > 10) throw new UserError(dilli(kasaHata, (m) => m.enCok10AdresGirilebilir));
    const emailEnabled = data.emailEnabled ?? true;
    if (report && emailEnabled && !valid.length) throw new UserError(dilli(kasaHata, (m) => m.ePostaAcikkenEnAz));
    // Kasa e-postasında karaoke ön ödemesi var: personel hesabının adresi alıcı olamaz; pasif hesaba e-posta gitmez (E-53).
    // Gönderim aynı kuralla süzer (kayıttan sonra personele indirilen ya da pasif yapılan hesap da düşer)
    const blocked = await blockedAccounts(getDb(), valid, { subeler: [branchId ?? DEFAULT_BRANCH_ID] });
    const first = valid.find((e) => blocked.has(e));
    if (first) throw new UserError(ikiDilde((dil) => (kapsamliKisiOf(me) ? adresReddi(first, dil) : recipientRefusal("cash", { email: first, reason: blocked.get(first)! }, dil))));
    const whatsapp = data.whatsapp?.trim() ? waPhone(data.whatsapp) : null;
    if (data.whatsapp?.trim() && !whatsapp) throw new UserError(dilli(kasaHata, (m) => m.whatsappNumarasiGecersizOr0532));
    // Çalışan listesi (AsilPOS gün sonunun kısa e-postası): personel hesabı olabilir, rapor ayrıntısı ve karaoke ödemesi gitmez
    const staffGiven = data.staffRecipients !== undefined;
    if (!report && !staffGiven) throw new UserError(dilli(kasaHata, (m) => m.kaydedilecekBirSeyYok));
    const staff = parseEmails(data.staffRecipients ?? "");
    if (staff.invalid.length) throw new UserError(dilli(kasaHata, (m) => m.gecersizCalisanEPostasi(staff.invalid.slice(0, 3).join(", "))));
    if (staff.valid.length > 20) throw new UserError(dilli(kasaHata, (m) => m.calisanListesineEnCok20));
    // Çalışan listesi şubenin AsilPOS kasasınındır (çok şube): şubesiz (eski sekme) kayıt hangi kasanın olduğunu bilemez
    if (staffGiven && !branchId) throw new UserError(dilli(kasaHata, (m) => m.calisanListesininSubesiBilinmiyorSayfayi));
    const branches = await listBranches();
    // Birden çok kasa açıkken işlem geçmişinde ayarın şubesi
    const branchName = branchId && tillBranches(branches).length > 1 ? (namedTill(branches, branchId)?.name ?? branchId) : null;
    // Ayar ve işlem geçmişi tek işlemde (şube başına ayar; alıcılar bağlı şubeye yazılmaz, putBranchSetting reddeder)
    await getDb().transaction(async (tx) => {
      await saveCashSettings(
        {
          // Numara yalnız gönderildiyse (yabancı şubenin kartında alan yok, KP-10): gönderilmeyen kayıtlı numara silinmez
          ...(report ? { recipients: valid, emailEnabled, ...(data.whatsapp !== undefined ? { whatsapp } : {}) } : {}),
          ...(staffGiven ? { staffRecipients: staff.valid, staffAmounts: data.staffAmounts ?? false } : {}),
        },
        branchId,
        { tx, by: me.name },
      );
      const what = report ? valid.join(", ") || "e-posta kapalı" : `çalışanlar: ${staff.valid.join(", ") || "yok"}`; // dil-sabit: işlem geçmişi
      await logSetting(tx, me, "Kasa raporu alıcıları", branchName ? `${branchName} · ${what}` : what, branchId ?? null); // dil-sabit: işlem geçmişi
    });
    refresh();
    // Şubesiz (eski sekme) kayıtta alıcılar varsayılan şubenin (çalışan listesi şubesiz yazılmaz)
    const now = await loadCashSettings(branchId ?? DEFAULT_BRANCH_ID);
    return { recipients: now.recipients, whatsapp: now.whatsapp, staffRecipients: now.staffRecipients ?? [] };
  });
}

/**
 * Alıcılara deneme e-postası: son raporla (yoksa örnek bir raporla), konusu "[Deneme]". AsilPOS'un yazdığı raporda gün sonu
 * e-postasının, mağazada kişinin girdiği ya da düzelttiği raporda Kasa raporu e-postasının aynısı
 */
export async function sendCashTestEmail(branchId?: string | null) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    // Kartın şubesinin alıcıları ("aynı"ysa bağlandığı şubeninki); göndermeyen eski sekmede varsayılan şube
    const till = zFormBranch.parse(branchId) || DEFAULT_BRANCH_ID;
    kapsamKaydiKapisi(till, me);
    const branches = await listBranches();
    if (!tillBranches(branches).some((b) => b.id === till)) throw new UserError(dilli(kasaHata, (m) => m.subeBulunamadiSayfayiYenileyin));
    const settings = await loadCashSettings(till);
    if (!settings.recipients.length) throw new UserError(dilli(kasaHata, (m) => m.onceBirAdresGirin));
    // Personel hesabının ya da pasif hesabın adresi (ayar kaydedildikten sonra değişen) deneme e-postasını da almaz
    const { to: recipients, dropped } = await sendableRecipients(getDb(), settings.recipients, { subeler: [till] });
    if (!recipients.length) throw new UserError(ikiDilde((dil) => kasaHata(dil).yoneticininAdresiniGirin(allDroppedSentence("Alıcıların", dropped, dil)))); // dil-sabit: öznenin kodu (allDroppedSentence çevirir)
    if (!isEmailConfigured()) throw new UserError(dilli(kasaHata, (m) => m.ePostaKurulmamisVerceldeResend));
    const [last] = await withBranchScope(till, () => cashReportsBetween("2000-01-01", businessDate()));
    const notify = await loadNotifySettings();
    // Son rapor AsilPOS'tan kendiliğinden yazıldıysa alıcılara giden gün sonu e-postasının aynısı (aynı girdiler, aynı
    // kurucu, ekleriyle). Elle girilen ve örnek raporda aşağıdaki biçim
    const gunSonu = last ? await dayEndTestMessage(getDb(), last.date, last.branchId) : null;
    // Gerçek e-postadaki gibi herkese kendi dilinde (dileGoreGonder); anahtarsız: her basışta yeniden gider
    const gonder = async (ileti: (dil: Dil) => DilinIletisi | Promise<DilinIletisi>, marka: EpostaMarkasi, attachments?: EmailAttachment[]) => {
      const { res } = await dileGoreGonder(getDb(), {
        from: markaliGonderen(resolveFrom(notify.from), marka),
        to: recipients,
        hesapsiz: subeDili(branches.find((b) => b.id === till)?.locale),
        ileti: async (dil) => {
          const msg = await ileti(dil);
          return { ...msg, subject: raporMetni(dil).deneme(msg.subject) };
        },
        attachments,
      });
      return denemeSonucu(res, recipients, dropped);
    };
    if (gunSonu) return gonder(gunSonu.ileti, gunSonu.marka, gunSonu.parts?.attachments);
    // Mağazanın kasası hep AsilPOS'tur: kayıtlı rapor gerçek e-postanın kurucusuyla, örnek eski kasasız, yemek kartsız ve
    // yazarkasasız. Kafede aşağıdaki biçim
    const magaza = isTuruOf(branches.find((b) => b.id === till)?.businessType) === "perakende";
    if (magaza && last) {
      const [row] = await getDb().select().from(s.cashReports).where(eq(s.cashReports.id, last.id)).limit(1);
      if (row) {
        const { ileti, marka } = await raporIletisi(row);
        return gonder(ileti, marka);
      }
    }
    const ornek = (dil: Dil): CashReportFields => ({
      date: businessDate(),
      zNo: "0001",
      receipts: 42,
      zTotal: 10_000,
      cash: 2_500,
      card: 7_000,
      mealCard: 500,
      online: 0,
      other: 0,
      openingCash: 500,
      cashIn: 0,
      cashOut: 100,
      cashOutNote: raporMetni(dil).ornek.sut,
      countedCash: 2_880,
      handedOver: 2_400,
      bankPos: 7_000,
      offRevenue: null,
      discounts: null,
      note: raporMetni(dil).ornek.not,
      // Banka POS Z (yazarkasa) bölümü de görünsün (docs/planlar/okc-z.md §8): tek oranlı gün, kart ModPOS'la aynı
      okcZNo: "0001",
      okcReceipts: 42,
      okcTotal: 10_000,
      okcVatTotal: 909.09,
      okcVat: [{ rate: 10, total: 10_000, vat: 909.09 }],
      okcCash: 2_500,
      okcCard: 7_000,
      okcMealCard: 500,
      okcOther: 0,
      ...(magaza ? { ...MAGAZA_ORNEGI, cashOutNote: raporMetni(dil).ornek.kargo } : {}),
    });
    // Son rapor birden çok kasa açıkken şubesiyle (gerçek e-postadaki gibi konuda ve "Panelde aç"ta)
    const branch = last ? namedTill(branches, last.branchId) : magaza ? namedTill(branches, till) : null;
    // Kartın şubesinin para birimiyle (Kenya'da KES; örnek raporun rakamları da o birimde okunur)
    const marka = epostaMarkasiOf(branches, till);
    const submittedAt = new Date();
    return gonder(
      (dil) => renderCashReport(last ?? ornek(dil), { by: last?.submittedByName ?? raporMetni(dil).ornek.by, revision: 1, submittedAt, para: subeninParasi(branches, till), kasa: magaza ? "AsilPOS" : undefined, branch, marka, dil }),
      marka,
    );
  });
}

/** Örnek raporun mağazada değişen alanları: yemek kartı, banka POS'u ve yazarkasa yok; kart toplamı tamamlar */
const MAGAZA_ORNEGI = {
  card: 7_500,
  mealCard: 0,
  bankPos: null,
  okcZNo: null,
  okcReceipts: null,
  okcTotal: null,
  okcVatTotal: null,
  okcVat: null,
  okcCash: null,
  okcCard: null,
  okcMealCard: null,
  okcOther: null,
} satisfies Partial<CashReportFields>;

/** Deneme e-postasının ekrandaki sonucu: kaç adrese gitti, kim düştü; gitmediyse nedeni */
async function denemeSonucu(res: SendResult, recipients: readonly string[], dropped: readonly DroppedRecipient[]) {
  if (!res.ok) throw new UserError(ikiDilde((dil) => epostaNedeni(res.error, dil)));
  return { to: recipients.length, skipped: dropped.length ? droppedListText(dropped, await istekDili()) : null };
}

/**
 * Ekranda kayıtlı raporun WhatsApp metni (rapor zaten gönderilmişken "WhatsApp ile gönder" için). Rapor formun
 * gösterdiği kasanın (`branchId`, formTillBranch; şubesine kilitli personelde kendi şubesi), gönderim anındaki seçimin
 * değil: başka sekmede seçici değişince Tuzla'nın ekranı Marina'nın raporunu paylaşırdı. Göndermeyen eski sekmede seçili kasa
 */
export async function cashReportWhatsapp(date: string, branchId?: string | null) {
  return attempt(async () => {
    const me = await requireUser("sube");
    const d = zDate.parse(date);
    // Salt okunur: rakam gören rol (yönetici, müdür şubesinin) her günü, personel düzenleyebildiği günü
    if (cashAudience(me.role) !== "admin" && !staffCanReport(d)) throw new UserError(dilli(kasaHata, (m) => m.buRaporuYalnizYoneticiGorebilir));
    const till = await formTillBranch(zFormBranch.parse(branchId));
    // WhatsApp metni Türkçe kasa metnidir, yalnız Türkiye şubesinde (KP-10; tutarlar Türk lirasıyla)
    const own = (await listBranches()).find((b) => b.id === till);
    if (own && !bolumTipteAcik("kasaWhatsapp", own)) throw new UserError(dilli(kasaHata, (m) => m.buSubeninKasaRaporundaWhatsapp));
    // Kör kasa (bulgu 0; sahibin isteği, 28 Kasım 2026): personel AsilPOS gününün metnini sayımsız alır (Kasa sayfasındaki
    // gibi): açılış, sayılan, teslim, olması gereken, fark ve devir yok; açılış ↔ devir ve "Değişen" yok, yalnız sayan
    const blind = cashAudience(me.role) !== "admin" && (await isAsilposTillDay(getDb(), d, till));
    const r = await getCashReport(d, "staff", till);
    if (!r) throw new UserError(dilli(kasaHata, (m) => m.buGununRaporuYok));
    return cashWhatsapp(r, me, { blind });
  });
}
