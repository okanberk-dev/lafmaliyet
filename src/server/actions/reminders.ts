"use server";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { ALL_BRANCHES, anaParaSubesi, BRANCH_ID_MAX, BRANCH_REQUIRED, EXPENSE_SHARED, tillBranches, toplamaSubeleri, yabanciKasalar, tumuDisindakiSubeIdleri, type BranchRow } from "@/lib/branches";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { epostasizKalemler, epostasizNotu } from "@/lib/ozet-para";
import { ayniOdeme, foldName, giderSuruyor, hatirlaticiGiderleri, paidFixedRatesOf } from "@/lib/cash-plan";
import { kapsaminMarkasi } from "@/lib/eposta-marka";
import type { Dil } from "@/lib/dil";
import { cozHata, dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kararHata } from "@/lib/karar-hata-metin";
import { odemelerHata } from "@/lib/odemeler-hata-metin";
import { ozetEpostaMetin } from "@/lib/ozet-eposta-metin";
import { epostaNedeni } from "@/lib/staff-errors";
import { dateTR, tl, type ParaBicimi } from "@/lib/format";
import {
  addDays,
  advancePast,
  dueNotifications,
  endOfMonthAnchor,
  FIXED_REMINDER_NOTE,
  fixedReminderAt,
  fixedReminderNextAmount,
  isLastDayOfMonth,
  muhtasarRoluLog,
  nextOccurrence,
  postponeDate,
  postponedFrom,
  postponeNote,
  postponePlan,
  taxAmountTravels,
  todayTR,
  travelingAmountKind,
  type ReminderRepeat,
  type UpcomingItem,
} from "@/lib/reminders";
import { METHOD_LABEL, type CariMethod } from "@/lib/cari/balance";
import { adresReddi, ANA_GRUP_ADI, digestItemInGroup, digestPreviewGroup, emailKey, hasFirmDigestGroup, recipientRefusal, type DigestGroup } from "@/lib/notify-recipients";
import { digestItemBranch } from "@/lib/upcoming-scope";
import { pastMonthLogSuffix, type MonthEffect } from "@/lib/cari/months";
import { reminderUnchanged } from "@/lib/recent-paid";
import { unreachable } from "@/lib/unreachable";
import { KAPSAM_METINLERI, kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { iletiDiliOf, istekDili } from "@/server/dil";
import { deleteRecentPayment, NeedsPastConfirm } from "@/server/cari/entries";
import { undoConversion, type ConvertSnapshot } from "@/server/cari/kasa";
import { dropAllocations } from "@/server/cari/settle";
import { eslesmeKayitlari } from "@/server/data/hatirlatici-giderleri";
import { forgetChangedReminder, forgetPaid, loadRecentPaid, rememberPaid } from "@/server/data/recent-paid";
import { loadTermDays } from "@/server/data/suppliers";
import { currentBranchScope, currentExpenseBranch, withBranchScope } from "@/server/branch-scope";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { paraAcikOlmali } from "@/server/ekran-tipi";
import { genelYazimKapisi, kapsamKaydiKapisi, kapsamKayitlariKapisi, kapsamliKisiOf, kapsamYazimKapisi, satirGorunur } from "@/server/kapsam-kosulu";
import { ANA_PARA_BICIMI, kayitParasi, paraKaydiKilidi } from "@/server/para";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { isProductionRuntime, loadEmailProblems } from "@/server/jobs/alerts";
import {
  digestGroupExtras,
  digestGrupNotu,
  digestInvoicesInMainCurrency,
  foreignDigestContent,
  groupDigestInvoices,
  invoiceNewsOf,
  loadDigestInvoices,
  loadDigestPrices,
  loadUpcoming,
  renderDigest,
  renderForeignDigest,
  runReminderDigest,
  sendTestEmail,
} from "@/server/notify/digest";
import { loadDigestExtras } from "@/server/notify/digest-extras";
import type { DigestBox } from "@/server/notify/digest-template";
import { activeDigestRecipients, adresHedefi, blockedAccounts, sabahGruplari, sinirliAdresler } from "@/server/notify/recipients";
import { loadNotifySettings, saveNotifySettings, type NotifySettings } from "@/server/notify/settings";

import { logActivity } from "./log";
import { attempt, UserError, zDate, zGorulenVade, zMonth, zOptText, zText, type GorulenVade } from "./util";

const zId = z.number().int().positive();
/** Ödemeler: kapının ekranı (src/lib/ekran-para.ts; işletme geneli, Türk lirası) */
const REMINDERS_HREF = "/panel/hatirlaticilar";

/** Çağıranın gördüğü hatırlatıcı (asistanın kartı; ekran göndermez) */
const gorulenSema = z.object({
  title: z.string(),
  kind: z.string(),
  amount: z.number().nullable(),
  dueDate: z.string(),
  repeat: z.string(),
  remindDaysBefore: z.number(),
  note: z.string().nullable(),
  active: z.boolean(),
});
/** Yalnız dönemi değiştiren eylemler (Ödendi, Ertele): çağıran gördüğü alanları verir */
const gorulenParcasi = gorulenSema.partial().optional();
type Gorulen = z.input<typeof gorulenParcasi>;

/**
 * Görülenle yazım arasında değişen kayda yazılmaz: satır yazım işleminde kilitlenip karşılaştırılır (iki sekme, iki kart ya da
 * ekranla kart yarışırsa yalnız biri olur; ertelemede ikinci bir kopya açılmaz)
 */
async function gorulenKilidi(tx: Pick<DB, "select">, id: number, gorulen: NonNullable<Gorulen>) {
  const [simdi] = await tx.select().from(s.reminders).where(eq(s.reminders.id, id)).limit(1).for("update");
  if (!simdi) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
  if ((Object.keys(gorulen) as (keyof typeof gorulen)[]).some((k) => simdi[k] !== gorulen[k])) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiDegisti));
}

const reminderSchema = z.object({
  id: z.number().int().positive().nullable(),
  title: zText("Başlık", 120),
  kind: z.enum(["odeme", "vergi", "kira", "maas", "fatura", "diger"]),
  amount: z.number({ message: zMetin(odemelerHata, (m) => m.tutarSayi) }).finite(zMetin(odemelerHata, (m) => m.tutarSayi)).min(0, zMetin(odemelerHata, (m) => m.tutarEksi)).nullable(),
  dueDate: zDate,
  repeat: z.enum(["none", "weekly", "monthly", "quarterly", "yearly"]),
  remindDaysBefore: z.number().int().min(0, zMetin(odemelerHata, (m) => m.gunEksi)).max(60, zMetin(odemelerHata, (m) => m.enFazla60)),
  note: zOptText(500),
  active: z.boolean(),
  /** Ayın son günü seçiliyse tekrarlar her ayın son gününe kayar (SGK gibi); verilmezse eski davranış */
  endOfMonth: z.boolean().optional(),
  /**
   * Ödemenin şubesi (docs/SUBE.md › Ödemeler): şube kimliği ya da "isletme" (EXPENSE_SHARED, işletme geneli; yalnız açıkça
   * seçilince). Verilmezse düzenlemede değişmez, yenide seçili şube ("Tümü"de tek etkin fiziksel şube varsa o, birden
   * çoksa red; Yeni kaydın şubesi). Boş dize formun "seçilmedi"si: yeni ödemede red, düzenlemede işletme geneli (eski sekme)
   */
  branchId: z.string().trim().max(BRANCH_ID_MAX).nullish(),
  /**
   * Muhtasar rolü (göç 0145; src/lib/reminders.ts MuhtasarRolu): pencerede seçilince gönderilir. Verilmezse değişmez (yeni
   * hatırlatıcıda boş: başlıktan bulunur); null seçimi kaldırır (yine başlıktan)
   */
  muhtasarRolu: z.enum(["muhtasar", "kira_stopaji", "degil"]).nullable().optional(),
  /**
   * Düzenlemede çağıranın gördüğü değerler (asistanın kartı; ekran göndermez). Kayıt bütün alanlarıyla yazıldığından, görülenle
   * yazım arasında değişmiş bir alan sessizce eskiye dönerdi (gorulenKilidi)
   */
  gorulen: gorulenSema.optional(),
});

/** Ödemenin şubesi kütükte bir fiziksel şube mi (düzenlemede şimdiki şubesi pasif olsa da kalabilir) */
async function reminderBranch(branchId: string | null, keep?: string | null): Promise<string | null> {
  if (!branchId) return null;
  const b = (await listBranches()).find((x) => x.id === branchId && x.kind === "fiziksel" && (x.active || x.id === keep));
  if (!b) throw new UserError(dilli(kararHata, (m) => m.subeYokYaDaPasif));
  return b.id;
}

