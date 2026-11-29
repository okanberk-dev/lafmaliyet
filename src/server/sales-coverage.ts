import "server-only";

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import { legacyCoveragePins, SALES_COVERAGE_BRANCH_KEY, SALES_COVERAGE_KEY } from "@/lib/sales-coverage";
import { schema as s, type getDb } from "@/server/db";

/*
 * Satış listesinin kapsam kaydının yazımı (src/lib/sales-coverage.ts): Satışlar'ın yüklemesi (src/server/actions/sales.ts)
 * ve ModPOS geçmişinin içe aktarması (src/server/asilpos/modpos-gecmis.ts) aynı kuralla yazar. Sunucu eylemi dosyasında
 * duramaz ("use server" dosyasının her dışa aktarımı çağrılabilir bir uç olurdu).
 */

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Ayın satış listesinin son gününü yazar (null: ayın tamamı, ayın kaydı silinir). Tek ifadeyle (jsonb birleştirme)
 * güncellenir: iki ayın yüklemesi aynı anda birbirinin kaydını ezmez
 */
export async function setCoverage(db: Db | Tx, month: string, through: string | null) {
  await db.execute(sql`
    insert into integration_state (key, value) values (${SALES_COVERAGE_KEY}, '{}'::jsonb)
    on conflict (key) do nothing`);
  // Bozulmuş (nesne olmayan) kayıt boş nesneden başlar
  const current = sql`(case when jsonb_typeof(value) = 'object' then value else '{}'::jsonb end)`;
  await db.execute(sql`
    update integration_state
       set value = ${through ? sql`${current} || jsonb_build_object(${month}::text, ${through}::text)` : sql`${current} - ${month}::text`}, updated_at = now()
     where key = ${SALES_COVERAGE_KEY}`);
}

/**
 * Şubenin kendi kaydı (`sales.coverage.sube`, src/lib/sales-coverage.ts): ortak kayıt ayın tek kaydıdır, öteki şubenin
 * yüklemesi onu ezer. Şubeye bakan okuyucu (AsilPOS'un ModPOS dönemi ucu) bunu okur. through null: ayın tamamı (açıkça
 * yazılır: ortak kayıttan kalanı örter). Tek ifadeyle, ortak kayıtla aynı işlemde
 */
async function setBranchCoverage(db: Db | Tx, branchId: string, month: string, through: string | null) {
  await db.execute(sql`
    insert into integration_state (key, value) values (${SALES_COVERAGE_BRANCH_KEY}, '{}'::jsonb)
    on conflict (key) do nothing`);
  const root = sql`(case when jsonb_typeof(value) = 'object' then value else '{}'::jsonb end)`;
  const own = sql`(case when jsonb_typeof(value -> ${branchId}::text) = 'object' then value -> ${branchId}::text else '{}'::jsonb end)`;
  await db.execute(sql`
    update integration_state
       set value = ${root} || jsonb_build_object(${branchId}::text, ${own} || jsonb_build_object(${month}::text, ${through}::text)), updated_at = now()
     where key = ${SALES_COVERAGE_BRANCH_KEY}`);
}

/**
 * Bu kayıttan önce yüklenmiş listenin son günü yalnız ortak kayıttadır: ortak kayıt ezilmeden önce o ayda listesi olup
 * kendi kaydı olmayan öteki şubelere yazılır (src/lib/sales-coverage.ts legacyCoveragePins). Her şube tek ifadeyle ve
 * yalnız kaydı hâlâ yoksa: aynı anda yazılan kendi kaydı ezilmez
 */
async function pinLegacyCoverage(db: Db | Tx, writer: string, month: string) {
  const withLines = await db
    .selectDistinct({ branchId: s.salesLines.branchId })
    .from(s.salesLines)
    .where(and(eq(s.salesLines.month, month), ne(s.salesLines.branchId, writer)));
  if (!withLines.length) return;
  const stored = await db
    .select({ key: s.integrationState.key, value: s.integrationState.value })
    .from(s.integrationState)
    .where(inArray(s.integrationState.key, [SALES_COVERAGE_KEY, SALES_COVERAGE_BRANCH_KEY]));
  const valueOf = (key: string) => stored.find((r) => r.key === key)?.value;
  const pins = legacyCoveragePins(
    valueOf(SALES_COVERAGE_KEY),
    valueOf(SALES_COVERAGE_BRANCH_KEY),
    month,
    writer,
    withLines.map((r) => r.branchId),
  );
  for (const [branchId, through] of Object.entries(pins)) {
    await db.execute(sql`
      insert into integration_state (key, value) values (${SALES_COVERAGE_BRANCH_KEY}, '{}'::jsonb)
      on conflict (key) do nothing`);
    const root = sql`(case when jsonb_typeof(value) = 'object' then value else '{}'::jsonb end)`;
    const own = sql`(case when jsonb_typeof(value -> ${branchId}::text) = 'object' then value -> ${branchId}::text else '{}'::jsonb end)`;
    await db.execute(sql`
      update integration_state
         set value = ${root} || jsonb_build_object(${branchId}::text, ${own} || jsonb_build_object(${month}::text, ${through}::text)), updated_at = now()
       where key = ${SALES_COVERAGE_BRANCH_KEY} and (${own} -> ${month}::text) is null`);
  }
}

/**
 * Listenin son günü (null: ayın tamamı): önce eski listelerin son günü şubelerine geçer, sonra ortak kayıt ve yazan
 * şubenin kendi kaydı. Satırlarla aynı işlemde
 */
export async function writeCoverage(db: Db | Tx, branchId: string, month: string, through: string | null) {
  await pinLegacyCoverage(db, branchId, month);
  await setCoverage(db, month, through);
  await setBranchCoverage(db, branchId, month, through);
}
