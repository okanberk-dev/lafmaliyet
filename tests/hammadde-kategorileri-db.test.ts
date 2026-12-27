// Hammadde kategorileri ve sayım grupları gerçek Postgres'te (P6b; docs/AYARLAR.md; göç 0142, src/server/ingredient-lists.ts,
// src/server/actions/ingredient-lists.ts):
// - Göç dolu veritabanında: hammaddelerin tek satırı değişmez, iki tablo tohumla dolar, göçten önceki şemanın sorguları
//   çalışır, ikinci koşu bir şey değiştirmez.
// - Ekleme, ad değiştirme (A ↔ B dahil), sıralama, pasife alma, silme; işlem geçmişi; yalnız yönetici; bayat liste reddi;
//   kaydın döndürdüğü listeye dayanan ikinci kayıt; uzun süren yazımda 5 sn sınırı; ad temizliği.
// - Hammadde formu ve "Listeye ekle": pasif ve silinmiş değer yeni seçilemez, kaydınki ve listede olmayan eski değer kalır;
//   formda yazılan kategori listeye girer. Silme ile bu iki yazım sıraya girer (belirli sırayla, tablo kilidiyle).
// - Kayıtlarda aynı adın iki yazımı duruyorsa eklenen satır yazılanı üstlenir.
// - Stok defteri (açılış dondurma, açılışa ekleme, mühür, yeniden mühür) ile grup silme: hesaptan sonra silinen grup deftere
//   yazılmaz, yazım sürerken silme onu bekler ve reddedilir.
// - Ad değişince kasa, arama, zayi ve mal girişi yeni adı, kayıtlar eski değeri gösterir.
//
// HAMMADDE_LISTE_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen kullanıcı):
// test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/hammadde-kategorileri-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { currentMonthTR } from "../src/lib/calc/engine";
import type { IngredientListKind } from "../src/lib/ingredient-lists";
import type { NamedItem } from "../src/lib/named-list";
import type { IngredientListInput, IngredientListSeen } from "../src/server/actions/ingredient-lists";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { LIST_MIGRATION, SEEDED_COUNT_GROUPS, SEEDED_INGREDIENT_CATEGORIES } from "./helpers/hammadde-listeleri";

