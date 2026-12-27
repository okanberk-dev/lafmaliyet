import "server-only";

import { createHash } from "node:crypto";

import { and, eq, inArray, isNotNull } from "drizzle-orm";

import { businessDate } from "@/lib/cash-report";
import { alertPollDue, alertRecipients, alertSendInstant, checklistAlerts, checklistPushKey, checklistPushText, PUSH_TTL_SN, remindableLists, type AlertShift, type ChecklistAlert } from "@/lib/checklist-alerts";
import { checklistDay, listTitle } from "@/lib/checklists";
import { epostaMarkasiOf, markaliGonderen } from "@/lib/eposta-marka";
import { ekipSubeleri } from "@/lib/sube-tipi";
import { listBranches } from "@/server/branches";
import { loadAlertLists } from "@/server/checklists/store";
import { closedMarksOn, isClosedDay } from "@/server/closed-days";
import { getDb, schema as s, type DB } from "@/server/db";
import { iletiDilleriOf } from "@/server/dil";
import { pushAcanlar, sendPush, type PushResult } from "@/server/push/send";
import { photoStorage } from "@/server/storage/photos";

import { renderChecklistAlert } from "./checklist-alert-template";
import { reachableUsers } from "./reachable";
import { isEmailConfigured, resolveFrom, sendEmail } from "./resend";
import { loadNotifySettings } from "./settings";

export interface ChecklistAlertRun {
  /** E-posta gönderilmediyse nedeni (gönderilecek uyarı yok, e-posta kapalı); telefon bildirimi yine de gitmiş olabilir (`push`) */
  skipped?: string;
  /** Bu çalışmada gönderilen uyarılar (anahtarları) */
  alerts: string[];
  /** Giden ve gidemeyen e-posta */
  sent: number;
  failed: number;
  /** Telefon bildirimi denendiyse giden ve gidemeyen cihaz; e-postanın sayılarına girmez */
  push?: { sent: number; failed: number };
}

/** E-posta kısmının sonucu */
type EpostaSonucu = Omit<ChecklistAlertRun, "push">;

/** Bildirimin tek gönderimi en çok 8 sn sürer (sendPush): işin süresine bundan az kaldıysa yeni kişi sahiplenilmez */
const PUSH_PAYI_MS = 8_000;
/** Yan yana gönderilen kişi: yanıt vermeyen birkaç cihaz arkadakilerin süresini bitirmesin */
const PUSH_YAN_YANA = 5;

/**
 * Personele kontrol listesi hatırlatmaları (/api/cron/kontrol ve canlı yoklama; kurallar src/lib/checklist-alerts.ts).
 * Yalnız günde 4 bildirim saatinde (10:00, 14:00, 18:00, 22:00) ve saatin ilk saatinde çalışır, başka zaman hiçbir şey
 * göndermez (alertSendInstant); uyarılar o saatin anına göre bulunur. Hatırlatma, listenin şubesinde o an vardiyada
 * olanlara gider (Vardiya planı; plan yoksa bütün personele: alertRecipients). Gün kapalı işaretliyse (Özel günler › Kafe
 * kapalı) yalnız o gün açılmış listeler hatırlatılır (remindableLists).
 *
 * İki yol, birbirinden bağımsız (docs/KONTROL-LISTELERI.md § 6): biri düşerse ya da yeniden denenirse öbürü yinelenmez.
 *
 * - **E-posta**: her uyarının anahtarı gönderimden önce notification_log'a yazılarak sahiplenilir (aynı anda iki çalışma
 *   aynı uyarıyı iki kez göndermesin). Her kişiye kendi adresine tek e-posta gider (adresler birbirine görünmez); ona giden
 *   bütün uyarılar bir arada. Bir uyarı hiç kimseye kesin olarak gidemediyse sahiplenme geri alınır, sonraki çalışma yeniden
 *   dener. E-posta Ayarlar'dan kapalıysa ya da Resend kurulu değilse e-posta gitmez, uyarının kaydı yazılmaz.
 * - **Telefon bildirimi**: aynı alıcılardan cihazında "Kontrol listesi bildirimleri" açık olanlara, bildirim saatinde kişiye
 *   bir tane (`bildirimleriGonder`). E-postanın ayarına bakmaz.
 */