export async function saveReminder(input: z.input<typeof reminderSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { id, endOfMonth, branchId: rawBranch, muhtasarRolu, gorulen, ...data } = reminderSchema.parse(input);
    // Şubelerle sınırlı yönetici (docs/ROLLER.md): ödeme ve yazılacağı şube onun şubelerinden; işletme geneli yalnız bütün Türk lirası
    // şubeleri onunsa
    await kapsamKayitlariKapisi(getDb(), s.reminders, [id], me);
    if (rawBranch || (id && rawBranch !== undefined)) kapsamYazimKapisi(rawBranch === EXPENSE_SHARED ? null : rawBranch || null, me);
    // Muhtasar rolü: verilmezse değişmez
    const rolu = muhtasarRolu === undefined ? {} : { muhtasarRolu };
    let roluLog = "";
    // İşletme geneli kayıt Türk lirasıdır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şube seçiliyken ya
    // da kayıt öyle bir şubeye bağlanırken yazılmaz
    await paraAcikOlmali("/panel/hatirlaticilar");
    if (rawBranch) await paraAcikOlmali("/panel/hatirlaticilar", rawBranch);
    const db = getDb();
    const eom = Boolean(endOfMonth) && isLastDayOfMonth(data.dueDate) && (data.repeat === "monthly" || data.repeat === "quarterly");
    const fresh = eom ? endOfMonthAnchor(data.dueDate) : data.dueDate;
    if (id) {
      const [prev] = await db.select().from(s.reminders).where(eq(s.reminders.id, id)).limit(1);
      if (!prev) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
      // Tarih elle değişirse tekrarların günü de yeni tarihe bağlanır
      let anchorDate = prev.dueDate !== data.dueDate ? fresh : prev.anchorDate;
      // Aynı tarihte "ayın son günü" açıldı ya da kapandı
      if (prev.dueDate === data.dueDate && endOfMonth !== undefined) {
        const wasEom = Number(prev.anchorDate.slice(8, 10)) >= 31;
        if (eom && !wasEom) anchorDate = fresh;
        if (!endOfMonth && wasEom) anchorDate = data.dueDate;
      }
      const branch = rawBranch === undefined ? {} : { branchId: await reminderBranch(rawBranch === EXPENSE_SHARED ? null : rawBranch || null, prev.branchId) };
      // Tutar yazılan ya da taşınan hatırlatıcı şubenin para kaydı olur: şube satırı kilitli (K-05). Formun şubesi kapıdan
      // geçti (Türk lirası); şubesi değişmeyen kaydın şubesi kapıya girmez, yalnız kilitlenir
      await db.transaction(async (tx) => {
        await paraKaydiKilidi(tx, rawBranch ? ANA_PARA_BIRIMI : null, "branchId" in branch ? branch.branchId : prev.branchId);
        if (gorulen) await gorulenKilidi(tx, id, gorulen);
        await tx.update(s.reminders).set({ ...data, ...branch, ...rolu, anchorDate }).where(eq(s.reminders.id, id));
      });
      roluLog = muhtasarRoluLog(prev.muhtasarRolu, muhtasarRolu);
    } else {
      // Yeni ödeme: şube seçilmediyse (undefined, null) varsayılan ya da red; "" açık "seçilmedi"; "isletme" açık seçim
      if (rawBranch === "") throw new UserError(BRANCH_REQUIRED);
      const branch = rawBranch === EXPENSE_SHARED ? null : rawBranch ? await reminderBranch(rawBranch) : await currentExpenseBranch();
      // Şube satırı kilitli (K-05): şubenin ilk para kaydı para birimi değişikliğiyle yarışmasın (formun ya da seçimin
      // şubesi kapıdan geçti: Türk lirası)
      await db.transaction(async (tx) => {
        await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branch);
        await tx.insert(s.reminders).values({ ...data, ...rolu, branchId: branch, anchorDate: fresh });
      });
      roluLog = muhtasarRoluLog(null, muhtasarRolu);
    }
    await logActivity(me, id ? "Hatırlatıcı düzenlendi" : "Hatırlatıcı eklendi", `${data.title} · ${dateTR(data.dueDate)}${roluLog}`);
    refresh();
    return null;
  });
}

export async function deleteReminder(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    await kapsamKayitlariKapisi(getDb(), s.reminders, [zId.parse(id)], me);
    const [d] = await getDb().delete(s.reminders).where(eq(s.reminders.id, zId.parse(id))).returning();
    if (d) {
      await forgetPaid("reminder", [d.id]);
      await logActivity(me, "Hatırlatıcı silindi", d.title);
    }
    refresh();
    return null;
  });
}

export async function setReminderActive(id: number, active: boolean) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const on = z.boolean().parse(active);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.reminders, [rid], me);
    const [r] = await db.select().from(s.reminders).where(eq(s.reminders.id, rid)).limit(1);
    if (!r) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
    // Yeniden açılan tekrarlı hatırlatıcı geçmişte kalmasın: bugünden sonraki ilk döneme alınır
    const today = todayTR();
    const dueDate = on && r.repeat !== "none" && r.dueDate < today ? (advancePast(r.dueDate, r.repeat as ReminderRepeat, r.anchorDate, addDaysBack(today)) ?? r.dueDate) : r.dueDate;
    await db.update(s.reminders).set({ active: on, dueDate }).where(eq(s.reminders.id, rid));
    // Kapalı tek seferliği yeniden açmak Ödendi'sini geri alır (dönemi yeniden beklenir); sonra yeniden kapatmak onu
    // ödemiş saymaz (kapatma ödeme değildir)
    if (on && !r.active && r.repeat === "none") await forgetPaid("reminder", [rid]);
    refresh();
    return null;
  });
}

/** advancePast "geçene kadar" ilerletir; bugünün kendisi de geçerli bir tarih olsun diye bir gün öncesi verilir */
function addDaysBack(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Ödendi: tekrar edenler bir sonraki döneme ilerler, tek seferlikler kapanır. `through` verilirse (gecikmiş
 * dönemden sonraki öngörülen dönem ödendiğinde) o tarihe kadarki bütün dönemler kapanır. Tekrarlı KDV, KDV-2,
 * muhtasar ve geçici vergi hatırlatıcısının tutarı o döneme aittir (her dönem başka; taxAmountTravels): sıradaki
 * döneme geçerken silinir (`amountCleared`, türü `clearedKind`), geri al geri yazar; yoksa nakit planı Eylül'ün
 * tutarını Kasım'da da kesin sayardı (docs/NAKIT-PLANI.md). Sabit tutarlı "Kira stopajı"nın tutarı kalır.
 * `gorulen`: asistanın kartı gördüğü dönemi verir; bu arada ödenmiş ya da ertelenmişse ikinci dönem kapanmaz (ekran vermez)
 */
export async function markReminderDone(id: number, through?: string, gorulen?: Gorulen) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const until = through === undefined ? null : zDate.parse(through);
    const gordu = gorulenParcasi.parse(gorulen);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.reminders, [rid], me);
    const [r] = await db.select().from(s.reminders).where(eq(s.reminders.id, rid)).limit(1);
    if (!r) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
    // Ödemeler'in kaydetmesiyle aynı kapı (saveReminder): seçili şubede ve kaydın şubesinde para birimi kapalıysa ret. Metin
    // kaydın şubesinin parasıyla (kapıdan geçen şube bugün hep Türk lirası: metin aynı)
    const para = await reminderPara(r.branchId);
    const repeat = r.repeat as ReminderRepeat;
    const next = until && until >= r.dueDate ? advancePast(r.dueDate, repeat, r.anchorDate, until) : nextOccurrence(r.dueDate, repeat, r.anchorDate);
    const clear = next !== null && taxAmountTravels(r);
    // Sabit gideri izleyen hatırlatıcı (Sabit giderlerden ekle): sıradaki dönem zamlı ayda ise tutar o ayın sürümüne
    // geçer (nakit planı ve Ödemeler aynı tutarı söyler; geri al eski tutarı yazar)
    const follow = next && !clear ? await followedAmount(r, next) : null;
    await db.transaction(async (tx) => {
      if (gordu) await gorulenKilidi(tx, rid, gordu);
      await tx
        .update(s.reminders)
        .set(next ? { dueDate: next, lastDoneAt: new Date(), ...(clear ? { amount: null } : follow !== null ? { amount: follow } : {}) } : { active: false, lastDoneAt: new Date() })
        .where(eq(s.reminders.id, rid));
    });
    await rememberPaid([{ kind: "reminder", id: rid, title: r.title, amount: r.amount, dueDate: r.dueDate, prev: snapshot(r), next }]);
    await logActivity(
      me,
      "Ödeme yapıldı",
      `${r.title} · ${dateTR(r.dueDate)}${r.amount ? ` · ${para.tl(r.amount)}` : ""}${next ? ` → sıradaki ${dateTR(next)}` : ""}${clear ? " · tutar silindi (vergi)" : ""}${follow !== null ? ` · tutar ${para.tl(follow)} (sabit giderdeki yeni tutar)` : ""}`,
    );
    refresh();
    // prev: "Geri al" düğmesi kaydı bu hâline döndürür (restoreReminder; tutar dahil)
    return { next, prev: snapshot(r), amountCleared: clear, clearedKind: clear ? travelingAmountKind(r) : null };
  });
}

