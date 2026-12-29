import "server-only";

import { and, eq, inArray, like, notLike } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { dileGore, emailKey } from "@/lib/notify-recipients";
import { schema as s, type DB } from "@/server/db";

import { adresDilleri } from "./recipients";
import { sendEmail, type EmailAttachment, type SendOptions, type SendResult } from "./resend";

/** Bir dilin iletisi */
export type DilinIletisi = { subject: string; html: string; text: string };

/** Yarım kalan çok dilli gönderimin işareti (notification_log): o dildeki alıcılara gitti, yeniden denemede atlanır */
export const DIL_ONEKI = "dil:";

/** Kalem kalem işaret: `dil:kalem:<gün>:<an>:<kalem>` (kalemler günden güne değişen iletiler: sabah e-postası, sistem uyarısı) */
export const KALEM_ONEKI = `${DIL_ONEKI}kalem:`;

const DILLER: readonly Dil[] = ["tr", "en"];

/** Adresin aldığı kalem: günü ve işaretin yazıldığı an */
export type Alindi = { gun: string; an: Date };
/** Adres (emailKey) → aldığı kalemler. Yalnız yarım kalmış gönderimlerinki; herkese giden kalem kendi anahtarıyla günlükte */
export type Alinanlar = ReadonlyMap<string, ReadonlyMap<string, Alindi>>;

/**
 * Bir dili düşmüş gönderimlerin kalemlerini alanlar. Kalemin anahtarı herkese gidene kadar günlüğe yazılmaz; ertesi gün
 * iletinin kalemleri değişmiş olabilir (yeni kalem eklenir), bu yüzden "kime gitti" iletiye değil kaleme bakar.
 */
export async function alinanKalemler(db: DB): Promise<Alinanlar> {
  const log = s.notificationLog;
  const rows = await db
    .select({ key: log.key, recipients: log.recipients, an: log.sentAt })
    .from(log)
    .where(and(like(log.key, `${KALEM_ONEKI}%`), eq(log.ok, true)))
    .orderBy(log.sentAt);
  const alinan = new Map<string, Map<string, Alindi>>();
  for (const r of rows) {
    const m = /^(\d{4}-\d\d-\d\d):\d+:(.+)$/.exec(r.key.slice(KALEM_ONEKI.length));
    if (!m) continue;
    for (const e of (r.recipients ?? "").split(", ").filter(Boolean).map(emailKey)) {
      if (!alinan.has(e)) alinan.set(e, new Map());
      alinan.get(e)!.set(m[2], { gun: m[1], an: r.an });
    }
  }
  return alinan;
}

/** Yarım kalan gönderimin kalemlerini alan adresleri işaretler */
export async function kalemleriIsaretle(db: DB, gun: string, kalemler: readonly { kalem: string; subject: string; to: readonly string[] }[]): Promise<void> {
  const rows = kalemler.filter((k) => k.to.length).map((k) => ({ key: `${KALEM_ONEKI}${gun}:${Date.now()}:${k.kalem}`, subject: k.subject, recipients: [...new Set(k.to)].join(", "), ok: true }));
  if (rows.length) await db.insert(s.notificationLog).values(rows).onConflictDoNothing();
}

/**
 * Alıcılar, bu iletinin kalemlerinden hangilerini almış olduklarına göre (`gitmis`: aldıkları). İşaret yokken tek bölüm:
 * bütün alıcılar, bugünkü sırayla. `imza`: bölümün ayırt edicisi (işaretsizde ""), Resend anahtarının tohumuna girer
 */
export function kalemeGore(to: readonly string[], kalemler: readonly string[], alinan: Alinanlar): { to: string[]; gitmis: Map<string, Alindi>; imza: string }[] {
  const bolumler = new Map<string, { to: string[]; gitmis: Map<string, Alindi>; imza: string }>();
  for (const e of to) {
    const aldigi = alinan.get(emailKey(e));
    const gitmis = new Map(kalemler.flatMap((k) => (aldigi?.has(k) ? [[k, aldigi.get(k)!] as const] : [])));
    const imza = [...gitmis].map(([k, a]) => `${k}@${a.an.getTime()}`).join("|");
    if (!bolumler.has(imza)) bolumler.set(imza, { to: [], gitmis, imza });
    bolumler.get(imza)!.to.push(e);
  }
  return [...bolumler.values()];
}

/**
 * Kalemleri gönderilmek üzere olan ileti: `dil:belki:<gün>:<iletinin anahtarı>:<kalem>`. Gönderimden hemen önce yazılır, sonucu
 * günlüğe geçince silinir. Kalan satır "gitmiş olabilir" demektir (yanıt gelmedi ya da günlük yazılırken veritabanı kapandı): o
 * gün aynı kalem başka bir iletiyle yinelenmez, ertesi gün satıra bakılmaz ve kalem yeniden söylenir (kaybolmaz)
 */
