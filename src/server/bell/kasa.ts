import "server-only";

import { inArray } from "drizzle-orm";

import { logBellFailed, type BellFailed } from "@/lib/bell-failed";
import { CALENDAR_GROUP, TILL_DEVICE_GROUP, tillDeviceFor, tillDeviceGenitive, turkiyeCihaziOf, type TillDevice } from "@/lib/branch-settings/groups";
import { DEFAULT_BRANCH_ID, selectedChannel, toplamaSubeleri, tumuMu, type BranchScope } from "@/lib/branches";
import {
  branchDayKey,
  businessDate,
  carryChecks,
  carryChecksByBranch,
  carryDiffText,
  CASH_EVENING_HOUR,
  changesText,
  diffKind,
  diffText,
  isCashEvening,
  lateCorrections,
  unreceiptedLabel,
  type CarryCheck,
} from "@/lib/cash-report";
import { closedFollowUp, CLOSED_FOLLOW_UP_TEXT, staffResultBell, staffResultHref } from "@/lib/cash-requests";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { dateTR, paraBicimi, type ParaBicimi } from "@/lib/format";
import { asilposDiffs, asilposDiffText } from "@/lib/asilpos/diffs";
import { ZIL_ONEKI } from "@/lib/asilpos/eski-adlar";
import { ASILPOS_PHOTO_TEXT, photoUnsureText } from "@/lib/asilpos/foto";
import { ASILPOS_NO_COUNT_ADMIN_TEXT, STAFF_NO_COUNT_TEXT } from "@/lib/asilpos/gun-sonu";
import { asilposMovesPending, unreceiptedCashOut } from "@/lib/asilpos/prefill";
import { kasaName } from "@/lib/asilpos/switch";
import { switchDayFor } from "@/lib/pos/tills";
import { addDays, longDateTR, todayTR } from "@/lib/reminders";
import { can } from "@/lib/roles";
import { waitedText } from "@/lib/staff-requests";
import { subeParasi } from "@/lib/para";
import type { PanelNotification } from "@/server/actions/notifications";
import type { CurrentUser } from "@/server/auth/dal";
import { currentBranchScope, currentTillBranch, withBranchScope } from "@/server/branch-scope";
import { resolveForTills } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { cashReportsBetween, cashRevisionsFor, firstCashReportDate, previousCarryOver, previousCarryOverByBranch, reportedDays, type CashReportDTO } from "@/server/data/cash-reports";
import { ilkBeklenenGun } from "@/server/cash/rapor-baslangici";
import { closedInfoRows, closedYesterday, pendingClosedRows } from "@/server/closed-days";
import { cashOutBellRow } from "@/server/data/cash-out-requests";
import { cashOutsBetween } from "@/server/data/cash-outs";
import { asilposNoCountDays, loadKasaAsilposDays } from "@/server/data/asilpos-day";
import { asilposBekoPhotoTexts, asilposIsBeko, asilposPhotoMarks } from "@/server/asilpos/foto";
import { loadBranchSwitchDay } from "@/server/asilpos/branch";
import { loadSwitchDays } from "@/server/pos/tills";
import { getDb, schema as s } from "@/server/db";
import { myCashRequests, pendingCashBellRows, proposedByForReports } from "@/server/data/cash-requests";

/*
 * Zilin kasa satırları (src/server/actions/notifications.ts toplar; docs/BILDIRIMLER.md). Kasa grubunun modülü: gün
 * sonu raporu, kasanın bütünlüğü ve (yönetici) kasa isteklerinin onay satırları, (personel) kasa isteklerinin sonucu
 * burada üretilir (plan docs/planlar/personel-yetki.md §2.3, §2.6, §2.7, §2.9). İki rol dalında da çağrılır; personele
 * maliyet ya da başkasının tutarı gitmez.
 */

/** Zil satırının kasası: şube, adı ve birden çok kasa açık mı (adı başlığa, `?sube=` adrese girer) */
interface TillOf {
  id: string;
  name: string;
  /** Birden çok kasa açık: başlıkta şubenin adı, kasa sayfasının adresinde `&sube=` */
  named: boolean;
}

/**
 * Yöneticinin zilindeki kasalar: "Tümü"de birden çok kasa açıkken her şube ayrı (`many`); değilse tek kasa (`till`:
 * seçili fiziksel şube; tek kasa açıkken "Tümü"de Tuzla, kasa sayfasının formu gibi; online kanalda kasa satırı yok)
 */
interface BellTills {
  of: (branchId: string) => TillOf;
  /** Satırın şubesinin para biçimi (Kenya'nın satırı KES); kütükte olmayan şubede her tutar "—" */
  paraOf: (branchId: string) => ParaBicimi;
  many: { id: string; name: string }[] | null;
  till: string;
}

