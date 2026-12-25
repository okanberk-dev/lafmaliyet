// Sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı), gerçek Postgres'te, veri katmanının kendi
// işlevleriyle ve sayfanın sunucu çizimiyle. Kurulan durum: bir tam sayımda okutulan ürünler o sayım iptal edilince stoğa girmez;
// denemede birer adet satılınca eksiye düşer; sonraki iki sayımda okutulmadıkları için "Sayılmadı, beklenen −1" gelir ve ikisi
// "Değiştirme" ile onaylanır; deneme bitince satış silinir, stok 0 olur. Ekran o farkı uygulanmış gibi göstermez.
//
// SAYILMAYAN_SATIR_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayilmayan-satir-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import type { ReactElement } from "react";

import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.SAYILMAYAN_SATIR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sayilmayan_${process.pid}`;
const N = KENYA.id;
const KASA = "KASA-nairobi-A1";
const DILLER = ["tr", "en"] as const;
type Dil = (typeof DILLER)[number];
type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;

/** Ürünler ada göre: sayılanın adı listenin sonunda kalsın ki sıra kuralı görünsün */
const URUNLER = { bardak: ["Cup", "8680000000013"], tabak: ["Plate", "8680000000020"], havlu: ["Tea Towel", "8680000000037"], tava: ["Pan", "8680000000044"], kase: ["Zebra Bowl", "8680000000051"] } as const;
type Ad = keyof typeof URUNLER;

describe("sayılmayan ürünün satırı, veritabanında", { skip: !SERVER_URL && "SAYILMAYAN_SATIR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let cikti: typeof import("../src/server/perakende/stok-kasa-cikti");
  let devir: typeof import("../src/server/perakende/stok-devir");
  const urun = {} as Record<Ad, number>;
  const kim = {} as Record<"yonetici" | "mudur" | "personel", Kisi>;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul", "icdepo", "barkod"] }).where(eq(s.branches.id, N));
    kim.yonetici = { id: o.users.admin, name: "Yönetici", role: "admin", branchId: null };
    for (const [ad, role] of [["mudur", "manager"], ["personel", "staff"]] as const) {
      const [r] = await o.db.insert(s.users).values({ name: ad, email: `sayilmayan-${ad}@ornek.com`, role, branchId: N, passwordHash: "x" }).returning({ id: s.users.id });
      kim[ad] = { id: r.id, name: ad, role, branchId: N };
    }
    for (const [k, [ad, barkod]] of Object.entries(URUNLER)) urun[k as Ad] = (await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad, barkod, fiyat: 500_00 }).returning({ id: s.perakendeUrunler.id }))[0].id;
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    cikti = await import("../src/server/perakende/stok-kasa-cikti");
    devir = await import("../src/server/perakende/stok-devir");
    istemciKancalari("/panel/magaza/sayim");
  });
  after(async () => {
    await o?.kapat();
  });
  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    await o.db.delete(s.magazaStokOzetleri);
    await kasa.noteKasaStok(o.db, N, 4);
  });

  const okutKod = async (belge: number, ...kodlar: [string, number][]) => {
    const an = new Date().toISOString();
    await b.okutmalariYaz(kim.personel, belge, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: kodlar.map(([barkod, adet]) => ({ id: randomUUID(), barkod, urunId: null, adet, zaman: an })) }, o.db);
  };
  const okut = (belge: number, ...liste: [Ad, number][]) => okutKod(belge, ...liste.map(([ad, adet]): [string, number] => [URUNLER[ad][1], adet]));
  const ac = async (ek: Record<string, unknown> = {}) => (await b.belgeAc(kim.mudur, N, { tur: "sayim", kapsam: "tam", ...ek } as Parameters<typeof b.belgeAc>[2], o.db)).id;
  let anahtar = 0;
  /** Bitir, kasanın sonucu: satırlar okutulanlar (beklenen 0), sayılmayanlar verilen beklenenle */
  const incelemeye = async (id: number, sayilan: [Ad, number][], sayilmayan: [Ad, number][], egitim = true) => {
    const { surum } = await b.sayimiBitir(kim.personel, id, o.db);
    await b.kasaSonucuYaz(N, { belge: id, surum, kasa: KASA, anahtar: `sonuc-${++anahtar}`, egitim, satirlar: sayilan.map(([ad, n]) => [urun[ad], 0, n, 0]), sayilmayanlar: sayilmayan.map(([ad, n]) => [urun[ad], n]), kasadaYok: [], disarida: 0 }, o.db);
  };
  const uygula = async (id: number, karar: "degistirme" | "sifirla", egitim = true) => {
    const { surum } = await b.sayimiOnayla(kim.mudur, id, { sayilmayanlar: karar }, o.db);
    await b.kasaUygulandiYaz(N, { belge: id, surum, kasa: KASA, egitim, an: new Date(), uygulanan: [], uygulanmayan: [], anahtar: `uyg-${++anahtar}` }, o.db);
  };
  const ozetYaz = (egitim: boolean, bakiyeler: [Ad, number][]) =>
    kasa.kasaOzetiYaz(N, { kasa: KASA, anahtar: `ozet-${++anahtar}`, egitim, an: new Date(Date.now() - 60_000 + anahtar), neden: "gun_sonu", gun: null, bakiyeler: bakiyeler.map(([ad, n]) => [urun[ad], n]), depoBakiyeleri: undefined, disarida: 0 } as unknown as Parameters<typeof kasa.kasaOzetiYaz>[1], o.db);
  const EKSILER: [Ad, number][] = [["havlu", -1], ["tabak", -1], ["bardak", -1]];
  /** Baştan sona: A iptal, satışla −1, B (açılış) ve C "Değiştirme" ile onaylı, deneme bitti, stok 0 */
  const senaryo = async () => {
    const A = await ac();
    await okut(A, ["havlu", 12], ["tabak", 4], ["bardak", 1]);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    await ozetYaz(true, EKSILER);
    const B = await ac({ acilis: true });
    await okut(B, ["tava", 3]);
    await incelemeye(B, [["tava", 3]], EKSILER);
    await uygula(B, "degistirme");
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [...EKSILER, ["tava", 3]]);
    await uygula(C, "degistirme");
    await devir.gecisiIsle(N, { kasa: KASA, anahtar: `gecis-${++anahtar}`, an: new Date(), neden: "deneme_bitti", belgeler: [[B, new Date(), []], [C, new Date(), []]], duzeltmeler: [] } as unknown as Parameters<typeof devir.gecisiIsle>[1], o.db);
    await ozetYaz(false, [["havlu", 0], ["tabak", 0], ["bardak", 0], ["tava", 3], ["kase", 5]]);
    return { A, B, C };
  };
  const ekran = async (id: number, dil: Dil = "en", kisi: Kisi = kim.mudur, sorgu: Record<string, string> = {}) => {
    await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kisi.id));
    await girisYap(o, kisi.id, N);
    const { default: Sayfa } = await import("../src/app/panel/magaza/sayim/[id]/page");
    const html = await ciz(Sayfa({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(sorgu) }) as ReactElement);
    return { html, yazi: metin(html).replace(/\s+/g, " ") };
  };
  /** Tablonun ürün satırı: [sayılan, beklenen, fark] ve ürün hücresinin yazısı */
  const satirOku = (html: string, ad: Ad) => {
    const tr = new RegExp(`<tr[^>]*data-fark-satiri="${urun[ad]}"[^>]*>([\\s\\S]*?)</tr>`).exec(html);
    assert.ok(tr, `${ad} satırı yok`);
    const [hucre, ...sayilar] = tr[1].split("</td>").slice(0, -1).map((x) => metin(x).replace(/\s+/g, " ").trim());
    return { hucre, sayilar };
  };
  /** Belgelerin, satırlarının, özetlerin ve işlem geçmişinin tam hâli ile kasaya giden biçim */
  const fotograf = async () => {
    const belgeler = await o.db.select().from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id));
    const satirlar = await o.db.execute(sql`select * from magaza_stok_belge_satirlari order by belge_id, urun_id`);
    const kasaya = await o.db.transaction((tx) => Promise.all(belgeler.filter((x) => x.sayilmayanlar).map((x) => cikti.belgeCikti(tx, { ...x, durum: "onaylandi" }, 4))));
    return JSON.stringify([belgeler, satirlar, kasaya, await o.db.select().from(s.magazaStokOzetleri), await o.db.select().from(s.activityLog).orderBy(asc(s.activityLog.id))]);
  };

  test("baştan sona: iptal edilen sayımda okutulan ürün sonraki sayımların listesinde uygulanmamış fark göstermez; saklanan sayılar aynı", async () => {
    const { B, C } = await senaryo();
    const once = await fotograf();
    for (const id of [B, C]) {
      // Veri katmanının sayıları bugünkü gibi: saklanan beklenen ve fark, özet ve süzgeçler
      const l = await b.farkListesi(kim.mudur, id, N, {}, o.db);
      assert.deepEqual(l.satirlar.filter((x) => x.sayilmadi && x.beklenen === -1).map((x) => [x.ad, x.sayilan, x.fark]).sort(), [["Cup", 0, 1], ["Plate", 0, 1], ["Tea Towel", 0, 1]]);
      const sayilmayan = id === B ? 3 : 4;
      assert.deepEqual(l.ozet, { farkOlan: 1, eksik: 0, fazla: id === B ? 3 : 5, sayilmayan, sayilmayanBeklenen: id === B ? 0 : 3, kasadaYok: 0, degisecek: 1, sifirlanacak: 0, ikiKez: 0, bilinmeyen: 0, uygulanmadi: 0, satir: sayilmayan + 1 });
      assert.deepEqual(l.sayilar, { hepsi: sayilmayan + 1, fark: 1, sayilmayan, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 });
      for (const dil of DILLER) {
        const { html } = await ekran(id, dil);
        for (const ad of ["havlu", "tabak", "bardak"] as const) {
          const x = satirOku(html, ad);
          assert.deepEqual(x.sayilar, ["—", "-1", "—"], `${dil} ${ad}`);
          assert.match(x.hucre, dil === "tr" ? /Eksi, deneme döneminden kaldı\. Şu anki stok: 0/ : /The minus is from the trial period\. Stock now: 0/);
        }
        assert.deepEqual(satirOku(html, id === B ? "tava" : "kase").sayilar, id === B ? ["3", "0", "+3"] : ["5", "0", "+5"], "sayılan satır aynı");
      }
    }
    assert.equal(await fotograf(), once, "ekranlar hiçbir şey yazmaz");
  });

  test("sıfırın altı: incelemede sayılması söylenir; bugünkü stok yalnız gerçek özetten ve belgenin yerinden, bilinmiyorsa yazılmaz", async () => {
    const { sayilmayanNotlari } = await import("../src/server/perakende/sayilmayan-satir");
    const id = await ac();
    await okut(id, ["tava", 3]);
    await incelemeye(id, [["tava", 3]], [["havlu", -1], ["tabak", 6]]);
    await ozetYaz(true, [["havlu", -1]]);
    const notu = async (belge = id) => (await sayilmayanNotlari(kim.mudur, belge, N, (await b.farkListesi(kim.mudur, belge, N, {}, o.db)).satirlar, o.db)).get(urun.havlu)?.eksi;
    assert.deepEqual(await notu(), { tur: "simdi" });
    const { html } = await ekran(id);
    assert.match(satirOku(html, "havlu").hucre, /Sold before it was counted, so the stock shows below zero\. Count it to put it right\./);
    assert.doesNotMatch(satirOku(html, "tabak").hucre, /below zero|Stock now/);
    await uygula(id, "degistirme");
    // Gerçek olmuş belge: özet hiç gelmediyse, ürün özette yoksa ya da yalnız deneme özeti varsa sayı yok
    await o.db.update(s.magazaStokBelgeleri).set({ egitim: false, gercekOlduAt: new Date() });
    assert.deepEqual(await notu(), { tur: "deneme", stok: null }, "yalnız deneme özeti");
    await ozetYaz(false, [["tabak", 2]]);
    assert.deepEqual(await notu(), { tur: "deneme", stok: null }, "ürün özette yok");
    await ozetYaz(false, [["havlu", 5]]);
    assert.deepEqual(await notu(), { tur: "deneme", stok: 5 });
    // Depo varken Mağaza'nın payı; deponun sayımında deponunki, dağılım bilinmiyorsa hiçbiri
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Back room" }).returning({ id: s.magazaDepolari.id });
    const o2 = s.magazaStokOzetleri;
    await o.db.update(o2).set({ depoBakiyeleri: [[depo.id, urun.havlu, 4]] }).where(eq(o2.egitim, false));
    assert.deepEqual(await notu(), { tur: "deneme", stok: 1 });
    await o.db.update(s.magazaStokBelgeleri).set({ depoId: depo.id });
    assert.deepEqual(await notu(), { tur: "deneme", stok: 4 });
    await o.db.update(o2).set({ depoBakiyeleri: [] }).where(eq(o2.egitim, false));
    assert.deepEqual(await notu(), { tur: "deneme", stok: 0 });
    await o.db.update(o2).set({ depoBakiyeleri: null }).where(eq(o2.egitim, false));
    assert.deepEqual(await notu(), { tur: "deneme", stok: null });
  });
});
