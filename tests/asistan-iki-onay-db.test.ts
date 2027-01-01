// Söyleyince yapılan, bir kez ve iki kez sorulan kartların onayı gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.3a): iki
// kez sorulan işte tek çağrı hiçbir şey yazmaz; anahtar tek kullanımlık, kişiye ve süreye bağlı; tutar yalnız ikinci aşamada;
// kendiliğinden gelen çağrı yalnız `hemen` kartı uygular ve onay sayılmaz; onay izi sonuçta kalır; koşullar sunucuda.
// Claude'a istek gitmez; oturum ve next/cache taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_iki_<pid>) açar ve siler.
// Çalıştırma: TEST_DATABASE_URL=… npm run test:db -- tests/asistan-iki-onay-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { OP_IKINCI_EN_AZ_MS, OP_IKINCI_EN_COK_MS, type OnayIstegi, type OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import { SORMA_SINIFI, type SormaSinifi } from "../src/lib/assistant/sorma-sinifi";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { addDays, todayTR } from "../src/lib/reminders";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_iki_${process.pid}`;
const SITE = "http://site.test";

type Who = { id: number; name: string; role: "admin" | "staff" };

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
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    if ((init?.method ?? "GET") === "GET") return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()] });
    posts++;
    const req = JSON.parse(String(init?.body)) as { id: string; isActive?: boolean };
    const cur = site.get(req.id);
    if (!cur) return json(404, { error: "not_found" });
    if (req.isActive === undefined || req.isActive === cur.isActive) return json(200, { item: cur });
    const item = { ...cur, isActive: req.isActive, updatedAt: new Date(Date.now() + posts).toISOString() };
    site.set(req.id, item);
    return json(200, { item });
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
  /** `soz`: kişinin o anki iletisi; verilirse yanıt dış metin okumamış sayılır */
  const ac = (name: OpName, input: unknown, x: { soz?: string; temiz?: boolean; oneri?: true; who?: Who } = {}): Promise<OpCard> =>
    plan.planOp(x.who ?? ali, name, input, {
      scope: "tuzla",
      now: T0,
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
    const vade = (tedarikci: string, soz: string) => ac("fatura_vadesi_ayarla", { tedarikci, vade: addDays(todayTR(), 20) }, { soz });
    const yok = await vade("Vadesiz Gıda", "vadesiz gıdanın vadesini ayın yirmisine al");
    assert.deepEqual([yok.undoable, yok.sinif, yok.neden], [false, "birKez", "geriAlinamaz"]);
    const var_ = await vade("Vadeli Gıda San. ve Tic. Ltd. Şti.", "vadeli gıdanın vadesini ayın yirmisine al");
    assert.deepEqual([var_.undoable, var_.sinif], [true, "hemen"], "kişi şirket ekini söylemez");
    const ing = await hammadde();
    await db.update(s.ingredients).set({ countUnit: "LT" }).where(eq(s.ingredients.id, ing.id));
    const [grubu] = await db.select().from(s.countGroups).where(eq(s.countGroups.active, true)).limit(1);
    const bilgi = (x: Record<string, unknown>) => ac("hammadde_bilgisi_duzenle", { hammadde: ing.name, ...x }, { soz: `${ing.name} bilgisini düzelt` });
    assert.equal((await bilgi({ tedarikci: "Yeni Süt" })).sinif, "hemen");
    const grup = await bilgi({ sayimGrubu: grubu.name });
    assert.deepEqual([grup.sinif, grup.neden], ["birKez", "durum"]);
  });

  test("satışa aç: yalnız kendi kapattığını açan hemen; başkasının ya da sitede kapatılan ürün sorulur", async () => {
    site.set("ice-latte", { id: "ice-latte", name: "Ice Latte", categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 21_000, isActive: true, sortOrder: 0, updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
    const [cat] = await db.insert(s.categories).values({ name: "Kahveler" }).returning();
    await db.insert(s.products).values([
      { categoryId: cat.id, name: "Ice Latte", size: "M", price: 180, siteMenuId: "ice-latte", siteMenuSlot: "M" },
      { categoryId: cat.id, name: "Ice Latte", size: "L", price: 210, siteMenuId: "ice-latte", siteMenuSlot: "L" },
    ]);
    const tazele = async () => {
      const value = { now: new Date().toISOString(), at: new Date().toISOString(), items: [...site.values()] };
      await db.insert(s.integrationState).values({ key: "menu_site_items", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
    };
    await tazele();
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