const BELKI_ONEKI = `${DIL_ONEKI}belki:`;
const belkiOneki = (gun: string, anahtar: string) => `${BELKI_ONEKI}${gun}:${anahtar}:`;

/** Bugün gönderilmeye başlanıp sonucu günlüğe geçmemiş kalemler; `anahtar`: hangi iletiyle */
export async function belkiGidenler(db: DB, gun: string): Promise<{ anahtar: string; kalem: string; to: string[]; an: Date }[]> {
  const log = s.notificationLog;
  const onek = `${BELKI_ONEKI}${gun}:`;
  const rows = await db.select({ key: log.key, recipients: log.recipients, an: log.sentAt }).from(log).where(like(log.key, `${onek}%`)).orderBy(log.sentAt);
  return rows.map((r) => {
    const [anahtar, ...kalem] = r.key.slice(onek.length).split(":");
    return { anahtar, kalem: kalem.join(":"), to: (r.recipients ?? "").split(", ").filter(Boolean).map(emailKey), an: r.an };
  });
}

/** Gönderimden hemen önce. Yazılamazsa (veritabanı kapandı ya da taşınırken salt okunur) hata fırlar, ileti gönderilmez */
export async function belkiYaz(db: DB, gun: string, anahtar: string, kalemler: readonly string[], ileti: { subject: string; to: readonly string[] }): Promise<void> {
  // Yalnız anahtarsız kutu taşıyan ileti (onay bekleyenler): yinelenmesi durdurulacak kalem yok
  if (!kalemler.length) return;
  const recipients = ileti.to.join(", ");
  const sentAt = new Date();
  await db
    .insert(s.notificationLog)
    .values(kalemler.map((kalem) => ({ key: `${belkiOneki(gun, anahtar)}${kalem}`, subject: ileti.subject, recipients, ok: true, sentAt })))
    .onConflictDoUpdate({ target: s.notificationLog.key, set: { recipients, sentAt } });
}

/** İletinin sonucu belli: yalnız `to` almış olabilir (kesin geri çevrilen dil çıkar); kimse yoksa satır silinir */
export async function belkiKalsin(db: DB, gun: string, anahtar: string, to: readonly string[]): Promise<void> {
  const satirlar = like(s.notificationLog.key, `${belkiOneki(gun, anahtar)}%`);
  if (to.length) await db.update(s.notificationLog).set({ recipients: to.join(", ") }).where(satirlar);
  else await db.delete(s.notificationLog).where(satirlar);
}

/** Önceki günlerin satırları: artık hiçbir gönderimi durdurmaz */
export async function eskiBelkileriSil(db: DB, bugun: string): Promise<void> {
  await db.delete(s.notificationLog).where(and(like(s.notificationLog.key, `${BELKI_ONEKI}%`), notLike(s.notificationLog.key, `${BELKI_ONEKI}${bugun}:%`)));
}

const isaretKaydi = (anahtar: string, dil: Dil) => `${DIL_ONEKI}${anahtar}:${dil}`;

/** Anahtarın işaretlileri (emailKey): o ileti daha önce ulaşmış adresler */
export async function isaretliler(db: DB, anahtar: string): Promise<Set<string>> {
  const log = s.notificationLog;
  const rows = await db.select({ recipients: log.recipients }).from(log).where(and(inArray(log.key, DILLER.map((dil) => isaretKaydi(anahtar, dil))), eq(log.ok, true)));
  return new Set(rows.flatMap((r) => (r.recipients ?? "").split(", ").filter(Boolean).map(emailKey)));
}

/** İleti bu dillerdeki adreslere ulaştı: `dil:{anahtar}:{dil}`. Önceki işaretliler kalır */
export async function dilleriIsaretle(db: DB, anahtar: string, gidenler: readonly { dil: Dil; to: readonly string[] }[], o: { subject: string; branchId?: string | null }): Promise<void> {
  const log = s.notificationLog;
  for (const g of gidenler) {
    const key = isaretKaydi(anahtar, g.dil);
    const [once] = await db.select({ recipients: log.recipients }).from(log).where(eq(log.key, key));
    const recipients = [...new Map([...(once?.recipients ?? "").split(", ").filter(Boolean), ...g.to].map((e) => [emailKey(e), e])).values()].join(", ");
    const sentAt = new Date();
    await db
      .insert(log)
      .values({ key, channel: "email", subject: o.subject, recipients, ok: true, branchId: o.branchId ?? null, sentAt })
      .onConflictDoUpdate({ target: log.key, set: { subject: o.subject, recipients, ok: true, error: null, sentAt } });
  }
}

