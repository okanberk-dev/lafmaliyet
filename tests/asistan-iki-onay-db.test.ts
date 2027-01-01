// Söyleyince yapılan, bir kez ve iki kez sorulan kartların onayı gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.3a): iki
// kez sorulan işte tek çağrı hiçbir şey yazmaz; anahtar tek kullanımlık, kişiye ve süreye bağlı; tutar yalnız ikinci aşamada;
// kendiliğinden gelen çağrı yalnız `hemen` kartı uygular ve onay sayılmaz; onay izi sonuçta kalır; koşullar sunucuda: kaydın
// şubesi, adı, söylenmeyen değer. Geri al arada değişmiş kaydı ezmez; işlem geçmişi kaç kez sorulduğunu yazar.
// Claude'a istek gitmez; oturum ve next/cache taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_iki_<pid>) açar ve siler.
// Çalıştırma: TEST_DATABASE_URL=… npm run test:db -- tests/asistan-iki-onay-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { OP_IKINCI_EN_AZ_MS, OP_IKINCI_EN_COK_MS, OP_KENDILIGINDEN_EN_COK_MS, type OnayIstegi, type OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import { SORMA_SINIFI, type SormaSinifi } from "../src/lib/assistant/sorma-sinifi";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { businessDate } from "../src/lib/cash-report";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import { addDays, todayTR } from "../src/lib/reminders";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_iki_${process.pid}`;
const SITE = "http://site.test";

type Who = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string };

