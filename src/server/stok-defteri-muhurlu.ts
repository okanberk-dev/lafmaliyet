import "server-only";

import { and, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { hataKaydet, ikiDilde } from "@/lib/dil/hata";
import "@/lib/stok-hata-metin";
import {
  adminSealedListNote,
  COUNT_LEDGER_BUSY_TEXT,
  sealedPeriodOn,
  sealEndsOn,
  sealedTransferIssue,
  sealedWriteIssue,
  STAFF_SEALED_COUNT_MESSAGE,
  staffSealedListIssue,
  type SealedSpan,
} from "@/lib/stok-defteri/muhur";
import { frozenOpeningListNote } from "@/lib/stok-defteri/acilis-ekle";
import { isLockTimeout } from "@/server/closed-period";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

/**
 * Sürekli stok defterinin kilidi ve mühürlü dönemin kapısı (ST1-6 dilim 2a; tasarım docs/planlar/surekli-stok.md §9.3,
 * §10.1, §18). Hafif tutulur: kasanın imzalı ucu da kullanır (defterin okuyucusunu ve modeli içeri çekmez).
 *
 * - **Kilit:** şube başına tek anahtar (`stok-defteri:<şube>`); başlat, durdur, açılış dondurma, mühür ve elle stok hareketi
 *   (mal girişi, düzeltme, transfer, iptal) aynı şubede aynı anda işlenmez. İki şubeyi birden kilitleyen yazım (transfer ve
 *   iptali) şubeleri kimlik sırasıyla kilitler: iki yazım birbirini beklemez (kilitlenme yok). Mühür de şubesini ve dönemde
 *   transfer ettiği şubeleri aynı sırayla kilitler (`lockLedgerBranches`; transfer değerleme farkı, §18 dördüncü ön koşul).
 *   Hammadde listelerinin kilidi (src/server/ingredient-lists.ts) her zaman defter kilidinden önce alınır: "Listeye ekle" ve
 *   defterin satırlarını yazan işlemler (`ledgerGroupsIssue`; orada beklenmez).
 * - **Mühürlü:** tarih şubenin mühürlü bir dönemindeyse (saf tanım `sealedPeriodOn`) o güne yazım ve o günün kaydının iptali
 *   reddedilir: mühürlü dönem donmuştur. Denetim yazımla aynı işlemde ve kilidin içinde yeniden yapılır.
 * - **Personelin sayımı:** şubenin mühürlü bir dönemini kapatan ayın sayımını personel değiştiremez (§10.1; yönetici değiştirir,
 *   "Sayım mühürden sonra değişti" dilim 6-3).
 * - **Sayım yazımı (dilim 6-3a):** sayım, ek kalem ve listeye ekleme aynı anahtarın PAYLAŞIMLI biçimini alır
 *   (`lockLedgerForCount`): iki kişinin aynı şubedeki sayımı birbirini beklemez, mühür (özel biçim) ise açık sayım yazımlarının
 *   bitmesini bekler; mührün yazım kısmı sürerken gelen sayım kaydı en çok COUNT_LOCK_WAIT_MS bekler, süre dolarsa hiçbir şey
 *   yazmadan "yeniden kaydedin" der. Mühür hesaptan önce ve kilidin içinde sayımın damgasına (`countStamp`) bakar.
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

/**
 * Sayım yazımının defter kilidi beklemesi (ms). Kilidi özel biçimde tutanlar kısa yazımlardır (mührün yalnız yazım kısmı, mal
 * girişi, transfer); mühürle aynı süre (src/server/stok-defteri-muhur.ts LEDGER_LOCK_WAIT_MS, Dönem kapanışı 5 sn)
 */
export const COUNT_LOCK_WAIT_MS = 5_000;

/** Şubenin defter kilidinin paylaşımlı biçimi (sayım yazımı; işlem bitince bırakılır) */
export const ledgerBranchSharedLock = (branchId: string) => sql`select pg_advisory_xact_lock_shared(hashtext(${`stok-defteri:${branchId}`}))`;

/**
 * Sayım yazımının başında (işlemin İLK ifadesi; sonra kapalı ay ve mühür denetimi): şubelerin defter kilitlerinin paylaşımlı
 * biçimi, kimlik sırasıyla. Bekleme en çok `waitMs`; süre dolarsa işlem geri alınır (henüz hiçbir şey yazılmadı) ve
 * UserError(COUNT_LEDGER_BUSY_TEXT). Kilit alınınca işlemin bekleme sınırı varsayılana döner: sayım yazımının sonraki satır
 * kilitleri (aynı kalemi aynı anda kaydeden iki kişi) bugünkü gibi davranır.
 *
 * Neden paylaşımlı: ay sonu sayımı iki şubede telefondan, aynı şubede birkaç kişiyle yapılır; özel kilit onları sıraya
 * dizerdi. Paylaşımlı kilit yalnız özel tutanla (mühür, mal girişi, transfer, başlat / durdur) çakışır. Postgres'te sırada
 * bekleyen özel istek yeni paylaşımlı istekleri de arkasına alır: mühür beklerken gelen sayım kaydı mühürden sonra yazılır
 */
export async function lockLedgerForCount(tx: Pick<DB, "execute">, branchIds: readonly string[], waitMs: number = COUNT_LOCK_WAIT_MS): Promise<void> {
  const ids = [...new Set(branchIds)].sort();
  if (!ids.length) return;
  await tx.execute(sql.raw(`set local lock_timeout = '${Math.max(1, Math.round(waitMs))}ms'`));
  try {
    for (const id of ids) await tx.execute(ledgerBranchSharedLock(id));
  } catch (e) {
    if (isLockTimeout(e)) throw new UserError(COUNT_LEDGER_BUSY_TEXT);
    throw e;
  }
  await tx.execute(sql`set local lock_timeout to default`);
}

type Reader = Pick<DB, "select">;

/** Defteri açılmış (en az bir dönemi olan) şubeler, kimlik sırasıyla: listeye ekleme hepsinin sayım kilidini alır (liste ortak) */
export async function ledgerBranchIds(db: Reader): Promise<string[]> {
  const rows = await db.select({ id: s.stockLedgerPeriods.branchId }).from(s.stockLedgerPeriods).groupBy(s.stockLedgerPeriods.branchId);
  return rows.map((r) => r.id).sort();
}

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
    return hataKaydet(ikiDilde((dil) => sealedTransferIssue({ date: items[0].date, from, to }, dil)));
  }
  const item = items[first];
  const branch = await nameOf(item.branchId);
  return hataKaydet(ikiDilde((dil) => sealedWriteIssue({ date: item.date, branch, span: spans[first]!, action }, dil)));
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