async function bellTills(): Promise<BellTills> {
  const [scope, branches, till] = await Promise.all([currentBranchScope(), listBranches(), currentTillBranch()]);
  // "Tümü"nün kasaları ana para birimindekiler (P4: yabancı para birimli şubenin kasa satırı Tümü'nün zilinde yok; o şube
  // seçiliyken kendi satırıyla gelir)
  const tills = toplamaSubeleri(branches);
  const named = tills.length > 1;
  return {
    of: (id) => ({ id, name: branches.find((b) => b.id === id)?.name ?? id, named }),
    paraOf: (id) => {
      const b = branches.find((x) => x.id === id);
      return b ? subeParasi(b) : paraBicimi(null);
    },
    many: tumuMu(scope) && named ? tills.map(({ id, name }) => ({ id, name })) : null,
    till,
  };
}

/**
 * Satırın şubesi: kimlikte Tuzla'dan başka şube (Tuzla'nın kimliği bugünkü gibi; okundu işareti korunur), başlıkta birden
 * çok kasa açıkken şubenin adı, kasa sayfasının adresinde `&sube=` (seçici onu seçer, form o kasayı gösterir)
 */
const idPart = (t: TillOf) => (t.id !== DEFAULT_BRANCH_ID ? `-${t.id}` : "");
const titleOf = (title: string, t: TillOf) => (t.named ? `${title} · ${t.name}` : title);
const kasaHref = (date: string, t: TillOf) => `/panel/kasa?gun=${date}${t.named ? `&sube=${encodeURIComponent(t.id)}` : ""}`;

/**
 * Gün sonu kasa raporu: personele akşam (20:00'den sonra) bugünün raporu girilmediyse hatırlatma, AsilPOS gününde gün sonu
 * fotoğrafı ve sayılmayan çekmece (staffCashNotifications; kendi kasasının: kilitli şube, seçili fiziksel şube, "Tümü"de
 * Tuzla; formu o kasaya yazar); yöneticiye dünün raporu girilmediyse, son
 * raporda kasa farkı varsa (eksik kırmızı, fazla turuncu), açılış devirle tutmuyorsa, dünün ya da bugünün raporunda
 * fişsiz çıkış varsa ve rapor ertesi gün kasa alanı değiştirilerek düzeltildiyse. "Tümü"de birden çok kasa açıkken
 * yöneticiye her şubenin kasası ayrı.
 */