const SERVER_URL = process.env.HAMMADDE_LISTE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_hammadde_liste_${process.pid}`;
const OLD = "Eski raf";
const K = "kategori" as const;
const G = "sayim-grubu" as const;

describe("hammadde kategorileri ve sayım grupları: veritabanında", { skip: !SERVER_URL && "HAMMADDE_LISTE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/ingredient-lists");
  let ingredients: typeof import("../src/server/actions/ingredients");
  let count: typeof import("../src/app/panel/sayim/actions");
  let tmp = "";
  let role: "admin" | "staff" = "admin";
  /** Eylemlerin istediği sayfa yenilemesi */
  let refreshed = 0;

  const recordDump = async () => JSON.stringify([await db.execute(sql`SELECT * FROM ingredients ORDER BY id`), await db.execute(sql`SELECT * FROM stock_ledger_periods ORDER BY id`)]);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "hammadde-liste-testi-icin-en-az-otuz-iki-karakter" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => void refreshed++, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    // Göçün öncesi: 0141'e kadar
    tmp = mkdtempSync(join(tmpdir(), "hammadde-liste-goc-"));
    cpSync("drizzle", join(tmp, "drizzle"), { recursive: true });
    const journalPath = join(tmp, "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const cut = journal.entries.findIndex((e) => e.tag === LIST_MIGRATION);
    assert.ok(cut > 0, `${LIST_MIGRATION} günlükte yok`);
    journal.entries = journal.entries.slice(0, cut);
    writeFileSync(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: join(tmp, "drizzle") });
  });

  after(async () => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const table = (kind: IngredientListKind) => (kind === K ? s.ingredientCategories : s.countGroups);
  const list = async (kind: IngredientListKind): Promise<NamedItem[]> => {
    const t = table(kind);
    return db.select({ key: t.key, name: t.name, active: t.active }).from(t).orderBy(asc(t.sortOrder));
  };
  const row = async (kind: IngredientListKind, key: string) => (await list(kind)).find((c) => c.key === key);
  /** Güncel listeye dayanan formun kaydı */
  const save = async (kind: IngredientListKind, rows: IngredientListInput[], base?: IngredientListSeen) => actions.saveIngredientList(kind, rows, base ?? (await list(kind)));
  const edit = async (kind: IngredientListKind, change: (rows: NamedItem[]) => void, extra: string[] = []) => {
    const rows = await list(kind);
    change(rows);
    return save(kind, [...rows, ...extra.map((name) => ({ key: null, name, active: true }))]);
  };
  const add = (kind: IngredientListKind, ...names: string[]) => edit(kind, () => {}, names);
  const set = (key: string, patch: Partial<NamedItem>) => (rows: NamedItem[]) => void Object.assign(rows.find((r) => r.key === key)!, patch);
  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    if (!r.ok) assert.fail(r.error);
    return r.data;
  };
  const refused = async (r: Promise<{ ok: boolean; error?: string }>, re: RegExp) => {
    const x = await r;
    assert.equal(x.ok, false, "reddedilmeliydi");
    assert.match(x.error ?? "", re);
  };
  const lastLog = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];

  const formOf = (name: string, p: Partial<Parameters<typeof ingredients.saveIngredient>[0]> = {}) => ({
    id: null, name, category: "Diğer", supplier: null, packageDesc: null, packagePrice: 10, packageSize: 1000, unit: "gr" as const, vatRate: 0.01, note: null,
    isEstimate: false, priceSource: "manual" as const, countUnit: "KG" as const, countGroup: "TATLILAR", active: true, ...p,
  });
  const ing = async (name: string) => (await db.select().from(s.ingredients).where(eq(s.ingredients.name, name)))[0];
  const place = async (name: string) => {
    const i = await ing(name);
    return i && [i.category, i.countGroup];
  };
  const countItem = (name: string, group: string) => count.addCountItem({ month: currentMonthTR(), name, group, countUnit: "ADET", packageSize: 1, branchId: "tuzla" });
  const drop = (name: string) => db.delete(s.ingredients).where(eq(s.ingredients.name, name));
  /** `conn`un veritabanında bu kadar oturum kilit bekliyor ya da `done` bitti (öbür veritabanlarının kilitleri sayılmaz) */
  const waitingOn = async (conn: postgres.Sql, n: number, done: () => boolean) => {
    for (let i = 0; i < 200; i++) {
      const [{ c }] = await conn<{ c: number }[]>`select count(distinct l.pid)::int as c from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()`;
      if (c >= n || done()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail("kilit beklenmedi");
  };
  const track = <T>(p: Promise<T>) => {
    const t = { p, done: false };
    void p.finally(() => (t.done = true)).catch(() => {});
    return t;
  };

  test("göç dolu veritabanında: hammaddeler bayt bayt aynı, listeler tohumdan, eski sorgular çalışır, ikinci koşu bir şey değiştirmez", async () => {
    assert.equal((await db.execute(sql`SELECT coalesce(to_regclass('ingredient_categories'), to_regclass('count_groups')) AS t`))[0].t, null, "göçten önce tablolar yok");
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const value = (category: string, countGroup: string | null, i: number) => ({ name: `${category} malzemesi`, category, countGroup, countUnit: countGroup ? ("KG" as const) : null, unit: "gr" as const, packagePrice: 10 + i, packageSize: 1000, sortOrder: i });
    await db.insert(s.ingredients).values([...SEEDED_INGREDIENT_CATEGORIES.map((c, i) => value(c.key, SEEDED_COUNT_GROUPS[i % 5].key, i)), value(OLD, "ESKİ GRUP", 90), value("Sarf", null, 91)]);
    await db.insert(s.stockLedgerPeriods).values({
      branchId: "tuzla", openingCountMonth: "2026-09", startsOn: "2026-10-01", status: "acik", createdBy: "test",
      openingLayers: { month: "2026-09", startsOn: "2026-10-01", lines: [{ group: "DEFTERDEKİ GRUP" }, { group: "TATLILAR" }], extras: [], value: 0, complete: true } as never,
    });
    const before = await recordDump();

    await migrate(db, { migrationsFolder: "drizzle" });
    assert.equal(await recordDump(), before, "göç kayıtlara dokunmaz");
    assert.deepEqual(await list(K), SEEDED_INGREDIENT_CATEGORIES);
    assert.deepEqual(await list(G), SEEDED_COUNT_GROUPS);
    // Eski kod tabloları bilmez: kendi değerleriyle yazmaya devam eder, yeni kod o kaydı kendi adıyla gösterir
    await db.insert(s.ingredients).values(value("Elle yazılmış", "ELLE GRUP", 92));
    await drop("Elle yazılmış malzemesi");
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual([(await list(K)).length, (await list(G)).length], [11, 9]);

    // Eylemler göçten sonra yüklenir; oturum taklit
    const [u] = await db.insert(s.users).values({ email: "test@laffogato.net", name: "Test", passwordHash: "x", role: "admin" }).returning();
    const require = createRequire(import.meta.url);
    const p = require.resolve("../src/server/auth/dal");
    const me = async () => ({ ...u, role });
    const requireAdmin = async () => {
      if (role !== "admin") throw new Error("yetki yok");
      return me();
    };
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { getCurrentUser: me, requireUser: me, getUser: me, ...dalCapabilities(me), requireAdmin } } as unknown as NodeJS.Module;
    actions = await import("../src/server/actions/ingredient-lists");
    ingredients = await import("../src/server/actions/ingredients");
    count = await import("../src/app/panel/sayim/actions");
  });

  test("ad değiştirme: hammaddeler aynı, yalnız görünen ad değişir; iki ad yer değiştirebilir; işlem geçmişi; farksız kayıt iz bırakmaz", async () => {
    const records = await recordDump();
    for (const [kind, a, b, action] of [
      [K, "Süt", "Toz", "Hammadde kategorileri güncellendi"],
      [G, "TOZ ÜRÜNLER", "TATLILAR", "Sayım grupları güncellendi"],
    ] as const) {
      const first = await list(kind);
      ok(await edit(kind, (rows) => (set(a, { name: "  Yeni A " })(rows), set(b, { name: "Yeni B" })(rows))));
      assert.deepEqual([(await row(kind, a))?.name, (await row(kind, b))?.name], ["Yeni A", "Yeni B"]);
      const log = await lastLog();
      assert.deepEqual([log.action, log.detail, log.userName, log.branchId], [action, `“${a}” → “Yeni A” · “${b}” → “Yeni B”`, "Test", null]);
      // Yer değiştirme tekil ad kısıtına takılmaz
      ok(await edit(kind, (rows) => (set(a, { name: "Yeni B" })(rows), set(b, { name: "Yeni A" })(rows))));
      assert.deepEqual([(await row(kind, a))?.name, (await row(kind, b))?.name], ["Yeni B", "Yeni A"]);
      // Başka satırın ilk adı verilemez: ekranda iki ayrı satır aynı kaydı anlatırdı
      await refused(edit(kind, set(a, { name: b })), /ilk adı; başka bir ad yazın/);
      ok(await edit(kind, (rows) => (set(a, { name: a })(rows), set(b, { name: b })(rows))));
      assert.deepEqual(await list(kind), first);
      const n = (await lastLog()).id;
      assert.deepEqual(ok(await edit(kind, () => {})), first);
      assert.equal((await lastLog()).id, n);
    }
    assert.equal(await recordDump(), records);
  });

  test("ekleme, sıralama, ad temizliği; aynı görünen ad, eski kaydın adı ve grupsuzların başlığı alınamaz; eski değeri yeni satır üstlenir", async () => {
    ok(await add(K, " Kuru ​  baharat­ "));
    assert.deepEqual(await row(K, "Kuru baharat"), { key: "Kuru baharat", name: "Kuru baharat", active: true });
    assert.deepEqual([(await lastLog()).action, (await lastLog()).detail], ["Hammadde kategorisi eklendi", "Kuru baharat"]);
    await refused(add(K, "KURU BAHARAT"), /iki kez yazılmış/);
    await refused(add(K, "Ku⁠ru baharat"), /iki kez yazılmış/);
    await refused(add(K, "​ ­"), /gerekli/);
    ok(await edit(K, (rows) => void rows.unshift(rows.pop()!)));
    assert.deepEqual([(await list(K))[0].key, (await lastLog()).detail], ["Kuru baharat", "sıra değişti"]);
    ok(await actions.deleteIngredientListItem(K, "Kuru baharat"));
    assert.deepEqual([(await lastLog()).action, (await lastLog()).detail], ["Hammadde kategorisi silindi", "Kuru baharat"]);
    assert.deepEqual(await list(K), SEEDED_INGREDIENT_CATEGORIES);

    // Listede olmayan değer ekranda kendi adıyla durur: adı başka satıra verilmez, başka yazımla eklenen satır onu üstlenir
    await refused(edit(K, set("Toz", { name: OLD })), /adıyla kayıtlı hammaddeler var/);
    await refused(edit(G, set("TATLILAR", { name: "Eski grup" })), /adıyla kayıtlı hammadde ya da eski sayım var/);
    await refused(edit(G, set("TATLILAR", { name: "Defterdeki grup" })), /eski sayım var/);
    await refused(add(G, "diğer"), /grubu boş kalemlerin başlığı/);
    const records = await recordDump();
    ok(await add(K, "ESKİ RAF"));
    ok(await add(G, "Eski Grup", "Defterdeki Grup"));
    assert.deepEqual([(await row(K, OLD))?.name, (await row(G, "ESKİ GRUP"))?.name, (await row(G, "DEFTERDEKİ GRUP"))?.name], ["ESKİ RAF", "Eski Grup", "Defterdeki Grup"]);
    assert.equal(await recordDump(), records);
    // Bütün listeyi taşımayan ve uydurma anahtarlı form yazmaz
    await refused(save(K, (await list(K)).slice(1)), /siz düzenlerken değişti/);
    await refused(save(K, [...(await list(K)), { key: "Uydurma", name: "Uydurma", active: true }]), /siz düzenlerken değişti/);
    await refused(actions.saveIngredientList("baska" as never, await list(K), await list(K)), /./);
  });

  test("silme: hammaddesi olan, geçmiş stok döneminde duran ve yerleşik satır silinmez; kodun yazdığı satır pasife de alınmaz", async () => {
    await refused(actions.deleteIngredientListItem(K, OLD), /“ESKİ RAF” kategorisinde 1 hammadde var; silmek yerine pasif yapın/);
    await refused(actions.deleteIngredientListItem(G, "ESKİ GRUP"), /1 hammadde var; silmek yerine pasif yapın/);
    await refused(actions.deleteIngredientListItem(G, "DEFTERDEKİ GRUP"), /geçmiş stok dönemlerinde duruyor; silmek yerine pasif yapın/);
    for (const key of ["Ambalaj", "Sos & Şurup", "Püre"]) await refused(actions.deleteIngredientListItem(K, key), /silinemez.*kullanmıyorsanız pasif yapın/);
    await refused(actions.deleteIngredientListItem(G, "AMBALAJ MALZEMELERİ"), /kullanmıyorsanız pasif yapın/);
    for (const [kind, key] of [[K, "Diğer"], [G, "DİĞER GIDA ÜRÜNLERİ"]] as const) {
      await refused(actions.deleteIngredientListItem(kind, key), /silinemez/);
      await refused(edit(kind, set(key, { active: false })), /pasife alınamaz/);
    }
    await refused(actions.deleteIngredientListItem(K, "Yok"), /bulunamadı/);
    // Mühürlü dönemin özeti de tutar
    await db.execute(sql`UPDATE stock_ledger_periods SET summary = '{"lines":[{"group":"MÜHÜRDEKİ"}]}'::jsonb`);
    ok(await add(G, "Mühürdeki"));
    assert.equal((await row(G, "MÜHÜRDEKİ"))?.name, "Mühürdeki");
    await refused(actions.deleteIngredientListItem(G, "MÜHÜRDEKİ"), /geçmiş stok dönemlerinde/);
    await db.execute(sql`UPDATE stock_ledger_periods SET summary = NULL`);
    ok(await actions.deleteIngredientListItem(G, "MÜHÜRDEKİ"));
  });

  test("hammadde formu: pasif ve silinmiş değer yeni seçilemez, kaydın bugünkü değeri (pasif ya da listede yok) kalır", async () => {
    ok(await add(K, "Geçici"));
    ok(await add(G, "GEÇİCİ GRUP"));
    ok(await ingredients.saveIngredient(formOf("Vitrin")));
    ok(await edit(K, set("Toz", { active: false })));
    ok(await edit(G, set("TATLILAR", { active: false })));
    const saveNew = (name: string, category: string, countGroup: string | null, categoryNew = false) => ingredients.saveIngredient(formOf(name, { category, countGroup, categoryNew }));
    await refused(saveNew("A", "Toz", "BAR"), /“Toz” kategorisi pasif/);
    await refused(saveNew("A", "Kahve", "TATLILAR"), /“TATLILAR” sayım grubu pasif/);
    ok(await actions.deleteIngredientListItem(K, "Geçici"));
    ok(await actions.deleteIngredientListItem(G, "GEÇİCİ GRUP"));
    await refused(saveNew("A", "Geçici", null), /kategori az önce silindi/);
    await refused(saveNew("A", "Kahve", "GEÇİCİ GRUP"), /sayım grubu az önce silindi/);
    assert.equal(await ing("A"), undefined, "reddedilen kayıt yazılmaz");
    // Bugünkü değer: pasif kategorili hammadde düzenlenir, değeri yerinde; pasif gruba başkası geçemez
    const toz = await ing("Toz malzemesi");
    ok(await ingredients.saveIngredient(formOf(toz.name, { id: toz.id, category: "Toz", countGroup: toz.countGroup, packagePrice: 77 })));
    assert.deepEqual([...(await place(toz.name))!, (await ing(toz.name)).packagePrice], ["Toz", toz.countGroup, 77]);
    const vitrin = await ing("Vitrin");
    ok(await ingredients.saveIngredient(formOf("Vitrin", { id: vitrin.id, packagePrice: 78 })));
    assert.deepEqual([await place("Vitrin"), (await ing("Vitrin")).packagePrice], [["Diğer", "TATLILAR"], 78]);
    // Listedeki adın başka yazımıyla duran eski değer de düzenlemede yerinde kalır
    await db.update(s.ingredients).set({ category: "kahve" }).where(eq(s.ingredients.id, vitrin.id));
    ok(await ingredients.saveIngredient(formOf("Vitrin", { id: vitrin.id, category: "kahve", countGroup: null })));
    assert.deepEqual(await place("Vitrin"), ["kahve", null]);
    await drop("Vitrin");
    // Listede olmayan değer: satırı silinmiş gibi yapılır (eski kodun yazdığı kayıt)
    await db.delete(s.ingredientCategories).where(eq(s.ingredientCategories.key, OLD));
    await db.delete(s.countGroups).where(eq(s.countGroups.key, "ESKİ GRUP"));
    const old = await ing(`${OLD} malzemesi`);
    ok(await ingredients.saveIngredient(formOf(old.name, { id: old.id, category: OLD, countGroup: "ESKİ GRUP", packagePrice: 5 })));
    assert.deepEqual(await place(old.name), [OLD, "ESKİ GRUP"]);
    assert.equal(await row(K, OLD), undefined, "düzenleme listeye satır eklemez");
    // Hammaddesi duran eski grup bugünkü gibi seçilebilir
    ok(await saveNew("B", "Kahve", "ESKİ GRUP"));
    await drop("B");
    ok(await edit(K, set("Toz", { active: true })));
    ok(await edit(G, set("TATLILAR", { active: true })));
  });

  test("formda yazılan kategori: listeye eklenir ve iz bırakır; yazım farkı bugünkü satıra gider, eski değer üstlenilir; pasifi yeniden açmaz", async () => {
    const saveNew = (name: string, category: string) => ingredients.saveIngredient(formOf(name, { category, categoryNew: true }));
    ok(await saveNew("Tarçın", " Baharat  rafı "));
    assert.deepEqual([await place("Tarçın"), (await list(K)).at(-1)], [["Baharat rafı", "TATLILAR"], { key: "Baharat rafı", name: "Baharat rafı", active: true }]);
    const logs = await db.select({ a: s.activityLog.action, d: s.activityLog.detail }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(2);
    assert.deepEqual([logs[1], logs[0].a], [{ a: "Hammadde kategorisi eklendi", d: "Baharat rafı" }, "Yeni hammadde"]);
    const size = (await list(K)).length;
    ok(await saveNew("Karanfil", "baharat RAFI"));
    assert.deepEqual([await place("Karanfil"), (await list(K)).length], [["Baharat rafı", "TATLILAR"], size], "aynı ad ikinci satır açmaz");
    ok(await saveNew("Kakule", "eski RAF"));
    assert.deepEqual([(await place("Kakule"))![0], (await row(K, OLD))?.name], [OLD, "eski RAF"], "kayıtlardaki değer üstlenilir");
    ok(await edit(K, set("Baharat rafı", { active: false })));
    await refused(saveNew("Zerdeçal", "Baharat rafı"), /pasif; başka birini seçin/);
    await refused(saveNew("Zerdeçal", "=SUM"), /harf ya da rakamla/);
    // Kayıt başka nedenle reddedilirse kategori de eklenmez
    await refused(saveNew("Tarçın", "Yarım kalan"), /zaten var/);
    assert.deepEqual([await row(K, "Yarım kalan"), await ing("Zerdeçal")], [undefined, undefined]);
    for (const n of ["Tarçın", "Karanfil", "Kakule"]) await drop(n);
    ok(await actions.deleteIngredientListItem(K, "Baharat rafı"));
    // İki kişi aynı yeni kategoriyi aynı anda yazar: tek satır, iki hammadde aynı değerde
    const both = await Promise.all([saveNew("Çift 1", "Yeni çift"), saveNew("Çift 2", "YENİ ÇİFT")]);
    assert.deepEqual(both.map((r) => r.ok), [true, true], JSON.stringify(both));
    assert.equal((await list(K)).filter((c) => /çift/i.test(c.name)).length, 1);
    assert.equal((await ing("Çift 1")).category, (await ing("Çift 2")).category);
    const key = (await ing("Çift 1")).category;
    for (const n of ["Çift 1", "Çift 2"]) await drop(n);
    ok(await actions.deleteIngredientListItem(K, key));
  });

  test("aynı adın iki yazımı kayıtlarda: eklenen satır yazılanı üstlenir (Ayarlar, hammadde formu, defterdeki grup); birebir yoksa seçim belirli", async () => {
    const put = (name: string, category: string, countGroup: string | null = null) => db.insert(s.ingredients).values({ name, category, countGroup, unit: "gr", packagePrice: 1, packageSize: 1, sortOrder: 500 });
    const names = ["Elma", "Armut", "Ayva"];
    // Kayıtların okunduğu sıra sonucu değiştirmez: iki ekleme sırası da denenir
    for (const spellings of [["meyve", "Meyve"], ["Meyve", "meyve"]]) {
      for (const [i, v] of [...spellings, spellings[0]].entries()) await put(names[i], v, `${v} rafı`);
      for (const typed of ["Meyve", "meyve"]) {
        ok(await add(K, typed));
        assert.deepEqual((await list(K)).at(-1), { key: typed, name: typed, active: true }, `Ayarlar'dan “${typed}”`);
        await db.delete(s.ingredientCategories).where(eq(s.ingredientCategories.key, typed));
        ok(await ingredients.saveIngredient(formOf("Kiraz", { category: typed, categoryNew: true })));
        assert.deepEqual([(await place("Kiraz"))![0], (await row(K, typed))?.name], [typed, typed], `formdan “${typed}”`);
        await drop("Kiraz");
        await db.delete(s.ingredientCategories).where(eq(s.ingredientCategories.key, typed));
        ok(await add(G, `${typed} rafı`));
        assert.equal((await list(G)).at(-1)?.key, `${typed} rafı`);
        await db.delete(s.countGroups).where(eq(s.countGroups.key, `${typed} rafı`));
      }
      ok(await add(K, "MEYVE"));
      assert.deepEqual((await list(K)).at(-1), { key: "Meyve", name: "MEYVE", active: true }, "birebir yoksa sıradaki ilk");
      await db.delete(s.ingredientCategories).where(eq(s.ingredientCategories.key, "Meyve"));
      for (const n of names) await drop(n);
    }
  });

  test("\"Listeye ekle\": kalemi olmayan yeni gruba da eklenir, dönen ad Ayarlar'daki; pasif ve silinmiş grup reddedilir; pasif kategori yeni kaleme verilmez", async () => {
    ok(await add(G, "BAR ALTI"));
    ok(await edit(G, set("BAR ALTI", { name: "BAR" })));
    const added = ok(await countItem("Kürdan", "BAR ALTI"));
    assert.deepEqual([added.group, added.groupKey], ["BAR", "BAR ALTI"], "form süzgecini değerle geçirir, adı gösterir");
    assert.deepEqual(await place("Kürdan"), ["Diğer", "BAR ALTI"]);
    // Grubun en sık kategorisi pasifse öneri açık olanlardan
    const [g] = (await place("Kahve malzemesi"))!.slice(1) as string[];
    ok(await edit(K, set("Kahve", { active: false })));
    ok(await countItem("Filtre", g));
    assert.notEqual((await ing("Filtre")).category, "Kahve");
    ok(await edit(K, set("Kahve", { active: true })));
    await drop("Kürdan");
    ok(await edit(G, set("BAR ALTI", { active: false })));
    await refused(countItem("Kürdan", "BAR ALTI"), /sayım grubu bulunamadı/);
    ok(await actions.deleteIngredientListItem(G, "BAR ALTI"));
    await refused(countItem("Kürdan", "BAR ALTI"), /sayım grubu bulunamadı/);
    ok(await countItem("Kürdan", "ESKİ GRUP"));
    for (const n of ["Kürdan", "Filtre"]) await drop(n);
  });

  test("görünen ad: kasanın mal girişi listesi, arama ve zayi yeni adı, kayıt eski değeri gösterir; listede olmayan kendi adıyla", async () => {
    ok(await edit(K, set("Püre", { name: "Meyve püresi" })));
    const { ingredientCategoryName } = await import("../src/server/ingredient-lists");
    const names = await db.select({ key: s.ingredients.category, name: ingredientCategoryName }).from(s.ingredients);
    assert.equal(names.find((r) => r.key === "Püre")?.name, "Meyve püresi");
    assert.equal(names.find((r) => r.key === "Sarf")?.name, "Sarf");
    const waste = await (await import("../src/server/data/waste")).wasteChoices();
    assert.equal(waste.find((w) => w.name === "Püre malzemesi")?.group, "Meyve püresi");
    const search = await (await import("../src/server/data/search")).loadSearchIndex();
    assert.match(search.find((e) => e.label === "Püre malzemesi")?.hint ?? "", /Meyve püresi/);
    const { createModel } = await import("../src/lib/calc/engine");
    const ds = await (await import("../src/server/data/dataset")).loadDataset();
    assert.deepEqual([ds.ingredientCategories?.find((c) => c.key === "Püre")?.name, ds.countGroups?.length], ["Meyve püresi", (await list(G)).length]);
    assert.ok(createModel(ds).ds.ingredients.some((i) => i.category === "Püre"), "model kayıttaki değerle çalışır");
    ok(await edit(K, set("Püre", { name: "Püre" })));
  });

  test("bayat form: önceden açılmış sekmenin kaydı başkasının ad, aktiflik ve sıra değişikliğini geri alamaz; iki liste birbirini bayatlatmaz", async () => {
    const cases: [string, (rows: NamedItem[]) => void][] = [
      ["ad", set("Tatlı", { name: "Pasta" })],
      ["aktiflik", set("Dondurma", { active: false })],
      ["sıra", (rows) => void ([rows[0], rows[1]] = [rows[1], rows[0]])],
    ];
    for (const [what, change] of cases) {
      const [staleForm, staleBase] = [await list(K), await list(K)];
      ok(await edit(K, change));
      const saved = await list(K);
      assert.notDeepEqual(saved, staleBase, what);
      set("Süt", { active: false })(staleForm);
      const pages = refreshed;
      await refused(save(K, staleForm, staleBase), /siz düzenlerken değişti/);
      assert.equal(refreshed, pages + 1, `${what}: ret sayfayı yeniler`);
      assert.deepEqual(await list(K), saved, `${what}: başkasının değişikliği yerinde`);
    }
    await refused(actions.saveIngredientList(K, await list(K), undefined as never), /siz düzenlerken değişti/);
    const groupBase = await list(G);
    ok(await edit(K, (rows) => {
      set("Tatlı", { name: "Tatlı" })(rows);
      set("Dondurma", { active: true })(rows);
      [rows[0], rows[1]] = [rows[1], rows[0]];
    }));
    ok(await save(G, groupBase, groupBase));
  });

  test("kayıt, kaydedilen listeyi döner: sayfa yenilenmeden ona dayanan ikinci kayıt geçer", async () => {
    const first = await list(G);
    const saved = ok(await save(G, [...first, { key: null, name: " Ek  grup ", active: true }], first));
    assert.deepEqual(saved, await list(G));
    assert.deepEqual(saved.at(-1), { key: "Ek grup", name: "Ek grup", active: true });
    const next = ok(await save(G, saved.map((c) => (c.key === "Ek grup" ? { ...c, name: "Ek", active: false } : c)), saved));
    assert.deepEqual([next, next.at(-1)], [await list(G), { key: "Ek grup", name: "Ek", active: false }]);
    const pages = refreshed;
    assert.deepEqual(ok(await save(G, next, next)), next);
    assert.equal(refreshed, pages, "fark yokken sayfa yenilenmez");
    ok(await actions.deleteIngredientListItem(G, "Ek grup"));
  });

  test("uzun süren yazım: kaydetme, silme ve yeni kategorili hammadde yaklaşık 5 sn'de anlaşılır iletiyle döner; öbür hammadde kaydı beklemez", async () => {
    ok(await add(K, "Bekleyen"));
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const before = await list(K);
    const timed = async (run: () => Promise<{ ok: boolean; error?: string }>) => {
      const t = performance.now();
      const r = await run();
      return { r, ms: performance.now() - t };
    };
    try {
      await other.unsafe("begin; select pg_advisory_xact_lock_shared(hashtext('ingredient-lists'))");
      // Sınır kalkarsa test asılı kalmasın: kilit her durumda 9. saniyede bırakılır
      const release = setTimeout(() => void other.unsafe("rollback").catch(() => {}), 9000);
      try {
        const plain = await timed(() => ingredients.saveIngredient(formOf("Beklemeyen", { category: "Kahve" })));
        assert.deepEqual([plain.r.ok, plain.ms < 3000], [true, true], `paylaşımlı kilit birbirini beklemez (${Math.round(plain.ms)} ms)`);
        const results = await Promise.all([
          timed(() => save(K, before.map((c) => (c.key === "Bekleyen" ? { ...c, name: "Bekleyen iki" } : c)), before)),
          timed(() => actions.deleteIngredientListItem(K, "Bekleyen")),
          timed(() => ingredients.saveIngredient(formOf("Bekletilen", { category: "Yeni bekleyen", categoryNew: true }))),
        ]);
        for (const { r, ms } of results) {
          assert.equal(r.ok, false, "kilit tutulurken yazılmaz");
          assert.match(r.error ?? "", /Şu an panelde kayıt yazılıyor/);
          assert.ok(ms > 4500 && ms < 8000, `${Math.round(ms)} ms`);
        }
        assert.deepEqual([await list(K), await ing("Bekletilen")], [before, undefined]);
      } finally {
        clearTimeout(release);
      }
    } finally {
      await other.unsafe("rollback").catch(() => {});
      await other.end();
    }
    await drop("Beklemeyen");
    ok(await actions.deleteIngredientListItem(K, "Bekleyen"));
  });

  /** Yazan her işlem ile silme belirli sırayla: hedef tablo yazmaya karşı kısa süre kilitlenir (okuma serbest), önce başlayan
   * yazımında bekler, öbürü sonra başlar. Hangisi önce başlarsa başlasın listede olmayan değerle kayıt kalmaz */
  test("yarış: silme ile hammadde formu ve \"Listeye ekle\" sıraya girer; silinmiş değerle kayıt yazılmaz, kullanılan değer silinmez", async () => {
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    type Result = Promise<{ ok: boolean; error?: string }>;
    const writers: { name: string; kind: IngredientListKind; prepare: (value: string) => Promise<() => Result>; refusal: RegExp }[] = [
      { name: "yeni hammadde, kategori", kind: K, prepare: async (category) => () => ingredients.saveIngredient(formOf(`Y ${category}`, { category })), refusal: /kategori az önce silindi/ },
      { name: "yeni hammadde, sayım grubu", kind: G, prepare: async (countGroup) => () => ingredients.saveIngredient(formOf(`Y ${countGroup}`, { countGroup })), refusal: /sayım grubu az önce silindi/ },
      {
        name: "hammadde düzenleme",
        kind: K,
        prepare: async (category) => {
          const { id } = ok(await ingredients.saveIngredient(formOf(`Y ${category}`)));
          return () => ingredients.saveIngredient(formOf(`Y ${category}`, { id, category }));
        },
        refusal: /kategori az önce silindi/,
      },
      { name: "Listeye ekle", kind: G, prepare: async (group) => () => countItem(`Y ${group}`, group), refusal: /sayım grubu bulunamadı/ },
    ];
    const waiting = (n: number, done: () => boolean) => waitingOn(other, n, done);
    const kept = async (value: string) => (await db.select().from(s.ingredients)).filter((i) => i.category === value || i.countGroup === value).length;
    try {
      for (const [i, w] of writers.entries()) {
        for (const first of ["yazım", "silme"] as const) {
          const value = `Yarış ${i + 1}${first === "yazım" ? "a" : "b"}`;
          const label = `${w.name}, önce ${first}`;
          ok(await add(w.kind, value));
          const write = await w.prepare(value);
          assert.equal(await kept(value), 0);
          const locked = first === "yazım" ? "ingredients" : w.kind === K ? "ingredient_categories" : "count_groups";
          await other.unsafe(`begin; lock table ${locked} in share mode`);
          let writing: { p: Result; done: boolean };
          let deleting: { p: Result; done: boolean };
          try {
            if (first === "yazım") {
              writing = track(write());
              await waiting(1, () => writing.done);
              deleting = track(actions.deleteIngredientListItem(w.kind, value));
              await waiting(2, () => deleting.done);
            } else {
              deleting = track(actions.deleteIngredientListItem(w.kind, value));
              await waiting(1, () => deleting.done);
              writing = track(write());
              await waiting(2, () => writing.done);
            }
          } finally {
            await other.unsafe("commit");
          }
          const [written, deleted] = [await writing.p, await deleting.p];
          if (first === "yazım") {
            assert.equal(written.ok, true, `${label}: ${written.error}`);
            assert.equal(deleted.ok, false, `${label}: kullanılan satır silinmemeli`);
            assert.match(deleted.error ?? "", /silmek yerine pasif yapın/, label);
            assert.deepEqual([(await row(w.kind, value))?.key, await kept(value)], [value, 1], label);
          } else {
            assert.equal(deleted.ok, true, `${label}: ${deleted.error}`);
            assert.equal(written.ok, false, `${label}: silinmiş değerle yazılmamalı`);
            assert.match(written.error ?? "", w.refusal, label);
            assert.deepEqual([await row(w.kind, value), await kept(value)], [undefined, 0], label);
          }
        }
      }
    } finally {
      await other.end();
    }
  });

  test("stok defteri: hesaptan sonra silinen grup açılışa, eke, mühre ve yeniden mühre yazılmaz; yazım sürerken silme bekler ve reddedilir", async () => {
    const core = await import("../src/server/stok-defteri-muhur");
    const B = "marina";
    const P = s.stockLedgerPeriods;
    const item = async (name: string, countGroup: string) =>
      (await db.insert(s.ingredients).values({ name, category: "Diğer", countGroup, countUnit: "KG", unit: "gr", packagePrice: 100, packageSize: 1000, sortOrder: 600 }).returning({ id: s.ingredients.id }))[0].id;
    const counted = (month: string, ingredientId: number, qty: number) =>
      db.insert(s.stockCounts).values({ month, branchId: B, ingredientId, qty, factor: 1000 }).onConflictDoUpdate({ target: [s.stockCounts.month, s.stockCounts.branchId, s.stockCounts.ingredientId], set: { qty } });
    const period = async (status: "acik" | "muhurlu") => (await db.select().from(P).where(and(eq(P.branchId, B), eq(P.status, status))))[0];
    const groupIn = (x: { lines: { ingredientId: number; group: string }[] } | null | undefined, id: number) => x?.lines.find((l) => l.ingredientId === id)?.group;
    /** Yazan işlem açılmadan hemen önce `between` çalışır (hesap yapıldı, kilit alınmadı) */
    const raceBefore = (between: () => Promise<unknown>) =>
      new Proxy(db, {
        get(target, prop, receiver) {
          if (prop !== "transaction") return Reflect.get(target, prop, receiver);
          return async (fn: Parameters<typeof db.transaction>[0]) => (await between(), db.transaction(fn));
        },
      });
    /** Yönetici tek malzemeyi başka gruba taşır ve boşalan grubu siler */
    const moveAndDelete = async (id: number, key: string) => {
      await db.update(s.ingredients).set({ countGroup: "TATLILAR" }).where(eq(s.ingredients.id, id));
      return actions.deleteIngredientListItem(G, key);
    };
    const back = async (id: number, key: string) => {
      ok(await add(G, key));
      await db.update(s.ingredients).set({ countGroup: key }).where(eq(s.ingredients.id, id));
    };
    const GONE = /bu arada bir sayım grubu silindi/;
    const temporary = (r: { status: string; reason?: string; wait?: string }, re: RegExp, what: string) => {
      assert.equal(r.status, "bekliyor", `${what}: ${JSON.stringify(r)}`);
      assert.match(r.reason ?? "", re, what);
    };

    await db.insert(s.months).values(["2026-09", "2026-10"].map((month) => ({ month, branchId: B }))).onConflictDoNothing();
    ok(await add(G, "BAR ALTI"));
    const coffee = await item("Defter kahvesi", "BAR ALTI");
    await counted("2026-09", coffee, 4);
    await db.insert(P).values({ branchId: B, openingCountMonth: "2026-09", startsOn: "2026-10-01", status: "acik", createdBy: "test" });

    // Açılış dondurma
    const frozen = await core.finalizeLedgerOpening(B, { db: raceBefore(async () => void ok(await moveAndDelete(coffee, "BAR ALTI"))) });
    temporary(frozen, GONE, "dondurma");
    assert.deepEqual([frozen.status === "bekliyor" && frozen.wait, (await period("acik")).openingLayers], ["gecici", null]);
    await back(coffee, "BAR ALTI");
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      // Liste tam o an düzenleniyor: beklemeden döner
      await other.unsafe("begin; select pg_advisory_xact_lock(hashtext('ingredient-lists'))");
      const t = performance.now();
      temporary(await core.finalizeLedgerOpening(B), /şu an düzenleniyor/, "düzenlenen liste");
      assert.ok(performance.now() - t < 4000, "kilit beklenmez");
      await other.unsafe("rollback");
      // Dondurma defter kilidini (ledgerBranchLock) beklerken gelen silme onu bekler, sonra grubu defterde bulur
      await other.unsafe("begin");
      await other.unsafe("select pg_advisory_xact_lock(hashtext($1))", [`stok-defteri:${B}`]);
      const freezing = track(core.finalizeLedgerOpening(B));
      await waitingOn(other, 1, () => freezing.done);
      const deleting = track(moveAndDelete(coffee, "BAR ALTI"));
      await waitingOn(other, 2, () => deleting.done);
      assert.deepEqual([freezing.done, deleting.done], [false, false], "ikisi de sırada");
      await other.unsafe("rollback");
      assert.equal((await freezing.p).status, "donduruldu");
      await refused(deleting.p, /geçmiş stok dönemlerinde duruyor; silmek yerine pasif yapın/);
    } finally {
      await other.unsafe("rollback").catch(() => {});
      await other.end();
    }
    const opening = (await period("acik")).openingLayers!;
    assert.deepEqual([groupIn(opening, coffee), (await row(G, "BAR ALTI"))?.active], ["BAR ALTI", true], "defterdeki grup listede");

    // Açılışa ekleme
    ok(await add(G, "EK RAF"));
    const tea = await item("Defter çayı", "EK RAF");
    await counted("2026-09", tea, 2);
    const { id: periodId } = await period("acik");
    temporary(await core.addToLedgerOpening(B, { by: "test", periodId, db: raceBefore(async () => void ok(await moveAndDelete(tea, "EK RAF"))) }), GONE, "açılışa ekleme");
    assert.deepEqual((await period("acik")).openingLayers, opening, "açılış değişmedi");
    await back(tea, "EK RAF");
    assert.equal((await core.addToLedgerOpening(B, { by: "test", periodId })).status, "eklendi");
    assert.equal(groupIn((await period("acik")).openingLayers, tea), "EK RAF");

    // Mühür: Ekim'de listeye giren malzemenin grubu
    ok(await add(G, "MÜHÜR RAFI"));
    const sugar = await item("Defter şekeri", "MÜHÜR RAFI");
    for (const i of await db.select().from(s.ingredients)) if (i.countUnit && i.active) await counted("2026-10", i.id, 1);
    const seal = (conn = db) => core.sealLedgerPeriod(B, { by: "test", manual: true, db: conn });
    const sealed = await seal(raceBefore(async () => void ok(await moveAndDelete(sugar, "MÜHÜR RAFI"))));
    temporary(sealed, GONE, "mühür");
    assert.deepEqual([sealed.status === "bekliyor" && sealed.wait, await period("muhurlu")], ["gecici", undefined]);
    await back(sugar, "MÜHÜR RAFI");
    const done = await seal();
    assert.equal(done.status, "muhurlendi", JSON.stringify(done));
    assert.equal(groupIn((await period("acik")).openingLayers, sugar), "MÜHÜR RAFI");
    await refused(moveAndDelete(sugar, "MÜHÜR RAFI"), /geçmiş stok dönemlerinde duruyor/);

    // Yeniden mühür: mühürden sonra sayılan kalem sonraki açılışa girer
    ok(await add(G, "SON RAF"));
    const salt = await item("Defter tuzu", "SON RAF");
    await counted("2026-10", salt, 3);
    const target = await period("muhurlu");
    const [summary, next] = [target.summary, (await period("acik")).openingLayers];
    temporary(await core.resealLedgerPeriod(B, { by: "test", periodId: target.id, db: raceBefore(async () => void ok(await moveAndDelete(salt, "SON RAF"))) }), GONE, "yeniden mühür");
    assert.deepEqual([(await period("muhurlu")).summary, (await period("acik")).openingLayers], [summary, next], "hiçbir şey yazılmadı");
    await back(salt, "SON RAF");
    const resealed = await core.resealLedgerPeriod(B, { by: "test", periodId: target.id });
    assert.equal(resealed.status, "yeniden_muhurlendi", JSON.stringify(resealed));
    assert.equal(groupIn((await period("acik")).openingLayers, salt), "SON RAF");

    // Listede hiç olmamış eski değer, malzemesi ya da defterde kaydı durdukça kendi adıyla yazılır
    const { ledgerGroupsIssue } = await import("../src/server/ingredient-lists");
    await db.transaction(async (tx) => {
      assert.equal(await ledgerGroupsIssue(tx, [{ group: "ESKİ GRUP" }, { group: "DEFTERDEKİ GRUP" }, { group: "DİĞER" }, { group: "TATLILAR" }]), null);
      assert.match((await ledgerGroupsIssue(tx, [{ group: "TATLILAR" }, { group: "HİÇ OLMAYAN" }])) ?? "", GONE);
    });
  });

  test("yetki: yönetici olmayan listeyi yazamaz; eşzamanlı iki kayıttan biri yazar, öbürü bayat sayılır", async () => {
    const before = await list(K);
    role = "staff";
    try {
      assert.equal((await add(K, "Sızan")).ok, false);
      assert.equal((await actions.deleteIngredientListItem(K, "Atıştırmalık")).ok, false);
      assert.equal((await ingredients.saveIngredient(formOf("Sızan", { category: "Sızan", categoryNew: true }))).ok, false);
    } finally {
      role = "admin";
    }
    assert.deepEqual(await list(K), before);
    const res = await Promise.all(["Eşzamanlı A", "Eşzamanlı B"].map((name) => save(K, [...before, { key: null, name, active: true }], before)));
    assert.deepEqual(res.map((r) => r.ok).sort(), [false, true]);
    assert.equal((await list(K)).filter((c) => c.name.startsWith("Eşzamanlı")).length, 1);
  });
});