type ReminderDbRow = typeof s.reminders.$inferSelect;

/**
 * Ödendi ve Geri al'ın para kapısı (P3; src/server/ekran-tipi.ts): Ödemeler işletme geneli, Türk lirasıyla çalışan ekran.
 * Yabancı para birimli şube seçiliyken ya da kayıt öyle bir şubeninse UserError (zilden de, adresle de); geçerse kaydın
 * şubesinin para biçimi (şubesiz kayıt: ana para birimi)
 */
async function reminderPara(branchId: string | null): Promise<ParaBicimi> {
  await paraAcikOlmali(REMINDERS_HREF);
  if (!branchId) return ANA_PARA_BICIMI;
  await paraAcikOlmali(REMINDERS_HREF, branchId);
  return kayitParasi(branchId);
}

/** Sabit gideri izleyen hatırlatıcının sıradaki dönemdeki tutarı (fixedReminderNextAmount); değişmiyorsa null */
async function followedAmount(r: ReminderDbRow, nextDue: string): Promise<number | null> {
  if (!r.note?.startsWith(FIXED_REMINDER_NOTE) || r.amount === null) return null;
  const db = getDb();
  // Hatırlatıcı Türk lirası: yabancı para birimli şubenin kalemi (P10b) aynı adı taşısa da eşleşmez (şilin tutarı liraya yazılmaz)
  const { hatirlaticilar, giderler } = await eslesmeKayitlari(db, tumuDisindakiSubeIdleri(await listBranches(db)), Number(r.dueDate.slice(0, 4)));
  // Eşleşme nakit planınınkiyle aynı (hatirlaticiGiderleri), her dönem kendi ayında: başka şubenin aynı adlı gideri izlenmez,
  // biten giderin yerine başlayan izlenir (kendi hatırlatıcısı yoksa), sıradaki ayda süren gider yoksa tutar kalır
  const giderOf = hatirlaticiGiderleri([...hatirlaticilar.filter((x) => x.id !== r.id), r], giderler);
  const simdiki = giderOf(r, r.dueDate.slice(0, 7));
  const siradaki = giderOf(r, nextDue.slice(0, 7));
  if (!simdiki || !siradaki || !giderSuruyor(siradaki, nextDue.slice(0, 7)) || !satirGorunur(simdiki.branchId) || !satirGorunur(siradaki.branchId)) return null;
  // Stopajlı kalemde tutar bankadan çıkan nettir (stopajı muhasebeci muhtasarla öder); yurt dışı hizmette KDV yok
  const [eski, yeni] = [{ g: simdiki, gun: r.dueDate }, { g: siradaki, gun: nextDue }].map(({ g, gun }) => ({ f: paidFixedRatesOf(g, Number(gun.slice(0, 4))), versions: g.surumler }));
  return fixedReminderNextAmount({ note: r.note, amount: r.amount, dueDate: r.dueDate, repeat: r.repeat as ReminderRepeat }, eski.f, eski.versions, nextDue, yeni);
}

function snapshot(r: ReminderDbRow) {
  return { dueDate: r.dueDate, anchorDate: r.anchorDate, active: r.active, lastDoneAt: r.lastDoneAt ? r.lastDoneAt.toISOString() : null, amount: r.amount, note: r.note };
}

const snapshotSchema = z.object({
  dueDate: zDate,
  anchorDate: zDate,
  active: z.boolean(),
  lastDoneAt: z
    .string()
    .max(40)
    .nullable()
    .refine((v) => v === null || !Number.isNaN(new Date(v).getTime()), "Geçersiz tarih"),
  /** Eski bildirimlerin geri al'ı tutarı taşımaz (o zaman tutar yazılmaz) */
  amount: z.number().finite().min(0).nullable().optional(),
  /** Ertelemenin yazdığı not ("Ertelendi · asıl tarih ...") geri alınınca eski hâline döner; eskilerde yok */
  note: z.string().max(500).nullable().optional(),
});

/**
 * Geri al: "Ödendi" ya da "Ertele"den önceki hâl geri yazılır. Ertelemede tekrar eden hatırlatıcı için açılan tek
 * seferlik kayıt (removeId) silinir.
 */
export async function restoreReminder(id: number, prev: z.input<typeof snapshotSchema>, removeId?: number | null) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const snap = snapshotSchema.parse(prev);
    const extra = removeId === undefined || removeId === null ? null : zId.parse(removeId);
    if (extra === rid) throw new UserError(dilli(kararHata, (m) => m.gecersizGeriAlma));
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.reminders, [rid, extra], me);
    // Ödendi'nin kapısı: geri yazılan kayıt (ve ertelemenin açtığı kopya) yabancı para birimli şubenin olamaz
    const rows = await db.select({ id: s.reminders.id, branchId: s.reminders.branchId }).from(s.reminders).where(inArray(s.reminders.id, extra ? [rid, extra] : [rid]));
    if (!rows.some((x) => x.id === rid)) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
    await paraAcikOlmali(REMINDERS_HREF);
    for (const b of new Set(rows.flatMap((x) => (x.branchId ? [x.branchId] : [])))) await paraAcikOlmali(REMINDERS_HREF, b);
    const title = await db.transaction(async (tx) => {
      const [r] = await tx
        .update(s.reminders)
        .set({
          dueDate: snap.dueDate,
          anchorDate: snap.anchorDate,
          active: snap.active,
          lastDoneAt: snap.lastDoneAt ? new Date(snap.lastDoneAt) : null,
          // Ödendi / ertelemede silinen KDV tutarı geri gelir
          ...(snap.amount !== undefined ? { amount: snap.amount } : {}),
          ...(snap.note !== undefined ? { note: snap.note } : {}),
        })
        .where(eq(s.reminders.id, rid))
        .returning({ title: s.reminders.title, branchId: s.reminders.branchId });
      if (!r) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
      // Geri gelen tutar şubenin para kaydı olur: şube satırı kilitli (K-05); kaydın şubesi yukarıdaki kapıdan geçti (Türk lirası)
      if (snap.amount !== undefined) await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, r.branchId);
      if (extra) await tx.delete(s.reminders).where(eq(s.reminders.id, extra));
      return r.title;
    });
    // "Ödendi"nin geri alınması Son ödenenler kaydını siler; ödemeden sonraki "Ertele"nin geri alınması ise
    // hatırlatıcıyı ödendikten sonraki hâline döndürür, o kayıt geri alınabilir kalır
    await forgetChangedReminder({ id: rid, dueDate: snap.dueDate, anchorDate: snap.anchorDate, active: snap.active });
    await logActivity(me, "Hatırlatıcı geri alındı", `${title} · ${dateTR(snap.dueDate)}`);
    refresh();
    return null;
  });
}

/**
 * Ödemeler › Son ödenenler: 30 gün içinde "Ödendi" işaretlenen faturayı ödenmemişe, hatırlatıcıyı ödenmeden önceki
 * tarihine döndürür; tedarikçiye girilen cari ödemeyi siler (§3.4: dağıtımları kalkar, defterin kapattığı faturalar
 * yeniden açılır). Hatırlatıcı o zamandan beri değiştiyse (yeniden ödendi, ertelendi, düzenlendi) eski hâl yazılmaz;
 * ödeme sonradan düzenlendiyse silinmez. Ödemeye çevir'in geri alınması gider kaydını geçmiş bir aya yazacaksa
 * `{ needs: "past" }` döner, onaylanan aylarla (`confirmPast`) yeniden gönderilir (K18).
 */