async function cashNotifications(user: CurrentUser): Promise<PanelNotification[]> {
  const now = new Date();
  const day = businessDate(now);
  // Online kanal seçiliyken kasa satırı yok (şube ayrımı, 27 Kasım 2026): kanalın kasası yok; önceden Tuzla'nın kasası
  // okunuyordu (Bugün de "Bu kanalın kasası ve stoğu yok" der)
  const [selected, known] = await Promise.all([currentBranchScope(), listBranches()]);
  if (selectedChannel(selected, known)) return [];
  // yönetici-kapsamı: sube kasalar kişinin şubelerinin (listBranches)
  const tills = user.role === "admin" ? await bellTills() : null;
  // Okunan kasa: personelin ve yöneticinin tek kasası (okumalar onun kapsamında); "Tümü"de birden çok kasa açıkken
  // süzülmez (hepsi birlikte, şube şube ayrılır)
  const till = tills ? (tills.many ? null : tills.till) : await currentTillBranch();
  // Kasa raporu kasanın para biriminde açık değilse (Kenya mağazası, KES; /panel/kasa "para" sınıfı) rapor beklenmez:
  // ne yöneticiye "girilmedi" ne personele akşam "bekliyor" (ikisi de kapalı ekrana götürürdü). "Tümü"de birden çok kasa
  // açıkken `till` yok: kasalar zaten ana para birimindekiler (toplamaSubeleri). Tuzla ve Marina (TRY) bugünkü gibi
  const tillRow = till ? known.find((b) => b.id === till) : undefined;
  if (tillRow && !ekranParadaAcik("/panel/kasa", tillRow.currency, tillRow)) return [];
  const inTill = <T>(fn: () => Promise<T>) => (till ? withBranchScope(till, fn) : fn());
  const reports = await inTill(() => cashReportsBetween(addDays(day, -6), day));
  // yönetici-kapsamı: sube personelin dalı
  if (user.role !== "admin") return staffCashNotifications(now, day, reports, till ?? (await currentTillBranch()));
  if (!tills) return [];
  const out: PanelNotification[] = [];
  const yesterday = addDays(day, -1);
  // "Tümü"de birden çok kasa: her şubenin dünü ve son raporu ayrı (bir şubenin raporu ötekinin eksiğini örtmez); şube
  // hiç rapor girmediyse ya da ilk raporu dünden sonraysa dünü beklenmez (Bugün'ün kuralı). Tek kasada bugünkü gibi
  const groups = tills.many
    ? await Promise.all(
        tills.many.map(async (b) => {
          const own = reports.filter((r) => r.branchId === b.id);
          const first = own.some((r) => r.date <= yesterday) ? yesterday : await withBranchScope(b.id, () => firstCashReportDate()).catch(() => null);
          const beklenen = await ilkBeklenenGun(b.id, first);
          return { till: tills.of(b.id), reports: own, expects: beklenen !== null && beklenen <= yesterday };
        }),
      )
    : // Şubenin açılışından (mağazada AsilPOS'a geçişten de) önceki gün beklenmez
      [{ till: tills.of(tills.till), reports, expects: (await ilkBeklenenGun(tills.till, yesterday)) === yesterday }];
  const missing = groups.filter((g) => g.expects && !g.reports.some((r) => r.date === yesterday));
  // Dün onaylı kapalıysa zil yok; personel kapalıydık dediyse (onay bekliyor) gövdesine eklenir (dalga 10 §2.9). Kapalı
  // gün şubenin: her kasanın eksiği kendi şubesinin işaretine ve bildirimine bakar (Tuzla kapalıyken Marina'nınki kalır)
  const [closedOf, noCountOf] = await Promise.all([
    Promise.all(missing.map(async (g) => [g.till.id, (await closedYesterday(user, now, g.till.id).catch(() => null))?.yesterday ?? null] as const)).then((x) => new Map(x)),
    // AsilPOS gün sonu geldi ama çekmece sayılmadı: "girilmedi"nin nedeni gövdede (rapor sayım gelince yazılır)
    Promise.all(missing.map(async (g) => [g.till.id, (await asilposNoCountDays([yesterday], g.till.id).catch(() => new Set<string>())).has(yesterday)] as const)).then((x) => new Map(x)),
  ]);
  for (const g of missing) {
    const closed = closedOf.get(g.till.id) ?? null;
    if (closed?.state === "approved") continue;
    const noCount = noCountOf.get(g.till.id) === true;
    out.push({
      id: `kasa-yok-${yesterday}${idPart(g.till)}`,
      kind: "warning",
      title: titleOf(noCount ? "Dünkü kasa sayılmadı" : "Dünkü kasa raporu girilmedi", g.till),
      body: `${longDateTR(yesterday)}${noCount ? ` · ${ASILPOS_NO_COUNT_ADMIN_TEXT}` : ""}${closed?.state === "pending" ? " · Personel: kapalıydık dedi (onay bekliyor)" : ""}`,
      timeLabel: "Dün",
      unread: true,
      href: kasaHref(yesterday, g.till),
      group: "kasa",
    });
  }
  for (const g of groups) {
    const last = g.reports[0];
    if (!last || diffKind(last.cashDiff) === "even") continue;
    const t = tills.of(last.branchId);
    out.push({
      // Rapor güncellenince yeniden okunmamış olur
      id: `kasa-fark-${last.date}${idPart(t)}-r${last.revision}`,
      kind: last.cashDiff < 0 ? "danger" : "warning",
      title: titleOf(`Kasa: ${diffText(last.cashDiff, tills.paraOf(last.branchId))}`, t),
      body: [longDateTR(last.date), last.submittedByName, last.note].filter(Boolean).join(" · "),
      timeLabel: dateTR(last.date),
      unread: true,
      href: kasaHref(last.date, t),
      group: "kasa",
    });
  }
  // Bütünlük uyarıları ayrı: okunamazsa yukarıdaki kasa bildirimleri yine görünür
  out.push(...(await inTill(() => cashIntegrityNotifications(reports, day, user.id, tills)).catch(() => [])));
  return out;
}

/**
 * Akşam hatırlatmasının gövdesi: günün kasası AsilPOS'taysa "Günü kapat" ve banka POS'unun fişi (şubenin cihazı, şube
 * ayarı kasa.cihaz; belirtilmediyse Pavo), değilse ModPOS'un Z'si. Türkiye'nin cihazı beklenmeyen şubede (`cihazsiz`,
 * turkiyeCihaziOf) fiş fotoğrafı istenmez
 */
const eveningText = (asilpos: boolean, device: TillDevice | null = null, beko = false, cihazsiz = false) =>
  asilpos && cihazsiz
    ? "Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir"
    : asilpos && beko
    ? "Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir, sonra Beko yazarkasadan alınan Z raporunun fotoğrafını ekleyin"
    : asilpos
    ? `Kapanışta AsilPOS'ta Günü kapat'a basın; rapor AsilPOS'tan gelir, sonra ${tillDeviceGenitive(device)} gün sonu fişinin fotoğrafını ekleyin`
    : "Kapanışta eski kasanın Z raporunu ve kasayı girin";

/** Şubelerin kasa raporu saati (şube ayarı isletme.takvim, Çalışma takvimi) ve banka POS'u (kasa.cihaz): açık şube → değer */
async function tillEvenings(): Promise<{ hourOf: (id: string) => number; deviceOf: (id: string) => TillDevice | null; cihazsizOf: (id: string) => boolean; earliest: number }> {
  const [hours, devices] = await Promise.all([resolveForTills(CALENDAR_GROUP), resolveForTills(TILL_DEVICE_GROUP)]).catch(() => [new Map(), new Map()] as const);
  // Şubenin ülkesi (cihaz seçilmediyse yabancı şubede "banka POS'unun"; KP-10): okunamazsa Türkiye, bugünkü metin
  const branches = await listBranches().catch(() => []);
  const hourOf = (id: string) => hours.get(id)?.value.eveningHour ?? CASH_EVENING_HOUR;
  return {
    hourOf,
    deviceOf: (id) => tillDeviceFor(devices.get(id)?.value.device ?? null, branches.find((b) => b.id === id)?.country),
    cihazsizOf: (id) => !turkiyeCihaziOf(branches.find((b) => b.id === id)?.country),
    earliest: Math.min(CASH_EVENING_HOUR + 24, ...[...hours.values()].map((r) => r.value.eveningHour)),
  };
}