/** Ayın sayımı hangi şubelerin mühürlü bir dönemini kapatıyor: şube, adı ve dönemin günleri (şube kimliği sırasıyla) */
export async function sealedClosingsOf(db: Reader, month: string): Promise<{ branchId: string; name: string; span: SealedSpan }[]> {
  const p = s.stockLedgerPeriods;
  const rows = await db
    .select({ branchId: p.branchId, name: s.branches.name, startsOn: p.startsOn })
    .from(p)
    .innerJoin(s.branches, eq(s.branches.id, p.branchId))
    .where(and(eq(p.status, "muhurlu"), eq(p.closingCountMonth, month)));
  return rows
    .map((r) => ({ branchId: r.branchId, name: r.name, span: { startsOn: r.startsOn, endsOn: sealEndsOn(month) } }))
    .sort((a, b) => (a.branchId < b.branchId ? -1 : a.branchId > b.branchId ? 1 : 0));
}

/**
 * Ay hangi şubelerin sürekli stokunun dondurulmuş açılış ayı: açık dönem bu aydan açılmış, açılışı kesinleşmiş ve önceli
 * mühürlü değil (dönem "Sürekli stoğu başlat" ile açıldı). O aya listeye eklenen kalem sayılınca Eldeki stok'taki "Açılışa
 * ekle" ile deftere geçer (docs/STOK-DEFTERI.md §10d). Önceli mühürlü dönemin açılış ayı önceki dönemin mühürlü kapanış
 * ayıdır: yönetici orada adminSealedListNote'u görür; kalem sayılınca açılışa Eldeki stok'taki Yeniden mühürle geçer
 */
export async function frozenOpeningsOf(db: Reader, month: string): Promise<{ branchId: string; name: string }[]> {
  const p = s.stockLedgerPeriods;
  const rows = await db
    .select({ branchId: p.branchId, name: s.branches.name })
    .from(p)
    .innerJoin(s.branches, eq(s.branches.id, p.branchId))
    .where(
      and(
        eq(p.status, "acik"),
        eq(p.openingCountMonth, month),
        isNotNull(p.openingLayers),
        sql`not exists (select 1 from ${s.stockLedgerPeriods} q where q.branch_id = ${p.branchId} and q.status = 'muhurlu' and q.closing_count_month = ${p.openingCountMonth})`,
      ),
    );
  return rows.sort((a, b) => (a.branchId < b.branchId ? -1 : a.branchId > b.branchId ? 1 : 0));
}

