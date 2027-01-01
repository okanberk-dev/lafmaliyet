// Silinenler'deki şubeyi kalıcı silme, gerçek Postgres'te (docs/SUBE.md › Kalıcı silme; src/server/sube-kalici-silme.ts,
// src/server/actions/branches.ts purgePreview, purgeBranch).
// - Kapsam kilidi (pg_catalog): şubeye yabancı anahtar veren ya da şube sütunu taşıyan her tablo ve silinen tablolara
//   yabancı anahtar veren her bağ kurallarda; her kural veritabanında var; kısıtlı çocuk ebeveyninden önce silinir.
// - Dolu bir şube kalıcı silinir: şubenin satırı kalmaz; Tuzla'nın ve Marina'nın satırları (ve şubesiz satırlar) bayt bayt
//   aynı (md5); personel hesabı pasif ve şubesiz, tedarikçinin varsayılanı boş, bildirim alıcısının listesi daralır (boşalan
//   alıcı pasif), işlem geçmişinin şubesi boşalır.
// - Şubenin durum kayıtları (integration_state: Paraşüt oturumu, kasa kaydı, ilk personelin PIN'i …) ve yabancı anahtarsız
//   satırları da silinir, aynı kimlikle açılan şube devralmaz; öbür şubelerin ve işletmenin durumu aynı kalır.
// - Şubenin kayıtlarına bağlı, başka bağı kalmayan fotoğraflar bırakılır (7 gün); başka şubenin, işletme genelinin, Cari'nin
//   kaydına bağlı ya da bekleyen istekte tutulan fotoğraf aynı kalır; AsilPOS gün sonunun rapor bekleyen fotoğrafı da
//   şubenin kaydıdır. Fotoğrafa her yabancı anahtar FOTOGRAF_BAGLARI'nda (pg_catalog).
// - Her engel tek başına reddeder ve hiçbir şey silinmez; açık, silinmemiş ve sabit şube, yanlış ad reddedilir.
//
// SUBE_KALICI_SILME_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sube-kalici-silme-db.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { desc, eq, sql, type SQL } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { GUN_KILIDI_ONEKI } from "../src/lib/asilpos/eski-adlar";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { AD_TUTMUYOR } from "../src/lib/sube-silme";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SUBE_KALICI_SILME_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_kalici_${process.pid}`;
const SECRET = "sube-kalici-silme-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Sube-Kalici-Silme-Testi-4821";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

