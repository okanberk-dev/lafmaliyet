// Mağaza stok belgesi (KP-46a; docs/MAGAZA-STOK.md), gerçek Postgres'te, veri katmanının kendisiyle
// (src/server/perakende/stok-belgesi.ts):
// - kapı: "Tümü", kafe şubesi (Tuzla), stoğu kapalı mağaza ve kapalı şube reddedilir; şubesiz personel ve muhasebeci
//   reddedilir; müdür ve personel başka şubenin belgesini kimliğiyle de alamaz ("Belge bulunamadı");
// - şubede tek açık sayım (eşzamanlı iki açmada tek başarı); mal kabul ve çıkış sayımla birlikte açılır;
// - okutma: iki kez gelen olay bir kez yazılır; bilinmeyen barkod ürünsüz yazılır; arşivdeki ürün sayılır; metre ve kilo
//   reddedilir (gönderimin kalanı yazılır); başka şubenin ürünü eşlenmez; elle düzeltme geri al + yeni olay;
// - kör sayım: sayanın yanıtında beklenen, fark, hareket ve sayılmayan satır yok; yetkilide var;
// - geç okutma: bitirilmiş sayıma gelen olay atılmaz, "geç gelen" yazılır, sürüm artar, belge yeniden kasaya gider;
// - onay: sayılmayanlar kararı zorunlu; personel onaylayamaz; onaydan sonra okutma reddedilir ve işlem geçmişine düşer;
// - iptal ve geri çekme kuralları; kasanın geç "uygulandı"sı geri çekmeden sonra kabul edilir;
// - yarış: iki onay, onay ile okutma, iki belgenin sürümü (şubenin işareti her değişiklikte farklı ve artan);
// - mal kabul ve çıkış: bilinmeyen barkod ve arşivdeki ürün tamamlamayı durdurur; çıkışı yetkili tamamlar;
// - şube: belgesi olan şubenin ülkesi, para birimi ve iş türü değişmez, şube silinmez (katalogsuz belge de kilitler);
// - işlem geçmişi: açma, bitirme, onay, iptal, geri çekme, geç okutma, kapalı belgeye okutma.
// Kafenin çıktısının (Tuzla, Marina, Tümü) belgeler yazılıyken aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// STOK_BELGESI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-belgesi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { BELGE_KAPALI } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { kayitKullaniliyor } from "./helpers/kayit-kullaniliyor";