/**
 * Personelin kasa satırları (kendi kasası): AsilPOS gününde (Marina) gün sonu fotoğrafı bekleyen otomatik rapor (bugün ve
 * dün; Bugün'ün satırıyla aynı iş, fotoğraf eklenince kalkar), gün sonu gelip çekmecesi sayılmayan gün ("AsilPOS'ta sayın";
 * rapor yazılınca kalkar) ve akşam (20:00'den sonra) bugünün raporu yoksa hatırlatma. Tutar yok
 */
async function staffCashNotifications(now: Date, day: string, reports: CashReportDTO[], till: string): Promise<PanelNotification[]> {
  const yesterday = addDays(day, -1);
  const label = (d: string) => (d === day ? "Bugün" : "Dün");
  const recent = reports.filter((r) => r.date === day || r.date === yesterday);
  const [marks, noCount] = await Promise.all([
    recent.length ? asilposPhotoMarks(getDb(), recent.map((r) => r.id)).catch(() => null) : null,
    asilposNoCountDays([yesterday, day], till).catch(() => new Set<string>()),
  ]);
  // Tuzla'nın Beko'sunda bekleyen fotoğraf Pavo'nun fişi değil, Beko'dan alınan Z raporu (yalnız bekleyen gün varsa sorulur)
  const pendingIds = recent.filter((r) => marks?.get(r.id) === "pending").map((r) => r.id);
  const bekoTexts = pendingIds.length ? await asilposBekoPhotoTexts(getDb(), pendingIds).catch(() => new Map<number, string>()) : new Map<number, string>();
  const out: PanelNotification[] = [];
  for (const r of recent) {
    if (marks?.get(r.id) !== "pending") continue;
    out.push({
      id: `${ZIL_ONEKI}-foto-${r.date}`,
      kind: "warning",
      title: "Gün sonu fotoğrafı bekliyor",
      body: bekoTexts.get(r.id) ?? ASILPOS_PHOTO_TEXT.slip,
      timeLabel: label(r.date),
      unread: true,
      href: `/panel/kasa?gun=${r.date}`,
      group: "kasa",
    });
  }
  for (const d of [day, yesterday]) {
    if (!noCount.has(d)) continue;
    out.push({ id: `kasa-sayim-${d}`, kind: "warning", title: "Kasa sayılmadı", body: STAFF_NO_COUNT_TEXT, timeLabel: label(d), unread: true, href: `/panel/kasa?gun=${d}`, group: "kasa" });
  }
  // Akşam şubenin saatinden (şube ayarı isletme.takvim; varsayılan 20:00): önce en erken saat, sonra kasa kasa
  const evening = await tillEvenings();
  if (!isCashEvening(now, Math.min(evening.earliest, evening.hourOf(till)))) return out;
  // Şubesiz personel "Tümü"de birden çok kasa açıkken: raporu girilmemiş her kasa ayrı satır (şube kapsamı C P2-10)
  const perTill = await staffTillsWaiting(day, now, evening);
  if (perTill) return [...out, ...perTill];
  if (!isCashEvening(now, evening.hourOf(till))) return out;
  if (reports.some((r) => r.date === day) || noCount.has(day)) return out;
  // Günün kasası (denetim E-39): geçiş gününden itibaren AsilPOS'ta "Günü kapat"; okunamazsa bugünkü gibi ModPOS. Geçiş
  // günü şubenin kendi kasasınındır (çok şube): ModPOS'ta kalan şubenin personeli ModPOS'u okur
  const asilpos = kasaName(day, await loadBranchSwitchDay(till).catch(() => null)) === "AsilPOS";
  // Cihaz önce kasanın son okc'sinden (Beko: tokenkablo), şube ayarı yalnız onun yedeği
  const beko = asilpos && (await asilposIsBeko(getDb(), till).catch(() => false));
  out.push({
    id: `kasa-bekliyor-${day}`,
    kind: "warning",
    title: "Bugünün kasa raporu bekliyor",
    body: eveningText(asilpos, evening.deviceOf(till), beko, evening.cihazsizOf(till)),
    timeLabel: "Bugün",
    unread: true,
    href: "/panel/kasa",
    group: "kasa",
  });
  return out;
}

