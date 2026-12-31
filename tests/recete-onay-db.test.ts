// Reçete değişiklik önerisi ve onayı, gerçek Postgres'te ve gerçek oturumla (src/server/actions/recipe-requests.ts; P4:
// tests/recete-onay.test.ts'in kaynağa bakan denetimlerinin yerine):
// - öneri: kayıt yazabilen her rol önerir (personel dahil); aynı kişinin aynı ürün için bekleyen önerisi güncellenir ve
//   sürümü artar; başkasının önerisi ya da karara bağlanmış öneri güncellenmez, yenisi açılır (karar öneriyle aynı anda
//   verilse de);
// - geri çekme: yalnız kendi bekleyen önerisi;
// - karar: yalnız yönetici; yalnız ekranda gördüğü sürüm; reçete öneriden sonra değiştiyse önce bugünkü hâl döner,
//   yönetici yine de uygulayabilir; onay ürünün yalnız reçete satırlarını ve hazırlama notunu yazar (fiyat, ad, fire
//   değişmez).
//
// Kurulum tests/helpers/para-altin-db.ts'inki (tohumun ürünleri ve reçeteleri). RECETE_ONAY_TEST_DATABASE_URL verilmezse
// atlanır. Bir Postgres sunucusunun adresi: test kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: RECETE_ONAY_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/recete-onay-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";

import type { RecipeSnapshot } from "../src/lib/recipe-change";
import * as s from "../src/server/db/schema";
import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.RECETE_ONAY_TEST_DATABASE_URL;
const DB_NAME = `laffogato_recete_onay_${process.pid}`;

