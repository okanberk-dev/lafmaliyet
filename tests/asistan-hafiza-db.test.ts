// Panel asistanının hafızası gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.21): kişi başına anahtar-değer, aynı anahtar (yazımı
// farklı olsa da) güncellenir, aynı söz ikinci kez yazılmaz, en çok 20 (aynı anda gelen yazımlarda da); kişi yalnız kendi kaydını görür ve siler (gerçek oturumla); müdür,
// personel ve şubelerle sınırlı yönetici ne okur ne siler; rolü değişen kişinin hafızası isteğe girmez; kişi silinince kayıtları
// da gider; sohbetin kurulumu yalnız hafızası olan yöneticide blok ekler; işlem geçmişine yazılmaz; tam yedeğe girer ve geri
// yüklenir. Ağa istek gitmez (fetch her isteği reddeder).
//
// ASISTAN_HAFIZA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test o sunucuda kendi geçici veritabanını
// (lm_asistan_hafiza_<pid>) açar, migration'ları uygular, sonunda siler. Parola çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/asistan-hafiza-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { HAFIZA_MAX } from "../src/lib/assistant/hafiza";
import { hafizaMetin } from "../src/lib/assistant/hafiza-metin";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { NOT_OWN_KEY } from "../src/server/ai/assistant/hafiza-tool";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ASISTAN_HAFIZA_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_hafiza_${process.pid}`;
const ASIL = "asil@ornek.test";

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

type Key = "asil" | "ali" | "veli" | "sinirli" | "mudur" | "personel";
const KISILER: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff"; branchId: string | null; branchScoped: boolean; locale?: "en" }> = {
  asil: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  ali: { name: "Ali", email: "ali@ornek.test", role: "admin", branchId: null, branchScoped: false },
  veli: { name: "Veli", email: "veli@ornek.test", role: "admin", branchId: null, branchScoped: false },
  sinirli: { name: "Selin", email: "selin@ornek.test", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert", email: "mert@ornek.test", role: "manager", branchId: "tuzla", branchScoped: false },
  personel: { name: "Pelin", email: "pelin@ornek.test", role: "staff", branchId: "tuzla", branchScoped: false },
};

describe("asistanın hafızası: veritabanında", { skip: !SERVER_URL && "ASISTAN_HAFIZA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let hafiza: typeof import("../src/server/asistan-hafiza");
  let eylem: typeof import("../src/server/actions/asistan-hafiza");
  let service: typeof import("../src/server/ai/assistant/service");
  let araclar: typeof import("../src/server/ai/assistant/tools");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const realFetch = globalThis.fetch;
  const ag: string[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    // Sahte anahtar: modele istek gitseydi fetch reddederdi
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: randomBytes(32).toString("hex"), ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL, ANTHROPIC_API_KEY: "sahte-test-anahtari" });
    delete process.env.ASISTAN_KAPALI;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      ag.push(String(input));
      throw new Error("Testte ağ yok");
    }) as typeof fetch;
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const k of Object.keys(KISILER) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...KISILER[k], passwordHash: "x" }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    await db.insert(s.userBranchScopes).values({ userId: ids.sinirli, branchId: "tuzla" });
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    hafiza = await import("../src/server/asistan-hafiza");
    eylem = await import("../src/server/actions/asistan-hafiza");
    service = await import("../src/server/ai/assistant/service");
    araclar = await import("../src/server/ai/assistant/tools");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.delete(s.assistantPrefs);
  });

  const signIn = async (k: Key) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  const istekte = <T>(fn: () => Promise<T>) => tutucu.kisiDeposu.run({}, fn);
  const liste = async (id: number) => (await hafiza.listMemory(id)).map((m) => [m.key, m.value]);
  const say = async () => (await db.select({ id: s.assistantPrefs.id }).from(s.assistantPrefs)).length;
  /** Sohbetin gerçek kurulumu: oturumdaki kişinin istemi, araçları ve hafıza bloğu */
  const kurulum = () =>
    istekte(async () => {
      const me = await service.liveAssistantDeps.user();
      return { me, setup: me ? await service.liveAssistantDeps.setup(undefined, me) : null };
    });

  test("kişi başına anahtar-değer: aynı anahtar güncellenir, metin temizlenir, en çok 20", async () => {
    assert.equal(await hafiza.memoryBlockFor(ids.ali), null, "kayıt yoksa blok yok");
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "Varsayılan Şube", "Tuzla"), { ok: true, key: "Varsayılan Şube", value: "Tuzla" });
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "varsayılan  şube", " Marina\n olsun "), { ok: true, key: "Varsayılan Şube", value: "Marina olsun", onceki: "Tuzla" });
    assert.deepEqual(await liste(ids.ali), [["Varsayılan Şube", "Marina olsun"]]);
    assert.match((await hafiza.memoryBlockFor(ids.ali))!, /\n- "Varsayılan Şube": "Marina olsun"\n/);
    assert.equal(await hafiza.memoryBlockFor(ids.veli), null, "başkasının hafızası görünmez");
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, " \u200b", "x"), { ok: false, reason: "empty" });
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "x", " \u200b "), { ok: false, reason: "empty" });
    for (let i = 0; i < HAFIZA_MAX + 5; i++) await hafiza.rememberMemory(ids.ali, `k${i}`, `v${i}`);
    assert.equal((await liste(ids.ali)).length, HAFIZA_MAX);
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "yeni", "x"), { ok: false, reason: "full" });
    // Doluyken var olan anahtar yine güncellenir; başkasının hafızası dolmaz
    assert.equal((await hafiza.rememberMemory(ids.ali, "k3", "yeni")).ok, true);
    assert.equal((await hafiza.rememberMemory(ids.veli, "k3", "v")).ok, true);
    assert.equal((await liste(ids.ali)).length, HAFIZA_MAX);
  });

  test("ad yazıldığı gibi durur, aynı ad başka yazımla (büyük harf, ı / i, aksansız) ikinci kayıt açmaz; yeni ad açması istenmeyen yazım yalnız var olanı değiştirir", async () => {
    for (const [ilk, sonra] of [["Invoice format", "invoice format"], ["INSTAGRAM", "Instagram"], ["varsayılan şube", "Varsayilan sube"], ["müşteri", "müşteri".normalize("NFD")]]) {
      assert.deepEqual(await hafiza.rememberMemory(ids.ali, ilk, `${ilk} a`), { ok: true, key: ilk, value: `${ilk} a` });
      assert.deepEqual(await hafiza.rememberMemory(ids.ali, sonra, `${ilk} b`), { ok: true, key: ilk, value: `${ilk} b`, onceki: `${ilk} a` }, sonra);
    }
    assert.equal(await say(), 4);
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "haftalık özet", "salı", { yeni: false }), { ok: false, reason: "key" });
    assert.equal(await say(), 4);
    assert.deepEqual(await hafiza.rememberMemory(ids.ali, "Invoice Format", "c", { yeni: false }), { ok: true, key: "Invoice format", value: "c", onceki: "Invoice format b" });
    // Başkasının aynı adlı kaydına dokunmaz
    await hafiza.rememberMemory(ids.veli, "invoice format", "v");
    assert.deepEqual(await liste(ids.veli), [["invoice format", "v"]]);
    assert.equal((await liste(ids.ali)).find(([k]) => k === "Invoice format")![1], "c");
  });

  test("aynı söz başka adla ikinci kez yazılmaz; yazımı farklı da olsa duran kayıt döner", async () => {
    await hafiza.rememberMemory(ids.ali, "rapor", "Raporlar kısa olsun");
    for (const [ad, soz, yeni] of [["uzunluk", "raporlar  KISA olsun", true], ["rapor", "Raporlar kısa olsun", true], ["rapor", "Raporlar kısa olsun.", true], ["uzunluk", "Raporlar kısa olsun!", true], ["başka", "Raporlar kısa olsun", false]] as const)
      assert.deepEqual(await hafiza.rememberMemory(ids.ali, ad, soz, { yeni }), { ok: true, key: "rapor", value: "Raporlar kısa olsun", ayni: true }, ad);
    assert.deepEqual(await liste(ids.ali), [["rapor", "Raporlar kısa olsun"]]);
    // Başkasının aynı sözü sayılmaz
    assert.deepEqual(await hafiza.rememberMemory(ids.veli, "rapor", "Raporlar kısa olsun"), { ok: true, key: "rapor", value: "Raporlar kısa olsun" });
  });

  test("değiştirilen kayıt o anda silindiyse 'değişti' denmez, yeniden eklenir; sınır yine aşılmaz", async () => {
    for (let i = 1; i < HAFIZA_MAX; i++) await hafiza.rememberMemory(ids.ali, `k${i}`, `v${i}`);
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const oteki = postgres(url.href, { max: 1, onnotice: () => {} });
    try {
      let yazim!: ReturnType<typeof hafiza.rememberMemory>;
      await oteki.begin(async (tx) => {
        await tx`delete from assistant_prefs where user_id = ${ids.ali} and key = 'şube'`;
        // Yazım satırı görür, silmenin bitmesini bekler
        yazim = hafiza.rememberMemory(ids.ali, "şube", "Marina", { yeni: false });
        const bekleyen = () => db.execute<{ n: number }>(sql`select count(*)::int as n from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()`);
        for (let i = 0; i < 200 && !(await bekleyen())[0].n; i++) await new Promise((r) => setTimeout(r, 10));
        assert.equal((await bekleyen())[0].n, 1, "yazım silmeyi bekliyor");
      });
      assert.deepEqual(await yazim, { ok: true, key: "şube", value: "Marina" });
      const son = await liste(ids.ali);
      assert.equal(son.length, HAFIZA_MAX);
      assert.deepEqual(son.find(([k]) => k === "şube"), ["şube", "Marina"]);
    } finally {
      await oteki.end();
    }
  });

  test("aynı anda gelen yazımlar sınırı aşmaz ve aynı anahtarda ikinci satır açmaz", async () => {
    for (let i = 0; i < HAFIZA_MAX - 1; i++) await hafiza.rememberMemory(ids.ali, `k${i}`, `v${i}`);
    const r = await Promise.all(Array.from({ length: 8 }, (_, i) => hafiza.rememberMemory(ids.ali, `yarış${i}`, `yarış v${i}`)));
    assert.equal(r.filter((x) => x.ok).length, 1);
    assert.equal(r.filter((x) => !x.ok && x.reason === "full").length, 7);
    assert.equal((await liste(ids.ali)).length, HAFIZA_MAX);
    await db.delete(s.assistantPrefs);
    const ayni = await Promise.all(Array.from({ length: 8 }, (_, i) => hafiza.rememberMemory(ids.ali, i % 2 ? "şube" : "Şube", `v${i}`)));
    assert.equal(ayni.filter((x) => x.ok && x.onceki === undefined).length, 1);
    assert.equal(ayni.every((x) => x.ok), true);
    assert.equal(await say(), 1);
  });

  test("silme: kişi yalnız kendi kaydını siler (gerçek oturum); başkasının kaydı okunmaz ve silinmez", async () => {
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    await hafiza.rememberMemory(ids.ali, "rapor", "kısa");
    await hafiza.rememberMemory(ids.veli, "şube", "Marina");
    const [rapor, sube] = await hafiza.listMemory(ids.ali);
    assert.deepEqual([rapor.key, sube.key], ["rapor", "şube"]);
    await signIn("veli");
    assert.deepEqual(await eylem.hafizaKaydiniSil(sube.id), { ok: true, data: { deleted: 0 } });
    assert.equal((await liste(ids.ali)).length, 2);
    await signIn("ali");
    assert.deepEqual(await eylem.hafizaKaydiniSil(sube.id), { ok: true, data: { deleted: 1 } });
    assert.deepEqual(await liste(ids.ali), [["rapor", "kısa"]]);
    assert.equal((await eylem.hafizaKaydiniSil(-1)).ok, false);
    assert.equal((await eylem.hafizaKaydiniSil("1 or 1=1" as never)).ok, false);
    // Hepsini sil: yalnız kendininkiler
    await hafiza.rememberMemory(ids.ali, "a", "b");
    assert.deepEqual(await eylem.hafizayiTemizle(), { ok: true, data: { deleted: 2 } });
    assert.deepEqual(await liste(ids.ali), []);
    assert.deepEqual(await liste(ids.veli), [["şube", "Marina"]]);
  });

  test("silme: oturumsuz, müdür, personel ve şubelerle sınırlı yönetici eylemlere giremez", async () => {
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    // Eskiden kalmış satır (rolü sonradan değişen kişi): eylem yine kapalı
    await hafiza.rememberMemory(ids.mudur, "şube", "Tuzla");
    await hafiza.rememberMemory(ids.sinirli, "şube", "Tuzla");
    for (const k of ["mudur", "personel", "sinirli", null] as const) {
      if (k) await signIn(k);
      else jar = new Jar();
      for (const f of [() => eylem.hafizayiTemizle(), () => eylem.hafizaKaydiniSil(1)]) await assert.rejects(f(), /NEXT_REDIRECT/, String(k));
    }
    assert.equal(await say(), 3);
  });

  test("sohbetin kurulumu: blok yalnız kendi hafızası olan yöneticide; müdürde ve rolü değişende hafıza okunmaz; şubelerle sınırlı yöneticide asistan yok", async () => {
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    await hafiza.rememberMemory(ids.mudur, "şube", "Marina");
    await signIn("ali");
    const ali = await kurulum();
    assert.match(ali.setup!.memory!, /"şube": "Tuzla"/);
    assert.doesNotMatch(ali.setup!.memory!, /Marina/);
    assert.equal(ali.setup!.tools.at(-1)!.name, "hafiza_ekle");
    // Hafızası olmayan yöneticinin kurulumu hafızasız; istem ve bağlam hafızalınınkiyle aynı
    await signIn("veli");
    const veli = await kurulum();
    assert.equal(veli.setup!.memory ?? null, null);
    assert.equal(veli.setup!.system, ali.setup!.system);
    assert.equal(veli.setup!.context, ali.setup!.context);
    await signIn("mudur");
    const mudur = await kurulum();
    assert.equal(mudur.me!.role, "manager");
    assert.equal(mudur.setup!.memory ?? null, null, "müdürün satırı kalsa da okunmaz");
    assert.equal(mudur.setup!.tools.some((t) => t.name === "hafiza_ekle"), false);
    await signIn("sinirli");
    // Şubelerle sınırlı yönetici: notu (hesabı sınırlanmadan önce yazılmış olabilir) okunmaz, kartı yok
    const sinirli = await kurulum();
    assert.equal(sinirli.me!.role, "admin");
    assert.equal(sinirli.setup!.memory ?? null, null);
    assert.equal(sinirli.setup!.tools.some((t) => t.name === "hafiza_ekle"), false);
    // Rolü yöneticilikten düşen kişi
    await db.update(s.users).set({ role: "manager", branchId: "tuzla" }).where(eq(s.users.id, ids.ali));
    try {
      await signIn("ali");
      const eski = await kurulum();
      assert.equal(eski.setup!.memory ?? null, null);
      assert.equal(JSON.stringify(eski.setup!.context).includes("Tuzla\""), false);
    } finally {
      await db.update(s.users).set({ role: "admin", branchId: null }).where(eq(s.users.id, ids.ali));
    }
  });

  test("gerçek araç: açık istekle kişinin kendi kaydına yazar; 'dolu' reddi kişinin dilinde; işlem geçmişine ve ağa bir şey gitmez", async () => {
    const tool = araclar.ASSISTANT_TOOLS.find((t) => t.name === "hafiza_ekle")!;
    const turns: AssistantTurn[] = [{ role: "user", text: "Hatırla: varsayılan şubem Tuzla" }];
    const cagir = (id: number, dil: "tr" | "en" = "tr", anahtar = "Varsayılan şube", metin?: string) =>
      tool.run({ anahtar }, { base: "", now: new Date(), user: { id, role: "admin" }, turns: metin ? [{ role: "user", text: metin }] : turns, dil } as never) as Promise<Record<string, unknown>>;
    await cagir(ids.ali);
    assert.deepEqual(await liste(ids.ali), [["Varsayılan şube", "varsayılan şubem Tuzla"]]);
    // Cümlede geçmeyen ad yeni kayıt açmaz
    await assert.rejects(cagir(ids.ali, "tr", "haftalık özet", "Hatırla: artık Marina'dayım"), (e: Error) => e.message === NOT_OWN_KEY);
    // Duran kaydın adıysa onu değiştirir; önceki cümle sonuçta
    const degisen = await cagir(ids.ali, "tr", "varsayılan şube", "Hatırla: artık Marina'dayım");
    assert.deepEqual([degisen.anahtar, degisen.cumle, degisen.onceki], ["Varsayılan şube", "artık Marina'dayım", "varsayılan şubem Tuzla"]);
    assert.equal((await cagir(ids.ali, "tr", "Marina", "Hatırla: artık Marina'dayım")).durum, "zaten kayıtlı");
    assert.deepEqual(await liste(ids.ali), [["Varsayılan şube", "artık Marina'dayım"]]);
    assert.deepEqual(await liste(ids.veli), []);
    for (let i = 1; i < HAFIZA_MAX; i++) await hafiza.rememberMemory(ids.ali, `k${i}`, `v${i}`);
    for (const dil of ["tr", "en"] as const) await assert.rejects(cagir(ids.ali, dil, "Tuzla"), (e: Error) => e.message === hafizaMetin(dil).dolu(HAFIZA_MAX));
    const log = await db.execute<{ n: number }>(sql`select count(*)::int as n from activity_log`);
    assert.equal(log[0].n, 0);
    assert.deepEqual(ag, []);
  });

  test("kişi silinince hafızası da silinir; tabloda şube sütunu yok", async () => {
    const [gecici] = await db.insert(s.users).values({ email: "gecici@ornek.test", name: "Geçici", passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    await hafiza.rememberMemory(gecici.id, "şube", "Tuzla");
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    await db.delete(s.users).where(eq(s.users.id, gecici.id));
    assert.deepEqual((await db.select({ userId: s.assistantPrefs.userId }).from(s.assistantPrefs)).map((r) => r.userId), [ids.ali]);
    const cols = await db.execute<{ c: string }>(sql`select column_name as c from information_schema.columns where table_name = 'assistant_prefs' order by ordinal_position`);
    assert.deepEqual(cols.map((r) => r.c), ["id", "user_id", "key", "value", "created_at", "updated_at"]);
  });

  test("tam yedeğe girer ve boş veritabanına geri yüklenir", async () => {
    await hafiza.rememberMemory(ids.ali, "şube", "Tuzla");
    const { backupLines } = await import("../src/server/backup/core");
    const { parseBackupLines, restoreBackup } = await import("../src/server/backup/restore");
    const satirlar: string[] = [];
    for await (const l of backupLines(db.$client as unknown as postgres.Sql, { documents: false, createdBy: "test", app: "test" })) satirlar.push(l);
    const yedek = await parseBackupLines(satirlar.join("").split("\n"));
    assert.deepEqual(yedek.tables.get("assistant_prefs")?.columns, ["id", "user_id", "key", "value", "created_at", "updated_at"]);
    const ad = `${DB_NAME}_geri`;
    await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${ad}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${ad}`;
    const hedef = (await import("../src/server/db")).createDb(url.href, 1).$client;
    const log = console.log;
    try {
      console.log = () => {};
      await restoreBackup(hedef, yedek, { wipe: false, migrationsFolder: "drizzle" });
      console.log = log;
      assert.deepEqual([...(await hedef`select user_id, key, value from assistant_prefs`)].map((r) => [r.user_id, r.key, r.value]), [[ids.ali, "şube", "Tuzla"]]);
      // Kimlik sayacı da ilerledi: yeni kayıt çakışmaz
      await hedef`insert into assistant_prefs (user_id, key, value) values (${ids.veli}, 'şube', 'Marina')`;
    } finally {
      console.log = log;
      await hedef.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${ad} WITH (FORCE)`);
    }
  });
});
