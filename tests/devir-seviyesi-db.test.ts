// Seviye 4'ün paneldeki sonuçları (docs/MAGAZA-STOK.md › Deneme sürerken uyarı, Açılış sayımı; docs/RAPORLAR.md), gerçek
// Postgres'te ve kasanın imzalı uçlarıyla:
// - liste ve bildirimler: seviye 1-3 konuşan kasaya aynı belgeler; seviye 4'ün listesi seviye 3'ünkiyle aynı;
// - bir denemede iki açılış sayımı: seviye 4'te ikincisi açılmaz, seviye 3'te açılmışsa devirde yalnız ilki açılış kalır;
// - temiz başlangıç (`deneme_bitti` özeti) ve ardından yeni açılış sayımı;
// - açılış sayımı olarak işaretleme: yalnız yönetici, yalnız Mağaza'nın ilk gerçek tam sayımı, yalnız açılış sayımı yokken;
//   denemede uygulanmış daha eski tam sayım kasanın stoğundayken sonraki sayım işaretlenmez, kasanın seviyesi ne olursa olsun;
//   daha eski tam sayım sonradan gerçek olursa işaret kalkar;
// - şubede iki kasa: yenisi bağlansa da konuşmayı sürdüren kasanın deneme belgeleri kalır;
// - denemede değişen kasa: eski kasanın deneme belgeleri kalmaz; temiz başlangıcı sonraki kasanın deneme özeti unutturmaz;
// - deneme sayımı kayıp raporuna bittiği ayda ve düzeltilmiş, deneme çıkışı aylık pakete onay ayında, birer kez girer;
// - denemede uygulanmış belgenin notu; gerçek olduğu an sayana gitmez (kör sayım).
//
// DEVIR_SEVIYESI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/devir-seviyesi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { devirSeviyesinde, kasaStokKimlikKey } from "../src/lib/perakende/stok-kasa";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { ACILIS_DUZE_DONDU } from "../src/lib/perakende/sayim-onay";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DEVIR_SEVIYESI_TEST_DATABASE_URL;
const DB_NAME = `lm_devir_seviyesi_${process.pid}`;
const SUBE = "nairobi";
// Uydurma anahtar; gerçek değil
const ANAHTAR = "nairobi-uydurma-kasa-anahtari-0123456789-abcdefgh";
const KASA = "KASA-nairobi-A1";
const YENI_KASA = "KASA-nairobi-B2";
/** Denemesi süren seviye 4 kasasının notu: panelin duyurusu 3'e indirilince "bekle" (duyuruyu geri almak bu dosyayı değiştirtmez) */
const KALIR = devirSeviyesinde(4) ? "kalir" : "bekle";
const AN = (ay: number, gun: number, saat = 9) => new Date(Date.UTC(2026, ay - 1, gun, saat));

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type Satir = Omit<typeof s.magazaStokBelgeSatirlari.$inferInsert, "belgeId">;