describe("asistanın iki onayı: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let eylem: typeof import("../src/server/actions/assistant-ops");
  const ali: Who = { id: 0, name: "Ali Yönetici", role: "admin" };
  const veli: Who = { id: 0, name: "Veli Yönetici", role: "admin" };
  let me: Who = ali;
  const realFetch = globalThis.fetch;

  const site = new Map<string, SiteMenuItem>();
  let posts = 0;
  /** Site kalemin anını göndermiyor (eski sürüm ya da bozuk kayıt): panel onu "" okur */
  let damgasiz = false;
  const damgasi = (i: SiteMenuItem): SiteMenuItem => (damgasiz ? { ...i, updatedAt: "" } : i);
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    if ((init?.method ?? "GET") === "GET") return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()].map(damgasi) });
    posts++;
    const req = JSON.parse(String(init?.body)) as { id: string; isActive?: boolean };
    const cur = site.get(req.id);
    if (!cur) return json(404, { error: "not_found" });
    if (req.isActive === undefined || req.isActive === cur.isActive) return json(200, { item: damgasi(cur) });
    const item = { ...cur, isActive: req.isActive, updatedAt: new Date(Date.now() + posts).toISOString() };
    site.set(req.id, item);
    return json(200, { item: damgasi(item) });
  }

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-iki-onay-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "asistan-iki-onay-testi-site-anahtari-0123456789",
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => ({ ...me, branchId: null }),
      requireUser: async () => ({ ...me, branchId: null }),
      ...dalCapabilities(async () => ({ ...me, branchId: null })),
      getCurrentUser: async () => ({ ...me, branchId: null }),
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    for (const u of [ali, veli]) {
      const [r] = await db.insert(s.users).values({ email: `${u.name.split(" ")[0]}@test.local`, name: u.name, passwordHash: "x", role: u.role }).returning({ id: s.users.id });
      u.id = r.id;
    }
    plan = await import("../src/server/assistant-ops/plan");
    confirm = await import("../src/server/assistant-ops/confirm");
    eylem = await import("../src/server/actions/assistant-ops");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    me = ali;
  });

  // ------------------------------------------------ yardımcılar

  const T0 = new Date();
  /** Kartın açıldığı andan `ms` sonrası: testler saati kendileri yürütür */
  const an = (ms: number) => new Date(T0.getTime() + ms);
  /** `soz`: kişinin o anki iletisi; verilirse yanıt dış metin okumamış sayılır. `kapsam`: panelde seçili şube */
  const ac = (name: OpName, input: unknown, x: { soz?: string; temiz?: boolean; oneri?: true; takip?: true; who?: Who; kapsam?: string } = {}): Promise<OpCard> =>
    plan.planOp(x.who ?? ali, name, input, {
      scope: x.kapsam ?? ALL_BRANCHES,
      now: T0,
      ...(x.takip ? { takip: true as const } : {}),
      ...(x.soz ? { turns: [{ role: "user" as const, text: x.soz }], temiz: x.temiz ?? true } : {}),
      ...(x.oneri ? { oneri: true as const } : {}),
    });
  const onay = (card: OpCard, ms: number, istek: OnayIstegi = {}, typed: string[] = [], who: Who = ali) => confirm.confirmOp(who, card.id, an(ms), typed, "tr", istek);
  const satir = async (card: OpCard) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, card.id)))[0];
  const sonuc = async (card: OpCard) => ((await satir(card)).result ?? {}) as { onay?: Record<string, unknown>; kendiliginden?: unknown; message?: string; verify?: unknown };
  let sira = 0;
  const hammadde = async (packagePrice = 40) => {
    const n = ++sira;
    const [r] = await db.insert(s.ingredients).values({ name: `Malzeme ${n}x`, category: "Süt", packageDesc: "1 L", packagePrice, packageSize: 1000, unit: "ml", sortOrder: n }).returning();
    return r;
  };
  const fiyat = async (id: number) => (await db.select().from(s.ingredients).where(eq(s.ingredients.id, id)))[0].packagePrice;
  const fiyatKarti = async () => {
    const ing = await hammadde();
    return { ing, card: await ac("hammadde_fiyati_degistir", { hammadde: ing.name, paketFiyati: 48 }) };
  };
  const tahminiMi = async (id: number) => (await db.select().from(s.ingredients).where(eq(s.ingredients.id, id)))[0].isEstimate;
  const tahminKarti = async (x: { soz?: (ad: string) => string; temiz?: boolean; oneri?: true } = {}) => {
    const ing = await hammadde();
    const soz = (x.soz ?? ((ad: string) => `${ad}'i tahmini işaretle`))(ing.name);
    return { ing, card: await ac("hammadde_tahmini", { hammadde: ing.name, tahmini: true }, { soz, temiz: x.temiz, oneri: x.oneri }) };
  };
  const faturaKarti = async (tutar: number) => {
    const ad = `Kahveci ${++sira}x`;
    const [inv] = await db
      .insert(s.invoices)
      .values({ date: addDays(todayTR(), -2), supplier: ad, invoiceNo: `K${sira}`, category: GOODS_CATEGORIES[0], amount: tutar, payable: tutar, unpaid: true })
      .returning();
    const odenmedi = async () => (await db.select().from(s.invoices).where(eq(s.invoices.id, inv.id)))[0].unpaid;
    return { odenmedi, card: await ac("fatura_odendi", { tedarikci: ad, durum: "odendi", odemeSekli: "havale" }) };
  };
  const sinifi = (k: OpCard) => k.neden ?? k.sinif;
  /** "15.01.2027": günü kesin söyleyen söz */
  const gunSozu = (gun: string) => gun.split("-").reverse().join(".");
  const hatirlatici = async (x: Partial<typeof s.reminders.$inferInsert> = {}) => {
    const dueDate = x.dueDate ?? addDays(todayTR(), 12);
    return (await db.insert(s.reminders).values({ title: `Aidat ${++sira}x`, kind: "odeme", amount: 900, anchorDate: dueDate, repeat: "none", branchId: "marina", ...x, dueDate }).returning())[0];
  };
  const hatirlaticiSatiri = async (id: number) => (await db.select().from(s.reminders).where(eq(s.reminders.id, id)))[0];
  const fatura = async (x: Partial<typeof s.invoices.$inferInsert> = {}) =>
    (await db.insert(s.invoices).values({ date: addDays(todayTR(), -2), dueDate: addDays(todayTR(), 5), supplier: `Toptancı ${++sira}x`, invoiceNo: `TPT${sira}`, category: GOODS_CATEGORIES[0], amount: 100, payable: 100, unpaid: true, ...x }).returning())[0];
  /** Siteye bağlı ürün; site ve panelin kopyası birlikte yazılır */
  const siteUrunu = async (id: string, name: string, x: { boylar?: ("M" | "L" | "Tek")[]; isActive?: boolean } = {}) => {
    const [cat] = await db.insert(s.categories).values({ name: `Kategori ${++sira}` }).returning();
    site.set(id, { id, name, categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 21_000, isActive: x.isActive ?? true, sortOrder: 0, updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
    await db.insert(s.products).values((x.boylar ?? ["M", "L"]).map((size) => ({ categoryId: cat.id, name, size, price: 180, siteMenuId: id, siteMenuSlot: size === "L" ? ("L" as const) : ("M" as const) })));
    await tazele();
    return cat.id;
  };
  const tazele = async () => {
    const value = { now: new Date().toISOString(), at: new Date().toISOString(), items: [...site.values()] };
    await db.insert(s.integrationState).values({ key: "menu_site_items", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  };
  const gecmis = async () => db.select().from(s.activityLog).orderBy(s.activityLog.id);
  const reddedildi = (r: { status: string; message: string }, neden: RegExp) => {
    assert.equal(r.status, "refused", r.message);
    assert.match(r.message, neden);
    assert.match(r.message, /hiçbir şey değişmedi/);
  };

  // ------------------------------------------------ İki aşama

  test("iki kez sorulan işte tek çağrı hiçbir şey yazmaz; ikinci çağrı anahtarla yazar ve iki onayın izi sonuçta kalır", async () => {
    const { ing, card } = await fiyatKarti();
    assert.equal(card.sinif, "ikiKez");
    const ilk = await onay(card, 5_000);
    reddedildi(ilk, /İlk onayınız alındı/);
    assert.ok(ilk.ikinci, "ikinci soru ve anahtar");
    assert.match(ilk.ikinci.soru, new RegExp(`${ing.name}.*Kesin yapılsın mı\\?$`));
    assert.match(ilk.message, /sayfayı yenileyin/, "düğmeyi bilmeyen eski sayfa da ne yapacağını bilir");
    assert.equal(ilk.current, undefined, "kart beklemede kalır");
    assert.equal(await fiyat(ing.id), 40);
    assert.equal((await satir(card)).status, "pending");
    assert.equal((await db.select().from(s.activityLog)).length, 0);
    const iz = (await sonuc(card)).onay!;
    assert.deepEqual([iz.saat, iz.kanal], [an(5_000).getTime(), "ekran"]);
    assert.equal(JSON.stringify(await satir(card)).includes(ilk.ikinci.anahtar), false, "anahtarın kendisi saklanmaz, özeti durur");

    const iki = await onay(card, 8_000, { anahtar: ilk.ikinci.anahtar, kanal: "ses" });
    assert.equal(iki.status, "done", iki.message);
    assert.equal(await fiyat(ing.id), 48);
    const son = await sonuc(card);
    assert.deepEqual([son.onay!.saat, son.onay!.kanal, son.onay!.kesin], [an(5_000).getTime(), "ekran", { saat: an(8_000).getTime(), kanal: "ses" }]);
    assert.ok(son.message && son.verify, "sonuç onayın izini ezmez, yanına yazılır");
    assert.equal((await db.select().from(s.activityLog)).length, 1);
    // Kullanılmış anahtar ikinci kez yazmaz
    const uc = await onay(card, 11_000, { anahtar: ilk.ikinci.anahtar });
    assert.equal(uc.status, "refused");
    assert.match(uc.message, /zaten yapıldı/);
    assert.equal((await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, ing.id))).length, 1);
  });

  test("anahtar: yanlış, erken, geç ve yenilenmiş anahtar yazmaz; başkası hiçbir aşamada yazamaz", async () => {
    const { ing, card } = await fiyatKarti();
    const erkenAnahtar = await onay(card, 0, { anahtar: "x".repeat(32) });
    reddedildi(erkenAnahtar, /Yeniden Onayla/);
    assert.equal(erkenAnahtar.bastan, true, "birinci onay yokken anahtar tutmaz");
    assert.equal((await satir(card)).result, null, "tutmayan anahtar iz de bırakmaz");
    const a = (await onay(card, 1_000)).ikinci!.anahtar;
    assert.equal((await onay(card, 4_000, { anahtar: `${a}x` })).bastan, true);
    // Erken gelen ikinci çağrı yazmaz ama anahtar kalır
    const erken = await onay(card, 1_000 + OP_IKINCI_EN_AZ_MS - 1, { anahtar: a });
    reddedildi(erken, /çok çabuk/);
    assert.equal(erken.bastan, undefined);
    // Başkasının oturumu: kart yokmuş gibi, birinci aşaması da yazılmaz
    for (const istek of [{}, { anahtar: a }]) assert.match((await onay(card, 4_000, istek, [], veli)).message, /bulunamadı/);
    assert.equal((await sonuc(card)).onay!.saat, an(1_000).getTime(), "başkasının çağrısı birinci onayı yenilemez");
    // Süresi geçen anahtar
    const gec = await onay(card, 1_000 + OP_IKINCI_EN_COK_MS + 1, { anahtar: a });
    reddedildi(gec, /iki dakikayı geçti/);
    assert.equal(gec.bastan, true);
    // Baştan: yeni anahtar eskisini geçersiz kılar
    const b = (await onay(card, 130_000)).ikinci!.anahtar;
    assert.notEqual(a, b);
    assert.equal((await onay(card, 133_000, { anahtar: a })).bastan, true);
    assert.equal(await fiyat(ing.id), 40);
    assert.equal((await satir(card)).status, "pending");
    assert.equal((await onay(card, 130_000 + OP_IKINCI_EN_AZ_MS, { anahtar: b })).status, "done", "tam alt sınırda geçerli");
    assert.equal(await fiyat(ing.id), 48);
  });

  test("bir kartın anahtarı başka kartta geçmez", async () => {
    const x = await fiyatKarti();
    const y = await fiyatKarti();
    const a = (await onay(x.card, 0)).ikinci!.anahtar;
    await onay(y.card, 0);
    assert.equal((await onay(y.card, 3_000, { anahtar: a })).bastan, true);
    assert.equal(await fiyat(y.ing.id), 40);
  });

  test("yüksek riskli kart: tutar yalnız ikinci aşamada denetlenir, tutmazsa yazılmaz ve anahtar kalır", async () => {
    const { odenmedi, card } = await faturaKarti(1250.5);
    assert.equal(card.sinif, "ikiKez");
    // Eski sekme tutarı ilk çağrıda yollar: yine yalnız birinci aşama
    const ilk = await onay(card, 0, {}, retype(card));
    assert.ok(ilk.ikinci, ilk.message);
    assert.match(ilk.ikinci.soru, /1\.250,50\s₺/, "soru tutarı söyler");
    assert.equal(await odenmedi(), true);
    const anahtar = ilk.ikinci.anahtar;
    for (const yazilan of [[], ["1250"], ["1.250,51"]]) {
      const r = await onay(card, 3_000, { anahtar }, yazilan);
      reddedildi(r, /Tutarı karttaki gibi yeniden yazın/);
      assert.equal(r.bastan, undefined);
      assert.equal(r.ikinci, undefined);
    }
    assert.equal(await odenmedi(), true);
    assert.equal((await onay(card, 6_000, { anahtar }, ["1.250,50"])).status, "done");
    assert.equal(await odenmedi(), false);
  });

  test("eski istemci (niyet ve anahtar bilmeyen) iki kez sorulan işi tek başına yapamaz, bir kez sorulanı yapar", async () => {
    const { ing, card } = await fiyatKarti();
    for (const ms of [0, 3_000, 6_000]) {
      const r = await confirm.confirmOp(ali, card.id, an(ms));
      assert.equal(r.status, "refused");
      assert.match(r.message, /İlk onayınız alındı/);
    }
    assert.equal(await fiyat(ing.id), 40);
    const t = await tahminKarti({ temiz: false });
    assert.equal(t.card.sinif, "birKez");
    assert.equal((await confirm.confirmOp(ali, t.card.id, an(0))).status, "done");
    assert.deepEqual((await sonuc(t.card)).onay, { saat: T0.getTime(), kanal: "ekran" });
  });

  test("araya durum değişikliği girince ikinci onay yazmaz: değer değişti, vazgeçildi, süresi doldu", async () => {
    const x = await fiyatKarti();
    const ax = (await onay(x.card, 0)).ikinci!.anahtar;
    await db.update(s.ingredients).set({ packagePrice: 44 }).where(eq(s.ingredients.id, x.ing.id));
    const bayat = await onay(x.card, 3_000, { anahtar: ax });
    assert.equal(bayat.status, "failed");
    assert.match(bayat.message, /Değer değişti, yeniden bakın/);
    assert.equal(await fiyat(x.ing.id), 44);
    assert.ok((await sonuc(x.card)).onay, "yapılamayan işte de iz kalır");

    const y = await fiyatKarti();
    const ay = (await onay(y.card, 0)).ikinci!.anahtar;
    assert.equal((await confirm.cancelOp(ali, y.card.id, an(1_000))).status, "cancelled");
    const vaz = await onay(y.card, 3_000, { anahtar: ay });
    assert.equal(vaz.current?.status, "cancelled");
    assert.equal(await fiyat(y.ing.id), 40);

    const z = await fiyatKarti();
    const az = (await onay(z.card, 9 * 60_000 + 55_000)).ikinci!.anahtar;
    assert.equal((await onay(z.card, 10 * 60_000 + 1, { anahtar: az })).status, "expired");
    assert.equal(await fiyat(z.ing.id), 40);
    // Süresi dolan kart yeni bir birinci onay da almaz
    const w = await fiyatKarti();
    const dolan = await onay(w.card, 10 * 60_000 + 1);
    assert.equal(dolan.status, "expired");
    assert.equal(dolan.ikinci, undefined);
  });

  test("eşzamanlı onaylar tek yazım yapar", async () => {
    const x = await fiyatKarti();
    const a = (await onay(x.card, 0)).ikinci!.anahtar;
    const r = await Promise.all([1, 2, 3, 4].map(() => onay(x.card, 3_000, { anahtar: a })));
    assert.deepEqual(r.map((o) => o.status).sort(), ["done", "refused", "refused", "refused"]);
    assert.equal((await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, x.ing.id))).length, 1);
    // Eşzamanlı iki birinci onay: yalnız sonuncusunun anahtarı geçer
    const y = await fiyatKarti();
    const ilkler = await Promise.all([onay(y.card, 0), onay(y.card, 0)]);
    const sonlar = await Promise.all(ilkler.map((o) => onay(y.card, 3_000, { anahtar: o.ikinci!.anahtar })));
    assert.deepEqual(sonlar.map((o) => o.status).sort(), ["done", "refused"]);
    assert.equal((await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, y.ing.id))).length, 1);
  });

  // ------------------------------------------------ Kendiliğinden

  test("hemen kart kendiliğinden bir kez uygulanır: onay sayılmaz, izi ayrı durur, geri alınır", async () => {
    const { ing, card } = await tahminKarti();
    assert.equal(card.sinif, "hemen");
    assert.equal(card.neden, undefined);
    assert.equal(await tahminiMi(ing.id), false, "kartın açılması yazmaz");
    const r = await Promise.all([onay(card, 100, { niyet: "kendiliginden" }), onay(card, 100, { niyet: "kendiliginden" })]);
    assert.deepEqual(r.map((o) => o.status).sort(), ["done", "refused"]);
    assert.equal(await tahminiMi(ing.id), true);
    const iz = await sonuc(card);
    assert.equal(iz.onay, undefined, "kişinin onayı değildir");
    assert.deepEqual(iz.kendiliginden, { saat: an(100).getTime(), kanal: "ekran" });
    assert.equal((await confirm.undoOp(ali, card.id)).status, "undone");
    assert.equal(await tahminiMi(ing.id), false);
  });

  test("kendiliğinden gelen çağrı hemen olmayan işte hiçbir aşama yazmaz ve birinci onay sayılmaz", async () => {
    const x = await fiyatKarti();
    for (const niyet of ["kendiliginden", "bilinmeyen"] as OnayIstegi["niyet"][]) {
      const r = await onay(x.card, 0, { niyet });
      reddedildi(r, /sorulmadan yapılmaz/);
      assert.equal(r.sorulmali, true);
      assert.equal(r.ikinci, undefined);
      assert.equal((await satir(x.card)).result, null);
    }
    // Ardından gelen dokunuş yalnız birinci onaydır; geçerli anahtar da kendiliğinden yazdırmaz
    const a = (await onay(x.card, 1_000)).ikinci!.anahtar;
    assert.equal((await onay(x.card, 4_000, { niyet: "kendiliginden", anahtar: a })).sorulmali, true);
    assert.equal(await fiyat(x.ing.id), 40);
    const t = await tahminKarti({ temiz: false });
    assert.equal((await onay(t.card, 0, { niyet: "kendiliginden" })).sorulmali, true);
    assert.equal(await tahminiMi(t.ing.id), false);
    assert.equal((await satir(t.card)).status, "pending");
  });

  test("hemen koşulları sunucuda hesaplanır ve karta yazılır; onayda saklı karttan yeniden bakılır", async () => {
    const neden = async (x: Parameters<typeof tahminKarti>[0]) => {
      const { card } = await tahminKarti(x);
      return [card.sinif, card.neden];
    };
    assert.deepEqual(await neden({ temiz: false }), ["birKez", "disMetin"]);
    assert.deepEqual(await neden({ soz: () => "evet, yap" }), ["birKez", "ad"]);
    assert.deepEqual(await neden({ oneri: true }), ["birKez", "oneri"]);
    // Konuşma verilmeyen kart (bağlamı bilmeyen yol)
    const ing = await hammadde();
    assert.equal((await ac("hammadde_tahmini", { hammadde: ing.name, tahmini: true })).sinif, "birKez");
    // Bu özellikten önce açılmış kart: sınıfı yok, kendiliğinden uygulanmaz, tek onayla yapılır
    const { card } = await tahminKarti();
    const row = await satir(card);
    const eski = { ...(row.preview as { card: OpCard }).card, sinif: undefined };
    await db.update(s.assistantOps).set({ preview: { ...(row.preview as object), card: eski } }).where(eq(s.assistantOps.id, card.id));
    assert.equal((await onay(card, 0, { niyet: "kendiliginden" })).sorulmali, true);
    assert.equal((await onay(card, 0)).status, "done");
  });

  test("ad: sözde kartın adını içeren daha uzun bir ad geçiyorsa hangisi olduğu kesin değildir", async () => {
    const kisa = "Badem Unu";
    for (const name of [kisa, `Çiğ ${kisa}`]) await db.insert(s.ingredients).values({ name, category: "Kuru", packageDesc: "1 kg", packagePrice: 10, packageSize: 1000, unit: "gr", sortOrder: ++sira });
    const kart = (soz: string) => ac("hammadde_tahmini", { hammadde: kisa, tahmini: true }, { soz });
    assert.equal((await kart("badem ununu tahmini yap")).sinif, "hemen");
    assert.deepEqual([(await kart("çiğ badem ununu tahmini yap")).sinif, (await kart("çiğ badem ununu tahmini yap")).neden], ["birKez", "ad"]);
  });

  test("geri alınamayan ve sayım grubunu değiştiren iş tek dokunuş ister", async () => {
    // Yazılı vadesi olmayan faturanın vadesi geri alınamaz
    await db.insert(s.invoices).values({ date: addDays(todayTR(), -2), supplier: "Vadesiz Gıda", invoiceNo: "V1", category: GOODS_CATEGORIES[0], amount: 100, payable: 100, unpaid: true });
    await db.insert(s.invoices).values({ date: addDays(todayTR(), -2), dueDate: addDays(todayTR(), 2), supplier: "Vadeli Gıda San. ve Tic. Ltd. Şti.", invoiceNo: "V2", category: GOODS_CATEGORIES[0], amount: 100, payable: 100, unpaid: true });
    const vade = (tedarikci: string, kim: string) => ac("fatura_vadesi_ayarla", { tedarikci, vade: addDays(todayTR(), 20) }, { soz: `${kim} vadesini ${gunSozu(addDays(todayTR(), 20))} yap` });
    const yok = await vade("Vadesiz Gıda", "vadesiz gıdanın");
    assert.deepEqual([yok.undoable, yok.sinif, yok.neden], [false, "birKez", "geriAlinamaz"]);
    const var_ = await vade("Vadeli Gıda San. ve Tic. Ltd. Şti.", "vadeli gıdanın");
    assert.deepEqual([var_.undoable, var_.sinif], [true, "hemen"], "kişi şirket ekini söylemez");
    const ing = await hammadde();
    await db.update(s.ingredients).set({ countUnit: "LT" }).where(eq(s.ingredients.id, ing.id));
    const [grubu] = await db.select().from(s.countGroups).where(eq(s.countGroups.active, true)).limit(1);
    const bilgi = (x: Record<string, unknown>, soz: string) => ac("hammadde_bilgisi_duzenle", { hammadde: ing.name, ...x }, { soz: `${ing.name} ${soz}` });
    assert.equal(sinifi(await bilgi({ tedarikci: "Yeni Süt" }, "tedarikçisini Yeni Süt yap")), "hemen");
    assert.equal(sinifi(await bilgi({ tedarikci: "Yeni Süt" }, "bilgisini düzelt")), "deger", "söylenmeyen değer");
    assert.equal(sinifi(await bilgi({ sayimGrubu: grubu.name }, `sayım grubunu ${grubu.name} yap`)), "durum");
    // İlk not sorulmaz, dolu notun değişmesi sorulur
    assert.equal(sinifi(await bilgi({ aciklama: "soğuk dolapta" }, "notuna soğuk dolapta yaz")), "hemen");
    await db.update(s.ingredients).set({ note: "iki koli alınır" }).where(eq(s.ingredients.id, ing.id));
    assert.equal(sinifi(await bilgi({ aciklama: "soğuk dolapta" }, "notuna soğuk dolapta yaz")), "durum");
  });

  test("satışa aç: yalnız kendi kapattığını açan hemen; başkasının ya da sitede kapatılan ürün sorulur", async () => {
    await siteUrunu("ice-latte", "Ice Latte");
    const kapat = await ac("urun_tukendi_yap", { urun: "Ice Latte" }, { soz: "ice latte bitti" });
    assert.equal(kapat.sinif, "hemen");
    const kapandi = await onay(kapat, 0, { niyet: "kendiliginden" });
    assert.equal(kapandi.status, "done", kapandi.message);
    assert.equal(site.get("ice-latte")!.isActive, false);
    const kendi = await ac("urun_satisa_ac", { urun: "Ice Latte" }, { soz: "ice latteyi satışa aç" });
    assert.equal(kendi.sinif, "hemen");
    me = veli;
    const baska = await ac("urun_satisa_ac", { urun: "Ice Latte" }, { soz: "ice latteyi satışa aç", who: veli });
    assert.deepEqual([baska.sinif, baska.neden], ["birKez", "durum"]);
    me = ali;
    // Sitede kapatılmış ürünün kartla kapatma işareti yoktur: kim, neden kapattı bilinmez
    site.set("ice-latte", { ...site.get("ice-latte")!, updatedAt: new Date(Date.now() + 60_000).toISOString() });
    await tazele();
    const sitede = await ac("urun_satisa_ac", { urun: "Ice Latte" }, { soz: "ice latteyi satışa aç" });
    assert.deepEqual([sitede.sinif, sitede.neden], ["birKez", "durum"]);
    assert.equal((await onay(kendi, 0, { niyet: "kendiliginden" })).status, "done", "kendi kapattığı kart açıkken geçerliydi");
  });

  // ------------------------------------------------ Kimin kaydı, hangi kayıt, hangi değer

  test("şube: bütün şubeleri etkileyen işte sözde şube adı geçerse sorulur", async () => {
    await siteUrunu("flat", "Flat White");
    const soz = ["Marina'da flat white bitti", "tuzlada flat white bitti", "marinadaki flat white bitti"];
    for (const x of soz) assert.equal(sinifi(await ac("urun_tukendi_yap", { urun: "Flat White" }, { soz: x, kapsam: "tuzla" })), "butunSubeler", x);
    assert.equal(sinifi(await ac("urun_tukendi_yap", { urun: "Flat White" }, { soz: "flat white bitti", kapsam: "tuzla" })), "hemen");
    assert.equal(sinifi(await ac("urun_tukendi_yap", { urun: "Flat White" }, { soz: "bütün şubelerde flat white'ı kapat" })), "hemen");
  });

  test("şube: her hemen işte kaydın şubesi ne seçili ne sözde geçiyorsa sorulur; şubesi olmayan işte seçili şubeye bakılmaz, söz şube söylüyorsa sorulur", async () => {
    const gun = addDays(todayTR(), 20);
    const yarin20 = gunSozu(gun);
    const h = await hatirlatici();
    const genel = await hatirlatici({ branchId: null });
    const sabit = (ad: string, branchId: string | null) => db.insert(s.fixedExpenses).values({ name: ad, section: "faturalar", period: "aylik", amount: 500, startMonth: "2026-01", branchId });
    await sabit("Depo Aidatı", "marina");
    await sabit("Yazılım Lisansı", null);
    const f = await fatura();
    const [kart] = await db.insert(s.suppliers).values({ key: "yesil-bahce", name: "Yeşil Bahçe", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -3), amount: 250, description: "nane", costMode: "fatura", dueDate: addDays(todayTR(), 9), createdByName: "Ali" });
    const ing = await hammadde();
    /** [iş, girdi, söz, kaydın şubesi ("marina") ya da işletme geneli (null)] */
    const ISLER: [OpName, Record<string, unknown>, string, "marina" | null][] = [
      ["hatirlatici_ekle", { baslik: "Kombi bakımı", tur: "odeme", ilkTarih: gun, tekrar: "none", sube: "Marina" }, `kombi bakımını ${yarin20} günü hatırlat`, "marina"],
      ["hatirlatici_ertele", { hatirlatici: h.title, sure: "hafta" }, `${h.title} hatırlatıcısını bir hafta ertele`, "marina"],
      ["hatirlatici_ertele", { hatirlatici: genel.title, sure: "hafta" }, `${genel.title} hatırlatıcısını bir hafta ertele`, null],
      ["sabit_giderden_hatirlatici", { gider: "Depo Aidatı", ilkTarih: gun, sube: "Marina" }, `depo aidatını ${yarin20} günü hatırlat`, "marina"],
      ["sabit_giderden_hatirlatici", { gider: "Yazılım Lisansı", ilkTarih: gun }, `yazılım lisansını ${yarin20} günü hatırlat`, null],
      ["fatura_vadesi_ertele", { tedarikci: f.supplier, sure: "ay" }, `${f.supplier} faturasını bir ay ertele`, null],
      ["fatura_vadesi_ayarla", { tedarikci: f.supplier, vade: gun }, `${f.supplier} faturasının vadesini ${yarin20} yap`, null],
      ["faturasiz_alim_ertele", { tedarikci: "Yeşil Bahçe", sure: "hafta" }, "yeşil bahçenin alımını bir hafta ertele", null],
      ["faturasiz_alim_vadesi", { tedarikci: "Yeşil Bahçe", vade: gun }, `yeşil bahçenin vadesini ${yarin20} yap`, null],
      ["nakit_tahmin_kalemi", { kalem: "Yazılım Lisansı", katilsin: false }, "yazılım lisansını nakit planından çıkar", null],
      ["hammadde_tahmini", { hammadde: ing.name, tahmini: true }, `${ing.name} fiyatını tahmini işaretle`, null],
      ["hammadde_bilgisi_duzenle", { hammadde: ing.name, tedarikci: "Nehir Gıda" }, `${ing.name} tedarikçisini Nehir Gıda yap`, null],
    ];
    const hemenler = new Set((Object.keys(SORMA_SINIFI) as OpName[]).filter((n) => SORMA_SINIFI[n] === "hemen"));
    for (const n of ["urun_tukendi_yap", "urun_satisa_ac", "recete_degisikligi_oner"] as const) hemenler.delete(n); // ortak menü
    for (const n of ["kontrol_maddesi_yanitla", "hatirlaticim_kaydet"] as const) hemenler.delete(n); // tests/asistan-gunluk-kartlari-db.test.ts
    hemenler.delete("sube_gorunumu"); // kaydı yok, sözdeki şube işin kendisi: tests/asistan-sube-gorunumu-db.test.ts
    assert.deepEqual([...new Set(ISLER.map((x) => x[0]))].sort(), [...hemenler].sort(), "her hemen iş denenir");
    for (const [ad, girdi, soz, sube] of ISLER) {
      const s1 = async (x: string, kapsam: string) => sinifi(await ac(ad, girdi, { soz: x, kapsam }));
      if (sube) {
        assert.equal(await s1(soz, "marina"), "hemen", `${ad}: kendi şubesi seçili`);
        assert.equal(await s1(soz, "tuzla"), "sube", `${ad}: başka şube seçili`);
        assert.equal(await s1(soz, ALL_BRANCHES), "sube", `${ad}: Tümü`);
        assert.equal(await s1(`Marina'da ${soz}`, "tuzla"), "hemen", `${ad}: şubesi sözde`);
      } else {
        assert.equal(await s1(soz, ALL_BRANCHES), "hemen", `${ad}: Tümü`);
        // Kaydı hiçbir zaman şubeli olmayan işte panelde seçili şube bir şey söylemez; hatırlatıcı ise şubeli de olabilir
        assert.equal(await s1(soz, "tuzla"), ad === "hatirlatici_ertele" || ad === "sabit_giderden_hatirlatici" ? "sube" : "hemen", `${ad}: tek şube seçili`);
        for (const kapsam of [ALL_BRANCHES, "marina"]) assert.equal(await s1(`Marina'da ${soz}`, kapsam), "sube", `${ad}: söz şube söylüyor (${kapsam})`);
      }
    }
  });

  test("ad: menüdeki ve hammaddelerdeki öteki adlar, boy, takip önerisi ve kısa fatura numarası", async () => {
    const kategori = await siteUrunu("cortado", "Cortado");
    await siteUrunu("cheesecake", "Cheesecake", { boylar: ["Tek"] });
    await db.insert(s.products).values([
      // Siteye bağlı değil: satışta ama kartla kapatılamaz
      { categoryId: kategori, name: "Fındıklı Cortado", size: "M", price: 190 },
      { categoryId: kategori, name: "Çilekli Cheesecake", size: "Tek", price: 210, active: false },
    ]);
    await db.insert(s.ingredients).values({ name: "Yulaf Sütü", category: "Süt", packageDesc: "1 L", packagePrice: 60, packageSize: 1000, unit: "ml", sortOrder: ++sira });
    const kapat = async (urun: string, soz: string) => sinifi(await ac("urun_tukendi_yap", { urun }, { soz }));
    for (const soz of ["fındıklı cortado bitti", "cortado M bitti", "cortado yulaf bitti", "cortado sütü bitti", "cortado ve tatlıların hepsini kapat"]) assert.equal(await kapat("Cortado", soz), "ad", soz);
    assert.equal(await kapat("Cheesecake", "çilekli cheesecake bitti"), "ad");
    for (const soz of ["cortadoyu kapatma", "cortado bitti mi?"]) assert.equal(await kapat("Cortado", soz), "istek", soz);
    assert.equal(await kapat("Cortado", "cortado bitti"), "hemen");
    assert.equal(await kapat("Cheesecake", "cheesecake kalmadı"), "hemen");
    assert.equal(sinifi(await ac("urun_tukendi_yap", { urun: "Cortado" }, { soz: "cortado bitti", takip: true })), "takip");
    // İki ödenmemiş faturası olan tedarikçi: "3" hangi sayı belli olmaz, uzun numara söylenince sorulmaz
    const [kisa, uzun] = ["3", "ABC2027004417"];
    const ad = (await fatura({ supplier: "Nar Bahçesi", invoiceNo: kisa })).supplier;
    await fatura({ supplier: ad, invoiceNo: uzun });
    const ertele = async (faturaNo: string) => sinifi(await ac("fatura_vadesi_ertele", { tedarikci: ad, faturaNo, sure: "hafta" }, { soz: `nar bahçesi ${faturaNo} numaralı faturayı bir hafta ertele` }));
    assert.equal(await ertele(kisa), "ad");
    assert.equal(await ertele(uzun), "hemen");
  });

  test("söylenmeyen gün ve tutar sorulur; söylenen hangi biçimde yazılırsa yazılsın sorulmaz", async () => {
    const gun = addDays(todayTR(), 15);
    const ekle = async (soz: string, x: Record<string, unknown> = {}) => sinifi(await ac("hatirlatici_ekle", { baslik: "Asansör bakımı", tur: "odeme", ilkTarih: gun, tekrar: "none", ...x }, { soz, kapsam: "tuzla" }));
    for (const t of ["12500", "12.500", "12 bin 500", "on iki bin beş yüz"]) assert.equal(await ekle(`asansör bakımı ${t} lira, ${gunSozu(gun)} günü hatırlat`, { tutar: 12_500 }), "hemen", t);
    assert.equal(await ekle(`asansör bakımını ${gunSozu(gun)} günü hatırlat`, { tutar: 98_765 }), "deger", "söylenmeyen tutar");
    assert.equal(await ekle(`asansör bakımını ${gunSozu(gun)} günü hatırlat`, { tekrar: "monthly" }), "deger", "söylenmeyen tekrar");
    assert.equal(await ekle("asansör bakımını hatırlat"), "deger", "söylenmeyen gün");
  });

  test("aynı gün aynı adla açık hatırlatıcı varken ya da gün geçmişteyken yeni hatırlatıcı sorulur", async () => {
    const gun = addDays(todayTR(), 16);
    const ekle = (baslik: string, ilkTarih: string, soz: string) => ac("hatirlatici_ekle", { baslik, tur: "odeme", ilkTarih, tekrar: "none" }, { soz, kapsam: "tuzla" });
    const soz = `çatı tamirini ${gunSozu(gun)} günü hatırlat`;
    const ilk = await ekle("Çatı tamiri", gun, soz);
    assert.equal(sinifi(ilk), "hemen");
    assert.equal((await onay(ilk, 0, { niyet: "kendiliginden" })).status, "done");
    // Aynı söz yinelendi
    const iki = await ekle("çatı tamiri", gun, soz);
    assert.equal(sinifi(iki), "durum");
    assert.equal((await onay(iki, 0, { niyet: "kendiliginden" })).sorulmali, true);
    assert.equal(sinifi(await ekle("Çatı tamiri", addDays(gun, 1), `çatı tamirini ${gunSozu(addDays(gun, 1))} günü hatırlat`)), "hemen", "başka gün");
    const gecmis = addDays(todayTR(), -4);
    assert.equal(sinifi(await ekle("Baca temizliği", gecmis, `baca temizliğini ${gunSozu(gecmis)} günü hatırlat`)), "durum");
    // Kapatılan kayıt ikiz sayılmaz
    assert.equal((await confirm.undoOp(ali, ilk.id)).status, "undone");
    assert.equal(sinifi(await ekle("Çatı tamiri", gun, soz)), "hemen");
  });

  test("seçenekli sorunun düğmesiyle seçilen kayıt yeniden sorulmaz", async () => {
    const [a] = [await hatirlatici({ title: "Ortak Aidat", branchId: "tuzla" }), await hatirlatici({ title: "Ortak Aidat", branchId: "tuzla", dueDate: addDays(todayTR(), 30) })];
    const bu = `Ortak Aidat · Tuzla · ${gunSozu(a.dueDate)}`;
    const soru = (await import("../src/lib/assistant/question")).questionLine({ field: "hatirlatici", text: "Hangi hatırlatıcı?", options: [bu, "öteki"].map((x) => ({ label: x, value: x })) });
    const ertele = async (son: string) =>
      sinifi(
        await plan.planOp(ali, "hatirlatici_ertele", { hatirlatici: bu, sure: "hafta" }, {
          scope: "tuzla",
          now: T0,
          temiz: true,
          turns: [{ role: "user", text: "ortak aidatı bir hafta ertele" }, { role: "assistant", text: `Hangisi?\n${soru}` }, { role: "user", text: son }],
        }),
      );
    assert.equal(await ertele(bu), "hemen");
    assert.equal(await ertele("ilki"), "ad");
    assert.equal(sinifi(await ac("hatirlatici_ertele", { hatirlatici: bu, sure: "hafta" }, { soz: "ortak aidatı bir hafta ertele", kapsam: "tuzla" })), "ad", "modelin kendi seçtiği kayıt");
  });

  test("ay notu: bir kez sorulur ve geri alınır; dolu notun üstüne eklenir, yerine yazmak ayrıca söylenir", async () => {
    const ay = todayTR().slice(0, 7);
    const ayAdi = new Date(`${ay}-15`).toLocaleDateString("tr-TR", { month: "long" });
    const notu = async () => (await db.select().from(s.months).where(eq(s.months.month, ay))).find((m) => m.branchId === "tuzla")?.note ?? null;
    const yaz = (aciklama: string, x: Record<string, unknown> = {}) => ac("ay_notu", { ay, aciklama, ...x }, { soz: `${ayAdi} notuna ${aciklama} yaz`, kapsam: "tuzla" });
    const ilk = await yaz("klima bozuldu");
    assert.deepEqual([ilk.sinif, ilk.neden, ilk.undoable], ["birKez", undefined, true]);
    assert.equal((await onay(ilk, 0, { niyet: "kendiliginden" })).sorulmali, true);
    assert.equal(await notu(), null);
    assert.equal((await onay(ilk, 0)).status, "done");
    assert.equal(await notu(), "klima bozuldu");
    assert.equal((await confirm.undoOp(ali, ilk.id)).status, "undone");
    assert.equal(await notu(), null);
    // Arada başkası yazdıysa Geri al onun notunu silmez
    const iki = await yaz("klima bozuldu");
    await onay(iki, 0);
    await db.update(s.months).set({ note: "klima bozuldu, servis geldi" }).where(eq(s.months.month, ay));
    assert.equal((await confirm.undoOp(ali, iki.id)).status, "done");
    assert.equal(await notu(), "klima bozuldu, servis geldi");
    const ek = await yaz("üç gün kapalıydık");
    assert.equal((await onay(ek, 0)).status, "done");
    assert.equal(await notu(), "klima bozuldu, servis geldi · üç gün kapalıydık", "eski not korunur");
    const yerine = await yaz("sakin ay", { yerine: true });
    assert.equal((await onay(yerine, 0)).status, "done");
    assert.equal(await notu(), "sakin ay");
  });

  // ------------------------------------------------ Geri al arada değişmiş kaydı ezmez

  test("Geri al: sonradan verilen Kapalı tut'u, başkasının kapatmasını ve açmasını ezmez", async () => {
    const menu = await import("../src/server/actions/menu-status");
    await siteUrunu("affogato", "Affogato");
    const acik = () => site.get("affogato")!.isActive;
    const kapat = async () => {
      const k = await ac("urun_tukendi_yap", { urun: "Affogato" }, { soz: "affogato bitti" });
      assert.equal((await onay(k, 0)).status, "done");
      return k;
    };
    const geri = async (k: OpCard) => (await confirm.undoOp(ali, k.id)).status;
    assert.deepEqual([await geri(await kapat()), acik()], ["undone", true], "arada bir şey olmadıysa geri alınır");
    // Başkası "Kapalı tut" dedi
    const bir = await kapat();
    me = veli;
    await menu.holdSoldOut({ siteMenuId: "affogato" });
    me = ali;
    assert.deepEqual([await geri(bir), acik()], ["done", false]);
    // Başkası açıp yeniden kapattı
    me = veli;
    await menu.setSoldOut({ siteMenuId: "affogato", soldOut: false });
    me = ali;
    const iki = await kapat();
    me = veli;
    await menu.setSoldOut({ siteMenuId: "affogato", soldOut: false });
    await menu.setSoldOut({ siteMenuId: "affogato", soldOut: true });
    me = ali;
    assert.deepEqual([await geri(iki), acik()], ["done", false]);

    // Satışa aç'ın geri alınması: yalnız açılış hâlâ bu kartınkiyse; "Kapalı tut" denmişse yine öyle kapanır
    const ac1 = async () => {
      const k = await ac("urun_satisa_ac", { urun: "Affogato" }, { soz: "affogatoyu satışa aç" });
      assert.equal((await onay(k, 0)).status, "done");
      return k;
    };
    const uc = await ac1();
    me = veli;
    await menu.setSoldOut({ siteMenuId: "affogato", soldOut: true });
    await menu.setSoldOut({ siteMenuId: "affogato", soldOut: false });
    me = ali;
    assert.deepEqual([await geri(uc), acik()], ["done", true], "başkası kapatıp açtı");
    await menu.holdSoldOut({ siteMenuId: "affogato" });
    const dort = await ac1();
    assert.deepEqual([await geri(dort), acik()], ["undone", false]);
    const { kalemDurumu } = await import("../src/server/assistant-ops/preview");
    assert.equal((await kalemDurumu("affogato"))!.isaret, null, "personel açamaz");
  });

  test("Geri al: sitede elle değişen ürüne dokunmaz ve söyler; panelin kopyası değişikliği bilmese de", async () => {
    await siteUrunu("ristretto", "Ristretto");
    const acik = () => site.get("ristretto")!.isActive;
    const yap = async (tool: "urun_tukendi_yap" | "urun_satisa_ac" | "urun_kapali_tut") => {
      const k = await ac(tool, { urun: "Ristretto" }, { soz: "ristretto" });
      const ilk = await onay(k, 0);
      const r = ilk.ikinci ? await onay(k, OP_IKINCI_EN_AZ_MS, { anahtar: ilk.ikinci.anahtar }) : ilk;
      assert.equal(r.status, "done", JSON.stringify(r));
      return k;
    };
    let dk = 0;
    // Sahip sitede kapatıp açmış ya da fiyatını değiştirmiş: durum aynı, kalemin anı yeni; panel henüz eşitlemedi
    const elle = (x: Partial<SiteMenuItem> = {}) => site.set("ristretto", { ...site.get("ristretto")!, ...x, updatedAt: new Date(Date.now() + ++dk * 60_000).toISOString() });
    const geri = async (k: OpCard) => {
      const once = posts;
      const r = await confirm.undoOp(ali, k.id);
      assert.equal(posts, once, "siteye yazılmadı");
      assert.equal(r.status, "done", JSON.stringify(r));
      assert.match(r.message, /bu arada/);
    };
    const bir = await yap("urun_tukendi_yap");
    elle();
    await geri(bir);
    assert.equal(acik(), false, "Satışa aç'a dönmedi");

    await tazele();
    const iki = await yap("urun_satisa_ac");
    elle({ priceMinor: 19_000 });
    await geri(iki);
    assert.equal(acik(), true, "Tükendi'ye dönmedi");

    await tazele();
    const uc = await yap("urun_kapali_tut");
    elle();
    await geri(uc);
    assert.equal(acik(), false);

    // "Kapalı tut"tan açılan: Geri al yeniden kapalı tutardı
    await tazele();
    const dort = await yap("urun_satisa_ac");
    elle();
    await geri(dort);
    assert.equal(acik(), true);

    // Arada bir şey olmadıysa üçü de geri alınır
    await tazele();
    for (const [tool, satista] of [["urun_tukendi_yap", true], ["urun_kapali_tut", true], ["urun_tukendi_yap", null], ["urun_satisa_ac", false]] as const) {
      const k = await yap(tool);
      if (satista === null) continue;
      assert.equal((await confirm.undoOp(ali, k.id)).status, "undone", tool);
      assert.equal(acik(), satista, tool);
    }
  });

  test("Geri al: site kalemin anını göndermiyorsa değişip değişmediği bilinmez, yazılmaz", async () => {
    await siteUrunu("freddo", "Freddo");
    const menu = await import("../src/server/actions/menu-status");
    await menu.holdSoldOut({ siteMenuId: "freddo" });
    damgasiz = true;
    try {
      const k = await ac("urun_satisa_ac", { urun: "Freddo" }, { soz: "freddoyu satışa aç" });
      assert.equal((await onay(k, 0)).status, "done");
      site.set("freddo", { ...site.get("freddo")!, priceMinor: 19_500 });
      const once = posts;
      const r = await confirm.undoOp(ali, k.id);
      assert.deepEqual([r.status, posts, site.get("freddo")!.isActive], ["done", once, true], JSON.stringify(r));
      assert.match(r.message, /bu arada/);
    } finally {
      damgasiz = false;
    }
  });

  test("Geri al: eklenen hatırlatıcı bu arada düzenlendiyse ya da ödendi işaretlendiyse kapatılmaz", async () => {
    const gun = addDays(todayTR(), 15);
    const ekle = async (tekrar: "none" | "monthly") => {
      const baslik = `Depo Kirası ${++sira}x`;
      const k = await ac("hatirlatici_ekle", { baslik, tur: "odeme", ilkTarih: gun, tekrar, tutar: 100, sube: "Tuzla" }, { soz: baslik });
      assert.equal((await onay(k, 0)).status, "done");
      return { k, satir: (await db.select().from(s.reminders).where(eq(s.reminders.title, baslik)))[0] };
    };
    const temiz = await ekle("none");
    assert.equal((await confirm.undoOp(ali, temiz.k.id)).status, "undone");
    assert.equal((await hatirlaticiSatiri(temiz.satir.id)).active, false);
    for (const degisen of [{ amount: 450 }, { note: "fatura gelince ödenir" }, { lastDoneAt: new Date(), dueDate: addDays(gun, 30) }]) {
      const { k, satir: h } = await ekle("monthly");
      await db.update(s.reminders).set(degisen as Partial<typeof s.reminders.$inferInsert>).where(eq(s.reminders.id, h.id));
      const r = await confirm.undoOp(ali, k.id);
      assert.equal(r.status, "done", JSON.stringify(degisen));
      assert.equal((await hatirlaticiSatiri(h.id)).active, true);
    }
  });

  test("Geri al: onaya düşen reçete önerisi arada güncellendiyse geri çekilmez", async () => {
    const [cat] = await db.insert(s.categories).values({ name: "Öneri" }).returning();
    const kakao = await hammadde();
    const [u] = await db.insert(s.products).values({ categoryId: cat.id, name: "Salep", size: "Tek", price: 140 }).returning();
    await db.insert(s.recipeItems).values({ productId: u.id, ingredientId: kakao.id, qty: 20 });
    const k = await ac("recete_degisikligi_oner", { urun: "Salep", hammadde: kakao.name, miktar: 25 }, { soz: `salep reçetesinde ${kakao.name} miktarını 25 öner` });
    assert.equal(sinifi(k), "hemen");
    assert.equal(sinifi(await ac("recete_degisikligi_oner", { urun: "Salep", hammadde: kakao.name, miktar: 30 }, { soz: `salep reçetesinde ${kakao.name} miktarını artır` })), "deger");
    assert.equal(sinifi(await ac("recete_degisikligi_oner", { urun: "Salep", hammadde: kakao.name, miktar: 25 }, { soz: `marinada salep reçetesinde ${kakao.name} miktarını 25 öner` })), "butunSubeler");
    assert.equal((await onay(k, 0, { niyet: "kendiliginden" })).status, "done");
    await db.update(s.recipeChangeRequests).set({ version: 2 }).where(eq(s.recipeChangeRequests.productId, u.id));
    assert.equal((await confirm.undoOp(ali, k.id)).status, "done");
    assert.equal((await db.select().from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.productId, u.id)))[0].status, "pending");
  });

  // ------------------------------------------------ Onayın sınırları ve izi

  test("kendiliğinden uygulama yalnız yeni hazırlanmış kartta; eskisi sorulur", async () => {
    const { ing, card } = await tahminKarti();
    const gec = await onay(card, OP_KENDILIGINDEN_EN_COK_MS + 1, { niyet: "kendiliginden" });
    reddedildi(gec, /sorulmadan yapılmaz/);
    assert.equal(gec.sorulmali, true);
    assert.equal(await tahminiMi(ing.id), false);
    assert.equal((await onay(card, OP_KENDILIGINDEN_EN_COK_MS + 2)).status, "done", "kişinin dokunuşu geçer");
    const yeni = await tahminKarti();
    assert.equal((await onay(yeni.card, OP_KENDILIGINDEN_EN_COK_MS, { niyet: "kendiliginden" })).status, "done");
  });

  test("işlem geçmişi kaç kez sorulduğunu yazar: sorulmadan, bir onayla, iki onayla; planın adımında da", async () => {
    const { activityViaLine } = await import("../src/lib/activity-via");
    const son = async () => activityViaLine((await gecmis()).at(-1)!.via, "Ali");
    const bir = await tahminKarti();
    await onay(bir.card, 0, { niyet: "kendiliginden" });
    assert.equal(await son(), "Ali (asistan aracılığıyla, sorulmadan)");
    await confirm.undoOp(ali, bir.card.id);
    assert.equal(await son(), "Ali (asistan aracılığıyla)", "geri almak kişinin dokunuşudur");
    const iki = await tahminKarti({ temiz: false });
    await onay(iki.card, 0);
    assert.equal(await son(), "Ali (asistan aracılığıyla, bir onayla)");
    const uc = await fiyatKarti();
    const a = (await onay(uc.card, 0)).ikinci!.anahtar;
    await onay(uc.card, 3_000, { anahtar: a });
    assert.equal(await son(), "Ali (asistan aracılığıyla, iki onayla)");
    const [x, y] = [await hammadde(), await hammadde()];
    const p = await plan.planSteps(ali, { adimlar: [x, y].map((h) => ({ islem: "hammadde_tahmini", girdi: JSON.stringify({ hammadde: h.name, tahmini: true }) })) }, { scope: ALL_BRANCHES, now: T0 });
    assert.equal((await onay(p, 0)).status, "done");
    assert.match(await son(), /^Ali \(asistan aracılığıyla, bir onayla\) · plan #[0-9a-f]{8} · adım 2\/2$/);
  });

  test("yetkisi düşen kişiye ikinci soru (tutar) gitmez, kartta hiçbir iz kalmaz", async () => {
    const { ing, card } = await fiyatKarti();
    const tahmini = (await hammadde()).name;
    const adimlar = [["hammadde_fiyati_degistir", { hammadde: ing.name, paketFiyati: 5 }], ["hammadde_tahmini", { hammadde: tahmini, tahmini: true }]].map(([islem, girdi]) => ({ islem, girdi: JSON.stringify(girdi) }));
    const plani = await plan.planSteps(ali, { adimlar }, { scope: ALL_BRANCHES, now: T0 });
    const mudur: Who = { ...ali, role: "manager", branchId: "tuzla" };
    for (const k of [card, plani]) {
      for (const istek of [{}, { anahtar: "x".repeat(32) }]) {
        const r = await onay(k, 1_000, istek, [], mudur);
        reddedildi(r, /yalnız yönetici|müdür/i);
        assert.equal(r.ikinci, undefined);
        assert.doesNotMatch(r.message, /₺|Kesin yapılsın/);
      }
      assert.deepEqual([(await satir(k)).status, (await satir(k)).result], ["pending", null]);
    }
    assert.ok((await onay(card, 2_000)).ikinci, "yetkili kişi sürdürür");
  });

  test("kişiye bağlı tutar yalnız ekrandaki soruda: sesli okunabilecek iletide yok", async () => {
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Deniz Kaya", netSalary: 28_000, startMonth: "2026-01", sortOrder: 1 });
    const card = await ac("personel_ucret_degistir", { kisi: "Deniz Kaya", netMaas: 32_000, kapsam: "bu_aydan_itibaren", sube: "Tuzla" }, { soz: "deniz kayanın maaşını bu aydan itibaren 32000 yap", kapsam: "tuzla" });
    assert.equal(card.sinif, "ikiKez");
    const r = await onay(card, 0, { kanal: "ses" });
    assert.equal(r.ikinci!.kisisel, true);
    assert.match(r.ikinci!.soru, /32\.000/);
    assert.doesNotMatch(r.message, /₺|32\.000|28\.000/, r.message);
    assert.match(r.message, /Deniz Kaya/);
  });

  // ------------------------------------------------ Çok adımlı plan ve hiç

  test("çok adımlı planın sınıfı adımların en çok soranı; hiçbiri kendiliğinden uygulanmaz", async () => {
    const x = await hammadde();
    const y = await hammadde();
    const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    const planAc = (adimlar: unknown[]) => plan.planSteps(ali, { adimlar }, { scope: "tuzla", now: T0, turns: [{ role: "user", text: `${x.name} ve ${y.name}` }] });
    const kucuk = await planAc([adim("hammadde_tahmini", { hammadde: x.name, tahmini: true }), adim("hammadde_tahmini", { hammadde: y.name, tahmini: true })]);
    assert.equal(kucuk.sinif, "birKez");
    assert.equal((await onay(kucuk, 0, { niyet: "kendiliginden" })).sorulmali, true);
    assert.equal(await tahminiMi(x.id), false);
    const r = await onay(kucuk, 0);
    assert.equal(r.status, "done", r.message);
    assert.deepEqual([await tahminiMi(x.id), await tahminiMi(y.id)], [true, true]);

    const buyuk = await planAc([adim("hammadde_tahmini", { hammadde: x.name, tahmini: false }), adim("hammadde_fiyati_degistir", { hammadde: y.name, paketFiyati: 77 })]);
    assert.equal(buyuk.sinif, "ikiKez");
    const ilk = await onay(buyuk, 0);
    assert.ok(ilk.ikinci, ilk.message);
    assert.equal(await fiyat(y.id), 40);
    assert.equal((await onay(buyuk, 3_000, { anahtar: ilk.ikinci.anahtar })).status, "done");
    assert.equal(await fiyat(y.id), 77);
    assert.ok((await sonuc(buyuk)).onay, "planın satırında da iz kalır");
  });

  // ------------------------------------------------ Kapanmış ay

  /** Geçen ayın son günü; `kapaliyken` ayı kapatır, iş bitince yeniden açar. Bugün, kartın baktığı iş günüdür (05:00'te döner):
   * takvim günü 00:00–05:00 arasında kart için ileri gündür, kart açılmaz */
  const gecenAy = addDays(`${businessDate().slice(0, 7)}-01`, -1);
  const kapaliyken = async (is: () => Promise<void>) => {
    await db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { [gecenAy.slice(0, 7)]: { at: new Date().toISOString(), by: "Ali" } } } });
    try {
      await is();
    } finally {
      await db.delete(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY));
    }
  };
  const zayiler = (ad: string) => db.select().from(s.wasteEntries).where(eq(s.wasteEntries.name, ad));
  const mudur: Who = { id: 0, name: "Mine Müdür", role: "manager", branchId: "tuzla" };

  test("zayi ve ikram: kapanmış aya yazılıyorsa iki kez sorulur ve kart ayın kapalı olduğunu söyler; müdürde de", async () => {
    mudur.id ||= (await db.insert(s.users).values({ email: "mine@test.local", name: mudur.name, passwordHash: "x", role: "manager", branchId: "tuzla" }).returning({ id: s.users.id }))[0].id;
    const ing = await hammadde();
    const zayi = (tur: "zayi" | "ikram", tarih: string, who: Who) => ac("zayi_ikram_ekle", { tur, hammadde: ing.name, miktar: 500, tarih, sube: "Tuzla" }, { who, kapsam: "tuzla" });
    await kapaliyken(async () => {
      for (const who of [ali, mudur]) {
        me = who;
        for (const tur of ["zayi", "ikram"] as const) {
          const kart = await zayi(tur, gecenAy, who);
          assert.equal(kart.sinif, "ikiKez", `${who.name} ${tur}`);
          assert.match(kart.warnings.join(" "), /kapalı/);
          const once = (await zayiler(ing.name)).length;
          const ilk = await onay(kart, 0, {}, [], who);
          assert.ok(ilk.ikinci, ilk.message);
          assert.equal((await zayiler(ing.name)).length, once, "tek onay yazmaz");
          assert.equal((await onay(kart, 3_000, { anahtar: ilk.ikinci.anahtar }, [], who)).status, "done");
          assert.equal((await zayiler(ing.name)).length, once + 1);
        }
        const acik = await zayi("zayi", businessDate(), who);
        assert.equal(acik.sinif, "birKez", "açık ayda bir kez");
        assert.doesNotMatch(acik.warnings.join(" "), /kapalı/);
      }
    });
    assert.equal((await zayi("zayi", gecenAy, ali)).sinif, "birKez", "ay açıkken bir kez");
  });

  test("plan: kapanmış aya yazan adım planı iki kez sordurur; onayda saklı sınıfa da bakılır", async () => {
    const [x, y] = [await hammadde(), await hammadde()];
    const adimlar = [["hammadde_tahmini", { hammadde: x.name, tahmini: true }], ["zayi_ikram_ekle", { tur: "zayi", hammadde: y.name, miktar: 300, tarih: gecenAy, sube: "Tuzla" }]].map(([islem, girdi]) => ({ islem, girdi: JSON.stringify(girdi) }));
    const planAc = () => plan.planSteps(ali, { adimlar }, { scope: "tuzla", now: T0 });
    assert.equal((await planAc()).sinif, "birKez", "ay açıkken");
    await kapaliyken(async () => {
      const kart = await planAc();
      assert.equal(kart.sinif, "ikiKez");
      const ilk = await onay(kart, 0);
      assert.ok(ilk.ikinci, ilk.message);
      assert.deepEqual([(await zayiler(y.name)).length, await tahminiMi(x.id)], [0, false], "tek onay hiçbir adımı yazmaz");
      assert.equal((await onay(kart, 3_000, { anahtar: ilk.ikinci.anahtar })).status, "done");
      assert.deepEqual([(await zayiler(y.name)).length, await tahminiMi(x.id)], [1, true]);
    });
  });

  test("kart açıkken ay kapanırsa zayi yazılmaz, kart yeniden istenir; planın adımında da", async () => {
    const [x, y] = [await hammadde(), await hammadde()];
    const girdi = { tur: "zayi", hammadde: y.name, miktar: 300, tarih: gecenAy, sube: "Tuzla" };
    const kart = await ac("zayi_ikram_ekle", girdi);
    const plani = await plan.planSteps(ali, { adimlar: [{ islem: "hammadde_tahmini", girdi: JSON.stringify({ hammadde: x.name, tahmini: true }) }, { islem: "zayi_ikram_ekle", girdi: JSON.stringify(girdi) }] }, { scope: "tuzla", now: T0 });
    await kapaliyken(async () => {
      const r = await onay(kart, 0);
      assert.equal(r.status, "failed");
      assert.match(r.message, /kapandı.*kartı yeniden isteyin/i);
      assert.notEqual((await onay(plani, 0)).status, "done");
      assert.equal((await zayiler(y.name)).length, 0);
    });
  });

  test("mal girişi: kapanmış aya yazılıyorsa kart bunu söyler; kart açıkken ay kapanırsa yazılmaz", async () => {
    const ing = await hammadde();
    const giris = (tarih: string) => ac("mal_girisi_ekle", { sube: "Tuzla", hammadde: ing.name, miktar: 3, tarih });
    const girisler = async () => (await db.select().from(s.stockEntries).where(eq(s.stockEntries.date, gecenAy))).length;
    const acikken = await giris(gecenAy);
    assert.doesNotMatch(acikken.warnings.join(" "), /kapalı/);
    await kapaliyken(async () => {
      const soru = await onay(acikken, 0);
      assert.ok(soru.ikinci, soru.message);
      const bayat = await onay(acikken, 3_000, { anahtar: soru.ikinci.anahtar });
      assert.equal(bayat.status, "failed", bayat.message);
      assert.match(bayat.message, /kapandı.*kartı yeniden isteyin/i);
      assert.equal(await girisler(), 0);
      const kart = await giris(gecenAy);
      assert.match(kart.warnings.join(" "), /kapalı: kayıt kapanmış aya yazılır/);
      const ilk = await onay(kart, 0);
      assert.ok(ilk.ikinci, ilk.message);
      const son = await onay(kart, 3_000, { anahtar: ilk.ikinci.anahtar });
      assert.equal(son.status, "done", son.message);
      assert.equal(await girisler(), 1);
      assert.doesNotMatch((await giris(businessDate())).warnings.join(" "), /kapalı/);
    });
  });

  test("ürün ikramı: gün AsilPOS'a geçtiyse kart hiç açılmaz ve nedenini söyler; zayi, hammadde ikramı ve geçişten önceki gün açılır", async () => {
    const ing = await hammadde();
    const [cat] = await db.insert(s.categories).values({ name: `İkramlık ${++sira}` }).returning();
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name: "İkramlık Kek", size: "Tek", price: 100 }).returning();
    const bugun = businessDate(T0);
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: addDays(bugun, -5) }, updatedBy: "test" });
    try {
      const iste = (girdi: Record<string, unknown>) => ac("zayi_ikram_ekle", { miktar: 1, sube: "Marina", tarih: bugun, ...girdi });
      await assert.rejects(iste({ tur: "ikram", urun: p.name }), (e: Error) => /AsilPOS'ta işaretlenir, panele girilmez.*kartla girilir.*Kart açılmadı/.test(e.message) && !/Zayi & ikram/.test(e.message));
      // Gün sonu gelmeyen geçmiş gün ve geçişten önceki gün panelindir (ekranın kuralı)
      for (const girdi of [{ tur: "zayi", urun: p.name }, { tur: "ikram", hammadde: ing.name }, { tur: "ikram", urun: p.name, tarih: addDays(bugun, -6) }, { tur: "ikram", urun: p.name, tarih: addDays(bugun, -1) }]) assert.ok((await iste(girdi)).id, JSON.stringify(girdi));
      await db.insert(s.posDayReports).values({ date: addDays(bugun, -1), branchId: "marina", z: { zNo: 41, zTotal: 100 }, payments: [], ikram: [], source: "asilpos" } as never);
      await assert.rejects(iste({ tur: "ikram", urun: p.name, tarih: addDays(bugun, -1) }), /AsilPOS'ta işaretlenir/);
    } finally {
      await db.delete(s.posDayReports).where(eq(s.posDayReports.branchId, "marina"));
      await db.delete(s.branchSettings).where(eq(s.branchSettings.grp, ASILPOS_GROUP.id));
    }
  });

  test("mağaza şubesi: kafenin zayi, mal girişi ve sayım kartı hiç açılmaz; Türk lirasında eylemin metninin aynısı", async () => {
    const ing = await hammadde();
    await db.update(s.ingredients).set({ countUnit: "LT", countFrom: businessDate(T0).slice(0, 7) }).where(eq(s.ingredients.id, ing.id));
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { addWasteEntry } = await import("../src/server/actions/waste");
    const { addStockEntries } = await import("../src/server/actions/stok-girisi");
    const { saveStockCounts } = await import("../src/server/actions/stock");
    const gun = businessDate(T0);
    const isler = {
      zayi_ikram_ekle: [{ tur: "zayi", hammadde: ing.name, miktar: 1 }, (b: string) => addWasteEntry({ date: gun, kind: "zayi", productId: null, ingredientId: ing.id, qty: 1, reason: null, note: null, branchId: b })],
      mal_girisi_ekle: [{ hammadde: ing.name, miktar: 1 }, (b: string) => addStockEntries({ branchId: b, date: gun, kind: "giris", lines: [{ ingredientId: ing.id, qty: 1, unit: "ml", factor: 1, amount: null }], supplier: null, note: null })],
      sayim_miktari: [{ hammadde: ing.name, miktar: 1 }, (b: string) => saveStockCounts(gun.slice(0, 7), [{ ingredientId: ing.id, qty: 1, base: null }], b)],
    } as const;
    const ortak = { kind: "fiziksel", posSource: "asilpos", businessType: "perakende" } as const;
    await db.insert(s.branches).values([{ id: "vitrin", name: "Vitrin", ...ortak }, { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES", ...ortak }]);
    try {
      for (const [id, sube] of [["vitrin", "Vitrin"], ["nairobi", "Nairobi"]])
        for (const [ad, [girdi, eylemi]] of Object.entries(isler)) {
          const r: { ok: boolean; error?: string } = await withBranchScope<{ ok: boolean; error?: string }>(id, () => eylemi(id));
          assert.equal(r.ok, false, `${ad} ${sube}: eylem`);
          // Başka para biriminde kartı şubesi seçilirken para kapısı durdurur; Türk lirasında eylemin metninin aynısı
          const beklenen = id === "vitrin" ? (e: Error) => e.message === r.error && /bu şubede kullanılmıyor$/.test(e.message) : /başka para birimiyle/;
          await assert.rejects(ac(ad as OpName, { sube, ...girdi }), beklenen, `${ad} ${sube}: ${r.error}`);
        }
      // Olumlu denetim: kafede üçü de açılır
      for (const [ad, [girdi]] of Object.entries(isler)) assert.ok((await ac(ad as OpName, { sube: "Tuzla", ...girdi })).id, ad);
    } finally {
      await db.delete(s.branches).where(inArray(s.branches.id, ["vitrin", "nairobi"]));
    }
  });

  // ------------------------------------------------ Vade: denetimle yazım arası, yinelenen erteleme

  test("vade: kartın gördüğü vade denetimle yazım arasında değiştiyse ya da kayıt ödendiyse yazılmaz; Geri al da ezmez", async () => {
    const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
    const [kart] = await db.insert(s.suppliers).values({ key: "kuzey-sut", name: "Kuzey Süt", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    const [vade, hedef, araya] = [addDays(todayTR(), 6), addDays(todayTR(), 21), addDays(todayTR(), 40)];
    const alim = async () => (await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -3), amount: 250, description: `teslim ${++sira}`, costMode: "fatura", dueDate: vade, createdByName: "Ali" }).returning())[0];
    const faturaVadesi = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0].dueDate;
    const alimVadesi = async (id: number) => (await db.select().from(s.supplierEntries).where(eq(s.supplierEntries.id, id)))[0].dueDate;
    type Is = { id: number; girdi: Record<string, unknown>; oku: (id: number) => Promise<string | null>; degis: () => Promise<unknown>; ode: () => Promise<unknown> };
    const faturali = async (x: Record<string, unknown>): Promise<Is> => {
      const f = await fatura({ dueDate: vade });
      const yaz = (d: Partial<typeof s.invoices.$inferInsert>) => db.update(s.invoices).set(d).where(eq(s.invoices.id, f.id));
      return { id: f.id, girdi: { tedarikci: f.supplier, ...x }, oku: faturaVadesi, degis: () => yaz({ dueDate: araya }), ode: () => yaz({ unpaid: false }) };
    };
    const alimli = async (x: Record<string, unknown>): Promise<Is> => {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, kart.id));
      const a = await alim();
      const ode = async () => {
        const [o] = await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "odeme", date: todayTR(), amount: 250, method: "havale", createdByName: "Ali" }).returning();
        await db.insert(s.supplierAllocations).values({ paymentId: o.id, debtId: a.id, amount: 250, createdByName: "Ali" });
      };
      return { id: a.id, girdi: { tedarikci: "Kuzey Süt", ...x }, oku: alimVadesi, degis: () => db.update(s.supplierEntries).set({ dueDate: araya }).where(eq(s.supplierEntries.id, a.id)), ode };
    };
    const ISLER: [OpName, () => Promise<Is>][] = [
      ["fatura_vadesi_ertele", () => faturali({ sure: "hafta" })],
      ["fatura_vadesi_ayarla", () => faturali({ vade: hedef })],
      ["faturasiz_alim_ertele", () => alimli({ sure: "hafta" })],
      ["faturasiz_alim_vadesi", () => alimli({ vade: hedef })],
    ];
    /** Kartın denetimi geçtikten hemen sonra araya giren değişiklik */
    const araGir = async (ad: OpName, is: () => Promise<unknown>, yap: () => Promise<unknown>) => {
      const p = PREVIEWS[ad] as { stale: (...a: unknown[]) => Promise<string | null> };
      const asil = p.stale;
      p.stale = async (...a) => {
        const r = await asil(...a);
        await is();
        return r;
      };
      try {
        await yap();
      } finally {
        p.stale = asil;
      }
    };
    for (const [ad, hazirla] of ISLER) {
      const a = await hazirla();
      const k1 = await ac(ad, a.girdi);
      await araGir(ad, a.degis, async () => {
        const r = await onay(k1, 0);
        assert.equal(r.status, "failed", `${ad}: ${r.message}`);
        assert.match(r.message, /bu arada değişti/, ad);
      });
      assert.equal(await a.oku(a.id), araya, `${ad}: araya giren vade kalır`);
      const b = await hazirla();
      const k2 = await ac(ad, b.girdi);
      await araGir(ad, b.ode, async () => assert.equal((await onay(k2, 0)).status, "failed", `${ad}: ödenmiş`));
      assert.equal(await b.oku(b.id), vade, `${ad}: ödenmiş kaydın vadesi yazılmaz`);
      // Araya bir şey girmezse yazılır, geri alınır
      const c = await hazirla();
      const k3 = await ac(ad, c.girdi);
      assert.equal((await onay(k3, 0)).status, "done", ad);
      assert.notEqual(await c.oku(c.id), vade);
      assert.equal((await confirm.undoOp(ali, k3.id)).status, "undone", ad);
      assert.equal(await c.oku(c.id), vade);
    }
  });

  test("vade eylemleri: görülen vade verilmezse (ekran) eskisi gibi yazar; verilirse yalnız o hâldeyken", async () => {
    const eylemler = await import("../src/server/actions/reminders");
    const vade = addDays(todayTR(), 6);
    const f = await fatura({ dueDate: vade });
    const vadesi = async () => (await db.select().from(s.invoices).where(eq(s.invoices.id, f.id)))[0].dueDate;
    assert.equal((await eylemler.setInvoiceDueDate(f.id, addDays(vade, 3), { dueDate: addDays(vade, 1) })).ok, false);
    assert.equal((await eylemler.postponeInvoice(f.id, "week", { dueDate: null })).ok, false);
    assert.equal(await vadesi(), vade);
    assert.equal((await eylemler.setInvoiceDueDate(f.id, addDays(vade, 3), { dueDate: vade })).ok, true);
    assert.equal((await eylemler.postponeInvoice(f.id, "week")).ok, true);
    assert.equal(await vadesi(), addDays(vade, 10));
    // Ekran ödenmiş faturada da vadeyi boşaltabilir
    await db.update(s.invoices).set({ unpaid: false }).where(eq(s.invoices.id, f.id));
    assert.equal((await eylemler.setInvoiceDueDate(f.id, null)).ok, true);
    assert.equal(await vadesi(), null);
  });

  test("aynı erteleme az önce yapıldıysa yinelenen söz sorulur; geri alınınca, başka süreyle ve zaman geçince sorulmaz", async () => {
    const [kart] = await db.insert(s.suppliers).values({ key: "tepe-manav", name: "Tepe Manav", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -3), amount: 250, description: "nane", costMode: "fatura", dueDate: addDays(todayTR(), 9), createdByName: "Ali" });
    const f = await fatura();
    const h = await hatirlatici();
    const seri = await hatirlatici({ repeat: "monthly" });
    const ISLER: [OpName, Record<string, unknown>, string][] = [
      ["fatura_vadesi_ertele", { tedarikci: f.supplier }, `${f.supplier} faturasını`],
      ["faturasiz_alim_ertele", { tedarikci: "Tepe Manav" }, "tepe manavın alımını"],
      ["hatirlatici_ertele", { hatirlatici: h.title }, `${h.title} hatırlatıcısını`],
      ["hatirlatici_ertele", { hatirlatici: seri.title }, `${seri.title} hatırlatıcısını`],
    ];
    for (const [ad, girdi, kim] of ISLER) {
      const ertele = (sure: "hafta" | "ay", who: Who = ali) => ac(ad, { ...girdi, sure }, { soz: `${kim} bir ${sure} ertele`, kapsam: "marina", who });
      if (girdi.hatirlatici === seri.title) {
        // Serinin ertelenen dönemi ayrı kayıttır; aynı adla iki kayıt varken hangisi olduğu sorulur
        const ilk = await ertele("hafta");
        assert.equal((await onay(ilk, 0, { niyet: "kendiliginden" })).status, "done", ilk.neden);
        const soru = await ertele("hafta").then(
          () => assert.fail("iki kayıttan hangisi olduğu sorulmalı"),
          (e: { question?: { options: { value: string }[] } }) => e.question!,
        );
        assert.equal(soru.options.length, 2);
        for (const { value } of soru.options) assert.equal(sinifi(await ac(ad, { hatirlatici: value, sure: "hafta" }, { soz: `${kim} bir hafta ertele`, kapsam: "marina" })), "durum", value);
        continue;
      }
      const ilk = await ertele("hafta");
      assert.equal(sinifi(ilk), "hemen", ad);
      assert.equal((await onay(ilk, 0, { niyet: "kendiliginden" })).status, "done", ad);
      const iki = await ertele("hafta");
      assert.equal(sinifi(iki), "durum", `${ad}: yinelenen söz`);
      assert.match(iki.warnings.join(" "), /az önce/, ad);
      assert.equal((await onay(iki, 0, { niyet: "kendiliginden" })).sorulmali, true);
      assert.equal(sinifi(await ertele("ay")), "hemen", `${ad}: başka süre`);
      assert.equal(sinifi(await ertele("hafta", veli)), "hemen", `${ad}: başka kişi`);
      // Yarım saat önce yapılmış erteleme yineleme sayılmaz
      await db.update(s.assistantOps).set({ doneAt: new Date(Date.now() - 30 * 60_000) }).where(eq(s.assistantOps.id, ilk.id));
      assert.equal(sinifi(await ertele("hafta")), "hemen", `${ad}: zaman geçti`);
      await db.update(s.assistantOps).set({ doneAt: new Date() }).where(eq(s.assistantOps.id, ilk.id));
      assert.equal((await confirm.undoOp(ali, ilk.id)).status, "undone", ad);
      assert.equal(sinifi(await ertele("hafta")), "hemen", `${ad}: geri alındı`);
    }
  });

  // ------------------------------------------------ Önizlemenin karara verdiği bilgiler

  test("erteleme: 'haftaya' kaydın şimdiki gününe göre okunur; ilerideki kayıtta sorulur", async () => {
    const [kart] = await db.insert(s.suppliers).values({ key: "ova-peynir", name: "Ova Peynir", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    for (const [gun, beklenen] of [[todayTR(), "hemen"], [addDays(todayTR(), 20), "deger"]] as const) {
      await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, kart.id));
      await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -3), amount: 250, description: "lor", costMode: "fatura", dueDate: gun, createdByName: "Ali" });
      const f = await fatura({ dueDate: gun });
      const h = await hatirlatici({ dueDate: gun });
      assert.equal(sinifi(await ac("fatura_vadesi_ertele", { tedarikci: f.supplier, sure: "hafta" }, { soz: `${f.supplier} faturasını haftaya ertele` })), beklenen, `fatura ${gun}`);
      assert.equal(sinifi(await ac("faturasiz_alim_ertele", { tedarikci: "Ova Peynir", sure: "hafta" }, { soz: "ova peynirin alımını haftaya ertele" })), beklenen, `alım ${gun}`);
      assert.equal(sinifi(await ac("hatirlatici_ertele", { hatirlatici: h.title, sure: "hafta" }, { soz: `${h.title} hatırlatıcısını haftaya ertele`, kapsam: "marina" })), beklenen, `hatırlatıcı ${gun}`);
    }
  });

  test("aynı tedarikçinin açık faturası da faturasız alımı da varsa: türü söylenmeyen vade sözü sorulur, kart nedenini yazar", async () => {
    const vade = addDays(todayTR(), 20);
    const [kart] = await db.insert(s.suppliers).values({ key: "yayla-sut", name: "Yayla Süt", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    // Faturanın üstündeki unvan uzun, karttaki ad kısa; fatura başka şubenin
    const f = await fatura({ supplier: "Yayla Süt San. ve Tic. Ltd. Şti.", branchId: "marina", dueDate: addDays(todayTR(), 3) });
    const alimYaz = () => db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -30), amount: 250, description: "lor", costMode: "fatura", dueDate: addDays(todayTR(), 3), createdByName: "Ali" });
    const ertele = { tedarikci: "Yayla Süt", sure: "hafta" };
    const ayarla = { tedarikci: "Yayla Süt", vade };
    const faturada = [["fatura_vadesi_ertele", ertele, "bir hafta ertele"], ["fatura_vadesi_ayarla", ayarla, `vadesini ${gunSozu(vade)} yap`]] as const;
    const alimda = [["faturasiz_alim_ertele", ertele, "bir hafta ertele"], ["faturasiz_alim_vadesi", ayarla, `vadesini ${gunSozu(vade)} yap`]] as const;
    const kartlar = async (isler: typeof faturada | typeof alimda, kim: string) => {
      const sonuc: OpCard[] = [];
      for (const kapsam of [ALL_BRANCHES, "tuzla", "marina"]) for (const [ad, girdi, is] of isler) sonuc.push(await ac(ad, girdi, { soz: `${kim} ${is}`, kapsam }));
      return sonuc;
    };
    const nedenler = (k: OpCard[]) => [...new Set(k.map(sinifi))];

    // Yalnız fatura açıkken tür sorulmaz (Marina'nın faturası: Marina seçiliyken sormadan)
    assert.equal(sinifi(await ac("fatura_vadesi_ertele", ertele, { soz: "yayla sütü bir hafta ertele", kapsam: "marina" })), "hemen");
    await alimYaz();
    for (const k of [...(await kartlar(faturada, "yayla sütün")), ...(await kartlar(alimda, "yayla sütün")), ...(await kartlar(alimda, "yayla sütün borcunun"))]) {
      assert.equal(sinifi(k), "durum");
      assert.match(k.warnings.join(" "), /hem ödenmemiş faturası hem faturasız alımı var/);
      assert.doesNotMatch(JSON.stringify(k), /Marina/, "öbür kaydın şubesi karta yazılmaz");
    }
    assert.equal((await onay(await ac("fatura_vadesi_ertele", ertele, { soz: "yayla sütü bir hafta ertele", kapsam: "marina" }), 0, { niyet: "kendiliginden" })).sorulmali, true);
    // Türü söylenince sorulmaz, uyarı da yazılmaz; seçilen düğme de kaydı söyler
    const faturali = await ac("fatura_vadesi_ertele", ertele, { soz: "yayla süt faturasını bir hafta ertele", kapsam: "marina" });
    const alimli = [await ac("faturasiz_alim_ertele", ertele, { soz: "yayla sütün faturasız alımını bir hafta ertele" }), await ac("faturasiz_alim_vadesi", ayarla, { soz: `yayla süt alımının vadesini ${gunSozu(vade)} yap` })];
    assert.deepEqual(nedenler([faturali, ...alimli]), ["hemen"]);
    for (const k of [faturali, ...alimli]) assert.doesNotMatch(k.warnings.join(" "), /hem ödenmemiş/);
    // İngilizce kart
    const en = await plan.planOp(ali, "fatura_vadesi_ertele", ertele, { scope: "marina", now: T0, temiz: true, dil: "en", turns: [{ role: "user", text: "postpone yayla süt by a week" }] });
    assert.deepEqual([sinifi(en), /both an unpaid invoice and a purchase without an invoice/.test(en.warnings.join(" "))], ["durum", true]);

    // Öbür tür ödenince sorulmaz
    await db.update(s.invoices).set({ unpaid: false }).where(eq(s.invoices.id, f.id));
    assert.deepEqual(nedenler(await kartlar(alimda, "yayla sütün")), ["hemen"]);
    await db.update(s.invoices).set({ unpaid: true }).where(eq(s.invoices.id, f.id));
    await db.delete(s.supplierEntries).where(eq(s.supplierEntries.supplierId, kart.id));
    assert.equal(sinifi(await ac("fatura_vadesi_ertele", ertele, { soz: "yayla sütü bir hafta ertele", kapsam: "marina" })), "hemen");
  });

  test("söylenmeyen reçete açıklaması ve başlıkla çelişen hatırlatıcı türü sorulur; alımın açıklaması sözde geçebilir", async () => {
    const [cat] = await db.insert(s.categories).values({ name: `Kategori ${++sira}` }).returning();
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name: "Zencefilli Kakao", size: "Tek", price: 190 }).returning();
    const ing = await hammadde();
    await db.insert(s.recipeItems).values({ productId: p.id, ingredientId: ing.id, qty: 150, sortOrder: 0 });
    const recete = async (soz: string, aciklama?: string) => sinifi(await ac("recete_degisikligi_oner", { urun: "Zencefilli Kakao", hammadde: ing.name, miktar: 200, ...(aciklama ? { aciklama } : {}) }, { soz }));
    const soz = `zencefilli kakao ${ing.name} 200 ml olsun`;
    assert.equal(await recete(soz), "hemen");
    assert.equal(await recete(soz, "Müşteriler az buluyor"), "deger", "açıklamayı kişi söylemedi");

    const gun = addDays(todayTR(), 15);
    const ekle = (baslik: string, tur: string) => ac("hatirlatici_ekle", { baslik, tur, ilkTarih: gun, tekrar: "none" }, { soz: `${baslik} ${gunSozu(gun)} günü hatırlat`, kapsam: "tuzla" });
    assert.equal(sinifi(await ekle("KDV", "vergi")), "hemen");
    const celisen = await ekle("KDV", "maas");
    assert.equal(sinifi(celisen), "durum");
    assert.match(celisen.warnings.join(" "), /tür/i);

    const [kart] = await db.insert(s.suppliers).values({ key: "bizim-toptan", name: "Bizim Toptan", paymentTermDays: 30, paymentMethod: "havale" }).returning();
    await db.insert(s.supplierEntries).values({ supplierId: kart.id, kind: "borc", date: addDays(todayTR(), -3), amount: 250, description: "peçete", costMode: "fatura", dueDate: addDays(todayTR(), 9), createdByName: "Ali" });
    assert.equal(sinifi(await ac("faturasiz_alim_ertele", { tedarikci: "Bizim Toptan", sure: "hafta" }, { soz: "bizim toptanın peçete alımını bir hafta ertele" })), "hemen");
  });

  test("hiç sınıfındaki iş: kart açılmaz, önceden açılmış kart onaylanmaz", async () => {
    const { ing, card } = await tahminKarti();
    const tablo = SORMA_SINIFI as Record<OpName, SormaSinifi>;
    const eski = tablo.hammadde_tahmini;
    try {
      tablo.hammadde_tahmini = "hic";
      for (const istek of [{}, { niyet: "kendiliginden" as const }]) assert.equal((await onay(card, 0, istek)).status, "refused");
      reddedildi(await onay(card, 0), /Asistan bu işi yapmaz/);
      assert.equal(await tahminiMi(ing.id), false);
      await assert.rejects(ac("hammadde_tahmini", { hammadde: ing.name, tahmini: true }), /ekran/);
      await assert.rejects(plan.planSteps(ali, { adimlar: [1, 2].map(() => ({ islem: "hammadde_tahmini", girdi: JSON.stringify({ hammadde: ing.name, tahmini: true }) })) }, { scope: "tuzla", now: T0 }), /ekran/);
    } finally {
      tablo.hammadde_tahmini = eski;
    }
  });

  // ------------------------------------------------ Eylem

  test("sunucu eylemi: istek alanları denetlenir, eski çağrı biçimi çalışır", async () => {
    const x = await fiyatKarti();
    const eski = await eylem.confirmAssistantOp(x.card.id);
    assert.ok(eski.ikinci, eski.message);
    assert.equal((await eylem.confirmAssistantOp(x.card.id, [], { niyet: "kendiliginden" })).sorulmali, true);
    for (const bozuk of ["metin", { niyet: 5 }, { niyet: "kendiliginden", kanal: "x" }]) {
      const r = await eylem.confirmAssistantOp(x.card.id, [], bozuk as never);
      assert.equal(r.status, "refused");
      assert.equal(await fiyat(x.ing.id), 40);
    }
    const uzun = await eylem.confirmAssistantOp(x.card.id, [], { anahtar: "a".repeat(5_000) });
    assert.equal(uzun.bastan, true);
    const t = await tahminKarti();
    assert.equal((await eylem.confirmAssistantOp(t.card.id, [], { niyet: "kendiliginden" })).status, "done");
  });
});
