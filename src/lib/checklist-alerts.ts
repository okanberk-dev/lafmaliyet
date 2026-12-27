/**
 * Kontrol listelerinin personele giden hatırlatmaları: e-posta ve telefon bildirimi (saf; saat argümandır). İş açık bir panel sekmesinin canlı
 * yoklamasıyla (/api/canli, en çok 5 dakikada bir) ve yedek olarak /api/cron/kontrol'le (GitHub Actions) tetiklenir, ama
 * yalnız günde 4 bildirim saatinde (10:00, 14:00, 18:00, 22:00; alertSendInstant) hatırlatma gider: sürekli bildirim
 * olmasın, ilk bildirim 10:00'dan önce, sonuncusu 01:00'dan sonra olmasın. Bildirim saatinde bugünün listelerine
 * (o saatin anına göre) bakar ve henüz gönderilmemiş olanları üretir:
 *
 * - **Saatlik bölümlü liste** (Tuvalet çizelgesi; bölüm adı saat, lib/checklists.ts sectionSlot): her saat için
 *   "zamanı geldi" (bölüm açıldı, zorunlu maddesi eksik) ve "gecikti" (sıradaki saat geldi, hâlâ eksik).
 * - **Öteki listeler** (Açılış, Kapanış…): aralık açılınca "zamanı geldi", son saat geçince "gecikti".
 *
 * Bitmiş (zorunlu maddeleri yanıtlanmış) saat ya da liste için e-posta yok. İş gecikir ya da bir çalışma kaçarsa
 * durum yine doğru hesaplanır: aralığı bitmiş saat için "zamanı geldi" değil yalnız "gecikti" gider; LATE_ALERT_MIN'den
 * eski gecikme hiç gönderilmez (iş bir gün durup dönünce yığın halinde eski uyarı gitmesin). Her uyarının tekil
 * anahtarı notification_log'a yazılır: aynı uyarı iki kez gitmez. Telefon bildirimi (cihazında açana) aynı uyarılardan
 * kurulur, kendi anahtarıyla: kişiye bildirim saatinde bir tane, listelerinin toplamı (`checklistPushText`). Ayrıntı
 * docs/KONTROL-LISTELERI.md § 6.
 */

import { ALL_BRANCHES, BRANCH_PARAM } from "./branches";
import type { Role } from "./constants";
import type { Dil } from "./dil";
import { personelIletiMetin } from "./personel-ileti-metin";
import { isShiftRole } from "./roles";
import { clockInstant, groupBySection, isAnswered, sectionSlot, slotOpensInstant, type AnswerLite, type ChecklistItemSnap } from "./checklists";
import { yoneticiSubeyiGorur } from "./yonetici-kapsami";

/** Gecikme uyarısı son saatten en çok bu kadar dakika sonra gider (sonra artık eskidir) */
export const LATE_ALERT_MIN = 120;
/** Uyarının e-postasında yazılan eksik madde sınırı */
export const ALERT_MISSING_MAX = 6;
/** notification_log anahtarının öneki (sabah e-postasının `kontrol:<gün>` anahtarından ayrı) */
export const ALERT_KEY_PREFIX = "kontrol-eposta";
/** Telefon bildiriminin notification_log anahtarının öneki: gönderimin sahiplenmesi, "Son gönderimler"de listelenmez */
export const PUSH_KEY_PREFIX = "kontrol-bildirim";
/**
 * Bildirimin servisteki ömrü (saniye): telefon kapalıysa bu kadar bekler, sonra düşer. Geciken listenin uyarı ömrü kadar;
 * 22:00'ninki saatin sonunda gönderilse de ALERT_LAST_MIN'i (01:00) geçmez (tests/kontrol-hatirlatma.test.ts sınar)
 */
export const PUSH_TTL_SN = LATE_ALERT_MIN * 60;
/** Bildirimin gövdesinde başlığıyla yazılan en çok uyarı (ilk uyarı bildirimin başlığında) */
export const PUSH_TITLES_MAX = 3;
/**
 * Açık panel sekmesinin canlı yoklaması (/api/canli) hatırlatma işini en çok bu sıklıkla tetikler (sunucu örneği
 * başına). GitHub'ın saatlik zamanlanmış işi yoğunlukta saatlerce gecikip düşebildiği için (17–20 Kasım 2026: 3 günde
 * 57 yerine 11 çalışma) asıl tetikleyici budur; GitHub işi kimse bakmazken yedektir.
 */