/**
 * Yönetici: kasanın bütünlüğü (docs/KASA-RAPORU.md › Açılış ve devir, Düzeltmeler). Bugünün ve dünün raporunda açılış
 * önceki devirle tutmuyorsa (kimlik raporun sürümünden: yeniden gönderilince yeniden okunmamış olur); son 7 günün bir
 * raporu iş günü kapandıktan sonra kasa alanı değiştirilerek düzeltildiyse (src/lib/cash-report.ts lateCorrections:
 * bütün geç düzeltmeler, bakan yöneticinin kendileri hariç; kimlik en yeni geç düzeltmeden). AsilPOS gününde (geçiş
 * gününden sonra) rapor AsilPOS'un gün sonundan farklıysa da satır (E-09): rapordan sonra gelen AsilPOS yeniden gönderimi
 * de görünür (kimlik raporun sürümü ve AsilPOS'un geliş anından). (ModPOS föyünden farklı rapor satırı canlı bağlantıyla
 * birlikte kaldırıldı; docs/planlar/modpos-kaldirma.md.) Küçük sorgular; AsilPOS okunamazsa yalnız kendi satırları düşer.
 */
async function cashIntegrityNotifications(reports: CashReportDTO[], day: string, viewer: number, tills: BellTills): Promise<PanelNotification[]> {
  if (!reports.length) return [];
  const oldest = reports[reports.length - 1];
  const revised = reports.filter((r) => r.revision > 1).map((r) => r.id);
  const [checks, revisions, proposed, asilposOf] = await Promise.all([
    carryOf(reports, oldest.date, tills),
    cashRevisionsFor(revised),
    proposedByForReports(revised),
    loadKasaAsilposDays(oldest.date, day).catch(() => null),
  ]);
  const yesterday = addDays(day, -1);
  const timeLabel = (date: string) => (date === day ? "Bugün" : date === yesterday ? "Dün" : dateTR(date));
  const out: PanelNotification[] = [];
  for (const r of reports) {
    const para = tills.paraOf(r.branchId);
    const c = checks(r);
    if (!c || (r.date !== day && r.date !== yesterday)) continue;
    const t = tills.of(r.branchId);
    out.push({
      id: `kasa-acilis-${r.date}${idPart(t)}-r${r.revision}`,
      kind: "warning",
      title: titleOf("Kasa açılışı devirle tutmuyor", t),
      body: [`${longDateTR(r.date)} · açılış ${para.money(c.opening)}, önceki devir ${para.money(c.carry)} (${carryDiffText(c, para)})`, r.note].filter(Boolean).join(" · "),
      timeLabel: timeLabel(r.date),
      unread: true,
      href: kasaHref(r.date, t),
      group: "kasa",
    });
  }
  for (const r of reports) {
    const para = tills.paraOf(r.branchId);
    // Onaylanan düzeltme önerisi: "Mehmet önerdi · Ayşe onayladı"
    const late = r.revision > 1 ? lateCorrections(r, revisions.filter((x) => x.reportId === r.id), viewer, para, proposed.get(r.id)) : null;
    if (!late) continue;
    const t = tills.of(r.branchId);
    out.push({
      id: `kasa-duzeltme-${r.date}${idPart(t)}-r${late.revision}`,
      kind: "warning",
      title: titleOf("Kasa raporu ertesi gün değişti", t),
      body: [longDateTR(r.date), late.by.join(", "), changesText(late.changes)].join(" · "),
      timeLabel: timeLabel(r.date),
      unread: true,
      href: kasaHref(r.date, t),
      group: "kasa",
    });
  }
  // AsilPOS'tan farklı yazılan (yalnız AsilPOS günlerinde; geçiş günü boşken loadKasaAsilposDays hiçbir günü vermez). Gün
  // sonu raporun kendi şubesinin: Marina'nın raporu Tuzla'nın gün sonuyla karşılaştırılmaz
  for (const r of reports) {
    const para = tills.paraOf(r.branchId);
    const asilpos = asilposOf?.(r.date, r.branchId).day;
    const diffs = asilpos ? asilposDiffs(r, asilpos) : [];
    if (!asilpos || !diffs.length) continue;
    const t = tills.of(r.branchId);
    const after = asilpos.receivedAt > r.updatedAt;
    const body = `${longDateTR(r.date)} · ${diffs.map((d) => asilposDiffText(d, para)).join("; ")}`;
    out.push({
      id: `kasa-${ZIL_ONEKI}-${r.date}${idPart(t)}-r${r.revision}-${Date.parse(asilpos.receivedAt)}`,
      kind: "warning",
      title: titleOf(after ? "AsilPOS rapordan sonra farklı rakamla geldi" : "Kasa raporu AsilPOS'tan farklı", t),
      body: body.length > 220 ? `${body.slice(0, 219)}…` : body,
      timeLabel: timeLabel(r.date),
      unread: true,
      href: kasaHref(r.date, t),
      group: "kasa",
    });
  }
  // Fişsiz çıkış (bulgu 2): dünün ve bugünün raporunda "Gün içinde çıkan" kasadan çıkan satırlarından fazla (onay
  // kartıyla aynı hesap; AsilPOS gününde girilmemiş teslim fişsiz değil). Kimlik raporun sürümüyle: düzeltilince yeniden
  const recent = reports.filter((r) => r.date === day || r.date === yesterday);
  const outsOf = new Map(
    await Promise.all(
      [...new Set(recent.map((r) => r.branchId))].map(async (b) => [b, await cashOutsBetween(yesterday, day, b).catch(() => null)] as const),
    ),
  );
  for (const r of recent) {
    const para = tills.paraOf(r.branchId);
    const outs = outsOf.get(r.branchId);
    if (!outs) continue;
    // AsilPOS gününde gün sonu gelmediyse (yönetici erken girdi) AsilPOS'un harcamaları Kasadan çıkanlar'a henüz düşmedi:
    // fişsiz sayılmaz, gün sonu gelince hesaplanır (asilposMovesPending)
    const asilpos = asilposOf?.(r.date, r.branchId);
    if (asilposMovesPending(asilpos)) continue;
    const u = unreceiptedCashOut(r.cashOut, outs.filter((o) => o.date === r.date), asilpos?.day?.till ?? null, r.date);
    if (!u.unreceipted) continue;
    const t = tills.of(r.branchId);
    out.push({
      id: `kasa-fissiz-${r.date}${idPart(t)}-r${r.revision}`,
      kind: "warning",
      title: titleOf(unreceiptedLabel(u.unreceipted, para), t),
      body: [
        longDateTR(r.date),
        `Gün içinde çıkan ${para.money(r.cashOut)}, kasadan çıkan satırları ${para.money(u.total)}`,
        r.cashOutNote?.trim() ? `neye çıktı: ${r.cashOutNote.trim()}` : "neye çıktığı yazılmadı",
        r.submittedByName,
      ].join(" · "),
      timeLabel: timeLabel(r.date),
      unread: true,
      href: kasaHref(r.date, t),
      group: "kasa",
    });
  }
  // Gün sonu tam (24 Kasım 2026): AsilPOS gününün gün sonu fotoğrafı AsilPOS'un rakamlarından farklı ya da kodla okunup güvenle seçilmedi (yalnız yönetici, son 7
  // gün; src/lib/asilpos/foto.ts). Kimlik karşılaştırmanın anından: yeni fotoğraf ya da AsilPOS'un yeniden gönderimi yeniden okunmamış
  const photoRows = await getDb()
    .select({ reportId: s.asilposDayEnds.reportId, photoCheck: s.asilposDayEnds.photoCheck })
    .from(s.asilposDayEnds)
    .where(inArray(s.asilposDayEnds.reportId, reports.map((r) => r.id)))
    .catch(() => []);
  for (const row of photoRows) {
    const r = reports.find((x) => x.id === row.reportId);
    const check = row.photoCheck;
    // Kodla okunup bir satırı güvenle seçilmeyen fotoğraf da yöneticinin (yapay zekâ yokken; "yönetici baksın")
    if (!r || (check?.state !== "fark" && check?.state !== "belirsiz")) continue;
    const t = tills.of(r.branchId);
    const body = check.state === "fark" ? check.issues.join("; ") : `${photoUnsureText(check)}; fotoğrafa bakın.`;
    out.push({
      id: `kasa-foto-${r.date}${idPart(t)}-${Date.parse(check.at)}`,
      kind: "warning",
      title: `${check.state === "fark" ? "Kasa fotoğrafı AsilPOS'tan farklı" : "Kasa fotoğrafı okunamadı, yönetici baksın"} · ${t.name} ${longDateTR(r.date)}`,
      body: body.length > 220 ? `${body.slice(0, 219)}…` : body,
      timeLabel: timeLabel(r.date),
      unread: true,
      href: kasaHref(r.date, t),
      group: "kasa",
    });
  }
  return out;
}