export async function undoRecentPaid(kind: "invoice" | "reminder" | "cari", id: number, confirmPast?: string[]) {
  return attempt(async (): Promise<{ needs: "past"; effects: MonthEffect[] } | { needs: null }> => {
    const me = await requireAdmin("sube");
    const k = z.enum(["invoice", "reminder", "cari"]).parse(kind);
    const rid = zId.parse(id);
    const months = z.array(zMonth).max(60).parse(confirmPast ?? []);
    const entry = (await loadRecentPaid()).find((e) => e.kind === k && e.id === rid);
    // Hata dönen durumlarda da liste yenilenir: geri alınamayan satır ekranda kalmasın (liveRecentPaid gizler)
    if (!entry) {
      refresh();
      throw new UserError(dilli(kararHata, (m) => m.odemeListedeYok));
    }
    const db = getDb();
    switch (k) {
      case "invoice": {
        // ✓ hesaptaki cari ödemesini kullandıysa önce o dağıtımlar silinir; hesaptaki ödemeyle kapanmış fatura ödenmediye
        // dönmez (K7; engel aynı işlemde: reddedilirse dağıtımlar silinmez)
        const allocationIds = Array.isArray(entry.allocationIds) ? entry.allocationIds.filter((x) => Number.isInteger(x) && x > 0) : [];
        await dropAllocations(allocationIds, [rid], [rid]);
        const [row] = await db
          .update(s.invoices)
          .set({ unpaid: true, paidAt: null, paidVia: null, paymentRequestedAt: entry.requestedAt ?? null, paidByLedger: false })
          .where(eq(s.invoices.id, rid))
          .returning({ supplier: s.invoices.supplier, payable: s.invoices.payable });
        await forgetPaid("invoice", [rid]);
        if (!row) {
          refresh();
          throw new UserError(dilli(kararHata, (m) => m.faturaSilinmis));
        }
        await logActivity(me, "Fatura ödenmedi işaretlendi", `${row.supplier} ${tl(row.payable, 2)} · son ödenenlerden geri alındı`);
        break;
      }
      case "reminder": {
        const [cur] = await db.select().from(s.reminders).where(eq(s.reminders.id, rid)).limit(1);
        if (!cur) {
          await forgetPaid("reminder", [rid]);
          refresh();
          throw new UserError(dilli(kararHata, (m) => m.hatirlaticiSilinmis));
        }
        // Ödendi ve Geri al'ın kapısı burada da: yabancı para birimli şubenin kaydına Türk lirası tutarı geri yazılmaz
        await reminderPara(cur.branchId);
        const prev = entry.prev;
        if (!prev || !reminderUnchanged(entry, cur)) {
          refresh();
          throw new UserError(dilli(kararHata, (m) => m.hatirlaticiOdendiktenSonra));
        }
        // Ödendi'de silinen KDV tutarı geri yazılır; ödendikten sonra yeni yazılmış tutar ezilmez
        const amount = prev.amount === null || (typeof prev.amount === "number" && Number.isFinite(prev.amount) && prev.amount >= 0) ? prev.amount : undefined;
        // Yalnız okunan hâl hâlâ duruyorsa yazılır (okuma ile yazma arasında başka sekmeden ödenmiş / ertelenmiş olabilir)
        const [done] = await db.transaction(async (tx) => {
          // Geri gelen tutar şubenin para kaydı olur: şube satırı kilitli (K-05); kaydın şubesi yukarıdaki kapıdan geçti
          if (amount != null && cur.amount === null) await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, cur.branchId);
          return tx
            .update(s.reminders)
            .set({
              dueDate: prev.dueDate,
              anchorDate: prev.anchorDate,
              active: prev.active,
              lastDoneAt: prev.lastDoneAt ? new Date(prev.lastDoneAt) : null,
              ...(amount !== undefined && cur.amount === null ? { amount } : {}),
            })
            .where(and(eq(s.reminders.id, rid), eq(s.reminders.dueDate, cur.dueDate), eq(s.reminders.anchorDate, cur.anchorDate), eq(s.reminders.active, cur.active)))
            .returning({ id: s.reminders.id });
        });
        if (!done) {
          refresh();
          throw new UserError(dilli(kararHata, (m) => m.hatirlaticiBuArada));
        }
        await forgetPaid("reminder", [rid]);
        await logActivity(me, "Hatırlatıcı geri alındı", `${cur.title} · ${dateTR(prev.dueDate)} · son ödenenlerden`);
        break;
      }
      case "cari": {
        // "Ödemeye çevir"le açılan ödeme: çevirme geri alınır (ödeme silinir, Kasa satırı eski türüne ve gider kaydı
        // yerine döner); sonradan düzenlendiyse yapılmaz
        if (entry.conversion) {
          const snap = entry.conversion as ConvertSnapshot;
          let u: Awaited<ReturnType<typeof undoConversion>>;
          try {
            u = await db.transaction((tx) => undoConversion(tx, snap, months));
          } catch (e) {
            // Gider kaydı geçmiş aya dönecek: ay adıyla sorulur, hiçbir şey yazılmadı (K18)
            if (e instanceof NeedsPastConfirm) return { needs: "past", effects: e.effects };
            throw e;
          }
          await forgetPaid("cari", [rid]);
          await logActivity(
            me,
            "Ödemeye çevirme geri alındı",
            [dateTR(u.line.date).slice(0, 5), u.card.name, tl(u.line.amount, 2), u.expenseRestored ? "gider kaydı yeniden yazıldı" : "", "son ödenenlerden geri alındı"].filter(Boolean).join(" · ") +
              pastMonthLogSuffix(u.effects),
          );
          break;
        }
        // Ödeme silinir (dağıtımları kalkar, defterin kapattığı faturalar yeniden açılır); kaydedildikten sonra
        // düzenlendiyse silinmez. Kilit sırası kart, sonra kayıt (K24)
        const r = await db.transaction((tx) => deleteRecentPayment(tx, rid, entry));
        await forgetPaid("cari", [rid]);
        if (!r) {
          refresh();
          throw new UserError(dilli(kararHata, (m) => m.odemeSilinmis));
        }
        const e = r.snapshot.entry;
        const after = [r.reopened ? `${r.reopened} fatura ödenmemişe döndü` : "", r.kept ? `${r.kept} fatura başka biçimde ödendi işaretli, bırakıldı` : ""].filter(Boolean).join("; ");
        await logActivity(
          me,
          "Cari ödeme silindi",
          [r.card.name, dateTR(e.date), tl(e.amount, 2), METHOD_LABEL[(e.method ?? "diger") as CariMethod], after, "son ödenenlerden geri alındı"].filter(Boolean).join(" · "),
        );
        break;
      }
      default:
        unreachable(k);
    }
    refresh();
    return { needs: null };
  });
}

const zPostpone = z.enum(["week", "month"]);

/**
 * Ertele (+1 hafta / +1 ay). Tek seferlik hatırlatıcının tarihi kayar. Tekrar edende seri bozulmasın diye bu dönem
 * ertelenen tarihte tek seferlik bir hatırlatıcıya taşınır, seri sıradaki döneme geçer (Kira 1 Kas → 8 Kas tek
 * sefer; aylık kira 1 Ara'dan devam eder). `gorulen`: asistanın kartı gördüğü kaydı verir (ekran vermez).
 */
