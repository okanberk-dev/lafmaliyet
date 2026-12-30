// Mağaza stok belgesi (KP-46a; docs/MAGAZA-STOK.md), incelemenin bulguları, gerçek Postgres'te veri katmanıyla
// (src/server/perakende/stok-belgesi.ts):
// - kasanın "bekliyor" durumu: yalnız kasaya giden belgeye (kasada, onaylandı) yazılır; sürüm değişince (iptal, geri çekme,
//   onay) silinir; tekrar ölçüsü belge, sürüm ve neden (sayı başka olsa da ilk yazılan geçer); belgeyi kasaya bağlamaz;
// - ilk okutma anı (t*) belgenin açılışından önceye düşmez; düşecek olan işlem geçmişine yazılır, cihazın saati saklanır;
// - okutmadan sonra birimi metreye çevrilen ürün: Bitir, Tamamla ve onay reddeder; geç okutma sayımı yeniden okutmaya açar;
// - geç okutma 12.000 satırı aşınca sayım kasaya gitmez, yeniden okutmaya açılır (Bitir'in sınırı devreye girer);
// - Unicode düzeltmesinde uzayan barkod yalnız o okutmayı düşürür, gönderimin kalanı yazılır;
// - ürün ya da barkod başına toplam sınırlı; okuma toplamı tam sayıya çevirmez (taşmaz);
// - listedeki bilinmeyen barkod sayısı geri alınmış okutmayı saymaz;
// - kapalı belgeye aynı cihazın yinelenen gönderimi işlem geçmişine 24 saatte bir satır yazar.
// Kafenin çıktısının (Tuzla, Marina, Tümü) belgeler yazılıyken aynı kaldığı tests/stok-belgesi-sabit-db.test.ts'te.
//
// STOK_BELGESI_INCELEME_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-belgesi-inceleme-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { BELGE_KAPALI, OKUTMA_RED_NEDENLERI, SATIR_TOPLAM_EN_COK } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_BELGESI_INCELEME_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_inceleme_${process.pid}`;

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };
const SUBELER = ["nairobi", "mombasa", "kisumu", "eldoret", "nakuru", "garissa", "thika", "malindi"] as const;
type Sube = (typeof SUBELER)[number];

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type KasaHatasi = Error & { kod?: string };