/**
 * Listeye ekleme (sayım listesi şubelerde ortak; açık soru 1, karar b): ay HERHANGİ bir şubenin mühürlü dönemini kapatıyorsa
 * personel ekleyemez (`issue`; kendi şubesi mühürlüyse STAFF_SEALED_COUNT_MESSAGE, başka şube mühürlüyse
 * staffSealedListIssue), yönetici ekler ve yanıtta uyarı görür (`note`). Ay bir şubenin dondurulmuş açılış ayıysa yönetici
 * ayrıca "Açılışa ekle" uyarısını görür (frozenOpeningsOf). Hiçbiri yoksa null'lar. Sayım kilidinin içinde çağrılır
 * (createCountItem)
 */
export async function sealedListCheck(db: Reader, role: string, month: string, branchId: string, dil: Dil = "tr"): Promise<{ issue: string | null; note: string | null }> {
  const sealed = await sealedClosingsOf(db, month);
  const names = sealed.map((x) => x.name);
  // yönetici-kapsamı: sube düzey; şube çağıranın denetlediği şube
  if (role === "admin") {
    const frozen = await frozenOpeningsOf(db, month);
    const notes = [sealed.length ? adminSealedListNote(month, names, dil) : null, frozen.length ? frozenOpeningListNote(frozen.map((x) => x.name), dil) : null].filter(
      (x): x is string => x !== null,
    );
    return { issue: null, note: notes.length ? notes.join(" ") : null };
  }
  if (!sealed.length) return { issue: null, note: null };
  if (sealed.some((x) => x.branchId === branchId)) return { issue: STAFF_SEALED_COUNT_MESSAGE, note: null };
  return { issue: hataKaydet(ikiDilde((dil) => staffSealedListIssue(month, names, dil))), note: null };
}

/**
 * Personel bu şubenin bu ayının sayımını (sayım, ek kalemler, listeye ekleme) değiştirebilir mi: ay şubenin mühürlü bir
 * dönemini kapatıyorsa hayır (yönetici elle mühürlediyse pencere 10'una dek açık olsa da kapanır; §10.1). Yöneticiye her zaman
 * null (mühürden sonra yöneticinin değişikliği dilim 6-3'ün işi)
 */
export async function staffSealedCountIssue(db: Reader, role: string, month: string, branchId: string): Promise<string | null> {
  // yönetici-kapsamı: sube düzey; şube çağıranın denetlediği şube
  if (role === "admin") return null;
  return (await sealedCountMonths(branchId, db)).includes(month) ? STAFF_SEALED_COUNT_MESSAGE : null;
}

/**
 * Şubenin sayımının damgası, `through` ayına kadar (dahil) bütün aylar: sayım satırları (malzeme, miktar, çarpan), Listede
 * olmayanlar (ad, birim, miktar, fiyat) ve listeyi belirleyen `count_from` (liste işletmede ortak; listeye ekleme geçmiş aya
 * kalem açar). Ay sonu tablosunun FIFO katmanları önceki sayımlara dayandığı için yalnız kapatan ay değil, öncekiler de
 * girer. Malzemelerin birimi ve fiyat kaynağı da girer (işletmede ortak; hammadde kaydı defter kilidini almaz): mühür modeli
 * iki kez okur (kendisi ve defterin okuyucusu), arada birim ailesi ya da su ve buz değişirse açılış ile kapanış ayrı hâllerden
 * yazılırdı. Aynı değeri yeniden kaydetmek (kişi, zaman) damgayı değiştirmez. Mühür (ve açılış dondurma, yeniden mühür)
 * hesaptan önce ve kilidin içinde bakar; değiştiyse yazmaz (hesap eski sayımla yapıldı, geçici)
 */
export async function countStamp(db: Pick<DB, "execute">, branchId: string, through: string): Promise<string> {
  const rows = (await db.execute(sql`
    select
      (select md5(coalesce(string_agg(c.month || '|' || c.ingredient_id || '|' || c.qty::text || '|' || coalesce(c.factor::text, ''), ',' order by c.month, c.ingredient_id), ''))
         from ${s.stockCounts} c where c.branch_id = ${branchId} and c.month <= ${through}) as counts,
      (select md5(coalesce(string_agg(e.month || '|' || e.id || '|' || e.name || '|' || e.unit || '|' || e.qty::text || '|' || e.unit_price::text, ',' order by e.month, e.id), ''))
         from ${s.stockExtras} e where e.branch_id = ${branchId} and e.month <= ${through}) as extras,
      (select md5(coalesce(string_agg(i.id || '|' || i.count_from, ',' order by i.id), ''))
         from ${s.ingredients} i where i.count_from is not null and i.count_from <= ${through}) as listing,
      (select md5(coalesce(string_agg(u.id || '|' || u.unit || '|' || u.price_source, ',' order by u.id), ''))
         from ${s.ingredients} u) as units
  `)) as unknown as { counts: string; extras: string; listing: string; units: string }[];
  const r = rows[0];
  return `${r.counts}:${r.extras}:${r.listing}:${r.units}`;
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
