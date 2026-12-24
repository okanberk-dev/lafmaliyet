import "server-only";

import { eq } from "drizzle-orm";

import { subeDili, type Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { dilli, hataKaydet, ikiDilde } from "@/lib/dil/hata";
import { kasaRaporuMetin } from "@/lib/kasa-raporu-metin";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { TILL_DEVICE_GROUP, tillDeviceLabel } from "@/lib/branch-settings/groups";
import { namedTill } from "@/lib/branches";
import { cashEmailKey, cashEmailSections, cashLogKey, type CashTextSection } from "@/lib/cash-report";
import { epostaMarkasiOf, markaliGonderen, type EpostaMarkasi } from "@/lib/eposta-marka";
import type { ParaBicimi } from "@/lib/format";
import { countAttention } from "@/lib/kor-sayim";
import { allDroppedSentence, type DroppedRecipient } from "@/lib/notify-recipients";
import type { TillOnlineRow } from "@/lib/site-sales/calc";
import { subeninParasi } from "@/lib/para";
import { resolveBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { cashCountsOn } from "@/server/cash/blind-count";
import { cashReportExtras } from "@/server/data/cash-photos";
import { cashReportIntegrity, loadCashSettings, toCashDTO } from "@/server/data/cash-reports";
import { dayWaste } from "@/server/data/waste";
import { getDb, schema as s } from "@/server/db";
import { renderCashReport } from "@/server/notify/cash-report-template";
import { dileGoreGonder } from "@/server/notify/dile-gore";
import { sendableRecipients } from "@/server/notify/recipients";
import { isEmailConfigured, resolveFrom } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { fetchTillOnlineRow } from "@/server/site-sales/sync";
import { UserError } from "@/server/user-error";

/*
 * Kasa raporunun e-postası (docs/KASA-RAPORU.md › Gün sonu e-postaları): rapor her kaydedildiğinde (gönderim, düzeltme,
 * yöneticinin onayı) alıcılara gider. Sunucu eylemi değil: rapor eylemleri ve onay eylemleri çağırır.
 */

/** Şubenin dili: şubenin iletisini alan hesapsız adresin dili */
export async function subeDiliOf(branchId: string): Promise<Dil> {
  return subeDili((await listBranches()).find((b) => b.id === branchId)?.locale);
}

export type CashEmailOutcome = { status: "sent" | "failed" | "off"; error: string | null; to: number };

/**
 * Kayıtlı adreslerin hepsi personel ya da pasif hesabın: yöneticinin gördüğü neden (personel sabit metni görür). Formda
 * "E-posta gitmedi: " ile başlar (emailFailedLine); burada yinelenmez
 */
export function allDroppedText(dropped: readonly DroppedRecipient[]): string {
  // Raporun satırında Türkçesi saklanır; iki dilin iletisi deftere yazılır
  return hataKaydet(ikiDilde((dil) => kasaRaporuMetin(dil).staffErrors.yoneticininAdresi(allDroppedSentence("Alıcıların", dropped, dil))));
}

/**
 * Kayıtlı raporun WhatsApp metni bölümleri, yöneticinin satırlarıyla (AsilPOS gün sonu e-postasının gövdesi; sahibin
 * isteği, 5 Aralık 2026: gün sonu e-postaları WhatsApp metninin düzeninde). Girdiler kasa raporu e-postasınınkiyle aynı
 * (emailReport): zayi ve ikram, fotoğraflar, kasadan çıkanlar, AsilPOS'tan farklı yazılanlar, açılış ↔ devir, değişen.
 * `branchName`: gün sonu e-postası şubeyi her zaman yazar; `dil`: alıcının dili; `para`: şubenin para biçimi (gönderen verir; P8); `marka`:
 * şubenin markası (src/lib/eposta-marka.ts)
 */
export async function reportTextSections(row: typeof s.cashReports.$inferSelect, branchName: string | null, para: ParaBicimi, marka?: EpostaMarkasi, dil: Dil = "tr"): Promise<CashTextSection[]> {
  const dto = toCashDTO(row);
  const [extras, integrity, waste] = await Promise.all([cashReportExtras(dto, undefined, false, dil), cashReportIntegrity(dto, dil), dayWaste(row.date, row.branchId, dil)]);
  return cashEmailSections({ ...dto, okcOutside: row.okcOutside }, { by: dto.submittedByName, revision: dto.revision, waste, branchName, marka, ...extras, ...integrity, para }, dil);
}

/** Yöneticinin onayının satırı (approvalLine, lateApprovalLine), alıcının dilinde */
type OnaySatiri = (dil: Dil) => string;

/**
 * Kayıtlı raporun e-postasının iletisi (konu, gövde; istenen dilde) ve şubenin markası. Tek yer: gerçek gönderim
 * (emailReport) ve mağazanın deneme e-postası (sendCashTestEmail). Yalnız okur
 */
export async function raporIletisi(row: typeof s.cashReports.$inferSelect, o: { site?: Promise<TillOnlineRow | null>; approval?: OnaySatiri | null } = {}) {
  const dto = toCashDTO(row);
  const online = await (o.site ?? fetchTillOnlineRow(row.date, row.branchId));
  // Yeniden gönderimde de değişenler aynı: son kopya yeniden okunur (anahtar cash-{rapor}-r{sürüm} değişmez). Birden çok
  // kasa açıkken raporun şubesi konuda, başlıkta ve "Panelde aç"ta (iki şubenin aynı günkü e-postası ayırt edilir)
  // Şubenin banka POS'u ve yazarkasa sicil no'su (şube ayarı kasa.cihaz): yazarkasa bölümünün başlığında
  // Kör sayımın sayım geçmişi (docs/KASA-RAPORU.md › Kör sayım): kilitli sayım sonradan değiştiyse ya da raporla
  // tutmuyorsa Kasa (nakit) bölümünde uyarı. Sayım yoksa (ayar kapalı, AsilPOS günü, yöneticinin girdiği rapor) satır yok
  const [branches, device, counts] = await Promise.all([
    listBranches(),
    resolveBranchSetting(TILL_DEVICE_GROUP, row.branchId),
    cashCountsOn(getDb(), row.date, row.branchId),
  ]);
  const { device: kind, registerNo } = device.value;
  // Tutarlar raporun şubesinin para biriminde (Kenya'da KES); şube kütükte yoksa e-posta yazılmaz (Türk lirası varsayılmaz)
  const para = subeninParasi(branches, row.branchId);
  // Rapor bir şubenin: alıcı kim olursa olsun o şubenin markasıyla (mağazanınkinde L'Affogato yok)
  const marka = epostaMarkasiOf(branches, row.branchId);
  const ileti = async (dil: Dil) => {
    // Alan adlarını taşıyan ekler (fotoğraf farkı, değişenler, zayi ve ikram) iletinin dilinde kurulur
    const [waste, extras, integrity] = await Promise.all([dayWaste(row.date, row.branchId, dil), cashReportExtras(dto, undefined, false, dil), cashReportIntegrity(dto, dil)]);
    // Yazarkasa dışı tahsilat (sunucu sütunu) yalnız bu yönetici metnine: K4 onu da sayar, "tutmuyor" yanlış alarmı olmaz
    return renderCashReport({ ...dto, okcOutside: row.okcOutside }, {
      by: dto.submittedByName,
      revision: dto.revision,
      submittedAt: row.updatedAt,
      waste,
      ikramValue: waste.ikramValue || null,
      // AsilPOS gününde gün sonu geldiyse ikram denetimi AsilPOS'un rakamlarıyla (geçiş günü boşken null)
      asilposIkram: waste.asilpos?.received ? waste.asilpos : null,
      online,
      approval: o.approval?.(dil) ?? null,
      branch: namedTill(branches, row.branchId),
      // "Başka bir cihaz" başlığa yazılmaz (bilgi taşımaz); yalnız sicil no
      device: (kind && kind !== "diger") || registerNo ? { label: kind && kind !== "diger" ? tillDeviceLabel(kind) : null, registerNo } : null,
      ...extras,
      ...integrity,
      blindCount: countAttention(counts, row.countedCash, paraDilde(para, dil), dil),
      para,
      marka,
      dil,
    });
  };
  return { ileti, marka };
}

/**
 * Raporu alıcılara e-postalar. `site`: laffogato.net'in o günkü online satış satırı (önceden başlatılmış istek; yoksa
 * burada sorulur). Site ulaşılamazsa ya da 8 saniyede yanıt vermezse satır yazılmaz; e-posta yine gider. `approval`:
 * başlığın altına yazılan onay satırı ("Yönetici onayıyla düzeltildi: Mehmet önerdi, Ayşe onayladı."). `idempotencyKey`:
 * verilmezse `cash-{rapor}-r{sürüm}` (cashEmailKey: aynı sürüm iki kez gitmez; silinip yeniden girilen gün yeni
 * satırdır, anahtarı da yenidir).
 */
export async function emailReport(
  reportId: number,
  o: { site?: Promise<TillOnlineRow | null>; approval?: OnaySatiri | null; idempotencyKey?: string } = {},
): Promise<CashEmailOutcome> {
  const [row] = await getDb().select().from(s.cashReports).where(eq(s.cashReports.id, reportId)).limit(1);
  if (!row) throw new UserError(dilli(kasaHata, (m) => m.raporBulunamadi));
  const settings = await loadCashSettings(row.branchId);
  // Personel hesabının ya da pasif hesabın adresi (ayar kaydedildikten sonra personele indirilen, pasif yapılan) gönderim
  // anında düşer (E-53). Düşen adres yöneticinin zilinde ve Rapor alıcıları kartında görünür; hepsi düştüyse e-posta
  // gitmedi sayılır (kapalı değil): yönetici nedenini formda görür, personel sabit metni (staff-errors.ts)
  const { to: recipients, dropped } = settings.emailEnabled ? await sendableRecipients(getDb(), settings.recipients, { subeler: [row.branchId] }) : { to: [], dropped: [] };
  if (dropped.length) console.warn(`[kasa e-postası] ${dropped.length} alıcı atlandı (personel, müdür ya da pasif hesap)`);
  let outcome: CashEmailOutcome;
  if (!settings.emailEnabled || !settings.recipients.length) {
    outcome = { status: "off", error: null, to: 0 };
  } else if (!recipients.length) {
    outcome = { status: "failed", error: allDroppedText(dropped), to: 0 };
  } else if (!isEmailConfigured()) {
    outcome = { status: "failed", error: kasaRaporuMetin.tr.staffErrors.ePostaKurulmamis, to: 0 };
  } else {
    const [{ ileti, marka }, notify, hesapsiz] = await Promise.all([raporIletisi(row, o), loadNotifySettings(), subeDiliOf(row.branchId)]);
    // Herkese kendi dilinde: hesabı olan alıcı hesabının, hesapsız adres şubenin dilinde. Kaydın konusu hep Türkçe
    const { res, subject } = await dileGoreGonder(getDb(), {
      from: markaliGonderen(resolveFrom(notify.from), marka),
      to: recipients,
      hesapsiz,
      ileti,
      idempotencyKey: o.idempotencyKey ?? cashEmailKey(row),
      branchId: row.branchId,
    });
    outcome = res.ok ? { status: "sent", error: null, to: recipients.length } : { status: "failed", error: res.error, to: 0 };
    await getDb()
      .insert(s.notificationLog)
      // İşlem geçmişinin anahtarı şubenin günü: iki şubenin aynı günkü raporu birbirinin kaydını ezmez
      .values({ key: cashLogKey(row), channel: "email", subject, recipients: recipients.join(", "), ok: res.ok, error: res.ok ? null : res.error, branchId: row.branchId })
      .onConflictDoUpdate({ target: s.notificationLog.key, set: { ok: res.ok, error: res.ok ? null : res.error, sentAt: new Date() } });
  }
  await getDb()
    .update(s.cashReports)
    .set({ emailStatus: outcome.status, emailError: outcome.error, emailedAt: outcome.status === "sent" ? new Date() : row.emailedAt })
    .where(eq(s.cashReports.id, row.id));
  return outcome;
}
