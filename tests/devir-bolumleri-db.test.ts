// Denemenin devrinde depo bölümleri (docs/MAGAZA-STOK.md › Depo bölümleri), gerçek Postgres'te. Ölçü canlı mağazadır: aynı belgeler
// aynı sırayla bir mağazada gerçek, öbüründe deneme kipinde girilir (kasa ikisinde de aynı benzetim); denemenin devrinden sonra
// iki mağazanın bölüm defteri belge, bölüm ve ürün başına aynıdır, bölümler + Bölümsüz deponun kasadaki miktarıdır.
// - mal kabul, bölüm bölüm sayım, transferin iki yönü, adlı bölümden çıkış, reddedilen ve uygulanmayan satır, sayım sürerken giren
//   ve çıkan mal, sıfırlama; rastgele belge dizileri; mesajın parçaları her sırada;
// - yinelenen ve iki istekle birden gelen mesaj, devirden sonraki gerçek belgeler, arşivdeki bölüm, geri getirmenin düzeltmesi;
// - devrin dışındaki belgenin bölümlerine yazdığı ya da malını aldığı, saydığı depo ayrılmaz ve bir satır düşer; hata devri geri almaz; onaydan sonra gelen okutma katılmaz.
//
// DEVIR_BOLUMLERI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/devir-bolumleri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, asc, eq, gt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { GecisGovdesi } from "../src/lib/perakende/stok-kasa";
import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";

const SERVER_URL = process.env.DEVIR_BOLUMLERI_TEST_DATABASE_URL;
const DB_NAME = `lm_devir_bolumleri_${process.pid}`;
const KASA = "KASA-ornek-A1";
const KASA_B = "KASA-ornek-B2";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };
const SUBELER = ["canli", "deneme"] as const;
type Sube = (typeof SUBELER)[number];
type DB = import("../src/server/db").DB;

const TAM_AYRILMADI = "Deneme malları bölümlere tam ayrılmadı";
const URUNLER = ["bej", "gri", "havlu"] as const;
type Urun = (typeof URUNLER)[number];
type Depo = "arka" | "ust";
/** Yer: `null` Mağaza. Bölüm: `null` bölümsüz okutma */
type Bolum = "A1" | "A2" | "U1" | "M1" | "M2" | null;
type Okutma = [Urun, number, Bolum];
type Adim =
  | { tur: "mal_kabul" | "cikis"; yer: Depo | null; okut: Okutma[]; uygulanmayan?: Urun[] }
  | { tur: "transfer"; yer: Depo | null; hedef: Depo | null; okut: Okutma[] }
  | { tur: "sayim"; yer: Depo | null; okut: Okutma[]; ret?: Urun[]; karar?: "sifirla" | "degistirme"; kategori?: boolean; arada?: Adim[] };

const mk = (yer: Depo | null, ...okut: Okutma[]): Adim => ({ tur: "mal_kabul", yer, okut });
const cik = (yer: Depo | null, ...okut: Okutma[]): Adim => ({ tur: "cikis", yer, okut });
const tr = (yer: Depo | null, hedef: Depo | null, ...okut: Okutma[]): Adim => ({ tur: "transfer", yer, hedef, okut });
const say = (yer: Depo | null, okut: Okutma[], ek: Partial<Extract<Adim, { tur: "sayim" }>> = {}): Adim => ({ tur: "sayim", yer, okut, ...ek });