export const ALERT_POLL_GAP_MS = 5 * 60_000;

/** Canlı yoklama hatırlatma işini şimdi tetiklemeli mi (son tetiklemeden ALERT_POLL_GAP_MS geçti; saat geri gittiyse de) */
export function alertPollDue(nowMs: number, lastMs: number): boolean {
  return nowMs - lastMs >= ALERT_POLL_GAP_MS || nowMs < lastMs;
}

/**
 * Hatırlatmaların (e-posta ve telefon bildirimi) gönderildiği saatler (İstanbul, dakika): günde 4 kez, 4 saat arayla (23 Kasım 2026; önceden
 * saat başı gidiyordu, 08:07–02:07). Sabahın ilk bildirimi 10:00'dan önce, günün sonuncusu 01:00'dan sonra olamaz
 * (ALERT_FIRST_MIN, ALERT_LAST_MIN; tests/kontrol-hatirlatma.test.ts sınar).
 */
export const ALERT_SEND_MINUTES = [10 * 60, 14 * 60, 18 * 60, 22 * 60];
/** En erken bildirim saati: 10:00 */
export const ALERT_FIRST_MIN = 10 * 60;
/** En geç bildirim saati: ertesi gün 01:00 (gece yarısından sonrası 24 saatin üstüne sayılır) */
export const ALERT_LAST_MIN = 25 * 60;
/** Bildirim saati geçince en çok bu kadar dakika içinde gönderilir (GitHub işi ya da yoklama geciktiyse); sonra o saat atlanır */
export const ALERT_SEND_GRACE_MIN = 60;

const TR_OFFSET_MIN = 3 * 60;

/**
 * Şimdi hatırlatma gönderilebilir mi: son bildirim saatinden (10:00, 14:00, 18:00, 22:00) ALERT_SEND_GRACE_MIN dakika
 * geçmediyse o saatin anını, değilse null döner. Uyarılar şimdiki ana değil bu ana göre hesaplanır: aynı saatin
 * penceresinde (örn. 10:00–11:00) ikinci kez çalışan iş yeni bir uyarı bulup ek e-posta atmaz (anahtarlar zaten
 * sahiplenilmiştir), sonraki saat dilimi gelene kadar hiçbir e-posta gitmez.
 */
export function alertSendInstant(now: Date): Date | null {
  const local = new Date(now.getTime() + TR_OFFSET_MIN * MIN_MS);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const dayStartMs = local.getTime() - (local.getTime() % (24 * 60 * MIN_MS)) - TR_OFFSET_MIN * MIN_MS;
  const slot = [...ALERT_SEND_MINUTES].reverse().find((m) => m <= minutes);
  if (slot === undefined || minutes - slot >= ALERT_SEND_GRACE_MIN) return null;
  return new Date(dayStartMs + slot * MIN_MS);
}

/** Bugünün bir listesi: kaydın (yoksa şablonun) maddeleri ve yanıtlar */
export interface AlertList {
  templateId: number;
  name: string;
  /**
   * Kaydın şubesi (alıcılar o şubenin vardiyası): şubeli listede listenin şubesi, bütün şubelerin listesinde bu satırın
   * şubesi (`shared`; şube ayrımı: her şube kendi kaydını doldurur). Boş: bütün şubeler (eski çağıran)
   */
  branchId: string | null;
  /** Bütün şubelerin listesinin `branchId` şubesindeki satırı: anahtar ve bağlantı şubeyi taşır */
  shared?: boolean;
  opensAt: string;
  dueAt: string;
  items: ChecklistItemSnap[];
  answers: Pick<AnswerLite, "itemId" | "photoAt">[];
  /** O gün kaydı var mı (liste açıldı; kapalı işaretli günde yalnız bunlar hatırlatılır, remindableLists) */
  hasRun: boolean;
}