export async function postponeReminder(id: number, by: "week" | "month", gorulen?: Gorulen) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const step = zPostpone.parse(by);
    const gordu = gorulenParcasi.parse(gorulen);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.reminders, [rid], me);
    const [r] = await db.select().from(s.reminders).where(eq(s.reminders.id, rid)).limit(1);
    if (!r) throw new UserError(dilli(odemelerHata, (m) => m.hatirlaticiYok));
    if (!r.active) throw new UserError(dilli(kararHata, (m) => m.kapaliErtelenmez));
    // Gecikmiş dönem bugünden ertelenir; tekrar edenin yeni tarihi sıradaki dönemin üstüne binemez
    const repeat = r.repeat as ReminderRepeat;
    const { target, next, conflict } = postponePlan({ dueDate: r.dueDate, repeat, anchorDate: r.anchorDate }, step, todayTR());
    if (conflict && next) {
      throw new UserError(dilli(kararHata, (m) => m.siradakiDoneme(dateTR(next), step)));
    }
    const prev = snapshot(r);
    const createdId = await db.transaction(async (tx) => {
      if (gordu) await gorulenKilidi(tx, rid, gordu);
      if (!next) {
        // Tek seferlik de asıl gününü notunda taşır (nakit planı ertelenen vergi hatırlatıcısının ayını ondan bulur)
        await tx.update(s.reminders).set({ dueDate: target, anchorDate: target, note: postponeNote(r.note, r.dueDate) }).where(eq(s.reminders.id, rid));
        return null;
      }
      const [c] = await tx
        .insert(s.reminders)
        .values({
          title: r.title,
          kind: r.kind,
          amount: r.amount,
          dueDate: target,
          anchorDate: target,
          repeat: "none",
          remindDaysBefore: r.remindDaysBefore,
          note: postponeNote(postponedFrom(r.note) ? null : r.note, r.dueDate),
          // Kopya serinin şubesinde kalır: Marina'nın kirası ertelenince Tuzla'nın Ödemeler'ine "işletme geneli"
          // olarak düşmesin (docs/SUBE.md › Ödemeler; denetim 21 Kasım #17)
          branchId: r.branchId,
          // Kopya serinin muhtasar rolünü taşır: nakit planı ve vergi takvimi ertelenen dönemi de aynı tanır
          muhtasarRolu: r.muhtasarRolu,
        })
        .returning({ id: s.reminders.id });
      // KDV, KDV-2, muhtasar ve geçici vergi tutarı ertelenen döneme aittir: kopyada kalır, seriden silinir (geri al
      // geri yazar; taxAmountTravels)
      await tx
        .update(s.reminders)
        .set({ dueDate: next, ...(taxAmountTravels(r) ? { amount: null } : {}) })
        .where(eq(s.reminders.id, rid));
      return c.id;
    });
    await logActivity(me, "Hatırlatıcı ertelendi", `${r.title} · ${dateTR(r.dueDate)} → ${dateTR(target)}${next ? ` · seri ${dateTR(next)} tarihinden sürer` : ""}`);
    refresh();
    return { dueDate: target, next, createdId, prev };
  });
}

/** Fatura hâlâ kartın gördüğü gibi mi: ödenmemiş ve vadesi o; koşul yazımın kendisinde, denetimle yazım arası boşluk kalmaz */
const gorulenFatura = (gordu: z.output<typeof zGorulenVade>) => gordu && and(eq(s.invoices.unpaid, true), gordu.dueDate === null ? isNull(s.invoices.dueDate) : eq(s.invoices.dueDate, gordu.dueDate));

/**
 * Ödenmemiş faturanın vadesini ertele; vadesizse tahmini vadeden (fatura tarihi + tedarikçinin kartındaki ya da
 * ayardaki vade günü; kart Tedarikçiler'deki gibi adla ve vergi noyla bulunur) ileri alınır. `gorulen`: yalnız asistanın
 * kartından (zGorulenVade)
 */
export async function postponeInvoice(id: number, by: "week" | "month", gorulen?: GorulenVade) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const iid = zId.parse(id);
    const step = zPostpone.parse(by);
    const gordu = zGorulenVade.parse(gorulen);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.invoices, [iid], me);
    const [inv] = await db
      .select({ id: s.invoices.id, supplier: s.invoices.supplier, supplierTaxNumber: s.invoices.supplierTaxNumber, date: s.invoices.date, dueDate: s.invoices.dueDate, unpaid: s.invoices.unpaid })
      .from(s.invoices)
      .where(eq(s.invoices.id, iid))
      .limit(1);
    if (!inv) throw new UserError(dilli(kararHata, (m) => m.faturaYok));
    if (!inv.unpaid) throw new UserError(dilli(kararHata, (m) => m.faturaOdenmisGorunuyor));
    const [settings, termDays] = await Promise.all([loadNotifySettings(), loadTermDays()]);
    const current = inv.dueDate ?? addDays(inv.date, termDays(inv.supplier, inv.supplierTaxNumber) ?? settings.invoiceTermDays);
    // Gecikmiş vade bugünden ertelenir (eski vadeden sayılsa yine geçmişte kalırdı)
    const target = postponeDate(current, step, todayTR());
    const yazilan = await db.update(s.invoices).set({ dueDate: target }).where(and(eq(s.invoices.id, iid), gorulenFatura(gordu))).returning({ id: s.invoices.id });
    if (gordu && !yazilan.length) throw new UserError(dilli(kararHata, (m) => m.vadeDegisti));
    await logActivity(me, "Fatura vadesi ertelendi", `${inv.supplier} · ${dateTR(current)} → ${dateTR(target)}`);
    refresh();
    return { dueDate: target, prev: inv.dueDate };
  });
}

/** Ödenmemiş faturanın vadesi (Faturalar ve hatırlatıcılar ekranından). `gorulen`: yalnız asistanın kartından (zGorulenVade) */
export async function setInvoiceDueDate(id: number, dueDate: string | null, gorulen?: GorulenVade) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const parsed = dueDate === null ? null : zDate.parse(dueDate);
    const gordu = zGorulenVade.parse(gorulen);
    await kapsamKayitlariKapisi(getDb(), s.invoices, [zId.parse(id)], me);
    const [d] = await getDb().update(s.invoices).set({ dueDate: parsed }).where(and(eq(s.invoices.id, zId.parse(id)), gorulenFatura(gordu))).returning();
    if (gordu && !d) throw new UserError(dilli(kararHata, (m) => m.vadeDegisti));
    if (d) await logActivity(me, "Fatura vadesi", `${d.supplier} · ${parsed ? dateTR(parsed) : "vade kaldırıldı"}`);
    refresh();
    return null;
  });
}

/**
 * Sabit giderden hatırlatıcı (kira, aidat, internet …): ilk ödeme tarihi verilir, gider döneminde tekrar eder. `tek`: aynı
 * ödemenin açık hatırlatıcısı varsa açılmaz (asistanın kartı; ekranın "yine ekle"si bilerek ikincisini açar, vermez)
 */
export async function addFixedExpenseReminder(fixedExpenseId: number, firstDate: string, tek = false) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const dueDate = zDate.parse(firstDate);
    const yalnizBir = z.boolean().parse(tek);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.fixedExpenses, [zId.parse(fixedExpenseId)], me);
    const [f] = await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, zId.parse(fixedExpenseId))).limit(1);
    if (!f) throw new UserError(dilli(odemelerHata, (m) => m.sabitGiderYok));
    // Ödemeler Türk lirasıyla çalışır (para birimine bağlı, işletme geneli ekran): yabancı para birimli şubenin kalemi
    // (P10b'den beri Sabit giderler'de yazılır) hatırlatıcı olmaz. Arayüz o kalemi aday göstermez; bu, elle kurulmuş isteğe
    if (f.branchId) await paraAcikOlmali("/panel/hatirlaticilar", f.branchId);
    // Biten gider: hatırlatıcı bitişten sonra başlamaz (yoksa nakit planı bitmiş gideri her ay öderdi; E-62)
    if (f.endMonth && dueDate.slice(0, 7) > f.endMonth) {
      throw new UserError(ikiDilde((d) => odemelerHata(d).giderBitiyor(f.name, ortakBicim(d).monthLabel(f.endMonth!))));
    }
    const versions = await db
      .select({ fromMonth: s.fixedExpenseVersions.fromMonth, period: s.fixedExpenseVersions.period, amount: s.fixedExpenseVersions.amount })
      .from(s.fixedExpenseVersions)
      .where(eq(s.fixedExpenseVersions.fixedExpenseId, f.id));
    // İlk ödeme ayındaki sürüm, KDV dahil (nakit planı hatırlatıcının tutarını olduğu gibi öder); sonraki bir aydan
    // değişiklik girilmişse tutarsız (plan her ayın sürümünü taşır)
    // Stopajlı kalemde stopaj düşülür: bankadan çıkan net (stopajı muhasebeci muhtasarla öder); yurt dışı hizmette KDV
    // yok
    const at = fixedReminderAt(paidFixedRatesOf(f, Number(dueDate.slice(0, 4))), versions, dueDate.slice(0, 7));
    if (at.period === "gunluk") throw new UserError(dilli(odemelerHata, (m) => m.gunlukGider));
    const repeat = at.period === "yillik" ? "yearly" : at.period === "haftalik" ? "weekly" : "monthly";
    const kind = f.section === "kira" ? "kira" : f.section === "personel" ? "maas" : "odeme";
    const id = await db.transaction(async (tx) => {
      if (yalnizBir) {
        // İki kart aynı anda onaylanırsa ikincisi birincinin açtığını görsün: aynı adın yazımı sırayla
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hatirlatici:${foldName(f.name)}`}))`);
        const acik = await tx.select({ ad: s.reminders.title, dueDate: s.reminders.dueDate, branchId: s.reminders.branchId }).from(s.reminders).where(eq(s.reminders.active, true)).orderBy(asc(s.reminders.id));
        const onceki = acik.find((r) => ayniOdeme(r, { ad: f.name, branchId: f.branchId }));
        if (onceki) throw new UserError(ikiDilde((d) => odemelerHata(d).acikHatirlaticiVar(f.name, ortakBicim(d).tarih(onceki.dueDate))));
      }
      const [r] = await tx
        .insert(s.reminders)
        .values({
          title: f.name,
          kind,
          amount: at.amount,
          dueDate,
          anchorDate: dueDate,
          repeat,
          remindDaysBefore: 3,
          note: FIXED_REMINDER_NOTE,
          // Kalemin şubesi (boş: işletme geneli): Marina'nın kirası Marina'nın ödemesi
          branchId: f.branchId,
        })
        .returning({ id: s.reminders.id });
      return r.id;
    });
    await logActivity(me, "Hatırlatıcı eklendi", `${f.name} · ${dateTR(dueDate)}${at.amount ? ` · ${tl(at.amount)}` : ""}`);
    refresh();
    return { id, dueDate, amount: at.amount, changesFrom: at.changesFrom, endMonth: f.endMonth };
  });
}