/**
 * Açılış ↔ devir zinciri: tek kasada listenin en eski gününden önceki son rapordan; "Tümü"de birden çok kasa açıkken
 * şube şube (her şubenin kendi önceki devriyle; Marina'nın açılışı Tuzla'nın deviriyle karşılaştırılmaz)
 */
async function carryOf(reports: CashReportDTO[], oldest: string, tills: BellTills): Promise<(r: CashReportDTO) => CarryCheck | undefined> {
  if (!tills.many) {
    const checks = carryChecks(reports, await previousCarryOver(oldest));
    return (r) => checks.get(r.date);
  }
  const checks = carryChecksByBranch(reports, await previousCarryOverByBranch(oldest, [...tills.many.map((b) => b.id), ...reports.map((r) => r.branchId)]));
  return (r) => checks.get(branchDayKey(r.branchId, r.date));
}

/**
 * Karar bekleyen kasa istekleri, Onaylar'daki kartlarıyla aynı küme (yönetici ve müdür): her düzeltme ve silme isteği bir satır
 * (Onaylar'daki karta; kimlik isteğin zil anından, güncellenince en çok 10 dakikada bir yeniden okunmamış olur), kasadan çıkan ve
 * fotoğraf kaldırma istekleri tek satır, kapalı gün bildirimleri. `strict` müdürün kuralı (loadCashRequestQueue): şubesi
 * bilinmeyen istek de düşer, yalnız kendi şubesininkiler
 */