const SERVER_URL = process.env.STOK_BELGESI_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_belgesi_${process.pid}`;
const ASIL = "asil@ornek.com";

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

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;

describe("mağaza stok belgesi, veritabanında", { skip: !SERVER_URL && "STOK_BELGESI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let jar = new Jar();
  const kisi = {} as Record<"ana" | "nairobiMuduru" | "nairobiPersoneli" | "mombasaMuduru" | "subesizPersonel" | "tuzlaMuduru" | "muhasebeci", Kisi>;
  const urun = { bej: 0, gri: 0, kumas: 0, arsiv: 0, tava: 0, mombasa: 0 };
  let sayim = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-belgesi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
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
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      // Stoğu kapalı mağaza
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
      // Yalnız stok belgesi olacak (kataloğu boş) mağazalar: şube kilidi
      { id: "eldoret", name: "Eldoret", sortOrder: 7, ...MAGAZA },
      { id: "nakuru", name: "Nakuru", sortOrder: 8, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: "admin" | "manager" | "staff" | "accountant", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    kisi.ana = { id: await u("Asıl", ASIL, "admin", null), name: "Asıl", role: "admin", branchId: null };
    kisi.nairobiMuduru = { id: await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi"), name: "Wanjiru", role: "manager", branchId: "nairobi" };
    kisi.nairobiPersoneli = { id: await u("Otieno", "otieno@ornek.com", "staff", "nairobi"), name: "Otieno", role: "staff", branchId: "nairobi" };
    kisi.mombasaMuduru = { id: await u("Achieng", "achieng@ornek.com", "manager", "mombasa"), name: "Achieng", role: "manager", branchId: "mombasa" };
    kisi.subesizPersonel = { id: await u("Şubesiz", "subesiz@ornek.com", "staff", null), name: "Şubesiz", role: "staff", branchId: null };
    kisi.tuzlaMuduru = { id: await u("Tuzla Müdür", "tzmudur@ornek.com", "manager", "tuzla"), name: "Tuzla Müdür", role: "manager", branchId: "tuzla" };
    kisi.muhasebeci = { id: await u("Muhasebe", "muhasebe@ornek.com", "accountant", null), name: "Muhasebe", role: "accountant", branchId: null };
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.bej = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: "8680000000013", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.gri = await yeni("nairobi", { ad: "Duvet Cover Grey", barkod: "8680000000020", kategoriYolu: "Bedroom > Bed Linen", fiyat: 1_990_00 });
    urun.kumas = await yeni("nairobi", { ad: "Curtain Fabric", barkod: "8680000000037", kategoriYolu: "Living > Fabric", satisBirimi: "metre", fiyat: 450_00 });
    urun.arsiv = await yeni("nairobi", { ad: "Old Cushion", barkod: "8680000000044", kategoriYolu: "Living > Cushions", fiyat: 300_00 });
    urun.tava = await yeni("nairobi", { ad: "Frying Pan", barkod: "8680000000051", kategoriYolu: "Kitchen", fiyat: 1_200_00 });
    await k.urunArsivle(kisi.ana, "nairobi", urun.arsiv, true);
    // Mombasa'da aynı barkodlu başka ürün: Nairobi'nin okutması onunla eşlenmez
    urun.mombasa = await yeni("mombasa", { ad: "Duvet Cover Beige", barkod: "8680000000013", fiyat: 1_990_00 });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const gecmis = (action: string) => db.select().from(s.activityLog).where(eq(s.activityLog.action, action)).orderBy(desc(s.activityLog.id));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const isaret = async (sube: string) => (await db.select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, sube))).reduce((m, x) => Math.max(m, x.surum), 0);
  const simdi = () => new Date().toISOString();
  const olay = (x: { barkod?: string | null; urunId?: number | null; adet?: number; geriAlinan?: string; id?: string }) => ({ id: x.id ?? randomUUID(), zaman: simdi(), adet: x.adet ?? 1, ...("barkod" in x ? { barkod: x.barkod } : {}), ...(x.urunId ? { urunId: x.urunId } : {}), ...(x.geriAlinan ? { geriAlinan: x.geriAlinan } : {}) });
  const gonder = (kim: Kisi, belgeId: number, olaylar: ReturnType<typeof olay>[], cihaz = "telefon-otieno-1") => b.okutmalariYaz(kim, belgeId, { cihaz, cihazAdi: "Zebra 1", gonderim: simdi(), olaylar }, db);

  test("kapı: Tümü, kafe, stoğu kapalı mağaza, kapalı şube, şubesiz personel, muhasebeci, başka şube", async () => {
    const sayimGirdisi = { tur: "sayim" as const, kapsam: "tam" as const };
    await red(b.belgeAc(kisi.ana, ALL_BRANCHES, sayimGirdisi, db), b.STOK_TUMU);
    await red(b.belgeAc(kisi.ana, "", sayimGirdisi, db), b.STOK_TUMU);
    await red(b.belgeAc(kisi.ana, "tuzla", sayimGirdisi, db), b.STOK_PERAKENDE_DEGIL);
    await red(b.belgeAc(kisi.tuzlaMuduru, "tuzla", sayimGirdisi, db), b.STOK_PERAKENDE_DEGIL);
    await red(b.belgeAc(kisi.ana, "kisumu", sayimGirdisi, db), b.STOK_KAPALI);
    await red(b.belgeAc(kisi.ana, "yok-boyle", sayimGirdisi, db), "Şube bulunamadı");
    await red(b.belgeAc(kisi.subesizPersonel, "nairobi", sayimGirdisi, db), b.STOK_SUBESIZ);
    await red(b.belgeAc(kisi.muhasebeci, "nairobi", sayimGirdisi, db), b.STOK_YETKI_YOK);
    await red(b.belgeAc(kisi.mombasaMuduru, "nairobi", sayimGirdisi, db), b.STOK_BASKA_SUBE);
    await red(b.belgeleriListele(kisi.nairobiPersoneli, "mombasa", {}, db), b.STOK_BASKA_SUBE);
    await red(b.belgeleriListele(kisi.ana, ALL_BRANCHES, {}, db), b.STOK_TUMU);
    await red(b.belgeAc(kisi.ana, "nairobi", { tur: "sayim", kapsam: "tam", beklenen: 1 } as never, db), "Tanınmayan alan: beklenen");
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "nakuru"));
    await red(b.belgeAc(kisi.ana, "nakuru", sayimGirdisi, db), b.STOK_SUBE_KAPALI);
    await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "nakuru"));
    assert.equal((await db.select().from(s.magazaStokBelgeleri)).length, 0, "hiçbir red belge yazmadı");
  });

  test("şubede tek açık sayım; mal kabul ve çıkış sayımla birlikte açılır; işlem geçmişi şubenin", async () => {
    // Açılış sayımını yalnız yönetici ve müdür açar (KP-48a): personelin isteği belge yazmaz
    await red(b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam", acilis: true }, db), b.ACILIS_YETKI_YOK);
    const a = await b.belgeAc(kisi.nairobiMuduru, "nairobi", { tur: "sayim", kapsam: "tam", acilis: true }, db);
    sayim = a.id;
    assert.deepEqual([a.subeId, a.tur, a.durum, a.surum], ["nairobi", "sayim", "sayiliyor", 1]);
    await red(b.belgeAc(kisi.nairobiMuduru, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Kitchen"] }, db), b.ACIK_SAYIM_VAR);
    // Başka mağazanın sayımı ayrı: Mombasa'nın sürümü kendi dizisinden
    const m = await b.belgeAc(kisi.mombasaMuduru, "mombasa", { tur: "sayim", kapsam: "tam" }, db);
    assert.equal(m.surum, 1);
    const [g] = await gecmis("Sayım açıldı");
    assert.equal(g.branchId, "mombasa");
    const [g2] = (await gecmis("Sayım açıldı")).filter((x) => x.branchId === "nairobi");
    assert.equal(g2.detail, `Sayım #${sayim}: tam sayım, açılış sayımı`);
    assert.equal(g2.userName, "Wanjiru");
  });

  test("eşzamanlı iki sayım açma: biri açılır, öbürü aynı doğal cümle", async () => {
    const sonuclar = await Promise.allSettled([
      b.belgeAc(kisi.ana, "eldoret", { tur: "sayim", kapsam: "tam" }, db),
      b.belgeAc(kisi.ana, "eldoret", { tur: "sayim", kapsam: "tam" }, db),
      b.belgeAc(kisi.ana, "eldoret", { tur: "sayim", kapsam: "tam" }, db),
    ]);
    assert.equal(sonuclar.filter((x) => x.status === "fulfilled").length, 1);
    for (const x of sonuclar.filter((x) => x.status === "rejected")) assert.equal((x as PromiseRejectedResult).reason.message, b.ACIK_SAYIM_VAR);
  });

  test("okutma: iki kez gelen olay bir kez; bilinmeyen barkod ürünsüz; arşivdeki ürün sayılır; metre reddedilir; başka şubenin ürünü eşlenmez", async () => {
    const tekrar = olay({ barkod: "8680000000013" });
    const r = await gonder(kisi.nairobiPersoneli, sayim, [
      tekrar,
      olay({ barkod: " 8680000000013 " }),
      olay({ barkod: "8680000000020", adet: 2 }),
      olay({ barkod: "9999999999999" }),
      olay({ barkod: "8680000000037" }),
      olay({ barkod: "8680000000044" }),
      olay({ urunId: urun.mombasa }),
      olay({ urunId: urun.tava, barkod: null }),
    ]);
    assert.equal(r.yazilan, 6);
    assert.equal(r.yinelenen, 0);
    assert.equal(r.gec, 0);
    assert.deepEqual(
      r.reddedilen.map((x) => [x.neden, x.metin]),
      [
        ["adetle_sayilmiyor", "Bu ürün adetle sayılmıyor (metre ya da kilo): belgeye okutulmaz"],
        ["urun_yok", "Seçilen ürün bu mağazanın kataloğunda yok"],
      ],
    );
    // Aynı gönderim yeniden (yanıtı yolda kalan istek): yeni satır yok
    const r2 = await gonder(kisi.nairobiPersoneli, sayim, [tekrar]);
    assert.deepEqual([r2.yazilan, r2.yinelenen], [0, 1]);
    const olaylar = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, sayim));
    assert.equal(olaylar.length, 6);
    const bilinmeyen = olaylar.find((o) => o.barkod === "9999999999999")!;
    assert.equal(bilinmeyen.urunId, null);
    assert.ok(olaylar.every((o) => o.urunId !== urun.mombasa), "Mombasa'nın ürünü eşlenmedi");
    assert.equal(olaylar.find((o) => o.barkod === "8680000000044")!.urunId, urun.arsiv);
    assert.ok(olaylar.every((o) => o.kisiId === kisi.nairobiPersoneli.id && o.kisiAdi === "Otieno" && o.cihaz === "telefon-otieno-1" && !o.gec));
    const d = await b.belgeGetir(kisi.nairobiPersoneli, sayim, db);
    assert.deepEqual(
      d.satirlar.map((x) => [x.urunId, x.sayilan]),
      [
        [urun.bej, 2],
        [urun.gri, 2],
        [urun.arsiv, 1],
        [urun.tava, 1],
      ].sort((x, y) => x[0] - y[0]),
    );
    assert.deepEqual(d.bilinmeyenler, [{ barkod: "9999999999999", adet: 1, okutma: 1 }]);
    assert.deepEqual(
      d.cihazlar.map((c) => [c.cihaz, c.ad, c.kisi, c.okutma]),
      [["telefon-otieno-1", "Zebra 1", "Otieno", 6]],
    );
  });

  test("elle düzeltme: geri al + yeni olay; t* geri alınmamış en eski olay; geri alma bir kez", async () => {
    const [gri] = await db
      .select()
      .from(s.magazaStokOkutmalari)
      .where(and(eq(s.magazaStokOkutmalari.belgeId, sayim), eq(s.magazaStokOkutmalari.urunId, urun.gri)));
    const geriAlmaId = randomUUID();
    const r = await b.adetDuzelt(kisi.nairobiPersoneli, sayim, { olayId: gri.id, yeniAdet: 5, geriAlmaId, yeniOlayId: randomUUID(), cihaz: "telefon-otieno-1", zaman: simdi(), gonderim: simdi() }, db);
    assert.equal(r.yazilan, 2);
    const d = await b.belgeGetir(kisi.nairobiPersoneli, sayim, db);
    const satir = d.satirlar.find((x) => x.urunId === urun.gri)!;
    assert.equal(satir.sayilan, 5);
    assert.ok(new Date(satir.ilkOkutma!) > gri.zaman, "t* geri alınan olay değil, yeni olay");
    await red(b.adetDuzelt(kisi.nairobiPersoneli, sayim, { olayId: gri.id, yeniAdet: 1, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-otieno-1", zaman: simdi(), gonderim: simdi() }, db), "Bu okutma zaten geri alındı");
    await red(b.adetDuzelt(kisi.nairobiPersoneli, sayim, { olayId: geriAlmaId, yeniAdet: 1, geriAlmaId: randomUUID(), yeniOlayId: randomUUID(), cihaz: "telefon-otieno-1", zaman: simdi(), gonderim: simdi() }, db), "Geri alma geri alınmaz: ürünü yeniden okutun");
    // Toplu gönderimde tutmayan geri alma olay başına reddedilir
    const [bej] = await db
      .select()
      .from(s.magazaStokOkutmalari)
      .where(and(eq(s.magazaStokOkutmalari.belgeId, sayim), eq(s.magazaStokOkutmalari.urunId, urun.bej)))
      .limit(1);
    const t = await gonder(kisi.nairobiPersoneli, sayim, [olay({ adet: -3, geriAlinan: bej.id, barkod: "x" }), olay({ adet: -1, geriAlinan: randomUUID(), barkod: "x" })]);
    assert.deepEqual(
      t.reddedilen.map((x) => x.neden),
      ["geri_alinan_tutmuyor", "geri_alinan_yok"],
    );
    assert.equal(t.yazilan, 0);
  });

  test("kör sayım: sayanın yanıtında beklenen ve fark anahtarı hiç yok; yetkilide var", async () => {
    const p = await b.belgeGetir(kisi.nairobiPersoneli, sayim, db);
    for (const x of p.satirlar) for (const a of ["beklenen", "fark", "hareketGordu", "sayilmadi"]) assert.equal(a in x, false, a);
    const m = await b.belgeGetir(kisi.nairobiMuduru, sayim, db);
    for (const x of m.satirlar) for (const a of ["beklenen", "fark", "hareketGordu", "sayilmadi"]) assert.equal(a in x, true, a);
    assert.equal(b.beklenenGorur("staff"), false);
    assert.equal(b.beklenenGorur("manager"), true);
    // Başka şubenin müdürü belgeyi kimliğiyle de alamaz; yoktan ayırt edilmez
    await red(b.belgeGetir(kisi.mombasaMuduru, sayim, db), b.BELGE_YOK);
    await red(b.belgeGetir(kisi.mombasaMuduru, 2_000_000, db), b.BELGE_YOK);
    await red(b.belgeGetir(kisi.mombasaMuduru, 1.5 as never, db), b.BELGE_YOK);
    await red(gonder(kisi.mombasaMuduru, sayim, [olay({ barkod: "8680000000013" })]), b.BELGE_YOK);
    await red(b.sayimiBitir(kisi.mombasaMuduru, sayim, db), b.BELGE_YOK);
    await red(b.belgeGetir(kisi.subesizPersonel, sayim, db), b.STOK_SUBESIZ);
  });

  test("bitir: satırlar kurulur, sürüm artar, belge kasaya gider; işlem geçmişi", async () => {
    const once = await isaret("nairobi");
    const r = await b.sayimiBitir(kisi.nairobiPersoneli, sayim, db);
    assert.equal(r.durum, "kasada");
    assert.ok(r.surum > once);
    assert.equal(await isaret("nairobi"), r.surum);
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sayim)).orderBy(asc(s.magazaStokBelgeSatirlari.urunId));
    assert.deepEqual(
      satirlar.map((x) => [x.urunId, x.sayilan, x.beklenen]),
      [
        [urun.bej, 2, null],
        [urun.gri, 5, null],
        [urun.arsiv, 1, null],
        [urun.tava, 1, null],
      ].sort((x, y) => (x[0] as number) - (y[0] as number)),
    );
    const [g] = await gecmis("Stok sayımı bitirildi");
    assert.equal(g.branchId, "nairobi");
    assert.match(g.detail!, new RegExp(`^Sayım #${sayim}: 4 ürün, \\d+ okutma, 1 bilinmeyen barkod; fark kasada hesaplanacak$`));
    await red(b.sayimiBitir(kisi.nairobiPersoneli, sayim, db), "Sayım zaten bitirildi: fark kasada hesaplanıyor");
    await red(b.sayimiOnayla(kisi.nairobiMuduru, sayim, { sayilmayanlar: "degistirme" }, db), "Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın");
  });

  test("kasanın sonucu: incelemede, sürüm aynı; sayanın yanıtında sayılmayan satır yok, yetkilide fark var", async () => {
    const bel = await belgeOku(sayim);
    const r = await b.kasaSonucuYaz(
      "nairobi",
      { belge: sayim, surum: bel.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [[urun.bej, 3, -1, 0], [urun.gri, 5, 0, 1], [urun.arsiv, 0, 1, 0], [urun.tava, 1, 0, 0]], sayilmayanlar: [[urun.kumas, 12]], kasadaYok: [], disarida: 0 },
      db,
    );
    assert.deepEqual(r, { tekrar: false });
    const sonra = await belgeOku(sayim);
    assert.deepEqual([sonra.durum, sonra.surum, sonra.kasaKimligi], ["incelemede", bel.surum, "KASA-0001-nairobi"]);
    // Aynı sonuç ikinci kez: tekrar
    assert.deepEqual(await b.kasaSonucuYaz("nairobi", { belge: sayim, surum: bel.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db), { tekrar: true });
    // Başka kasa ve eski sürüm
    await assert.rejects(b.kasaDurumuYaz("nairobi", { belge: sayim, surum: bel.surum, kasa: "KASA-0002-nairobi", neden: "urun_yok" }, db), (e: Error & { kod?: string }) => e.kod === "baska_kasa");
    await assert.rejects(b.kasaDurumuYaz("nairobi", { belge: sayim, surum: bel.surum - 1, kasa: "KASA-0001-nairobi", neden: "urun_yok" }, db), (e: Error & { kod?: string }) => e.kod === "belge_degisti");
    await assert.rejects(b.kasaDurumuYaz("tuzla", { belge: sayim, surum: bel.surum, kasa: "KASA-0001-nairobi", neden: "urun_yok" }, db), (e: Error & { kod?: string }) => e.kod === "perakende_degil");
    await assert.rejects(b.kasaDurumuYaz("mombasa", { belge: sayim, surum: bel.surum, kasa: "KASA-0001-nairobi", neden: "urun_yok" }, db), (e: Error & { kod?: string }) => e.kod === "belge_yok");
    const p = await b.belgeGetir(kisi.nairobiPersoneli, sayim, db);
    assert.ok(!p.satirlar.some((x) => x.urunId === urun.kumas), "sayılmayan ürün sayana görünmez");
    assert.equal(JSON.stringify(p).includes('"beklenen"'), false);
    assert.equal(JSON.stringify(p).includes('"fark"'), false);
    const m = await b.belgeGetir(kisi.nairobiMuduru, sayim, db);
    assert.deepEqual(
      m.satirlar.filter((x) => x.urunId === urun.bej || x.urunId === urun.kumas).map((x) => [x.urunId, x.beklenen, x.fark, x.sayilmadi]),
      [
        [urun.bej, 3, -1, false],
        [urun.kumas, 12, -12, true],
      ].sort((x, y) => (x[0] as number) - (y[0] as number)),
    );
  });

  test("geç okutma: bitirilmiş sayıma gelen olay atılmaz; geç gelen yazılır, sürüm artar, belge yeniden kasaya gider", async () => {
    const once = await belgeOku(sayim);
    const r = await gonder(kisi.nairobiPersoneli, sayim, [olay({ barkod: "8680000000013" })], "telefon-geride-kalan");
    assert.deepEqual([r.yazilan, r.gec], [1, 1]);
    const sonra = await belgeOku(sayim);
    assert.equal(sonra.durum, "kasada");
    assert.ok(sonra.surum > once.surum);
    assert.equal(sonra.sonucAt, null);
    const [gec] = await db.select().from(s.magazaStokOkutmalari).where(and(eq(s.magazaStokOkutmalari.belgeId, sayim), eq(s.magazaStokOkutmalari.gec, true)));
    assert.equal(gec.cihaz, "telefon-geride-kalan");
    // Satırlar yeniden kuruldu: kasanın farkı ve sayılmayanlar silindi, geç olay sayıldı
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sayim));
    assert.equal(satirlar.find((x) => x.urunId === urun.bej)!.sayilan, 3);
    assert.ok(satirlar.every((x) => x.beklenen === null && !x.sayilmadi));
    const [g] = await gecmis("Stok sayımına geç okutma geldi");
    assert.equal(g.branchId, "nairobi");
    assert.match(g.detail!, /1 okutma bitişten sonra geldi \(cihaz Zebra 1\); sayım yeniden kasaya gitti/);
    // Eski sürüme sonuç: belge değişti
    await assert.rejects(b.kasaSonucuYaz("nairobi", { belge: sayim, surum: once.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db), (e: Error & { kod?: string }) => e.kod === "belge_degisti");
    await b.kasaSonucuYaz("nairobi", { belge: sayim, surum: sonra.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [[urun.bej, 3, 0, 0]], sayilmayanlar: [[urun.kumas, 12]], kasadaYok: [], disarida: 0 }, db);
    assert.equal((await belgeOku(sayim)).durum, "incelemede");
  });

  test("onay: sayılmayanlar kararı zorunlu, varsayılan yok; personel onaylayamaz; onay sürümü artırır", async () => {
    await red(b.sayimiOnayla(kisi.nairobiMuduru, sayim, {}, db), "Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla");
    await red(b.sayimiOnayla(kisi.nairobiMuduru, sayim, { sayilmayanlar: "" }, db), "Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla");
    await red(b.sayimiOnayla(kisi.nairobiMuduru, sayim, { sayilmayanlar: "sil" }, db), "Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla");
    await red(b.sayimiOnayla(kisi.nairobiPersoneli, sayim, { sayilmayanlar: "degistirme" }, db), b.STOK_ONAY_YOK);
    await red(b.sayimiOnayla(kisi.mombasaMuduru, sayim, { sayilmayanlar: "degistirme" }, db), b.BELGE_YOK);
    assert.equal((await belgeOku(sayim)).sayilmayanlar, null);
    const once = await belgeOku(sayim);
    const r = await b.sayimiOnayla(kisi.nairobiMuduru, sayim, await bakilmisOnay(b, kisi.nairobiMuduru, sayim, "sifirla", db), db);
    assert.equal(r.durum, "onaylandi");
    assert.ok(r.surum > once.surum);
    const sonra = await belgeOku(sayim);
    assert.deepEqual([sonra.sayilmayanlar, sonra.onaylayanId, sonra.onaylayanAdi], ["sifirla", kisi.nairobiMuduru.id, "Wanjiru"]);
    const [g] = await gecmis("Stok sayımı onaylandı");
    assert.equal(g.branchId, "nairobi");
    assert.match(g.detail!, /sayılmayanlar sıfırlanacak \(1 ürün\)/);
  });

  test("onaydan sonra okutma reddedilir ve işlem geçmişine düşer; iptal edilmez, geri çekilir; geç gelen uygulandı kabul edilir", async () => {
    const once = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, sayim));
    await red(gonder(kisi.nairobiPersoneli, sayim, [olay({ barkod: "8680000000013" })], "telefon-cok-gec-kalan"), BELGE_KAPALI);
    assert.equal((await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, sayim))).length, once.length);
    const [g] = await gecmis("Kapalı stok belgesine okutma geldi");
    assert.equal(g.branchId, "nairobi");
    assert.equal(g.detail, `Sayım #${sayim} (onaylandı), cihaz Zebra 1: okutma yazılmadı, barkodları ve adetleri belgenin sayfasında`);
    await red(b.belgeyiIptalEt(kisi.nairobiMuduru, sayim, "Yanlış sayıldı", db), "Sayım onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin");
    await red(b.saymayaDevam(kisi.nairobiMuduru, sayim, db), "Sayım onaylandı: saymaya devam edilemez");
    await red(b.belgeyiGeriCek(kisi.nairobiMuduru, sayim, "a", db), "Nedenini yazın (en az 3 karakter)");
    await red(b.belgeyiGeriCek(kisi.nairobiPersoneli, sayim, "Yanlış sayıldı", db), b.STOK_ONAY_YOK);
    // Onaylı sayım şubeyi tutar: geri çekilmeden yeni sayım açılmaz
    await red(b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" }, db), b.ACIK_SAYIM_VAR);
    const onayli = await belgeOku(sayim);
    const r = await b.belgeyiGeriCek(kisi.nairobiMuduru, sayim, "Kasada karşılığı olmayan ürün var", db);
    assert.equal(r.durum, "geri_cekildi");
    assert.ok(r.surum > onayli.surum);
    const [gc] = await gecmis("Stok belgesi geri çekildi");
    assert.equal(gc.detail, `Sayım #${sayim}: Kasada karşılığı olmayan ürün var; kasada uygulanmadı, stoğa etkisi yok`);
    // Geri çekme kasanın uygulamasından sonra vardı: uygulama geçerli, "geri çekme geç kaldı"
    await b.kasaUygulandiYaz("nairobi", { belge: sayim, surum: onayli.surum, kasa: "KASA-0001-nairobi", egitim: false, an: new Date(), uygulanan: [[urun.bej, 0]], uygulanmayan: [[urun.arsiv, "urun_yok"]] }, db);
    const son = await belgeOku(sayim);
    assert.equal(son.durum, "uygulandi");
    assert.equal(son.surum, r.surum, "uygulandı sürümü değiştirmez");
    assert.equal((await gecmis("Geri çekme geç kaldı"))[0].userName, "AsilPOS");
    assert.equal((await db.select().from(s.magazaStokBelgeSatirlari).where(and(eq(s.magazaStokBelgeSatirlari.belgeId, sayim), eq(s.magazaStokBelgeSatirlari.urunId, urun.arsiv))))[0].uygulanmadi, "urun_yok");
    assert.deepEqual(await b.kasaUygulandiYaz("nairobi", { belge: sayim, surum: onayli.surum, kasa: "KASA-0001-nairobi", egitim: false, an: new Date(), uygulanan: [], uygulanmayan: [] }, db), { tekrar: true });
    await red(b.belgeyiGeriCek(kisi.nairobiMuduru, sayim, "Yine geri çek", db), "Sayım kasada uygulandı: geri çekilmez, düzeltmeyi yeni sayımla ya da stok çıkışıyla yapın");
  });

  test("iptal ve devam: onaydan önce yetkili iptal eder (nedeni zorunlu); devam kasanın farkını siler", async () => {
    const a = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "bolum", kategoriler: ["Bedroom"] }, db);
    await red(b.sayimiBitir(kisi.nairobiPersoneli, a.id, db), "Sayımda okutulmuş ürün yok: önce okutun ya da sayımı iptal edin");
    await gonder(kisi.nairobiPersoneli, a.id, [olay({ barkod: "8680000000013" }), olay({ barkod: "8680000000051" })]);
    const bit = await b.sayimiBitir(kisi.nairobiPersoneli, a.id, db);
    const satirlar = await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, a.id));
    assert.equal(satirlar.find((x) => x.urunId === urun.tava)!.kapsamDisi, true, "Kitchen bölümün dışında");
    assert.equal(satirlar.find((x) => x.urunId === urun.bej)!.kapsamDisi, false);
    // Bölümün ürünleri bitişte donar: arşivdeki ürün girmez
    assert.deepEqual((await belgeOku(a.id)).kapsamUrunler, [urun.bej, urun.gri].sort((x, y) => x - y));
    await red(b.saymayaDevam(kisi.nairobiPersoneli, a.id, db), b.STOK_ONAY_YOK);
    const dv = await b.saymayaDevam(kisi.nairobiMuduru, a.id, db);
    assert.deepEqual([dv.durum, dv.surum > bit.surum], ["sayiliyor", true]);
    assert.equal((await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, a.id))).length, 0);
    await red(b.belgeyiIptalEt(kisi.nairobiPersoneli, a.id, "Vazgeçildi", db), b.STOK_ONAY_YOK);
    await red(b.belgeyiIptalEt(kisi.nairobiMuduru, a.id, "", db), "Nedenini yazın (en az 3 karakter)");
    const ip = await b.belgeyiIptalEt(kisi.nairobiMuduru, a.id, "Vazgeçildi", db);
    assert.deepEqual([ip.durum, ip.surum > dv.surum], ["iptal", true]);
    const [g] = await gecmis("Stok belgesi iptal edildi");
    assert.equal(g.detail, `Sayım #${a.id} (sayılıyor): Vazgeçildi`);
    await red(gonder(kisi.nairobiPersoneli, a.id, [olay({ barkod: "8680000000013" })]), BELGE_KAPALI);
    await red(b.belgeyiGeriCek(kisi.nairobiMuduru, a.id, "Geri çek", db), "Sayım iptal edilmiş");
    await red(b.belgeyiIptalEt(kisi.nairobiMuduru, a.id, "Yine iptal", db), "Sayım iptal edilmiş");
  });

  test("yarış: iki onay aynı anda (biri onaylar, öbürü doğal cümle); onay ile okutma aynı anda (biri öbürünü görür)", async () => {
    const hazir = async () => {
      const a = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
      await gonder(kisi.nairobiPersoneli, a.id, [olay({ barkod: "8680000000013" })]);
      const bit = await b.sayimiBitir(kisi.nairobiPersoneli, a.id, db);
      await b.kasaSonucuYaz("nairobi", { belge: a.id, surum: bit.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [[urun.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
      return a.id;
    };
    const ilk = await hazir();
    const iki = await Promise.allSettled([b.sayimiOnayla(kisi.nairobiMuduru, ilk, { sayilmayanlar: "degistirme" }, db), b.sayimiOnayla(kisi.ana, ilk, { sayilmayanlar: "sifirla" }, db)]);
    assert.equal(iki.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((iki.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message, "Sayım zaten onaylandı");
    assert.equal((await gecmis("Stok sayımı onaylandı")).filter((x) => x.detail!.startsWith(`Sayım #${ilk}:`)).length, 1);
    await b.belgeyiGeriCek(kisi.ana, ilk, "Yarış testi", db);

    const ikinci = await hazir();
    const [onay, okutma] = await Promise.allSettled([b.sayimiOnayla(kisi.nairobiMuduru, ikinci, { sayilmayanlar: "degistirme" }, db), gonder(kisi.nairobiPersoneli, ikinci, [olay({ barkod: "8680000000020" })])]);
    const son = await belgeOku(ikinci);
    const olaylar = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, ikinci));
    if (onay.status === "fulfilled") {
      // Onay önce: okutma reddedildi, belge onaylı kaldı
      assert.equal(okutma.status, "rejected");
      assert.equal((okutma as PromiseRejectedResult).reason.message, BELGE_KAPALI);
      assert.equal(son.durum, "onaylandi");
      assert.equal(olaylar.length, 1);
    } else {
      // Okutma önce: geç gelen yazıldı, belge kasaya döndü, onay farkın yeniden hesaplanmasını bekler
      assert.equal(okutma.status, "fulfilled");
      assert.equal(onay.reason.message, "Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın");
      assert.equal(son.durum, "kasada");
      assert.equal(olaylar.length, 2);
    }
    if (son.durum === "onaylandi") await b.belgeyiGeriCek(kisi.ana, ikinci, "Yarış testi", db);
    else await b.belgeyiIptalEt(kisi.ana, ikinci, "Yarış testi", db);
  });

  test("yarış: şubenin iki belgesi aynı anda değişince sürümler farklı ve şubenin işareti artan", async () => {
    const fisler = await Promise.all([1, 2, 3, 4].map(() => b.belgeAc(kisi.nairobiMuduru, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Acme Textiles" }, db)));
    for (const f of fisler) await gonder(kisi.nairobiMuduru, f.id, [olay({ barkod: "8680000000020", adet: 3 })]);
    const once = await isaret("nairobi");
    const sonuclar = await Promise.all(fisler.map((f) => b.belgeyiTamamla(kisi.nairobiMuduru, f.id, db)));
    const surumler = sonuclar.map((x) => x.surum).sort((x, y) => x - y);
    assert.equal(new Set(surumler).size, 4, "her değişiklik ayrı sürüm");
    assert.ok(surumler[0] > once);
    assert.equal(await isaret("nairobi"), surumler[3]);
    const hepsi = await db.select({ surum: s.magazaStokBelgeleri.surum }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, "nairobi"));
    assert.equal(new Set(hepsi.map((x) => x.surum)).size, hepsi.length, "şubede iki belge aynı sürümde değil");
    for (const f of fisler) await b.belgeyiGeriCek(kisi.nairobiMuduru, f.id, "Yarış testi", db);
  });

  test("mal kabul ve çıkış: bilinmeyen barkod ve arşivdeki ürün tamamlamayı durdurur; çıkışı yetkili tamamlar; kaynak ve neden geçmişte", async () => {
    const mk = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-118", tedarikciAdi: "Istanbul Textile" }, db);
    assert.equal(mk.durum, "taslak");
    await red(b.belgeyiTamamla(kisi.nairobiPersoneli, mk.id, db), "Belgede okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin");
    const bilinmeyen = olay({ barkod: "1111111111111" });
    await gonder(kisi.nairobiPersoneli, mk.id, [olay({ barkod: "8680000000013", adet: 10 }), bilinmeyen]);
    await red(b.belgeyiTamamla(kisi.nairobiPersoneli, mk.id, db), "Belgede bilinmeyen barkodlu okutma var (1): ürünü kataloğa ekleyin ya da barkodunu tanıtın, okutma kendiliğinden eşleşir; yanlış okutulduysa “Barkodu düzelt” ile doğru ürüne geçirin; ürün adetle satılmıyorsa (metre, kilo) geri alın");
    await gonder(kisi.nairobiPersoneli, mk.id, [olay({ barkod: "1111111111111", adet: -1, geriAlinan: bilinmeyen.id })]);
    const arsiv = olay({ barkod: "8680000000044" });
    await gonder(kisi.nairobiPersoneli, mk.id, [arsiv]);
    await red(b.belgeyiTamamla(kisi.nairobiPersoneli, mk.id, db), "Belgede arşivdeki ürün var (Old Cushion): önce ürünü arşivden geri alın ya da okutmayı geri alın");
    await gonder(kisi.nairobiPersoneli, mk.id, [olay({ barkod: "8680000000044", adet: -1, geriAlinan: arsiv.id })]);
    const r = await b.belgeyiTamamla(kisi.nairobiPersoneli, mk.id, db);
    assert.equal(r.durum, "onaylandi");
    assert.deepEqual(
      (await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, mk.id))).map((x) => [x.urunId, x.sayilan]),
      [[urun.bej, 10]],
    );
    const [g] = await gecmis("Mal kabul tamamlandı");
    assert.equal(g.detail, `Mal kabul #${mk.id}: kaynak ithalat C-2026-118; 1 kalem, 10 adet`);
    assert.equal(g.userName, "Otieno");
    await red(gonder(kisi.nairobiPersoneli, mk.id, [olay({ barkod: "8680000000013" })]), BELGE_KAPALI);
    await red(b.belgeyiIptalEt(kisi.nairobiMuduru, mk.id, "Yanlış fatura", db), "Mal kabul onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin");

    const ck = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "cikis", neden: "hasar", not: "Islandı" }, db);
    await gonder(kisi.nairobiPersoneli, ck.id, [olay({ barkod: "8680000000020", adet: 2 })]);
    await red(b.belgeyiTamamla(kisi.nairobiPersoneli, ck.id, db), b.STOK_ONAY_YOK);
    await red(b.sayimiBitir(kisi.nairobiMuduru, ck.id, db), "Stok çıkışı belgesi sayım gibi bitirilmez: Tamamla ile kapanır");
    const c = await b.belgeyiTamamla(kisi.nairobiMuduru, ck.id, db);
    assert.equal(c.durum, "onaylandi");
    assert.equal((await gecmis("Stok çıkışı tamamlandı"))[0].detail, `Stok çıkışı #${ck.id}: neden hasar; 1 kalem, 2 adet`);
    // Liste: türe ve açıklığa göre, beklenen yok
    const liste = await b.belgeleriListele(kisi.nairobiPersoneli, "nairobi", { tur: "cikis" }, db);
    assert.deepEqual(
      liste.belgeler.map((x) => [x.id, x.durum, x.neden, x.netUrun, x.adet, x.bilinmeyen]),
      [[ck.id, "onaylandi", "hasar", 1, 2, 0]],
    );
    assert.equal(JSON.stringify(liste).includes("beklenen"), false);
    const acik = await b.belgeleriListele(kisi.nairobiMuduru, "nairobi", { acik: true }, db);
    assert.ok(acik.belgeler.every((x) => ["sayiliyor", "taslak", "kasada", "incelemede", "onaylandi"].includes(x.durum)));
    await red(b.belgeleriListele(kisi.nairobiMuduru, "nairobi", { tur: "zayi" as never }, db), "Bilinmeyen belge türü");
  });

  test("kasanın yeniden hesabı: onaylı sayım yeni sürümle kasaya döner, onay silinir", async () => {
    // Mombasa'nın açık sayımı (ikinci testte açıldı)
    const [a] = await db
      .select({ id: s.magazaStokBelgeleri.id })
      .from(s.magazaStokBelgeleri)
      .where(and(eq(s.magazaStokBelgeleri.branchId, "mombasa"), eq(s.magazaStokBelgeleri.tur, "sayim"), eq(s.magazaStokBelgeleri.durum, "sayiliyor")));
    await gonder(kisi.mombasaMuduru, a.id, [olay({ barkod: "8680000000013" })], "telefon-achieng-1");
    const bit = await b.sayimiBitir(kisi.mombasaMuduru, a.id, db);
    await b.kasaSonucuYaz("mombasa", { belge: a.id, surum: bit.surum, kasa: "KASA-0009-mombasa", egitim: true, satirlar: [[urun.mombasa, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    const on = await b.sayimiOnayla(kisi.mombasaMuduru, a.id, { sayilmayanlar: "degistirme" }, db);
    assert.match((await gecmis("Stok sayımı onaylandı"))[0].detail!, /; kasa deneme kipinde$/);
    const r = await b.kasaDurumuYaz("mombasa", { belge: a.id, surum: on.surum, kasa: "KASA-0009-mombasa", neden: "egitim_degisti" }, db);
    assert.deepEqual(r, { tekrar: false });
    const son = await belgeOku(a.id);
    assert.deepEqual([son.durum, son.sayilmayanlar, son.onaylayanId, son.surum > on.surum], ["kasada", null, null, true]);
    assert.equal((await gecmis("Kasa onaylı sayımı yeniden hesaplatıyor"))[0].userName, "AsilPOS");
    // Öbür nedenler belgenin durumunu ve sürümünü değiştirmez
    await b.kasaDurumuYaz("mombasa", { belge: a.id, surum: son.surum, kasa: "KASA-0009-mombasa", neden: "onceki_belge", sayi: 2 }, db);
    const bekle = await belgeOku(a.id);
    assert.deepEqual([bekle.durum, bekle.surum, bekle.kasaDurumNeden, bekle.kasaDurumSayi], ["kasada", son.surum, "onceki_belge", 2]);
    assert.deepEqual(await b.kasaDurumuYaz("mombasa", { belge: a.id, surum: son.surum, kasa: "KASA-0009-mombasa", neden: "onceki_belge", sayi: 2 }, db), { tekrar: true });
    await b.belgeyiIptalEt(kisi.mombasaMuduru, a.id, "Test bitti", db);
  });

  test("şube: stok belgesi olan şubenin ülkesi, para birimi ve iş türü değişmez ve şube silinmez; katalogsuz belge de kilitler", async () => {
    // Nakuru: kataloğu boş, yalnız iptal edilmiş mal kabul (okutmasız)
    const f = await b.belgeAc(kisi.ana, "nakuru", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Açılış" }, db);
    await b.belgeyiIptalEt(kisi.ana, f.id, "Yanlışlıkla açıldı", db);
    assert.equal(await b.stokBelgesiVar("nakuru", db), true);
    assert.equal(await b.stokBelgesiVar("kisumu", db), false);
    assert.equal((await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nakuru"))).length, 0);
    const dal = await import("../src/server/auth/dal");
    const branches = await import("../src/server/actions/branches");
    const [ana] = await db.select().from(s.users).where(eq(s.users.id, kisi.ana.id));
    jar = new Jar();
    await dal.startYonetimSession(ana);
    const kilit = { ok: false, error: "Şubede mağaza stok belgesi var: ülke, para birimi ve iş türü değişmez" };
    assert.deepEqual(await branches.updateBranch({ id: "nakuru", isTuru: "kafe" }), kilit);
    assert.deepEqual(await branches.updateBranch({ id: "eldoret", isTuru: "kafe" }), kilit);
    // Kataloğu olan şubede önce kataloğun kilidi (kilit sırası değişmedi)
    assert.deepEqual(await branches.updateBranch({ id: "nairobi", isTuru: "kafe" }), { ok: false, error: "Şubenin perakende kataloğunda ürün var: ülke, para birimi ve iş türü değişmez" });
    assert.equal((await branches.updateBranch({ id: "nakuru", dil: "tr" })).ok, true);
    // Belgesiz ve katalogsuz mağaza (Kisumu) kafeye döner
    assert.equal((await branches.updateBranch({ id: "kisumu", isTuru: "kafe" })).ok, true);
    // Kaydı olan şube hemen silinmez: Silinenler'e taşıma gerekir (docs/SUBE.md › Şube işlemleri › Silme); kayıt sayısı aynı
    assert.deepEqual(await branches.deleteBranch({ id: "nakuru" }), { ok: true, data: { id: "nakuru", silindi: false, tasimaGerekir: true, kayit: 1 } });
    await assert.rejects(db.delete(s.branches).where(eq(s.branches.id, "nakuru")), kayitKullaniliyor);
    // Kafeye dönen şubede belge açılmaz; kapalı mağazanın belgesi okunur, yazılmaz
    await red(b.belgeAc(kisi.ana, "kisumu", { tur: "sayim", kapsam: "tam" }, db), b.STOK_PERAKENDE_DEGIL);
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "nakuru"));
    assert.equal((await b.belgeGetir(kisi.ana, f.id, db)).belge.durum, "iptal");
    await red(b.belgeAc(kisi.ana, "nakuru", { tur: "cikis", neden: "kayip" }, db), b.STOK_SUBE_KAPALI);
    await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "nakuru"));
  });

  test("stok kapatılan mağazada belge yazılmaz ve okunmaz; kasada karşılığı olmayan ürünlü belge şubeyi kilitlemez (geri çekilir)", async () => {
    // Sayılanların hiçbiri kasada yok: mağazanın sonraki sayımında da onaylanmaz (sayılmayanlar kararı ne olursa olsun)
    const a = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await gonder(kisi.nairobiPersoneli, a.id, [olay({ barkod: "8680000000051" })]);
    const bit = await b.sayimiBitir(kisi.nairobiPersoneli, a.id, db);
    await b.kasaSonucuYaz("nairobi", { belge: a.id, surum: bit.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [], sayilmayanlar: [], kasadaYok: [urun.tava], disarida: 0 }, db);
    const m = await b.belgeGetir(kisi.nairobiMuduru, a.id, db);
    assert.equal(m.satirlar.find((x) => x.urunId === urun.tava)!.kasadaYok, true);
    assert.equal((await b.farkListesi(kisi.nairobiMuduru, a.id, "nairobi", {}, db)).ozet.hicbiriKasadaYok, true);
    for (const sayilmayanlar of ["degistirme", "sifirla"] as const) await red(b.sayimiOnayla(kisi.nairobiMuduru, a.id, { sayilmayanlar }, db), magazaHata.tr.belge.onay.hicbiriKasadaYok);
    // Sayıma devam edilir; bir kısmı kasada yoksa yetkili onaylar ya da geri çeker, sayım şubeyi tutmaz
    await b.saymayaDevam(kisi.nairobiMuduru, a.id, db);
    await gonder(kisi.nairobiPersoneli, a.id, [olay({ barkod: "8680000000013" })]);
    const bit2 = await b.sayimiBitir(kisi.nairobiPersoneli, a.id, db);
    await b.kasaSonucuYaz("nairobi", { belge: a.id, surum: bit2.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [[urun.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [urun.tava], disarida: 0 }, db);
    assert.equal((await b.farkListesi(kisi.nairobiMuduru, a.id, "nairobi", {}, db)).ozet.hicbiriKasadaYok, undefined);
    const on = await b.sayimiOnayla(kisi.nairobiMuduru, a.id, await bakilmisOnay(b, kisi.nairobiMuduru, a.id, "degistirme", db), db);
    await b.kasaDurumuYaz("nairobi", { belge: a.id, surum: on.surum, kasa: "KASA-0001-nairobi", neden: "urun_yok", sayi: 1 }, db);
    await b.belgeyiGeriCek(kisi.nairobiMuduru, a.id, "Ürün kasada yok", db);
    const yeni = await b.belgeAc(kisi.nairobiPersoneli, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    assert.equal(yeni.durum, "sayiliyor");
    // Stok kapanınca
    await db.update(s.branches).set({ features: ["barkod", "varyant"] }).where(eq(s.branches.id, "nairobi"));
    await red(gonder(kisi.nairobiPersoneli, yeni.id, [olay({ barkod: "8680000000013" })]), b.STOK_KAPALI);
    await red(b.belgeGetir(kisi.nairobiMuduru, yeni.id, db), b.STOK_KAPALI);
    await db.update(s.branches).set({ features: STOKLU }).where(eq(s.branches.id, "nairobi"));
    await b.belgeyiIptalEt(kisi.nairobiMuduru, yeni.id, "Test bitti", db);
  });

  test("onay: reddedilen (ret) sayılmayan satır kasanın sıfırlama listesi gibi sayılmaz (fark listesi, değer, onay ve işlem geçmişi)", async () => {
    await db.insert(s.branches).values({ id: "thika", name: "Thika", sortOrder: 9, ...MAGAZA });
    const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "thika", { ad, barkod, fiyat: 1_000_00, alisMaliyeti: 100_00 })).urun.id;
    const sayilan = await yeni("Counted", "8680000001010");
    const bos = await yeni("Not counted", "8680000001027");
    const red2 = await yeni("Rejected", "8680000001034");
    const a = await b.belgeAc(kisi.ana, "thika", { tur: "sayim", kapsam: "tam" }, db);
    await gonder(kisi.ana, a.id, [olay({ barkod: "8680000001010" })], "telefon-thika-1");
    const bit = await b.sayimiBitir(kisi.ana, a.id, db);
    await b.kasaSonucuYaz("thika", { belge: a.id, surum: bit.surum, kasa: "KASA-0001-thika", egitim: false, satirlar: [[sayilan, 3, -2, 0]], sayilmayanlar: [[bos, 4], [red2, 7]], kasadaYok: [], disarida: 0 }, db);
    // Bugün "ret" yazan kod yolu yok: satırın kararı elle verilir
    const sr = s.magazaStokBelgeSatirlari;
    await db.update(sr).set({ karar: "ret" }).where(and(eq(sr.belgeId, a.id), eq(sr.urunId, red2)));
    const f = await b.farkListesi(kisi.ana, a.id, "thika", {}, db);
    assert.deepEqual([f.ozet.sayilmayan, f.ozet.sayilmayanBeklenen, f.sayilar.sayilmayan], [1, 4, 1]);
    assert.deepEqual([f.ozet.deger?.sifirlanacak, f.ozet.deger?.sifirlanacakMaliyetsiz], [4 * 100_00, 0]);
    const liste = await b.farkListesi(kisi.ana, a.id, "thika", { suzgec: "sayilmayan" }, db);
    assert.deepEqual([liste.toplam, liste.satirlar.map((x) => x.urunId)], [1, [bos]], "sayılmayan süzgeci sayısıyla aynı");
    await b.sayimiOnayla(kisi.ana, a.id, await bakilmisOnay(b, kisi.ana, a.id, "sifirla", db), db);
    const [g] = (await gecmis("Stok sayımı onaylandı")).filter((x) => x.branchId === "thika");
    assert.equal(g.detail, `Sayım #${a.id}: 1 satırda fark (net +0, -6); sayılmayanlar sıfırlanacak (1 ürün); bakıldı: sıfırlanacak 1 ürün (4 adet)`);
  });

  test("işlem geçmişi: her yazım şubesiyle; kasanın satırları AsilPOS adıyla", async () => {
    const satirlar = await db.select().from(s.activityLog);
    const belgeninki = satirlar.filter((x) => /Sayım|Mal kabul|Stok çıkışı|Stok belgesi|Kasa|Geri çekme|stok belgesine/.test(x.action));
    assert.ok(belgeninki.length > 20);
    for (const x of belgeninki) assert.ok(x.branchId && x.branchId !== "tuzla" && x.branchId !== "marina", `${x.action}: ${x.branchId}`);
    for (const x of belgeninki.filter((y) => y.action.startsWith("Kasa") || y.action === "Geri çekme geç kaldı")) assert.equal(x.userName, "AsilPOS", x.action);
    // Ana eylemlerin hepsi yazıldı
    for (const a of ["Sayım açıldı", "Mal kabul açıldı", "Stok çıkışı açıldı", "Stok sayımı bitirildi", "Stok sayımı onaylandı", "Stok belgesi iptal edildi", "Stok belgesi geri çekildi", "Stok sayımına geç okutma geldi", "Kapalı stok belgesine okutma geldi", "Stok sayımına devam edildi"]) {
      assert.ok(satirlar.some((x) => x.action === a), a);
    }
  });
});
