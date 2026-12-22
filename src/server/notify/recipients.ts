import "server-only";

import { and, arrayContained, arrayContains, arrayOverlaps, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";

import { blockReasonOf, emailKey, splitByBlocked, type BlockReason, type DroppedRecipient, type RecipientList } from "@/lib/notify-recipients";
import { CASH_REPORT_GROUP } from "@/lib/branch-settings/groups";
import { ALL_BRANCHES, type BranchScope, isKume, kumeIdleri } from "@/lib/branches";
import { kapsamKiskaci, kapsamliMi } from "@/lib/yonetici-kapsami";
import { istekTutucusu } from "@/server/auth/istek-tutucusu";
import { resolveForTills } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";

/*
 * Bildirim alıcıları ve hesaplar (denetim E-52, E-53; kurallar src/lib/notify-recipients.ts): kasa raporu e-postası,
 * sabah e-postası, bekçi uyarısı ve deneme e-postaları gönderim anında buradan geçer. Sorgular
 * küçük: listedeki adreslerin hesapları (en çok birkaç satır).
 */

/** Okuma yapan her şey: veritabanı ya da açık bir işlem */
type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Listedeki adreslerden hesabı e-posta almayanlar (personel, müdür ya da pasif): emailKey → neden. Hesapsız adres yok */
export async function blockedAccounts(db: Reader, emails: readonly string[]): Promise<Map<string, BlockReason>> {
  const keys = [...new Set(emails.map(emailKey))];
  const out = new Map<string, BlockReason>();
  if (!keys.length) return out;
  const rows = await db
    .select({ email: s.users.email, role: s.users.role, active: s.users.active })
    .from(s.users)
    .where(inArray(sql`lower(${s.users.email})`, keys));
  for (const r of rows) {
    const reason = blockReasonOf(r);
    if (reason) out.set(emailKey(r.email), reason);
  }
  return out;
}

/** blockedAccounts'un adresleri (küçük harfle) */
export async function blockedAccountEmails(db: Reader, emails: readonly string[]): Promise<string[]> {
  return [...(await blockedAccounts(db, emails)).keys()];
}

/** Gönderim anı: listeyi gidecek ve düşen adreslere ayırır (sıra korunur) */
export async function sendableRecipients(db: Reader, emails: readonly string[]): Promise<{ to: string[]; dropped: DroppedRecipient[] }> {
  return splitByBlocked(emails, await blockedAccounts(db, emails));
}

/**
 * Bildirim adresinin şube koşulu (Ödemeler ve faturalar alanının şube kipi; şube ayrımı parça 4): tek şubede o şubeye
 * bağlı ve bütün şubelerin (`branch_ids` boş) adresleri; öbür şubeye bağlı adres yok. "Tümü"de koşul yok
 */
export function recipientScopeWhere(scope: BranchScope): SQL | undefined {
  // Şubelerle sınırlı yönetici (kıskaç, K20): yalnız şubelerinin hepsi onun kümesinde olan adres. Şubesi yazılmamış (firmaya
  // giden) adres ve başka şubeye de bağlı adres ona görünmez
  const kisi = istekTutucusu()?.kisi;
  const k = kapsamKiskaci(scope, kisi);
  const adres = s.notificationRecipients.branchIds;
  if (kisi && kapsamliMi(kisi)) {
    const ids = isKume(k) ? kumeIdleri(k) : [k];
    return ids.length ? and(sql`cardinality(${adres}) > 0`, arrayContained(adres, [...kisi.subeKapsami!]), arrayOverlaps(adres, ids)) : sql`false`;
  }
  // yönetici-kapsamı: sube kıskaçtan geçmiş kapsam
  if (k === ALL_BRANCHES) return undefined;
  return or(sql`cardinality(${adres}) = 0`, arrayContains(adres, [k]));
}

/** Ödemeler › Bildirim adresleri: kapsamın adresleri (recipientScopeWhere), eklenme sırasıyla */
export async function loadRecipientsInScope(db: Reader, scope: BranchScope) {
  return db.select().from(s.notificationRecipients).where(recipientScopeWhere(scope)).orderBy(asc(s.notificationRecipients.createdAt));
}

/** Etkin bildirim adresleri (sabah e-postası, bekçi uyarısı, deneme): eklenme sırasıyla */
export async function activeDigestEmails(db: Reader = getDb()): Promise<string[]> {
  return (await activeDigestRecipients(db)).map((r) => r.email);
}

/** Etkin bildirim adresleri ve şubeleri (boş = bütün şubeler; sabah e-postası şubeye bağlı adrese ayrı gider) */
export async function activeDigestRecipients(db: Reader = getDb()): Promise<{ email: string; branchIds: string[] }[]> {
  return db
    .select({ email: s.notificationRecipients.email, branchIds: s.notificationRecipients.branchIds })
    .from(s.notificationRecipients)
    .where(eq(s.notificationRecipients.active, true))
    .orderBy(s.notificationRecipients.createdAt);
}

/**
 * Açık şubelerin kasa raporu alıcıları tek listede (şube başına ayar; "aynı" şubeler aynı listeyi verir, adres bir kez).
 * `all`: e-postası kapalı şubenin listesi de (açılınca giderdi); değilse yalnız e-postası açık şubelerinki
 */
async function cashRecipientLists(db: Reader, o: { all: boolean }): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of (await resolveForTills(CASH_REPORT_GROUP, db)).values()) {
    if (!o.all && !r.value.emailEnabled) continue;
    for (const e of r.value.recipients) {
      if (seen.has(emailKey(e))) continue;
      seen.add(emailKey(e));
      out.push(e);
    }
  }
  return out;
}

/**
 * Adres hangi listelerde: herhangi bir şubenin kasa raporu alıcıları (e-posta kapalı olsa da: açılınca giderdi),
 * sabah e-postasının bildirim adresleri (duraklatılmış satır da: açılınca giderdi). Büyük-küçük harf fark etmez.
 */
export async function listsWithEmail(email: string, db: Reader = getDb()): Promise<RecipientList[]> {
  const key = emailKey(email);
  const [cash, digest] = await Promise.all([
    cashRecipientLists(db, { all: true }),
    db
      .select({ id: s.notificationRecipients.id })
      .from(s.notificationRecipients)
      .where(eq(sql`lower(${s.notificationRecipients.email})`, key))
      .limit(1),
  ]);
  const out: RecipientList[] = [];
  if (cash.some((e) => emailKey(e) === key)) out.push("cash");
  if (digest.length) out.push("digest");
  return out;
}

/**
 * Zil ve ayar ekranları: listelerde duran ama gönderimde düşen adresler. Kasa listesi açık şubelerin, yalnız e-postası
 * açık olanların (kapalıyken zaten gitmiyor), bildirim adresleri yalnız etkin olanlar (duraklatılan bilerek kapalı).
 */
export async function blockedRecipientsNow(db: Reader = getDb()): Promise<Record<RecipientList, DroppedRecipient[]>> {
  const [cashList, digest] = await Promise.all([cashRecipientLists(db, { all: false }), activeDigestEmails(db)]);
  const blocked = await blockedAccounts(db, [...cashList, ...digest]);
  return { cash: splitByBlocked(cashList, blocked).dropped, digest: splitByBlocked(digest, blocked).dropped };
}