describe("mağaza stok belgesi, incelemenin bulguları, veritabanında", { skip: !SERVER_URL && "STOK_BELGESI_INCELEME_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let ana: Kisi;
  let personel: Kisi;
  const urun = {} as Record<Sube, { bej: number; gri: number; perde: number }>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-belgesi-incelemesi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values(SUBELER.map((id, i) => ({ id, name: id[0].toUpperCase() + id.slice(1), sortOrder: 10 + i, ...MAGAZA })));
    const u = async (name: string, email: string, role: "admin" | "staff", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    ana = { id: await u("Asıl", "asil@ornek.com", "admin", null), name: "Asıl", role: "admin", branchId: null };
    personel = { id: await u("Otieno", "otieno@ornek.com", "staff", "nairobi"), name: "Otieno", role: "staff", branchId: "nairobi" };
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    for (const sube of SUBELER) {
      const yeni = async (ad: string, barkod: string) => (await k.urunOlustur(ana, sube, { ad, barkod, kategoriYolu: "Bedroom", fiyat: 1_000_00 })).urun.id;
      urun[sube] = { bej: await yeni("Duvet Cover Beige", "8680000000013"), gri: await yeni("Duvet Cover Grey", "8680000000020"), perde: await yeni("Curtain Roll", "8680000000037") };
    }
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
  const kasaRed = (p: Promise<unknown>, kod: string) => assert.rejects(p, (e: KasaHatasi) => e.kod === kod);
  const gecmis = (action: string, sube?: string) =>
    db
      .select()
      .from(s.activityLog)
      .where(sube ? and(eq(s.activityLog.action, action), eq(s.activityLog.branchId, sube)) : eq(s.activityLog.action, action))
      .orderBy(desc(s.activityLog.id));
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const simdi = () => new Date().toISOString();
  const olay = (x: { barkod?: string | null; adet?: number; geriAlinan?: string; id?: string; zaman?: string }) => ({
    id: x.id ?? randomUUID(),
    zaman: x.zaman ?? simdi(),
    adet: x.adet ?? 1,
    barkod: x.barkod ?? null,
    ...(x.geriAlinan ? { geriAlinan: x.geriAlinan } : {}),
  });
  const gonder = (sube: string, belgeId: number, olaylar: ReturnType<typeof olay>[], cihaz = "telefon-otieno-1", gonderim = simdi()) =>
    b.okutmalariYaz(sube === "nairobi" ? personel : ana, belgeId, { cihaz, cihazAdi: null, gonderim, olaylar }, db);
  const KASA = "KASA-0001-test";
  const durum = (sube: string, belge: number, surum: number, neden: "urun_yok" | "onceki_belge" | "bicim" | "seviye" | "yeniden_hesap", sayi?: number) =>
    b.kasaDurumuYaz(sube, { belge, surum, kasa: KASA, neden, sayi }, db);

  test("kasanın durumu: tekrar ölçüsü sürüm, neden ve sayı; geri çekme, iptal ve onay silir; yalnız kasaya giden belgeye yazılır, kasaya bağlamaz", async () => {
    // Mal kabul tamamlanır, kasa "urun_yok" der; aynı nedenin yeni sayısı yazılır, aynı sayı tekrar; başka neden yerine geçer
    const mk = await b.belgeAc(ana, "nairobi", { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Acme Textiles" }, db);
    await kasaRed(durum("nairobi", mk.id, mk.surum, "yeniden_hesap"), "belge_degisti"); // taslak kasaya gitmez
    await gonder("nairobi", mk.id, [olay({ barkod: "8680000000013", adet: 3 })]);
    const tamam = await b.belgeyiTamamla(ana, mk.id, db);
    assert.deepEqual(await durum("nairobi", mk.id, tamam.surum, "urun_yok", 5), { tekrar: false });
    assert.equal((await belgeOku(mk.id)).kasaKimligi, null, "durum bildirimi belgeyi kasaya bağlamaz");
    assert.deepEqual(await durum("nairobi", mk.id, tamam.surum, "urun_yok", 5), { tekrar: true });
    assert.deepEqual(await durum("nairobi", mk.id, tamam.surum, "urun_yok", 1), { tekrar: false });
    assert.deepEqual((await b.belgeGetir(ana, mk.id, db)).belge.kasaDurumu?.sayi, 1);
    assert.deepEqual(await durum("nairobi", mk.id, tamam.surum, "bicim"), { tekrar: false });
    assert.equal((await belgeOku(mk.id)).kasaDurumNeden, "bicim");
    // Geri çekme sürümü değiştirir: "Kasa bekliyor" kalkar; geri çekilmiş belgeye durum yazılmaz
    const geri = await b.belgeyiGeriCek(ana, mk.id, "Ürün kasaya inmeyecek", db);
    assert.ok(geri.surum > tamam.surum);
    const g = await belgeOku(mk.id);
    assert.deepEqual([g.durum, g.kasaDurumNeden, g.kasaDurumSayi, g.kasaDurumAt], ["geri_cekildi", null, null, null]);
    assert.equal((await b.belgeGetir(ana, mk.id, db)).belge.kasaDurumu, null);
    await kasaRed(durum("nairobi", mk.id, geri.surum, "urun_yok", 5), "belge_degisti");

    // Sayım kasada: "onceki_belge" yazılır; iptal siler
    const sy = await b.belgeAc(ana, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await kasaRed(durum("nairobi", sy.id, sy.surum, "bicim"), "belge_degisti"); // sayılıyor listeye girmez
    assert.equal((await belgeOku(sy.id)).kasaKimligi, null);
    await gonder("nairobi", sy.id, [olay({ barkod: "8680000000013" })]);
    const bit = await b.sayimiBitir(ana, sy.id, db);
    await durum("nairobi", sy.id, bit.surum, "onceki_belge", 1);
    assert.equal((await belgeOku(sy.id)).kasaDurumNeden, "onceki_belge");
    await b.belgeyiIptalEt(ana, sy.id, "Yeniden sayılacak", db);
    assert.deepEqual([(await belgeOku(sy.id)).durum, (await belgeOku(sy.id)).kasaDurumNeden], ["iptal", null]);

    // Sayım incelemede: listede değil (belge_degisti); onay sürümü değiştirir ve kalan bildirimi siler
    const sy2 = await b.belgeAc(ana, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await gonder("nairobi", sy2.id, [olay({ barkod: "8680000000013" })]);
    const bit2 = await b.sayimiBitir(ana, sy2.id, db);
    await b.kasaSonucuYaz("nairobi", { belge: sy2.id, surum: bit2.surum, kasa: KASA, egitim: false, satirlar: [[urun.nairobi.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await kasaRed(durum("nairobi", sy2.id, bit2.surum, "bicim"), "belge_degisti");
    // Eski bir sürümden kalmış bildirim (göç öncesi gibi) onayla silinir
    await db.update(s.magazaStokBelgeleri).set({ kasaDurumNeden: "bicim", kasaDurumAt: new Date() }).where(eq(s.magazaStokBelgeleri.id, sy2.id));
    const on = await b.sayimiOnayla(ana, sy2.id, { sayilmayanlar: "degistirme" }, db);
    assert.deepEqual([(await belgeOku(sy2.id)).durum, (await belgeOku(sy2.id)).kasaDurumNeden], ["onaylandi", null]);
    // Onaylı belgeye yazılır; uygulanınca silinir ve uygulanmış belgeye artık yazılmaz
    assert.deepEqual(await durum("nairobi", sy2.id, on.surum, "onceki_belge", 2), { tekrar: false });
    await b.kasaUygulandiYaz("nairobi", { belge: sy2.id, surum: on.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.nairobi.bej, 0]], uygulanmayan: [] }, db);
    await kasaRed(durum("nairobi", sy2.id, on.surum, "urun_yok", 5), "belge_degisti");
    const u = await belgeOku(sy2.id);
    assert.deepEqual([u.durum, u.kasaDurumNeden], ["uygulandi", null]);
  });

  test("ilk okutma anı belgenin açılışından önceye düşmez; işlem geçmişine yazılır, cihazın saati saklanır", async () => {
    const a = await b.belgeAc(ana, "mombasa", { tur: "sayim", kapsam: "tam" }, db);
    const acildi = (await belgeOku(a.id)).acildiAt;
    // Olay yanlış saatle kuyruğa girdi (2000), gönderim düzelmiş saatle; ikinci olay tutarlı biçimde geri saatli cihazdan
    const yanlis = olay({ barkod: "8680000000013", zaman: "2000-01-01T00:00:00.000Z" });
    await gonder("mombasa", a.id, [yanlis]);
    await gonder("mombasa", a.id, [olay({ barkod: "8680000000020", zaman: "2000-01-01T00:00:00.000Z" })], "telefon-geri-saat", "2000-01-01T00:00:00.000Z");
    const [o] = await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.id, yanlis.id));
    assert.equal(o.zaman.toISOString(), acildi.toISOString());
    assert.equal(o.istemciZamani.toISOString(), "2000-01-01T00:00:00.000Z");
    const d = await b.belgeGetir(ana, a.id, db);
    for (const x of d.satirlar) assert.ok(new Date(x.ilkOkutma!).getTime() >= acildi.getTime(), `${x.ad}: ${x.ilkOkutma}`);
    const gri = d.satirlar.find((x) => x.urunId === urun.mombasa.gri)!;
    assert.ok(new Date(gri.ilkOkutma!).getTime() > acildi.getTime(), "saat farkı düzelen olay açılıştan sonra kalır");
    const [g] = await gecmis("Okutmanın anı belgeden önceydi", "mombasa");
    assert.equal(g.detail, `Sayım #${a.id}: 1 okutmanın anı cihazın saatine göre belgenin açılışından önceydi (cihaz telefon-otieno-1); anı açılış anı sayıldı`);
    assert.equal((await gecmis("Okutmanın anı belgeden önceydi", "mombasa")).length, 1, "düzelen olay geçmişe yazılmadı");
    await b.belgeyiIptalEt(ana, a.id, "Test bitti", db);
  });

  test("birimi okutmadan sonra metreye çevrilen ürün: Tamamla, Bitir ve onay reddeder; geç okutma sayımı yeniden okutmaya açar", async () => {
    const sube = "kisumu";
    const mk = await b.belgeAc(ana, sube, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Açılış" }, db);
    const mkOlay = olay({ barkod: "8680000000037", adet: 3 });
    await gonder(sube, mk.id, [mkOlay]);
    const sy = await b.belgeAc(ana, sube, { tur: "sayim", kapsam: "tam" }, db);
    const syOlay = olay({ barkod: "8680000000037", adet: 2 });
    await gonder(sube, sy.id, [syOlay, olay({ barkod: "8680000000013" })]);
    await k.urunGuncelle(ana, sube, urun[sube].perde, { satisBirimi: "metre" }, db);
    await red(b.belgeyiTamamla(ana, mk.id, db), "Belgede adetle sayılmayan ürün var (Curtain Roll): okutmasını geri alın");
    await red(b.sayimiBitir(ana, sy.id, db), "Sayımda adetle sayılmayan ürün var (Curtain Roll): okutmasını geri alın");
    assert.equal((await belgeOku(mk.id)).durum, "taslak");
    assert.equal((await belgeOku(sy.id)).durum, "sayiliyor");
    // Yeni okutma zaten reddedilir; geri alınınca belge kapanır
    assert.deepEqual((await gonder(sube, sy.id, [olay({ barkod: "8680000000037" })])).reddedilen.map((x) => x.neden), ["adetle_sayilmiyor"]);
    const duzelt = (belge: number, olayId: string) => b.adetDuzelt(ana, belge, { olayId, yeniAdet: 0, geriAlmaId: randomUUID(), cihaz: "telefon-otieno-1", zaman: simdi(), gonderim: simdi() }, db);
    await duzelt(mk.id, mkOlay.id);
    await red(b.belgeyiTamamla(ana, mk.id, db), "Belgede okutulmuş ürün yok: önce okutun ya da belgeyi iptal edin");
    await duzelt(sy.id, syOlay.id);
    const bit = await b.sayimiBitir(ana, sy.id, db);
    assert.equal(bit.durum, "kasada");

    // Bitmiş sayımda birim değişir; kasanın sonucu gelir; onay reddedilir (yetkili saymaya devam edip geri alır)
    await k.urunGuncelle(ana, sube, urun[sube].perde, { satisBirimi: "adet" }, db);
    const sy2 = await b.belgeAc(ana, "garissa", { tur: "sayim", kapsam: "tam" }, db);
    await gonder("garissa", sy2.id, [olay({ barkod: "8680000000037", adet: 2 }), olay({ barkod: "8680000000013" })]);
    const bit2 = await b.sayimiBitir(ana, sy2.id, db);
    await k.urunGuncelle(ana, "garissa", urun.garissa.perde, { satisBirimi: "metre" }, db);
    await b.kasaSonucuYaz("garissa", { belge: sy2.id, surum: bit2.surum, kasa: KASA, egitim: false, satirlar: [[urun.garissa.perde, 2, 0, 0], [urun.garissa.bej, 1, 0, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    await red(b.sayimiOnayla(ana, sy2.id, { sayilmayanlar: "degistirme" }, db), "Sayımda adetle sayılmayan ürün var (Curtain Roll): saymaya devam edip okutmasını geri alın");
    assert.equal((await belgeOku(sy2.id)).durum, "incelemede");
    // Geç okutma gelir: sayım kasaya değil, yeniden okutmaya döner (olay yazılır, sürüm artar, geçmişte nedeni)
    const once = await belgeOku(sy2.id);
    const gec = await gonder("garissa", sy2.id, [olay({ barkod: "8680000000020" })]);
    assert.deepEqual([gec.yazilan, gec.gec], [1, 1]);
    const sonra = await belgeOku(sy2.id);
    assert.deepEqual([sonra.durum, sonra.surum > once.surum, sonra.bittiAt, sonra.sonucAt], ["sayiliyor", true, null, null]);
    assert.equal((await db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, sy2.id))).length, 0);
    const [g] = await gecmis("Stok sayımı yeniden okutmaya açıldı", "garissa");
    assert.equal(g.detail, `Sayım #${sy2.id}: 1 okutma bitişten sonra geldi (cihaz telefon-otieno-1); sayım adetle sayılmayan ürün var (Curtain Roll): okutmasını geri alın`);
    await b.belgeyiIptalEt(ana, sy2.id, "Test bitti", db);
    await b.belgeyiIptalEt(ana, sy.id, "Test bitti", db);
  });

  test("geç okutma 12.000 satırı aşınca sayım yeniden okutmaya açılır; Bitir bölüm bölüm saymayı söyler", async () => {
    const sube = "thika";
    const urunler = await db
      .insert(s.perakendeUrunler)
      .values(Array.from({ length: 12_000 }, (_, i) => ({ branchId: sube, ad: `Ürün ${i}`, barkod: `T${String(i).padStart(8, "0")}`, fiyat: 100 })))
      .returning({ id: s.perakendeUrunler.id });
    const a = await b.belgeAc(ana, sube, { tur: "sayim", kapsam: "tam" }, db);
    const an = new Date();
    const satirlar = urunler.map((x) => ({ id: randomUUID(), belgeId: a.id, urunId: x.id, adet: 1, cihaz: "telefon-thika-1", zaman: an, istemciZamani: an, varisAt: an }));
    for (let i = 0; i < satirlar.length; i += 2000) await db.insert(s.magazaStokOkutmalari).values(satirlar.slice(i, i + 2000));
    const bit = await b.sayimiBitir(ana, a.id, db);
    assert.equal(bit.durum, "kasada");
    // 12.001. ürün geç gelir (thika'nın kendi bej ürünü): olay atılmaz, sayım kasaya gitmez
    const r = await gonder(sube, a.id, [olay({ barkod: "8680000000013" })]);
    assert.deepEqual([r.yazilan, r.gec], [1, 1]);
    const sonra = await belgeOku(a.id);
    assert.deepEqual([sonra.durum, sonra.surum > bit.surum], ["sayiliyor", true]);
    const [g] = await gecmis("Stok sayımı yeniden okutmaya açıldı", sube);
    assert.match(g.detail!, /sayım 12\.000 ürünü aşıyor: bölüm bölüm sayın$/);
    await red(b.sayimiBitir(ana, a.id, db), "Sayım 12.000 ürünü aşıyor: bölüm bölüm sayın");
    await b.belgeyiIptalEt(ana, a.id, "Bölüm bölüm sayılacak", db);
  });

  test("Unicode düzeltmesinde uzayan barkod yalnız kendi okutmasını düşürür; gönderimin kalanı yazılır", async () => {
    const a = await b.belgeAc(ana, "eldoret", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" }, db);
    const uzun = olay({ barkod: "שּׁ".repeat(80) });
    assert.ok("שּׁ".repeat(80).normalize("NFC").length > 80, "NFC'de uzar");
    const iyi = olay({ barkod: "8680000000013" });
    const r = await gonder("eldoret", a.id, [uzun, iyi]);
    assert.equal(r.yazilan, 1);
    assert.deepEqual(r.reddedilen, [{ id: uzun.id, neden: "barkod_uzun", metin: OKUTMA_RED_NEDENLERI.barkod_uzun }]);
    assert.equal((await db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, a.id))).length, 1);
    await b.belgeyiIptalEt(ana, a.id, "Test bitti", db);
  });

  test("ürün ve barkod başına toplam sınırlı; okuma toplamı tam sayıya çevirmez; listedeki bilinmeyen sayısı geri alınanı saymaz", async () => {
    const sube = "nakuru";
    const a = await b.belgeAc(ana, sube, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" }, db);
    const yuzBin = (barkod: string, n: number) => Array.from({ length: n }, () => olay({ barkod, adet: 100_000 }));
    // Bilinmeyen barkod: on okutmada bir milyon dolar, on birincisi (aynı gönderimde de) reddedilir
    const r1 = await gonder(sube, a.id, yuzBin("9999999999999", 11));
    assert.equal(r1.yazilan, 10);
    assert.deepEqual(r1.reddedilen.map((x) => x.neden), ["toplam_cok"]);
    assert.equal(r1.reddedilen[0].metin, `Bu ürünün belgedeki toplamı ${SATIR_TOPLAM_EN_COK.toLocaleString("tr-TR")} adedi aşıyor: bu okutma yazılmadı`);
    // Sonraki gönderimde de (kayıtlı toplamla); normalleştirilmiş aynı barkod aynı toplam
    assert.deepEqual((await gonder(sube, a.id, [olay({ barkod: " 9999999999999 " })])).reddedilen.map((x) => x.neden), ["toplam_cok"]);
    // Bilinen ürün: aynı sınır; geri alma yer açar
    const r2 = await gonder(sube, a.id, yuzBin("8680000000013", 10));
    assert.equal(r2.yazilan, 10);
    assert.deepEqual((await gonder(sube, a.id, [olay({ barkod: "8680000000013" })])).reddedilen.map((x) => x.neden), ["toplam_cok"]);
    const [ilk] = await db.select().from(s.magazaStokOkutmalari).where(and(eq(s.magazaStokOkutmalari.belgeId, a.id), eq(s.magazaStokOkutmalari.urunId, urun[sube].bej))).limit(1);
    const r3 = await gonder(sube, a.id, [olay({ barkod: "8680000000013", adet: -100_000, geriAlinan: ilk.id }), olay({ barkod: "8680000000013", adet: 5 })]);
    assert.deepEqual([r3.yazilan, r3.reddedilen.length], [2, 0]);
    const d = await b.belgeGetir(ana, a.id, db);
    assert.deepEqual(d.bilinmeyenler, [{ barkod: "9999999999999", adet: 1_000_000, okutma: 10 }]);

    // Okuma tam sayı sütununa sığmayan toplamda da çalışır (eski veri ya da elle yazılmış satırlar)
    const t = await b.belgeAc(ana, sube, { tur: "cikis", neden: "kayip", not: "Depoda kayboldu" }, db);
    const an = new Date();
    await db.insert(s.magazaStokOkutmalari).values(Array.from({ length: 3 }, () => ({ id: randomUUID(), belgeId: t.id, barkod: "7777777777777", barkodNorm: "7777777777777", adet: 1_000_000_000, cihaz: "telefon-x-0001", zaman: an, istemciZamani: an, varisAt: an })));
    assert.deepEqual((await b.belgeGetir(ana, t.id, db)).bilinmeyenler, [{ barkod: "7777777777777", adet: 3_000_000_000, okutma: 3 }]);

    // Liste: geri alınmış bilinmeyen barkod sayılmaz (tek belgenin bilinmeyenleri ve Tamamla ile aynı)
    const m = await b.belgeAc(ana, "malindi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" }, db);
    const yanlis = olay({ barkod: "5555555555555" });
    await gonder("malindi", m.id, [yanlis, olay({ barkod: "8680000000013" })]);
    const liste = async () => (await b.belgeleriListele(ana, "malindi", {}, db)).belgeler.find((x) => x.id === m.id)!.bilinmeyen;
    assert.equal(await liste(), 1);
    assert.deepEqual((await gonder("malindi", m.id, [olay({ barkod: "5555555555555", adet: -1, geriAlinan: yanlis.id })])).reddedilen, []);
    assert.equal(await liste(), 0);
    assert.deepEqual((await b.belgeGetir(ana, m.id, db)).bilinmeyenler, []);
    assert.equal((await b.belgeyiTamamla(ana, m.id, db)).durum, "onaylandi");
    await b.belgeyiGeriCek(ana, m.id, "Test bitti", db);
    await b.belgeyiIptalEt(ana, a.id, "Test bitti", db);
    await b.belgeyiIptalEt(ana, t.id, "Test bitti", db);
  });

  test("listenin sayıları detayınkidir: bilinmeyen barkod okutma değil kod sayar, adedi toplama girer; geri alınan ürün sayılmaz", async () => {
    const sube = "malindi";
    const okutmalar = () => {
      const yanlis = olay({ barkod: "8680000000020" });
      return [olay({ barkod: "8680000000013", adet: 4 }), olay({ barkod: "4444444444444", adet: 6 }), olay({ barkod: "4444444444444", adet: 1 }), olay({ barkod: "3333333333333", adet: 2 }), yanlis, olay({ barkod: "8680000000020", adet: -1, geriAlinan: yanlis.id })];
    };
    for (const [i, ac] of ([{ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" }, { tur: "sayim", kapsam: "tam" }] as const).entries()) {
      const m = await b.belgeAc(ana, sube, ac, db);
      assert.deepEqual((await gonder(sube, m.id, okutmalar(), `telefon-liste-${i}`)).reddedilen, []);
      const satir = (await b.belgeleriListele(ana, sube, {}, db)).belgeler.find((x) => x.id === m.id)!;
      const { ozet } = await b.sayimDurumu(ana, m.id, sube, { turler: ["sayim", "mal_kabul"] }, db);
      assert.deepEqual(ozet, { urun: 1, adet: 13, okutma: 4, bilinmeyen: 2 });
      assert.deepEqual([satir.netUrun, satir.adet, satir.bilinmeyen, satir.bilinmeyenAdet], [ozet.urun, ozet.adet, ozet.bilinmeyen, 9], ac.tur);
      await b.belgeyiIptalEt(ana, m.id, "Deneme bitti", db);
      const iptal = (await b.belgeleriListele(ana, sube, {}, db)).belgeler.find((x) => x.id === m.id)!;
      assert.deepEqual([iptal.netUrun, iptal.adet, iptal.bilinmeyen], [1, 13, 2], "iptal edilince de");
    }
  });

  test("kapalı belgeye aynı cihazın yinelenen gönderimi işlem geçmişine bir satır; başka cihaz ayrı satır", async () => {
    const a = await b.belgeAc(ana, "nairobi", { tur: "cikis", neden: "hasar" }, db);
    await gonder("nairobi", a.id, [olay({ barkod: "8680000000020" })]);
    await b.belgeyiTamamla(ana, a.id, db);
    const once = (await gecmis("Kapalı stok belgesine okutma geldi", "nairobi")).length;
    const takili = [olay({ barkod: "8680000000020" }), olay({ barkod: "8680000000013" })];
    for (let i = 0; i < 5; i++) await red(gonder("nairobi", a.id, takili), BELGE_KAPALI);
    const satirlar = await gecmis("Kapalı stok belgesine okutma geldi", "nairobi");
    assert.equal(satirlar.length - once, 1);
    assert.equal(satirlar[0].detail, `Stok çıkışı #${a.id} (onaylandı), cihaz telefon-otieno-1: okutma yazılmadı, barkodları ve adetleri belgenin sayfasında`);
    await red(gonder("nairobi", a.id, [olay({ barkod: "8680000000020" })], "telefon-baska-2"), BELGE_KAPALI);
    assert.equal((await gecmis("Kapalı stok belgesine okutma geldi", "nairobi")).length - once, 2);
    await b.belgeyiGeriCek(ana, a.id, "Test bitti", db);
  });
});