async function onayBekleyenler(now: Date, scope: BranchScope, strict = false): Promise<PanelNotification[]> {
  const [rows, outs, closedRows] = await Promise.all([
    pendingCashBellRows(scope),
    cashOutBellRow(now, scope, strict),
    pendingClosedRows(scope),
  ]);
  const subesinde = (r: { branchId: string }) => !strict || r.branchId === scope;
  const out: PanelNotification[] = rows.filter(subesinde).map((r) => ({
    id: `istek-${r.id}-${r.bumpedAt.getTime()}`,
    kind: "warning" as const,
    title: r.title,
    body: r.body,
    timeLabel: waitedText(r.createdAt, now),
    unread: true,
    href: `/panel/onaylar#istek-${r.id}`,
    group: "onay" as const,
  }));
  // Kasadan çıkan ve fotoğraf kaldırma istekleri tek satır ("3 kasa isteği onay bekliyor")
  if (outs) {
    out.push({
      id: outs.id,
      kind: "warning",
      title: `${outs.count} kasa isteği onay bekliyor`,
      body: outs.text,
      timeLabel: waitedText(outs.oldestAt, now),
      unread: true,
      href: `/panel/onaylar#istek-${outs.firstId}`,
      group: "onay",
    });
  }
  // Kapalı gün bildirimleri: "Kapalı gün onayı bekliyor"
  for (const r of closedRows.filter(subesinde)) {
    out.push({
      id: `istek-${r.id}-${r.bumpedAt.getTime()}`,
      kind: "warning",
      title: "Kapalı gün onayı bekliyor",
      body: `${longDateTR(r.day)} · ${r.requestedByName}`,
      timeLabel: waitedText(r.createdAt, now),
      unread: true,
      href: `/panel/onaylar#istek-${r.id}`,
      group: "onay",
    });
  }
  return out;
}

/**
 * Kasa istekleri (docs/ONAYLAR.md): karar verebilene bekleyenler (yöneticiye seçili kapsamın, müdüre yalnız kendi şubesinin;
 * `onayBekleyenler`), yöneticiye kapalı gün bilgileri; müdüre ve personele son 7 günde sonuçlanan kendi istekleri ("22 Ekim
 * kasa düzeltmeniz onaylandı"). Personelin satırında tutar yok. Müdürün satırı yalnız zildedir: cihaz bildirimi ve e-posta
 * alıcıları değişmez.
 */
async function requestNotifications(user: CurrentUser): Promise<PanelNotification[]> {
  const now = new Date();
  // yönetici-kapsamı: sube istekler kişinin şubelerinin (istekKapsamda)
  if (user.role === "admin") {
    // Tek şube seçiliyken yalnız o şubenin istekleri (şube kapsamı C P1-1; Onaylar da öyle süzer)
    const scope = await currentBranchScope();
    const [out, info] = await Promise.all([
      onayBekleyenler(now, scope),
      // Kapalı gün olayları ve personelin özel günleri: şubenin ve işletme geneli (şube ayrımı, kaydın şubesi)
      closedInfoRows(new Date(now.getTime() - 3 * 86_400_000), scope).catch(() => []),
    ]);
    // Bilgi: kapalı işaret kanıtla kalktı, kapalı aralığa rapor girildi; personel özel gün ekledi / düzeltti / sildi.
    // Özel günler ekranı 4 Aralık 2026'da kaldırıldı (L5): satır Kasa raporu'nun kapalı günler bölümüne gider
    // (/panel/kasa#kapali-gunler; eski /panel/ozel-gunler de oraya yönlenir, /panel/tahmin 4 Kasım 2026'da kalkmıştı)
    for (const r of info) {
      const verb = r.action === "Özel gün" ? "ekledi" : r.action === "Özel gün güncellendi" ? "düzeltti" : r.action === "Özel gün silindi" ? "sildi" : null;
      out.push({
        id: `kapali-bilgi-${r.id}`,
        kind: "info",
        title: verb ? `${r.userName ?? "Personel"} özel gün ${verb}` : r.action,
        body: r.detail ?? "",
        timeLabel: todayTR(r.at) === todayTR(now) ? "Bugün" : dateTR(todayTR(r.at)),
        unread: true,
        href: verb ? "/panel/kasa#kapali-gunler" : "/panel/kasa",
        group: "uyari",
      });
    }
    return out;
  }
  // Müdür (docs/ROLLER.md): Onaylar'da karar verebildiği istekler, yalnız kilitli olduğu şubenin; şubesiz hesapta yok
  const bekleyen = can(user.role, "onay") && user.branchId ? await onayBekleyenler(now, user.branchId, true) : [];
  return [...bekleyen, ...(await kendiSonuclari(user, now))];
}

