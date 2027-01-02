// Sayım listesi, sayımın ayrıntısı ve Stok özeti hangi bölümün sayıldığını nasıl söyler, açık sayım varken yenisinin neden
// açılamadığı (docs/MAGAZA-STOK.md › Bölüm sayımı): sayfaların sunucu çizimiyle, gerçek Postgres'te ve iki dilde. Yetkili bölüm
// bölüm adedi ve toplamı görür; sayana yalnız adlar gider (kör sayım).
//
// SAYIM_BOLUM_EKRANLARI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayim-bolum-ekranlari-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import type { ReactElement } from "react";

import { bolumSayimiMetinleri } from "../src/lib/perakende/bolum-sayimi-metin";
import type { SayimBolumDurumu } from "../src/lib/perakende/bolum-sayimi";
import { ACIK_SAYIM_DURUMLARI } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.SAYIM_BOLUM_EKRANLARI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_bolum_ekran_${process.pid}`;
const N = KENYA.id;
const DILLER = ["tr", "en"] as const;
const AN = new Date("2026-11-10T09:00:00Z");

describe("bölümler sayım ekranlarında, veritabanında", { skip: !SERVER_URL && "SAYIM_BOLUM_EKRANLARI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  const kisi = { mudur: 0, personel: 0 };
  let urunler: number[] = [];
  let bolumler: number[] = [];
  let surum = 0;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul"] }).where(eq(s.branches.id, N));
    for (const [ad, role] of [["mudur", "manager"], ["personel", "staff"]] as const)
      kisi[ad] = (await o.db.insert(s.users).values({ name: ad, email: `bolum-${ad}@ornek.com`, role, branchId: N, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    urunler = (await o.db.insert(s.perakendeUrunler).values([1, 2].map((i) => ({ branchId: N, ad: `Product ${i}`, barkod: `868000000001${i}`, fiyat: 500_00 }))).returning({ id: s.perakendeUrunler.id })).map((r) => r.id);
    bolumler = (await o.db.insert(s.magazaDepoBolumleri).values([1, 2, 3].map((i) => ({ branchId: N, depoId: null, ad: `Raf ${i}` }))).returning({ id: s.magazaDepoBolumleri.id })).map((r) => r.id);
    const kasa = await import("../src/server/perakende/stok-kasa");
    await kasa.noteKasaStok(o.db, N, 4);
    istemciKancalari("/panel/magaza/sayim");
  });
  after(async () => {
    await o?.kapat();
  });
  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
  });

  /** 1. rafta 5 + 2, 2. rafta 4 adet; 3. raf sayılmadı */
  const sayim = async (durum: string, durumlar: SayimBolumDurumu[] = ["bitti", "bitti", "sayilmadi"]): Promise<number> => {
    const bitti = durum !== "sayiliyor";
    const onayli = durum === "onaylandi" || durum === "uygulandi";
    const [b] = await o.db
      .insert(s.magazaStokBelgeleri)
      .values({
        branchId: N, tur: "sayim", durum, surum: ++surum, egitim: false, acanId: kisi.mudur, acildiAt: AN, kapsam: "bolum",
        sayimBolumleri: { bolumler: durumlar.map((d, i) => ({ id: bolumler[i], durum: d })), yeniden: [], cikarilan: [] },
        ...(bitti ? { bittiAt: AN } : {}),
        ...(onayli ? { onaylandiAt: AN, onaylayanAdi: "Wanjiru", sayilmayanlar: "degistirme", sonucAt: AN } : {}),
        ...(durum === "uygulandi" ? { uygulandiAt: AN } : {}),
      } as unknown as typeof s.magazaStokBelgeleri.$inferInsert)
      .returning({ id: s.magazaStokBelgeleri.id });
    await o.db.insert(s.magazaStokOkutmalari).values(
      [[0, 0, 5], [1, 0, 2], [0, 1, 4]].map(([u, r, adet], i) => {
        const zaman = new Date(AN.getTime() + i * 1000);
        return { id: crypto.randomUUID(), belgeId: b.id, cihaz: "telefon-1", zaman, istemciZamani: zaman, barkod: `868000000001${u + 1}`, urunId: urunler[u], adet, bolumId: bolumler[r] };
      }),
    );
    return b.id;
  };
  const ekran = async (hangi: "sayim" | "yeniIstendi" | "sayimlar" | "stok", dil: (typeof DILLER)[number], kim: number, id = 0) => {
    await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kim));
    await girisYap(o, kim, N);
    const params = Promise.resolve({ id: String(id) });
    const searchParams = Promise.resolve(hangi === "yeniIstendi" ? { yeni: "1" } : {});
    const agac =
      hangi === "sayimlar"
        ? (await import("../src/app/panel/magaza/sayim/page")).default()
        : hangi === "stok"
          ? (await import("../src/app/panel/magaza/stok/page")).default({ params, searchParams } as never)
          : (await import("../src/app/panel/magaza/sayim/[id]/page")).default({ params, searchParams } as never);
    const html = await ciz(agac as ReactElement);
    return { html, yazi: metin(html).replace(/\s+/g, " ") };
  };
  const ADETLER = {
    tr: ["Raf 1: 7 adet", "Raf 2: 4 adet", "Raf 3: sayılmadı", "Toplam: 11 adet"],
    en: ["Raf 1: 7 pieces", "Raf 2: 4 pieces", "Raf 3: not counted", "Total: 11 pieces"],
  };
  const adetYazisi = (html: string) => metin(/data-bolum-adetleri=""[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();

  test("bölüm bölüm adet ve toplam: yetkilinin listesinde, ayrıntıda ve Stok özetinin son sayımında; sayana yalnız adlar", async () => {
    const id = await sayim("uygulandi");
    for (const dil of DILLER) {
      for (const hangi of ["sayimlar", "sayim", "stok"] as const) {
        const e = await ekran(hangi, dil, kisi.mudur, id);
        assert.equal(adetYazisi(e.html), ADETLER[dil].join(" · "), `${dil} ${hangi}`);
      }
      for (const hangi of ["sayimlar", "sayim"] as const) {
        const e = await ekran(hangi, dil, kisi.personel, id);
        assert.doesNotMatch(e.html, /data-bolum-adetleri/, `${dil} sayan ${hangi}`);
        assert.ok(e.yazi.includes(bolumSayimiMetinleri(dil).adli("Raf 1, Raf 2, Raf 3")), `${dil} sayan ${hangi}`);
      }
    }
  });

  test("tek bölüm sayıldıysa toplam yinelenmez; hiçbir şey bulunmayan bölüm 0 adettir", async () => {
    await sayim("uygulandi", ["bitti"]);
    assert.equal(adetYazisi((await ekran("sayimlar", "tr", kisi.mudur)).html), "Raf 1: 7 adet");
    await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    const id = await sayim("uygulandi", ["bitti", "bitti", "bos"]);
    assert.equal(adetYazisi((await ekran("sayim", "tr", kisi.mudur, id)).html), "Raf 1: 7 adet · Raf 2: 4 adet · Raf 3: 0 adet · Toplam: 11 adet");
  });

  test("açık sayım varken: liste ve sayımın sayfası yenisinin neden açılamadığını ve bölümün açarken seçileceğini söyler; açık sayım yoksa söylemez", async () => {
    for (const dil of DILLER) {
      const m = bolumSayimiMetinleri(dil);
      for (const durum of ACIK_SAYIM_DURUMLARI) {
        await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
        // Yetkilinin incelemesi satırların hesabını ister: burada sayan bakar
        const id = await sayim(durum);
        const liste = await ekran("sayimlar", dil, kisi.personel);
        const ad = dil === "tr" ? `Sayım #${id}` : `Count #${id}`;
        assert.ok(liste.yazi.includes(`${m.acikVar[durum](ad)}. ${durum === "sayiliyor" ? m.birlikte : m.bolumAcarken}`), `${dil} ${durum}: ${liste.yazi}`);
        assert.ok((await ekran("yeniIstendi", dil, kisi.personel, id)).yazi.includes(`${m.acikVar[durum](m.buSayim)}. ${durum === "sayiliyor" ? m.birlikte : m.bolumAcarken}`), `${dil} ${durum} ayrıntı`);
        assert.doesNotMatch((await ekran("sayim", dil, kisi.personel, id)).html, /data-acik-sayim/);
      }
    }
    await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    await sayim("uygulandi");
    assert.doesNotMatch((await ekran("sayimlar", "tr", kisi.personel)).html, /data-acik-sayim/);
  });
});
