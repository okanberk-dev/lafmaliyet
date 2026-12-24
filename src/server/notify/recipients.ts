import "server-only";

import { and, arrayContained, arrayContains, arrayOverlaps, asc, eq, inArray, or, sql, type SQL } from "drizzle-orm";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import { aliciRetNedeni, digestGroups, emailKey, RECIPIENT_LISTS, splitByBlocked, type AliciHedefi, type AliciHesabi, type BlockReason, type DigestGroup, type DroppedRecipient, type RecipientList } from "@/lib/notify-recipients";
import { CASH_REPORT_GROUP } from "@/lib/branch-settings/groups";
import { VARSAYILAN_DIL, type Dil } from "@/lib/dil";
import { ALL_BRANCHES, type BranchRow, type BranchScope, isKume, kumeIdleri, tillBranches } from "@/lib/branches";
import { kapsamKiskaci, kapsamliHesapMi, kapsamliMi, oturumKapsami, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import { istekTutucusu } from "@/server/auth/istek-tutucusu";
import { resolveForTills } from "@/server/branch-settings";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { iletiDilleriOf } from "@/server/dil";
import { kapsamliKisiOf, satirGorunur } from "@/server/kapsam-kosulu";

/*
 * Bildirim alıcıları ve hesaplar (denetim E-52, E-53; kurallar src/lib/notify-recipients.ts): kasa raporu e-postası,
 * sabah e-postası, bekçi uyarısı ve deneme e-postaları gönderim anında buradan geçer. Sorgular
 * küçük: listedeki adreslerin hesapları (en çok birkaç satır).
 */

/** Okuma yapan her şey: veritabanı ya da açık bir işlem */
type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * Listedeki adreslerin hesapları (emailKey → hesap); hesapsız adres yok. Şubelerle sınırlı yönetici varsa (docs/ROLLER.md)
 * kapsamı ikinci sorguyla; yokken tek sorgu
 */
async function aliciHesaplari(db: Reader, emails: readonly string[]): Promise<Map<string, AliciHesabi>> {
  const keys = [...new Set(emails.map(emailKey))];
  const out = new Map<string, AliciHesabi>();
  if (!keys.length) return out;
  const rows = await db
    .select({ id: s.users.id, email: s.users.email, role: s.users.role, active: s.users.active, branchScoped: s.users.branchScoped })
    .from(s.users)
    .where(inArray(sql`lower(${s.users.email})`, keys));
  const hesapOf = (r: (typeof rows)[number]) => ({ role: r.role, branchScoped: r.branchScoped, asil: isAnaAdmin(r) });
  const sinirli = rows.filter((r) => kapsamliHesapMi(hesapOf(r)));
  const kapsamOf = new Map<number, KapsamKisisi>();
  if (sinirli.length) {
    const [satirlar, kutuk] = await Promise.all([
      db.select({ userId: s.userBranchScopes.userId, branchId: s.userBranchScopes.branchId }).from(s.userBranchScopes).where(inArray(s.userBranchScopes.userId, sinirli.map((r) => r.id))),
      // yönetici-kapsamı: tam-kutuk adresin hesabının kapsamı isteğin kişisine göre değişmez
      listBranchesTam(db as DB),
    ]);
    for (const r of sinirli) {
      const onun = new Set(satirlar.filter((x) => x.userId === r.id).map((x) => x.branchId));
      kapsamOf.set(r.id, { role: r.role, ...oturumKapsami(hesapOf(r), kutuk.map((b) => ({ ...b, kapsamda: onun.has(b.id) })))! });
    }
  }
  for (const r of rows) out.set(emailKey(r.email), { role: r.role, active: r.active, kapsam: kapsamOf.get(r.id) ?? null });
  return out;
}

/**
 * Adreslerin e-posta dili (docs/BILDIRIMLER.md › Alıcının dili): hesabı olan adres hesabın dilinde (`iletiDilleriOf`), hesapsız
 * adres `hesapsiz` dilinde: yalnız bir şubeyi anlatan e-postada şubenin dili, işletme geneli e-postada Türkçe
 */
export async function adresDilleri(db: Reader, emails: readonly string[], hesapsiz: Dil = VARSAYILAN_DIL): Promise<(email: string) => Dil> {
  const keys = [...new Set(emails.map(emailKey))];
  if (!keys.length) return () => hesapsiz;
  const rows = await db.select({ id: s.users.id, email: s.users.email }).from(s.users).where(inArray(sql`lower(${s.users.email})`, keys));
  const diller = await iletiDilleriOf(rows.map((r) => r.id), db);
  const adres = new Map(rows.map((r) => [emailKey(r.email), diller.get(r.id)]));
  return (email) => adres.get(emailKey(email)) ?? hesapsiz;
}

/** E-postanın hedefi: bütün adresler için bir, ya da adrese göre (sabah özetinin firma grubunda adresin kendi şubeleri) */
export type HedefOf = AliciHedefi | ((email: string) => AliciHedefi);

/**
 * Listedeki adreslerden hesabı bu e-postayı almayanlar: emailKey → neden (personel, müdür ya da pasif; e-posta onun şubelerinin
 * dışını da taşıyorsa şubelerle sınırlı yönetici). Hesapsız adres yok. `hedef` verilmezse e-posta bütün işletmenindir (firma)
 */
export async function blockedAccounts(db: Reader, emails: readonly string[], hedef: HedefOf = "firma"): Promise<Map<string, BlockReason>> {
  const hesaplar = await aliciHesaplari(db, emails);
  const out = new Map<string, BlockReason>();
  for (const e of emails) {
    const reason = aliciRetNedeni(hesaplar.get(emailKey(e)), typeof hedef === "function" ? hedef(e) : hedef);
    if (reason) out.set(emailKey(e), reason);
  }
  return out;
}

/** blockedAccounts'un adresleri (küçük harfle) */
export async function blockedAccountEmails(db: Reader, emails: readonly string[]): Promise<string[]> {
  return [...(await blockedAccounts(db, emails)).keys()];
}

/** Gönderim anı: listeyi gidecek ve düşen adreslere ayırır (sıra korunur). `hedef`: e-postanın içeriği (blockedAccounts) */
export async function sendableRecipients(db: Reader, emails: readonly string[], hedef: HedefOf = "firma"): Promise<{ to: string[]; dropped: DroppedRecipient[] }> {
  return splitByBlocked(emails, await blockedAccounts(db, emails, hedef));
}

/** Şubelerle sınırlı yöneticinin bu listedeki adresleri: emailKey → kapsamı (sabah özetinin grupları, adres eklemek) */
export async function sinirliAdresler(db: Reader, emails: readonly string[]): Promise<Map<string, KapsamKisisi>> {
  return new Map([...(await aliciHesaplari(db, emails))].flatMap(([k, h]) => (h.kapsam ? [[k, h.kapsam] as const] : [])));
}

/**
 * Şubelerle sınırlı yöneticinin adresi hesabından ayrılıyor (hesap siliniyor ya da giriş e-postası değişiyor; docs/BILDIRIMLER.md):
 * gönderim adresi artık hesaba bakarak süzemez. Yazımla aynı işlemde ve hesaptan ÖNCE çağrılır: onun şubelerinden fazlasına
 * yazılı bildirim adresi (şubesiz ya da başka şubeli) kapatılır, işletme geneli onun değilse kendi şubelerinin adresi yalnız
 * o şubelerin e-postasını almaya devam eder (`branch_only`). `sinirli`: adres sınırlı bir yöneticinindi; `kapandi`: satır kapatıldı
 */
export async function sinirliAdresiKapat(tx: Exclude<Reader, DB>, email: string): Promise<{ sinirli: boolean; kapandi: boolean }> {
  const kisi = (await sinirliAdresler(tx, [email])).get(emailKey(email));
  if (!kisi) return { sinirli: false, kapandi: false };
  const adres = s.notificationRecipients;
  const satirlar = await tx.select({ id: adres.id, active: adres.active, branchIds: adres.branchIds }).from(adres).where(eq(sql`lower(${adres.email})`, emailKey(email))).for("update");
  let kapandi = false;
  for (const r of satirlar) {
    if (!r.branchIds.length || r.branchIds.some((id) => !kisi.subeKapsami!.includes(id))) {
      if (!r.active) continue;
      await tx.update(adres).set({ active: false }).where(eq(adres.id, r.id));
      kapandi = true;
    } else if (!kisi.anaIsletme) await tx.update(adres).set({ branchOnly: true }).where(eq(adres.id, r.id));
  }
  return { sinirli: true, kapandi };
}

/** Şubelerle sınırlı yöneticinin adresinin, şubelerinden fazlasını taşıdığı için e-posta almadığı listeler (açık olanlar) */
export async function kapsamDisiListeler(email: string): Promise<RecipientList[]> {
  const dusen = await blockedRecipientsNow();
  return RECIPIENT_LISTS.filter((l) => dusen[l].some((d) => d.reason === "kapsamli" && emailKey(d.email) === emailKey(email)));
}

/**
 * Bildirim adresinin sabah e-postasının hedefi: şubesi yazılmamışsa firmanın; değilse yazılı kasaların (kapanmış ya da silinmiş
 * şube sayılmaz). `kutuk`: süzülmemiş kütük
 */
export function adresHedefi(branchIds: readonly string[], kutuk: readonly BranchRow[]): AliciHedefi {
  if (!branchIds.length) return "firma";
  const acik = tillBranches(kutuk).filter((t) => branchIds.includes(t.id));
  return { subeler: acik.length ? acik.map((t) => t.id) : branchIds };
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

/**
 * Bütün işletmenin e-postasının etkin adresleri (sistem uyarısı, deneme): eklenme sırasıyla. İşletme geneli onun olmayan sınırlı
 * yöneticinin yazdığı adres (`branchOnly`) yok: ona yalnız şubelerinin sabah e-postası gider
 */
export async function activeDigestEmails(db: Reader = getDb()): Promise<string[]> {
  return (await activeDigestRecipients(db)).filter((r) => !r.branchOnly).map((r) => r.email);
}

/**
 * Sabah e-postasının alıcı grupları, gönderimin ve önizlemenin ortak kuralı (digestGroups): işletme geneli onun olmayan, şubelerle
 * sınırlı yöneticinin hesabının adresi de satırın `branchOnly`si gibi yalnız şubelerinin e-postasını alır
 */
export async function sabahGruplari(db: Reader, rows: Awaited<ReturnType<typeof activeDigestRecipients>>, tills: readonly { id: string }[], yabanciKasaVar: boolean): Promise<DigestGroup[]> {
  const sinirli = await sinirliAdresler(db, rows.map((r) => r.email));
  return digestGroups(rows, tills, { yabanciKasaVar, yalnizSube: (e) => sinirli.get(emailKey(e))?.anaIsletme === false });
}

/**
 * Etkin bildirim adresleri ve şubeleri (boş = bütün şubeler; sabah e-postası şubeye bağlı adrese ayrı gider). `branchOnly`:
 * adresi işletme geneli onun olmayan sınırlı yönetici yazdı, yalnız şubelerinin e-postası gider
 */
export async function activeDigestRecipients(db: Reader = getDb()): Promise<{ email: string; branchIds: string[]; branchOnly?: true }[]> {
  const rows = await db
    .select({ email: s.notificationRecipients.email, branchIds: s.notificationRecipients.branchIds, branchOnly: s.notificationRecipients.branchOnly })
    .from(s.notificationRecipients)
    .where(eq(s.notificationRecipients.active, true))
    .orderBy(s.notificationRecipients.createdAt);
  return rows.map(({ branchOnly, ...r }) => (branchOnly ? { ...r, branchOnly } : r));
}

/**
 * Açık şubelerin kasa raporu alıcıları tek listede (şube başına ayar; "aynı" şubeler aynı listeyi verir, adres bir kez).
 * `all`: e-postası kapalı şubenin listesi de (açılınca giderdi); değilse yalnız e-postası açık şubelerinki. `gorunen`: yalnız
 * isteğin kişisinin gördüğü şubelerinki (şubelerle sınırlı yönetici; öbür hesaplarda hepsi)
 */
async function cashRecipientLists(db: Reader, o: { all: boolean; gorunen?: boolean }): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const [subeId, r] of await resolveForTills(CASH_REPORT_GROUP, db)) {
    if (o.gorunen && !satirGorunur(subeId)) continue;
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
 * `gorunen`: isteğin kişisi şubelerle sınırlı yöneticiyse yalnız onun gördüğü adresler (recipientScopeWhere) ve onun
 * kasalarının listeleri: adresin başka şubenin ya da firmanın listesinde olduğu ona söylenmez
 */
export async function listsWithEmail(email: string, db: Reader = getDb(), o: { gorunen?: boolean } = {}): Promise<RecipientList[]> {
  const key = emailKey(email);
  const [cash, digest] = await Promise.all([
    cashRecipientLists(db, { all: true, gorunen: o.gorunen }),
    db
      .select({ id: s.notificationRecipients.id })
      .from(s.notificationRecipients)
      .where(and(eq(sql`lower(${s.notificationRecipients.email})`, key), o.gorunen ? recipientScopeWhere(ALL_BRANCHES) : undefined))
      .limit(1),
  ]);
  const out: RecipientList[] = [];
  if (cash.some((e) => emailKey(e) === key)) out.push("cash");
  if (digest.length) out.push("digest");
  return out;
}

/**
 * Zil ve ayar ekranları: listelerde duran ama gönderimde düşen adresler. Kasa listesi açık şubelerin, yalnız e-postası
 * açık olanların (kapalıyken zaten gitmiyor), bildirim adresleri yalnız etkin olanlar (duraklatılan bilerek kapalı). Şubelerle
 * sınırlı yöneticinin isteğinde yalnız onun kasalarının listeleri ve onun gördüğü adresler (recipientScopeWhere).
 */
export async function blockedRecipientsNow(db: Reader = getDb()): Promise<Record<RecipientList, DroppedRecipient[]>> {
  const [kasaListeleri, digest, kutuk] = await Promise.all([
    resolveForTills(CASH_REPORT_GROUP, db),
    db
      .select({ email: s.notificationRecipients.email, branchIds: s.notificationRecipients.branchIds })
      .from(s.notificationRecipients)
      .where(and(eq(s.notificationRecipients.active, true), recipientScopeWhere(ALL_BRANCHES)))
      .orderBy(s.notificationRecipients.createdAt),
    // Adresin e-postasının grubu bütün kasalardan kurulur. Zil kütüğü tek okumadan alır (tekKutukle); süzülmüşse tamamı okunur
    // yönetici-kapsamı: tam-kutuk yalnız kasa kimlikleri; ad gösterilmez
    kapsamliKisiOf() ? listBranchesTam(db as DB) : listBranches(db as DB),
  ]);
  const kasa = [...kasaListeleri].flatMap(([subeId, r]) => (r.value.emailEnabled && satirGorunur(subeId) ? r.value.recipients.map((email) => ({ email, subeId })) : []));
  const hesaplar = await aliciHesaplari(db, [...kasa, ...digest].map((x) => x.email));
  const dusen = (satirlar: readonly { email: string; hedef: AliciHedefi }[]): DroppedRecipient[] => {
    const out = new Map<string, DroppedRecipient>();
    for (const { email, hedef } of satirlar) {
      const reason = aliciRetNedeni(hesaplar.get(emailKey(email)), hedef);
      if (reason && !out.has(emailKey(email))) out.set(emailKey(email), { email, reason });
    }
    return [...out.values()];
  };
  return {
    cash: dusen(kasa.map((x) => ({ email: x.email, hedef: { subeler: [x.subeId] } }))),
    digest: dusen(digest.map((x) => ({ email: x.email, hedef: adresHedefi(x.branchIds, kutuk) }))),
  };
}
