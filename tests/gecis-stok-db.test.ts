// Geçiş günü ve mağazanın stoğu gerçek Postgres'te (docs/ASILPOS.md › Geçiş günü, docs/MAGAZA-STOK.md › Mağaza'da eksiye düşen
// ürün). Kasa benzetimdir (tests/helpers/zamanli-kasa.ts): satışın hareketi, gerçek kasadaki gibi, yer taşımaz ve hep
// Mağaza'dandır. Bütün adlar, barkodlar ve adetler uydurma.
//
// GECIS_STOK_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/gecis-stok-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { GecisStokDurumu } from "../src/lib/asilpos/gecis-stok";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";
import { ZamanliKasa } from "./helpers/zamanli-kasa";

const URL_ = process.env.GECIS_STOK_TEST_DATABASE_URL;
const N = KENYA.id;
const duz = (html: string) => metin(html).replace(/\s+/g, " ").trim();

describe("geçiş günü ve mağazanın stoğu", { skip: !URL_ && "GECIS_STOK_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let kasa: ZamanliKasa;
  let depo: number;
  let urun: number[];
  let mudur: { id: number; name: string; role: "manager"; branchId: string };
  let personel: { id: number; name: string; role: "staff"; branchId: string };
  let gunlukluIstemci: postgres.Sql;
  let gunlukluDb: Ortam["db"];
  const gunluk: string[] = [];

  before(async () => {
    istemciKancalari("/panel/bugun");
    const ad = `laffogato_gecis_stok_${process.pid}`;
    o = await kur(URL_!, ad, "verili");
    const url = new URL(URL_!);
    url.pathname = `/${ad}`;
    gunlukluIstemci = postgres(url.href, { max: 2, onnotice: () => {} });
    gunlukluDb = drizzle(gunlukluIstemci, { schema: s, logger: { logQuery: (q) => void gunluk.push(q) } }) as unknown as Ortam["db"];
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul", "icdepo", "barkod"] }).where(eq(s.branches.id, N));
    const kisi = async <R extends "manager" | "staff">(name: string, role: R) => {
      const [{ id }] = await o.db.insert(s.users).values({ name, email: `gecis-${role}@ornek.com`, role, branchId: N, passwordHash: "x" }).returning({ id: s.users.id });
      return { id, name, role, branchId: N };
    };
    mudur = await kisi("Örnek Müdür", "manager");
    personel = await kisi("Örnek Personel", "staff");
    urun = (
      await o.db
        .insert(s.perakendeUrunler)
        .values(["Havlu", "Perde", "Tabak"].map((x, i) => ({ branchId: N, ad: `Örnek ${x}`, barkod: `ORN-G${i}`, fiyat: 500_00 })))
        .returning({ id: s.perakendeUrunler.id })
    ).map((x) => x.id);
    [{ id: depo }] = await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Arka depo" }).returning({ id: s.magazaDepolari.id });
    kasa = new ZamanliKasa(o.db, N, "KASA-ornek-0001", { belge: await import("../src/server/perakende/stok-belgesi"), kasa: await import("../src/server/perakende/stok-kasa"), cikti: await import("../src/server/perakende/stok-kasa-cikti") });
    await (await import("../src/server/perakende/stok-kasa")).noteKasaStok(o.db, N, 4);
  });
  after(async () => {
    await gunlukluIstemci?.end();
    await o?.kapat();
  });

  const gecis = async (id: string, db = o.db) => (await (await import("../src/server/sube-islemleri")).subeIslemVerisi(id, db))?.gecis;
  const stok = async (): Promise<GecisStokDurumu> => {
    const g = await gecis(N);
    assert.ok(g?.stok, "stoğu açık mağazada geçiş formu stoğu da taşır");
    return g.stok;
  };

  test("geçiş formu: özet yok, Mağaza 0, onay bekleyen sayım, deneme özeti; kafede alan da sorgu da yok", async () => {
    assert.deepEqual(await stok(), { ulke: "KE", ozet: null, sayimlar: [], denemede: null });

    kasa.oyna(depo, urun[0], 1, 18);
    kasa.oyna(depo, urun[1], 1, 5);
    await kasa.ozet();
    const bos = await stok();
    assert.deepEqual([bos.ozet?.magazaUrun, bos.ozet?.depoAdet], [0, 23]);

    // Sayım gerçek yolundan: sayılırken ve kasa hesaplarken bekleyen değildir, kasanın sonucu gelince onay bekler
    const b = await import("../src/server/perakende/stok-belgesi");
    const { id: sayim } = await b.belgeAc(mudur, N, { tur: "sayim", kapsam: "tam" } as never, o.db);
    const zaman = new Date().toISOString();
    await b.okutmalariYaz(mudur, sayim, { cihaz: "telefon-ornek-01", cihazAdi: "Örnek", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod: "ORN-G0", urunId: null, adet: 2, zaman, bolum: null }] }, o.db);
    await b.sayimiBitir(mudur, sayim, o.db);
    assert.deepEqual((await stok()).sayimlar, []);
    await kasa.sonuc(sayim);
    assert.deepEqual((await stok()).sayimlar, [sayim]);
    await b.belgeyiIptalEt(mudur, sayim, "Deneme bitti", o.db);
    assert.deepEqual((await stok()).sayimlar, []);

    // Deneme özeti gerçeğinden yenidir (gerçek özet gelince silinir): o okunur
    await o.db.insert(s.magazaStokOzetleri).values({ branchId: N, egitim: true, an: new Date(), neden: "belge", bakiyeler: [[urun[0], 7]], depoBakiyeleri: [], kasaKimligi: "KASA-ornek-0001", anahtar: "deneme-ozet-0001" });
    const deneme = await stok();
    assert.deepEqual([deneme.ozet?.magazaUrun, deneme.denemede], [1, "kalir"]);
    await o.db.delete(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.egitim, true));

    gunluk.length = 0;
    const kafe = await gecis("marina", gunlukluDb);
    assert.ok(kafe, "Marina'nın formu var");
    assert.equal("stok" in kafe, false);
    assert.ok(gunluk.length > 0, "günlüklü bağlantı kullanıldı");
    // Şubenin kayıt sayımı (branchUsageCount) her şubede bütün tabloları sayar: bu işten önce de vardı
    assert.deepEqual(gunluk.filter((q) => /magaza_stok_/.test(q) && !/^select count\(\*\)/.test(q)), [], "kafede mağaza tablosuna sorgu yok");
  });

  /** Bugün'ün mağaza kartı, kişinin oturumuyla */
  const kart = async (kisi: { id: number }) => {
    const { loadMagazaKarti } = await import("../src/app/panel/bugun/today-magaza");
    const { getCurrentUser } = await import("../src/server/auth/dal");
    await girisYap(o, kisi.id, N);
    const user = await getCurrentUser();
    assert.ok(user, "oturum");
    return loadMagazaKarti(user);
  };
  const ozetEkrani = async (secenek: object = {}) => (await import("../src/server/perakende/stok-ozeti")).stokOzetiEkrani(mudur, N, secenek);

  test("yalnız iç depodaki ürün satılınca Mağaza eksiye düşer: toplam artı kaldığı için ‘Tümü’ göstermez, uyarı müdüre söyler; transfer kaldırır", async () => {
    assert.equal((await ozetEkrani()).eksi, undefined, "satıştan önce uyarı yok");
    assert.equal((await kart(mudur))?.gun.eksi, undefined);

    // Kasa satışı engellemez; hareketin yeri yok: Mağaza'dan düşer
    kasa.oyna(null, urun[0], 2, -1);
    kasa.oyna(null, urun[2], 2, -2);
    await kasa.ozet();
    assert.deepEqual([kasa.stok(depo, urun[0]), kasa.stok(null, urun[0])], [18, -1]);

    const tumu = await ozetEkrani();
    assert.equal(tumu.satirlar.find((x) => x.id === urun[0])?.miktar, 17, "toplam artı: listede eksi görünmez");
    assert.deepEqual(tumu.eksi, { urun: 2, depoda: 1 });
    const liste = await ozetEkrani({ yer: null, suzgec: "eksi" });
    assert.deepEqual(liste.satirlar.map((x) => [x.id, x.miktar]), [[urun[0], -1], [urun[2], -2]], "uyarının bağlantısındaki liste");
    assert.equal(liste.toplam, tumu.eksi?.urun, "uyarının sayısı listeninki");

    const k = await kart(mudur);
    assert.deepEqual([k?.gun.eksi?.urun, k?.gun.eksi?.depoda], [2, 1]);
    const { TodayStore } = await import("../src/app/panel/bugun/today-magaza");
    const { createElement } = await import("react");
    const html = await ciz(createElement(TodayStore, { kart: { ...k!, dil: "tr" }, vardiya: null }));
    assert.match(duz(html), /Mağaza'da 2 ürün eksiye düştü \(kasanın .+ özetine göre\); 1 ürün iç depoda var/);
    assert.match(html, /href="\/panel\/magaza\/stok\?durum=eksi&yer=magaza"/);

    // Personel sayar ama stoğu görmez (kör sayım)
    assert.equal((await kart(personel))?.gun.eksi, undefined);

    // Çaresi: depo transferi ve mal kabul
    kasa.oyna(depo, urun[0], 3, -10);
    kasa.oyna(null, urun[0], 3, 10);
    kasa.oyna(null, urun[2], 3, 2);
    await kasa.ozet();
    assert.equal((await ozetEkrani()).eksi, undefined);
    assert.equal((await kart(mudur))?.gun.eksi, undefined);
  });

  test("Bugün: deneme özetindeki eksi haber olmaz; İç depolar kapatılınca toplamla okunur", async () => {
    await o.db.insert(s.magazaStokOzetleri).values({ branchId: N, egitim: true, an: new Date(), neden: "belge", bakiyeler: [[urun[0], -7]], depoBakiyeleri: [], kasaKimligi: "KASA-ornek-0001", anahtar: "deneme-ozet-0002" });
    assert.equal((await kart(mudur))?.gun.eksi, undefined);
    assert.deepEqual((await ozetEkrani({ deneme: true })).eksi, { urun: 1, depoda: 0 }, "deneme sekmesi kendi özetini söyler");
    await o.db.delete(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.egitim, true));

    kasa.oyna(null, urun[1], 4, -1);
    await kasa.ozet();
    assert.equal((await kart(mudur))?.gun.eksi?.urun, 1);
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul", "barkod"] }).where(eq(s.branches.id, N));
    // Yer seçimi yokken liste toplamı gösterir (4 adet): uyarı da onunla aynı
    assert.equal((await kart(mudur))?.gun.eksi, undefined);
    assert.equal((await ozetEkrani()).eksi, undefined);
  });

  const icDepolar = (acik: boolean) =>
    o.db
      .update(s.branches)
      .set({ features: ["stok", "sayim", "malkabul", ...(acik ? (["icdepo"] as const) : []), "barkod"] })
      .where(eq(s.branches.id, N));

  test("geçiş formu: İç depolar kapalıyken Stok özeti gibi toplamla (transfer açılamaz), açıkken Mağaza ile iç depo ayrı", async () => {
    // Mağaza: 0, −1, 0; iç depoda 8 ve 5
    kasa.oyna(null, urun[0], 5, -9);
    await kasa.ozet();
    await icDepolar(false);
    const kapali = await stok();
    assert.deepEqual([kapali.ozet?.magazaUrun, kapali.ozet?.depoAdet, "bekleyen" in kapali], [2, 0, false]);
    await icDepolar(true);
    const acik = await stok();
    assert.deepEqual([acik.ozet?.magazaUrun, acik.ozet?.depoAdet, "bekleyen" in acik], [0, 13, false], "bekleyen belge yok");
  });

  test("geçiş formu: ikinci kasanın denemesi okunmaz; deneme özeti yalnız kayıtlı kasa denemedeyken ya da gerçek özet yokken", async () => {
    await icDepolar(true);
    const { writeKasaKaydi } = await import("../src/server/asilpos/kasa-durumu");
    await writeKasaKaydi(o.db, N, { durum: "kurulu", kimlik: "KASA-ornek-0001", surum: null, at: new Date().toISOString(), by: "deneme", yol: "kod" });
    const denemeOzeti = (kasaKimligi: string) =>
      o.db.insert(s.magazaStokOzetleri).values({ branchId: N, egitim: true, an: new Date(), neden: "belge", bakiyeler: [[urun[0], 7]], depoBakiyeleri: [], kasaKimligi, anahtar: `deneme-${kasaKimligi}` });
    const sil = () => o.db.delete(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.egitim, true));

    await denemeOzeti("KASA-yedek-0002");
    const iki = await stok();
    assert.deepEqual([iki.ozet?.magazaUrun, iki.ozet?.depoAdet, iki.denemede], [0, 13, null], "canlı kasanın stoğu; öteki kasanın denemesi değil");
    await sil();
    await denemeOzeti("KASA-ornek-0001");
    const ayni = await stok();
    assert.deepEqual([ayni.ozet?.magazaUrun, ayni.denemede], [1, "kalir"], "kasanın kendisi denemede");
    await sil();
  });

  const okut = async (belge: number, barkod: string, adet: number) => {
    const b = await import("../src/server/perakende/stok-belgesi");
    const zaman = new Date().toISOString();
    await b.okutmalariYaz(mudur, belge, { cihaz: "telefon-ornek-01", cihazAdi: "Örnek", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod, urunId: null, adet, zaman, bolum: null }] }, o.db);
    return b;
  };
  const ac = async (girdi: object) => (await (await import("../src/server/perakende/stok-belgesi")).belgeAc(mudur, N, girdi as never, o.db)).id;

  test("transfer tamamlandı, kasa henüz uygulamadı: üç uyarı da yeniden transfer istemez, belgeyi söyler; kasa uygulayınca kalkar", async () => {
    await icDepolar(true);
    assert.deepEqual((await ozetEkrani()).eksi, { urun: 1, depoda: 1 });
    const id = await ac({ tur: "transfer", depo, hedefDepo: null });
    const b = await okut(id, "ORN-G1", 5);
    assert.deepEqual((await ozetEkrani()).eksi, { urun: 1, depoda: 1 }, "taslak transfer kasayı beklemez");
    assert.equal((await b.belgeyiTamamla(mudur, id, o.db)).durum, "onaylandi");

    const beklenen = { urun: 1, depoda: 0, bekleyen: { belgeler: [{ id, tur: "transfer" }], duzelen: 1 } };
    assert.deepEqual((await ozetEkrani()).eksi, beklenen);
    const k = await kart(mudur);
    const { an, ...eksi } = k!.gun.eksi!;
    assert.ok(an);
    assert.deepEqual(eksi, beklenen);
    const { TodayStore } = await import("../src/app/panel/bugun/today-magaza");
    const { createElement } = await import("react");
    const html = await ciz(createElement(TodayStore, { kart: { ...k!, dil: "tr" }, vardiya: null }));
    assert.match(duz(html), new RegExp(`özetine göre\\); transfer #${id} tamamlandı, kasanın uygulaması bekleniyor`));
    assert.doesNotMatch(duz(html), /taşıyın/);
    assert.ok(html.includes(`href="/panel/magaza/depo-transferi/${id}"`));

    const g = await stok();
    assert.deepEqual([g.ozet?.magazaUrun, g.bekleyen?.belgeler, g.bekleyen?.depoda], [0, [{ id, tur: "transfer" }], 8]);
    const adres = new URL(g.bekleyen!.adres);
    assert.deepEqual([adres.pathname, adres.search], [`/panel/magaza/depo-transferi/${id}`, `?sube=${N}`], "konsol başka alan adında: mutlak adres, şubesiyle");

    // Transferin kasaya gitmesi iç depolar kapanınca da sürer ama yer ayrılmaz: toplam değişmez, haber değildir
    await icDepolar(false);
    assert.equal((await ozetEkrani()).eksi, undefined);
    assert.equal("bekleyen" in (await stok()), false);
    await icDepolar(true);

    assert.equal(await kasa.uygula(id), "uygulandi");
    await kasa.ozet();
    assert.equal((await ozetEkrani()).eksi, undefined);
    assert.equal((await kart(mudur))?.gun.eksi, undefined);
    const son = await stok();
    assert.deepEqual([son.ozet?.magazaUrun, "bekleyen" in son], [1, false]);
  });

  test("Mağaza 0'ken tamamlanmış mal kabul ve bitmiş sayım: yeniden sayım ya da mal kabul istenmez; onay bekleyen sayım kendi uyarısında", async () => {
    kasa.oyna(null, urun[1], 6, -4);
    await kasa.ozet();
    const bekleyen = async () => (await stok()).bekleyen?.belgeler;
    assert.equal(await bekleyen(), undefined);

    const kabul = await ac({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme" });
    const b = await okut(kabul, "ORN-G2", 3);
    await b.belgeyiTamamla(mudur, kabul, o.db);
    assert.deepEqual(await bekleyen(), [{ id: kabul, tur: "mal_kabul" }]);
    assert.equal(await kasa.uygula(kabul), "uygulandi");
    kasa.oyna(null, urun[2], 7, -3);
    await kasa.ozet();
    assert.equal(await bekleyen(), undefined);

    const sayim = await ac({ tur: "sayim", kapsam: "tam", acilis: true });
    await okut(sayim, "ORN-G0", 2);
    assert.equal(await bekleyen(), undefined, "süren sayım kasayı beklemez");
    await b.sayimiBitir(mudur, sayim, o.db);
    assert.deepEqual(await bekleyen(), [{ id: sayim, tur: "sayim", hesapta: true }]);
    await kasa.sonuc(sayim);
    const onayda = await stok();
    assert.deepEqual([onayda.sayimlar, "bekleyen" in onayda], [[sayim], false]);
    await b.sayimiOnayla(mudur, sayim, { sayilmayanlar: "degistirme" }, o.db);
    const onayli = await stok();
    assert.deepEqual([onayli.sayimlar, onayli.bekleyen?.belgeler], [[], [{ id: sayim, tur: "sayim" }]]);
    assert.equal(await kasa.uygula(sayim), "uygulandi");
    await kasa.ozet();
    assert.deepEqual([(await stok()).ozet?.magazaUrun, await bekleyen()], [1, undefined]);

    // İç depodaki transfer Mağaza'ya girmez
    await o.db.insert(s.magazaDepolari).values({ branchId: N, ad: "Üst depo" });
    kasa.oyna(null, urun[0], Date.now() + 1, -2);
    await kasa.ozet();
    const [ust] = await o.db.select({ id: s.magazaDepolari.id }).from(s.magazaDepolari).where(eq(s.magazaDepolari.ad, "Üst depo"));
    const arada = await ac({ tur: "transfer", depo, hedefDepo: ust.id });
    await okut(arada, "ORN-G0", 1);
    await b.belgeyiTamamla(mudur, arada, o.db);
    assert.deepEqual([(await stok()).ozet?.magazaUrun, await bekleyen()], [0, undefined]);
  });

  test("iç depoya mal kabul ve iç deponun sayımı kasayı beklerken: üç uyarı da belgeyi yeriyle söyler, yeniden mal kabul istemez; İç depolar kapalıyken okunmaz", async () => {
    // Mağaza'da tabak −3, iç depoda hiç yok
    kasa.oyna(null, urun[2], Date.now() + 1, -3);
    await kasa.ozet();
    assert.deepEqual((await ozetEkrani()).eksi, { urun: 1, depoda: 0 });

    const kabul = await ac({ tur: "mal_kabul", kaynakTur: "duzeltme", not: "Deneme", depo });
    const b = await okut(kabul, "ORN-G2", 50);
    await b.belgeyiTamamla(mudur, kabul, o.db);
    const belge = { id: kabul, tur: "mal_kabul", depo: "Arka depo" };
    const beklenen = { urun: 1, depoda: 0, bekleyen: { belgeler: [belge], duzelen: 0, depoyaGelen: 1 } };
    assert.deepEqual((await ozetEkrani()).eksi, beklenen);
    const { an, ...eksi } = (await kart(mudur))!.gun.eksi!;
    assert.ok(an);
    assert.deepEqual(eksi, beklenen);
    const g = await stok();
    assert.deepEqual([g.ozet?.magazaUrun, g.ozet?.depoAdet, g.bekleyen?.belgeler, g.bekleyen?.depoda], [0, 8, [belge], 58]);
    assert.equal(new URL(g.bekleyen!.adres).pathname, `/panel/magaza/mal-kabul/${kabul}`);

    await icDepolar(false);
    assert.deepEqual((await ozetEkrani()).eksi, { urun: 1, depoda: 0 }, "yer ayrılmaz: bugünkü gibi");
    await icDepolar(true);

    assert.equal(await kasa.uygula(kabul), "uygulandi");
    await kasa.ozet();
    assert.deepEqual((await ozetEkrani()).eksi, { urun: 1, depoda: 1 }, "şimdi iç depoda: transfer");
    assert.equal("bekleyen" in (await stok()), false);

    const sayim = await ac({ tur: "sayim", kapsam: "tam", depo });
    await okut(sayim, "ORN-G1", 2);
    await b.sayimiBitir(mudur, sayim, o.db);
    const hesapta = await stok();
    assert.deepEqual([hesapta.bekleyen?.belgeler, hesapta.bekleyen?.depoda], [[{ id: sayim, tur: "sayim", depo: "Arka depo", hesapta: true }], 58]);
    await kasa.sonuc(sayim);
    await b.sayimiOnayla(mudur, sayim, { sayilmayanlar: "degistirme" }, o.db);
    const onayli = await stok();
    assert.deepEqual([onayli.bekleyen?.belgeler, onayli.bekleyen?.depoda], [[{ id: sayim, tur: "sayim", depo: "Arka depo" }], 60]);
  });
});