describe("reçete değişiklik önerisi ve onayı, veritabanında", { skip: !SERVER_URL && "RECETE_ONAY_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let actions: typeof import("../src/server/actions/recipe-requests");
  let snapshot: typeof import("../src/server/data/recipe-snapshot").currentSnapshot;
  /** Reçetesinde en az iki satır olan, etkin, fiyatlı ürünler */
  let urunler: number[] = [];

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    actions = await import("../src/server/actions/recipe-requests");
    snapshot = (await import("../src/server/data/recipe-snapshot")).currentSnapshot;
    const rows = await o.db
      .select({ id: s.products.id })
      .from(s.products)
      .where(and(eq(s.products.active, true), sql`${s.products.price} > 0`, sql`(select count(*) from ${s.recipeItems} where ${s.recipeItems.productId} = ${s.products.id}) >= 2`))
      .orderBy(asc(s.products.id))
      .limit(4);
    urunler = rows.map((r) => r.id);
    assert.equal(urunler.length, 4, "tohumda reçeteli ürün");
  });

  after(async () => {
    await o?.kapat();
  });

  /** Bugünkü reçetenin önerisi: ilk satırın miktarı `artis` kadar fazla, hazırlama notu `not` */
  const degisiklik = async (productId: number, artis: number, not: string | null = "öneri notu") => {
    const r = (await snapshot(productId, o.db))!;
    return {
      productId,
      note: not,
      items: r.items.map((i, k) => ({ ingredientId: i.ingredientId, qty: k === 0 ? i.qty + artis : i.qty, qtyExpr: k === 0 ? null : i.qtyExpr, note: i.note })),
    };
  };
  const oner = async (kim: number, productId: number, artis: number, not?: string | null) => {
    await girisYap(o, kim, "tuzla");
    return actions.proposeRecipeChanges({ message: `+${artis}`, changes: [await degisiklik(productId, artis, not)] });
  };
  const istekler = async (productId: number) =>
    o.db
      .select({ id: s.recipeChangeRequests.id, status: s.recipeChangeRequests.status, version: s.recipeChangeRequests.version, requestedBy: s.recipeChangeRequests.requestedBy, message: s.recipeChangeRequests.message })
      .from(s.recipeChangeRequests)
      .where(eq(s.recipeChangeRequests.productId, productId))
      .orderBy(asc(s.recipeChangeRequests.id));
  /** Eylemin yönlendirmesi (rolü yetmeyen): para-altin-db'nin redirect'i NEXT_REDIRECT fırlatır */
  const yonlendirir = async (fn: () => Promise<unknown>) =>
    assert.rejects(fn(), (e: unknown) => (e as Error).message === "NEXT_REDIRECT");

  test("öneri: personel önerir; kendi bekleyen önerisi güncellenip sürüm artar; başkasınınki ve karara bağlanmış olan güncellenmez", async () => {
    const [urun] = urunler;
    const { tuzlaStaff, marinaStaff, admin } = o.users;
    const r1 = await oner(tuzlaStaff, urun, 10);
    assert.deepEqual(r1, { ok: true, data: { submitted: 1, unchanged: 0 } });
    // Bugünkü reçeteyle aynı öneri atlanır
    assert.deepEqual(await oner(tuzlaStaff, urun, 0, (await snapshot(urun, o.db))!.note), { ok: true, data: { submitted: 0, unchanged: 1 } });
    const [ilk] = await istekler(urun);
    assert.deepEqual({ ...ilk, id: 0 }, { id: 0, status: "pending", version: 1, requestedBy: tuzlaStaff, message: "+10" });
    // Aynı kişi yeniden önerince aynı satır, yeni sürüm
    assert.ok((await oner(tuzlaStaff, urun, 20)).ok);
    assert.deepEqual(await istekler(urun), [{ id: ilk.id, status: "pending", version: 2, requestedBy: tuzlaStaff, message: "+20" }]);
    // Başka personelin önerisi ayrı satır
    assert.ok((await oner(marinaStaff, urun, 30)).ok);
    const sonra = await istekler(urun);
    assert.deepEqual(
      sonra.map((r) => [r.requestedBy, r.status, r.version, r.message]),
      [
        [tuzlaStaff, "pending", 2, "+20"],
        [marinaStaff, "pending", 1, "+30"],
      ],
    );
    // Karara bağlanmış öneri güncellenmez: Tuzla personelinin reddedilen önerisi kalır, yenisi açılır (önce reddedilen
    // satır, sonra bekleyen; aramada ilk bulunan reddedilen olmasın diye)
    await girisYap(o, admin, "tuzla");
    assert.ok((await actions.reviewRecipeChange({ id: ilk.id, seenVersion: 2, decision: "reject", note: null })).ok);
    assert.ok((await oner(tuzlaStaff, urun, 40)).ok);
    const ucuncu = (await istekler(urun)).filter((r) => r.requestedBy === tuzlaStaff);
    assert.deepEqual(
      ucuncu.map((r) => [r.status, r.version, r.message]),
      [
        ["rejected", 2, "+20"],
        ["pending", 1, "+40"],
      ],
    );
    // Bekleyen öneri varken yeniden: reddedilen değil bekleyen güncellenir
    assert.ok((await oner(tuzlaStaff, urun, 50)).ok);
    assert.deepEqual(
      (await istekler(urun)).filter((r) => r.requestedBy === tuzlaStaff).map((r) => [r.status, r.version, r.message]),
      [
        ["rejected", 2, "+20"],
        ["pending", 2, "+50"],
      ],
    );
    // Reçete öneriden beri değişmediyse yönetici doğrudan onaylar (çakışma yok): reçete önerilen hâli
    const [bekleyen] = (await istekler(urun)).filter((r) => r.status === "pending" && r.requestedBy === tuzlaStaff);
    const [oneri] = await o.db.select({ after: s.recipeChangeRequests.after }).from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, bekleyen.id));
    await girisYap(o, admin, "tuzla");
    assert.deepEqual(await actions.reviewRecipeChange({ id: bekleyen.id, seenVersion: 2, decision: "approve", note: null }), { ok: true, data: { conflict: false } });
    assert.deepEqual(await snapshot(urun, o.db), oneri.after);
  });

  test("öneri: karar öneriyle aynı anda verilirse karara bağlanan öneri güncellenmez, yenisi açılır", async () => {
    const urun = urunler[1];
    const { tuzlaStaff } = o.users;
    assert.ok((await oner(tuzlaStaff, urun, 10)).ok);
    const [bekleyen] = await istekler(urun);
    // Yöneticinin kararı ayrı bir bağlantıda: satırı kilitleyip onaylı yazar, henüz bitirmez
    const baglanti = await o.db.$client.reserve();
    try {
      await baglanti.unsafe("begin");
      await baglanti.unsafe(`select id from recipe_change_requests where id = ${bekleyen.id} for update`);
      await baglanti.unsafe(`update recipe_change_requests set status = 'approved' where id = ${bekleyen.id}`);
      // Personelin önerisi bekleyeni görür (karar henüz yazılmadı), güncellemesi kilitte bekler
      await girisYap(o, tuzlaStaff, "tuzla");
      const oneri = actions.proposeRecipeChanges({ message: "+20", changes: [await degisiklik(urun, 20)] });
      for (let i = 0; i < 50; i++) {
        const [{ n }] = await o.db.$client.unsafe<{ n: number }[]>(
          "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        if (n > 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await baglanti.unsafe("commit");
      assert.ok((await oneri).ok);
    } finally {
      baglanti.release();
    }
    assert.deepEqual(
      (await istekler(urun)).map((r) => [r.status, r.version, r.message]),
      [
        ["approved", 1, "+10"],
        ["pending", 1, "+20"],
      ],
    );
  });

  test("geri çekme: yalnız kendi bekleyen önerisi", async () => {
    const urun = urunler[2];
    const { tuzlaStaff, marinaStaff } = o.users;
    assert.ok((await oner(tuzlaStaff, urun, 10)).ok);
    const [r] = await istekler(urun);
    await girisYap(o, marinaStaff, "tuzla");
    assert.deepEqual(await actions.withdrawRecipeChange(r.id), { ok: false, error: "Öneri bulunamadı ya da artık beklemede değil" });
    await girisYap(o, tuzlaStaff, "tuzla");
    assert.deepEqual(await actions.withdrawRecipeChange(r.id), { ok: true, data: null });
    assert.equal((await istekler(urun))[0].status, "withdrawn");
    assert.deepEqual(await actions.withdrawRecipeChange(r.id), { ok: false, error: "Öneri bulunamadı ya da artık beklemede değil" });
  });

  test("karar: yalnız yönetici; ekranda görülen sürüm; reçete öneriden sonra değiştiyse önce bugünkü hâl; onay yalnız reçeteyi ve notu yazar", async () => {
    const urun = urunler[3];
    const { tuzlaStaff, tuzlaManager, admin } = o.users;
    assert.ok((await oner(tuzlaStaff, urun, 15, "yeni hazırlama notu")).ok);
    assert.ok((await oner(tuzlaStaff, urun, 25, "yeni hazırlama notu")).ok);
    const [r] = await istekler(urun);
    assert.equal(r.version, 2);
    const karar = (ek: Partial<Parameters<typeof actions.reviewRecipeChange>[0]> = {}) =>
      actions.reviewRecipeChange({ id: r.id, seenVersion: 2, decision: "approve", note: null, ...ek });
    // Personel ve müdür karar veremez
    for (const kim of [tuzlaStaff, tuzlaManager]) {
      await girisYap(o, kim, "tuzla");
      await yonlendirir(() => karar());
    }
    assert.equal((await istekler(urun))[0].status, "pending");

    await girisYap(o, admin, "tuzla");
    // Eski sürüm (personel arada güncelledi)
    assert.deepEqual(await karar({ seenVersion: 1 }), { ok: false, error: "Öneri siz bakarken değişti; yeniden bakın" });
    // Reçete öneriden sonra elle değişti: önce bugünkü hâl döner, reçete ve öneri değişmez
    const [ikinciSatir] = await o.db.select({ id: s.recipeItems.id, qty: s.recipeItems.qty }).from(s.recipeItems).where(eq(s.recipeItems.productId, urun)).orderBy(asc(s.recipeItems.sortOrder)).offset(1).limit(1);
    await o.db.update(s.recipeItems).set({ qty: ikinciSatir.qty + 3 }).where(eq(s.recipeItems.id, ikinciSatir.id));
    const bugunku = (await snapshot(urun, o.db))!;
    assert.deepEqual(await karar(), { ok: true, data: { conflict: true, current: bugunku } });
    assert.deepEqual(await snapshot(urun, o.db), bugunku);
    assert.equal((await istekler(urun))[0].status, "pending");

    // Yönetici farkı görüp yine de uygular: reçete önerilen hâli, not önerininki; ürünün öteki alanları aynı
    const urunOnce = (await o.db.select().from(s.products).where(eq(s.products.id, urun)))[0];
    const [oneri] = await o.db.select({ after: s.recipeChangeRequests.after }).from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, r.id));
    assert.deepEqual(await karar({ force: true }), { ok: true, data: { conflict: false } });
    const sonra = (await snapshot(urun, o.db)) as RecipeSnapshot;
    assert.deepEqual(sonra, oneri.after);
    assert.equal(sonra.note, "yeni hazırlama notu");
    const urunSonra = (await o.db.select().from(s.products).where(eq(s.products.id, urun)))[0];
    assert.deepEqual({ ...urunSonra, note: null, updatedAt: null }, { ...urunOnce, note: null, updatedAt: null }, "fiyat, ad, fire ve öteki alanlar aynı");
    const [karara] = await o.db.select().from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, r.id));
    assert.deepEqual([karara.status, karara.reviewedBy], ["approved", admin]);
  });

  test("siteye bağlı ürünün malzemesi değişince kaydeden de onaylayan da alerjen bilgisine bakması için uyarılır; miktar değişince uyarı yok", async () => {
    const urun = urunler[urunler.length - 1];
    const { tuzlaStaff, admin } = o.users;
    const [once] = await o.db.select().from(s.products).where(eq(s.products.id, urun));
    const ilk = (await snapshot(urun, o.db))!;
    const { saveRecipe } = await import("../src/server/actions/products");
    const kaydet = async (items: typeof ilk.items) => {
      await girisYap(o, admin, "tuzla");
      const [p] = await o.db.select().from(s.products).where(eq(s.products.id, urun));
      const r = await saveRecipe({ productId: urun, name: p.name, size: p.size, categoryId: p.categoryId, price: p.price, fireOverride: p.fireOverride, note: p.note, active: p.active, showOnMenu: p.showOnMenu, seenPrice: p.price, seenActive: p.active, seenShowOnMenu: p.showOnMenu, items: items.map(({ ingredientId, qty, qtyExpr, note }) => ({ ingredientId, qty, qtyExpr, note })) });
      assert.ok(r.ok, JSON.stringify(r));
      return r.data.alerjenBak;
    };
    const eksik = ilk.items.slice(1);
    assert.ok(eksik.length > 0, "en az iki malzemeli ürün");
    assert.equal(await kaydet(eksik), false, "siteye bağlı olmayan üründe söylenmez");
    await o.db.update(s.products).set({ siteMenuId: "mnu-alerjen", siteMenuSlot: "M" }).where(eq(s.products.id, urun));
    try {
      assert.equal(await kaydet(eksik.map((i, n) => (n ? i : { ...i, qty: i.qty + 1, qtyExpr: null }))), false, "yalnız miktar");
      assert.equal(await kaydet(ilk.items), true, "malzeme girdi");
      // Personelin önerisi malzeme çıkarıyor; onaylayan görür
      await girisYap(o, tuzlaStaff, "tuzla");
      const oneri = await actions.proposeRecipeChanges({ message: "çıkar", changes: [{ ...(await degisiklik(urun, 0)), items: (await degisiklik(urun, 0)).items.slice(1) }] });
      assert.ok(oneri.ok, JSON.stringify(oneri));
      const [bekleyen] = (await istekler(urun)).filter((r) => r.status === "pending");
      await girisYap(o, admin, "tuzla");
      assert.deepEqual(await actions.reviewRecipeChange({ id: bekleyen.id, seenVersion: 1, decision: "approve", note: null }), { ok: true, data: { conflict: false, alerjenBak: true } });
    } finally {
      await o.db.update(s.products).set({ siteMenuId: once.siteMenuId, siteMenuSlot: once.siteMenuSlot }).where(eq(s.products.id, urun));
    }
  });
});
