import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { dileGore, emailKey } from "@/lib/notify-recipients";
import { schema as s, type DB } from "@/server/db";

import { adresDilleri } from "./recipients";
import { sendEmail, type EmailAttachment, type SendOptions, type SendResult } from "./resend";

/** Bir dilin iletisi */
export type DilinIletisi = { subject: string; html: string; text: string };

/** Yarım kalan çok dilli gönderimin işareti (notification_log): o dildeki alıcılara gitti, yeniden denemede atlanır */
export const DIL_ONEKI = "dil:";

const DILLER: readonly Dil[] = ["tr", "en"];

/**
 * Bir iletinin alıcılara gönderimi, herkese kendi dilinde (docs/BILDIRIMLER.md › Alıcının dili). Alıcılar dile göre
 * ayrılır; ileti dil başına bir kez kurulur, hepsi kurulduktan sonra gönderilir. Bütün alıcılar Türkçeyken tek gönderim,
 * bugünkü anahtarla.
 *
 * - Resend anahtarı: Türkçe grubunki verilen anahtar, İngilizcenin sonunda `-en` (gövdeleri farklı).
 * - Sonuç tektir: bütün diller gittiyse gitti. Biri düşerse gidenin alıcıları işaretlenir (`dil:{anahtar}:{dil}`); çağıran
 *   yeniden denediğinde yalnız almamış olan alır: dil yüzünden kimseye iki kez gitmez, kimse atlanmaz.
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
  },
  opts?: SendOptions,
): Promise<{ res: SendResult; subject: string }> {
  const dilOf = await adresDilleri(db, o.to, o.hesapsiz);
  const isaret = (dil: Dil) => `${DIL_ONEKI}${o.isaretAnahtari ?? o.idempotencyKey}:${dil}`;
  const log = s.notificationLog;
  const gidenler = o.idempotencyKey ? await db.select({ recipients: log.recipients }).from(log).where(and(inArray(log.key, DILLER.map(isaret)), eq(log.ok, true))) : [];
  const alan = new Set(gidenler.flatMap((g) => (g.recipients ?? "").split(", ").map(emailKey)));
  const gruplar = dileGore(
    o.to.filter((e) => !alan.has(emailKey(e))),
    dilOf,
  );
  const iletiler = new Map<Dil, DilinIletisi>();
  for (const { dil } of gruplar) iletiler.set(dil, await o.ileti(dil));
  const subject = (iletiler.get("tr") ?? (await o.ileti("tr"))).subject;

  const giden: (typeof gruplar)[number][] = [];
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
      if (o.belirsizGitmisSayilir && res.uncertain) giden.push(g);
      if (!hata || (o.belirsizGitmisSayilir && hata.uncertain && !res.uncertain)) hata = res;
    }
  }
  if (!hata) return { res: { ok: true, id }, subject };
  if (o.idempotencyKey) {
    for (const g of giden) {
      const recipients = g.to.join(", ");
      await db
        .insert(log)
        .values({ key: isaret(g.dil), channel: "email", subject, recipients, ok: true, branchId: o.branchId ?? null })
        .onConflictDoUpdate({ target: log.key, set: { recipients, ok: true, error: null, sentAt: new Date() } });
    }
  }
  return { res: hata, subject };
}