describe("sözleşme seviyesi 4 panelde, veritabanında", { skip: !SERVER_URL && "DEVIR_SEVIYESI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let uyari: typeof import("../src/server/perakende/deneme-uyarisi");
  let kacak: typeof import("../src/server/perakende/kacak");
  let uc: typeof import("../src/server/asilpos/stok-belgesi");
  let kasaKaydi: typeof import("../src/server/asilpos/kasa-durumu");
  const kisi = {} as Record<"yonetici" | "mudur" | "personel", Kisi>;
  const urun = { bej: 0, gri: 0, tava: 0 };
  const yol = {} as Record<"belgeler" | "gecis" | "ozet", { GET?: (r: NextRequest) => Promise<Response>; POST?: (r: NextRequest) => Promise<Response> }>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "devir-seviyesi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    for (const k of Object.keys(process.env)) if (/SYNC_SECRET/.test(k)) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] });
    const uye = async (name: string, role: Kisi["role"], branchId: string | null): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email: `${role}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId });
    kisi.yonetici = await uye("Asıl", "admin", null);
    kisi.mudur = await uye("Wanjiru", "manager", SUBE);
    kisi.personel = await uye("Otieno", "staff", SUBE);
    const yeni = async (ad: string, barkod: string) => (await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad, barkod, fiyat: 100_00, alisMaliyeti: 50_00 }).returning({ id: s.perakendeUrunler.id }))[0].id;
    Object.assign(urun, { bej: await yeni("Duvet Cover Beige", "8680000000013"), gri: await yeni("Duvet Cover Grey", "8680000000020"), tava: await yeni("Frying Pan", "8680000000051") });
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    uyari = await import("../src/server/perakende/deneme-uyarisi");
    kacak = await import("../src/server/perakende/kacak");
    uc = await import("../src/server/asilpos/stok-belgesi");
    kasaKaydi = await import("../src/server/asilpos/kasa-durumu");
    yol.belgeler = await import("../src/app/api/panel/pos/stok/belgeler/route");
    yol.gecis = await import("../src/app/api/panel/pos/stok/gecis/route");
    yol.ozet = await import("../src/app/api/panel/pos/stok/ozet/route");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, SUBE, { secret: ANAHTAR }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    uc.stokBelgeLimiter.reset();
    await db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    await db.delete(s.magazaStokOzetleri);
    await db.delete(s.integrationState).where(inArray(s.integrationState.key, [kasaStokKimlikKey(SUBE), `asilpos.kasa:${SUBE}`]));
    await kasa.noteKasaStok(db, SUBE, 4);
  });

  const iste = async (ad: keyof typeof yol, o: { sorgu?: Record<string, string>; govde?: unknown }) => {
    const yontem = yol[ad].GET ? "GET" : "POST";
    const u = new URL(`https://ladmin.laffogato.net/api/panel/pos/stok/${ad}`);
    for (const [k, v] of Object.entries(o.sorgu ?? { sube: SUBE })) u.searchParams.set(k, v);
    const govde = o.govde === undefined ? "" : JSON.stringify(o.govde);
    const info = console.info;
    console.info = () => {};
    try {
      const r = await yol[ad][yontem]!(new Request(u.href, { method: yontem, headers: signedHeaders(ANAHTAR, yontem, u, govde, Date.now()), ...(yontem === "POST" ? { body: govde } : {}) }) as unknown as NextRequest);
      return { durum: r.status, govde: (await r.json()) as Record<string, unknown> };
    } finally {
      console.info = info;
    }
  };
  /** Kasanın gerçek kullanıma geçiş mesajı */
  const gecis = async (an: Date, belgeler: [number, Date][], duzeltmeler: [number, number, number, number][] = [], neden: "deneme_bitti" | "geri_yukle" = "deneme_bitti") => {
    const r = await iste("gecis", { govde: { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: an.toISOString(), neden, belgeler: belgeler.map(([id, x]) => [id, x.toISOString(), []]), duzeltmeler } });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  };
  const ozet = async (an: Date, egitim: boolean, neden: "gun_sonu" | "deneme_bitti" = "gun_sonu", kimden = KASA) => {
    const r = await iste("ozet", { govde: { v: 4, sube: SUBE, kasa: kimden, anahtar: randomUUID(), an: an.toISOString(), egitim, neden, bakiyeler: [], ...(neden === "gun_sonu" ? { gun: "2026-12-20" } : {}) } });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  };
  let surum = 1000;
  /** Kasada denemede uygulanmış belge (doğrudan yazılır; uçların yolu tests/deneme-devri-db.test.ts'te) */
  const belge = async (ek: Partial<typeof s.magazaStokBelgeleri.$inferInsert> = {}, satirlar: Satir[] = [{ urunId: urun.bej, sayilan: 5, beklenen: 3, fark: 2 }]): Promise<number> => {
    const tur = ek.tur ?? "sayim";
    const [r] = await db
      .insert(s.magazaStokBelgeleri)
      .values({
        branchId: SUBE, tur, durum: "uygulandi", surum: ++surum, kasaKimligi: KASA, egitim: true,
        ...(tur === "sayim" ? { kapsam: "tam", sayilmayanlar: "degistirme" as const, bittiAt: AN(12, 10, 9) } : tur === "cikis" ? { neden: "hasar" } : { kaynakTur: "ithalat", kaynakNo: `C-${surum}` }),
        acanId: kisi.mudur.id, onaylayanAdi: "Wanjiru", acildiAt: AN(12, 10, 8), onaylandiAt: AN(12, 10, 10), uygulandiAt: AN(12, 10, 11),
        ...ek,
      } as typeof s.magazaStokBelgeleri.$inferInsert)
      .returning({ id: s.magazaStokBelgeleri.id });
    if (satirlar.length) await db.insert(s.magazaStokBelgeSatirlari).values(satirlar.map((x) => ({ ...x, belgeId: r.id })));
    return r.id;
  };
  const oku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const sube = async () => (await db.select().from(s.branches).where(eq(s.branches.id, SUBE)))[0];
  const notu = async (id: number) => uyari.denemeNotuOku(await sube(), id, db);
  /** Kasa belge listesini çeker (bağlanınca ve belgeler değişince) */
  const cek = async (kimden: string) => assert.equal((await iste("belgeler", { sorgu: { sube: SUBE, kasa: kimden, v: "4" } })).durum, 200);
  /** Şubeye kasa bağlandı: `kimlik` bağlanırken gönderilen, stok bildirimlerininkinden farklı olabilir */
  const baglandi = (kimlik: string, at: Date) => kasaKaydi.writeKasaKaydi(db, SUBE, { durum: "kurulu", kimlik, surum: null, at: at.toISOString(), by: "deneme", yol: "kod" });
  const acilisAc = () => b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", acilis: true }, db);
  const duzAc = () => b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam" }, db);

  test("liste: seviye 1-3 konuşan kasaya belgeler önceki gibi; seviye 4'ün listesi seviye 3'ünkiyle aynı", async () => {
    await belge({ tur: "mal_kabul", durum: "onaylandi", egitim: null, kasaKimligi: null, uygulandiAt: null }, [{ urunId: urun.bej, sayilan: 2 }]);
    await belge({ durum: "kasada", egitim: null, kasaKimligi: null, acilis: true, onaylandiAt: null, uygulandiAt: null, sayilmayanlar: null }, [{ urunId: urun.gri, sayilan: 4 }]);
    const liste = async (v: number) => {
      const r = await iste("belgeler", { sorgu: { sube: SUBE, kasa: KASA, v: String(v) } });
      assert.equal(r.durum, 200, `v ${v}`);
      const { v: yanit, simdi, ...gerisi } = r.govde;
      assert.equal(yanit, v);
      assert.ok(simdi, "panelin saati");
      return gerisi;
    };
    const [bir, iki, uc3, dort] = [await liste(1), await liste(2), await liste(3), await liste(4)];
    assert.equal((bir.belgeler as unknown[]).length, 2);
    assert.deepEqual(iki, bir);
    const { depolar, ...uctekiler } = uc3;
    assert.deepEqual([depolar, "depolar" in bir], [[], false], "depo listesi seviye 3'ten beri");
    assert.deepEqual(uctekiler, bir);
    assert.deepEqual(dort, uc3);
    assert.equal(JSON.stringify(dort).includes("gercek"), false, "listeye yeni alan girmez");
  });

  test("bir denemede iki açılış sayımı, seviye 4: ikincisi açılmaz; süren açılış sayımı onayda düz sayıma döner", async () => {
    assert.deepEqual([await b.acilisBekleniyor(kisi.personel, SUBE, db), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [true, true]);
    // İkincisi, ilki uygulanmadan açılmış ve kasada hesaplanmış
    const ikinci = await belge({ acilis: true, durum: "incelemede", onaylandiAt: null, onaylayanAdi: null, uygulandiAt: null, sayilmayanlar: null, sonucAt: AN(12, 11) });
    assert.equal(await b.acilisUyarisi(kisi.mudur, ikinci, SUBE, db), null);
    const ilk = await belge({ acilis: true });
    assert.deepEqual([await b.acilisBekleniyor(kisi.personel, SUBE, db), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [false, false], "denemede uygulanan sayım kalır: açılış yapıldı");
    await assert.rejects(b.sayimiOnayla(kisi.mudur, ikinci, { sayilmayanlar: "degistirme" }, db), { message: ACILIS_DUZE_DONDU });
    assert.deepEqual([(await oku(ikinci)).acilis, (await oku(ikinci)).durum, (await oku(ilk)).acilis], [false, "incelemede", true]);
    await b.belgeyiIptalEt(kisi.mudur, ikinci, "Baştan sayılacak", db);
    await assert.rejects(acilisAc(), { message: b.ACILIS_UYGULANMIS });
    const duz = await duzAc();
    assert.equal(await b.acilisUyarisi(kisi.mudur, duz.id, SUBE, db), null);
    await assert.rejects(b.acilisaCevir(kisi.mudur, duz.id, db), { message: b.ACILIS_UYGULANMIS });
  });

  test("bir denemede iki açılış sayımı, seviye 3: ikisi de açılır; kasa seviye 4'e geçip denemeyi bitirince yalnız ilki açılış kalır, ikincisinin farkı rapora girer", async () => {
    await kasa.noteKasaStok(db, SUBE, 3);
    const ilk = await belge({ acilis: true });
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), true, "seviye 3: denemede uygulanan sayım açılışı tüketmez");
    const ikinci = await belge({ acilis: true, bittiAt: AN(12, 12), onaylandiAt: AN(12, 12, 10), uygulandiAt: AN(12, 12, 11) });
    await kasa.noteKasaStok(db, SUBE, 4);
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), false);
    await gecis(AN(12, 20), [[ilk, AN(12, 10, 11)], [ikinci, AN(12, 12, 11)]], [[ikinci, urun.bej, 9, -4]]);
    assert.deepEqual([(await oku(ilk)).acilis, (await oku(ikinci)).acilis], [true, false]);
    const { rapor } = await kacak.magazaKacakOku(SUBE, "2026-12", AN(12, 24), db);
    assert.deepEqual([rapor?.sayimSayisi, rapor?.kacakToplam], [1, -4 * 50_00], "yalnız ikinci sayım, düzeltilmiş farkıyla");
    await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, ikinci, db), { message: magazaHata.tr.belge.acilis.isaretVar });
  });

  test("seviye 4'te denemede hesaplanan düz ilk sayım açılışı kapatır: uyarılır ve çevrilir; seviye 3'te önceki gibi ikisi de yok", async () => {
    const id = await belge({ durum: "incelemede", onaylandiAt: null, onaylayanAdi: null, uygulandiAt: null, sayilmayanlar: null, sonucAt: AN(12, 11) });
    await kasa.noteKasaStok(db, SUBE, 3);
    assert.equal(await b.acilisUyarisi(kisi.mudur, id, SUBE, db), null);
    await assert.rejects(b.acilisaCevir(kisi.mudur, id, db), { message: magazaHata.tr.belge.acilis.deneme });
    await kasa.noteKasaStok(db, SUBE, 4);
    assert.deepEqual(await b.acilisUyarisi(kisi.mudur, id, SUBE, db), { cevrilebilir: true });
    await b.acilisaCevir(kisi.mudur, id, db);
    assert.deepEqual([(await oku(id)).acilis, (await oku(id)).durum], [true, "incelemede"]);
  });

  test("temiz başlangıç: denemenin açılış sayımı kalmaz, yeni açılış sayımı açılır, uygulanınca gerçek açılış odur", async () => {
    const eski = await belge({ acilis: true });
    await ozet(AN(12, 13), true);
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), false);
    assert.equal(await notu(eski), KALIR);
    await ozet(AN(12, 14), false, "deneme_bitti");
    assert.equal(await notu(eski), null, "etkisi silindi: belgenin bugünkü notu");
    assert.deepEqual([await b.acilisBekleniyor(kisi.personel, SUBE, db), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [true, true]);
    // Gerçek özet deneme satırının bakiyesini siler, temiz başlangıcı unutturmaz
    await ozet(AN(12, 15), false);
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), true);
    const yeni = await acilisAc();
    await db.update(s.magazaStokBelgeleri).set({ durum: "uygulandi", egitim: false, bittiAt: AN(12, 16), onaylandiAt: AN(12, 16), uygulandiAt: AN(12, 16) }).where(eq(s.magazaStokBelgeleri.id, yeni.id));
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), false);
    assert.deepEqual([(await oku(eski)).egitim, (await oku(eski)).acilis, (await oku(yeni.id)).acilis], [true, true, true], "denemenin sayımı olduğu gibi durur");
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    assert.equal((await stokOzetiEkrani({ ...kisi.yonetici }, SUBE, {}, db)).acilisYapildi, true);
  });

  test("işaretleme: yönetici, açılış sayımı olmayan mağazanın ilk gerçek tam sayımını açılış yapar; farkı rapordan çıkar, belge kasaya yeniden gitmez", async () => {
    const gercek = { egitim: false };
    const deneme = await belge({ uygulandiAt: AN(12, 12) });
    const kategori = await belge({ ...gercek, kapsam: "bolum", kapsamKategoriler: ["Bedroom"], uygulandiAt: AN(12, 9, 12) });
    const [depo] = await db.insert(s.magazaDepolari).values({ branchId: SUBE, ad: "Back room" }).returning({ id: s.magazaDepolari.id });
    const depoda = await belge({ ...gercek, depoId: depo.id, uygulandiAt: AN(12, 9, 13) });
    const ilk = await belge(gercek);
    const sonraki = await belge({ ...gercek, uygulandiAt: AN(12, 11) });
    const isaretlenir = async (k: Kisi) => {
      const xs: number[] = [];
      for (const id of [deneme, kategori, depoda, ilk, sonraki]) if (await b.acilisIsaretlenebilir(k, id, SUBE, db)) xs.push(id);
      return xs;
    };
    assert.deepEqual([await isaretlenir(kisi.yonetici), await isaretlenir(kisi.mudur), await isaretlenir(kisi.personel)], [[ilk], [], []]);
    await assert.rejects(b.acilisOlarakIsaretle(kisi.mudur, ilk, db), { message: magazaHata.tr.belge.acilis.isaretYetki });
    await assert.rejects(b.acilisOlarakIsaretle(kisi.personel, ilk, db), { message: b.STOK_ONAY_YOK });
    for (const id of [deneme, kategori, depoda, sonraki]) await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, id, db), { message: magazaHata.tr.belge.acilis.isaretIlk });
    const once = await oku(ilk);
    await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, ilk, db, once.surum + 1), { message: magazaHata.tr.belge.degisti });
    const sayisi = async () => (await kacak.magazaKacakOku(SUBE, "2026-12", AN(12, 24), db)).rapor?.sayimSayisi;
    assert.equal(await sayisi(), 4);

    // Süren ya da deneme bitince kalacak açılış sayımı varken işaretlenmez
    const suren = await belge({ acilis: true, durum: "kasada", egitim: null, onaylandiAt: null, uygulandiAt: null, sayilmayanlar: null });
    assert.deepEqual(await isaretlenir(kisi.yonetici), []);
    await db.update(s.magazaStokBelgeleri).set({ durum: "iptal" }).where(eq(s.magazaStokBelgeleri.id, suren));
    await db.update(s.magazaStokBelgeleri).set({ acilis: true }).where(eq(s.magazaStokBelgeleri.id, deneme));
    await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, ilk, db), { message: magazaHata.tr.belge.acilis.isaretVar });
    await db.update(s.magazaStokBelgeleri).set({ acilis: false }).where(eq(s.magazaStokBelgeleri.id, deneme));

    // İki istek birden: biri işaretler, öteki reddedilir
    const y = await Promise.allSettled([b.acilisOlarakIsaretle(kisi.yonetici, ilk, db, once.surum), b.acilisOlarakIsaretle(kisi.yonetici, ilk, db, once.surum)]);
    assert.deepEqual(y.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    const son = await oku(ilk);
    assert.deepEqual({ ...son, acilis: false, kasaBildirimleri: once.kasaBildirimleri, updatedAt: null }, { ...once, updatedAt: null }, "sürüm, sayılanlar ve anlar aynı");
    assert.equal(son.acilis, true);
    assert.equal(await sayisi(), 3, "farkı rapordan çıktı");
    assert.deepEqual(await isaretlenir(kisi.yonetici), []);
    const kayit = await db.select({ kim: s.activityLog.userName, detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Stok sayımı açılış sayımı olarak işaretlendi"));
    assert.deepEqual(kayit, [{ kim: "Asıl", detail: `Sayım #${ilk}: farkı kayıp raporundan çıktı; stok değişmedi` }]);
  });

  test("işaretleme, devir yoldayken: denemede uygulanmış daha eski tam sayım varken sonraki sayım işaretlenmez; devir gelince ilk sayım odur", async () => {
    const c1 = await belge({ uygulandiAt: AN(12, 10) }, [{ urunId: urun.bej, sayilan: 100, beklenen: 110, fark: -10 }]);
    const c2 = await belge({ egitim: false, uygulandiAt: AN(12, 14) }, [{ urunId: urun.bej, sayilan: 80, beklenen: 100, fark: -20 }]);
    await ozet(AN(12, 14, 10), false);
    assert.equal(await notu(c1), "yolda");
    const isaretlenmez = async (ad: string) => {
      assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), false, ad);
      await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, c2, db), { message: magazaHata.tr.belge.acilis.isaretIlk }, ad);
    };
    await isaretlenmez("devir yolda");
    // Kategori ve depo sayımı ya da sonradan uygulanan deneme sayımı ilk sayım değildir
    const oncekiler = sql`id = ${c1}`;
    await db.update(s.magazaStokBelgeleri).set({ kapsam: "bolum", kapsamKategoriler: ["Bedroom"] }).where(oncekiler);
    assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), true, "kategori sayımı");
    await db.update(s.magazaStokBelgeleri).set({ kapsam: "tam", kapsamKategoriler: null, uygulandiAt: AN(12, 15) }).where(oncekiler);
    assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), true, "sonraki sayım");
    await db.update(s.magazaStokBelgeleri).set({ uygulandiAt: AN(12, 10) }).where(oncekiler);
    await isaretlenmez("yeniden");

    await gecis(AN(12, 13), [[c1, AN(12, 10)]]);
    await isaretlenmez("ilk sayım artık c1");
    await b.acilisOlarakIsaretle(kisi.yonetici, c1, db);
    const { rapor } = await kacak.magazaKacakOku(SUBE, "2026-12", AN(12, 24), db);
    assert.deepEqual([rapor?.sayimSayisi, rapor?.kacakToplam], [1, -20 * 50_00], "ikinci sayımın kaybı raporda");
  });

  test("işaretleme, kasanın seviyesi ne olursa olsun: denemede uygulanmış daha eski tam sayım kasanın stoğundayken sonraki sayım işaretlenmez; temiz başlangıç açar", async () => {
    const c1 = await belge({ uygulandiAt: AN(12, 10) }, [{ urunId: urun.bej, sayilan: 100, beklenen: 0, fark: 100 }]);
    const c2 = await belge({ egitim: false, uygulandiAt: AN(12, 14) }, [{ urunId: urun.bej, sayilan: 80, beklenen: 100, fark: -20 }]);
    await ozet(AN(12, 14, 10), false);
    const isaretlenmez = async (message: string) => {
      for (const seviye of [4, 3, 1, 0, null]) {
        await kasa.noteKasaStok(db, SUBE, seviye);
        assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), false, `seviye ${seviye}`);
        await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, c2, db), { message }, `seviye ${seviye}`);
      }
    };
    await isaretlenmez(magazaHata.tr.belge.acilis.isaretIlk);
    await db.update(s.magazaStokBelgeleri).set({ acilis: true }).where(eq(s.magazaStokBelgeleri.id, c1));
    await isaretlenmez(magazaHata.tr.belge.acilis.isaretVar);
    await db.update(s.magazaStokBelgeleri).set({ acilis: false }).where(eq(s.magazaStokBelgeleri.id, c1));

    // Kasa seviye 4'e geçip devri bildirdi: ilk sayım c1'dir, ikinci sayımın kaybı raporda kalır
    await kasa.noteKasaStok(db, SUBE, 4);
    await gecis(AN(12, 16), [[c1, AN(12, 10)]]);
    await b.acilisOlarakIsaretle(kisi.yonetici, c1, db);
    const { rapor } = await kacak.magazaKacakOku(SUBE, "2026-12", AN(12, 24), db);
    assert.deepEqual([rapor?.sayimSayisi, rapor?.kacakToplam, rapor?.fazlaToplam], [1, -20 * 50_00, 0]);

    // Eski sürüm denemeyi stoğu sıfırlayarak bitirdiyse ilk gerçek sayım işaretlenir
    await db.update(s.magazaStokBelgeleri).set({ acilis: false, egitim: true }).where(eq(s.magazaStokBelgeleri.id, c1));
    await kasa.noteKasaStok(db, SUBE, 3);
    await ozet(AN(12, 17), true, "deneme_bitti");
    assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), true);
  });

  test("işaretten sonra geri getirilen daha eski tam sayım: işaret kalkar ve geçmişe yazılır, kayıp rapora döner, ilk sayım işaretlenir", async () => {
    const c1 = await belge({ uygulandiAt: AN(12, 10) }, [{ urunId: urun.bej, sayilan: 100, beklenen: 0, fark: 100 }]);
    const kategori = await belge({ uygulandiAt: AN(12, 9, 12), kapsam: "bolum", kapsamKategoriler: ["Bedroom"] }, []);
    await ozet(AN(12, 12), true, "deneme_bitti");
    const c2 = await belge({ egitim: false, uygulandiAt: AN(12, 14) }, [{ urunId: urun.bej, sayilan: 80, beklenen: 0, fark: 80 }]);
    const sonraki = await belge({ uygulandiAt: AN(12, 15) }, []);
    await b.acilisOlarakIsaretle(kisi.yonetici, c2, db);
    const surumu = (await oku(c2)).surum;
    // Kategori sayımı ve sonradan uygulanan sayım işaretli sayımın yerini almaz
    await gecis(AN(12, 16), [[kategori, AN(12, 9, 12)], [sonraki, AN(12, 15)]], [], "geri_yukle");
    assert.equal((await oku(c2)).acilis, true);

    await db.delete(s.activityLog);
    for (let i = 0; i < 2; i++) await gecis(AN(12, 17), [[c1, AN(12, 10)]], [[c2, urun.bej, 100, -20]], "geri_yukle");
    assert.deepEqual([(await oku(c1)).acilis, (await oku(c2)).acilis, (await oku(c2)).surum], [false, false, surumu]);
    const kayit = await db.select({ kim: s.activityLog.userName, detail: s.activityLog.detail }).from(s.activityLog);
    assert.deepEqual(kayit, [{ kim: "AsilPOS", detail: `1 belge gerçek stok, 1 sayım satırı düzeltildi, açılış işareti kaldırıldı (daha eski tam sayım gerçek stok oldu): Sayım #${c2}` }]);
    assert.equal(await b.acilisIsaretlenebilir(kisi.yonetici, c2, SUBE, db), false);
    await b.acilisOlarakIsaretle(kisi.yonetici, c1, db);
    const { rapor } = await kacak.magazaKacakOku(SUBE, "2026-12", AN(12, 24), db);
    assert.deepEqual([rapor?.kacakToplam, rapor?.fazlaToplam], [-20 * 50_00, 0]);
    // İlk sayımın işareti sonraki geçişlerde durur
    await gecis(AN(12, 18), [[await belge({ uygulandiAt: AN(12, 16) }, []), AN(12, 16)]], [], "geri_yukle");
    assert.equal((await oku(c1)).acilis, true);
  });

  test("açılış sayımı olarak açılmış sayım, devirde gerçek olan daha eski düz sayım yüzünden düz sayıma dönmez", async () => {
    const duz = await belge({ uygulandiAt: AN(12, 10) });
    const acilis = await belge({ acilis: true, uygulandiAt: AN(12, 12) });
    await gecis(AN(12, 20), [[duz, AN(12, 10)], [acilis, AN(12, 12)]]);
    assert.deepEqual([(await oku(duz)).acilis, (await oku(acilis)).acilis], [false, true]);
  });

  test("şubede iki kasa: ikincisi bağlanıp belge çekse de konuşmayı sürdüren kasanın deneme belgeleri kalır", async () => {
    for (const kimlik of [YENI_KASA, "KASA-baglanirken-1"]) {
      await db.execute(sql`truncate magaza_stok_belgeleri cascade`);
      await db.delete(s.magazaStokOzetleri);
      await db.delete(s.integrationState).where(eq(s.integrationState.key, kasaStokKimlikKey(SUBE)));
      await baglandi(KASA, AN(12, 1));
      const sayim = await belge({ acilis: true });
      const kabul = await belge({ tur: "mal_kabul" }, [{ urunId: urun.gri, sayilan: 6 }]);
      await baglandi(kimlik, new Date());
      await new Promise((r) => setTimeout(r, 5));
      await cek(YENI_KASA);
      assert.equal(await notu(kabul), null, `${kimlik}: yalnız yeni kasa konuştu`);
      await cek(KASA);
      await ozet(new Date(), true);
      for (const id of [sayim, kabul]) assert.equal(await notu(id), KALIR, `${kimlik}: iki kasa da çalışıyor`);
      assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), false, kimlik);
      await assert.rejects(acilisAc(), { message: b.ACILIS_UYGULANMIS }, kimlik);
    }
  });

  test("denemede değişen kasa: eski kasanın deneme belgeleri kalmaz; açılış sayımı seçilir, yeni kasanın ilk sayımı işaretlenir", async () => {
    for (const kimlik of [YENI_KASA, "KASA-baglanirken-1"]) {
      await db.execute(sql`truncate magaza_stok_belgeleri cascade`);
      await db.delete(s.magazaStokOzetleri);
      await db.delete(s.integrationState).where(eq(s.integrationState.key, kasaStokKimlikKey(SUBE)));
      await baglandi(KASA, AN(12, 1));
      const sayim = await belge({ acilis: true });
      const kabul = await belge({ tur: "mal_kabul" }, [{ urunId: urun.gri, sayilan: 6 }]);
      await ozet(AN(12, 10, 12), true);
      assert.deepEqual([await notu(sayim), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [KALIR, false], kimlik);
      // Aynı kasa yeniden bağlandı, henüz bir şey bildirmedi; sonra listeyi çekti
      await baglandi("KASA-baglanirken-0", AN(12, 11));
      assert.equal(await notu(sayim), KALIR, `${kimlik}: aynı kasa olabilir`);
      await cek(KASA);
      assert.equal(await notu(sayim), KALIR, `${kimlik}: aynı kasa`);

      // Yerine başka kasa bağlandı: ilk belge çekimi yeter
      const simdi = new Date();
      await baglandi(kimlik, simdi);
      assert.equal(await notu(sayim), KALIR, `${kimlik}: yeni kasa henüz çekmedi`);
      await new Promise((r) => setTimeout(r, 5));
      await cek(YENI_KASA);
      for (const id of [sayim, kabul]) assert.equal(await notu(id), null, `${kimlik}: yeni kasada bu mal yok`);
      assert.deepEqual([await b.acilisBekleniyor(kisi.personel, SUBE, db), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [true, true], kimlik);
      const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
      assert.equal((await stokOzetiEkrani({ ...kisi.yonetici }, SUBE, {}, db)).acilisYapildi, false, kimlik);
      const acilis = await acilisAc();
      await b.belgeyiIptalEt(kisi.mudur, acilis.id, "Baştan sayılacak", db);

      // Yeni kasa gerçek kullanımda; ilk sayımı düz uygulandı
      await ozet(new Date(), false, "gun_sonu", YENI_KASA);
      for (const id of [sayim, kabul]) assert.equal(await notu(id), null, `${kimlik}: gerçek kullanım`);
      const ilk = await belge({ egitim: false, kasaKimligi: YENI_KASA, uygulandiAt: new Date() });
      await b.acilisOlarakIsaretle(kisi.yonetici, ilk, db);
      assert.equal((await oku(ilk)).acilis, true, kimlik);
    }
  });

  test("temiz başlangıcı sonraki kasanın deneme özeti unutturmaz; biten yalnız bitiren kasanın denemesidir", async () => {
    const eski = await belge({ acilis: true });
    await ozet(AN(12, 14), false, "deneme_bitti");
    assert.equal(await notu(eski), null);
    await ozet(AN(12, 15), true, "gun_sonu", YENI_KASA);
    await ozet(AN(12, 16), true);
    assert.equal(await notu(eski), null, "aynı kasanın yeni denemesi");
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), true);
    const yeni = await belge({ acilis: true, uygulandiAt: AN(12, 17) });
    assert.deepEqual([await notu(yeni), await notu(eski), await b.acilisSecilebilir(kisi.mudur, SUBE, db)], [KALIR, null, false], "bitişten sonra uygulanan kalır");
    // Şubede iki kasa: ötekinin bitişi bu kasanın belgelerini silmez
    await baglandi(KASA, AN(12, 1));
    await ozet(AN(12, 18), false, "deneme_bitti", YENI_KASA);
    assert.equal(await notu(yeni), KALIR);
  });

  test("raporlar: deneme sayımı bittiği ayda ve düzeltilmiş, deneme çıkışı onay ayında; yalnız gerçek olunca ve bir kez", async () => {
    // Kasım'ın son günü bitti, Aralık'ta onaylandı ve uygulandı; gerçek kullanım Aralık'ta
    const sayim = await belge({ sayilmayanlar: "sifirla", bittiAt: AN(11, 30), onaylandiAt: AN(12, 1), uygulandiAt: AN(12, 1, 10) }, [
      { urunId: urun.bej, sayilan: 5, beklenen: 3, fark: 2 },
      { urunId: urun.gri, sayilan: 4, beklenen: 4, fark: 0 },
    ]);
    const cikis = await belge({ tur: "cikis", onaylandiAt: AN(11, 28), uygulandiAt: AN(12, 1) }, [{ urunId: urun.tava, sayilan: 3 }]);
    const rapor = async (ay: string) => (await kacak.magazaKacakOku(SUBE, ay, AN(12, 24), db));
    const paket = async (ay: string) => (await b.ayinStokCikislari(SUBE, ay, db)).map((x) => [x.belge, x.adet, x.uygulandi]);
    assert.deepEqual([(await rapor("2026-11")).aylar, await paket("2026-11"), await paket("2026-12")], [[], [], []], "deneme sürerken raporda yok");

    const belgeler: [number, Date][] = [[sayim, AN(12, 1, 10)], [cikis, AN(12, 1)]];
    // Silinen deneme satışları: bej 1, gri 2 adetti; tava hiç sayılmadı, stoğu 2 idi ve sıfırlandı
    const duzeltmeler: [number, number, number, number][] = [[sayim, urun.bej, 4, 1], [sayim, urun.gri, 6, -2], [sayim, urun.tava, 2, -2]];
    for (let i = 0; i < 2; i++) {
      await gecis(AN(12, 20), belgeler, duzeltmeler);
      const v = await rapor("2026-11");
      assert.deepEqual(v.aylar, ["2026-11"], "bittiği ay; uygulandığı ve gerçek olduğu ay değil");
      const r = v.rapor!;
      assert.deepEqual([r.sayimSayisi, r.fazlaToplam, r.kacakToplam, r.net], [1, 50_00, -4 * 50_00, -3 * 50_00]);
      assert.deepEqual([await paket("2026-11"), await paket("2026-12")], [[[cikis, 3, true]], []]);
    }
  });

  test("notlar: seviye 3'te bekle, seviye 4'te kalır; gerçek kullanımda bildirim gelene kadar yolda, gelince gerçek olduğu an; sayana gitmez", async () => {
    const sayim = await belge();
    const kabul = await belge({ tur: "mal_kabul" }, [{ urunId: urun.gri, sayilan: 6 }]);
    for (const [seviye, beklenen] of [[null, "bekle"], [3, "bekle"], [4, KALIR]] as const) {
      await kasa.noteKasaStok(db, SUBE, seviye);
      for (const id of [sayim, kabul]) assert.equal(await notu(id), beklenen, `seviye ${seviye}`);
    }
    const an = async (id: number, k: Kisi) => (await b.sayimSonrasi(k, id, SUBE, db)).yetkili?.gercekOldu;
    assert.deepEqual([await an(sayim, kisi.mudur), (await b.belgeGetir(kisi.mudur, kabul, db)).belge.gercekOldu], [null, null]);
    // Kasa gerçek satışa başladı, devir mesajı yolda
    await ozet(new Date(), false);
    for (const id of [sayim, kabul]) assert.equal(await notu(id), "yolda");
    await kasa.noteKasaStok(db, SUBE, 3);
    assert.equal(await notu(kabul), null, "seviye 3'te gerçek kullanımın bugünkü notu");
    await kasa.noteKasaStok(db, SUBE, 4);
    await gecis(AN(12, 20), [[sayim, AN(12, 10, 11)], [kabul, AN(12, 10, 11)]]);
    for (const id of [sayim, kabul]) assert.equal(await notu(id), null);
    const iso = AN(12, 20).toISOString();
    assert.equal(await an(sayim, kisi.mudur), iso);
    assert.deepEqual((await b.belgeleriListele(kisi.mudur, SUBE, {}, db)).belgeler.map((x) => x.gercekOldu), [iso, iso]);
    assert.equal(JSON.stringify(await b.sayimSonrasi(kisi.personel, sayim, SUBE, db)).includes("gercekOldu"), false);
  });
});