export interface ChecklistAlert {
  /**
   * notification_log anahtarı: kontrol-eposta:{liste}:{gün}:{saat|liste}:{due|late}; bütün şubelerin listesinin şube
   * satırında liste "{kimlik}@{şube}" (iki şubenin uyarısı ayrı gider)
   */
  key: string;
  kind: "due" | "late";
  templateId: number;
  listName: string;
  branchId: string | null;
  /** Bütün şubelerin listesinin şube satırı (bağlantı `?sube=`) */
  shared?: boolean;
  /** Saatlik bölümün saati ("10:00"); bütün liste için null */
  slot: string | null;
  /** Bitiş: sıradaki saat ya da listenin son saati ("11:00") */
  until: string;
  /** Yanıtlanmamış zorunlu maddeler, sırasıyla */
  missing: string[];
}

const MIN_MS = 60_000;

/** Bugünün listelerinden şimdi gönderilecek uyarılar (gecikmeler önce, sonra listelerin sırasıyla) */
export function checklistAlerts(day: string, now: Date, lists: AlertList[]): ChecklistAlert[] {
  const out: ChecklistAlert[] = [];
  const t = now.getTime();
  for (const l of lists) {
    const answered = new Map(l.answers.map((a) => [a.itemId, a]));
    const missingOf = (items: ChecklistItemSnap[]) => items.filter((i) => i.required && !isAnswered(i, answered.get(i.id))).map((i) => i.label);
    const push = (slot: string | null, opens: number, end: number, until: string, missing: string[]) => {
      if (!missing.length || t < opens) return;
      const kind = t >= end ? "late" : "due";
      if (kind === "late" && t >= end + LATE_ALERT_MIN * MIN_MS) return;
      const list = l.shared && l.branchId ? `${l.templateId}@${l.branchId}` : String(l.templateId);
      out.push({
        key: `${ALERT_KEY_PREFIX}:${list}:${day}:${slot ?? "liste"}:${kind}`,
        kind,
        templateId: l.templateId,
        listName: l.name,
        branchId: l.branchId,
        ...(l.shared ? { shared: true } : {}),
        slot,
        until,
        missing,
      });
    };
    const groups = groupBySection(l.items);
    const hourly = groups.filter((g) => sectionSlot(g.section) !== null);
    const listEnd = clockInstant(day, l.dueAt, true).getTime();
    hourly.forEach((g, n) => {
      const slot = sectionSlot(g.section)!;
      const next = hourly[n + 1] ? sectionSlot(hourly[n + 1].section)! : null;
      const end = next ? clockInstant(day, next).getTime() : listEnd;
      push(slot, slotOpensInstant(day, g.section)!.getTime(), end, next ?? l.dueAt, missingOf(g.items));
    });
    // Saatsiz maddeler (ya da hiç saatlik bölüm yoksa bütün liste): aralık açılınca, son saat geçince
    const plain = groups.filter((g) => sectionSlot(g.section) === null).flatMap((g) => g.items);
    if (plain.length) push(null, clockInstant(day, l.opensAt).getTime(), listEnd, l.dueAt, missingOf(plain));
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "late" ? -1 : 1));
}

/** Uyarının başlığı: "Tuvalet çizelgesi · 10:00 zamanı geldi", "Açılış listesi gecikti" */
export function alertTitle(a: Pick<ChecklistAlert, "kind" | "listName" | "slot">, listTitle: (n: string, dil: Dil) => string, dil: Dil = "tr"): string {
  const m = personelIletiMetin(dil).kontrol;
  return (a.kind === "due" ? m.zamani : m.gecikti)(listTitle(a.listName, dil), a.slot);
}

/** Uyarının açıklaması: son saat ve eksik maddeler */
export function alertText(a: Pick<ChecklistAlert, "kind" | "until" | "missing">, dil: Dil = "tr"): string {
  const count = a.missing.length;
  const m = personelIletiMetin(dil).kontrol;
  return (a.kind === "due" ? m.yapilacak : m.yapilmadi)(a.until, count);
}

/** Konunun sırası: tek uyarıda başlığı, birden çoksa ilki ve "(+n)" */
export function alertSubject(alerts: Pick<ChecklistAlert, "kind" | "listName" | "slot">[], listTitle: (n: string, dil: Dil) => string, dil: Dil = "tr"): string {
  const first = alerts[0];
  if (!first) return personelIletiMetin(dil).kontrol.konu;
  return `${alertTitle(first, listTitle, dil)}${alerts.length > 1 ? ` (+${alerts.length - 1})` : ""}`;
}