// ---------------------------------------------------------------- Bildirim adresleri ve ayarlar
const emailSchema = z.string().trim().toLowerCase().email(zMetin(odemelerHata, (m) => m.ePostaGirin));

/**
 * Adresin hesabı bu şubelerin e-postasını almıyorsa (personel, müdür, pasif; şubelerle sınırlı yöneticinin şubeleri değilse)
 * UserError (dışa açılmaz: "use server" dosyasının her dışa verdiği bir uçtur). Yazan şubelerle sınırlı yöneticiyse ve hesap onun
 * göremediği bir hesapsa metin hesabın kim olduğunu söylemez
 */
async function refuseBlocked(email: string, branchIds: readonly string[]) {
  // yönetici-kapsamı: tam-kutuk e-postanın grubu bütün kasalardan kurulur; ad gösterilmez
  const hedef = adresHedefi(branchIds, await listBranchesTam());
  const reason = (await blockedAccounts(getDb(), [email], hedef)).get(emailKey(email));
  if (reason) throw new UserError(ikiDilde((d) => (kapsamliKisiOf() ? adresReddi(email, d) : recipientRefusal("digest", { email, reason }, d))));
}

/**
 * Kimliğiyle açılan bildirim adresi, yazmadan önce. Şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız bütün şubeleri onun olan
 * adresi görür ve yazar: şubesi yazılmamış adres bütün şubelerindir (genelYazimKapisi), başka şubeye bağlı adres onun değil
 */
async function adresKapisi(id: number, me: CurrentUser): Promise<{ id: number; email: string; branchIds: string[] } | null> {
  const [r] = await getDb()
    .select({ id: s.notificationRecipients.id, email: s.notificationRecipients.email, branchIds: s.notificationRecipients.branchIds })
    .from(s.notificationRecipients)
    .where(eq(s.notificationRecipients.id, id))
    .limit(1);
  if (!r) return null;
  if (!r.branchIds.length) genelYazimKapisi(me);
  for (const b of r.branchIds) kapsamKaydiKapisi(b, me);
  return r;
}

/**
 * Yeni adresin şubeleri: bütün şubeleri gören yönetici eklerse boş (bütün şubeler, bugünkü gibi), adres şubelerle sınırlı bir
 * yöneticininse onun kasaları (firmaya giden e-posta ona hiç gitmez). Şubelerle sınırlı yönetici eklerse kendi kasaları
 */
async function yeniAdresSubeleri(email: string, me: CurrentUser): Promise<string[]> {
  const kisi = kapsamliKisiOf(me) ?? (await sinirliAdresler(getDb(), [email])).get(emailKey(email));
  if (!kisi) return [];
  // yönetici-kapsamı: tam-kutuk yalnız adresin kasaları seçilir; ad gösterilmez
  const ids = tillBranches(await listBranchesTam()).filter((b) => kisi.subeKapsami!.includes(b.id)).map((b) => b.id);
  if (!ids.length) throw new UserError(dilli(odemelerHata, (m) => m.acikSubeYok(email)));
  return ids;
}

/**
 * Adresi yazan, işletme geneli onun olmayan sınırlı yönetici mi (docs/BILDIRIMLER.md › Şubelerle sınırlı yöneticinin adresi): adres
 * hesapsız olsa da yalnız şubelerinin e-postasını alır, işletme geneli bölümler ve sistem uyarıları gitmez
 */
const yalnizSubeYazari = (me: CurrentUser) => kapsamliMi(me) && !me.anaIsletme;

export async function addRecipient(email: string, name: string | null) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const e = emailSchema.parse(email);
    const n = zOptText(80).parse(name);
    const db = getDb();
    const [dup] = await db.select({ id: s.notificationRecipients.id, branchIds: s.notificationRecipients.branchIds }).from(s.notificationRecipients).where(eq(s.notificationRecipients.email, e)).limit(1);
    if (dup) {
      const gorur = dup.branchIds.length > 0 ? dup.branchIds.every((b) => yoneticiSubeyiGorur(me, b)) : !kapsamliMi(me);
      throw new UserError(ikiDilde((d) => (gorur ? odemelerHata(d).zatenListede(e) : adresReddi(e, d))));
    }
    const branchIds = await yeniAdresSubeleri(e, me);
    // Sabah e-postasında ödemeler, fatura tutarları ve maliyet var: personel hesabının adresi alıcı olamaz, pasif hesaba
    // gitmez (E-53; kasa alıcılarıyla aynı kural). Gönderim de aynı kuralla süzer
    await refuseBlocked(e, branchIds);
    await db.insert(s.notificationRecipients).values({ email: e, name: n, branchIds, branchOnly: yalnizSubeYazari(me) });
    await logActivity(me, "Bildirim adresi eklendi", e);
    refresh();
    return null;
  });
}

export async function setRecipientActive(id: number, active: boolean) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const on = z.boolean().parse(active);
    const db = getDb();
    const r = await adresKapisi(rid, me);
    if (on) {
      // Yeniden açılan adres de: personel ya da pasif hesabınsa açılmaz (gönderimde zaten düşerdi)
      if (r) await refuseBlocked(r.email, r.branchIds);
    }
    await db.update(s.notificationRecipients).set({ active: on, ...(on && yalnizSubeYazari(me) ? { branchOnly: true } : {}) }).where(eq(s.notificationRecipients.id, rid));
    refresh();
    return null;
  });
}

/**
 * Bildirim adresinin şubeleri (şube kapsamı C P1-11; docs/BILDIRIMLER.md › Sabah e-postası): boş = bütün şubeler. Şubeler
 * kasası olan etkin şubeler olmalı. Bütün kasalar seçildiyse ve yabancı para birimli kasa yoksa boş yazılır (bütün şubeler, tek
 * e-posta); yabancı kasa varken liste olduğu gibi kalır (K19): "Türk lirası şubelerinin hepsi", yabancı kasanın kaydını da
 * taşıyan firmaya giden e-posta değildir. Başka para birimli şube seçildiyse de liste olduğu gibi (o şubenin ayrı e-postası).
 * Şubelerle sınırlı yönetici yalnız kendi şubelerini yazar, listeyi boşaltamaz
 */
export async function setRecipientBranches(id: number, branchIds: string[]) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    const wanted = [...new Set(z.array(z.string().max(BRANCH_ID_MAX)).max(20).parse(branchIds))];
    const onceki = await adresKapisi(rid, me);
    if (!onceki) throw new UserError(dilli(odemelerHata, (m) => m.adresYok));
    if (!wanted.length) genelYazimKapisi(me);
    for (const b of wanted) kapsamYazimKapisi(b, me);
    const tills = tillBranches(await listBranches());
    const unknown = wanted.find((b) => !tills.some((t) => t.id === b));
    if (unknown) throw new UserError(dilli(odemelerHata, (m) => m.subeKapali));
    const hepsi = !kapsamliMi(me) && !yabanciKasalar(tills).length && tills.every((t) => wanted.includes(t.id));
    const ids = hepsi ? [] : tills.filter((t) => wanted.includes(t.id)).map((t) => t.id);
    // Şubelerle sınırlı yöneticinin adresi yalnız onun şubelerine bağlanır (firmaya giden e-posta ona hiç gitmez)
    if ((await sinirliAdresler(getDb(), [onceki.email])).size) await refuseBlocked(onceki.email, ids);
    const [r] = await getDb().update(s.notificationRecipients).set({ branchIds: ids, branchOnly: yalnizSubeYazari(me) }).where(eq(s.notificationRecipients.id, rid)).returning({ email: s.notificationRecipients.email });
    if (!r) throw new UserError(dilli(odemelerHata, (m) => m.adresYok));
    const names = ids.map((b) => tills.find((t) => t.id === b)?.name ?? b);
    await logActivity(me, "Bildirim adresinin şubesi", `${r.email} · ${names.length ? names.join(", ") : "Bütün şubeler"}`);
    refresh();
    return null;
  });
}