/**
 * Bir iletinin alıcılara gönderimi, herkese kendi dilinde (docs/BILDIRIMLER.md › Alıcının dili). Alıcılar dile göre
 * ayrılır; ileti dil başına bir kez kurulur, hepsi kurulduktan sonra gönderilir. Bütün alıcılar Türkçeyken tek gönderim,
 * bugünkü anahtarla.
 *
 * - Resend anahtarı: Türkçe grubunki verilen anahtar, İngilizcenin sonunda `-en` (gövdeleri farklı).
 * - Sonuç tektir: bütün diller gittiyse gitti. Biri düşerse gidenin alıcıları işaretlenir (`dil:{anahtar}:{dil}`); çağıran
 *   yeniden denediğinde yalnız almamış olan alır: dil yüzünden kimseye iki kez gitmez, kimse atlanmaz.
 * - `alanlar`: ileti ulaşan adresler (daha önce işaretlenenler dahil); hepsi gittiyse alıcıların tamamı.
 * - `gidenler`: yalnız bu çağrıda ulaşılanlar, dil dil. `belirsizler`: gitmiş olabilen adresler (yanıt gelmedi).
 * - `sahiplen`: ileti kurulduktan sonra, ilk gönderimden hemen önce çağrılır; bu iş bittikten sonra gönderime kadar veritabanı
 *   okunmaz. Hata atarsa ya da false dönerse (`sahip` false: ileti başka çalışmanın) hiçbir şey gönderilmemiştir.
 * - `subject`: kaydın konusu, dilden bağımsız olarak iletinin Türkçe konusu (sonraki gönderimler konudan okur).
 */
export async function dileGoreGonder(
  db: DB,
  o: {
    from: string;
    to: readonly string[];
    /** Panelde hesabı olmayan adresin dili (şubenin iletisinde şubenin dili) */
    hesapsiz: Dil;
    ileti: (dil: Dil) => DilinIletisi | Promise<DilinIletisi>;
    attachments?: EmailAttachment[];
    /** Verilmezse (deneme e-postası) anahtarsız ve işaretsiz gider */
    idempotencyKey?: string;
    /** Yarım gönderimin işaretinin anahtarı; verilmezse `idempotencyKey` (o anahtar denemeden denemeye değişiyorsa verilir) */
    isaretAnahtari?: string;
    /** Belirsiz kalan gönderim gitmiş sayılır ve yeniden denenmez (haftalık özet): açıkça reddedilen dil varsa sonuç onunki */
    belirsizGitmisSayilir?: boolean;
    branchId?: string | null;
    sahiplen?: (subject: string) => Promise<boolean>;
  },
  opts?: SendOptions,
): Promise<{ res: SendResult; subject: string; alanlar: string[]; gidenler: { dil: Dil; to: string[] }[]; belirsizler: string[]; sahip: boolean }> {
  const dilOf = await adresDilleri(db, o.to, o.hesapsiz);
  const isaret = o.isaretAnahtari ?? o.idempotencyKey;
  const alan = o.idempotencyKey ? await isaretliler(db, isaret!) : new Set<string>();
  const gruplar = dileGore(
    o.to.filter((e) => !alan.has(emailKey(e))),
    dilOf,
  );
  const iletiler = new Map<Dil, DilinIletisi>();
  for (const { dil } of gruplar) iletiler.set(dil, await o.ileti(dil));
  const subject = (iletiler.get("tr") ?? (await o.ileti("tr"))).subject;

  if (o.sahiplen && !(await o.sahiplen(subject))) return { res: { ok: true, id: null }, subject, alanlar: [], gidenler: [], belirsizler: [], sahip: false };

  const giden: (typeof gruplar)[number][] = [];
  const belirsizler: string[] = [];
  let id: string | null = null;
  let hata: Extract<SendResult, { ok: false }> | null = null;
  for (const g of gruplar) {
    const res = await sendEmail(
      {
        from: o.from,
        to: g.to,
        ...iletiler.get(g.dil)!,
        ...(o.attachments?.length ? { attachments: o.attachments } : {}),
        ...(o.idempotencyKey ? { idempotencyKey: g.dil === "tr" ? o.idempotencyKey : `${o.idempotencyKey}-${g.dil}` } : {}),
      },
      opts,
    );
    if (res.ok) {
      id ??= res.id;
      giden.push(g);
    } else {
      if (res.uncertain) belirsizler.push(...g.to);
      if (o.belirsizGitmisSayilir && res.uncertain) giden.push(g);
      if (!hata || (o.belirsizGitmisSayilir && hata.uncertain && !res.uncertain)) hata = res;
    }
  }
  if (!hata) return { res: { ok: true, id }, subject, alanlar: [...o.to], gidenler: giden, belirsizler, sahip: true };
  if (o.idempotencyKey) await dilleriIsaretle(db, isaret!, giden, { subject, branchId: o.branchId });
  return { res: hata, subject, alanlar: [...o.to.filter((e) => alan.has(emailKey(e))), ...giden.flatMap((g) => g.to)], gidenler: giden, belirsizler, sahip: true };
}