/** Telefon bildiriminin sahiplenme anahtarı: kişi, gün ve bildirim saati ("10:00") başına bir bildirim */
export const checklistPushKey = (day: string, saat: string, userId: number) => `${PUSH_KEY_PREFIX}:${day}:${saat}:${userId}`;

/**
 * Kişinin bir bildirim saatindeki telefon bildirimi: ona giden bütün uyarılar tek bildirimde (gecikenler önce; sıra
 * `checklistAlerts`). Başlık e-postanın konusu; gövde tek uyarıda son saat ve madde sayısı, birden çoksa öbür uyarıların
 * başlıkları. Madde adı, misafir adı ve tutar yok. Etiket saatin: aynı saatin bildirimi öncekinin yerine geçer. Adres
 * uyarıların şubesini seçer (birden çoksa "Tümü"): Kontrol listeleri seçili şubeyi gösterir, telefonda başka şube seçili
 * kalmış olabilir (seçici `?sube=`'yi benimsetir; şubesine kilitli kişide yok sayar)
 */
export function checklistPushText(
  alerts: readonly Pick<ChecklistAlert, "kind" | "listName" | "branchId" | "slot" | "until" | "missing">[],
  listTitle: (n: string, dil: Dil) => string,
  at: { day: string; saat: string },
  dil: Dil = "tr",
): { title: string; body: string; url: string; tag: string } {
  const [first, ...others] = alerts;
  const shown = others.slice(0, PUSH_TITLES_MAX).map((a) => alertTitle(a, listTitle, dil));
  const more = others.length - shown.length;
  const subeler = [...new Set(alerts.flatMap((a) => a.branchId ?? []))];
  return {
    title: alertSubject([...alerts], listTitle, dil),
    body: shown.length ? `${shown.join(", ")}${more ? ` ${personelIletiMetin(dil).kontrol.dahaHatirlatma(more)}` : ""}` : first ? alertText(first, dil) : "",
    url: `/panel/kontrol${subeler.length ? `?${BRANCH_PARAM}=${subeler.length > 1 ? ALL_BRANCHES : encodeURIComponent(subeler[0])}` : ""}`,
    tag: `kontrol-${at.day}-${at.saat.replace(":", "")}`,
  };
}

/**
 * Kapalı işaretli gün (Özel günler › Kafe kapalı; kapalı gün işletmenindir, docs/SUBE.md): o gün hiç açılmamış listeler
 * için hatırlatma gitmez, açılmış (kaydı olan) liste yine hatırlatılır. Zilin ve Bugün'ün dünkü listeler kuralının
 * aynısı (src/server/actions/notifications.ts `!closedYesterday || l.run`; 21 Kasım denetimi #25).
 */
export function remindableLists<T extends Pick<AlertList, "hasRun">>(lists: T[], closed: boolean): T[] {
  return closed ? lists.filter((l) => l.hasRun) : lists;
}

/**
 * Uyarı kime gider: listeyi doldurabilen etkin personel. Şubeli listede o şubenin personeli ve şubesi boş (kafelerin
 * hepsinde çalışan) personel; şubesiz listede bütün personel. Mağazanın listesinde şubesiz personel yok (`canGetList`).
 */
export function alertReaches(listBranch: string | null, user: { branchId: string | null }): boolean {
  // yönetici-kapsamı: muaf personelin vardiya e-postası (yönetici kitlede değil)
  return listBranch === null || user.branchId === null || user.branchId === listBranch;
}

/** Listeyi alabilecek hesap; şubelerle sınırlı yöneticide `subeKapsami` dolu (reachableUsers satırı) */
interface AlertUser {
  id: number;
  role: Role;
  branchId: string | null;
  subeKapsami?: readonly string[] | null;
  anaIsletme?: boolean;
}

/**
 * Hesap bu listeyi açabilir mi (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı): mağazanın ve yurt dışı şubesinin
 * (`ekipSubeleri`) listesi yalnız o şubeye kilitli hesapların, o şubelerin hesapları da kafelerin listesini almaz; yönetici
 * gördüğü şubenin listesini alır. Vardiya planında kalmış kişi de bu kurala uyar. Kafelerin kendi hesaplarında eleme yok
 */