export async function deleteRecipient(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const rid = zId.parse(id);
    await adresKapisi(rid, me);
    const [d] = await getDb().delete(s.notificationRecipients).where(eq(s.notificationRecipients.id, rid)).returning();
    if (d) await logActivity(me, "Bildirim adresi silindi", d.email);
    refresh();
    return null;
  });
}

const notifySchema = z.object({
  emailEnabled: z.boolean(),
  from: z
    .string()
    .trim()
    .max(160)
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^(?:[^<>]+<\s*)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+\s*>?$/.test(v), zMetin(odemelerHata, (m) => m.gonderenBicimi)),
  invoiceDaysBefore: z.number().int(zMetin(odemelerHata, (m) => m.tamGun)).min(0, zMetin(odemelerHata, (m) => m.gunEksi)).max(30, zMetin(odemelerHata, (m) => m.enFazla30)),
  invoiceTermDays: z.number().int(zMetin(odemelerHata, (m) => m.tamGun)).min(0, zMetin(odemelerHata, (m) => m.gunEksi)).max(120, zMetin(odemelerHata, (m) => m.vade120)),
});

export async function saveNotificationSettings(input: z.input<typeof notifySchema>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const value: NotifySettings = notifySchema.parse(input);
    await saveNotifySettings(value);
    await logActivity(me, "Bildirim ayarları", value.emailEnabled ? `açık · ${value.from ?? "varsayılan gönderen"}` : "kapalı");
    refresh();
    return null;
  });
}

export async function sendTestNotification() {
  return attempt(async () => {
    await requireAdmin();
    const r = await sendTestEmail();
    if (!r.ok) throw new UserError(ikiDilde((d) => epostaNedeni(r.error, d)));
    return { recipients: r.recipients, skipped: r.skipped && cozHata(r.skipped, await istekDili()) };
  });
}

/**
 * E-posta önizlemesi: bugün gidecek sabah e-postasının HTML'i (gönderilmez, günlüğe yazılmaz). Gerçek gönderim gibi
 * Paraşüt bölümü (yeni faturalar, kontrol bekleyenler, eşitleme hatası), yeni zamlar, ek kutular (yükleyicileri
 * önizlemede yazmaz) ve (canlıda) günlük işlerin sorunları da girer; ödeme, yeni fatura, zam, sistem uyarısı ya da
 * haber olan ek kutu yoksa örnek bir ödeme satırıyla gösterilir. Soldan bir şube seçiliyken (birden çok kasa açık)
 * o şubeye bağlı alıcıların e-postası (şube ayrımı parça 6; sabah işinin şube grubu: şubenin ve işletme genelinin
 * ödemeleri, şubenin kutuları ve kasadan faturalı alımları); "Tümü"de firmaya giden e-posta.
 */
export async function previewDigest() {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
    // Kayıt "para"ya dönerse önizleme kapalı (çıktının kapısı; PN09'dan beri sabah özeti "hazir")
    const kapali = yabanciKapsamKapali("eposta:sabah-ozeti", scope, branches);
    if (kapali) throw new UserError(kapali);
    // Başka para birimli şube seçiliyken o şubenin ayrı e-postası (PN09; gönderimle aynı kural: foreignDigestContent).
    // Kasası olmayan yabancı şubenin özeti yok: Türk lirası e-postası onun kapsamında gösterilmez
    const secili = branches.find((b) => b.id === scope);
    if (secili && !anaParaSubesi(secili)) {
      const kasa = yabanciKasalar(branches).find((b) => b.id === scope);
      if (!kasa) throw new UserError(dilli(odemelerHata, (m) => m.sabahOzetiYok(secili.name)));
      // şube-ayrımı: eposta.firma
      return withBranchScope(ALL_BRANCHES, () => foreignDigestPreview(kasa));
    }
    // Gruplar gönderimle aynı kuralla: ana para birimindeki kasalar (P6; runReminderDigest). Kural bütün kasalara bakar
    // yönetici-kapsamı: tam-kutuk yalnız kasa sayısı ve kimliği; ad ekrana seçili şubenin
    const tam = kapsamliMi(me) ? await listBranchesTam() : branches;
    const tills = toplamaSubeleri(tam);
    const group = digestPreviewGroup(scope, tills);
    if (kapsamliMi(me)) {
      // Şubelerle sınırlı yönetici (K19; docs/BILDIRIMLER.md): firmaya giden e-postanın önizlemesi hiç yok. "Tümü"de, işletme
      // geneli onunsa "Türk lirası şubeleri" grubununki; tek şubede o şubeninki. İşletme geneli onun değilse o bölümler
      // olmadan, "Tümü"de Türk lirası kasalarının hepsiyle (digestGroups `yalnizSube`)
      const onun = group ? [group] : tills.filter((t) => yoneticiSubeyiGorur(me, t.id));
      if (!me.anaIsletme && !onun.length) throw new UserError(KAPSAM_METINLERI.tr.API);
      const grup: OnizlemeGrubu =
        !group && me.anaIsletme ? { branchIds: [], ana: true, name: ANA_GRUP_ADI } : { branchIds: onun.map((t) => t.id), name: onun.map((t) => t.name).join(", "), ...(me.anaIsletme ? {} : { yalnizSube: true }) };
      // şube-ayrımı: eposta.firma
      return withBranchScope(ALL_BRANCHES, () => digestPreview(grup, true, tam));
    }
    // Firmaya giden alıcı grubu yoksa şubesiz kalemler şube gruplarına gider (gönderimle aynı kural: runReminderDigest)
    const hasFirmGroup = hasFirmDigestGroup(await sabahGruplari(getDb(), await activeDigestRecipients(), tills, yabanciKasalar(branches).length > 0));
    // Gerçek gönderim gibi "Tümü"yle okur, şubenin grubu gönderimin kuralıyla süzülür (runReminderDigest): önceden Marina
    // seçiliyken önizlemenin zam tutarı ve ek kutuları Marina'nın görünümünden hesaplanıyordu (denetim 21 Kasım #18)
    // şube-ayrımı: eposta.firma
    return withBranchScope(ALL_BRANCHES, () => digestPreview(group ? { branchIds: [group.id], name: group.name } : null, hasFirmGroup, branches));
  });
}

/** Önizlenen alıcı grubu: şubeye bağlı ya da `ana` grup (digestGroups); null firmaya giden e-posta */
type OnizlemeGrubu = Pick<DigestGroup, "branchIds" | "ana" | "yalnizSube"> & { name: string };