describe("denemenin devrinde depo bölümleri, veritabanında", { skip: !SERVER_URL && "DEVIR_BOLUMLERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let y: typeof import("../src/server/perakende/depo-bolumu");
  let devir: typeof import("../src/server/perakende/stok-devir");
  let ana: import("../src/server/perakende/stok-belgesi").StokKisisi;
  const urun = {} as Record<Sube, Record<Urun, number>>;
  const depo = {} as Record<Sube, Record<Depo, number>>;
  const bolum = {} as Record<Sube, Record<NonNullable<Bolum>, number>>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "devir-bolumleri-testi-icin-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(SUBELER.map((id, i) => ({ id, name: id, sortOrder: 4 + i, ...MAGAZA })));
    const [{ id }] = await db.insert(s.users).values({ name: "Asıl", email: "asil@ornek.com", role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id });
    ana = { id, name: "Asıl", role: "admin", branchId: null };
    const k = await import("../src/server/perakende/katalog");
    const d = await import("../src/server/perakende/ic-depo");
    b = await import("../src/server/perakende/stok-belgesi");
    y = await import("../src/server/perakende/depo-bolumu");
    devir = await import("../src/server/perakende/stok-devir");
    for (const sube of SUBELER) {
      await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: 3, at: new Date().toISOString() })}::jsonb)`);
      const yeni = async (ad: string, barkod: string, kategoriYolu: string) => (await k.urunOlustur(ana, sube, { ad, barkod, kategoriYolu, fiyat: 1_990_00 })).urun.id;
      urun[sube] = { bej: await yeni("Duvet Cover Beige", "8680000000013", "Bedroom"), gri: await yeni("Duvet Cover Grey", "8680000000020", "Bedroom"), havlu: await yeni("Towel White", "8680000000037", "Bath") };
      depo[sube] = { arka: (await d.depoKaydet(ana, sube, { ad: "Arka depo" }, db)).id, ust: (await d.depoKaydet(ana, sube, { ad: "Üst kat" }, db)).id };
      const raf = async (yer: Depo | null, ad: string) => (await y.bolumKaydet(ana, sube, yer && depo[sube][yer], { ad }, db)).id;
      bolum[sube] = { A1: await raf("arka", "A1"), A2: await raf("arka", "A2"), U1: await raf("ust", "U1"), M1: await raf(null, "M1"), M2: await raf(null, "M2") };
    }
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Yalnız bu testin geçici veritabanında */
  const temizle = async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_stok_bolum_hareketleri cascade`);
    // Devrin anı her testte aynıdır: önceki testin satırı bu testinkini yinelenen saydırırdı
    await db.delete(s.activityLog).where(eq(s.activityLog.action, TAM_AYRILMADI));
    kasada.clear();
  };
  beforeEach(temizle);

  // ---- Kasanın benzetimi: "şube:yer:ürün" → miktar; deneme kipinde de aynı defter
  const kasada = new Map<string, number>();
  const miktar = (sube: Sube, yer: Depo | null, u: Urun) => kasada.get(`${sube}:${yer}:${u}`) ?? 0;
  const ekle = (sube: Sube, yer: Depo | null, u: Urun, n: number) => kasada.set(`${sube}:${yer}:${u}`, miktar(sube, yer, u) + n);
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const adi = (sube: Sube, id: number) => URUNLER.find((u) => urun[sube][u] === id)!;
  const okut = async (sube: Sube, belge: number, [u, adet, raf]: Okutma) => {
    const an = new Date().toISOString();
    const r = await b.okutmalariYaz(ana, belge, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: [{ id: randomUUID(), zaman: an, adet, urunId: urun[sube][u], bolumId: raf ? bolum[sube][raf] : null }] }, db);
    assert.equal(r.yazilan, 1, JSON.stringify(r));
  };
  type Bildirim = Parameters<typeof b.kasaUygulandiYaz>[1];
  /** Adımı girer ve kasada uygular; dönen: girilen belgeler, uygulama sırasıyla. `yolda`: `uygulandi` bildirimleri buraya düşer */
  const gir = async (sube: Sube, a: Adim, egitim: boolean, yolda?: Bildirim[]): Promise<number[]> => {
    const yer = a.yer === null ? null : depo[sube][a.yer];
    const bildir = async (belge: number, satirlar: [Urun, number, number?][], uygulanmayan: Urun[] = []) => {
      const cift = satirlar.flatMap(([u]) => [a.yer, ...(a.tur === "transfer" ? [a.hedef] : [])].filter((x): x is Depo => x !== null).map((x) => [depo[sube][x], urun[sube][u], miktar(sube, x, u)] as [number, number, number]));
      const g: Bildirim = { belge, surum: (await belgeOku(belge)).surum, kasa: KASA, egitim, an: new Date(), uygulanan: satirlar.map(([u, n]) => [urun[sube][u], n]), uygulanmayan: uygulanmayan.map((u) => [urun[sube][u], "urun_yok"]), depoBakiyeleri: cift, anahtar: randomUUID() };
      if (yolda) yolda.push(g);
      else await b.kasaUygulandiYaz(sube, g, db);
    };
    if (a.tur !== "sayim") {
      const { id } = await b.belgeAc(ana, sube, a.tur === "transfer" ? { tur: a.tur, depo: yer, hedefDepo: a.hedef === null ? null : depo[sube][a.hedef] } : a.tur === "cikis" ? { tur: a.tur, neden: "hasar", depo: yer } : { tur: a.tur, kaynakTur: "duzeltme", not: "Raf", depo: yer }, db);
      for (const o of a.okut) await okut(sube, id, o);
      await b.belgeyiTamamla(ana, id, db);
      const haric = a.tur === "transfer" ? [] : (a.uygulanmayan ?? []);
      const adet = new Map<Urun, number>();
      for (const [u, n] of a.okut) if (!haric.includes(u)) adet.set(u, (adet.get(u) ?? 0) + n);
      for (const [u, n] of adet) {
        ekle(sube, a.yer, u, a.tur === "mal_kabul" ? n : -n);
        if (a.tur === "transfer") ekle(sube, a.hedef, u, n);
      }
      await bildir(id, [...adet], haric.filter((u) => a.okut.some(([x]) => x === u)));
      return [id];
    }
    const { id } = await b.belgeAc(ana, sube, { tur: "sayim", ...(a.kategori ? { kapsam: "bolum" as const, kategoriler: ["Bedroom"] } : { kapsam: "tam" as const }), depo: yer }, db);
    // Kasanın beklediği: ürünün ilk okutmasındaki miktar; sayılmayanda bitiş anındaki
    const beklenen = new Map<Urun, number>();
    const sayilan = new Map<Urun, number>();
    for (const o of a.okut) {
      if (!beklenen.has(o[0])) beklenen.set(o[0], miktar(sube, a.yer, o[0]));
      sayilan.set(o[0], (sayilan.get(o[0]) ?? 0) + o[1]);
      await okut(sube, id, o);
    }
    const once: number[] = [];
    for (const x of a.arada ?? []) once.push(...(await gir(sube, x, egitim, yolda)));
    const { surum } = await b.sayimiBitir(ana, id, db);
    const sayilmayan = URUNLER.filter((u) => !sayilan.has(u) && (!a.kategori || u !== "havlu") && miktar(sube, a.yer, u) !== 0).map((u) => [u, miktar(sube, a.yer, u)] as const);
    await b.kasaSonucuYaz(sube, { belge: id, surum, kasa: KASA, egitim, satirlar: [...sayilan].map(([u, n]) => [urun[sube][u], beklenen.get(u)!, n - beklenen.get(u)!, 0]), sayilmayanlar: sayilmayan.map(([u, n]) => [urun[sube][u], n]), kasadaYok: [], disarida: 0 }, db);
    for (const u of a.ret ?? []) await db.update(s.magazaStokBelgeSatirlari).set({ karar: "ret" }).where(and(eq(s.magazaStokBelgeSatirlari.belgeId, id), eq(s.magazaStokBelgeSatirlari.urunId, urun[sube][u])));
    await b.sayimiOnayla(ana, id, await bakilmisOnay(b, ana, id, a.karar ?? "degistirme", db), db);
    const farklar: [Urun, number][] = [...sayilan].filter(([u]) => !a.ret?.includes(u)).map(([u, n]) => [u, n - beklenen.get(u)!]);
    if (a.karar === "sifirla") farklar.push(...sayilmayan.map(([u, n]) => [u, -n] as [Urun, number]));
    for (const [u, n] of farklar) ekle(sube, a.yer, u, n);
    await bildir(id, farklar);
    return [...once, id];
  };
  const girHepsi = async (sube: Sube, adimlar: readonly Adim[], egitim: boolean, yolda?: Bildirim[]) => {
    const ids: number[] = [];
    for (const a of adimlar) ids.push(...(await gir(sube, a, egitim, yolda)));
    return ids;
  };

  // ---- Devir
  const AN = new Date(Date.now() - 1000);
  const mesaj = (belgeler: { id: number; an: Date }[], ek: Partial<GecisGovdesi> = {}) =>
    ({ v: 4, sube: "deneme", kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: AN, neden: "deneme_bitti", belgeler: belgeler.map((x) => [x.id, x.an, []]), duzeltmeler: [], ...ek }) as unknown as GecisGovdesi;
  const anli = async (ids: readonly number[]) => Promise.all(ids.map(async (id) => ({ id, an: (await belgeOku(id)).uygulandiAt ?? new Date() })));
  const gecis = (g: GecisGovdesi) => devir.gecisiIsle("deneme", g, db);
  /** Devirden önceki hâl: aynı belgeler başka bölünüşle yeniden devralınsın */
  const denemeyeDondur = async () => {
    await db.delete(s.magazaStokBolumHareketleri).where(eq(s.magazaStokBolumHareketleri.branchId, "deneme"));
    await db.update(s.magazaStokBelgeleri).set({ egitim: true, gercekOlduAt: null, kasaBildirimleri: {} }).where(eq(s.magazaStokBelgeleri.branchId, "deneme"));
  };

  /** Bölüm defteri: belgenin sırası, bölüm, ürün, miktar */
  const defter = async (sube: Sube, ids: readonly number[]) => {
    const h = s.magazaStokBolumHareketleri;
    const t = s.magazaDepoBolumleri;
    const rows = await db.select({ belge: h.belgeId, ad: t.ad, urunId: h.urunId, n: h.miktar }).from(h).innerJoin(t, eq(t.id, h.bolumId)).where(eq(h.branchId, sube));
    return rows.map((r) => `${ids.indexOf(r.belge!)} ${r.ad} ${adi(sube, r.urunId)} ${r.n}`).sort();
  };
  /** Deponun bölümleri, "yok" Bölümsüz: kasanın miktarından */
  const dagilim = async (sube: Sube, yer: Depo, u: Urun): Promise<Record<string, number>> => {
    const m = (await y.bolumBakiyeleri(db, sube, { depoIds: [depo[sube][yer]], urunIds: [urun[sube][u]] })).get(depo[sube][yer])?.get(urun[sube][u]) ?? new Map<number, number>();
    const out: Record<string, number> = {};
    let kalan = miktar(sube, yer, u);
    for (const ad of ["A1", "A2", "U1"] as const) {
      const n = m.get(bolum[sube][ad]);
      if (n === undefined) continue;
      assert.ok(n > 0, "bölüm eksi olmaz");
      out[ad] = n;
      kalan -= n;
    }
    return kalan ? { ...out, yok: kalan } : out;
  };
  const sonGecmis = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id))).at(-1)?.id ?? 0;
  const gecmis = async (id: number) => (await db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).where(gt(s.activityLog.id, id)).orderBy(asc(s.activityLog.id)));

  /** Ayrılmayan deponun satırları */
  const ayrilmayanlar = async (id: number) => (await gecmis(id)).filter((x) => x.action === TAM_AYRILMADI).map((x) => x.detail ?? "");

  /** Aynı adımlar iki mağazada; `bolunusler`: devrin parçaları (belgelerin sıra numaraları), her biri baştan */
  const karsilastir = async (adimlar: readonly Adim[], bolunusler: readonly (readonly (readonly number[])[])[], ne = "") => {
    const canli = await girHepsi("canli", adimlar, false);
    const deneme = await girHepsi("deneme", adimlar, true);
    const beklenen = await defter("canli", canli);
    assert.deepEqual(await defter("deneme", deneme), [], "denemede bölümlere yazılmaz");
    const belgeler = await anli(deneme);
    for (const parcalar of [[deneme.map((_, i) => i)], ...bolunusler]) {
      await denemeyeDondur();
      for (const p of parcalar) assert.equal((await gecis(mesaj(p.map((i) => belgeler[i])))).gercek, p.length);
      assert.deepEqual(await defter("deneme", deneme), beklenen, `${ne} ${JSON.stringify(parcalar)}`);
    }
    for (const yer of ["arka", "ust"] as const) for (const u of URUNLER) assert.deepEqual(await dagilim("deneme", yer, u), await dagilim("canli", yer, u));
    return { deneme, beklenen, belgeler };
  };

  test("her belge türü canlı mağazadakiyle aynı ayrılır; mesaj bölünse ve parçalar ters gelse de", async () => {
    const adimlar: Adim[] = [
      mk("arka", ["bej", 10, "A1"], ["bej", 2, null], ["gri", 6, "A2"], ["havlu", 4, "A1"]),
      { ...mk("arka", ["gri", 5, "A1"], ["havlu", 3, "A2"]), uygulanmayan: ["gri"] } as Adim,
      tr(null, "ust", ["bej", 7, "U1"], ["gri", 3, null]),
      tr("arka", null, ["bej", 4, "A1"]),
      // Bölümü söylenmeden alınan: önce Bölümsüz'den, yetmeyince tek bölümden (deponun o anki miktarı gerekir)
      cik("arka", ["bej", 5, null]),
      cik("arka", ["gri", 9, "A2"]),
      tr("ust", "arka", ["bej", 6, "A2"]),
      say("arka", [["bej", 3, "A1"], ["bej", 5, "A2"], ["gri", 2, "A1"], ["havlu", 1, null]], { ret: ["gri"], arada: [mk("arka", ["bej", 2, "A2"]), cik("arka", ["havlu", 1, "A1"])] }),
      mk("ust", ["havlu", 5, "U1"], ["gri", 2, "U1"]),
      say("ust", [["bej", 1, "U1"]], { karar: "sifirla", kategori: true }),
      cik("ust", ["havlu", 2, null]),
    ];
    const n = 13;
    const hepsi = Array.from({ length: n }, (_, i) => i);
    const { deneme, beklenen, belgeler } = await karsilastir(adimlar, [hepsi.map((i) => [i]), hepsi.map((i) => [n - 1 - i]), [hepsi.filter((i) => i % 2), hepsi.filter((i) => !(i % 2))], [hepsi.slice(7), hepsi.slice(0, 7)]]);
    assert.equal(deneme.length, n);
    assert.ok(beklenen.length > 12, "karşılaştırılacak satır var");
    assert.deepEqual(await dagilim("deneme", "ust", "havlu"), { U1: 3 });

    // Aynı içerik başka anahtarla ve öbür kasa olarak: satır eklenmez, geçmişe satır düşmez
    const once = JSON.stringify(await db.select().from(s.magazaStokBolumHareketleri));
    const ilk = await sonGecmis();
    await gecis(mesaj(belgeler));
    await gecis(mesaj(belgeler, { an: new Date(AN.getTime() + 500) }));
    assert.deepEqual((await gecis(mesaj(belgeler, { kasa: KASA_B }))).baskaKasa.length, n);
    assert.equal(JSON.stringify(await db.select().from(s.magazaStokBolumHareketleri)), once);
    assert.deepEqual(await gecmis(ilk), []);
  });

  test("sayımdan sonra uygulanan çıkış sayımın ayrımına karışmaz: adedini bir kez, kendi belgesiyle düşer", async () => {
    // Mal A1'den A2'ye taşınmış, sayım sürerken A1'den çıkış yapılmış: bölümler deponun miktarını aşar, panel tahmin etmez
    await karsilastir([mk("arka", ["bej", 5, "A1"]), say("arka", [["bej", 4, "A2"]], { arada: [cik("arka", ["bej", 2, "A1"])] }), cik("arka", ["bej", 1, null])], [[[3], [2], [1], [0]]]);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A2: 3, yok: -2 });
  });

  test("rastgele belge dizileri: devirdeki ayrım canlı mağazanınkidir, parçalar hangi sırada gelirse gelsin", async () => {
    let tohum = 20261224;
    const r = (n: number) => {
      tohum = (Math.imul(tohum, 1103515245) + 12345) & 0x7fffffff;
      return (tohum >> 8) % n;
    };
    const RAFLAR: Record<Depo, Bolum[]> = { arka: ["A1", "A2", null], ust: ["U1", null] };
    const okutmalar = (yer: Depo, enCok: number): Okutma[] => Array.from({ length: 1 + r(3) }, () => [URUNLER[r(3)], 1 + r(enCok), RAFLAR[yer][r(RAFLAR[yer].length)]]);
    const mal = (): Adim => {
      const yer = r(3) ? "arka" : "ust";
      const oteki = yer === "arka" ? "ust" : "arka";
      return [() => mk(yer, ...okutmalar(yer, 9)), () => cik(yer, ...okutmalar(yer, 5)), () => tr(null, yer, ...okutmalar(yer, 6)), () => tr(yer, null, ...okutmalar(yer, 4)), () => tr(oteki, yer, ...okutmalar(yer, 4))][r(5)]();
    };
    for (let tur = 0; tur < 8; tur++) {
      await temizle();
      const adimlar: Adim[] = [mk("arka", ["bej", 12, "A1"], ["gri", 8, null], ["havlu", 9, "A2"]), mk("ust", ["bej", 5, "U1"], ["gri", 5, null])];
      while (adimlar.length < 8) {
        if (r(3)) adimlar.push(mal());
        else {
          const yer = r(3) ? "arka" : "ust";
          adimlar.push(say(yer, okutmalar(yer, 8), { karar: r(2) ? "sifirla" : "degistirme", kategori: r(4) === 0, arada: Array.from({ length: r(3) }, mal) }));
        }
      }
      const n = adimlar.reduce((t, a) => t + 1 + (a.tur === "sayim" ? (a.arada?.length ?? 0) : 0), 0);
      const parcaOf = Array.from({ length: n }, () => r(3));
      const parcalar = [2, 0, 1].map((p) => parcaOf.flatMap((x, i) => (x === p ? [i] : []))).filter((p) => p.length);
      await karsilastir(adimlar, [parcalar, [...parcalar].reverse()], `dizi ${tur}`);
    }
  });

  test("devirden sonraki gerçek belgeler bölümlerine yazılır; yinelenen ve iki istekle birden gelen mesaj bir kez ayırır", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 10, "A1"]), cik("arka", ["bej", 3, "A1"])], true);
    const g = mesaj(await anli(ids));
    const [x, z] = await Promise.all([gecis(g), gecis(g)]);
    assert.deepEqual([x.tekrar, z.tekrar].sort(), [false, true]);
    assert.deepEqual(await defter("deneme", ids), ["0 A1 bej 10", "1 A1 bej -3"]);
    // Bölümler sayfası, kasanın gerçek özeti gelince
    await db.insert(s.magazaStokOzetleri).values({ branchId: "deneme", egitim: false, an: AN, neden: "belge", bakiyeler: [[urun.deneme.bej, 7]], depoBakiyeleri: [[depo.deneme.arka, urun.deneme.bej, 7]], kasaKimligi: KASA, anahtar: randomUUID() });
    const l = await y.depoBolumleriniListele(ana, "deneme", depo.deneme.arka, db);
    assert.deepEqual([l.bolumler.map((x) => [x.ad, x.urun, x.adet]), l.bolumsuz], [[["A1", 1, 7], ["A2", 0, 0]], { urun: 0, adet: 0, eksi: 0 }]);
    const sonra = await girHepsi("deneme", [mk("arka", ["bej", 4, "A2"]), cik("arka", ["bej", 5, "A1"]), say("arka", [["bej", 2, "A1"], ["bej", 5, "A2"]])], false);
    const once = await defter("deneme", [...ids, ...sonra]);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A1: 2, A2: 5 });
    assert.equal((await gecis(g)).tekrar, true);
    await gecis(mesaj(await anli(ids)));
    assert.deepEqual(await defter("deneme", [...ids, ...sonra]), once);
  });

  test("Mağaza'nın bölümle okutulmuş sayımı devirde bölümlerine yazılır, malı yazılmaz; sonradan gerçek sayım yapılmışsa dokunulmaz", async () => {
    const adimlar: Adim[] = [
      mk(null, ["bej", 6, null], ["gri", 3, null]),
      say(null, [["bej", 4, "M1"], ["bej", 2, "M2"], ["gri", 3, "M1"]]),
      mk("arka", ["bej", 8, "A1"]),
      tr("arka", null, ["bej", 5, "A1"]),
      cik(null, ["gri", 1, null]),
      say(null, [["bej", 7, "M1"], ["havlu", 2, "M2"]], { arada: [tr(null, "arka", ["bej", 1, "A2"])] }),
    ];
    const n = 7;
    const hepsi = Array.from({ length: n }, (_, i) => i);
    const { deneme, beklenen } = await karsilastir(adimlar, [hepsi.map((i) => [i]), hepsi.map((i) => [n - 1 - i])], "mağaza");
    assert.equal(deneme.length, n);
    assert.ok(beklenen.some((x) => / M1 bej /.test(x)) && beklenen.some((x) => / A1 bej /.test(x)), beklenen.join());
    assert.ok(beklenen.filter((x) => / M\d /.test(x)).every((x) => [1, 6].includes(Number(x.split(" ")[0]))), "Mağaza'nın bölümüne yalnız sayımlar yazar");

    await temizle();
    const ids = await girHepsi("deneme", [say(null, [["bej", 4, "M1"]]), mk("arka", ["bej", 8, "A1"])], true);
    const gercek = await girHepsi("deneme", [say(null, [["bej", 9, "M2"]])], false);
    const ilk = await sonGecmis();
    await gecis(mesaj(await anli(ids)));
    assert.deepEqual(await defter("deneme", [...ids, ...gercek]), ["1 A1 bej 8", "2 M2 bej 9"], "yeni sayımın üstüne eski deneme sayımı yazılmaz");
    const [satir] = await ayrilmayanlar(ilk);
    assert.match(satir, /^Mağaza: /);
    assert.doesNotMatch(satir, /[Dd]epo|Bölümsüz/);
  });

  test("bölümlerine devrin dışından yazılmış depo ayrılmaz: mal Bölümsüz'de, yazılmış olan yerinde, devirde bir satır; öbür depo ayrılır", async () => {
    const deneme = await girHepsi("deneme", [mk("arka", ["bej", 10, "A1"]), tr("arka", "ust", ["bej", 4, "U1"]), cik("arka", ["bej", 1, "A1"])], true);
    // Kasa gerçek kullanıma geçti, gerçek mal kabulün bildirimi devirden önce geldi
    const gercek = await girHepsi("deneme", [mk("arka", ["bej", 5, "A2"])], false);
    const ilk = await sonGecmis();
    const belgeler = await anli(deneme);
    await gecis(mesaj([belgeler[1]]));
    await gecis(mesaj([belgeler[0], belgeler[2]]));
    assert.deepEqual(await defter("deneme", [...deneme, ...gercek]), ["1 U1 bej 4", "3 A2 bej 5"]);
    assert.deepEqual([await dagilim("deneme", "arka", "bej"), await dagilim("deneme", "ust", "bej")], [{ A2: 5, yok: 5 }, { U1: 4 }]);
    const satirlar = await ayrilmayanlar(ilk);
    assert.equal(satirlar.length, 1, "parça başına değil, devirde bir satır");
    assert.match(satirlar[0], /^Arka depo: bölümlere yazılmayan deneme belgesi ya da düzeltmesi var \(.+ devri\)\. Deponun toplamı doğru; .+"Bölümsüz".+ depoyu bölüm bölüm sayın$/);
    // Söylenen yol: depo sayılınca bölümler oturur
    await gir("deneme", say("arka", [["bej", 6, "A1"], ["bej", 4, "A2"]]), false);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A1: 6, A2: 4 });
  });

  test("iki parça arasında bölüme gerçek mal girerse ayrılmış olan yerinde kalır, sonraki parça Bölümsüz'de; başka anın devri de dışarıdandır", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 6, "A1"]), cik("arka", ["bej", 2, "A1"]), mk("ust", ["gri", 3, "U1"]), mk("ust", ["gri", 2, "U1"])], true);
    const belgeler = await anli(ids);
    await gecis(mesaj([belgeler[0]]));
    const gercek = await girHepsi("deneme", [mk("arka", ["bej", 1, "A2"])], false);
    const once = await sonGecmis();
    await gecis(mesaj([belgeler[1], belgeler[2]]));
    // Satır, malın bir kısmı bölümündeyken de doğrudur: "hepsi Bölümsüz'de" demez, eksiyi söyler
    const [satir, ...baska] = await ayrilmayanlar(once);
    assert.deepEqual(baska, []);
    assert.match(satir, /^Arka depo: .+eksi/);
    assert.deepEqual(await defter("deneme", [...ids, ...gercek]), ["0 A1 bej 6", "2 U1 gri 3", "4 A2 bej 1"]);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A1: 6, A2: 1, yok: -2 });
    const ilk = await sonGecmis();
    await gecis(mesaj([belgeler[3]], { an: new Date(AN.getTime() + 500), neden: "geri_yukle" }));
    assert.deepEqual(await dagilim("deneme", "ust", "gri"), { U1: 3, yok: 2 });
    assert.equal((await ayrilmayanlar(ilk)).length, 1);
  });

  test("devirden önce bildirilen gerçek çıkış, transfer ve sayım bölümlere satır yazmasa da depo ayrılmaz ve söylenir", async () => {
    // Bölümler o an boştur: belge hiçbir bölümden düşemez. Mal bölümünden çıkmışken deneme malı oraya yazılmaz
    const gercekler: [string, Adim, number][] = [
      ["adlı bölümden çıkış", cik("arka", ["bej", 3, "A1"]), 7],
      ["bölümsüz çıkış", cik("arka", ["bej", 3, null]), 7],
      ["Mağaza'ya transfer", tr("arka", null, ["bej", 10, "A1"]), 0],
      ["bölümsüz sayım", say("arka", [["bej", 4, null]]), 4],
      ["sıfırlayan sayım", say("arka", [["gri", 1, null]], { karar: "sifirla" }), 0],
    ];
    for (const [ne, adim, toplam] of gercekler) {
      await temizle();
      const deneme = await girHepsi("deneme", [mk("arka", ["bej", 10, "A1"]), mk("ust", ["bej", 2, "U1"])], true);
      const gercek = await gir("deneme", adim, false);
      const ilk = await sonGecmis();
      const belgeler = await anli(deneme);
      for (const x of belgeler) await gecis(mesaj([x]));
      assert.deepEqual(await defter("deneme", [...deneme, ...gercek]), ["1 U1 bej 2"], ne);
      assert.deepEqual(await dagilim("deneme", "arka", "bej"), toplam ? { yok: toplam } : {}, ne);
      const satirlar = await ayrilmayanlar(ilk);
      assert.equal(satirlar.length, 1, ne);
      assert.match(satirlar[0], /^Arka depo: /, ne);
    }
  });

  test("denemeden önceki gerçek belge ve bölümsüz giren gerçek mal ayrımı durdurmaz: canlı mağazayla aynı", async () => {
    const once: Adim[] = [mk("arka", ["bej", 5, null]), cik("arka", ["bej", 1, null]), say("arka", [["bej", 3, null]])];
    const denemede: Adim[] = [mk("arka", ["bej", 10, "A1"]), cik("arka", ["bej", 4, null]), say("arka", [["bej", 8, "A1"], ["bej", 1, null]])];
    const sonra: Adim[] = [mk("arka", ["bej", 2, null], ["gri", 3, null]), tr("ust", "arka", ["havlu", 2, null])];
    const canli = await girHepsi("canli", [...once, ...denemede, ...sonra], false);
    const a = await girHepsi("deneme", once, false);
    const d = await girHepsi("deneme", denemede, true);
    const c = await girHepsi("deneme", sonra, false);
    const ilk = await sonGecmis();
    const belgeler = await anli(d);
    await gecis(mesaj(belgeler.slice(1)));
    await gecis(mesaj(belgeler.slice(0, 1)));
    const beklenen = await defter("canli", canli);
    assert.ok(beklenen.length > 1);
    assert.deepEqual(await defter("deneme", [...a, ...d, ...c]), beklenen);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), await dagilim("canli", "arka", "bej"));
    assert.deepEqual(await ayrilmayanlar(ilk), []);
  });

  test("deneme belgelerinin arasında gerçek belge varken bölünmüş mesaj, parçalar hangi sırada gelirse gelsin tek mesajla aynıdır", async () => {
    const araya: [string, Adim, boolean][] = [
      ["bölümsüz çıkış", cik("arka", ["bej", 3, null]), true],
      ["Mağaza'ya transfer", tr("arka", null, ["bej", 3, "A1"]), true],
      ["bölümsüz sayım", say("arka", [["bej", 4, null]]), true],
      ["adlı bölüme mal kabul", mk("arka", ["havlu", 2, "A2"]), true],
      ["bölümsüz mal kabul", mk("arka", ["havlu", 2, null]), false],
    ];
    const bolunusler = [[[0, 1, 2]], [[0], [1], [2]], [[2], [1], [0]], [[1], [2], [0]], [[2], [0, 1]], [[1, 2], [0]]];
    for (const [ne, adim, kapanir] of araya) {
      for (const parcalar of bolunusler) {
        await temizle();
        const deneme = await gir("deneme", mk("arka", ["bej", 10, "A1"]), true);
        const gercek = await gir("deneme", adim, false);
        deneme.push(...(await girHepsi("deneme", [mk("arka", ["gri", 5, "A2"]), tr("arka", "ust", ["gri", 2, "U1"])], true)));
        const belgeler = await anli(deneme);
        const ilk = await sonGecmis();
        for (const p of parcalar) assert.equal((await gecis(mesaj(p.map((i) => belgeler[i])))).gercek, p.length);
        const ad = `${ne} ${JSON.stringify(parcalar)}`;
        // Öbür depo her durumda ayrılır; kapanan depoda yalnız gerçek belgenin kendi satırı durur
        const arka = kapanir ? [] : ["0 A1 bej 10", "1 A2 gri 5", "2 A2 gri -2"];
        assert.deepEqual(await defter("deneme", [...deneme, ...gercek]), [...arka, "2 U1 gri 2", ...(ne === "adlı bölüme mal kabul" ? ["3 A2 havlu 2"] : [])], ad);
        assert.equal((await ayrilmayanlar(ilk)).length, kapanir ? 1 : 0, ad);
      }
    }
  });

  test("iki parça arasındaki gerçek sayım sonraki parçanın malını sıfırladıysa o mal bölümüne yazılmaz", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["gri", 5, "A1"]), mk("arka", ["bej", 3, "A2"])], true);
    const belgeler = await anli(ids);
    await gecis(mesaj([belgeler[0]]));
    const sayim = await gir("deneme", say("arka", [["gri", 5, "A1"]], { karar: "sifirla" }), false);
    const once = await defter("deneme", [...ids, ...sayim]);
    const ilk = await sonGecmis();
    await gecis(mesaj([belgeler[1]]));
    assert.deepEqual(await defter("deneme", [...ids, ...sayim]), once);
    assert.deepEqual([await dagilim("deneme", "arka", "gri"), await dagilim("deneme", "arka", "bej")], [{ A1: 5 }, {}]);
    assert.equal((await ayrilmayanlar(ilk)).length, 1);
  });

  test("ayrımı kapanan depoda işlenmeyen düzeltme de söylenir, devirde bir kez", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 6, "A1"], ["bej", 4, null]), say("arka", [["bej", 10, null]]), cik("arka", ["bej", 4, null])], true);
    await gecis(mesaj(await anli(ids)));
    const gercek = await girHepsi("deneme", [mk("arka", ["bej", 1, "A2"])], false);
    const once = await defter("deneme", [...ids, ...gercek]);
    const ilk = await sonGecmis();
    for (const [beklenen, fark] of [[12, -2], [11, -1]]) {
      const o = await gecis(mesaj([], { duzeltmeler: [[ids[1], urun.deneme.bej, beklenen, fark]] as unknown as GecisGovdesi["duzeltmeler"] }));
      assert.equal(o.duzeltilen, 1);
    }
    assert.deepEqual(await defter("deneme", [...ids, ...gercek]), once);
    assert.equal((await ayrilmayanlar(ilk)).length, 1);
  });

  test("arşivdeki bölüme okutulan mal o bölüme yazılır; bölümü olmayan ve belgesi olmayan depo atlanır", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 3, "A2"]), mk("ust", ["bej", 2, null])], true);
    // Denemede bölümler boştur: stoğu görünmeyen bölüm arşivlenebilir
    await y.bolumArsivle(ana, "deneme", depo.deneme.arka, bolum.deneme.A2, db);
    try {
      await gecis(mesaj(await anli(ids)));
      assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A2: 3 });
      assert.deepEqual(await dagilim("deneme", "ust", "bej"), { yok: 2 });
    } finally {
      await db.update(s.magazaDepoBolumleri).set({ arsivlendiAt: null }).where(eq(s.magazaDepoBolumleri.id, bolum.deneme.A2));
    }
  });

  test("`uygulandi`'sı ulaşmamış belge de sırasında ayrılır; uygulanmayan satırı yazılmaz", async () => {
    const yolda: Bildirim[] = [];
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 5, "A1"], ["gri", 4, "A1"]), cik("arka", ["bej", 2, null])], true, yolda);
    const g = mesaj([]);
    g.belgeler = yolda.map((x) => [x.belge, x.an, x.belge === ids[0] ? [[urun.deneme.gri, "hizmet"]] : []]) as GecisGovdesi["belgeler"];
    await gecis(g);
    assert.deepEqual(await defter("deneme", ids), ["0 A1 bej 5", "1 A1 bej -2"]);
    for (const x of yolda) assert.equal((await b.kasaUygulandiYaz("deneme", x, db)).tekrar, true);
    assert.deepEqual(await defter("deneme", ids), ["0 A1 bej 5", "1 A1 bej -2"]);
  });

  test("onaydan sonra gelen okutma ve geri alma sayımın bölümlerine katılmaz", async () => {
    const yolda: Bildirim[] = [];
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 9, null]), say("arka", [["bej", 4, "A1"], ["bej", 3, "A2"]])], true, yolda);
    const [mal, sayim] = yolda.map((x) => ({ id: x.belge, an: x.an }));
    // İlk parça sayımı anmaz: kasaya döner, bu arada telefonun kuyruğu boşalır
    await gecis(mesaj([mal]));
    assert.equal((await belgeOku(sayim.id)).durum, "kasada");
    await okut("deneme", sayim.id, ["bej", 6, "A1"]);
    await okut("deneme", sayim.id, ["gri", 2, "A1"]);
    const [eski] = await db.select().from(s.magazaStokOkutmalari).where(and(eq(s.magazaStokOkutmalari.belgeId, sayim.id), eq(s.magazaStokOkutmalari.adet, 3)));
    const an = new Date().toISOString();
    await b.adetDuzelt(ana, sayim.id, { olayId: eski.id, yeniAdet: 1, yeniOlayId: randomUUID(), geriAlmaId: randomUUID(), cihaz: "telefon-test-01", zaman: an, gonderim: an }, db);
    await gecis(mesaj([sayim]));
    assert.deepEqual([(await belgeOku(sayim.id)).durum, (await belgeOku(sayim.id)).egitim], ["uygulandi", false]);
    assert.deepEqual(await defter("deneme", ids), ["1 A1 bej 4", "1 A2 bej 3"]);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { A1: 4, A2: 3 });
  });

  test("sonraki parçanın düzeltmesi deponun miktarını değiştirirse o sayımdan sonrası yeniden ayrılır: tek mesajla aynı", async () => {
    // Bölümsüz sayım 5, sonra bölümsüz 4 çıkış: Bölümsüz'ün yetip yetmediği sayımın farkına bağlı
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 6, "A1"], ["bej", 4, null]), say("arka", [["bej", 10, null]]), cik("arka", ["bej", 4, null])], true);
    const belgeler = await anli(ids);
    const duzeltmeler = [[ids[1], urun.deneme.bej, 12, -2]] as unknown as GecisGovdesi["duzeltmeler"];
    await gecis(mesaj(belgeler, { neden: "geri_yukle", duzeltmeler }));
    const tek = await defter("deneme", ids);
    assert.deepEqual(tek, ["0 A1 bej 6", "2 A1 bej -2"]);
    await denemeyeDondur();
    await db.update(s.magazaStokBelgeSatirlari).set({ beklenen: 10, fark: 0 }).where(eq(s.magazaStokBelgeSatirlari.belgeId, ids[1]));
    await gecis(mesaj(belgeler, { neden: "geri_yukle" }));
    assert.deepEqual(await defter("deneme", ids), ["0 A1 bej 6"]);
    await gecis(mesaj([], { neden: "geri_yukle", duzeltmeler }));
    assert.deepEqual(await defter("deneme", ids), tek);
  });

  test("ayrılamayan belge devri geri almaz: belgeler gerçek, mal Bölümsüz'de, geçmişte belgenin adı", async () => {
    const ids = await girHepsi("deneme", [mk("arka", ["bej", 5, "A1"]), mk("arka", ["gri", 2, "A1"])], true);
    await db.execute(sql.raw(`create function devir_yazimi_hata() returns trigger language plpgsql as $$ begin if new.urun_id = ${urun.deneme.bej} then raise exception 'deneme hatası'; end if; return new; end $$`));
    await db.execute(sql`create trigger devir_yazimi_hata before insert on magaza_stok_bolum_hareketleri for each row execute function devir_yazimi_hata()`);
    const ilk = await sonGecmis();
    const hata = console.error;
    console.error = () => {};
    try {
      await gecis(mesaj(await anli(ids)));
    } finally {
      console.error = hata;
      await db.execute(sql`drop trigger devir_yazimi_hata on magaza_stok_bolum_hareketleri`);
    }
    for (const id of ids) assert.deepEqual([(await belgeOku(id)).egitim, (await belgeOku(id)).gercekOlduAt?.getTime()], [false, AN.getTime()]);
    assert.deepEqual(await defter("deneme", ids), ["1 A1 gri 2"]);
    assert.deepEqual(await dagilim("deneme", "arka", "bej"), { yok: 5 });
    assert.deepEqual((await gecmis(ilk)).map((x) => [x.action, x.detail?.split(":")[0]]), [["Deneme bitti: stok belgeleri gerçek stok oldu", "2 belge gerçek stok"], ["Belge bölümlere ayrılamadı", `Mal kabul #${ids[0]}`]]);
  });
});
