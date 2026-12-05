import "server-only";

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";

import { sealedPeriodOn, sealedTransferIssue, sealedWriteIssue, STAFF_SEALED_COUNT_MESSAGE } from "@/lib/stok-defteri/muhur";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Sürekli stok defterinin kilidi ve mühürlü dönemin kapısı (ST1-6 dilim 2a; tasarım docs/planlar/surekli-stok.md §9.3,
 * §10.1, §18). Hafif tutulur: kasanın imzalı ucu da kullanır (defterin okuyucusunu ve modeli içeri çekmez).
 *
 * - **Kilit:** şube başına tek anahtar (`stok-defteri:<şube>`); başlat, durdur, açılış dondurma, mühür ve elle stok hareketi
 *   (mal girişi, düzeltme, transfer, iptal) aynı şubede aynı anda işlenmez. İki şubeyi birden kilitleyen yazım (transfer ve
 *   iptali) şubeleri kimlik sırasıyla kilitler: iki yazım birbirini beklemez (kilitlenme yok). Mühür de şubesini ve dönemde
 *   transfer ettiği şubeleri aynı sırayla kilitler (`lockLedgerBranches`; transfer değerleme farkı, §18 dördüncü ön koşul).
 * - **Mühürlü:** tarih şubenin mühürlü bir dönemindeyse (saf tanım `sealedPeriodOn`) o güne yazım ve o günün kaydının iptali
 *   reddedilir: mühürlü dönem donmuştur. Denetim yazımla aynı işlemde ve kilidin içinde yeniden yapılır.
 * - **Personelin sayımı:** şubenin mühürlü bir dönemini kapatan ayın sayımını personel değiştiremez (§10.1; yönetici değiştirir,
 *   "Sayım mühürden sonra değişti" dilim 6-3).
 */

/** Şubenin defter kilidi (işlem bitince bırakılır) */
export const ledgerBranchLock = (branchId: string) => sql`select pg_advisory_xact_lock(hashtext(${`stok-defteri:${branchId}`}))`;

/**
 * Şubelerin defter kilitleri, kimlik sırasıyla ve birer kez: transferde iki şube (çıkan, giren) hangi yönde olursa olsun aynı
 * sırayla kilitlenir; ters yönde aynı anda yazılan iki transfer birbirini kilitlemez
 */
export async function lockLedgerBranches(tx: Pick<DB, "execute">, branchIds: readonly string[]): Promise<void> {
  // Kilitten sonraki yeniden denetim READ COMMITTED'a dayanır: her ifade yeni anlık görüntüyle okur, kilidi bekleyen işlem mührün işlediğini görür (REPEATABLE READ'de görmezdi)
  for (const id of [...new Set(branchIds)].sort()) await tx.execute(ledgerBranchLock(id));
}

type Reader = Pick<DB, "select">;

/**
 * Tarihlerden biri şubesinin mühürlü döneminde mi: ilkinin ret iletisi (şubenin adıyla), yoksa null. `action`: yazım ya da
 * iptal. Tek tanım (`sealedPeriodOn`); dönemi açık, durdurulmuş ya da hiç dönemi olmayan şube için her zaman null.
 * `transfer`: yazım bir transferse ilk öğe çıkan, ikinci öğe giren şubedir; ret kararı aynı (bir taraf mühürlüyse), yalnız
 * iletinin metni transferin iki tarafını söyler (`sealedTransferIssue`)
 */
export async function sealedWriteCheck(
  db: Reader,
  items: readonly { branchId: string; date: string }[],
  action: "yazim" | "iptal",
  opts: { transfer?: boolean } = {},
): Promise<string | null> {
  if (!items.length) return null;
  const branchIds = [...new Set(items.map((i) => i.branchId))];
  const p = s.stockLedgerPeriods;
  const sealed = await db
    .select({ branchId: p.branchId, status: p.status, startsOn: p.startsOn, closingCountMonth: p.closingCountMonth })
    .from(p)
    .where(and(inArray(p.branchId, branchIds), eq(p.status, "muhurlu")));
  if (!sealed.length) return null;
  const spans = items.map((item) =>
    sealedPeriodOn(
      sealed.filter((r) => r.branchId === item.branchId),
      item.date,
    ),
  );
  const first = spans.findIndex((span) => span !== null);
  if (first < 0) return null;
  const nameOf = async (branchId: string) => (await db.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId)))[0]?.name ?? branchId;
  if (opts.transfer && action === "yazim" && items.length === 2) {
    const [from, to] = await Promise.all(items.map(async (item, i) => ({ branch: await nameOf(item.branchId), span: spans[i] })));
    return sealedTransferIssue({ date: items[0].date, from, to });
  }
  const item = items[first];
  return sealedWriteIssue({ date: item.date, branch: await nameOf(item.branchId), span: spans[first]!, action });
}

/** Şubenin mühürlü dönemlerini kapatan sayım ayları (personel bu ayların sayımını değiştiremez) */
export async function sealedCountMonths(branchId: string, db: Reader = getDb()): Promise<string[]> {
  const p = s.stockLedgerPeriods;
  const rows = await db
    .select({ month: p.closingCountMonth })
    .from(p)
    .where(and(eq(p.branchId, branchId), eq(p.status, "muhurlu")));
  return rows.map((r) => r.month).filter((m): m is string => m !== null);
}

/**
 * Personel bu şubenin bu ayının sayımını (sayım, ek kalemler, listeye ekleme) değiştirebilir mi: ay şubenin mühürlü bir
 * dönemini kapatıyorsa hayır (yönetici elle mühürlediyse pencere 10'una dek açık olsa da kapanır; §10.1). Yöneticiye her zaman
 * null (mühürden sonra yöneticinin değişikliği dilim 6-3'ün işi)
 */
export async function staffSealedCountIssue(db: Reader, role: string, month: string, branchId: string): Promise<string | null> {
  if (role === "admin") return null;
  return (await sealedCountMonths(branchId, db)).includes(month) ? STAFF_SEALED_COUNT_MESSAGE : null;
}

/**
 * Şubenin `[from, to]` günlerindeki elle stok hareketlerinin damgası (satır sayısı, en büyük kimlik, iptal sayısı). Satırlar
 * yalnız eklenir ve iptal edilir (silme ve gün değişikliği yok): bunlardan biri değişince damga değişir. Mühür hesaptan önce
 * ve kilidin içinde bakar; değiştiyse yazmaz (hesap eski kayıtlarla yapıldı)
 */
export async function ledgerEntriesStamp(db: Reader, branchId: string, from: string, to: string): Promise<string> {
  const e = s.stockEntries;
  const [r] = await db
    .select({
      n: sql<number>`count(*)::int`,
      max: sql<number>`coalesce(max(${e.id}), 0)::int`,
      voided: sql<number>`count(${e.voidedAt})::int`,
    })
    .from(e)
    .where(and(eq(e.branchId, branchId), gte(e.date, from), lte(e.date, to)));
  return `${r.n}:${r.max}:${r.voided}`;
}