async function digestPreview(group: OnizlemeGrubu | null, hasFirmGroup: boolean, branches: Awaited<ReturnType<typeof listBranches>>) {
  // Önizleme bakan kişinin alacağı dilde (docs/BILDIRIMLER.md › Alıcının dili)
  const dil = await onizlemeDili();
  // şube-ayrımı: eposta.firma
  const { today, items, reminders, invoiceBranches } = await loadUpcoming(undefined, { dil });
  // Şubenin grubu: şubenin ve işletme genelinin kalemleri (hatırlatıcının ve faturanın şubesi; digestItemInGroup)
  const reminderBranch = new Map(reminders.map((r) => [r.id, r.branchId ?? null]));
  const branchOf = (item: UpcomingItem) => digestItemBranch(item, (id) => reminderBranch.get(id) ?? null, (id) => invoiceBranches.get(id));
  const subeler = group?.branchIds ?? [];
  const inGroup = (item: UpcomingItem) => digestItemInGroup(branchOf(item), subeler, hasFirmGroup);
  // İşletme geneli bölümler (zam, günlük işler) işletme geneli onun olmayan sınırlı yöneticinin e-postasında yok
  const isletmeGeneli = !group?.yalnizSube;
  // Şubesi yabancı para birimli kasa olan kalem Türk lirası e-postasına girmez (gönderimle aynı: runReminderDigest trFresh;
  // PN09). Firmaya giden e-postanın önizlemesi onu satır olarak göstermez, hiçbir e-postaya girmediğini söyler (PN09-eksik).
  // Yabancı kasa yokken liste bugünkü gibi
  const foreignTills = yabanciKasalar(branches);
  const foreignIds = new Set(foreignTills.map((b) => b.id));
  const allDue = dueNotifications(items);
  const due = allDue.filter((d) => inGroup(d.item) && !foreignIds.has(branchOf(d.item) ?? ""));
  const epostasiz = group ? null : await epostasizPreviewNote(allDue, foreignTills, (d) => branchOf(d.item));
  // Yükleyiciler yalnız okur; failedRunKey gönderimden sonra günlüğe yazmak içindir, burada kullanılmaz
  const [sent, { invoices }, prices, system, extras] = await Promise.all([
    due.length
      ? getDb()
          .select({ key: s.notificationLog.key })
          .from(s.notificationLog)
          .where(inArray(s.notificationLog.key, due.map((d) => d.key)))
      : [],
    // Şubenin grubunun fatura bölümü: şubenin ve işletme genelinin faturaları, onay bekleyen fiyatları ve kasadan alımları
    // Kasadan faturalı alımlar ana para birimindeki kasalarınki (P6; gönderimle aynı)
    loadDigestInvoices().then((r) => ({ invoices: groupDigestInvoices(digestInvoicesInMainCurrency(r, branches), subeler, hasFirmGroup, group?.yalnizSube, dil) })),
    isletmeGeneli ? loadDigestPrices().catch(() => null) : null,
    isletmeGeneli && isProductionRuntime() ? loadEmailProblems("digest", { dil }).catch(() => []) : [],
    // Grubun ek kutuları gönderimle aynı (runReminderDigest); firmaya giden e-postada kapsamsız
    (group && digestGroupExtras(today, group, toplamaSubeleri(branches), dil)) ?? loadDigestExtras(today, { preview: true, dil }),
  ]);
  const invoiceNews = invoiceNewsOf(invoices);
  const example: UpcomingItem = {
    ref: "preview:0",
    source: "reminder",
    sourceId: 0,
    kind: "kira",
    title: ozetEpostaMetin(dil).deneme.ornek,
    detail: ozetEpostaMetin(dil).deneme.ornekAyrinti,
    amount: 25000,
    dueDate: today,
    daysLeft: 0,
    status: "today",
    remindDaysBefore: 3,
    repeat: "monthly",
  };
  // Gerçek gönderim de yalnız bunlardan biri varsa gider; hiçbiri yoksa örnek satırla gösterilir
  const sample = !due.length && !invoiceNews && !prices && !system.length && !extras.news;
  const rows = sample ? [{ item: example, stage: "due" as const }] : due;
  const { subject, html } = renderDigest(
    rows,
    today,
    invoiceNews || invoices.reviewCount || invoices.priceHolds ? invoices : null,
    prices,
    system.length ? { items: system } : null,
    extras.extras,
    group && !group.ana ? group.name : null,
    group ? digestGrupNotu({ ...group, branch: group.name }, dil) : undefined,
    // Gönderimle aynı marka: yalnız mağazayı kapsayan önizlemede L'Affogato yok
    kapsaminMarkasi(branches, subeler),
    dil,
  );
  return {
    subject,
    html,
    /** Önizlenen alıcı grubu: şubeye bağlı alıcılar (şubenin adı) ya da firmaya giden e-posta (null) */
    group: group?.name ?? null,
    count: due.length,
    alreadySent: sent.length,
    invoices: invoices.items.length,
    prices: prices?.changes.length ?? 0,
    syncError: Boolean(invoices.syncError),
    system: system.length,
    holds: invoices.priceHolds?.fresh ?? 0,
    boxes: extras.parts,
    sample,
    ...(epostasiz ? { epostasiz } : {}),
  };
}

/**
 * Önizlemenin "hiçbir e-postaya girmiyor" notu (PN09-eksik; gönderimle aynı kural: epostasizKalemler): daha önce
 * gönderilmemiş, şubesi Ödemeler'i kapalı yabancı kasa olan kalemler. Yabancı kasa yokken sorgu yok, null
 */
async function epostasizPreviewNote<T extends { key: string }>(due: readonly T[], foreignTills: readonly BranchRow[], branchOf: (d: T) => string | null): Promise<string | null> {
  const ids = new Set(foreignTills.map((b) => b.id));
  const adaylar = ids.size ? due.filter((d) => ids.has(branchOf(d) ?? "")) : [];
  if (!adaylar.length) return null;
  const sent = new Set(
    (
      await getDb()
        .select({ key: s.notificationLog.key })
        .from(s.notificationLog)
        .where(
          inArray(
            s.notificationLog.key,
            adaylar.map((d) => d.key),
          ),
        )
    ).map((r) => r.key),
  );
  return epostasizNotu(epostasizKalemler(adaylar.filter((d) => !sent.has(d.key)), foreignTills, branchOf), await istekDili());
}

/** Yabancı şubenin önizlemesinde haber yokken örnek kutu (ödeme satırı yerine: Ödemeler o şubede kapalı) */
const foreignPreviewBox = (dil: Dil): DigestBox => ({
  title: ozetEpostaMetin(dil).deneme.ornekKutu,
  lines: [{ text: ozetEpostaMetin(dil).deneme.ornekKutuMetni }],
  href: "/panel/kontrol/gecmis",
  link: ozetEpostaMetin(dil).deneme.ornekKutuAc,
  subjectPart: null,
  headline: null,
});

/** Önizlemenin dili: bakan kişiye e-posta hangi dilde gidecekse */
const onizlemeDili = async (): Promise<Dil> => iletiDiliOf((await requireAdmin("sube")).id);

/**
 * Yabancı para birimli şubenin sabah özetinin önizlemesi (PN09): gönderimin kuralıyla (foreignDigestContent), şubenin
 * parasıyla; fatura, zam ve günlük işler o şubenin özetinde yok. Haber yoksa örnek kutuyla gösterilir
 */
async function foreignDigestPreview(sube: BranchRow) {
  // Önizleme bakan kişinin alacağı dilde (docs/BILDIRIMLER.md › Alıcının dili)
  const dil = await onizlemeDili();
  // şube-ayrımı: eposta.firma
  const { today, items, reminders, invoiceBranches } = await loadUpcoming(undefined, { dil });
  const reminderBranch = new Map(reminders.map((r) => [r.id, r.branchId ?? null]));
  const itemBranch = (item: UpcomingItem) => digestItemBranch(item, (id) => reminderBranch.get(id) ?? null, (id) => invoiceBranches.get(id));
  const due = dueNotifications(items);
  const c = await foreignDigestContent(today, sube, due, itemBranch, dil);
  // Ödemeler bu şubede kapalıyken şubenin eski ödeme kalemi hiçbir e-postaya girmez: önizleme söyler (PN09-eksik)
  const epostasiz = await epostasizPreviewNote(due, [sube], (d) => itemBranch(d.item));
  const sent = c.fresh.length
    ? await getDb()
        .select({ key: s.notificationLog.key })
        .from(s.notificationLog)
        .where(inArray(s.notificationLog.key, c.fresh.map((d) => d.key)))
    : [];
  const sample = !c.news;
  const { subject, html } = renderForeignDigest(sube, today, c.fresh, sample ? { ...c.extras, extras: { kontrol: foreignPreviewBox(dil) } } : c.extras, dil);
  return {
    subject,
    html,
    group: sube.name,
    count: c.fresh.length,
    alreadySent: sent.length,
    invoices: 0,
    prices: 0,
    syncError: false,
    system: 0,
    holds: 0,
    boxes: c.extras.parts,
    sample,
    ...(epostasiz ? { epostasiz } : {}),
  };
}

/** Bugünün hatırlatma e-postasını şimdi gönder (otomatik gönderimi beklemeden) */
export async function runDigestNow() {
  return attempt(async () => {
    await requireAdmin();
    const r = await runReminderDigest("manual");
    if (r.status === "error") throw new UserError(ikiDilde((d) => epostaNedeni(r.error, d)));
    // Bir alıcı grubu düştü: gidenler gitti; yeniden gönderim yalnız düşen gruba yeni iletidir (gidenlere aynı içerik gitmez)
    if (r.status === "sent" && r.partialError) {
      refresh();
      throw new UserError(ikiDilde((d) => odemelerHata(d).baziAdresler(epostaNedeni(r.partialError!, d))));
    }
    refresh();
    return r.status === "skipped" ? { ...r, reason: cozHata(r.reason, await istekDili()) } : r;
  });
}
