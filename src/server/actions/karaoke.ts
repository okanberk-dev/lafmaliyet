"use server";

import { and, eq, gt, lt, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import {
  DESK_TEXT,
  deskInputSchema,
  deskInstants,
  deskIssue,
  deskLogLine,
  deskMessageFor,
  deskNow,
  deskRemoveRefusal,
  deskWhen,
  deskWhenProblem,
  type DeskData,
  type DeskField,
  type DeskInput,
  type DeskKind,
} from "@/lib/karaoke/desk";
import { extensionWindow, noShowUndoConflict, overlapConflict, siteOverlaps, type OverlapAction, type OverlapConflict } from "@/lib/karaoke/overlap";
import { NO_SHOW_TEXT, noShowAtOf } from "@/lib/karaoke/no-show";
import { reminderPlanned } from "@/lib/karaoke/reminder";
import { DESK_BLOCK_CHANNEL, durationLabel, trClock } from "@/lib/karaoke/session";
import { KARAOKE_ELSEWHERE } from "@/lib/branches";
import { cozHata, dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { karaokeOrtakMetin } from "@/lib/karaoke/karaoke-ortak-metin";
import { karaokeErrorDilli } from "@/lib/karaoke/sync-text";
import { adminActor } from "@/lib/roles";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { staffBranchRefusal } from "@/server/branch-scope";
import { karaokeBranchId } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { paraAcikOlmali } from "@/server/ekran-tipi";
import { bumpKaraokeVersion, getSession, toSessionDTO } from "@/server/karaoke/board";
import { cancelDeskBooking, createDeskBooking } from "@/server/karaoke/desk";
import { extendLogDetail, sessionWhen } from "@/lib/karaoke/timer-requests";
import { onayMetin } from "@/lib/onaylar-metin";
import { istekDili } from "@/server/dil";
import { addExtraMinutes, MAX_EXTRA_MINUTES } from "@/server/karaoke/extend";
import { pushNoShow } from "@/server/karaoke/no-show-push";
import { cancelKaraokeReminder, findDeskExternalId, scheduleKaraokeReminder } from "@/server/karaoke/reminders";
import { ensureKaraokeFresh, syncKaraoke } from "@/server/karaoke/sync";
import { endKaraokeCore, markNoShowCore, proposeKaraokeDelete, removeKaraokeTimerCore, reopenKaraokeCore, reviewKaraokeDeleteCore, runningInRoom, undoNoShowCore } from "@/server/karaoke/timer";
import { pushDecision, pushNewRequest } from "@/server/staff-requests/push";

import { logActivity } from "./log";
import { attempt, UserError, zOptText, type ActionResult } from "./util";

// Karaoke sayacı: personel ve yönetici kullanır. Sitenin rezervasyon alanlarına (saat, durum, kişi) dokunulmaz;
// panel yalnızca kendi sayaç alanlarını (uzatma, bitti) yazar ve rezervasyonsuz sayaç açar. Her değişiklik karaoke
// sayacını artırır: açık sekmeler bir sonraki kontrolde yeni hâli alır.
//
// Oda tektir: rezervasyonsuz sayaç ya da uzatma, sitede o saatte hâlâ geçerli bir rezervasyonla çakışıyorsa kaydedilmez;
// eylem çakışmayı döner, ekran personele sorar ve onaylanınca `force` ile yeniden gönderir (kesin engel değil: bar,
// gelenin rezervasyonu yapan grup olduğunu bilebilir). Kural src/lib/karaoke/overlap.ts'te (docs/KARAOKE.md). Çakışma
// panelin kopyasına bakar: kopya birkaç dakikadan eskiyse ya da bir pingin çekmesi kaybolduysa önce site sorulur
// (freshBeforeConflict).
//
// Bitirme, geri açma ve sayacın silinmesi çekirdekte (src/server/karaoke/timer.ts; denetim E-15, E-65): her biri işlem
// geçmişine yazılır. Personel panelden açılan sayacı açılışından sonraki ilk 10 dakikada siler, sonra silinmesini
// ister (Onaylar › Karaoke); yönetici doğrudan siler ve isteği karara bağlar.

const zId = z.number().int().positive();
/** Karaoke ekranı (para kapısının kaydı: src/lib/ekran-para.ts) */
const KARAOKE_HREF = "/panel/karaoke";
/** Bağlantı kurulu değil: kurulum ayrıntısı yalnız yöneticiye */
const linkError = (role: "admin" | "staff") =>
  // yönetici-kapsamı: sube metin ve yol düzeyi; karaokenin şubesi assertKaraokeBranch'te
  dilli(karaokeOrtakMetin, (m) => (role === "admin" ? m.laffogatoNetBaglantisiKurulmamis : m.laffogatoNetBaglantisiKurulmamisYoneticiye));

const timerSchema = z.object({
  minutes: z.number().int().min(5, zMetin(onayMetin, (m) => m.enAz5Dakika)).max(12 * 60, zMetin(onayMetin, (m) => m.enFazla12Saat)),
  label: zOptText(60),
  guests: z.number().int().min(1).max(100).nullish(),
  /** Çakışma soruldu, personel "yine de" dedi */
  force: z.boolean().optional(),
  /** Asistanın kartı (docs/ASISTAN-ISLEMLER.md § 2.8): odada bu arada oturum başladıysa sayaç açılmaz. Ekran göndermez */
  tek: z.literal(true).optional(),
});

/** Asistanın kartının gördüğü oturum; değiştiyse yazılmaz. Ekran göndermez */
const zGorulen = z.object({ startsAt: z.string(), endsAt: z.string(), extraMinutes: z.number().int(), endedAt: z.string().nullable() }).optional();

/** Çakışma denetiminden önce kopya en çok bu kadar eski olabilir; daha eskiyse site sorulur */
const CONFLICT_FRESH_MS = 3 * 60_000;

/**
 * Kopya bayatsa önce siteden tazelenir (son birkaç dakikada yapılan rezervasyon da görülsün). Site düşük ya da yavaşsa
 * kopyayla devam edilir: tazeleme hatası sayacı ya da uzatmayı durdurmaz (son deneme hatalı ve yeniyse hiç sorulmaz).
 */
async function freshBeforeConflict(): Promise<void> {
  try {
    await ensureKaraokeFresh({ maxAgeMs: CONFLICT_FRESH_MS });
  } catch (e) {
    console.error("[karaoke] çakışma öncesi tazeleme", e instanceof Error ? e.message : e);
  }
}

/** [start, end) aralığıyla çakışan, sitede hâlâ geçerli rezervasyonlar (`excludeId`: uzatılan oturumun kendisi) */
async function siteConflict(window: { start: number; end: number }, action: OverlapAction, excludeId?: number): Promise<OverlapConflict | null> {
  const rows = await getDb()
    .select()
    .from(s.karaokeSessions)
    .where(
      and(
        eq(s.karaokeSessions.source, "site"),
        lt(s.karaokeSessions.startsAt, new Date(window.end)),
        // Sol taraf sütun değil, ifade: sürücü Date'i kendisi çevirmez, ISO metni verilir (board.ts loadSessions gibi)
        gt(sql`${s.karaokeSessions.endsAt} + make_interval(mins => ${s.karaokeSessions.extraMinutes})`, new Date(window.start).toISOString()),
      ),
    )
    .limit(50);
  return overlapConflict(siteOverlaps(window, rows.map((r) => toSessionDTO(r, { admin: false })), excludeId), action, Date.now(), await istekDili());
}

/**
 * Karaoke yalnız karaokenin şubesinde (şube özelliği, src/lib/branch-features.ts; docs/SUBE.md › Karaoke): başka şubeye
 * kilitli personel sayaç başlatamaz, uzatamaz, bitiremez, silemez, köşk rezervasyonu ekleyemez ve eşitleyemez. Sayfa ona
 * "Bu şubede kullanılmıyor" der; eylem kimliği istemci paketinde olduğu için uç da reddeder. Karaoke hiçbir şubede açık
 * değilse bütün personel reddedilir. Yönetici serbest, şubesiz personel karaoke bir şubede açıkken serbest.
 *
 * Para kapısı (P3; src/server/ekran-tipi.ts paraAcikOlmali): Karaoke ekranı para birimine hazır değil ("para" sınıfı);
 * karaokenin şubesi Türk lirasıyla çalışmıyorsa seans eylemleri yönetici dahil reddedilir (ekran o şubede kapalı). Kapı
 * seçime değil karaokenin şubesine bakar: karaoke tek şubededir. Tuzla'da (Türk lirası) bir şey değişmez
 */
async function assertKaraokeBranch(me: { role: string }) {
  const at = await karaokeBranchId();
  // Şubelerle sınırlı yönetici: karaokenin şubesi onun olmalı
  if (kapsamliKisiOf(me) && (at === null || (await staffBranchRefusal(me, at)))) throw new UserError(KARAOKE_ELSEWHERE);
  // yönetici-kapsamı: sube sınırlı yönetici yukarıda
  if (me.role !== "admin") {
    if (at === null || (await staffBranchRefusal(me, at))) throw new UserError(KARAOKE_ELSEWHERE);
  }
  if (at !== null) await paraAcikOlmali(KARAOKE_HREF, at);
}

/**
 * Rezervasyonsuz gelen grup için sayaç: şimdi başlar, verilen süre sonra alarm çalar. O saatte sitede geçerli bir
 * rezervasyon varsa (ve `force` yoksa) kaydedilmez, `{ conflict }` döner.
 */
export async function startKaraokeTimer(input: z.input<typeof timerSchema>): Promise<ActionResult<{ id: number; conflict?: undefined } | { id?: undefined; conflict: OverlapConflict }>> {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const data = timerSchema.parse(input);
    const now = new Date();
    if (!data.force) {
      await freshBeforeConflict();
      const conflict = await siteConflict({ start: now.getTime(), end: now.getTime() + data.minutes * 60_000 }, "start");
      if (conflict) return { conflict };
    }
    const [row] = await getDb().transaction(async (tx) => {
      if (data.tek) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('karaoke_sessions'))`);
        if ((await runningInRoom(tx, 0, now)).length) throw new UserError(dilli(karaokeOrtakMetin, (m) => m.kartOdaDolu));
      }
      return tx
        .insert(s.karaokeSessions)
        .values({
          source: "panel",
          date: trClock(now.getTime()).date,
          startsAt: now,
          endsAt: new Date(now.getTime() + data.minutes * 60_000),
          guests: data.guests ?? null,
          customerName: data.label,
          status: "confirmed",
          paymentStatus: "none",
          createdBy: me.name,
        })
        .returning({ id: s.karaokeSessions.id });
    });
    await bumpKaraokeVersion();
    await logActivity(
      me,
      "Karaoke sayacı başlatıldı",
      `${data.label ?? "Rezervasyonsuz"} · ${durationLabel(data.minutes, "tr")}${data.force ? " · sitedeki rezervasyonla çakışmasına rağmen" : ""}`, // dil-sabit: işlem geçmişi Türkçe
    );
    refresh();
    return { id: row.id };
  });
}

/**
 * Süre uzatma (+15 dk gibi); süresi dolmuş ve susturulmuş oturum yeniden açılır. Eklenen süre sitedeki geçerli bir
 * rezervasyonla çakışıyorsa (ve `force` yoksa) uzatılmaz, `{ conflict }` döner. Yazım tek adımda ve SQL'de toplar
 * (src/server/karaoke/extend.ts): iki cihazdan aynı anda basılan iki uzatma da sayılır.
 */
export async function extendKaraokeSession(
  id: number,
  minutes: number,
  opts: { force?: boolean; gorulen?: z.input<typeof zGorulen> } = {},
): Promise<ActionResult<{ extraMinutes: number; conflict?: undefined } | { extraMinutes?: undefined; conflict: OverlapConflict }>> {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const add = z.number().int().min(5).max(240).parse(minutes);
    const force = z.boolean().optional().parse(opts?.force);
    const gorulen = zGorulen.parse(opts?.gorulen);
    const db = getDb();
    const [row] = await db.select().from(s.karaokeSessions).where(eq(s.karaokeSessions.id, sid)).limit(1);
    if (!row) throw new UserError(dilli(karaokeOrtakMetin, (m) => m.oturumBulunamadiSayfayiYenileyin));
    if (row.status === "cancelled") throw new UserError(dilli(karaokeOrtakMetin, (m) => m.iptalEdilmisRezervasyonUzatilamaz));
    if (row.channel === DESK_BLOCK_CHANNEL) throw new UserError(dilli(karaokeOrtakMetin, (m) => m.kapatilanSaatlerUzatilmazAcmak));
    if (noShowAtOf(row)) throw new UserError(NO_SHOW_TEXT.undoFirst);
    if (row.extraMinutes + add > MAX_EXTRA_MINUTES) throw new UserError(dilli(karaokeOrtakMetin, (m) => m.enFazla12Saat));
    if (!force) {
      await freshBeforeConflict();
      const conflict = await siteConflict(extensionWindow(toSessionDTO(row, { admin: false }), add), "extend", row.id);
      if (conflict) return { conflict };
    }
    const done = await addExtraMinutes(db, sid, add, new Date(), gorulen);
    if (!done && gorulen) throw new UserError(dilli(karaokeOrtakMetin, (m) => m.kartDegisti));
    if (!done) {
      // Arada silindi, iptal edildi, "Gelmedi" işaretlendi ya da başka bir cihazın uzatmasıyla 12 saati geçti
      const [cur] = await db.select().from(s.karaokeSessions).where(eq(s.karaokeSessions.id, sid)).limit(1);
      if (cur && cur.status !== "cancelled" && noShowAtOf(cur)) throw new UserError(NO_SHOW_TEXT.undoFirst);
      throw new UserError(dilli(karaokeOrtakMetin, (m) => (!cur ? m.oturumBulunamadiSayfayiYenileyin : cur.status === "cancelled" ? m.iptalEdilmisRezervasyonUzatilamaz : m.enFazla12Saat)));
    }
    await bumpKaraokeVersion();
    // Bitmiş oturumu uzatmak onu yeniden açar (bitti işareti silinir): kimin ne zaman bitirdiği izde kalsın (E-65). Ad
    // yerine oturumun kimliği ve gün-saat aralığı (P5 b): işlem geçmişi temizlenmez, misafirin adı ona yazılmaz
    await logActivity(me, "Karaoke süresi uzatıldı", extendLogDetail(row, add));
    refresh();
    return { extraMinutes: done.extraMinutes };
  });
}

/**
 * Bitir: süre dolunca "haber verdim" (alarm susar) ya da erken bitirme. Alarm başka cihazda susturulduysa da bir
 * sonraki kontrolde orada da susar. Zaten bitmişse bir şey yapmaz. İşlem geçmişine planlanan bitişle yazılır (E-65).
 */
export async function endKaraokeSession(id: number, gorulen?: z.input<typeof zGorulen>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const row = await endKaraokeCore(getDb(), me, sid, new Date(), zGorulen.parse(gorulen));
    if (row) refresh();
    return null;
  });
}

/**
 * "Bitti"yi geri al (yanlışlıkla bitirildi): iptal edilmiş ya da süresi dolmuş oturum açılmaz; kimin bitirdiği işlem
 * geçmişine yazılır (E-65)
 */
export async function reopenKaraokeSession(id: number, gorulen?: z.input<typeof zGorulen>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    await reopenKaraokeCore(getDb(), me, sid, new Date(), zGorulen.parse(gorulen));
    refresh();
    return null;
  });
}

/**
 * "Gelmedi": rezervasyonun misafiri gelmedi. Onaysız, başlangıçtan sonraki 30 dakikada (src/server/karaoke/timer.ts ›
 * markNoShowCore); yöneticilere bir bildirim gider. İkinci basış bir şey yapmaz, bildirim de göndermez.
 */
export async function markKaraokeNoShow(id: number) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const row = await markNoShowCore(getDb(), me, sid);
    if (row) pushNoShow(row.id, me.id);
    // Başkası işaretlediyse de ekran yeni hâli alsın
    refresh();
    return null;
  });
}

/**
 * "Gelmedi"yi geri al: personel ilk 30 dakikada, yönetici rezervasyonun bitişine kadar; kimin işaretlediği işlem geçmişinde
 * kalır. Odada başka oturum sürüyorsa (ve `force` yoksa) geri alınmaz, `{ conflict }` döner.
 */
export async function undoKaraokeNoShow(id: number, opts: { force?: boolean } = {}): Promise<ActionResult<{ conflict: { title: string; message: string } | null }>> {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const force = z.boolean().optional().parse(opts?.force);
    const out = await undoNoShowCore(getDb(), me, sid, new Date(), force);
    if (out.status === "ask") return { conflict: noShowUndoConflict(out.running, await istekDili()) };
    refresh();
    return { conflict: null };
  });
}

/**
 * Panelden açılan sayacı siler (sitenin rezervasyonları silinmez): yönetici her zaman, personel açılışından sonraki ilk
 * 10 dakikada. Personelde süre geçtiyse silinmez, `{ deleted: false }` döner: ekran nedenini sorup silinmesini ister
 * (requestKaraokeTimerDelete).
 */
export async function deleteKaraokeTimer(id: number) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const out = await removeKaraokeTimerCore(getDb(), me, sid);
    if (out.status === "deleted") refresh();
    return { deleted: out.status === "deleted" };
  });
}

const deleteRequestSchema = z.object({
  id: zId,
  message: z.string().trim().min(3, zMetin(onayMetin, (m) => m.aciklamaEnAz3)).max(300, zMetin(onayMetin, (m) => m.aciklamaEnCok300)),
  clientKey: z
    .string()
    .min(8)
    .max(80)
    .nullish()
    .transform((v) => v ?? null),
});

/**
 * Personel: açılışından 10 dakika sonra sayacın silinmesini ister (zorunlu neden). Sayaç onaya kadar durur; yönetici
 * Onaylar › Karaoke'de karar verir. Yanıtta yalnız isteğin kimliği ve sürümü.
 */
export async function requestKaraokeTimerDelete(input: z.input<typeof deleteRequestSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz"));
    await assertKaraokeBranch(me);
    // yönetici-kapsamı: sube metin ve yol düzeyi; karaokenin şubesi assertKaraokeBranch'te
    if (me.role === "admin") throw new UserError(dilli(onayMetin, (m) => m.yoneticiDogrudanSilerIstek));
    const data = deleteRequestSchema.parse(input);
    const out = await proposeKaraokeDelete(getDb(), me, data);
    pushNewRequest(out);
    if (out.wrote) refresh();
    return { id: out.row.id, version: out.row.version };
  });
}

const reviewSchema = z.object({
  id: zId,
  seenVersion: z.number().int().min(1),
  decision: z.enum(["approve", "reject"]),
  note: zOptText(300),
});

/**
 * Yönetici: sayaç silme isteğini karara bağlar (Onaylar › Karaoke; yalnız ekranda görülen sürüm, başkasının isteği).
 * Onay sayacı siler (sayaç arada silindiyse istek kapanır). Not personele görünür (tutar yazılmaz).
 */
export async function reviewKaraokeDeleteRequest(input: z.input<typeof reviewSchema>) {
  return attempt(async () => {
    const me = adminActor(await requireAdmin("isletme"));
    const data = reviewSchema.parse(input);
    const out = await reviewKaraokeDeleteCore(getDb(), me, data);
    pushDecision(out.request);
    refresh();
    return { status: out.status };
  });
}

/**
 * Elle eklemenin sonucu: eklendi ya da sitenin (ya da panelin) itirazı, formun alanıyla. `reminder`: misafire bir gün kala
 * hatırlatma e-postası kuruldu (e-posta yazıldı ve rezervasyona bir günden fazla var)
 */
export type DeskAddResult =
  | { added: { kind: DeskKind; when: string; email: boolean; reminder: boolean; synced: boolean; externalId: string | null }; problem?: undefined }
  | { added?: undefined; problem: { field: DeskField | null; message: string; uncertain: boolean } };

/** Formun sorunu kişinin dilinde (kayıtlı iletiler Türkçe yazılır); sitenin kendi mesajı olduğu gibi */
async function sorun(p: { field: DeskField | null; message: string }, uncertain = false): Promise<{ field: DeskField | null; message: string; uncertain: boolean }> {
  return { ...p, message: cozHata(p.message, await istekDili()), uncertain };
}

/** Sitenin ve panelin saatleri arasındaki farka pay: az önce yazılan satır bu kadar geriden de aranır */
const DESK_LOOKUP_SLACK_MS = 2 * 60_000;

/**
 * Misafirin "bir gün kaldı" hatırlatma e-postasını kurar (src/server/karaoke/reminders.ts): rezervasyonda e-posta
 * yazıldıysa ve rezervasyona bir günden fazla varsa. Adres yalnız burada, şifreli ve e-posta gidene kadar saklanır.
 * Sitenin yanıtı kimliği taşımıyorsa (okunamadı, zaman aşımı) eşitlemenin getirdiği satırdan bulunur. Kurulamazsa
 * rezervasyon yine eklenmiştir: hata eklemeyi bozmaz, yalnız hatırlatma gitmez.
 */
async function planDeskReminder(data: DeskData, knownId: string | null, by: string, sinceMs: number): Promise<boolean> {
  if (data.kind !== "booking" || !data.email) return false;
  const { start, end } = deskInstants(data.date, data.startHour, data.hours);
  if (!reminderPlanned(start, Date.now())) return false;
  try {
    const externalId = knownId ?? (await findDeskExternalId(new Date(start), new Date(end), sinceMs - DESK_LOOKUP_SLACK_MS));
    if (!externalId) return false;
    await scheduleKaraokeReminder({ externalId, email: data.email, createdBy: by });
    return true;
  } catch (e) {
    console.error("[karaoke] hatırlatma kurulamadı", e instanceof Error ? e.name : e);
    return false;
  }
}

/**
 * Elle ekle (Karaoke ekranı; yönetici ve personel: telefonla gelen rezervasyon bara gelir): telefonla ya da kasada alınan
 * rezervasyonu ya da köşkün kapattığı saatleri laffogato.net'in takvimine yazar (sitenin imzalı POST ucu; src/server/karaoke/
 * desk.ts). Saatler sitede, uygulamada ve kasada hemen dolu görünür; ardından kopya eşitlenir (ekran, sürüm, öteki
 * cihazlar). Sitenin itirazı (alan + Türkçe mesaj) `problem` olarak döner, pencere alanın yanında gösterir. Telefon
 * yalnız siteye gider; e-posta da öyle, tek ayrıcalıkla: rezervasyona bir günden fazla varsa misafirin "bir gün kaldı"
 * hatırlatması için panelde şifreli ve yalnız e-posta gidene kadar tutulur (planDeskReminder). İşlem geçmişine ikisi de
 * yazılmaz. Sitenin olay kaydına kişinin adı gider.
 */
export async function addDeskKaraoke(input: DeskInput): Promise<ActionResult<DeskAddResult>> {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const parsed = deskInputSchema.safeParse(input);
    if (!parsed.success) return { problem: await sorun(deskIssue(parsed.error)) };
    const data = parsed.data;
    const problem = deskWhenProblem(data, deskNow(Date.now()));
    if (problem) return { problem: await sorun(problem) };
    const startedAt = Date.now();
    const out = await createDeskBooking(data, me.name);
    if (out.status === "off") throw new UserError(linkError(me.role));
    if (out.status === "refused") {
      // Zaman aşımında satır yazılmış olabilir: eşitleme getirdiyse ekran görür, kişi listeye bakar (hatırlatması da kurulur)
      if (out.reply.uncertain) {
        await planDeskReminder(data, null, me.name, startedAt);
        refresh();
      }
      return { problem: await sorun({ field: out.reply.field, message: deskMessageFor(me.role, out.reply, "create", await istekDili()) }, out.reply.uncertain) };
    }
    const when = deskWhen(data.date, data.startHour, data.hours, "tr"); // dil-sabit: işlem geçmişi Türkçe
    const email = data.kind === "booking" && Boolean(data.email);
    const reminder = await planDeskReminder(data, out.reply.reservation?.id ?? null, me.name, startedAt);
    const line = deskLogLine("create", data.kind, { when, name: data.name, guests: data.guests ?? null, note: data.kind === "block" ? `Kapalı${data.note ? `: ${data.note}` : ""}` : null, email, reminder }); // dil-sabit: işlem geçmişi Türkçe
    await logActivity(me, line.action, line.detail);
    refresh();
    return { added: { kind: data.kind, when: deskWhen(data.date, data.startHour, data.hours, await istekDili()), email, reminder, synced: out.sync.status === "ok" || out.sync.status === "fresh", externalId: out.reply.reservation?.id ?? null } };
  });
}

/**
 * Elle satırı kaldırır (saatler sitede yeniden açılır; e-postası yazılmış rezervasyonda site misafire iptal e-postası
 * gönderir). Yönetici her zaman; personel satır sitede yazıldıktan sonraki ilk 10 dakikada (yanlış girilen satır; sayaç
 * silmenin kuralı), sonrasında ret metni. Sitede alınan (online ödenmiş) rezervasyon buradan kaldırılmaz.
 */
export async function removeDeskKaraoke(id: number): Promise<ActionResult<{ kind: DeskKind; when: string; already: boolean }>> {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const sid = zId.parse(id);
    const row = await getSession(sid);
    if (!row) throw new UserError(DESK_TEXT.gone);
    const dto = toSessionDTO(row, { admin: false });
    const refusal = deskRemoveRefusal(dto, me.role, Date.now());
    if (refusal) throw new UserError(refusal);
    if (!row.externalId || !dto.desk) throw new UserError(DESK_TEXT.notDesk);
    const out = await cancelDeskBooking(row.externalId, me.name);
    if (out.status === "off") throw new UserError(linkError(me.role));
    const already = out.status === "refused" && out.reply.code === "already_cancelled";
    if (out.status === "refused" && !already) {
      if (out.reply.uncertain) refresh();
      throw new UserError(ikiDilde((dil) => deskMessageFor(me.role, out.reply, "cancel", dil)));
    }
    // Bekleyen hatırlatma ve misafirin adresi hemen silinir (kaldırılan rezervasyona hatırlatma gitmez)
    await cancelKaraokeReminder(row.externalId).catch((e: unknown) => console.error("[karaoke] hatırlatma silinemedi", e instanceof Error ? e.name : e));
    const when = sessionWhen({ startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), extraMinutes: 0 }, "tr"); // dil-sabit: işlem geçmişi Türkçe
    if (!already) {
      // Ad yerine oturumun kimliği (P5 b): "Oturum #42 · 4 kişi · 24 Ara 20:00–22:00"
      const line = deskLogLine("cancel", dto.desk, { when, name: null, sessionId: row.id, guests: row.guests, note: row.note });
      await logActivity(me, line.action, line.detail);
    }
    refresh();
    return { kind: dto.desk, when: sessionWhen({ startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), extraMinutes: 0 }, await istekDili()), already };
  });
}

/** "Şimdi eşitle": siteden hemen çeker */
export async function syncKaraokeNow() {
  return attempt(async () => {
    const me = adminActor(await requireCan("kayit.yaz", "sube"));
    await assertKaraokeBranch(me);
    const r = await syncKaraoke("manual");
    // Kurulum ayrıntısı (anahtar adı, imza, sitenin sürümü) yalnız yöneticiye; personel Eşitle'de kısa söz görür
    // yönetici-kapsamı: sube metin ve yol düzeyi; karaokenin şubesi assertKaraokeBranch'te
    if (r.status === "off") throw new UserError(me.role === "admin" ? dilli(karaokeOrtakMetin, (m) => m.laffogatoNetBaglantisiKurulmamis) : dilli(onayMetin, (m) => m.laffogatoNetBaglantisiKurulmamis));
    // yönetici-kapsamı: sube metin ve yol düzeyi; karaokenin şubesi assertKaraokeBranch'te
    if (r.status === "error") throw new UserError(me.role === "admin" ? (karaokeErrorDilli(r.error) ?? r.error) : dilli(onayMetin, (m) => m.laffogatoNetEUlasilamadi));
    refresh();
    return r;
  });
}