export async function runChecklistAlerts(clock: Date = new Date(), deadlineAt: number = Date.now() + 45_000): Promise<ChecklistAlertRun> {
  // Bildirim saati dışında (10:00 öncesi, 01:00 sonrası ve saatler arası) hatırlatma gitmez; saatin anına göre hesaplanır
  const now = alertSendInstant(clock);
  if (!now) return { skipped: "bildirim saati değil (10:00, 14:00, 18:00, 22:00)", alerts: [], sent: 0, failed: 0 };
  const settings = await loadNotifySettings();
  // E-postanın kapıları yalnız e-postayı kapatır
  const epostaKapali = !isEmailConfigured() ? "RESEND_API_KEY tanımlı değil" : !settings.emailEnabled ? "e-posta hatırlatmaları kapalı" : null;
  const db = getDb();
  const day = checklistDay(now);
  // Bildirim anının Türkiye günü ve dakikası; dün başlayıp gece yarısını geçen vardiya da okunur
  const local = new Date(now.getTime() + 3 * 3_600_000);
  const at = { date: local.toISOString().slice(0, 10), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
  const saat = local.toISOString().slice(11, 16);
  const bekleyen = await bildirimBekleyenler(db, day, saat);
  if (epostaKapali && !bekleyen.size) return { skipped: epostaKapali, alerts: [], sent: 0, failed: 0 };

  const listeler = await Promise.all([loadAlertLists(db, day, { today: businessDate(now), photos: photoStorage().available }), isClosedDay(day, db), closedMarksOn(day, db)]).catch((e: unknown) => {
    // E-posta açıkken hata bugünkü gibi yükselir (job_runs ve zil). Kapalıyken yalnız bildirim beklerdi: sonraki koşu dener,
    // zil hiç gönderilmeyecek bir e-posta için uyarmaz
    if (!epostaKapali) throw e;
    console.error("Kontrol listesi bildirimleri", (e as Error).message);
    return null;
  });
  if (!listeler) return { skipped: epostaKapali!, alerts: [], sent: 0, failed: 0 };
  const [loaded, closed, marks] = listeler;
  // Kapalı gün şubenin olabilir (docs/SUBE.md › Kapalı gün): işaretin kapsadığı listeler (işletme kapalıysa hepsi, şube
  // kapalıysa o şubenin listeleri) açılmadıysa susar; öteki şubenin ve bütün şubelerin listeleri hatırlatılır
  const shut = (l: (typeof loaded)[number]) => marks.all || (l.branchId !== null && marks.branches.has(l.branchId));
  const all = closed ? loaded.filter(shut) : loaded;
  const due = [...checklistAlerts(day, now, remindableLists(all, closed)), ...(closed ? checklistAlerts(day, now, loaded.filter((l) => !shut(l))) : [])];
  if (!due.length) return { skipped: epostaKapali ?? (closed ? "gönderilecek hatırlatma yok (kafe kapalı işaretli)" : "gönderilecek hatırlatma yok"), alerts: [], sent: 0, failed: 0 };

  // Kime: listenin şubesinde o an vardiyada olanlar (Vardiya planı; docs/VARDIYA.md › Nerelere bağlı), plan yoksa bütün
  // personel; mağazanın ve yurt dışı şubesinin listesi yalnız kendi ekibine (alertRecipients). İki yol da buradan okur, bir kez
  const kimeOku = async () => {
    const yesterday = new Date(local.getTime() - 86_400_000).toISOString().slice(0, 10);
    const [people, shiftRows, branches] = await Promise.all([
      // Bildirim alabilen hesaplar: şubesi kapalı müdür (panele giremez) hatırlatma almaz
      reachableUsers(db),
      db
        .select({ branchId: s.shifts.branchId, userId: s.shifts.userId, date: s.shifts.date, startMin: s.shifts.startMin, endMin: s.shifts.endMin })
        .from(s.shifts)
        .where(and(inArray(s.shifts.date, [at.date, yesterday]), eq(s.shifts.kind, "work"), isNotNull(s.shifts.userId))),
      listBranches(db),
    ]);
    const shifts: AlertShift[] = shiftRows.flatMap((r) => (r.userId === null || r.startMin === null || r.endMin === null ? [] : [{ branchId: r.branchId, userId: r.userId, date: r.date, startMin: r.startMin, endMin: r.endMin }]));
    const reach = new Map(due.map((a) => [a.key, new Set(alertRecipients(a.branchId, people, shifts, at, ekipSubeleri(branches)).map((u) => u.id))]));
    return { people, branches, reach };
  };
  let okunan: ReturnType<typeof kimeOku> | undefined;
  const kime = () => (okunan ??= kimeOku());

  const epostalariGonder = async (): Promise<EpostaSonucu> => {
    if (epostaKapali) return { skipped: epostaKapali, alerts: [], sent: 0, failed: 0 };
    const log = s.notificationLog;
    const claimed = new Set(
      (
        await db
          .insert(log)
          .values(due.map((a) => ({ key: a.key, subject: a.listName, recipients: "", ok: true })))
          .onConflictDoNothing()
          .returning({ key: log.key })
      ).map((r) => r.key),
    );
    const alerts = due.filter((a) => claimed.has(a.key));
    if (!alerts.length) return { skipped: "hatırlatmalar daha önce gönderildi", alerts: [], sent: 0, failed: 0 };

    const { people, branches, reach } = await kime();
    const staff = people.filter((u) => alerts.some((a) => reach.get(a.key)!.has(u.id)));
    // Her kişiye kendi dilinde (docs/BILDIRIMLER.md › Alıcının dili); kayıttaki konu Türkçe, gönderimin anahtarı dilsiz
    const diller = await iletiDilleriOf(staff.map((u) => u.id), db);
    const from = resolveFrom(settings.from);
    const delivered = new Map<string, string[]>(alerts.map((a) => [a.key, []]));
    const attempted = new Map<string, string[]>(alerts.map((a) => [a.key, []]));
    const unsure = new Set<string>();
    const errors = new Map<string, string>();
    let sent = 0;
    let failed = 0;
    for (const u of staff) {
      const mine: ChecklistAlert[] = alerts.filter((a) => reach.get(a.key)!.has(u.id));
      if (!mine.length || !u.email) continue;
      for (const a of mine) attempted.get(a.key)!.push(u.email);
      // Kişinin kilitli olduğu şubenin markası: mağaza personelinin e-postasında L'Affogato yok
      const marka = epostaMarkasiOf(branches, u.branchId);
      const msg = renderChecklistAlert(mine, day, marka, diller.get(u.id));
      const idem = createHash("sha256").update(`${mine.map((a) => a.key).join("|")}:${u.id}`).digest("hex");
      const res = await sendEmail({ from: markaliGonderen(from, marka), to: [u.email], ...msg, idempotencyKey: `kontrol-${idem}` }, { deadlineAt, attempts: 2 });
      if (res.ok) {
        sent++;
        for (const a of mine) delivered.get(a.key)!.push(u.email);
      } else {
        failed++;
        console.error("Kontrol listesi hatırlatması gönderilemedi:", res.error);
        for (const a of mine) {
          errors.set(a.key, res.error);
          if (res.uncertain) unsure.add(a.key);
        }
      }
    }
    // Kimseye gidemeyen (ve belki de gitmemiş) uyarının sahiplenmesi bırakılır: sonraki çalışma yeniden dener
    const retry = alerts.filter((a) => !delivered.get(a.key)!.length && errors.has(a.key) && !unsure.has(a.key)).map((a) => a.key);
    if (retry.length) await db.delete(log).where(inArray(log.key, retry));
    for (const a of alerts) {
      if (retry.includes(a.key)) continue;
      // Gidenler; hiçbiri gitmediyse denenenler (hata satırında kime gidemediği görünsün)
      const to = delivered.get(a.key)!.length ? delivered.get(a.key)! : attempted.get(a.key)!;
      await db
        .update(log)
        .set({ subject: renderChecklistAlert([a], day).subject, recipients: to.join(", ") || "(personel yok)", ok: !errors.has(a.key), error: errors.get(a.key) ?? null })
        .where(eq(log.key, a.key));
    }
    return { alerts: alerts.map((a) => a.key), sent, failed };
  };

  // Yan yana: takılan e-posta bildirimi, takılan bildirim e-postayı geciktirmesin
  const [eposta, push] = await Promise.all([
    epostalariGonder().then(
      (sonuc) => ({ sonuc }),
      (hata: unknown) => ({ hata }),
    ),
    bekleyen.size
      ? kime()
          .then(({ people, reach }) => bildirimleriGonder(db, { day, saat, deadlineAt }, people.filter((u) => bekleyen.has(u.id)).map((u) => ({ id: u.id, alerts: due.filter((a) => reach.get(a.key)!.has(u.id)) }))))
          .catch((e: unknown) => {
            console.error("Kontrol listesi bildirimleri", (e as Error).message);
            return undefined;
          })
      : undefined,
  ]);
  // E-postanın hatası bugünkü gibi yükselir (job_runs ve zil), bildirimler gittikten sonra
  if ("hata" in eposta) throw eposta.hata;
  return { ...eposta.sonuc, ...(push ? { push } : {}) };
}

/**
 * Bu bildirim saatinde telefon bildirimi bekleyenler: "Kontrol listesi bildirimleri" açık, bildirim alabilen cihazı olup bu
 * saatin bildirimi henüz sahiplenilmemiş kişiler. Açan kimse yoksa boş küme: hiçbir kayıt yazılmaz (aynı saatte sonradan
 * açan yine alır). Okunamazsa boş (e-posta etkilenmez)
 */
async function bildirimBekleyenler(db: DB, day: string, saat: string): Promise<Set<number>> {
  try {
    const acanlar = [...(await pushAcanlar("checklists"))];
    if (!acanlar.length) return new Set();
    const log = s.notificationLog;
    const gidenler = new Set((await db.select({ key: log.key }).from(log).where(inArray(log.key, acanlar.map((id) => checklistPushKey(day, saat, id))))).map((r) => r.key));
    return new Set(acanlar.filter((id) => !gidenler.has(checklistPushKey(day, saat, id))));
  } catch (e) {
    console.error("Kontrol listesi bildirimleri", (e as Error).message);
    return new Set();
  }
}

/**
 * Telefon bildirimleri: kişiye bildirim saatinde bir tane, ona giden bütün uyarıların toplamı (`checklistPushText`), kendi
 * dilinde. Kişinin kaydı (`checklistPushKey`) gönderimden hemen önce yazılarak sahiplenilir: aynı dakikadaki ikinci çalışma
 * aynı bildirimi göndermez. Hiçbir cihazına gidemediyse kayıt silinir, sonraki çalışma yalnız onu yeniden dener; gitmiş
 * olabilirse (yanıt gelmedi: `uncertain`) e-postadaki gibi kayıt durur, bildirim yinelenmez. Kişiler PUSH_YAN_YANA'lı kümelerle
 * gider; süre bitmek üzereyse yeni küme sahiplenilmez. Bir kişinin hatası öbürlerini durdurmaz. Hiç denenmediyse undefined
 */
async function bildirimleriGonder(db: DB, o: { day: string; saat: string; deadlineAt: number }, kisiler: { id: number; alerts: ChecklistAlert[] }[]): Promise<{ sent: number; failed: number } | undefined> {
  const log = s.notificationLog;
  let toplam: { sent: number; failed: number } | undefined;
  const kisiye = async (u: (typeof kisiler)[number]) => {
    const key = checklistPushKey(o.day, o.saat, u.id);
    let r: Pick<PushResult, "sent" | "failed" | "uncertain"> = { sent: 0, failed: 1 };
    try {
      const sahip = await db
        .insert(log)
        .values({ key, channel: "push", subject: checklistPushText(u.alerts, listTitle, o).title, recipients: "(telefon)", ok: true })
        .onConflictDoNothing()
        .returning({ key: log.key });
      if (!sahip.length) return;
      try {
        r = await sendPush("checklists", (dil) => ({ kind: "checklists", ...checklistPushText(u.alerts, listTitle, o, dil) }), { userIds: [u.id], ttl: PUSH_TTL_SN, urgency: "normal" });
      } finally {
        if (!r.sent && !r.uncertain) await db.delete(log).where(eq(log.key, key));
      }
    } catch (e) {
      console.error("Kontrol listesi bildirimi gönderilemedi:", (e as Error).message);
    }
    toplam = { sent: (toplam?.sent ?? 0) + r.sent, failed: (toplam?.failed ?? 0) + r.failed };
  };
  const sira = kisiler.filter((u) => u.alerts.length);
  for (let i = 0; i < sira.length && Date.now() <= o.deadlineAt - PUSH_PAYI_MS; i += PUSH_YAN_YANA) await Promise.all(sira.slice(i, i + PUSH_YAN_YANA).map(kisiye));
  return toplam;
}

/** Bu sunucu örneğinde canlı yoklamanın hatırlatma işini son tetiklediği an (ms) */
let lastPollRun = 0;

/**
 * Canlı yoklama (/api/canli) hatırlatma işini şimdi tetiklesin mi: bildirim saatinin ilk saatinde ve bu örnekte son tetiklemeden
 * 5 dakika geçti (ALERT_POLL_GAP_MS). E-postanın kurulu olmasına bakmaz: telefon bildirimi e-postasız da gider. Evetse anı hemen
 * yazar: aynı anda gelen yoklamalar ikinci kez tetiklemez. Birden çok sunucu örneği aynı anda çalışırsa da her uyarı ve
 * bildirim bir kez gider (notification_log'da sahiplenme).
 */
export function claimChecklistAlertPoll(nowMs: number = Date.now()): boolean {
  // Bildirim saati dışında yoklama işi hiç başlatmaz (veritabanına da gidilmez)
  if (!alertSendInstant(new Date(nowMs)) || !alertPollDue(nowMs, lastPollRun)) return false;
  lastPollRun = nowMs;
  return true;
}