function canGetList(listBranch: string | null, u: AlertUser, ekipSubeleri: ReadonlySet<string>): boolean {
  // yönetici-kapsamı: sube yönetici listenin şubesini görüyorsa
  if (u.role === "admin") return yoneticiSubeyiGorur({ role: u.role, subeKapsami: u.subeKapsami ?? null, anaIsletme: u.anaIsletme ?? false }, listBranch);
  const kendiEkibi = (listBranch !== null && ekipSubeleri.has(listBranch)) || (u.branchId !== null && ekipSubeleri.has(u.branchId));
  return !kendiEkibi || u.branchId === listBranch;
}

/** Vardiya planından bir çalışma satırı (yalnız hesabı olan kişi): gün, şube ve günün başından dakikalar */
export interface AlertShift {
  branchId: string;
  userId: number;
  /** Vardiyanın başladığı gün (Türkiye), YYYY-MM-DD */
  date: string;
  startMin: number;
  /** Gece yarısını geçen vardiyada 1440'tan büyük */
  endMin: number;
}

/** O an vardiyada kimse yoksa: vardiyası bu kadar dakika içinde biten ya da başlayan alır */
export const ALERT_NEAR_MIN = 120;

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 24 * 60 * MIN_MS).toISOString().slice(0, 10);

/**
 * Uyarı kime gider, vardiya planıyla (22 Kasım 2026: "kişinin vardiyasında ... temizlik checklist varsa hatırlatıcıları
 * ayarla"). Hatırlatma, listenin şubesinde **o an vardiyada olan** hesaplara gider (dün başlayıp gece yarısını geçen
 * vardiya da sayılır; vardiyaya yazılan yönetici dahil). O an kimse vardiyada değilse vardiyası son 2 saatte biten ya
 * da önümüzdeki 2 saatte başlayana (ALERT_NEAR_MIN; 22:00 kapanış hatırlatması 14–22 vardiyasında az önce çıkana gider,
 * sabahçıya değil); o da yoksa o gün o şubede çalışacak herkese; o gün için plan hiç yazılmadıysa eskisi gibi listeyi
 * doldurabilen bütün personele (`alertReaches`). Şubesiz listede bütün şubelerin planına bakılır. `at`: bildirim anının
 * Türkiye günü ve günün dakikası. `ekipSubeleri`: listesi yalnız kendi ekibine giden şubeler (mağaza ve yurt dışı şubesi;
 * `ekipSubeleri()`, src/lib/sube-tipi.ts): listeyi göremeyen hesap planda olsa da almaz (`canGetList`).
 */
export function alertRecipients<U extends AlertUser>(
  listBranch: string | null,
  accounts: readonly U[],
  shifts: readonly AlertShift[],
  at: { date: string; minute: number },
  ekipSubeleri: ReadonlySet<string> = new Set(),
): U[] {
  const users = accounts.filter((u) => canGetList(listBranch, u, ekipSubeleri));
  const plan = shifts.filter((s) => listBranch === null || s.branchId === listBranch);
  const yesterday = dayBefore(at.date);
  const onNow = plan.filter((s) => (s.date === at.date && s.startMin <= at.minute && at.minute < s.endMin) || (s.date === yesterday && at.minute + 24 * 60 < s.endMin));
  // Vardiyanın bildirim anına göre başı ve sonu (dün başlayan: bir gün geri)
  const rel = (s: AlertShift) => (s.date === at.date ? { start: s.startMin, end: s.endMin } : s.date === yesterday ? { start: s.startMin - 24 * 60, end: s.endMin - 24 * 60 } : null);
  const near = plan.filter((s) => {
    const r = rel(s);
    return r !== null && ((r.end <= at.minute && at.minute - r.end <= ALERT_NEAR_MIN) || (r.start > at.minute && r.start - at.minute <= ALERT_NEAR_MIN));
  });
  const today = plan.filter((s) => s.date === at.date);
  for (const group of [onNow, near, today]) {
    const ids = new Set(group.map((s) => s.userId));
    const hit = users.filter((u) => ids.has(u.id));
    if (hit.length) return hit;
  }
  return users.filter((u) => isShiftRole(u.role) && alertReaches(listBranch, u));
}
