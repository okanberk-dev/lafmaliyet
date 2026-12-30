// Yöneticinin şube kapsamı, mağaza (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te, sunucu eylemleri, sayfa
// kapıları ve telefonun uçlarıyla. Bir mağazayla sınırlı yönetici (L) kendi mağazasında tam yöneticidir:
// - ürün dosyasını içe aktarır (önizle, uygula, geri al, indir), alış maliyetini yazar ve görür;
// - sayım açar, telefonla okutur, bitirir, onaylar; stok belgesini tamamlar;
// - zilinde ve telefon bildiriminde yalnız kendi mağazasının belgesi vardır.
// Öteki mağazada (mombasa) aynı eylemlerin hepsi reddedilir; ret metni o mağazanın adını ve kimliğini yazmaz, satırlar
// değişmez. Kafe şubeleriyle sınırlı yönetici (N) mağazayı hiç açamaz. Genel yönetici ve müdür bugünkü gibi.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-magaza-db.test.ts

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { DEPO_YOK } from "../src/lib/perakende/ic-depo";
import { kasaStokKey } from "../src/lib/perakende/stok-kasa";
import { hataMetni } from "../src/lib/perakende/urun-metin";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_magaza_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");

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

type Key = "ana" | "genel" | "n" | "l" | "mudur";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager"; branchId: string | null; branchScoped: boolean }> = {
  ana: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  // Kafe işletmesinin bütün şubeleri
  n: { name: "Nehir", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Tek mağaza
  l: { name: "Lale", email: "l@ornek.com", role: "admin", branchId: null, branchScoped: true },
  // Öteki mağazanın müdürü
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "mombasa", branchScoped: false },
};

const M = KAPSAM_METINLERI.tr;
const NAIROBI = "nairobi";
const MOMBASA = "mombasa";

async function dosya(satirlar: unknown[][], basliklar = ["SKU", "Barcode", "Name", "Price (KES)", "Cost (KES)", "Category"]): Promise<FormData> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(basliklar);
  for (const r of satirlar) ws.addRow(r);
  const form = new FormData();
  form.set("dosya", new File([new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer)], "supplier.xlsx"));
  return form;
}