describe("Kalıcı silme: veritabanında", { skip: !SERVER_URL && "SUBE_KALICI_SILME_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let branches: typeof import("../src/server/actions/branches");
  let ks: typeof import("../src/server/sube-kalici-silme");
  let durumlar: typeof import("../src/server/sube-durumu");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = { ana: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Asıl", email: ASIL, role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    ids.ana = a.id;
    dal = await import("../src/server/auth/dal");
    branches = await import("../src/server/actions/branches");
    ks = await import("../src/server/sube-kalici-silme");
    durumlar = await import("../src/server/sube-durumu");
    jar = new Jar();
    await dal.startYonetimSession((await db.select().from(s.users).where(eq(s.users.id, ids.ana)))[0]);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    reqHeaders = new Headers({ "next-action": "test" });
  });

  const rows = async <T>(q: SQL) => (await db.execute(q)) as unknown as T[];
  const n = async (q: SQL) => Number((await rows<{ n: number }>(q))[0]?.n ?? 0);
  const ex = (q: SQL) => db.execute(q);
  const branchRow = async (id: string) => (await db.select().from(s.branches).where(eq(s.branches.id, id)))[0];
  const lastLog = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];

  /** Yeni şube açar, kapatır ve Silinenler'e taşır */
  const silinenSube = async (id: string, name: string) => {
    const c = await branches.createBranch({ id, name, kind: "fiziksel", posSource: "asilpos", openedOn: "2026-11-01" });
    assert.ok(c.ok, JSON.stringify(c));
    await ex(sql`insert into cash_counts (date, branch_id, amount, user_name) values ('2026-12-01', ${id}, 10, 'Kasa')`);
    assert.equal((await branches.updateBranch({ id, active: false })).ok, true);
    const m = await branches.moveBranchToTrash({ id, confirmName: name });
    assert.ok(m.ok, JSON.stringify(m));
  };

  test("kapsam kilidi: şubeye ve silinen tablolara her bağ sınıflı, her kural veritabanında, kısıtlı çocuk ebeveynden önce", async () => {
    const K = ks.KALICI_SILME_KURALLARI;
    const anahtar = (tablo: string, sutun: string, hedef: string) => `${tablo}.${sutun}→${hedef}`;
    const kurallar = new Set(K.map((k) => anahtar(k.tablo, k.sutun, k.hedef)));
    assert.equal(kurallar.size, K.length, "aynı bağ iki kez sınıflanmış");
    for (const k of K) {
      if (k.islem === "engel") assert.ok(k.engel, `${anahtar(k.tablo, k.sutun, k.hedef)}: engelin sayımı yok`);
      assert.notEqual(k.tablo, "branches");
    }
    // Veritabanındaki bütün yabancı anahtarlar (bileşik olanlar virgülle, anahtarın sırasıyla)
    const fks = await rows<{ cocuk: string; sutun: string; hedef: string; kural: string }>(sql`
      select c.relname as cocuk, p.relname as hedef, k.confdeltype as kural,
             (select string_agg(a.attname, ',' order by x.i) from unnest(k.conkey) with ordinality as x(attnum, i)
                join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.attnum) as sutun
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
      join pg_namespace ns on ns.oid = c.relnamespace
      where k.contype = 'f' and ns.nspname = 'public'`);
    // (1) Şubeye yabancı anahtar veren her sütun
    const eksik1 = fks.filter((f) => f.hedef === "branches" && f.cocuk !== "branches" && !kurallar.has(anahtar(f.cocuk, f.sutun, "branches")));
    assert.deepEqual(eksik1.map((f) => anahtar(f.cocuk, f.sutun, f.hedef)), [], "şubeye bağlı ama kalıcı silmede sınıflanmamış (src/server/sube-kalici-silme.ts)");
    // (2) Yabancı anahtarsız şube sütunları (şube kimliği taşıyan her sütun adı)
    const sutunlar = await rows<{ tablo: string; sutun: string }>(sql`
      select c.table_name as tablo, c.column_name as sutun from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name <> 'branches'
        and c.column_name ~ '^(branch|branch_id|branch_ids|[a-z_]+_branch_id|sube|sube_id|kapsam|account|[a-z_]+_account)$'`);
    const muaf = durumlar.SUBE_OLMAYAN_SUTUNLAR;
    const eksik2 = sutunlar.filter((c) => !kurallar.has(anahtar(c.tablo, c.sutun, "branches")) && !Object.hasOwn(muaf, `${c.tablo}.${c.sutun}`));
    for (const m of Object.keys(muaf)) assert.ok(sutunlar.some((c) => `${c.tablo}.${c.sutun}` === m), `${m}: muaf ama veritabanında yok`);
    assert.deepEqual(eksik2.map((c) => `${c.tablo}.${c.sutun}`), [], "şube sütunu var ama kalıcı silmede sınıflanmamış");
    // (3) Silinen tablolara yabancı anahtar veren her bağ
    const silinen = new Set(K.filter((k) => k.islem === "sil").map((k) => k.tablo));
    const eksik3 = fks.filter((f) => silinen.has(f.hedef) && f.cocuk !== f.hedef && !kurallar.has(anahtar(f.cocuk, f.sutun, f.hedef)));
    assert.deepEqual(eksik3.map((f) => anahtar(f.cocuk, f.sutun, f.hedef)), [], "silinen tabloya bağlı ama sınıflanmamış");
    const ozbag = fks.filter((f) => silinen.has(f.hedef) && f.cocuk === f.hedef);
    assert.deepEqual(ozbag, [], "silinen tabloda kendine bağ: silme sırası ayrıca düşünülmeli");
    // (3b) Silinen tablolardan dışarı giden bağlar: hedefi kalan kayıt; hedefin gerekçesi yazılı, borca bağlı harcama engel
    const disari = [...new Set(fks.filter((f) => silinen.has(f.cocuk) && !silinen.has(f.hedef) && f.hedef !== "branches").map((f) => f.hedef))].sort();
    assert.deepEqual(disari, Object.keys(ks.DISARIYA_BAGLAR).sort(), "silinen tablonun bağlı olduğu kalan tablo gerekçesiz (DISARIYA_BAGLAR)");
    assert.ok(K.find((k) => k.tablo === "expense_entries" && k.sutun === "branch_id")?.engel, "borca bağlı harcama engel");
    // (3c) Fotoğrafa bağ veren her tablo FOTOGRAF_BAGLARI'nda (bırakılacak fotoğrafın "başka bağı" buradan; ai_calls bağ değil)
    const fotoBaglari = fks.filter((f) => f.hedef === "photos" && f.cocuk !== "ai_calls").map((f) => `${f.cocuk}.${f.sutun}`).sort();
    assert.deepEqual(fotoBaglari, ks.FOTOGRAF_BAGLARI.map((b) => `${b.tablo}.photo_id`).sort(), "fotoğrafa yeni bağ: FOTOGRAF_BAGLARI'na satır");
    // (4) Her kural veritabanında: yabancı anahtar ya da şube sütunu
    const fkVar = new Set(fks.map((f) => anahtar(f.cocuk, f.sutun, f.hedef)));
    const sutunVar = new Set(sutunlar.map((c) => anahtar(c.tablo, c.sutun, "branches")));
    // Metinle kurulan bağ pg_catalog'da görünmez: sütunu var, yabancı anahtar değil
    const metinler = K.filter((k) => k.metin);
    assert.deepEqual(metinler.map((k) => `${k.tablo}.${k.sutun}`).sort(), ["parasut_product_links.product_key", "pnl_entries.row_key"]);
    for (const k of metinler) {
      assert.ok(!fkVar.has(anahtar(k.tablo, k.sutun, k.hedef)));
      assert.equal(await n(sql`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = ${k.tablo} and column_name = ${k.sutun}`), 1, `${k.tablo}.${k.sutun}`);
    }
    const bayat = K.filter((k) => !k.metin && !fkVar.has(anahtar(k.tablo, k.sutun, k.hedef)) && !sutunVar.has(anahtar(k.tablo, k.sutun, k.hedef)));
    assert.deepEqual(bayat.map((k) => anahtar(k.tablo, k.sutun, k.hedef)), [], "veritabanında olmayan kural");
    // (5) Sıra: kısıtlı (restrict / no action) çocuğun bütün silmeleri ebeveyninin ilk silmesinden önce
    const silmeSirasi = (tablo: string) => K.flatMap((k, i) => (k.tablo === tablo && k.islem === "sil" && k.uygula ? [i] : []));
    for (const f of fks) {
      if (f.kural !== "a" && f.kural !== "r") continue;
      if (!silinen.has(f.cocuk) || !silinen.has(f.hedef)) continue;
      const c = silmeSirasi(f.cocuk);
      const p = silmeSirasi(f.hedef);
      assert.ok(c.length && p.length && Math.max(...c) < Math.min(...p), `${anahtar(f.cocuk, f.sutun, f.hedef)}: çocuk ebeveynden önce silinmeli`);
    }
    assert.ok(Math.max(...silmeSirasi("pnl_entries")) < Math.min(...silmeSirasi("fixed_expenses")), "elle yazılmış hücre sabit giderden önce");
    // Yabancı anahtarı olan her tabloya dışa aktarma da bakar (silinen her tablo dosyada)
    const { DISA_AKTARMA_TABLOLARI } = await import("../src/lib/sube-disa-aktarma");
    const dosya = new Set(DISA_AKTARMA_TABLOLARI.map((x) => x.tablo));
    assert.deepEqual([...silinen].filter((x) => !dosya.has(x)), [], "kalıcı silinen ama dışa aktarılmayan tablo");
  });

  test("kapsam kilidi: kaynakta şube kimliğiyle kurulan her integration_state anahtarı listede ya da gerekçeli dışarıda", () => {
    const dosyalar = (readdirSync("src", { recursive: true }) as string[]).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join("src", f), "utf8"));
    // Sabitin değeri: önce dosyanın kendi sabiti, yoksa dışa açık olan (SETTINGS_KEY birkaç dosyada ayrı ayrı var)
    const sabitlerOf = (metin: string, yalnizAcik = false) => [...metin.matchAll(/(export )?const (\w+) = "([^"\n]+)"/g)].filter((m) => !yalnizAcik || m[1]).map((m) => [m[2], m[3]] as const);
    const acik = new Map(dosyalar.flatMap((d) => sabitlerOf(d, true)));
    const deger = (metin: string, ad: string) => new Map(sabitlerOf(metin)).get(ad) ?? acik.get(ad);
    const kimlik = "(?:branchId|branch|subeId|sube|account|id)";
    const onekler = new Set<string>();
    for (const d of dosyalar.filter((x) => /integration_?state/i.test(x))) {
      // `pos_menu:${branchId}` ve `${KASA_KAYDI_PREFIX}${id}` biçimleri
      for (const m of d.matchAll(new RegExp(`\`([\\w.-]+:)\\$\\{${kimlik}\\}[\`:]`, "g"))) onekler.add(m[1]);
      for (const m of d.matchAll(new RegExp(`\\$\\{(\\w+)\\}\\$\\{${kimlik}\\}[\`:]`, "g"))) onekler.add(deger(d, m[1]) ?? "");
    }
    for (const o of ["asilpos.kasa:", "asilpos.hazirlik:", "asilpos.ilk-personel:", "pos_kasa_surum:", "pos_menu:", "pos_kasa_stok:", "pos_kasa_stok_kimlik:", "pos_kasa_stok_anlar:", "sube_fiyat_sabitleme:", "site_sales_sube:"]) assert.ok(onekler.has(o), `tarama ${o} anahtarını görmeli`);
    onekler.delete(""); // genel yardımcının parametresi (`${prefix}${id}`): önekleri çağıranlarda
    const kapsanan = new Set(durumlar.subeDurumAnahtarlari("SUBE"));
    // Aynı kalıpta üretilen ama durum kaydı olmayan adlar: nakit planının satır kimliği; gün, stok özeti, kasa bildirimi ve belge açma danışma kilitleri
    const durumDegil = ["expense:", GUN_KILIDI_ONEKI, "magaza_stok_ozeti:", "stok-kasa-bildirimi:", "belge-acma:"];
    // Anahtarı yardımcı işlevle kurulan kayıt (haftalık özetin geçmişi) kalıpla görünmez: çağıranlar ve anahtar adıyla
    const haftalik = dosyalar.flatMap((d) => [...d.matchAll(/(?<!const )haftalikGecmisAnahtari\(([^)]*)\)/g)].map((m) => m[1]));
    assert.deepEqual([...new Set(haftalik)].sort(), ["WEEKLY_HISTORY_KEY, id", "WEEKLY_HISTORY_KEY, sube.id"]);
    assert.ok(kapsanan.has("haftalik.gecmis:SUBE"), "haftalık özetin geçmişi");
    const eksik = [...onekler].filter((o) => !kapsanan.has(`${o}SUBE`) && !Object.hasOwn(durumlar.SUBE_DURUM_DISI, o) && !durumDegil.includes(o));
    assert.deepEqual(eksik, [], "şube anahtarlı durum kaydı sınıflanmamış (src/server/sube-durumu.ts)");
    // Paraşüt hesabının anahtarları: parasutKey'e (eşitlemede kısa adı ak) verilen her ad
    const hesapAdlari = new Set(dosyalar.flatMap((d) => [...d.matchAll(/\bparasutKey\(([A-Z_]+),|\bak\([\w.]+, ([A-Z_]+)\)/g)].map((m) => deger(d, m[1] ?? m[2]) ?? `çözülemedi: ${m[0]}`)));
    for (const k of ["parasut.token", "parasut.settings", "parasut.cursor", "payments.since"]) assert.ok(hesapAdlari.has(k), `tarama ${k} anahtarını görmeli`);
    assert.deepEqual([...hesapAdlari].filter((k) => !kapsanan.has(`${k}:SUBE`)), [], "Paraşüt hesabının anahtarı listede yok");
  });

  test("dolu şube kalıcı silinir; Tuzla'nın, Marina'nın ve şubesiz satırlar bayt bayt aynı; hesap, tedarikçi, alıcı boşalır", async () => {
    await silinenSube("bodrum", "Bodrum");
    // Şubenin her köşesinden satır: kendi tabloları, çocukları, boşaltılanlar
    const [{ id: kat }] = await rows<{ id: number }>(sql`insert into expense_categories (name) values ('Kalıcı test') returning id`);
    const [{ id: mal }] = await rows<{ id: number }>(sql`insert into ingredients (name, category, unit) values ('Kalıcı süt', 'Süt', 'ml') returning id`);
    const [{ id: menuKat }] = await rows<{ id: number }>(sql`insert into categories (name) values ('Kalıcı kahveler') returning id`);
    const [{ id: urun }] = await rows<{ id: number }>(sql`insert into products (category_id, name, size) values (${menuKat}, 'Kalıcı latte', 'M') returning id`);
    const subeyeYaz = async (b: string, gun: string) => {
      const [{ id: rapor }] = await rows<{ id: number }>(sql`insert into cash_reports (date, branch_id, submitted_by_name) values (${gun}, ${b}, 'Kasa') returning id`);
      await ex(sql`insert into cash_report_revisions (report_id, date, revision, data, submitted_by_name, submitted_at) values (${rapor}, ${gun}, 1, '{}'::jsonb, 'Kasa', now())`);
      await ex(sql`insert into asilpos_day_ends (date, branch_id, report_id) values (${gun}, ${b}, ${rapor})`);
      const [{ id: cikan }] = await rows<{ id: number }>(sql`insert into cash_outs (date, branch_id, amount, created_by_name) values (${gun}, ${b}, 50, 'Kasa') returning id`);
      await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, cash_out_id) values (${gun}, ${kat}, 50, ${b}, ${cikan})`);
      const [{ id: sablon }] = await rows<{ id: number }>(sql`insert into checklist_templates (name, branch_id, schedule) values (${`Açılış ${b}`}, ${b}, 'event') returning id`);
      const [{ id: madde }] = await rows<{ id: number }>(sql`insert into checklist_items (template_id, label) values (${sablon}, 'Kapı') returning id`);
      const [{ id: kosu }] = await rows<{ id: number }>(sql`insert into checklist_runs (template_id, date, name, items, branch_id) values (${sablon}, ${gun}, 'Açılış', '[]'::jsonb, ${b}) returning id`);
      await ex(sql`insert into checklist_answers (run_id, item_id, answered_by_name) values (${kosu}, ${madde}, 'Kasa')`);
      const [{ id: sabit }] = await rows<{ id: number }>(sql`insert into fixed_expenses (name, section, branch_id) values (${`Kira ${b}`}, 'kira', ${b}) returning id`);
      await ex(sql`insert into fixed_expense_versions (fixed_expense_id, from_month) values (${sabit}, '2026-12')`);
      await ex(sql`insert into pnl_entries (month, row_key, amount) values ('2026-12', ${`fixed:${sabit}`}, 45000), ('2026-12', ${`stopaj:${sabit}`}, 900)`);
      await ex(sql`insert into parasut_product_links (product_key, product_name, ingredient_id) values (${b === "tuzla" ? "p:77" : `p:${b}:77`}, 'Süt', ${mal})`);
      const [{ id: kisi }] = await rows<{ id: number }>(sql`insert into staff (name, branch_id) values (${`Barista ${b}`}, ${b}) returning id`);
      await ex(sql`insert into staff_advances (staff_id, date, kind, amount) values (${kisi}, ${gun}, 'avans', 100)`);
      await ex(sql`insert into staff_documents (staff_id, kind, storage_key) values (${kisi}, 'saglik', ${`personel-belge/${b}.pdf`})`);
      // Personel istekleri: şube konuda (kasa düzeltmesi), yükte (geç rapor) ya da kaydında (fotoğraf kaldırma, kasadan çıkan)
      const istek = (kind: string, subject: string, payload: unknown, status = "pending") => ex(sql`insert into staff_requests (kind, subject, title, payload, status, requested_by_name) values (${kind}, ${subject}, ${`istek ${b}`}, ${JSON.stringify(payload)}::jsonb, ${status}, 'Kasa')`);
      await istek("kasa-duzeltme", b === "tuzla" ? `gun:${gun}` : `gun:${gun}:${b}`, {});
      await istek("kasa-gec", `gun:${gun}`, b === "tuzla" ? {} : { branchId: b }, "approved");
      await istek("foto-kaldir", `foto:${b}`, { reportId: rapor });
      await istek("kasa-cikan", `cikan:${cikan}`, { cashOutId: cikan }, "rejected");
      await ex(sql`insert into months (month, branch_id) values ('2026-11', ${b}) on conflict do nothing`);
      await ex(sql`insert into sales_lines (month, branch_id, pos_name) values ('2026-11', ${b}, 'Espresso')`);
      // Stok defteri yalnız Tuzla'da ve Marina'da (defteri olan şube kalıcı silinmez: aşağıdaki engel testi)
      if (b !== "bodrum") {
        const [{ id: donem }] = await rows<{ id: number }>(sql`insert into stock_ledger_periods (branch_id, opening_count_month, starts_on) values (${b}, '2026-10', '2026-11-01') returning id`);
        await ex(sql`insert into stock_ledger_moves (period_id, branch_id, ingredient_id, date, kind, qty, value) values (${donem}, ${b}, ${mal}, ${gun}, 'giris', 1000, 40)`);
      }
      await ex(sql`insert into stock_entries (branch_id, date, kind, ingredient_id, qty, entered_qty, entered_unit) values (${b}, ${gun}, 'giris', ${mal}, 1000, 1, 'L')`);
      await ex(sql`insert into stock_counts (month, branch_id, ingredient_id, qty) values ('2026-11', ${b}, ${mal}, 500)`);
      await ex(sql`insert into waste_entries (date, branch_id, kind, name, qty, unit, created_by_name) values (${gun}, ${b}, 'zayi', 'Süt', 1, 'adet', 'Kasa')`);
      await ex(sql`insert into shifts (date, branch_id, person_ref, person_name, kind, start_min, end_min) values (${gun}, ${b}, 'n:yardimci', 'Yardımcı', 'work', 600, 900)`);
      await ex(sql`insert into reminders (title, due_date, anchor_date, branch_id) values (${`Elektrik ${b}`}, ${gun}, ${gun}, ${b})`);
      await ex(sql`insert into special_days (date_from, date_to, kind, title, created_by_name, branch_id) values (${gun}, ${gun}, 'kampanya', 'Kampanya', 'Asıl', ${b})`);
      await ex(sql`insert into investments (name, branch_id) values ('Dolap', ${b})`);
      await ex(sql`insert into pos_daily_sales (date, branch_id, pos_name, qty, revenue) values (${gun}, ${b}, 'Espresso', 3, 300)`);
      // Mağazanın satırı: kataloğa bağlı (KP-20b)
      const [{ id: magazaUrunu }] = await rows<{ id: number }>(sql`insert into perakende_urunler (branch_id, ad, fiyat) values (${b}, 'Pil', 10000) returning id`);
      await ex(sql`insert into pos_daily_sales (date, branch_id, pos_name, qty, revenue, perakende_kimligi, perakende_urun_id) values (${gun}, ${b}, 'Pil', 1, 100, ${magazaUrunu}, ${magazaUrunu})`);
      // Mağaza'nın kendi bölümü (deposuz) ve sayımda bulunan adedi
      const [{ id: magazaBolumu }] = await rows<{ id: number }>(sql`insert into magaza_depo_bolumleri (branch_id, depo_id, ad) values (${b}, null, 'Koridor 1') returning id`);
      await ex(sql`insert into magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, miktar, islem_id, an) values (${b}, ${magazaBolumu}, ${magazaUrunu}, 5, gen_random_uuid(), now())`);
      await ex(sql`insert into activity_log (action, detail, branch_id) values ('test', ${`işlem ${b}`}, ${b})`);
      await ex(sql`insert into notification_log (key, branch_id) values (${`test:${b}`}, ${b})`);
      // Azalan ürün haberinin gitmiş numaraları: firmanın e-postası, şubenin kendi e-postası, yarım kalmış gönderimin kalemi
      for (const key of [`azkalan:${b}:1`, `azkalan:${b}:2:${b}`, `dil:kalem:2026-12-02:1764662400000:azkalan:${b}:3`]) await ex(sql`insert into notification_log (key) values (${key})`);
      await ex(sql`insert into assistant_ops (user_id, tool, input, preview, expires_at, branch, status, undo) values
        (${ids.ana}, 'bekleyen', '{}'::jsonb, '{}'::jsonb, now(), ${b}, 'pending', null),
        (${ids.ana}, 'yapilan', '{}'::jsonb, '{}'::jsonb, now(), ${b}, 'done', '{"geri":1}'::jsonb)`);
      // Ekranı bu şubedeyken açılan sesli görüşme: dökümü ve harcaması var
      const [{ id: oturum }] = await rows<{ id: number }>(sql`insert into asistan_oturumlari (kimlik, user_id, user_name, rol, kanal, kapsam, sube, islem_sayisi) values (${`ses-${b}`}, ${ids.ana}, 'Asıl', 'admin', 'sesli', 'hepsi', ${b}, 2) returning id`);
      await ex(sql`insert into asistan_gorusmeleri (conversation_id, oturum_id, user_id, kanal, usd, dokum) values (${`conv-${b}`}, ${oturum}, ${ids.ana}, 'sesli', 0.12, '[{"rol":"kisi","metin":"ciro kaç"}]'::jsonb)`);
      await ex(sql`insert into parasut_sync_runs (trigger, account, status, started_at) values ('cron', ${b}, 'ok', now() - interval '1 day')`);
      await ex(sql`insert into fiyat_onerileri (product_id, kapsam, oneri, mevcut_fiyat, gerekce, kanal, requested_by_name) values (${urun}, ${b}, 120, 110, 'Maliyet arttı', 'yazili', 'Asıl')`);
      // İptal edilmiş transferin satırı engel değil
      await ex(sql`insert into stock_entries (branch_id, date, kind, ingredient_id, qty, entered_qty, entered_unit, transfer_key, voided_at) values (${b}, ${gun}, 'transfer', ${mal}, -5, 5, 'gr', ${`iptal-${b}`}, now())`);
      // Adı şubenin kimliğini taşıyan her durum kaydı (sırlar dahil); Tuzla'nınki öneksiz eski adlarda
      for (const key of durumlar.subeDurumAnahtarlari(b)) await ex(sql`insert into integration_state (key, value) values (${key}, ${JSON.stringify({ sahibi: b, key })}::jsonb) on conflict (key) do update set value = excluded.value`);
    };
    for (const b of ["bodrum", "tuzla", "marina"]) await subeyeYaz(b, "2026-12-02");
    await ex(sql`insert into expense_entries (date, category_id, amount, branch_id) values ('2026-12-02', ${kat}, 70, null)`);
    const [{ id: personel }] = await rows<{ id: number }>(sql`insert into users (email, name, password_hash, role, branch_id) values ('bodrum-kasa@ornek.com', 'Bodrum kasa', 'x', 'staff', 'bodrum') returning id`);
    await ex(sql`insert into users (email, name, password_hash, role, branch_id) values ('marina-kasa@ornek.com', 'Marina kasa', 'x', 'staff', 'marina')`);
    const [{ id: yonetici }] = await rows<{ id: number }>(sql`insert into users (email, name, password_hash, role, branch_id) values ('bodrum-ortak@ornek.com', 'Bodrum ortak', 'x', 'admin', 'bodrum') returning id`);
    // Değerinin içinde şube taşıyan işletme geneli kayıtlar ve silinmeyenler
    const durumYaz = (key: string, value: unknown) => ex(sql`insert into integration_state (key, value) values (${key}, ${JSON.stringify(value)}::jsonb) on conflict (key) do update set value = excluded.value`);
    const kopya = (externalId: string, branchId: string | null) => ({ externalId, deletedAt: "2026-12-01T09:00:00.000Z", row: { supplier: "Süt", date: "2026-12-01", branchId } });
    await durumYaz("sales.coverage.sube", { bodrum: { "2026-12": "2026-12-02" }, marina: { "2026-12": "2026-12-03" } });
    await durumYaz("asilpos-anahtar-uyumu", { kasalar: { bodrum: { surum: "a" }, marina: { surum: "b" } }, sinama: null });
    await durumYaz("parasut.ignore", ["1", "bodrum/2", "ei:3", "marina/4", "bodrum/ei:5", "bodrumlu/6"]);
    await durumYaz("parasut.deleted", [kopya("1", "bodrum"), kopya("bodrum/2", "bodrum"), kopya("marina/4", "marina"), kopya("7", null)]);
    await durumYaz("site_sales_sube:bodrum:2026-12", { ciro: 1 });
    await durumYaz("donem.kapali", { months: {} });
    // Kimliği aynı başlayan şubelerin gitmiş haberleri, adında geçen başka kayıt
    const komsuHaberler = ["azkalan:bodrum-2:1", "azkalan:bodrumlu:1", "azkalan:marina:7:bodrum", "dil:kalem:2026-12-02:1764662400000:azkalan:bodrumlu:1", "kontrol:azkalan:bodrum:1"];
    for (const key of komsuHaberler) await ex(sql`insert into notification_log (key) values (${key})`);
    const [{ id: tedarikci }] = await rows<{ id: number }>(sql`insert into suppliers (name, key, default_branch_id) values ('Bodrum Süt', 'bodrum sut', 'bodrum') returning id`);
    await ex(sql`insert into suppliers (name, key, default_branch_id) values ('Marina Süt', 'marina sut', 'marina')`);
    await ex(sql`insert into notification_recipients (email, branch_ids) values ('yalniz-bodrum@ornek.com', '{bodrum}'), ('iki-sube@ornek.com', '{bodrum,marina}'), ('tuzla@ornek.com', '{tuzla}')`);

    // Öbür satırların izi (md5): şube sütunu olan her tabloda Tuzla, Marina ve şubesiz satırlar; çocuklarda bodrum dışındakiler
    const K = ks.KALICI_SILME_KURALLARI;
    // Alıcının şube listesi daralır (aşağıda ayrıca denetlenir): iz dışında
    const izler = K.filter((k) => !k.metin && !k.sutun.includes(",") && k.sutun !== "branch_ids" && (k.hedef === "branches" || (k.islem === "sil" && k.uygula)));
    const iz = async () => {
      const out: Record<string, string | null> = {};
      for (const k of izler) {
        const tt = sql.identifier(k.tablo);
        const c = sql.identifier(k.sutun);
        let kosul: SQL;
        if (k.hedef === "branches") kosul = k.islem === "sil" ? sql`${c} is distinct from 'bodrum'` : sql`${c} is not null and ${c} <> 'bodrum'`;
        else kosul = sql`${c} not in (select id from ${sql.identifier(k.hedef)} where branch_id = 'bodrum')`;
        const [r] = await rows<{ h: string | null }>(sql`select md5(string_agg(x::text, '|' order by x::text)) as h from ${tt} x where ${kosul}`);
        out[`${k.tablo}.${k.sutun}`] = r.h;
      }
      // İşletme geneli tablolar ve şubenin olmayan durum kayıtları (parçası çıkan dördü aşağıda ayrıca)
      for (const tablo of ["products", "ingredients", "supplier_entries", "photos", "expense_categories"]) {
        const [r] = await rows<{ h: string | null }>(sql`select md5(string_agg(x::text, '|' order by x::text)) as h from ${sql.identifier(tablo)} x`);
        out[tablo] = r.h;
      }
      for (const [ad, kosul] of [
        ["pnl_entries", sql`row_key not in (select o || f.id from fixed_expenses f, unnest(array['fixed:', 'stopaj:']) o where f.branch_id = 'bodrum')`],
        ["parasut_product_links", sql`product_key <> 'p:bodrum:77'`],
        ["staff_requests", sql`title <> 'istek bodrum'`],
      ] as const) {
        const [r] = await rows<{ h: string | null }>(sql`select md5(string_agg(x::text, '|' order by x::text)) as h from ${sql.identifier(ad)} x where ${kosul}`);
        out[ad] = r.h;
      }
      const haric = [...durumlar.subeDurumAnahtarlari("bodrum"), "sales.coverage.sube", "asilpos-anahtar-uyumu", "parasut.ignore", "parasut.deleted"];
      const [d] = await rows<{ h: string | null }>(sql`select md5(string_agg(x::text, '|' order by key)) as h from integration_state x where not (key = any(string_to_array(${haric.join(",")}::text, ',')))`);
      out.integration_state = d.h;
      return out;
    };
    const once = await iz();
    // "Tümü"nün Aralık gideri: şube Silinenler'deyken hücresi sayılmaz; kalıcı silmeden sonra "Silinmiş gider" diye geri gelmez
    const tumuGideri = async () => {
      const { loadDataset } = await import("../src/server/data/dataset");
      const { createModel } = await import("../src/lib/calc/engine");
      const m = createModel(await loadDataset({ scope: "hepsi" })).pnlMonth("2026-12");
      const hucreler = [...m.cells].filter(([k]) => /^(?:fixed|stopaj):/.test(k)).map(([k, c]) => [k, c.value] as const);
      return { hucreler: hucreler.sort(([a], [b]) => a.localeCompare(b)), bolumler: m.sections };
    };
    const tumuOnce = await tumuGideri();
    assert.ok(once["cash_reports.branch_id"] && once["checklist_answers.run_id"], "Tuzla ve Marina'nın satırları var");

    // Önizleme yazmaz; engel yok
    const on = await branches.purgePreview({ id: "bodrum" });
    assert.ok(on.ok, JSON.stringify(on));
    assert.deepEqual(on.data.engeller, []);
    const silinecek = Object.fromEntries(on.data.silinecek.map((r) => [r.tablo, r.sayi]));
    assert.equal(silinecek.cash_reports, 1);
    assert.equal(silinecek.checklist_answers, 1);
    assert.equal(silinecek.staff_advances, 1);
    assert.equal(silinecek.parasut_sync_runs, 1);
    assert.equal(silinecek.pnl_entries, 2, "kira hücresi ve stopajı");
    assert.equal(silinecek.parasut_product_links, 1);
    assert.equal(silinecek.staff_requests, 4);
    assert.equal(silinecek.fiyat_onerileri, 1);
    assert.equal(silinecek.assistant_ops, 1, "yalnız onay bekleyen");
    assert.equal(silinecek.notification_log, 3, "yalnız azalan ürün haberinin gitmiş numaraları");
    assert.equal(silinecek.integration_state, durumlar.subeDurumAnahtarlari("bodrum").length + 4);
    assert.ok(on.data.bosaltilacak.some((r) => r.tablo === "users" && r.sayi === 2));
    assert.ok(on.data.bosaltilacak.some((r) => r.tablo === "assistant_ops" && r.sayi === 1));
    assert.ok(on.data.bosaltilacak.some((r) => r.tablo === "asistan_oturumlari" && r.sayi === 1));
    assert.ok(await branchRow("bodrum"), "önizleme silmedi");

    assert.deepEqual(await branches.purgeBranch({ id: "bodrum", confirmName: "Bodrumm" }), { ok: false, error: AD_TUTMUYOR });
    const r = await branches.purgeBranch({ id: "bodrum", confirmName: " bODRUM " });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(await branchRow("bodrum"), undefined, "şube satırı silindi");

    // Şubenin satırı kalmadı
    for (const k of K) {
      if (k.hedef !== "branches" || k.sutun === "branch_ids" || k.islem === "engel") continue;
      assert.equal(await n(sql`select count(*)::int as n from ${sql.identifier(k.tablo)} where ${sql.identifier(k.sutun)} = 'bodrum'`), 0, `${k.tablo}.${k.sutun}`);
    }
    // Öbür satırlar bayt bayt aynı
    assert.deepEqual(await iz(), once);
    assert.deepEqual(await tumuGideri(), tumuOnce, "'Tümü'nün gideri kalıcı silmeyle değişmez");
    assert.equal(await n(sql`select count(*)::int as n from staff_requests where title = 'istek bodrum'`), 0);
    assert.deepEqual(Object.keys(r.data).sort(), ["bosaltilan", "id", "silinen"], "belge dosyalarının anahtarı istemciye dönmez");
    // Boşaltılanlar
    const [h] = await rows<{ branch_id: string | null; active: boolean; session_version: number }>(sql`select branch_id, active, session_version from users where id = ${personel}`);
    assert.deepEqual([h.branch_id, h.active, h.session_version], [null, false, 2], "personel hesabı şubesiz ve pasif, oturumu düştü");
    const [y] = await rows<{ branch_id: string | null; active: boolean; session_version: number }>(sql`select branch_id, active, session_version from users where id = ${yonetici}`);
    assert.deepEqual([y.branch_id, y.active, y.session_version], [null, true, 1], "yöneticinin şubesi boşaldı, oturumu sürüyor");
    assert.deepEqual(
      [...(await rows(sql`select tool, status, branch, undo from assistant_ops where branch is null order by id`))],
      [{ tool: "yapilan", status: "done", branch: null, undo: null }],
      "yapılan iş geçmişte, şubesiz ve geri alınamaz; bekleyen silindi",
    );
    assert.equal(await n(sql`select count(*)::int as n from assistant_ops where branch in ('tuzla', 'marina')`), 4);
    assert.deepEqual(
      [...(await rows(sql`select o.sube, o.islem_sayisi, g.usd, jsonb_array_length(g.dokum) as satir from asistan_oturumlari o join asistan_gorusmeleri g on g.oturum_id = o.id where o.kimlik = 'ses-bodrum'`))],
      [{ sube: null, islem_sayisi: 2, usd: 0.12, satir: 1 }],
      "sesli görüşme, dökümü ve harcaması durur; şubesiz görüşmeyle sesle iş yapılmaz",
    );
    // Durum kayıtları: adı şubenin olan hiçbir kayıt kalmadı, işletme genelindekilerden yalnız parçası çıktı
    const durumu = async (key: string) => (await rows<{ value: unknown }>(sql`select value from integration_state where key = ${key}`))[0]?.value;
    assert.equal(await n(sql`select count(*)::int as n from integration_state where key like '%bodrum%' and key not like 'site_sales_sube:%'`), 0);
    // Haber numaraları 1'den yeniden başlar: gitmiş numara kalırsa aynı kimlikli yeni şubenin ilk haberleri e-postaya girmezdi
    const gunluk = (await rows<{ key: string }>(sql`select key from notification_log where key like '%azkalan:%' order by key`)).map((x) => x.key);
    assert.deepEqual(gunluk.filter((k) => k.includes("bodrum")).sort(), [...komsuHaberler].sort(), "yalnız bu şubenin numaraları silindi");
    for (const b of ["tuzla", "marina"]) assert.equal(gunluk.filter((k) => k.includes(`azkalan:${b}:`)).length, b === "marina" ? 4 : 3, b);
    assert.deepEqual(await durumu("sales.coverage.sube"), { marina: { "2026-12": "2026-12-03" } });
    assert.deepEqual(await durumu("asilpos-anahtar-uyumu"), { kasalar: { marina: { surum: "b" } }, sinama: null });
    assert.deepEqual(await durumu("parasut.ignore"), ["1", "ei:3", "marina/4", "bodrumlu/6"]);
    assert.deepEqual(await durumu("parasut.deleted"), [kopya("1", null), kopya("marina/4", "marina"), kopya("7", null)]);
    assert.deepEqual(await durumu("parasut.token"), { sahibi: "tuzla", key: "parasut.token" }, "Tuzla'nın Paraşüt oturumu duruyor");
    assert.equal((await rows<{ d: string | null }>(sql`select default_branch_id as d from suppliers where id = ${tedarikci}`))[0].d, null);
    const alicilar = await rows<{ email: string; branch_ids: string[]; active: boolean }>(sql`select email, branch_ids, active from notification_recipients order by email`);
    assert.deepEqual(
      alicilar.map((a) => [a.email, a.branch_ids, a.active]),
      [
        ["iki-sube@ornek.com", ["marina"], true],
        ["tuzla@ornek.com", ["tuzla"], true],
        ["yalniz-bodrum@ornek.com", [], false],
      ],
      "boşalan alıcı pasif (boş liste bütün şubeler demek)",
    );
    assert.equal(await n(sql`select count(*)::int as n from activity_log where detail = 'işlem bodrum' and branch_id is null`), 1, "işlem geçmişi kaldı, şubesi boş");
    const log = await lastLog();
    assert.equal(log.action, "Şube kalıcı silindi");
    assert.match(log.detail ?? "", /^Bodrum \(bodrum\) · \d+ satır silindi · boşaltılan: (?=.*users 2)(?=.*suppliers 1).* · silinen: integration_state \d+, staff_requests 4, notification_log 3, pnl_entries 2, pos_daily_sales 2, stock_entries 2, /);
    assert.equal(log.branchId, null);
    // Kimlik ve ad artık boş: aynı kimlikle yeni şube açılır
    assert.equal((await branches.createBranch({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "asilpos", openedOn: null })).ok, true);
    assert.equal(await n(sql`select count(*)::int as n from integration_state where value ->> 'sahibi' = 'bodrum'`), 0, "yeni şube eskisinin hiçbir durum kaydını devralmaz");
  });

  test("kalıcı silme şubenin kayıtlarına bağlı fotoğrafları bırakır; başka şubenin ya da işletme genelinin kaydına ve bekleyen isteğe bağlı olan kalır", async () => {
    await silinenSube("kemer", "Kemer");
    const [{ id: kat }] = await rows<{ id: number }>(sql`insert into expense_categories (name) values ('Fotoğraf testi') returning id`);
    const foto = async (ad: string, linked = true) =>
      (
        await rows<{ id: number }>(
          sql`insert into photos (kind, storage_key, content_type, size_bytes, linked_at, expires_at) values ('fis', ${`fis/test/${ad}.jpg`}, 'image/jpeg', 10, ${linked ? sql`now()` : sql`null`}, null) returning id`,
        )
      )[0].id;
    const f = {
      rapor: await foto("kemer-rapor"),
      cikan: await foto("kemer-cikan"),
      harcama: await foto("kemer-harcama"),
      ortak: await foto("kemer-cikan-ve-harcama"),
      kontrol: await foto("kemer-kontrol"),
      genel: await foto("kemer-ve-isletme-geneli"),
      marina: await foto("kemer-ve-marina"),
      cari: await foto("kemer-ve-cari"),
      tutulan: await foto("marina-istegi", false),
      tuzla: await foto("tuzla-rapor"),
      gunSonu: await foto("kemer-gun-sonu-bekleyen"),
      gunSonuMarina: await foto("kemer-ve-marina-gun-sonu"),
      marinaGunSonu: await foto("marina-gun-sonu-bekleyen"),
    };
    const [{ id: rapor }] = await rows<{ id: number }>(sql`insert into cash_reports (date, branch_id, submitted_by_name) values ('2026-12-03', 'kemer', 'Kasa') returning id`);
    await ex(sql`insert into cash_report_photos (report_id, photo_id, kind) values (${rapor}, ${f.rapor}, 'kasa-z')`);
    const [{ id: tuzlaRapor }] = await rows<{ id: number }>(sql`insert into cash_reports (date, branch_id, submitted_by_name) values ('2026-12-03', 'tuzla', 'Kasa') returning id`);
    await ex(sql`insert into cash_report_photos (report_id, photo_id, kind) values (${tuzlaRapor}, ${f.tuzla}, 'kasa-z')`);
    // Kasadan çıkan ve harcaması aynı fişi taşır (kasadan harcamaya); ikisi de şubenin
    const [{ id: cikan }] = await rows<{ id: number }>(sql`insert into cash_outs (date, branch_id, amount, created_by_name, photo_id) values ('2026-12-03', 'kemer', 50, 'Kasa', ${f.cikan}) returning id`);
    await ex(sql`insert into cash_outs (date, branch_id, amount, created_by_name, photo_id) values ('2026-12-03', 'kemer', 60, 'Kasa', ${f.ortak})`);
    await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, photo_id) values ('2026-12-03', ${kat}, 60, 'kemer', ${f.ortak})`);
    await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, photo_id, cash_out_id) values ('2026-12-03', ${kat}, 50, 'kemer', ${f.harcama}, ${cikan})`);
    const [{ id: sablon }] = await rows<{ id: number }>(sql`insert into checklist_templates (name, branch_id, schedule) values ('Kemer açılış', 'kemer', 'event') returning id`);
    const [{ id: madde }] = await rows<{ id: number }>(sql`insert into checklist_items (template_id, label) values (${sablon}, 'Kapı') returning id`);
    const [{ id: kosu }] = await rows<{ id: number }>(sql`insert into checklist_runs (template_id, date, name, items, branch_id) values (${sablon}, '2026-12-03', 'Açılış', '[]'::jsonb, 'kemer') returning id`);
    await ex(sql`insert into checklist_answers (run_id, item_id, answered_by_name, photo_id) values (${kosu}, ${madde}, 'Kasa', ${f.kontrol})`);
    // Aynı fişin başka bağı: işletme geneli harcama, Marina'nın kasadan çıkanı, tedarikçi kaydı (Cari)
    await ex(sql`insert into cash_outs (date, branch_id, amount, created_by_name, photo_id) values ('2026-12-03', 'kemer', 70, 'Kasa', ${f.genel})`);
    await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, photo_id) values ('2026-12-03', ${kat}, 70, null, ${f.genel})`);
    await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, photo_id) values ('2026-12-03', ${kat}, 80, 'kemer', ${f.marina})`);
    await ex(sql`insert into cash_outs (date, branch_id, amount, created_by_name, photo_id) values ('2026-12-03', 'marina', 80, 'Kasa', ${f.marina})`);
    await ex(sql`insert into cash_outs (date, branch_id, amount, created_by_name, photo_id) values ('2026-12-03', 'kemer', 90, 'Kasa', ${f.cari})`);
    const [{ id: tedarikci }] = await rows<{ id: number }>(sql`insert into suppliers (name, key) values ('Kemer Fırın', 'kemer firin') returning id`);
    await ex(sql`insert into supplier_entries (supplier_id, kind, date, amount, cost_mode, category_id, photo_id, created_by_name) values (${tedarikci}, 'borc', '2026-12-03', 90, 'gider', ${kat}, ${f.cari}, 'Asıl')`);
    // AsilPOS gün sonunun rapor bekleyen fotoğrafları (yabancı anahtar değil, pending_photos): Kemer'inki bırakılır; Marina'nın
    // gün sonunda da geçen ve Marina'nın kendi fotoğrafı kalır
    await ex(sql`insert into asilpos_day_ends (date, branch_id, pending_photos) values ('2026-12-04', 'kemer', ${JSON.stringify([f.gunSonu, f.gunSonuMarina])}::jsonb)`);
    await ex(sql`insert into asilpos_day_ends (date, branch_id, pending_photos) values ('2026-12-04', 'marina', ${JSON.stringify([f.gunSonuMarina, f.marinaGunSonu])}::jsonb)`);
    // Marina'nın bekleyen isteğinin tuttuğu fotoğraf (bağlanmamış, süresiz)
    await ex(sql`insert into staff_requests (kind, subject, title, payload, requested_by_name, photo_ids) values ('kasa-gec', 'gun:2026-12-03:marina', 'Marina geç rapor', '{"branchId":"marina"}'::jsonb, 'Kasa', ${`{${f.tutulan}}`}::integer[])`);
    const fotoIz = async () => rows<{ id: number; linked_at: string | null; expires_at: string | null }>(sql`select id, linked_at::text, expires_at::text from photos order by id`);
    const once = await fotoIz();

    const birakilacak = [f.rapor, f.cikan, f.harcama, f.ortak, f.kontrol, f.gunSonu].sort((a, b) => a - b);
    const on = await branches.purgePreview({ id: "kemer" });
    assert.ok(on.ok && !on.data.engeller.length, JSON.stringify(on));
    assert.equal(on.data.birakilacakFoto, birakilacak.length, "önizleme bırakılacak fotoğrafı sayar");
    assert.equal(on.data.bosaltilacak.find((r) => r.tablo === "photos"), undefined, "fotoğraf şube bağı boşalan kayıtlarla sayılmaz (pencere ayrı yazar)");
    assert.deepEqual(await fotoIz(), once, "önizleme yazmaz");

    const basla = Date.now();
    const r = await branches.purgeBranch({ id: "kemer", confirmName: "Kemer" });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.data.bosaltilan.find((x) => x.tablo === "photos"), { tablo: "photos", sayi: birakilacak.length });
    const sonra = await rows<{ id: number; linked_at: Date | null; expires_at: Date | null }>(sql`select id, linked_at, expires_at from photos order by id`);
    assert.equal(sonra.length, once.length, "fotoğraf satırı silinmez: dosyasıyla sabah işi siler");
    for (const p of sonra.filter((x) => birakilacak.includes(x.id))) {
      assert.equal(p.linked_at, null, `${p.id} bağı kalktı`);
      const gun = (new Date(p.expires_at!).getTime() - basla) / 86_400_000;
      assert.ok(gun > 6.9 && gun < 7.1, `${p.id} 7 gün sonra silinir (${gun})`);
    }
    // Başka bağı olan ve tutulan fotoğraf bayt bayt aynı
    const kalan = (xs: { id: number }[]) => JSON.stringify(xs.filter((x) => !birakilacak.includes(x.id)));
    assert.equal(kalan(await fotoIz()), kalan(once));
    assert.equal(await n(sql`select count(*)::int as n from expense_entries where photo_id = ${f.genel} and branch_id is null`), 1);
    assert.equal(await n(sql`select count(*)::int as n from cash_outs where photo_id = ${f.marina} and branch_id = 'marina'`), 1);
    assert.deepEqual((await rows<{ p: number[] }>(sql`select pending_photos as p from asilpos_day_ends where branch_id = 'marina' and date = '2026-12-04'`))[0].p, [f.gunSonuMarina, f.marinaGunSonu]);
    assert.match((await lastLog()).detail ?? "", /boşaltılan: .*photos 6/);
    await ex(sql`delete from staff_requests where title = 'Marina geç rapor'`);
    await ex(sql`delete from asilpos_day_ends where branch_id = 'marina' and date = '2026-12-04'`);
  });

  test("kaydı olmayan şube hemen silinirken de durum kayıtları ve bağsız satırlar gider; süren Paraşüt eşitlemesi durdurur", async () => {
    assert.equal((await branches.createBranch({ id: "alacati", name: "Alaçatı", kind: "fiziksel", posSource: "asilpos", openedOn: null })).ok, true);
    for (const key of durumlar.subeDurumAnahtarlari("alacati")) await ex(sql`insert into integration_state (key, value) values (${key}, '{"a":1}'::jsonb) on conflict (key) do nothing`);
    await ex(sql`insert into parasut_sync_runs (trigger, account, status) values ('cron', 'alacati', 'running')`);
    const surer = await branches.deleteBranch({ id: "alacati" });
    assert.ok(!surer.ok && /Paraşüt eşitlemesi sürüyor/.test(surer.error), JSON.stringify(surer));
    assert.ok(await branchRow("alacati"));
    assert.ok((await durumlar.subeDurumuSayisi(db, "alacati")) > 0, "hiçbir şey silinmedi");
    await ex(sql`update parasut_sync_runs set status = 'ok' where account = 'alacati'`);
    const r = await branches.deleteBranch({ id: "alacati" });
    assert.ok(r.ok && r.data.silindi, JSON.stringify(r));
    assert.equal(await durumlar.subeDurumuSayisi(db, "alacati"), 0);
    assert.equal(await n(sql`select count(*)::int as n from parasut_sync_runs where account = 'alacati'`), 0);
  });

  test("hemen silinen şubenin kimliğiyle açılan şube eskisinin POS oranını, bildirim alıcısını ve asistan işini devralmaz", async () => {
    const ac = () => branches.createBranch({ id: "foca", name: "Foça", kind: "fiziksel", posSource: "asilpos", openedOn: null });
    assert.equal((await ac()).ok, true);
    // Şubenin POS oranı değişti, e-posta alıcısına ve asistana seçildi; kasa kaydı yok: sayıma girmez, hemen silinir
    await ex(sql`insert into setting_versions (key, branch_id, from_month, value) values ('posCommissionRate', 'foca', '2000-01', 0.05), ('posCommissionRate', 'marina', '2000-01', 0.03)`);
    await ex(sql`insert into notification_recipients (email, branch_ids) values ('foca@ornek.com', '{foca}'), ('foca-marina@ornek.com', '{foca,marina}')`);
    await ex(sql`insert into assistant_ops (user_id, tool, input, preview, expires_at, branch, status) values (${ids.ana}, 'foca-isi', '{}'::jsonb, '{}'::jsonb, now(), 'foca', 'pending')`);
    await ex(sql`insert into asistan_oturumlari (kimlik, user_id, user_name, rol, kanal, kapsam, sube) values ('ses-foca', ${ids.ana}, 'Asıl', 'admin', 'sesli', 'foca', 'foca')`);
    await ex(sql`insert into fiyat_onerileri (product_id, kapsam, oneri, mevcut_fiyat, gerekce, kanal, requested_by_name) select id, 'foca', 120, 110, 'Maliyet', 'yazili', 'Asıl' from products limit 1`);
    const r = await branches.deleteBranch({ id: "foca" });
    assert.ok(r.ok && r.data.silindi, JSON.stringify(r));
    assert.equal((await ac()).ok, true);
    assert.deepEqual(
      [...(await rows(sql`select branch_id, value from setting_versions where key = 'posCommissionRate' and branch_id in ('foca', 'marina') order by branch_id`))],
      [{ branch_id: "marina", value: 0.03 }],
      "yalnız Marina'nın sürümü kaldı",
    );
    assert.deepEqual(
      (await rows<{ email: string; branch_ids: string[]; active: boolean }>(sql`select email, branch_ids, active from notification_recipients where email like 'foca%' order by email`)).map((a) => [a.email, a.branch_ids, a.active]),
      [
        ["foca-marina@ornek.com", ["marina"], true],
        ["foca@ornek.com", [], false],
      ],
    );
    assert.equal(await n(sql`select count(*)::int as n from assistant_ops where tool = 'foca-isi'`), 0);
    assert.equal(await n(sql`select count(*)::int as n from fiyat_onerileri where kapsam = 'foca'`), 0);
    assert.deepEqual([...(await rows(sql`select sube from asistan_oturumlari where kimlik = 'ses-foca'`))], [{ sube: null }], "açık kalmış sesli görüşme yeni şubede iş yapamaz");
  });

  test("dışa aktarma: durum kayıtları dosyada, sırları (Paraşüt ayarı ve oturumu, PIN'ler) değil", async () => {
    assert.equal((await branches.createBranch({ id: "cesme", name: "Çeşme", kind: "fiziksel", posSource: "asilpos", openedOn: null })).ok, true);
    for (const key of durumlar.subeDurumAnahtarlari("cesme")) await ex(sql`insert into integration_state (key, value) values (${key}, ${JSON.stringify({ iz: key })}::jsonb) on conflict (key) do update set value = excluded.value`);
    await ex(sql`insert into integration_state (key, value) values ('sales.coverage.sube', '{"cesme":{"2026-12":"2026-12-04"},"marina":{}}'::jsonb) on conflict (key) do update set value = excluded.value`);
    await ex(sql`insert into staff_requests (kind, subject, title, payload, requested_by_name) values ('kasa-duzeltme', 'gun:2026-12-04:cesme', 'Çeşme isteği', '{}'::jsonb, 'Kasa'), ('kasa-duzeltme', 'gun:2026-12-04:marina', 'Marina isteği', '{}'::jsonb, 'Kasa')`);
    const { subeKayitlariParcalari } = await import("../src/server/sube-disa-aktarma");
    let metin = "";
    for await (const p of subeKayitlariParcalari(db, "cesme")) metin += p;
    const dosya = JSON.parse(metin) as { durum: Record<string, unknown>; tamam: boolean; tablolar: Record<string, { title?: string }[]>; satirSayilari: Record<string, number> };
    assert.deepEqual([dosya.tablolar.staff_requests.map((x) => x.title), dosya.satirSayilari.staff_requests], [["Çeşme isteği"], 1], "yalnız şubenin personel isteği");
    assert.equal(dosya.tamam, true);
    assert.deepEqual(dosya.durum["asilpos.kasa:cesme"], { iz: "asilpos.kasa:cesme" });
    assert.deepEqual(dosya.durum["sales.coverage.sube"], { "2026-12": "2026-12-04" }, "yalnız şubenin parçası");
    for (const k of ["parasut.settings:cesme", "parasut.token:cesme", "parasut.connect.onay:cesme", "asilpos.ilk-personel:cesme"]) {
      assert.ok(durumlar.subeDurumAnahtarlari("cesme").includes(k), k);
      assert.ok(!metin.includes(k), `${k} dosyada`);
    }
  });

  test("her engel tek başına reddeder ve hiçbir şey silinmez", async () => {
    await silinenSube("kas", "Kaş");
    const durum = async () => [!!(await branchRow("kas")), await n(sql`select count(*)::int as n from cash_counts where branch_id = 'kas'`)];
    const [{ id: tedarikci }] = await rows<{ id: number }>(sql`insert into suppliers (name, key) values ('Kaş Toptan', 'kas toptan') returning id`);
    const [{ id: mal }] = await rows<{ id: number }>(sql`insert into ingredients (name, category, unit) values ('Kaş unu', 'Un', 'gr') returning id`);
    const engeller: { ad: string; kur: () => Promise<unknown>; kaldir: () => Promise<unknown>; desen: RegExp }[] = [
      {
        ad: "fatura",
        kur: () => ex(sql`insert into invoices (date, supplier, category, branch_id) values ('2026-12-01', 'Kaş Toptan', 'Hammadde', 'kas')`),
        kaldir: () => ex(sql`delete from invoices where branch_id = 'kas'`),
        desen: /1 fatura var/,
      },
      {
        ad: "Paraşüt hesabı",
        kur: () => ex(sql`insert into invoices (date, supplier, category, parasut_account) values ('2026-12-01', 'Kaş Toptan', 'Hammadde', 'kas')`),
        kaldir: () => ex(sql`delete from invoices where parasut_account = 'kas'`),
        desen: /Paraşüt hesabından/,
      },
      {
        ad: "kasadan ödenen cari kaydı",
        kur: async () => {
          const [{ id: c }] = await rows<{ id: number }>(sql`insert into cash_outs (date, branch_id, amount, created_by_name) values ('2026-12-01', 'kas', 20, 'Kasa') returning id`);
          await ex(sql`insert into supplier_entries (supplier_id, kind, date, amount, method, cash_out_id, created_by_name) values (${tedarikci}, 'odeme', '2026-12-01', 20, 'kasa', ${c}, 'Kasa')`);
        },
        kaldir: () => ex(sql`delete from supplier_entries where supplier_id = ${tedarikci}`),
        desen: /kasasından ödenmiş 1 tedarikçi kaydı/,
      },
      {
        ad: "şubeler arası transfer",
        kur: () => ex(sql`insert into stock_entries (branch_id, date, kind, ingredient_id, qty, entered_qty, entered_unit, transfer_key) values ('kas', '2026-12-01', 'transfer', ${mal}, -5, 5, 'gr', 'tr-1')`),
        kaldir: () => ex(sql`delete from stock_entries where transfer_key = 'tr-1'`),
        desen: /1 şubeler arası transfer/,
      },
      {
        ad: "borca bağlı harcama",
        kur: async () => {
          const [{ id: k }] = await rows<{ id: number }>(sql`insert into expense_categories (name) values ('Kaş gideri') returning id`);
          const [{ id: b }] = await rows<{ id: number }>(sql`insert into supplier_entries (supplier_id, kind, date, amount, cost_mode, category_id, created_by_name) values (${tedarikci}, 'borc', '2026-12-01', 90, 'gider', ${k}, 'Asıl') returning id`);
          await ex(sql`insert into expense_entries (date, category_id, amount, branch_id, supplier_entry_id) values ('2026-12-01', ${k}, 90, 'kas', ${b})`);
        },
        kaldir: async () => {
          await ex(sql`delete from expense_entries where branch_id = 'kas'`);
          await ex(sql`delete from supplier_entries where supplier_id = ${tedarikci}`);
        },
        desen: /1 harcaması Tedarikçiler'deki borca bağlı/,
      },
      {
        // Şube Silinenler'deyken kapanan ay: kaydı ay açılmadan silinmez
        ad: "kapanmış ayda para kaydı",
        kur: () => ex(sql`insert into integration_state (key, value) values ('donem.kapali', ${JSON.stringify({ months: { "2026-12": { at: new Date().toISOString(), by: "Asıl" } } })}::jsonb) on conflict (key) do update set value = excluded.value`),
        kaldir: () => ex(sql`update integration_state set value = '{"months":{}}'::jsonb where key = 'donem.kapali'`),
        desen: /kapanmış ayda kaydı var \(Aralık 2026\).* ya da şubeyi Silinenler'de bırakın/,
      },
      {
        // Liste şablonun şubesiyle açılır (tetikleyici); şablon sonradan bu şubeye geçmişse Marina'nın listesi ona bağlı kalır
        ad: "başka şubenin bu şablonla açtığı liste",
        kur: async () => {
          const [{ id: t }] = await rows<{ id: number }>(sql`insert into checklist_templates (name, branch_id, schedule) values ('Kaş açılış', 'marina', 'event') returning id`);
          await ex(sql`insert into checklist_runs (template_id, date, name, items, branch_id) values (${t}, '2026-12-01', 'Kaş açılış', '[]'::jsonb, 'marina')`);
          await ex(sql`update checklist_templates set branch_id = 'kas' where id = ${t}`);
        },
        kaldir: async () => {
          await ex(sql`delete from checklist_runs where name = 'Kaş açılış'`);
          await ex(sql`delete from checklist_templates where name = 'Kaş açılış'`);
        },
        desen: /kontrol listesi şablonuyla 1 liste/,
      },

      {
        ad: "başka şubenin ayar bağı",
        kur: () => ex(sql`insert into branch_settings (branch_id, grp, value, same_as) values ('marina', 'kalici-test', '{}'::jsonb, 'kas')`),
        kaldir: () => ex(sql`delete from branch_settings where grp = 'kalici-test'`),
        desen: /1 ayar başka şubede/,
      },
      {
        ad: "müdür hesabı",
        kur: () => ex(sql`insert into users (email, name, password_hash, role, branch_id) values ('kas-mudur@ornek.com', 'Kaş müdür', 'x', 'manager', 'kas')`),
        kaldir: () => ex(sql`delete from users where email = 'kas-mudur@ornek.com'`),
        desen: /1 müdür hesabı/,
      },
    ];
    for (const e of engeller) {
      await e.kur();
      const on = await branches.purgePreview({ id: "kas" });
      assert.ok(on.ok && on.data.engeller.length === 1 && e.desen.test(on.data.engeller[0].metin), `${e.ad}: ${JSON.stringify(on)}`);
      const r = await branches.purgeBranch({ id: "kas", confirmName: "Kaş" });
      assert.ok(!r.ok && r.error.startsWith("Kaş kalıcı silinemez: ") && e.desen.test(r.error), `${e.ad}: ${JSON.stringify(r)}`);
      assert.deepEqual(await durum(), [true, 1], `${e.ad}: hiçbir şey silinmedi`);
      await e.kaldir();
    }
    // Engeller kalkınca silinir
    assert.equal((await branches.purgeBranch({ id: "kas", confirmName: "kaş" })).ok, true);
    assert.equal(await branchRow("kas"), undefined);
    // Stok defteri değişmez ve silinmez (tetikleyici): defteri olan şube Silinenler'de kalır
    await silinenSube("datca", "Datça");
    await ex(sql`insert into stock_ledger_periods (branch_id, opening_count_month, starts_on) values ('datca', '2026-10', '2026-11-01')`);
    const on = await branches.purgePreview({ id: "datca" });
    assert.ok(on.ok && on.data.engeller.length === 1 && /stok defterinde 1 dönem var/.test(on.data.engeller[0].metin), JSON.stringify(on));
    const r = await branches.purgeBranch({ id: "datca", confirmName: "Datça" });
    assert.ok(!r.ok && /stok defterinde 1 dönem var/.test(r.error), JSON.stringify(r));
    assert.ok(await branchRow("datca"));
    assert.equal(await n(sql`select count(*)::int as n from cash_counts where branch_id = 'datca'`), 1);
  });

  test("para kaydıyla yarış (paraKaydiKilidi): önce yazılan fatura silmeyi durdurur; silme önce biterse kayıt yazılmaz, sahipsiz satır kalmaz", async () => {
    const { paraKaydiKilidi } = await import("../src/server/para");
    const { assertMonthOpen, closedMonthsLocked } = await import("../src/server/closed-period");
    const kilitteBekler = async () => {
      for (let i = 0; i < 100; i++) {
        const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
        if (r.n) return true;
        await new Promise((x) => setTimeout(x, 50));
      }
      return false;
    };
    await silinenSube("yaris", "Yarış");
    // Kayıt önce kilitler: kalıcı silme bekler, faturayı görür
    let silme!: ReturnType<typeof branches.purgeBranch>;
    await db.transaction(async (tx) => {
      await paraKaydiKilidi(tx, "TRY", "yaris");
      silme = branches.purgeBranch({ id: "yaris", confirmName: "Yarış" });
      assert.ok(await kilitteBekler(), "kalıcı silme şube satırında bekler");
      const [{ n: donemKilidi }] = await admin`
        select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database where d.datname = ${DB_NAME} and l.locktype = 'advisory'`;
      assert.equal(donemKilidi, 0, "satırı beklerken dönem kilidi tutulmaz (önce şube satırı, sonra dönem)");
      await assertMonthOpen(tx, "2026-12");
      await tx.execute(sql`insert into invoices (date, supplier, category, branch_id) values ('2026-12-11', 'Yarış Toptan', 'Hammadde', 'yaris')`);
    });
    const r = await silme;
    assert.ok(!r.ok && r.error.startsWith("Yarış kalıcı silinemez: ") && /fatura/i.test(r.error), JSON.stringify(r));
    assert.ok(await branchRow("yaris"));
    assert.equal(await n(sql`select count(*)::int as n from cash_counts where branch_id = 'yaris'`), 1, "hiçbir satır silinmedi");
    await ex(sql`delete from invoices where branch_id = 'yaris'`);
    // Silme önce kilitler (kalıcı silmenin işlemi, aynı sırayla): kayıt bekler, şube gidince yabancı anahtarda reddedilir
    let kayit!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from branches where id = 'yaris' for update`);
      kayit = db
        .transaction(async (k) => {
          await paraKaydiKilidi(k, "TRY", "yaris");
          await k.execute(sql`insert into cash_counts (date, branch_id, amount, user_name) values ('2026-12-12', 'yaris', 20, 'Kasa')`);
        })
        .then(
          () => "yazıldı",
          (e: unknown) => e,
        );
      assert.ok(await kilitteBekler(), "kayıt şube satırında bekler");
      assert.deepEqual(await ks.kaliciSilmeEngelleri(tx, "yaris", await closedMonthsLocked(tx)), []);
      await ks.kaliciSilmeUygula(tx, "yaris");
    });
    const sonuc = await kayit;
    assert.ok(sonuc instanceof Error && /cash_counts_branch_id/.test(`${sonuc.message} ${String((sonuc as { cause?: unknown }).cause)}`), `kayıt yabancı anahtarda reddedilir: ${String(sonuc)}`);
    assert.equal(await branchRow("yaris"), undefined);
    assert.equal(await n(sql`select count(*)::int as n from cash_counts where branch_id = 'yaris'`), 0, "sahipsiz satır yok");
  });

  test("açık, Silinenler'de olmayan ve sabit şube kalıcı silinmez", async () => {
    const acik = { ok: false, error: "Marina Silinenler'de değil: kalıcı silmeden önce Silinenler'e taşıyın" };
    assert.deepEqual(await branches.purgeBranch({ id: "marina", confirmName: "Marina" }), acik);
    assert.deepEqual(await branches.purgePreview({ id: "marina" }), acik);
    assert.equal((await branches.createBranch({ id: "fethiye", name: "Fethiye", kind: "fiziksel", posSource: "asilpos", openedOn: null })).ok, true);
    assert.equal((await branches.updateBranch({ id: "fethiye", active: false })).ok, true);
    assert.deepEqual(await branches.purgeBranch({ id: "fethiye", confirmName: "Fethiye" }), { ok: false, error: "Fethiye Silinenler'de değil: kalıcı silmeden önce Silinenler'e taşıyın" });
    assert.deepEqual(await branches.purgeBranch({ id: "tuzla", confirmName: "Tuzla" }), { ok: false, error: "Tuzla silinemez" });
    assert.deepEqual(await branches.purgeBranch({ id: "yok", confirmName: "Yok" }), { ok: false, error: "Şube bulunamadı" });
    assert.ok(await branchRow("marina"));
    assert.ok(await branchRow("fethiye"));
  });
});