/** Personelin ve müdürün kendi kasa isteklerinin sonucu, son 7 gün */
async function kendiSonuclari(user: CurrentUser, now: Date): Promise<PanelNotification[]> {
  const today = todayTR(now);
  const rows = (await myCashRequests(user.id))
    .filter((r) => r.day && (r.status === "approved" || r.status === "rejected" || r.status === "superseded" || r.status === "expired" || r.status === "revoked"))
    .slice(0, 5);
  // Reddedilen ya da kaldırılan kapalı gün bildirimi: o günün raporu personelin kasasına girildi mi (yalnız tarih; kasa
  // kilitli şube, seçili fiziksel şube, "Tümü"de Tuzla: öteki şubenin raporu bu kasanın gününü kapatmaz)
  const closedDays = rows.flatMap((r) => (r.kind === "kapali-gun" && r.status !== "approved" ? [r.day!] : []));
  const reported = closedDays.length ? await withBranchScope(await currentTillBranch(), () => reportedDays(closedDays)) : new Set<string>();
  return rows.map((r) => {
    const t = staffResultBell({ kind: r.kind, status: r.status as "approved" | "rejected" | "superseded" | "expired" | "revoked", day: r.day!, note: r.reviewNote, title: r.title });
    const at = todayTR(new Date(r.updatedAt));
    // Kapalı gün bildirimi reddedildi ya da kaldırıldı ve gün personele kapandı: geç rapor penceresindeyse personel Z
    // fotoğrafıyla geç rapor girer (yönetici onaylar), değilse raporu yönetici girer
    const follow = r.kind === "kapali-gun" && r.status !== "approved" ? closedFollowUp(r.day!, now, reported.has(r.day!)) : "staff";
    return {
      id: `istek-${r.id}-${r.status}`,
      kind: r.status === "approved" ? ("info" as const) : ("warning" as const),
      title: t.title,
      body: follow === "staff" ? t.body : CLOSED_FOLLOW_UP_TEXT[follow],
      timeLabel: at === today ? "Bugün" : dateTR(at),
      unread: true,
      // Sonuç çoğu zaman sabah gelir: gün hâlâ personele açıksa (ya da geç rapor girilecekse) o güne, değilse İsteklerim'e
      // (telefon bildirimi de buraya götürür: src/lib/istek-sonucu.ts)
      href: staffResultHref(r.day!, now, follow),
      group: "onay" as const,
    };
  });
}

/**
 * Şubesiz personelin akşam satırları "Tümü"de birden çok kasa açıkken (şube kapsamı C P2-10): önceden tek satır Tuzla'nın
 * kasasına bakıyordu; Marina'nın raporu girilmemişken susuyordu. Raporu girilmemiş her kasa "Marina: Bugünün kasa raporu
 * bekliyor", bağlantı o şubeyi seçer. Tek kasada ya da seçim bir şubeyse null (bugünkü tek satır). Online kanal seçiliyken
 * buraya gelinmez (cashNotifications kasa satırı üretmez; şube ayrımı): önceden kanal seçiliyken de bütün kasalar okunuyordu
 */
async function staffTillsWaiting(day: string, now: Date, evening: Awaited<ReturnType<typeof tillEvenings>>): Promise<PanelNotification[] | null> {
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  // Ana para birimindeki kasalar (P4)
  const tills = toplamaSubeleri(branches);
  if (!tumuMu(scope) || tills.length < 2) return null;
  // Seçim "Tümü": okuma süzülmez, her kasanın raporu gelir
  const [reports, switchDays] = await Promise.all([cashReportsBetween(day, day), loadSwitchDays().catch(() => ({}))]);
  const waiting = tills
    // Kasanın kendi saatinden sonra (şube ayarı isletme.takvim)
    .filter((b) => isCashEvening(now, evening.hourOf(b.id)) && !reports.some((r) => r.branchId === b.id && r.date === day));
  const bekos = new Set(
    (await Promise.all(waiting.map(async (b) => ((await asilposIsBeko(getDb(), b.id).catch(() => false)) ? b.id : null)))).filter((id): id is string => id !== null),
  );
  return waiting
    .map((b) => {
      const asilpos = kasaName(day, switchDayFor(switchDays, b.id)) === "AsilPOS";
      return {
        id: `kasa-bekliyor-${day}-${b.id}`,
        kind: "warning" as const,
        title: `${b.name}: Bugünün kasa raporu bekliyor`,
        body: eveningText(asilpos, evening.deviceOf(b.id), asilpos && bekos.has(b.id), evening.cihazsizOf(b.id)),
        timeLabel: "Bugün",
        unread: true,
        href: `/panel/kasa?sube=${encodeURIComponent(b.id)}`,
        group: "kasa" as const,
      };
    });
}

/**
 * Zilin kasa satırları, iki rolde (loadPanelNotifications iki dalda çağırır). Onay istekleri okunamazsa kasa satırları
 * yine gelir, düşen kaynak `onFailed` ile bildirilir ve zilde "Onaylar yüklenemedi" satırı olur (bulgu 88)
 */
export async function kasaBell(user: CurrentUser, onFailed: BellFailed = logBellFailed): Promise<PanelNotification[]> {
  const [cash, requests] = await Promise.all([
    cashNotifications(user),
    requestNotifications(user).catch((e: unknown) => (onFailed("istek", e), [] as PanelNotification[])),
  ]);
  return [...cash, ...requests];
}
