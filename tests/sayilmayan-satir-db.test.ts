// Sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı), gerçek Postgres'te, veri katmanının kendi
// işlevleriyle ve sayfanın sunucu çizimiyle. Kurulan durum: bir tam sayımda okutulan ürünler o sayım iptal edilince stoğa girmez;
// denemede birer adet satılınca eksiye düşer; sonraki iki sayımda okutulmadıkları için "Sayılmadı, beklenen −1" gelir ve ikisi
// "Değiştirme" ile onaylanır; deneme bitince satış silinir, stok 0 olur. Ekran o farkı uygulanmış gibi göstermez.
//
// SAYILMAYAN_SATIR_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayilmayan-satir-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import type { ReactElement } from "react";

import * as s from "../src/server/db/schema";
import { bakilmisOnay } from "./helpers/bakilmis-onay";
import { magazaKusurlari } from "./helpers/kafe-sozu";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.SAYILMAYAN_SATIR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sayilmayan_${process.pid}`;
const N = KENYA.id;
const KASA = "KASA-nairobi-A1";
const DILLER = ["tr", "en"] as const;
type Dil = (typeof DILLER)[number];
/** Testin kişi adları ve yazdığı nedenler: veri */
const ADLAR = ["Yönetici", "mudur", "personel", "Yeniden sayılacak", "Fark hatalı"];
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
    await o.db.execute(sql`truncate magaza_stok_belgeleri, magaza_depolari cascade`);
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
  /** Kasanın bildirimleri arasında saat ilerler (`kur` saati dondurur): hangisinin yeni olduğu kurala girer */
  const kasaAni = () => {
    mock.timers.tick(1000);
    return new Date();
  };
  /** Bitir, kasanın sonucu: satırlar okutulanlar (beklenen 0), sayılmayanlar verilen beklenenle */
  const incelemeye = async (id: number, sayilan: [Ad, number][], sayilmayan: [Ad, number][], egitim = true) => {
    const { surum } = await b.sayimiBitir(kim.personel, id, o.db);
    kasaAni();
    await b.kasaSonucuYaz(N, { belge: id, surum, kasa: KASA, anahtar: `sonuc-${++anahtar}`, egitim, satirlar: sayilan.map(([ad, n]) => [urun[ad], 0, n, 0]), sayilmayanlar: sayilmayan.map(([ad, n]) => [urun[ad], n]), kasadaYok: [], disarida: 0 }, o.db);
  };
  const uygula = async (id: number, karar: "degistirme" | "sifirla", egitim = true, bakiyeler: [Ad, number][] = []) => {
    const { surum } = await b.sayimiOnayla(kim.mudur, id, await bakilmisOnay(b, kim.mudur, id, karar, o.db), o.db);
    await b.kasaUygulandiYaz(N, { belge: id, surum, kasa: KASA, egitim, an: kasaAni(), uygulanan: [], uygulanmayan: [], bakiyeler: bakiyeler.map(([ad, n]) => [urun[ad], n]), anahtar: `uyg-${++anahtar}` }, o.db);
  };
  /** Tamamlanan ve kasanın uyguladığı mal kabul: kasa yalnız etkilenen ürünün yeni bakiyesini bildirir */
  const malKabul = async (ad: Ad, adet: number, bakiye: number) => {
    const { id } = await b.belgeAc(kim.mudur, N, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf düzeni" } as Parameters<typeof b.belgeAc>[2], o.db);
    await okut(id, [ad, adet]);
    const { surum } = await b.belgeyiTamamla(kim.mudur, id, o.db);
    await b.kasaUygulandiYaz(N, { belge: id, surum, kasa: KASA, egitim: false, an: kasaAni(), uygulanan: [[urun[ad], adet]], uygulanmayan: [], bakiyeler: [[urun[ad], bakiye]], anahtar: `uyg-${++anahtar}` }, o.db);
  };
  const ozetYaz = (egitim: boolean, bakiyeler: [Ad, number][]) =>
    kasa.kasaOzetiYaz(N, { kasa: KASA, anahtar: `ozet-${++anahtar}`, egitim, an: kasaAni(), neden: "gun_sonu", gun: null, bakiyeler: bakiyeler.map(([ad, n]) => [urun[ad], n]), depoBakiyeleri: undefined, disarida: 0 } as unknown as Parameters<typeof kasa.kasaOzetiYaz>[1], o.db);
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
    // Mağazanın sayfası: İngilizcesinde Türkçe söz, iki dilde kafe sözü yok (docs/DIL.md › Mağazanın sözü)
    assert.deepEqual(magazaKusurlari(html, dil, ADLAR), []);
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
    const { A, B, C } = await senaryo();
    const once = await fotograf();
    for (const id of [B, C]) {
      // Veri katmanının sayıları bugünkü gibi: saklanan beklenen ve fark, özet ve süzgeçler
      const l = await b.farkListesi(kim.mudur, id, N, {}, o.db);
      assert.deepEqual(l.satirlar.filter((x) => x.sayilmadi && x.beklenen === -1).map((x) => [x.ad, x.sayilan, x.fark]).sort(), [["Cup", 0, 1], ["Plate", 0, 1], ["Tea Towel", 0, 1]]);
      const sayilmayan = id === B ? 3 : 4;
      assert.deepEqual(l.ozet, { farkOlan: 1, eksik: 0, fazla: id === B ? 3 : 5, sayilmayan, sayilmayanBeklenen: id === B ? 0 : 3, sifirlaDegisen: sayilmayan, kasadaYok: 0, degisecek: 1, sifirlanacak: 0, ikiKez: 0, bilinmeyen: 0, uygulanmadi: 0, satir: sayilmayan + 1 });
      assert.deepEqual(l.sayilar, { hepsi: sayilmayan + 1, fark: 1, sayilmayan, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 });
      for (const dil of DILLER) {
        const { html } = await ekran(id, dil);
        for (const ad of ["havlu", "tabak", "bardak"] as const) {
          const x = satirOku(html, ad);
          assert.deepEqual(x.sayilar, ["—", "-1", "—"], `${dil} ${ad}`);
          assert.match(x.hucre, dil === "tr" ? /Eksi, deneme döneminden kaldı\. Şu anki stok: 0/ : /The minus is from the trial period\. Stock now: 0/);
          const n = { havlu: 12, tabak: 4, bardak: 1 }[ad];
          const okutulan = dil === "tr" ? `Sayım #${A}: ${n} adet okutuldu. O sayım iptal edildi, stoğa girmedi.` : `Scanned in Count #${A}: ${n} ${n === 1 ? "pc" : "pcs"}. That count was cancelled, so it is not in the stock.`;
          assert.ok(x.hucre.includes(okutulan), x.hucre);
        }
        assert.deepEqual(satirOku(html, id === B ? "tava" : "kase").sayilar, id === B ? ["3", "0", "+3"] : ["5", "0", "+5"], "sayılan satır aynı");
        if (id === C) assert.ok(satirOku(html, "tava").hucre.includes(dil === "tr" ? `Sayım #${B}: 3 adet sayıldı.` : `Counted in Count #${B}: 3 pcs.`), "başka bölümde sayılmış");
      }
    }
    // İptal edilen sayımın sayfası: orada okutulup sonra sayılmayan üç ürün, listesiyle
    for (const dil of DILLER) {
      const { html, yazi } = await ekran(A, dil);
      assert.ok(yazi.includes(dil === "tr" ? "Bu sayımda okutulan 3 ürün (17 adet) stoğa girmedi ve o zamandan beri sayılmadı." : "3 products (17 pcs) scanned in this count did not go into the stock and have not been counted since."), yazi);
      for (const [ad, n] of [["havlu", 12], ["tabak", 4], ["bardak", 1]] as const) assert.match(html, new RegExp(`data-unutulan-urun="${urun[ad]}"[^]*?${URUNLER[ad][1]}[^]*?>${n} ${dil === "tr" ? "adet" : n === 1 ? "pc" : "pcs"}<`), ad);
      assert.doesNotMatch(html, /data-unutulan-sayim/, "kendi sayfasında kendine bağlantı yok");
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

  test("sıfırın altı, deneme sürerken: kapanmış belgede stok denemenin özetinden; ürün sayılınca 'stok sıfırın altında' yazmaz", async () => {
    const { sayilmayanNotlari } = await import("../src/server/perakende/sayilmayan-satir");
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["tabak", -1]]);
    await ozetYaz(true, [["tabak", -1]]);
    await uygula(C, "degistirme");
    const notu = async () => (await sayilmayanNotlari(kim.mudur, C, N, (await b.farkListesi(kim.mudur, C, N, {}, o.db)).satirlar, o.db)).get(urun.tabak)?.eksi;
    assert.deepEqual(await notu(), { tur: "simdi" }, "deneme stoğu hâlâ eksi");
    const D = await ac();
    await okut(D, ["tabak", 4]);
    await incelemeye(D, [["tabak", 4]], []);
    await uygula(D, "degistirme");
    await ozetYaz(true, [["tabak", 4]]);
    assert.deepEqual(await notu(), { tur: "duzeldi", stok: 4, say: false });
    const { hucre } = satirOku((await ekran(C)).html, "tabak");
    assert.match(hucre, /Stock was below zero at this count\. Stock now: 4/);
    assert.ok(hucre.includes(`Counted in Count #${D}: 4 pcs.`), hucre);
    // Deneme özeti yoksa gerçek özet denemenin belgesine yazılmaz: sayı da şimdiki zaman da yok
    await o.db.delete(s.magazaStokOzetleri);
    await ozetYaz(false, [["tabak", -3]]);
    assert.deepEqual(await notu(), { tur: "duzeldi", stok: null, say: false });
  });

  test("sıfırın altı, onay beklerken: kasanın sonucundan sonra stok düzeldiyse şimdiki zamanla yazılmaz; sonuçtan eski stok hiçbir şey kanıtlamaz", async () => {
    const { sayilmayanNotlari } = await import("../src/server/perakende/sayilmayan-satir");
    const notu = async (id: number, ad: Ad = "havlu") => (await sayilmayanNotlari(kim.mudur, id, N, (await b.farkListesi(kim.mudur, id, N, {}, o.db)).satirlar, o.db)).get(urun[ad])?.eksi;
    await ozetYaz(false, [["havlu", 7], ["tabak", 7], ["tava", 0]]);
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -1], ["tabak", -1]], false);
    assert.deepEqual(await notu(C), { tur: "simdi" }, "özet sonuçtan eski");
    await malKabul("tava", 3, 3);
    assert.deepEqual(await notu(C), { tur: "simdi" }, "başka ürünün belgesi bu ürünün stoğunu yenilemez");
    await malKabul("havlu", 10, 9);
    assert.deepEqual(await notu(C), { tur: "duzeldi", stok: 9, say: false });
    assert.match(satirOku((await ekran(C)).html, "havlu").hucre, /Stock was below zero at this count\. Stock now: 9/);
    assert.deepEqual(await notu(C, "tabak"), { tur: "simdi" });
    await uygula(C, "degistirme", false);
    assert.deepEqual(await notu(C), { tur: "duzeldi", stok: 9, say: false }, "onaydan sonra aynı cümle");
    assert.deepEqual(await notu(C, "tabak"), { tur: "duzeldi", stok: null, say: true }, "kapanınca da eski özet bugünkü stok diye yazılmaz");
    await ozetYaz(false, [["havlu", 9], ["tabak", 2], ["tava", 3]]);
    assert.deepEqual(await notu(C, "tabak"), { tur: "duzeldi", stok: 2, say: false });
  });

  test("sıfırın altı: ürün sonraki sayımda sayılıp yeniden eksiye düştüyse 'sayılmadan satıldı' yazmaz; başka yerin sayımı bunu değiştirmez", async () => {
    const { sayilmayanNotlari } = await import("../src/server/perakende/sayilmayan-satir");
    const notu = async (id: number) => (await sayilmayanNotlari(kim.mudur, id, N, (await b.farkListesi(kim.mudur, id, N, {}, o.db)).satirlar, o.db)).get(urun.havlu)?.eksi;
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -1]], false);
    await uygula(C, "degistirme", false);
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Loft" }).returning({ id: s.magazaDepolari.id });
    const L = await ac({ depo: depo.id });
    await okut(L, ["havlu", 30]);
    await incelemeye(L, [["havlu", 30]], [], false);
    await uygula(L, "degistirme", false);
    await ozetYaz(false, [["havlu", -1]]);
    assert.deepEqual(await notu(C), { tur: "simdi" }, "başka yerde sayıldı");
    assert.match(satirOku((await ekran(C)).html, "havlu").hucre, /Sold before it was counted here, so the stock here shows below zero\. Count it here to put it right\. Counted in Count #\d+ \(Loft\): 30 pcs\./);
    const D = await ac();
    await okut(D, ["havlu", 4]);
    await incelemeye(D, [["havlu", 4]], [], false);
    assert.deepEqual(await notu(C), { tur: "simdi" }, "uygulanmamış sayım stoğu değiştirmez");
    await uygula(D, "degistirme", false);
    await ozetYaz(false, [["havlu", -2]]);
    assert.deepEqual(await notu(C), { tur: "duzeldi", stok: -2, say: false });
  });

  /** Tamamlanan ve kasanın uyguladığı çıkış ya da transfer */
  const cikar = async (ad: Ad, adet: number, ek: Record<string, unknown>) => {
    kasaAni();
    const { id } = await b.belgeAc(kim.mudur, N, ek as unknown as Parameters<typeof b.belgeAc>[2], o.db);
    await okut(id, [ad, adet]);
    const { surum } = await b.belgeyiTamamla(kim.mudur, id, o.db);
    await b.kasaUygulandiYaz(N, { belge: id, surum, kasa: KASA, egitim: false, an: kasaAni(), uygulanan: [[urun[ad], adet]], uygulanmayan: [], bakiyeler: [], anahtar: `uyg-${++anahtar}` }, o.db);
  };

  test("sıfırın altı: deponun sayımında ve Mağaza'dan belgeyle çıkan üründe neden satış diye yazılmaz; yalnız satıştan eksiye düşende yazılır", async () => {
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Loft" }).returning({ id: s.magazaDepolari.id });
    const hucre = async (id: number, ad: Ad, dil: Dil) => satirOku((await ekran(id, dil)).html, ad).hucre;
    const nedensiz = async (id: number, ad: Ad, not: string) => {
      for (const dil of DILLER) {
        const x = await hucre(id, ad, dil);
        assert.ok(x.includes(dil === "tr" ? "Buradaki stok sıfırın altında görünüyor. Burada sayınca düzelir." : "The stock here shows below zero. Count it here to put it right."), `${not}: ${x}`);
        assert.doesNotMatch(x, /satıl|[Ss]old/, not);
      }
    };
    // Depodan satış olmaz: eksi yalnız belgeden gelebilir
    await cikar("havlu", 5, { tur: "transfer", depo: depo.id, hedefDepo: null });
    const L = await ac({ depo: depo.id });
    await okut(L, ["kase", 5]);
    await incelemeye(L, [["kase", 5]], [["havlu", -5]], false);
    await nedensiz(L, "havlu", "depo");
    await uygula(L, "degistirme", false);
    await cikar("tabak", 5, { tur: "transfer", depo: null, hedefDepo: depo.id });
    await cikar("bardak", 2, { tur: "cikis", neden: "hasar", depo: null });
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["tabak", -5], ["bardak", -2], ["havlu", -1], ["tava", -1]], false);
    await nedensiz(C, "tabak", "transfer");
    await nedensiz(C, "bardak", "çıkış");
    // Mağaza'ya giren transfer eksiltmez; sonuçtan sonraki çıkış o anki eksiyi açıklamaz
    await cikar("tava", 1, { tur: "cikis", neden: "hasar", depo: null });
    for (const ad of ["havlu", "tava"] as const) assert.match(await hucre(C, ad, "en"), /Sold before it was counted here, so the stock here shows below zero\./, ad);
  });

  test("sıfırın altı: Sıfırla ile onaylanınca uygulanan farkın yanında stoğun sıfırlandığı yazar; denemesi bitince deneme dönemi ve şu anki stok", async () => {
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -1], ["tabak", 6]]);
    const { surum } = await b.sayimiOnayla(kim.mudur, C, await bakilmisOnay(b, kim.mudur, C, "sifirla", o.db), o.db);
    const bak = async (tr: string, en: string) => {
      for (const dil of DILLER) {
        const { html } = await ekran(C, dil);
        const x = satirOku(html, "havlu");
        assert.deepEqual(x.sayilar, ["—", "-1", "+1"], dil);
        assert.ok(x.hucre.includes(dil === "tr" ? tr : en), x.hucre);
        assert.doesNotMatch(x.hucre, /Sayınca|Count it/);
        assert.doesNotMatch(satirOku(html, "tabak").hucre, /sıfır|zero/, "eksi olmayan satır");
      }
    };
    await bak("Bu sayımda stok sıfırın altındaydı, sıfırlanacak.", "Stock was below zero at this count. It will be set to zero.");
    await b.kasaUygulandiYaz(N, { belge: C, surum, kasa: KASA, egitim: true, an: kasaAni(), uygulanan: [], uygulanmayan: [], bakiyeler: [], anahtar: `uyg-${++anahtar}` }, o.db);
    await bak("Bu sayımda stok sıfırın altındaydı, sıfırlandı.", "Stock was below zero at this count. It was set to zero.");
    await devir.gecisiIsle(N, { kasa: KASA, anahtar: `gecis-${++anahtar}`, an: new Date(), neden: "deneme_bitti", belgeler: [[C, new Date(), []]], duzeltmeler: [] } as unknown as Parameters<typeof devir.gecisiIsle>[1], o.db);
    await ozetYaz(false, [["havlu", 0], ["tabak", 0], ["kase", 5]]);
    await bak("Eksi, deneme döneminden kaldı. Bu sayımda sıfırlandı. Şu anki stok: 0", "The minus is from the trial period. This count set it to zero. Stock now: 0");
  });

  test("denemede uygulanıp gerçek olmayan sayım: satırda stoğa girmediği yazar, iptal edilen sayımda kalanları gizlemez; devri yoldaysa sayılmış sayılır", async () => {
    const { sayilmayanNotlari, unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const bitir = () => kasa.kasaOzetiYaz(N, { kasa: KASA, anahtar: `ozet-${++anahtar}`, egitim: true, an: kasaAni(), neden: "deneme_bitti", gun: null, bakiyeler: [], disarida: 0 } as unknown as Parameters<typeof kasa.kasaOzetiYaz>[1], o.db);
    // Stoğu koruyan kasa sıfırdan başladığını söyler; eskisi yalnız gerçek özetini gönderir
    for (const seviye of [4, 3]) {
      await o.db.execute(sql`truncate magaza_stok_belgeleri cascade`);
      await o.db.delete(s.magazaStokOzetleri);
      await kasa.noteKasaStok(o.db, N, seviye);
      const A = await ac();
      await okut(A, ["havlu", 12], ["tabak", 4]);
      await okutKod(A, ["8680000000990", 2]);
      await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
      const D = await ac();
      await okut(D, ["havlu", 30]);
      await incelemeye(D, [["havlu", 30]], []);
      await uygula(D, "degistirme");
      await ozetYaz(true, [["havlu", 30]]);
      assert.equal((await unutulanOkutmalar(kim.mudur, A, N, o.db))?.urun, 1, "deneme sürerken havlu sayılmıştır");
      if (seviye === 4) {
        await ozetYaz(false, [["havlu", 30]]);
        assert.equal((await unutulanOkutmalar(kim.mudur, A, N, o.db))?.urun, 1, "devir bildirimi yolda");
        await bitir();
      }
      await ozetYaz(false, [["havlu", -1]]);
      const C = await ac();
      await okut(C, ["kase", 5]);
      await incelemeye(C, [["kase", 5]], [["havlu", -1]], false);
      const { satirlar } = await b.farkListesi(kim.mudur, C, N, {}, o.db);
      assert.deepEqual((await sayilmayanNotlari(kim.mudur, C, N, satirlar, o.db)).get(urun.havlu)?.baska, [{ id: D, tur: "deneme", adet: 30 }, { id: A, tur: "iptal", adet: 12 }], `seviye ${seviye}`);
      for (const dil of DILLER) {
        const onay = await ekran(C, dil);
        const { hucre } = satirOku(onay.html, "havlu");
        assert.ok(hucre.includes(dil === "tr" ? `Sayım #${D}: 30 adet sayıldı. O sayım denemedeydi, gerçek stoğa girmedi.` : `Counted in Count #${D}: 30 pcs. That count was in the trial, so it is not in the stock.`), hucre);
        for (const { yazi } of [onay, await ekran(A, dil)]) {
          assert.ok(yazi.includes(dil === "tr" ? "2 ürün (16 adet) stoğa girmedi ve o zamandan beri deneme dışında sayılmadı." : "2 products (16 pcs) scanned in "), yazi);
          assert.ok(yazi.includes(dil === "tr" ? "1 bilinmeyen barkod da o zamandan beri sayılmadı." : "have not been counted since, except in the trial."), yazi);
        }
      }
      await b.belgeyiIptalEt(kim.mudur, C, "Yeniden sayılacak", o.db);
      const E = await ac();
      await okut(E, ["havlu", 11], ["tabak", 4]);
      assert.deepEqual(await unutulanOkutmalar(kim.mudur, A, N, o.db).then((x) => [x?.urun, x?.bilinmeyen, x?.deneme]), [0, 1, undefined], "gerçek sayımda okutulunca kalkar");
    }
  });

  test("sıfırın altı: önceki sayımda sayılmış üründe neden yazılmaz, onay beklerken de onaydan sonra da; başka yerin ve iptal edilen sayımın sayımı nedeni kaldırmaz", async () => {
    const ilk = await ac();
    await okut(ilk, ["havlu", 3]);
    await incelemeye(ilk, [["havlu", 3]], [], false);
    await uygula(ilk, "degistirme", false, [["havlu", 3]]);
    const iptal = await ac();
    await okut(iptal, ["tabak", 4]);
    await b.belgeyiIptalEt(kim.mudur, iptal, "Yeniden sayılacak", o.db);
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -2], ["tabak", -1]], false);
    const bak = async (an: string) => {
      for (const dil of DILLER) {
        const { html } = await ekran(C, dil);
        const { hucre } = satirOku(html, "havlu");
        assert.ok(hucre.includes(dil === "tr" ? `Stok sıfırın altında görünüyor. Sayınca düzelir. Sayım #${ilk}: 3 adet sayıldı.` : `The stock shows below zero. Count it to put it right. Counted in Count #${ilk}: 3 pcs.`), `${an}: ${hucre}`);
        assert.doesNotMatch(hucre, /Sayılmadan satıl|Sold before/, an);
        assert.match(satirOku(html, "tabak").hucre, dil === "tr" ? /Sayılmadan satıldığı için/ : /Sold before it was counted,/, an);
      }
    };
    await bak("onay beklerken");
    await uygula(C, "degistirme", false);
    await ozetYaz(false, [["havlu", -2], ["tabak", -1], ["kase", 5]]);
    await bak("uygulandıktan sonra");
    // Deponun sayımı Mağaza'nın satırındaki nedeni değiştirmez
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Shed" }).returning({ id: s.magazaDepolari.id });
    await o.db.update(s.magazaStokBelgeleri).set({ depoId: depo.id }).where(eq(s.magazaStokBelgeleri.id, ilk));
    assert.match(satirOku((await ekran(C)).html, "havlu").hucre, /Sold before it was counted here, so the stock here shows below zero/);
  });

  test("sıfırın altı: deposu olan mağazada stok bu yerin payıdır ve öyle yazılır, başka yerde hiç sayım olmasa da", async () => {
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Store room" }).returning({ id: s.magazaDepolari.id });
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -1], ["tabak", -1]], false);
    await uygula(C, "degistirme", false);
    await ozetYaz(false, [["havlu", 10], ["tabak", 10], ["kase", 5]]);
    await o.db.update(s.magazaStokOzetleri).set({ depoBakiyeleri: [[depo.id, urun.tabak, 9], [depo.id, urun.havlu, 11]] });
    const { html } = await ekran(C);
    assert.match(satirOku(html, "tabak").hucre, /Stock was below zero at this count\. Stock here now: 1/);
    assert.match(satirOku(html, "havlu").hucre, /Sold before it was counted here, so the stock here shows below zero\. Count it here to put it right\./);
  });

  test("sıfırın altı: deneme bittikten sonraki gerçek satışın eksisi denemeden kalmış gibi yazılmaz; sayılması söylenir, sonra sayıldıysa söylenmez", async () => {
    const { C } = await senaryo();
    await ozetYaz(false, [["havlu", -3], ["tabak", 0], ["bardak", 0], ["tava", 3], ["kase", 5]]);
    for (const dil of DILLER) {
      const { html } = await ekran(C, dil);
      assert.match(satirOku(html, "havlu").hucre, dil === "tr" ? /Bu sayımdaki eksi deneme dönemindendi\. Şu anki stok: −3\. Sayınca düzelir\./ : /At this count the minus was from the trial period\. Stock now: −3\. Count it to put it right\./);
      assert.match(satirOku(html, "tabak").hucre, dil === "tr" ? /Eksi, deneme döneminden kaldı\. Şu anki stok: 0/ : /The minus is from the trial period\. Stock now: 0/);
    }
    const D = await ac();
    await okut(D, ["havlu", 4]);
    await incelemeye(D, [["havlu", 4]], [], false);
    await uygula(D, "degistirme", false);
    await ozetYaz(false, [["havlu", -1]]);
    const { hucre } = satirOku((await ekran(C)).html, "havlu");
    assert.match(hucre, /At this count the minus was from the trial period\. Stock now: −1/);
    assert.doesNotMatch(hucre, /Count it to put it right/);
  });

  test("sıfırın altı: Değiştirme ile onaylanınca da sayılması söylenir; denemesi gerçek olmadan geride kalan belgede söylenmez", async () => {
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -3]]);
    assert.match(satirOku((await ekran(C)).html, "havlu").hucre, /Sold before it was counted, so the stock shows below zero\. Count it to put it right\./);
    await uygula(C, "degistirme");
    for (const dil of DILLER) assert.match(satirOku((await ekran(C, dil)).html, "havlu").hucre, dil === "tr" ? /Bu sayımda stok sıfırın altındaydı\. Sayınca düzelir\./ : /Stock was below zero at this count\. Count it to put it right\./);
    await ozetYaz(true, [["havlu", -3]]);
    assert.match(satirOku((await ekran(C)).html, "havlu").hucre, /the stock shows below zero/);
    await ozetYaz(false, [["tabak", 2]]);
    const { hucre } = satirOku((await ekran(C)).html, "havlu");
    assert.match(hucre, /Stock was below zero at this count\./);
    assert.doesNotMatch(hucre, /shows below zero|Count it|Stock now/);
  });

  test("unutulan okutma: ürün sonra başka yerde sayıldıysa not durur ama hangi yerde sayılmadığını yazar", async () => {
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Back room" }).returning({ id: s.magazaDepolari.id });
    const A = await ac();
    await okut(A, ["havlu", 12]);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    const D = await ac({ depo: depo.id });
    await okut(D, ["havlu", 30]);
    await incelemeye(D, [["havlu", 30]], [], false);
    await uygula(D, "degistirme", false);
    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", 3]], false);
    for (const dil of DILLER) {
      const onay = await ekran(C, dil);
      assert.ok(satirOku(onay.html, "havlu").hucre.includes(dil === "tr" ? `Sayım #${D} (Back room): 30 adet sayıldı.` : `Counted in Count #${D} (Back room): 30 pcs.`));
      for (const yazi of [onay.yazi, (await ekran(A, dil)).yazi]) {
        assert.ok(yazi.includes(dil === "tr" ? "stoğa girmedi ve o zamandan beri burada (Mağaza) sayılmadı." : "did not go into the stock and has not been counted here (Shop floor) since."), yazi);
        assert.doesNotMatch(yazi, /o zamandan beri sayılmadı|counted since/);
      }
    }
    // Deponun iptal edilen sayımında deponun adı (mağazada aynı anda tek açık sayım olur)
    await b.belgeyiIptalEt(kim.mudur, C, "Yeniden sayılacak", o.db);
    const E = await ac({ depo: depo.id });
    await okut(E, ["tabak", 2]);
    await b.belgeyiIptalEt(kim.mudur, E, "Yeniden sayılacak", o.db);
    assert.match((await ekran(E)).yazi, /1 product \(2 pcs\) scanned in this count did not go into the stock and has not been counted here \(Back room\) since\./);
  });

  test("uygulanmış sayımda tanınmadan kalan kod: ürünü sonradan eklenince sayılmış görünmez, unutulan okutmayı gizlemez", async () => {
    const { sayilmayanNotlari, unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const KOD = "8680000000082";
    const A = await ac();
    await okutKod(A, [KOD, 7]);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    const B = await ac();
    await okut(B, ["tava", 3]);
    await okutKod(B, [KOD, 6]);
    await incelemeye(B, [["tava", 3]], [], false);
    assert.equal(await unutulanOkutmalar(kim.mudur, A, N, o.db), null, "kod sonraki sayımda da okutuldu");
    await uygula(B, "degistirme", false);
    const [yeni] = await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad: "Late Jug", barkod: KOD, fiyat: 100_00 }).returning({ id: s.perakendeUrunler.id });
    const C = await ac();
    await okut(C, ["tava", 3]);
    await incelemeye(C, [["tava", 3]], [], false);
    await o.db.insert(s.magazaStokBelgeSatirlari).values({ belgeId: C, urunId: yeni.id, sayilan: 0, sayilmadi: true, beklenen: 3, fark: -3 });
    for (const id of [A, C]) assert.deepEqual(await unutulanOkutmalar(kim.mudur, id, N, o.db).then((x) => [x?.urun, x?.adet, x?.satirlar[0]?.urunId]), [1, 7, yeni.id], `belge ${id === A ? "A" : "C"}`);
    const { satirlar } = await b.farkListesi(kim.mudur, C, N, {}, o.db);
    assert.deepEqual((await sayilmayanNotlari(kim.mudur, C, N, satirlar, o.db)).get(yeni.id)?.baska, [{ id: A, tur: "iptal", adet: 7 }], "B'nin satırı yok");
    await o.db.update(s.perakendeUrunler).set({ barkod: null, arsivlendiAt: new Date() }).where(eq(s.perakendeUrunler.id, yeni.id));
  });

  test("başka sayımda okutulmuş: aynı şubenin bütün yerleri, başka yerdeki sayım yerinin adıyla; geri alınan okutma ve sonradan tanınan kod hesaba girer; sorgu sayısı satırla artmaz", async () => {
    const { sayilmayanNotlari } = await import("../src/server/perakende/sayilmayan-satir");
    const YENI = "8680000000068";
    // İptal edilen: 12 okutulmuş, 2'si geri alınmış; kataloğa sonradan girecek bir kod ve net adedi sıfır olan ürün
    const A = await ac();
    await okut(A, ["havlu", 12], ["tabak", 4], ["tabak", 1]);
    await okutKod(A, [YENI, 7]);
    const okutmalar = await o.db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, A));
    const an = new Date().toISOString();
    await b.okutmalariYaz(kim.personel, A, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: okutmalar.filter((x) => x.urunId === urun.tabak).map((x) => ({ id: randomUUID(), barkod: x.barkod, urunId: null, adet: -x.adet, zaman: an, geriAlinan: x.id })) }, o.db);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    const [yeni] = await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad: "New Mug", barkod: YENI, fiyat: 100_00 }).returning({ id: s.perakendeUrunler.id });
    // Başka yerin ve başka şubenin sayımı
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Attic" }).returning({ id: s.magazaDepolari.id });
    const D = await ac({ depo: depo.id });
    await okut(D, ["havlu", 50]);
    await b.belgeyiIptalEt(kim.mudur, D, "Yeniden sayılacak", o.db);
    await o.db.insert(s.branches).values({ ...KENYA, id: "mombasa", name: "Mombasa", sortOrder: 9, features: ["stok", "sayim"] }).onConflictDoNothing();
    const M = (await b.belgeAc(kim.yonetici, "mombasa", { tur: "sayim", kapsam: "tam" }, o.db)).id;
    await o.db.insert(s.magazaStokOkutmalari).values({ id: randomUUID(), belgeId: M, urunId: urun.havlu, barkod: null, adet: 99, cihaz: "telefon-test-02", zaman: new Date(), istemciZamani: new Date() });

    const C = await ac();
    await okut(C, ["kase", 5]);
    await incelemeye(C, [["kase", 5]], [["havlu", -1], ["tabak", 6], ["bardak", 2]]);
    await o.db.insert(s.magazaStokBelgeSatirlari).values({ belgeId: C, urunId: yeni.id, sayilan: 0, sayilmadi: true, beklenen: 3, fark: -3 });
    const { satirlar } = await b.farkListesi(kim.mudur, C, N, {}, o.db);
    const oku = async (l: typeof satirlar, kisi = kim.mudur) => {
      const sorgular: string[] = [];
      const gunluklu = new Proxy(o.db, { get: (h, k) => (k === "select" || k === "selectDistinct" ? (...a: unknown[]) => (sorgular.push(String(k)), (h[k] as (...x: unknown[]) => unknown)(...a)) : Reflect.get(h, k)) });
      return { notlar: await sayilmayanNotlari(kisi, C, N, l, gunluklu), sorgu: sorgular.length };
    };
    const hepsi = await oku(satirlar);
    assert.deepEqual(hepsi.notlar.get(urun.havlu)?.baska, [{ id: D, tur: "iptal", adet: 50, yer: "Attic" }, { id: A, tur: "iptal", adet: 12 }], "başka yer adıyla, başka şube yok");
    assert.ok(satirOku((await ekran(C)).html, "havlu").hucre.includes(`Scanned in Count #${D} (Attic): 50 pcs. That count was cancelled, so it is not in the stock.`));
    assert.deepEqual(hepsi.notlar.get(urun.tabak)?.baska, [], "geri alınan okutma sayılmaz");
    assert.deepEqual(hepsi.notlar.get(urun.bardak)?.baska, []);
    assert.deepEqual(hepsi.notlar.get(yeni.id)?.baska, [{ id: A, tur: "iptal", adet: 7 }], "okutulduğunda tanınmayan kod");
    assert.equal(hepsi.notlar.has(urun.kase), false, "sayılan satırın notu yok");
    assert.equal((await oku(satirlar.filter((x) => x.urunId === urun.havlu))).sorgu, hepsi.sorgu, "bir satır ile dört satır aynı sayıda sorgu");
    await assert.rejects(sayilmayanNotlari(kim.personel, C, N, satirlar, o.db), "sayan alamaz");
    await assert.rejects(sayilmayanNotlari(kim.yonetici, M, N, satirlar, o.db), "başka şubenin belgesi");
    await o.db.update(s.perakendeUrunler).set({ barkod: null, arsivlendiAt: new Date() }).where(eq(s.perakendeUrunler.id, yeni.id));
  });

  test("sıra: Hepsi'nde sayılanlar önce, sayılmayanlar sonra, sayfalar arasında da; öbür süzgeçlerin sırası aynı", async () => {
    const { C } = await senaryo();
    const id = await ac();
    await okut(id, ["tava", 3], ["kase", 5]);
    await incelemeye(id, [["tava", 3], ["kase", 5]], [["havlu", 2], ["tabak", 9], ["bardak", -1]], false);
    const adlar = async (belge: number, ek: Parameters<typeof b.farkListesi>[3] = {}) => (await b.farkListesi(kim.mudur, belge, N, ek, o.db)).satirlar.map((x) => x.ad);
    assert.deepEqual(await adlar(id), ["Pan", "Zebra Bowl", "Cup", "Plate", "Tea Towel"]);
    assert.deepEqual([...(await adlar(id, { boy: 2, sayfa: 1 })), ...(await adlar(id, { boy: 2, sayfa: 2 })), ...(await adlar(id, { boy: 2, sayfa: 3 }))], await adlar(id), "sayfalar");
    assert.deepEqual(await adlar(C), ["Zebra Bowl", "Cup", "Pan", "Plate", "Tea Towel"]);
    assert.deepEqual(await adlar(id, { suzgec: "sayilmayan" }), ["Plate", "Tea Towel", "Cup"]);
    assert.deepEqual(await adlar(id, { suzgec: "fark" }), ["Zebra Bowl", "Pan"]);
    // Ada göre sıralanan öbür süzgeç: sayılan ve sayılmayan karışık kalır
    await o.db.update(s.magazaStokBelgeSatirlari).set({ uygulanmadi: "urun_yok" }).where(eq(s.magazaStokBelgeSatirlari.belgeId, id));
    assert.deepEqual(await adlar(id, { suzgec: "uygulanmadi" }), ["Cup", "Pan", "Plate", "Tea Towel", "Zebra Bowl"]);
  });

  test("iptal penceresi: okutulan ürün, adet ve bilinmeyen barkod; geri alınan girmez; yalnız yetkili; sayım değişmez", async () => {
    const { stokIptalOzeti } = await import("../src/server/actions/stok-belgesi");
    const id = await ac();
    await girisYap(o, kim.mudur.id, N);
    assert.deepEqual(await stokIptalOzeti(id), { ok: true, data: { urun: 0, adet: 0, bilinmeyen: 0 } }, "okutma yok");
    await okut(id, ["havlu", 12], ["havlu", 2], ["tabak", 4], ["bardak", 1]);
    await okutKod(id, ["8680000000990", 3], ["8680000000990", 1], ["8680000000983", 1]);
    const an = new Date().toISOString();
    const [x] = (await o.db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, id))).filter((r) => r.urunId === urun.bardak);
    await b.okutmalariYaz(kim.personel, id, { cihaz: "telefon-test-01", cihazAdi: "Zebra", gonderim: an, olaylar: [{ id: randomUUID(), barkod: x.barkod, urunId: null, adet: -1, zaman: an, geriAlinan: x.id }] }, o.db);
    const once = await fotograf();
    assert.deepEqual(await stokIptalOzeti(id), { ok: true, data: { urun: 2, adet: 18, bilinmeyen: 2 } });
    assert.equal(await fotograf(), once);
    await girisYap(o, kim.personel.id, N);
    await assert.rejects(stokIptalOzeti(id), "sayan alamaz");
  });

  test("unutulan okutma: sonraki tam sayımın onayında yazılır, ürün sayılınca kendiliğinden kalkar; onayı durdurmaz, stoğa yazmaz", async () => {
    const { unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const oku = async (id: number) => {
      const r = await unutulanOkutmalar(kim.mudur, id, N, o.db);
      return r && { urun: r.urun, adet: r.adet, bilinmeyen: r.bilinmeyen, satirlar: r.satirlar.map((x) => [x.ad, x.adet]), kaynaklar: r.kaynaklar };
    };
    // Önceki uygulanmış sayımda sayılmış ürün de iptal edilende okutulduysa o okutma stoğa girmemiştir
    const ilk = await ac();
    await okut(ilk, ["bardak", 2], ["tava", 3]);
    await incelemeye(ilk, [["bardak", 2], ["tava", 3]], [], false);
    await uygula(ilk, "degistirme", false);
    const A = await ac();
    await okut(A, ["havlu", 12], ["tabak", 4], ["bardak", 1]);
    await okutKod(A, ["8680000000990", 3], ["8680000000983", 1]);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    const kaynaklar = [{ id: A, geriCekildi: false }];
    assert.deepEqual(await oku(A), { urun: 3, adet: 17, bilinmeyen: 2, satirlar: [["Cup", 1], ["Plate", 4], ["Tea Towel", 12]], kaynaklar });
    // Başka yerin iptal edilen sayımı katılmaz; aynı yerde yeniden iptal edilende ürün bir kez, son adediyle
    const [depo] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Cellar" }).returning({ id: s.magazaDepolari.id });
    const D = await ac({ depo: depo.id });
    await okut(D, ["kase", 50], ["havlu", 9]);
    await b.belgeyiIptalEt(kim.mudur, D, "Yeniden sayılacak", o.db);
    const A2 = await ac();
    await okut(A2, ["havlu", 10]);
    await b.belgeyiIptalEt(kim.mudur, A2, "Yeniden sayılacak", o.db);

    const C = await ac();
    await okut(C, ["tava", 3], ["tabak", 4]);
    await okutKod(C, ["8680000000983", 1]);
    assert.equal((await oku(A))?.urun, 2, "süren sayımda okutulan ürün kalkar");
    await incelemeye(C, [["tava", 3], ["tabak", 4]], [["bardak", 2]], false);
    assert.deepEqual(await oku(C), { urun: 2, adet: 11, bilinmeyen: 1, satirlar: [["Cup", 1], ["Tea Towel", 10]], kaynaklar: [{ id: A2, geriCekildi: false }, { id: A, geriCekildi: false }] });
    const once = await fotograf();
    for (const dil of DILLER) {
      const { html, yazi } = await ekran(C, dil);
      assert.ok(yazi.includes(dil === "tr" ? "İptal edilen bir sayımda okutulan 2 ürün (11 adet) stoğa girmedi ve o zamandan beri burada (Mağaza) sayılmadı. Bu sayımda da okutulmadı. Eklemek için saymaya devam edin ya da yeni bir sayımda okutun." : "2 products (11 pcs) scanned in a cancelled count did not go into the stock and have not been counted here (Shop floor) since. They were not scanned in this count either. To add them, reopen this count or scan them in a new one."), yazi);
      assert.ok(yazi.includes(dil === "tr" ? "İptal edilen bir sayımda okutulan 1 bilinmeyen barkod da o zamandan beri burada (Mağaza) sayılmadı." : "1 unknown barcode scanned in a cancelled count has not been counted here (Shop floor) since either."), yazi);
      assert.match(html, /data-onay-paneli=""[^]*data-unutulan=""[^]*data-onayla=""/, "onay kartının içinde");
      for (const id of [A, A2]) assert.match(html, new RegExp(`data-unutulan-sayim="${id}"[^>]*href="/panel/magaza/sayim/${id}"`));
      assert.doesNotMatch(html, /<input[^>]*type="radio"[^>]*checked/, "karar seçili gelmez");
    }
    assert.equal(await fotograf(), once, "okumak yazmaz");
    // Sayan görmez: ne sayfada ne veri katmanında
    const sayan = await ekran(A, "en", kim.personel);
    assert.doesNotMatch(sayan.html, /data-unutulan|data-baska-sayim|data-eksi-notu/);
    assert.doesNotMatch(sayan.yazi, /pcs|not go into the stock/);
    await assert.rejects(unutulanOkutmalar(kim.personel, A, N, o.db));
    await assert.rejects(unutulanOkutmalar(kim.yonetici, A, "mombasa", o.db), "başka şube");
    // Onay bugünkü gibi; kategori sayımında ve onaylanmış sayımda not yok
    await uygula(C, "degistirme", false);
    assert.equal(await oku(C), null, "onaylanmış sayım");
    assert.deepEqual((await oku(A))?.satirlar, [["Cup", 1], ["Tea Towel", 12]]);
    // Geri çekilen sayımın okutması da stoğa girmemiştir: ürünü sayılmış saymaz
    const G = await ac();
    await okut(G, ["havlu", 12], ["bardak", 1], ["kase", 2]);
    await incelemeye(G, [["havlu", 12], ["bardak", 1], ["kase", 2]], [], false);
    assert.equal(await oku(A).then((x) => x?.urun), 0);
    assert.equal(await oku(A).then((x) => x?.bilinmeyen), 1);
    assert.equal(await oku(G).then((x) => x?.urun), 0, "hepsi bu sayımda okutuldu");
    const { surum } = await b.sayimiOnayla(kim.mudur, G, await bakilmisOnay(b, kim.mudur, G, "degistirme", o.db), o.db);
    await b.belgeyiGeriCek(kim.mudur, G, "Fark hatalı", o.db, surum);
    assert.equal((await oku(A))?.urun, 2, "geri çekilince yeniden görünür");
    assert.match((await ekran(G)).yazi, /3 products \(15 pcs\) scanned in this count did not go into the stock/);
    const S = await ac();
    await okut(S, ["havlu", 12]);
    await incelemeye(S, [["havlu", 12]], [], false);
    assert.match((await ekran(S)).yazi, /2 products \(3 pcs\) scanned in a cancelled or withdrawn count did not go into the stock/);
    await o.db.update(s.magazaStokBelgeleri).set({ kapsam: "bolum", kapsamKategoriler: ["Kitchen"] }).where(eq(s.magazaStokBelgeleri.id, S));
    assert.equal(await oku(S), null, "kategori sayımı");
  });

  test("unutulan okutma: okutulunca tanınmayan ama bugün ürünü olan kod ürün sayılır, o ürün sayılınca kalkar; sonraki sayımlar ne kadar çok olursa olsun kendi sayfasında kalır, onay kartında pencereden çıkar", async () => {
    const { unutulanOkutmalar } = await import("../src/server/perakende/sayilmayan-satir");
    const { SAYIM_PENCERESI } = await import("../src/lib/perakende/sayilmayan-satir");
    const KOD = "8680000000075";
    const A = await ac();
    await okutKod(A, [KOD, 7]);
    await b.belgeyiIptalEt(kim.mudur, A, "Yeniden sayılacak", o.db);
    assert.deepEqual(await unutulanOkutmalar(kim.mudur, A, N, o.db).then((x) => [x?.urun, x?.bilinmeyen]), [0, 1]);
    assert.match((await ekran(A)).yazi, /1 unknown barcode scanned in this count has not been counted since\. Add this product to the catalogue, then scan it in a new count\./);
    const [yeni] = await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad: "Late Mug", barkod: KOD, fiyat: 100_00 }).returning({ id: s.perakendeUrunler.id });
    assert.deepEqual(await unutulanOkutmalar(kim.mudur, A, N, o.db).then((x) => [x?.urun, x?.adet, x?.bilinmeyen, x?.satirlar[0].urunId]), [1, 7, 0, yeni.id]);
    const C = await ac();
    await okutKod(C, [KOD, 7]);
    assert.equal(await unutulanOkutmalar(kim.mudur, A, N, o.db), null, "sayıldı");
    await b.belgeyiIptalEt(kim.mudur, C, "Yeniden sayılacak", o.db);
    assert.equal((await unutulanOkutmalar(kim.mudur, A, N, o.db))?.urun, 1);
    for (let i = 0; i < SAYIM_PENCERESI; i++) await b.belgeyiIptalEt(kim.mudur, await ac(), "Yeniden sayılacak", o.db);
    assert.deepEqual(await unutulanOkutmalar(kim.mudur, A, N, o.db).then((x) => [x?.urun, x?.adet, x?.kaynaklar]), [1, 7, [{ id: A, geriCekildi: false }]], "kendi sayfasında pencere yok");
    const E = await ac();
    await okut(E, ["tava", 3]);
    await incelemeye(E, [["tava", 3]], [], false);
    assert.equal(await unutulanOkutmalar(kim.mudur, E, N, o.db), null, "onay kartında pencerenin dışında");
    await uygula(E, "degistirme", false);
    const F = await ac();
    await okutKod(F, [KOD, 7]);
    assert.equal(await unutulanOkutmalar(kim.mudur, A, N, o.db), null, "pencereden uzun aradan sonra da sayılınca kalkar");
    await o.db.update(s.perakendeUrunler).set({ barkod: null, arsivlendiAt: new Date() }).where(eq(s.perakendeUrunler.id, yeni.id));
  });
});