describe("Yöneticinin şube kapsamı: mağaza", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let ice: typeof import("../src/server/actions/magaza-ice-aktarma");
  let urunEylemi: typeof import("../src/server/actions/magaza-urun");
  let sayimEylemi: typeof import("../src/server/actions/magaza-sayim");
  let dosyaEylemi: typeof import("../src/server/actions/magaza-sayim-dosya");
  let malKabulDosyaEylemi: typeof import("../src/server/actions/magaza-mal-kabul-dosya");
  let belge: typeof import("../src/server/actions/stok-belgesi");
  let depo: typeof import("../src/server/actions/magaza-depo");
  let bolum: typeof import("../src/server/actions/magaza-depo-bolumu");
  let duzeltme: typeof import("../src/server/actions/magaza-barkod-duzeltme");
  let stokKasa: typeof import("../src/server/perakende/stok-kasa");
  let dosyaIndir: typeof import("../src/server/actions/magaza-stok-ozeti");
  let veri: typeof import("../src/server/perakende/stok-belgesi");
  let katalog: typeof import("../src/server/perakende/katalog");
  let ozet: typeof import("../src/server/perakende/stok-ozeti");
  let kapi: typeof import("../src/app/panel/magaza/sayim/kapi");
  let ortak: typeof import("../src/app/panel/magaza/urunler/ortak");
  let zil: typeof import("../src/server/actions/notifications");
  let push: typeof import("../src/server/notify/magaza-belge-push");
  let olaylarRoute: typeof import("../src/app/api/magaza/sayim/olaylar/route");
  let belgeRoute: typeof import("../src/app/api/magaza/sayim/belge/route");
  let sozlukRoute: typeof import("../src/app/api/magaza/sayim/sozluk/route");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;
  const urunler = {} as Record<"nairobi" | "mombasa", number>;
  /** Öteki mağazanın açık sayımı ve onay bekleyen çıkışı */
  let mombasaSayimi = 0;
  let mombasaCikisi = 0;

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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: NAIROBI, name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: MOMBASA, name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    const kapsam = (k: Key, subeler: string[]) => db.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: ids[k], branchId })));
    await kapsam("n", ["tuzla", "marina", "online"]);
    await kapsam("l", [NAIROBI]);
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    ice = await import("../src/server/actions/magaza-ice-aktarma");
    urunEylemi = await import("../src/server/actions/magaza-urun");
    sayimEylemi = await import("../src/server/actions/magaza-sayim");
    dosyaEylemi = await import("../src/server/actions/magaza-sayim-dosya");
    malKabulDosyaEylemi = await import("../src/server/actions/magaza-mal-kabul-dosya");
    belge = await import("../src/server/actions/stok-belgesi");
    depo = await import("../src/server/actions/magaza-depo");
    bolum = await import("../src/server/actions/magaza-depo-bolumu");
    duzeltme = await import("../src/server/actions/magaza-barkod-duzeltme");
    stokKasa = await import("../src/server/perakende/stok-kasa");
    dosyaIndir = await import("../src/server/actions/magaza-stok-ozeti");
    veri = await import("../src/server/perakende/stok-belgesi");
    katalog = await import("../src/server/perakende/katalog");
    ozet = await import("../src/server/perakende/stok-ozeti");
    kapi = await import("../src/app/panel/magaza/sayim/kapi");
    ortak = await import("../src/app/panel/magaza/urunler/ortak");
    zil = await import("../src/server/actions/notifications");
    push = await import("../src/server/notify/magaza-belge-push");
    olaylarRoute = await import("../src/app/api/magaza/sayim/olaylar/route");
    belgeRoute = await import("../src/app/api/magaza/sayim/belge/route");
    sozlukRoute = await import("../src/app/api/magaza/sayim/sozluk/route");
    // Öteki mağazanın ürünü, açık sayımı ve tamamlanmayı bekleyen çıkışı
    const ana = { id: ids.ana, name: "Asıl", role: "admin" as const };
    urunler.mombasa = (await katalog.urunOlustur(ana, MOMBASA, { ad: "Mombasa towel", sku: "W-1", barkod: "8680000000099", fiyat: 100_000, alisMaliyeti: 40_000 }, db)).urun.id;
    urunler.nairobi = (await katalog.urunOlustur(ana, NAIROBI, { ad: "Nairobi towel", sku: "L-1", barkod: "8680000000013", fiyat: 200_000, alisMaliyeti: 70_000 }, db)).urun.id;
    mombasaSayimi = (await veri.belgeAc(ana, MOMBASA, { tur: "sayim", kapsam: "tam" }, db)).id;
    mombasaCikisi = (await veri.belgeAc(ana, MOMBASA, { tur: "cikis", neden: "hasar" }, db)).id;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Yeni çerez kutusunda oturum; `cerez`: seçicinin çerezi */
  const giris = async (k: Key, cerez: string | null = null) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    if (cerez !== null) jar.set(BRANCH_COOKIE, cerez);
    reqHeaders = new Headers({ "next-action": "test", host: HOST });
  };
  /** Sayfa çizimi gibi: tutucu dışarıdan kurulu (eylemler ve rotalar kendi tutucusunu kurar, sarılmadan çağrılır) */
  const sayfada = <T>(fn: () => Promise<T>) => tutucu.kisiDeposu.run({}, fn);
  const simdi = () => new Date().toISOString();
  const olay = (barkod: string, adet = 1) => ({ id: randomUUID(), barkod, adet, geriAlinan: null, bolum: null, zaman: simdi() });
  const telefon = async (rota: (r: Request) => Promise<Response>, yol: string, o: { sorgu?: Record<string, string>; govde?: unknown }) => {
    const u = new URL(`https://${HOST}${yol}`);
    for (const [a, d] of Object.entries(o.sorgu ?? {})) u.searchParams.set(a, d);
    const r = await rota(new Request(u, o.govde ? { method: "POST", headers: { origin: `https://${HOST}`, host: HOST, "content-type": "application/json" }, body: JSON.stringify(o.govde) } : { headers: { host: HOST } }));
    return { durum: r.status, metin: await r.text() };
  };
  const zarf = (k: Key, sube: string, belgeId: number, barkod: string, adet = 1) => ({ v: 1, sube, belge: belgeId, kisi: ids[k], cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: simdi(), olaylar: [olay(barkod, adet)] });
  /** Ret yanıtı öteki mağazanın adını, kimliğini ve ürününü söylemez */
  const sizmaz = (v: unknown, ad: string) => assert.doesNotMatch(typeof v === "string" ? v : JSON.stringify(v), /mombasa|Mombasa towel|W-1\b/i, ad);
  /** Öteki mağazanın bütün satırları (değişmediğini göstermek için) */
  const mombasaSatirlari = async () =>
    JSON.stringify([
      await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, MOMBASA)),
      await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.branchId, MOMBASA)).orderBy(s.magazaStokBelgeleri.id),
      await db.select().from(s.perakendeIceAktarmalar).where(eq(s.perakendeIceAktarmalar.branchId, MOMBASA)),
      await db.select().from(s.magazaStokOkutmalari),
      (await db.select().from(s.activityLog).where(eq(s.activityLog.branchId, MOMBASA))).length,
      await db.select().from(s.branchSettings).where(eq(s.branchSettings.branchId, MOMBASA)),
    ]);

  test("L kendi mağazasında ürün dosyasını içe aktarır: önizle, uygula, indir, geri al; alış maliyeti yazılır ve görünür", async () => {
    await giris("l");
    const on = await ice.magazaIceAktarmaOnizle(NAIROBI, await dosya([["NEW-1", null, "Linen duvet", 5_000, 2_100, "Bedroom"], ["L-1", null, "Nairobi towel", 2_500, 900, null]]));
    assert.ok(on.ok && on.deger.tur === "onizleme", JSON.stringify(on).slice(0, 400));
    assert.deepEqual([on.deger.sayilar.yeni, on.deger.sayilar.guncel, on.deger.sayilar.hatali], [1, 1, 0]);
    assert.equal(on.deger.dosyaNotlari.length, 0, "maliyet sütunu yöneticide okunur: not yok");
    const yeniden = await ice.magazaIceAktarmaYenidenOnizle(NAIROBI, on.deger.aktarmaId);
    assert.ok(yeniden.ok && yeniden.deger.tur === "onizleme", "yeniden önizleme");
    const uy = await ice.magazaIceAktarmaUygula(NAIROBI, on.deger.aktarmaId, yeniden.deger.planOzeti);
    assert.ok(uy.ok, JSON.stringify(uy));
    const satir = async (sku: string) => (await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.sku, sku)))[0];
    assert.deepEqual([(await satir("NEW-1")).branchId, (await satir("NEW-1")).alisMaliyeti, (await satir("L-1")).alisMaliyeti], [NAIROBI, 210_000, 90_000]);
    const [gunluk] = await db.select().from(s.activityLog).where(eq(s.activityLog.userId, ids.l)).limit(1);
    assert.equal(gunluk?.branchId, NAIROBI, "işlem geçmişi mağazanın");
    const indir = await ice.magazaIceAktarmaDosyasi(NAIROBI, "katalog", null);
    assert.ok(indir.ok && indir.deger.base64.length > 100, "bugünkü katalog iner");
    const go = await ice.magazaIceAktarmaGeriAlOnizle(NAIROBI, on.deger.aktarmaId);
    assert.ok(go.ok, JSON.stringify(go));
    assert.deepEqual([go.deger.geriDonen, go.deger.arsivlenen], [1, 1]);
    const geri = await ice.magazaIceAktarmaGeriAl(NAIROBI, on.deger.aktarmaId, go.deger.planOzeti);
    assert.ok(geri.ok, JSON.stringify(geri));
    assert.equal((await satir("L-1")).alisMaliyeti, 70_000, "maliyet eski haline döndü");
  });

  test("L ürün kartını, maliyetini ve KDV'yi kendi mağazasında yazar; Ürün bul ve stok özeti açık", async () => {
    await giris("l");
    const k = await sayfada(() => ortak.urunKapisi("katalog.yonet"));
    assert.ok(k.acik, "Ürünler açık");
    assert.equal(k.sube.id, NAIROBI);
    const u = await katalog.urunGetir(k.kisi, NAIROBI, urunler.nairobi, db);
    assert.equal(u?.alisMaliyeti, 70_000, "ürün kartında alış maliyeti");
    const yaz = await urunEylemi.magazaUrunuKaydet(NAIROBI, { id: urunler.nairobi, rev: u!.rev, alanlar: { alisMaliyeti: 75_000 } });
    assert.ok(yaz.ok, JSON.stringify(yaz));
    assert.ok((await urunEylemi.magazaKdvKaydet(NAIROBI, "A")).ok, "mağazanın KDV'si");
    assert.ok((await urunEylemi.magazaAzVarsayilaniKaydet(NAIROBI, 5)).ok, "mağazanın az kalan eşiği");
    const bul = await urunEylemi.magazaUrunBul(NAIROBI, "8680000000013");
    assert.ok(bul.ok && bul.kart?.urun.id === urunler.nairobi, "Ürün bul");
    const yer = await urunEylemi.magazaUrunYeriKaydet(NAIROBI, { urunId: urunler.nairobi, depoId: null, raflar: ["R1"] });
    assert.deepEqual(yer.ok && [yer.degisti, yer.kart.raflar?.map((y) => y.raflar)], [true, [["R1"]]], "Ürünün yeri");
    const st = await sayfada(async () => ozet.stokOzetiEkrani(kapi.stokKisisiOf(await dal.requireCan("stok.onay", "sube")), NAIROBI, {}, db));
    assert.ok(st, "stok özeti");
  });

  test("L sayım açar, telefonla okutur, bitirir, kasanın farkını onaylar; mal kabulü tamamlar", async () => {
    await giris("l");
    const ac = await sayimEylemi.magazaSayimiAc(NAIROBI, { kapsam: "tam" });
    assert.ok(ac.ok, JSON.stringify(ac));
    const g = await telefon(olaylarRoute.POST, "/api/magaza/sayim/olaylar", { govde: zarf("l", NAIROBI, ac.id, "8680000000013", 3) });
    assert.equal(g.durum, 200, g.metin);
    assert.equal(JSON.parse(g.metin).sonuclar[0].durum, "yazildi");
    const b = await telefon(belgeRoute.GET, "/api/magaza/sayim/belge", { sorgu: { sube: NAIROBI, belge: String(ac.id), cihaz: "tel-0123456789abcdef0001" } });
    assert.equal(b.durum, 200, b.metin);
    const sz = await telefon(sozlukRoute.GET, "/api/magaza/sayim/sozluk", { sorgu: { sube: NAIROBI } });
    assert.equal(sz.durum, 200, sz.metin);
    assert.match(sz.metin, /Nairobi towel/);
    sizmaz(sz.metin, "sözlük");
    const bit = await belge.stokSayiminiBitir(ac.id);
    assert.ok(bit.ok, JSON.stringify(bit));
    await veri.kasaSonucuYaz(NAIROBI, { belge: ac.id, surum: bit.data.surum, kasa: "KASA-0001-nairobi", egitim: false, satirlar: [[urunler.nairobi, 5, -2, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);

    // Onay bekleyen sayım: L'nin zilinde kendi mağazası, öteki mağazanın bekleyen çıkışı yok; telefon bildirimi de öyle
    const satirlar = await sayfada(() => zil.loadPanelNotifications());
    const magaza = satirlar.filter((x) => x.id.startsWith("magaza-"));
    assert.deepEqual(magaza.map((x) => x.id.replace(/-\d+-\d+$/, "")), [`magaza-sayim-${NAIROBI}`]);
    sizmaz(satirlar, "zil");
    const alicilar = async (o: Parameters<typeof push.magazaBelgePush>[1]) => {
      let kim: readonly number[] = [];
      await push.magazaBelgePush(db, o, async (_t, _m, opts) => ((kim = opts?.userIds ?? []), { sent: 0, removed: 0, failed: 0 }) as never);
      return kim.map((id) => (Object.keys(ids) as Key[]).find((k) => ids[k] === id)).sort();
    };
    assert.deepEqual(await alicilar({ tur: "sayim", belgeId: ac.id, subeId: NAIROBI }), ["ana", "genel", "l"]);

    await giris("l");
    const det = await belge.stokBelgesiniGetir(ac.id);
    assert.ok(det.ok, JSON.stringify(det).slice(0, 300));
    const onay = await belge.stokSayiminiOnayla(ac.id, { sayilmayanlar: "degistirme" });
    assert.ok(onay.ok, JSON.stringify(onay));
    const mk = await belge.stokBelgesiAc(NAIROBI, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "Supplier" });
    assert.ok(mk.ok, JSON.stringify(mk));
    assert.ok((await belge.stokOkutmalariGonder(mk.data.id, { cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: simdi(), olaylar: [olay("8680000000013", 2)] })).ok, "mal kabul okutması");
    const tam = await belge.stokBelgesiniTamamla(mk.data.id);
    assert.ok(tam.ok, JSON.stringify(tam));

    // Öteki mağazanın onaya düşen sayımı L'ye bildirilmez; kendi müdürüne ve bütün şubeleri gören yöneticilere gider
    await db.update(s.magazaStokBelgeleri).set({ durum: "incelemede" }).where(eq(s.magazaStokBelgeleri.id, mombasaSayimi));
    assert.deepEqual(await alicilar({ tur: "sayim", belgeId: mombasaSayimi, subeId: MOMBASA }), ["ana", "genel", "mudur"]);
    assert.deepEqual((await sayfada(() => zil.loadPanelNotifications())).filter((x) => x.id.startsWith("magaza-")), [], "L'nin bekleyeni kalmadı; öteki mağazanınki zilinde yok");
  });

  test("öteki mağaza: L ve N'nin her eylemi reddedilir, metin mağazayı söylemez, satır değişmez", async () => {
    // Mombasa'ın uygulanmış bir içe aktarması (kimliği bilinse de açılmasın)
    await giris("genel");
    const on = await ice.magazaIceAktarmaOnizle(MOMBASA, await dosya([["W-2", null, "Mombasa lamp", 900, 300, null]]));
    assert.ok(on.ok && on.deger.tur === "onizleme", "genel yönetici önizler");
    const once = await mombasaSatirlari();
    const sifir = "0".repeat(64);
    for (const k of ["l", "n"] as const) {
      await giris(k);
      const katalogRetleri: [string, { ok: boolean; metin?: string }, string][] = [
        ["önizle", await ice.magazaIceAktarmaOnizle(MOMBASA, await dosya([["W-1", null, "x", 1, 1, null]])), M.YAZIM],
        ["yeniden önizle", await ice.magazaIceAktarmaYenidenOnizle(MOMBASA, on.deger.aktarmaId), M.YAZIM],
        ["uygula", await ice.magazaIceAktarmaUygula(MOMBASA, on.deger.aktarmaId, on.deger.planOzeti), M.YAZIM],
        ["geri al önizle", await ice.magazaIceAktarmaGeriAlOnizle(MOMBASA, on.deger.aktarmaId), M.YAZIM],
        ["geri al", await ice.magazaIceAktarmaGeriAl(MOMBASA, on.deger.aktarmaId, sifir), M.YAZIM],
        ["dosya", await ice.magazaIceAktarmaDosyasi(MOMBASA, "katalog", null), M.KAYIT],
        ["ürün yaz", await urunEylemi.magazaUrunuKaydet(MOMBASA, { id: urunler.mombasa, rev: 1, alanlar: { fiyat: 1 } }), M.YAZIM],
        ["ürün aç", await urunEylemi.magazaUrununuAc(MOMBASA, "8680000000099"), M.KAYIT],
        ["arşivle", await urunEylemi.magazaUrunuArsivle(MOMBASA, urunler.mombasa, true, null), M.YAZIM],
        ["kdv", await urunEylemi.magazaKdvKaydet(MOMBASA, "A"), M.YAZIM],
        ["az kalan eşiği", await urunEylemi.magazaAzVarsayilaniKaydet(MOMBASA, 5), M.YAZIM],
        ["ürün bul", await urunEylemi.magazaUrunBul(MOMBASA, "8680000000099"), M.KAYIT],
        ["ürün kartı", await urunEylemi.magazaUrunKarti(MOMBASA, urunler.mombasa), M.KAYIT],
        ["ürün adla arama", await urunEylemi.magazaUrunAdlaBul(MOMBASA, "deneme"), M.KAYIT],
        ["ürünün yeri", await urunEylemi.magazaUrunYeriKaydet(MOMBASA, { urunId: urunler.mombasa, depoId: null, raflar: ["R1"] }), M.YAZIM],
        // Olmayan şube de aynı cümleyi alır: bir şubenin var olup olmadığı anlaşılmaz
        ["olmayan şube", await urunEylemi.magazaUrunBul("boyle-sube-yok", "1"), M.KAYIT],
      ];
      for (const [ad, r, bekle] of katalogRetleri) {
        assert.deepEqual([r.ok, r.metin], [false, bekle], `${k}: ${ad}`);
        assert.equal(hataMetni(r.metin!, "en"), bekle === M.YAZIM ? KAPSAM_METINLERI.en.YAZIM : KAPSAM_METINLERI.en.KAYIT, "İngilizce mağazada çevrilir");
      }
      const topluHedef = { ids: [urunler.mombasa] };
      for (const [ad, r] of [
        ["toplu önizle", await urunEylemi.magazaTopluOnizle(MOMBASA, topluHedef, { tur: "indirim_kaldir" })],
        ["toplu uygula", await urunEylemi.magazaTopluUygula(MOMBASA, { tur: "indirim_kaldir" }, [[urunler.mombasa, 1]])],
        ["sayım aç", await sayimEylemi.magazaSayimiAc(MOMBASA, { kapsam: "tam" })],
        ["sayım dosyaları", await dosyaEylemi.magazaSayimDosyalari(MOMBASA, mombasaSayimi)],
        ["sayım dosyası", await dosyaEylemi.magazaSayimDosyasiOnizle(MOMBASA, mombasaSayimi, await dosya([["1", "1"]]))],
        // Kendi mağazasının şubesiyle öteki mağazanın belgesi
        ["mal kabul dosyaları", await malKabulDosyaEylemi.magazaMalKabulDosyalari(MOMBASA, mombasaSayimi)],
        ["mal kabul dosyası", await malKabulDosyaEylemi.magazaMalKabulDosyasiOnizle(MOMBASA, mombasaSayimi, await dosya([["1", "1"]]))],
        ["mal kabul dosyası, karışık", await malKabulDosyaEylemi.magazaMalKabulDosyasiniGeriAl(NAIROBI, mombasaSayimi, "x")],
        ["sayım dosyası, karışık", await dosyaEylemi.magazaSayimDosyasiniGeriAl(NAIROBI, mombasaSayimi, "x")],
      ] as const) {
        assert.equal(r.ok, false, `${k}: ${ad}`);
        sizmaz(r, `${k}: ${ad}`);
      }
      // Kimliği bilinen belge hiç yokmuş gibi
      const gonderim = { cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: simdi(), olaylar: [olay("8680000000099")] };
      for (const [ad, r] of [
        ["getir", await belge.stokBelgesiniGetir(mombasaSayimi)],
        ["okut", await belge.stokOkutmalariGonder(mombasaSayimi, gonderim)],
        ["bitir", await belge.stokSayiminiBitir(mombasaSayimi)],
        ["onayla", await belge.stokSayiminiOnayla(mombasaSayimi, { sayilmayanlar: "degistirme" })],
        ["devam", await belge.stokSaymayaDevam(mombasaSayimi)],
        ["iptal", await belge.stokBelgesiniIptalEt(mombasaSayimi, "deneme nedeni")],
        ["geri çek", await belge.stokBelgesiniGeriCek(mombasaSayimi, "deneme nedeni")],
        ["tamamla", await belge.stokBelgesiniTamamla(mombasaCikisi)],
      ] as const)
        assert.deepEqual(r, { ok: false, error: veri.BELGE_YOK }, `${k}: ${ad}`);
      for (const [ad, r] of [
        ["liste", await belge.stokBelgeleriniListele(MOMBASA)],
        ["aç", await belge.stokBelgesiAc(MOMBASA, { tur: "mal_kabul", kaynakTur: "tedarikci", kaynakNo: "INV-1", tedarikciAdi: "x" })],
        ["aynı no", await belge.stokAyniBelgeNo(MOMBASA, "1")],
      ] as const)
        assert.deepEqual(r, { ok: false, error: veri.STOK_BASKA_SUBE, ...(ad === "aç" ? { kesin: true } : {}) }, `${k}: ${ad}`);
      // Telefonun uçları: başka şubenin belgesi yok sayılır; kendi şubesiyle öteki mağazanın belgesi de
      for (const [ad, r] of [
        ["olaylar", await telefon(olaylarRoute.POST, "/api/magaza/sayim/olaylar", { govde: zarf(k, MOMBASA, mombasaSayimi, "8680000000099") })],
        ["belge", await telefon(belgeRoute.GET, "/api/magaza/sayim/belge", { sorgu: { sube: MOMBASA, belge: String(mombasaSayimi), cihaz: "tel-0123456789abcdef0001" } })],
        ["sözlük", await telefon(sozlukRoute.GET, "/api/magaza/sayim/sozluk", { sorgu: { sube: MOMBASA } })],
      ] as const) {
        assert.deepEqual([r.durum, JSON.parse(r.metin).hata], [404, "belge_yok"], `${k}: ${ad}`);
        sizmaz(r.metin, `${k}: ${ad}`);
      }
    }
    await giris("l");
    const karisik = await telefon(belgeRoute.GET, "/api/magaza/sayim/belge", { sorgu: { sube: NAIROBI, belge: String(mombasaSayimi), cihaz: "tel-0123456789abcdef0001" } });
    assert.deepEqual([karisik.durum, JSON.parse(karisik.metin).hata], [404, "belge_yok"]);
    assert.equal(await mombasaSatirlari(), once, "öteki mağazada hiçbir satır değişmedi");
  });

  test("iç depolar: L kendi mağazasında depo açar, arşivler, transfer eder, listeyi indirir, sayımı açılışa çevirir; öteki mağazada ve N'de hepsi kapalı", async () => {
    const seviye = async (sube: string) => db.insert(s.integrationState).values({ key: kasaStokKey(sube), value: { seviye: 3, at: new Date().toISOString() } }).onConflictDoNothing();
    for (const sube of [NAIROBI, MOMBASA]) {
      await db.update(s.branches).set({ features: [...STOKLU, "icdepo"] }).where(eq(s.branches.id, sube));
      await seviye(sube);
      await stokKasa.kasaOzetiYaz(sube, { kasa: `KASA-0001-${sube}`, anahtar: randomUUID(), egitim: false, an: new Date(), neden: "belge", gun: null, disarida: 0, bakiyeler: [[sube === NAIROBI ? urunler.nairobi : urunler.mombasa, 4]], depoBakiyeleri: [] }, db);
    }
    await giris("genel");
    const oteki = await depo.magazaDepoKaydet(MOMBASA, { ad: "Mombasa store room", kod: null, not: null });
    assert.ok(oteki.ok, JSON.stringify(oteki));
    const otekiRaf = await bolum.magazaDepoBolumuKaydet(MOMBASA, oteki.data.id, { ad: "Mombasa shelf" });
    assert.ok(otekiRaf.ok, JSON.stringify(otekiRaf));
    const otekiFis = await belge.stokBelgesiAc(MOMBASA, { tur: "transfer", hedefDepo: oteki.data.id });
    assert.ok(otekiFis.ok, JSON.stringify(otekiFis));

    await giris("l");
    const arka = await depo.magazaDepoKaydet(NAIROBI, { ad: "Back room", kod: "BR", not: null });
    assert.ok(arka.ok, JSON.stringify(arka));
    const liste = await depo.magazaDepolariListele(NAIROBI);
    assert.deepEqual(liste.ok && liste.data.map((d) => d.ad), ["Back room"]);
    assert.ok((await depo.magazaDepoArsivle(NAIROBI, arka.data.id)).ok, "arşiv");
    assert.ok((await depo.magazaDepoGeriAl(NAIROBI, arka.data.id)).ok, "arşivden çıkar");
    const tr = await belge.stokBelgesiAc(NAIROBI, { tur: "transfer", hedefDepo: arka.data.id });
    assert.ok(tr.ok, JSON.stringify(tr));
    assert.ok((await belge.stokOkutmalariGonder(tr.data.id, { cihaz: "tel-0123456789abcdef0001", cihazAdi: null, gonderim: simdi(), olaylar: [olay("8680000000013", 2)] })).ok, "transfer okutması");
    // Deponun bölümleri: ekle, listele, okutmaların bölümünü değiştir, arşivle, geri getir
    const raf = await bolum.magazaDepoBolumuKaydet(NAIROBI, arka.data.id, { ad: "Shelf 1" });
    assert.ok(raf.ok, JSON.stringify(raf));
    const raflar = await bolum.magazaDepoBolumleriListele(NAIROBI, arka.data.id);
    assert.deepEqual(raflar.ok && raflar.data.bolumler.map((x) => x.ad), ["Shelf 1"]);
    assert.ok((await bolum.magazaOkutmaBolumuDegistir(tr.data.id, { kaynakBolumId: null }, raf.data.id)).ok, "okutmaların bölümü");
    assert.ok((await bolum.magazaOkutmaBolumuDegistir(tr.data.id, { kaynakBolumId: raf.data.id }, null)).ok, "Bölümsüz'e");
    // Mağaza'nın bölümleri: ekle, sayarken ad yaz, arşivle, geri al
    const koridor = await bolum.magazaDepoBolumuKaydet(NAIROBI, null, { ad: "Aisle 1" });
    assert.ok(koridor.ok, JSON.stringify(koridor));
    const yazilan = await bolum.magazaBolumuEkle(NAIROBI, null, "AISLE 1");
    assert.deepEqual(yazilan.ok && [yazilan.data.id, yazilan.data.durum], [koridor.data.id, "var"]);
    assert.ok((await bolum.magazaDepoBolumuArsivle(NAIROBI, null, koridor.data.id)).ok);
    assert.ok((await bolum.magazaDepoBolumuGeriAl(NAIROBI, null, koridor.data.id)).ok);
    // Bölümler arası taşıma: kendi deposunda; stoğu olmayan üründe ret kesindir (hiçbir şey yazılmadı)
    const icinde = await bolum.magazaBolumdekiler(NAIROBI, arka.data.id, null);
    assert.ok(icinde.ok, JSON.stringify(icinde));
    const [kendi, baska] = await Promise.all([urunler.nairobi, urunler.mombasa].map((id) => bolum.magazaBolumdekiler(NAIROBI, arka.data.id, null, id)));
    assert.deepEqual([kendi.ok && kendi.data.urun?.id, baska.ok && baska.data.urun], [urunler.nairobi, null], "öteki mağazanın ürünü yok sayılır");
    const TASI = (depoId: number, hedefBolumId: number, urunId: number) => ({ islemId: randomUUID(), depoId, kaynakBolumId: null, hedefBolumId, satirlar: [{ urunId, adet: 1 }] });
    const tasinmaz = await bolum.magazaBolumTasi(NAIROBI, TASI(arka.data.id, raf.data.id, urunler.nairobi));
    assert.deepEqual([tasinmaz.ok, tasinmaz.kesin], [false, true], JSON.stringify(tasinmaz));
    assert.ok((await bolum.magazaDepoBolumuArsivle(NAIROBI, arka.data.id, raf.data.id)).ok, "bölüm arşivi");
    assert.ok((await bolum.magazaDepoBolumuGeriAl(NAIROBI, arka.data.id, raf.data.id)).ok, "bölüm geri");
    assert.ok((await belge.stokBelgesiniTamamla(tr.data.id)).ok, "transfer tamam");
    assert.deepEqual(await belge.stokBelgesiAc(NAIROBI, { tur: "transfer", hedefDepo: oteki.data.id }), { ok: false, error: DEPO_YOK, kesin: true }, "öteki mağazanın deposu yok sayılır");
    const indir = await dosyaIndir.magazaStokOzetiDosyasi(NAIROBI, { yer: String(arka.data.id) });
    assert.ok(indir.ok && indir.deger.base64.length > 100, JSON.stringify(indir).slice(0, 200));

    // Yukarıda onaylanan ve kasaya henüz inmemiş sayım geri çekilir (mağazada tek açık sayım olur)
    const [onayli] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, NAIROBI), eq(s.magazaStokBelgeleri.tur, "sayim")));
    const cek = await belge.stokBelgesiniGeriCek(onayli.id, "yeniden sayılacak");
    assert.ok(cek.ok, JSON.stringify(cek));
    const sayim = await sayimEylemi.magazaSayimiAc(NAIROBI, { kapsam: "tam" });
    assert.ok(sayim.ok, JSON.stringify(sayim));
    const cevir = await belge.stokSayiminiAcilisaCevir(sayim.id);
    assert.ok(cevir.ok, JSON.stringify(cevir));
    assert.equal((await db.select({ acilis: s.magazaStokBelgeleri.acilis }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, sayim.id)))[0].acilis, true);

    const otekiBolumler = () => db.select().from(s.magazaDepoBolumleri).where(eq(s.magazaDepoBolumleri.branchId, MOMBASA));
    const bolumOnce = JSON.stringify(await otekiBolumler());
    const once = JSON.stringify([await mombasaSatirlari(), await db.select().from(s.magazaDepolari).where(eq(s.magazaDepolari.branchId, MOMBASA))]);
    for (const k of ["l", "n"] as const) {
      await giris(k);
      for (const [ad, r] of [
        ["listele", await depo.magazaDepolariListele(MOMBASA)],
        ["kaydet", await depo.magazaDepoKaydet(MOMBASA, { ad: "x", kod: null, not: null })],
        ["arşivle", await depo.magazaDepoArsivle(MOMBASA, oteki.data.id)],
        ["geri al", await depo.magazaDepoGeriAl(MOMBASA, oteki.data.id)],
        ["transfer", await belge.stokBelgesiAc(MOMBASA, { tur: "transfer", hedefDepo: oteki.data.id })],
        ["bölümleri listele", await bolum.magazaDepoBolumleriListele(MOMBASA, oteki.data.id)],
        ["bölüm kaydet", await bolum.magazaDepoBolumuKaydet(MOMBASA, oteki.data.id, { ad: "x" })],
        ["bölüm arşivle", await bolum.magazaDepoBolumuArsivle(MOMBASA, oteki.data.id, otekiRaf.data.id)],
        ["bölüm geri al", await bolum.magazaDepoBolumuGeriAl(MOMBASA, oteki.data.id, otekiRaf.data.id)],
        ["bölümdekiler", await bolum.magazaBolumdekiler(MOMBASA, oteki.data.id, otekiRaf.data.id)],
        ["birden çok bölüm", await bolum.magazaDepoBolumleriniEkle(MOMBASA, oteki.data.id, { adlar: ["x", "y"] })],
        ["mağazanın bölümü", await bolum.magazaDepoBolumuKaydet(MOMBASA, null, { ad: "x" })],
        ["mağazaya birden çok bölüm", await bolum.magazaDepoBolumleriniEkle(MOMBASA, null, { adlar: ["x", "y"] })],
        ["taşımada ara", await bolum.magazaTasimadaAra(MOMBASA, "towel")],
        ["geçmiş taşımalar", await bolum.magazaBolumTasimalari(MOMBASA, oteki.data.id)],
        ["geçmiş taşımanın ürünleri", await bolum.magazaBolumTasimasininUrunleri(MOMBASA, 1)],
      ] as const)
        assert.deepEqual(r, { ok: false, error: veri.STOK_BASKA_SUBE, ...(ad === "transfer" ? { kesin: true } : {}) }, `${k}: ${ad}`);
      assert.deepEqual(await bolum.magazaBolumuEkle(MOMBASA, null, "x"), { ok: false, error: veri.STOK_BASKA_SUBE, kesin: true }, `${k}: sayarken ad`);
      assert.deepEqual(await bolum.magazaBolumTasi(MOMBASA, TASI(oteki.data.id, otekiRaf.data.id, urunler.mombasa)), { ok: false, error: veri.STOK_BASKA_SUBE, kesin: true }, `${k}: bölümler arası taşıma`);
      for (const r of [await urunEylemi.magazaRafNotlari(mombasaSayimi), await urunEylemi.magazaRafNotlariniTasi(mombasaSayimi, [urunler.mombasa]), await urunEylemi.magazaSayimRafNotlari(mombasaSayimi), await urunEylemi.magazaSayimRafNotunuDegistir(mombasaSayimi, { eski: "R1", yeni: "R2", urunIds: [urunler.mombasa] })]) assert.deepEqual([r.ok, "metin" in r && r.metin], [false, veri.BELGE_YOK], `${k}: raf notları`);
      assert.deepEqual(await belge.stokSayiminiAcilisaCevir(mombasaSayimi), { ok: false, error: veri.BELGE_YOK }, `${k}: açılışa çevir`);
      assert.deepEqual(await belge.stokSayiminiAcilisIsaretle(mombasaSayimi), { ok: false, error: veri.BELGE_YOK }, `${k}: açılış işareti`);
      assert.deepEqual(await bolum.magazaOkutmaBolumuDegistir(otekiFis.data.id, { kaynakBolumId: null }, otekiRaf.data.id), { ok: false, error: veri.BELGE_YOK }, `${k}: okutmaların bölümü`);
      for (const [ad, r] of [
        ["ürün arama", await duzeltme.magazaDuzeltmeUrunleri(otekiFis.data.id, "8680000000099")],
        ["yanlış ürün", await duzeltme.magazaDuzeltmeKaynagi(otekiFis.data.id, urunler.mombasa)],
        ["önizleme", await duzeltme.magazaBarkodDuzeltmesiniOnizle(otekiFis.data.id, { kod: "KOLI-1", urunId: urunler.mombasa })],
        ["düzeltme", await duzeltme.magazaBarkoduDuzelt(otekiFis.data.id, { id: randomUUID(), kod: "KOLI-1", urunId: urunler.mombasa, okutma: 1, adet: 1 })],
        ["geri alma", await duzeltme.magazaBarkodDuzeltmesiniGeriAl(otekiFis.data.id, { duzeltmeId: randomUUID(), id: randomUUID() })],
      ] as const)
        assert.deepEqual([r.ok, !r.ok && r.error], [false, veri.BELGE_YOK], `${k}: barkod düzeltme, ${ad}`);
      const d = await dosyaIndir.magazaStokOzetiDosyasi(MOMBASA, {});
      assert.equal(d.ok, false, `${k}: stok listesi`);
      sizmaz(d, `${k}: stok listesi`);
    }
    await giris("l");
    // Kendi mağazasının kapısından öteki mağazanın deposu düzenlenmez
    assert.deepEqual(await depo.magazaDepoArsivle(NAIROBI, oteki.data.id), { ok: false, error: DEPO_YOK });
    assert.equal(JSON.stringify([await mombasaSatirlari(), await db.select().from(s.magazaDepolari).where(eq(s.magazaDepolari.branchId, MOMBASA))]), once, "öteki mağazada hiçbir satır değişmedi");
    assert.equal((await bolum.magazaDepoBolumleriListele(NAIROBI, oteki.data.id)).ok, false, "öteki mağazanın deposu yok sayılır");
    assert.equal((await bolum.magazaDepoBolumleriniEkle(NAIROBI, oteki.data.id, { adlar: ["x"] })).ok, false, "öteki mağazanın deposuna bölüm açılmaz");
    assert.equal((await bolum.magazaBolumTasimalari(NAIROBI, oteki.data.id)).ok, false, "öteki mağazanın geçmişi yok sayılır");
    assert.deepEqual(await bolum.magazaBolumTasi(NAIROBI, TASI(oteki.data.id, otekiRaf.data.id, urunler.mombasa)), { ok: false, error: DEPO_YOK, kesin: true }, "öteki mağazanın deposuna taşınmaz");
    assert.equal(JSON.stringify(await otekiBolumler()), bolumOnce, "öteki mağazanın bölümleri değişmedi");
  });

  test("sayfa kapısı: L'de çerez ne olursa olsun kendi mağazası; N'de kafe kapısı; genel yönetici ve müdür bugünkü gibi", async () => {
    const ac = async (k: Key, cerez: string | null) => {
      await giris(k, cerez);
      const r = await sayfada(() => kapi.magazaKapisi("stok.say"));
      return r.acik ? r.sube.id : r.neden;
    };
    for (const c of [null, ALL_BRANCHES, MOMBASA, "tuzla"]) assert.equal(await ac("l", c), NAIROBI, `l · ${c}`);
    for (const c of [null, ALL_BRANCHES, MOMBASA, NAIROBI]) assert.equal(await ac("n", c), "tumu", `n · ${c}`);
    assert.equal(await ac("n", "tuzla"), "kafe");
    assert.deepEqual([await ac("genel", null), await ac("genel", MOMBASA), await ac("genel", NAIROBI)], ["tumu", MOMBASA, NAIROBI]);
    assert.equal(await ac("mudur", NAIROBI), MOMBASA);
  });

  test("kişi nesnesi kapsamı taşımasa da isteğin oturumu geçer; genel yönetici ve istek dışı bugünkü gibi", async () => {
    // Kapsam alanı düşmüş yönetici kişisi (elle kurulmuş nesne)
    const eksik = { id: ids.l, name: "Lale", role: "admin" as const, branchId: null };
    await giris("l");
    await assert.rejects(
      sayfada(async () => {
        await dal.requireCan("katalog.yonet", "sube");
        return katalog.katalogListele(eksik, MOMBASA, {}, db);
      }),
      { message: M.KAYIT },
    );
    assert.equal((await katalog.katalogListele({ ...eksik, id: ids.genel }, MOMBASA, {}, db)).toplam, 1, "istek dışında kapsam yok");
    await giris("genel");
    const bul = await urunEylemi.magazaUrunBul(MOMBASA, "8680000000099");
    assert.ok(bul.ok && bul.kart?.urun.id === urunler.mombasa, "genel yönetici öteki mağazayı açar");
    // Başka mağazanın müdürü: bugünkü cümle (şubelerin adıyla), sınırlı yöneticinin cümlesi değil
    await giris("mudur");
    const r = await urunEylemi.magazaUrunBul(NAIROBI, "8680000000013");
    assert.equal(r.ok ? "" : r.metin, "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde");
  });
});
