// Sayım onaylanmadan önce bakılacaklar (docs/MAGAZA-STOK.md › Onaylamadan önce bakın), gerçek Postgres'te, veri katmanının kendi
// işlevleri, kasanın benzetimi (tests/helpers/sayim-kasasi.ts) ve sayfanın sunucu çizimiyle.
//
// SAYIM_UYARILARI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sayim-onay-uyarilari-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { ReactElement } from "react";

import { belgeYolu } from "../src/lib/perakende/magaza-ekranlari";
import { gerekenIsaretler, type OnayNoktalari } from "../src/lib/perakende/onay-noktalari";
import * as s from "../src/server/db/schema";
import { magazaKusurlari } from "./helpers/kafe-sozu";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { SayimKasasi } from "./helpers/sayim-kasasi";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.SAYIM_UYARILARI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_uyarilar_${process.pid}`;
const N = KENYA.id;
const KASA = "KASA-nairobi-A1";
const DILLER = ["tr", "en"] as const;
type Dil = (typeof DILLER)[number];
/** Testin kişi adları ve yazdığı not: veri */
const ADLAR = ["Yönetici", "mudur", "personel", "Yeniden sayılacak"];
type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;
type Karar = "degistirme" | "sifirla";

describe("onaylamadan önce bakılacaklar, veritabanında", { skip: !SERVER_URL && "SAYIM_UYARILARI_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasaModulu: typeof import("../src/server/perakende/stok-kasa");
  let cikti: typeof import("../src/server/perakende/stok-kasa-cikti");
  let katalog: typeof import("../src/server/perakende/katalog");
  let kasa: SayimKasasi;
  const kim = {} as Record<"yonetici" | "mudur" | "personel", Kisi>;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul", "icdepo", "barkod"] }).where(eq(s.branches.id, N));
    kim.yonetici = { id: o.users.admin, name: "Yönetici", role: "admin", branchId: null };
    for (const [ad, role] of [["mudur", "manager"], ["personel", "staff"]] as const) {
      const [r] = await o.db.insert(s.users).values({ name: ad, email: `uyarilar-${ad}@ornek.com`, role, branchId: N, passwordHash: "x" }).returning({ id: s.users.id });
      kim[ad] = { id: r.id, name: ad, role, branchId: N };
    }
    b = await import("../src/server/perakende/stok-belgesi");
    kasaModulu = await import("../src/server/perakende/stok-kasa");
    cikti = await import("../src/server/perakende/stok-kasa-cikti");
    katalog = await import("../src/server/perakende/katalog");
    istemciKancalari("/panel/magaza/sayim");
  });
  after(async () => {
    await o?.kapat();
  });
  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    await o.db.execute(sql`truncate magaza_stok_belgeleri, magaza_depolari, perakende_urunler cascade`);
    await o.db.delete(s.magazaStokOzetleri);
    await kasaModulu.noteKasaStok(o.db, N, 4);
    kasa = new SayimKasasi(o.db, N, KASA, { belge: b, kasa: kasaModulu, cikti }, ilerle);
  });

  /** `kur` saati dondurur: hangi bildirimin yeni olduğu kurala girer */
  function ilerle(): Date {
    mock.timers.tick(1000);
    return new Date();
  }
  let kod = 0;
  const barkodYap = () => `BRK-${String(++kod).padStart(5, "0")}`;
  /** Ürünler; `kasada`: kasa ürünü çekmiş */
  const urunler = async (ad: string, n: number, kasada = true): Promise<{ id: number; barkod: string }[]> => {
    const satirlar = await o.db
      .insert(s.perakendeUrunler)
      .values(Array.from({ length: n }, (_, i) => ({ branchId: N, ad: `${ad} ${String(i + 1).padStart(2, "0")}`, barkod: barkodYap(), fiyat: 500_00 })))
      .returning({ id: s.perakendeUrunler.id, barkod: s.perakendeUrunler.barkod });
    if (kasada) for (const x of satirlar) kasa.bilinen.add(x.id);
    return satirlar.map((x) => ({ id: x.id, barkod: x.barkod! }));
  };
  const okut = async (belge: number, liste: readonly (readonly [string, number])[], telefon: { cihaz?: string; kisi?: Kisi; kuyrukta?: number } = {}) => {
    const an = ilerle().toISOString();
    for (let i = 0; i < liste.length; i += 200)
      await b.okutmalariYaz(
        telefon.kisi ?? kim.personel,
        belge,
        { cihaz: telefon.cihaz ?? "telefon-test-01", cihazAdi: "TC21", gonderim: an, olaylar: liste.slice(i, i + 200).map(([barkod, adet]) => ({ id: randomUUID(), barkod, urunId: null, adet, zaman: an })) },
        o.db,
        { kuyrukta: telefon.kuyrukta ?? 0 },
      );
  };
  const ac = async (ek: Record<string, unknown> = {}) => (await b.belgeAc(kim.mudur, N, { tur: "sayim", kapsam: "tam", ...ek } as Parameters<typeof b.belgeAc>[2], o.db)).id;
  const bitir = async (id: number) => {
    await b.sayimiBitir(kim.mudur, id, o.db);
    await kasa.sonuc(id);
  };
  const noktalar = async (id: number): Promise<OnayNoktalari | undefined> => (await b.farkListesi(kim.mudur, id, N, {}, o.db)).noktalar;
  const belge = async (id: number) => (await o.db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const onayla = async (id: number, sayilmayanlar: Karar, bakilan?: readonly string[], ek: { surum?: number | null; kisi?: Kisi } = {}) =>
    b.sayimiOnayla(ek.kisi ?? kim.mudur, id, { sayilmayanlar, surum: ek.surum === undefined ? (await belge(id)).surum : ek.surum, ...(bakilan ? { bakilan } : {}) }, o.db);
  /** Baştan sona uygulanmış belge: sayım, mal kabul, çıkış ya da transfer */
  const sayimUygula = async (liste: readonly (readonly [string, number])[], ek: Record<string, unknown> = {}, karar: Karar = "degistirme") => {
    const id = await ac(ek);
    await okut(id, liste);
    await bitir(id);
    await onayla(id, karar, gerekenIsaretler(await noktalar(id), karar));
    await kasa.uygula(id);
    return id;
  };
  const fis = async (ek: Record<string, unknown>, liste: readonly (readonly [string, number])[], uygulansin = true) => {
    const { id } = await b.belgeAc(kim.mudur, N, ek as unknown as Parameters<typeof b.belgeAc>[2], o.db);
    await okut(id, liste);
    await b.belgeyiTamamla(kim.mudur, id, o.db);
    if (uygulansin) await kasa.uygula(id);
    return id;
  };
  const depoAc = async (ad: string) => (await o.db.insert(s.magazaDepolari).values({ branchId: N, ad }).returning({ id: s.magazaDepolari.id }))[0].id;
  const ekran = async (id: number, dil: Dil = "en", kisi: Kisi = kim.mudur, sorgu: Record<string, string> = {}) => {
    await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kisi.id));
    await girisYap(o, kisi.id, N);
    const { default: Sayfa } = await import("../src/app/panel/magaza/sayim/[id]/page");
    const html = await ciz(Sayfa({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(sorgu) }) as ReactElement);
    // Mağazanın sayfası: İngilizcesinde Türkçe söz, iki dilde kafe sözü yok (docs/DIL.md › Mağazanın sözü)
    assert.deepEqual(magazaKusurlari(html, dil, ADLAR), []);
    return { html, yazi: metin(html).replace(/\s+/g, " ") };
  };
  const noktaAdlari = (html: string) => [...html.matchAll(/data-onay-noktasi="([a-z_]+)"/g)].map((m) => m[1]);
  /** Belgelerin, satırlarının ve işlem geçmişinin tam hâli */
  const fotograf = async () =>
    JSON.stringify([await o.db.select().from(s.magazaStokBelgeleri).orderBy(asc(s.magazaStokBelgeleri.id)), await o.db.execute(sql`select * from magaza_stok_belge_satirlari order by belge_id, urun_id`), await o.db.select().from(s.activityLog).orderBy(asc(s.activityLog.id))]);
  const sonIslem = async () => (await o.db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const BAKILMADI = /^Onaylanmadı: önce bakılması gerekenler var\. Sayfayı yeniden yükleyin/;

  // ---------------------------------------------------------------- 1. Stok azalıyor

  test("stoğu azalan: yalnız önceden sayılmış ya da belgeyle gelmiş ürün; sayılar süzgecin satırlarıyla aynı, işaretsiz onaylanmaz", async () => {
    const [kupa, hali, lamba, masa, saat, eksi, tam, giden] = await urunler("Item", 8);
    const depo = await depoAc("Back Room");
    const S1 = await sayimUygula([[kupa.barkod, 18], [eksi.barkod, 2], [tam.barkod, 5]]);
    const M1 = await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-1", depo: null }, [[hali.barkod, 10], [kupa.barkod, 1]]);
    await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-2", depo }, [[lamba.barkod, 6]]);
    const T1 = await fis({ tur: "transfer", depo, hedefDepo: null }, [[lamba.barkod, 4]]);
    const S2 = await sayimUygula([[masa.barkod, 7]], { depo });
    // Belgesiz stok (kasanın açılış stoğu): önceki kaydı yok. Masanın Mağaza'daki stoğu da belgesiz ama başka yerde sayıldı
    kasa.oyna(saat.id, 9);
    kasa.oyna(masa.id, 8);
    kasa.oyna(giden.id, 9);
    await fis({ tur: "transfer", depo: null, hedefDepo: depo }, [[giden.barkod, 3]]); // buradan çıktı, buraya gelmedi
    kasa.oyna(eksi.id, -5); // stok −3: sayım düzeltir, azaltmaz

    const id = await ac();
    await okut(id, [[kupa.barkod, 12], [hali.barkod, 8], [lamba.barkod, 1], [masa.barkod, 2], [saat.barkod, 1], [eksi.barkod, 1], [tam.barkod, 5], [giden.barkod, 2]]);
    await bitir(id);
    assert.deepEqual((await noktalar(id))?.azalan, { urun: 4, adet: 7 + 2 + 3 + 6 });
    const l = await b.farkListesi(kim.mudur, id, N, { suzgec: "azalan" }, o.db);
    assert.equal(l.sayilar.azalan, 4);
    assert.deepEqual(
      l.satirlar.map((x) => [x.urunId, x.beklenen, x.sayilan, x.fark, x.onceki?.id, x.onceki?.tur, x.onceki?.adet, x.onceki?.yer]),
      [
        [kupa.id, 19, 12, -7, S1, "sayim", 18, undefined],
        [masa.id, 8, 2, -6, S2, "sayim", 7, "Back Room"],
        [lamba.id, 4, 1, -3, T1, "transfer", 4, undefined],
        [hali.id, 10, 8, -2, M1, "mal_kabul", 10, undefined],
      ],
    );
    assert.equal(l.satirlar[0].onceki!.an, (await belge(S1)).bittiAt!.toISOString());
    const { yazi } = await ekran(id, "en", kim.mudur, { suzgec: "azalan" });
    for (const x of ["Stock goes down for 4 products (18 pcs).", `Counted in Count #${S1}: 18 pcs.`, `Counted in Count #${S2} (Back Room): 7 pcs.`, `Came in with Receipt #${M1}: 10 pcs.`, `Came in with Transfer #${T1}: 4 pcs.`, "I checked: lower the stock of these 4 products"]) assert.ok(yazi.includes(x), `${x} yok: ${yazi}`);
    const tr = (await ekran(id, "tr", kim.mudur, { suzgec: "azalan" })).yazi;
    for (const x of ["4 ürünün stoğu azalacak (18 adet).", `Sayım #${S1}: 18 adet sayıldı.`, `Mal kabul #${M1}: 10 adet geldi.`]) assert.ok(tr.includes(x), `${x} yok: ${tr}`);

    const once = await fotograf();
    const [isaret] = gerekenIsaretler(await noktalar(id), "degistirme");
    // İşaretsiz, sürümsüz, başka sayıyla ya da listesiz işaretle onaylanmaz
    for (const bakilan of [undefined, [], ["azalan"], ["azalan:3:9"], ["bilinmeyen"]]) await assert.rejects(onayla(id, "degistirme", bakilan), { message: BAKILMADI }, String(bakilan));
    await assert.rejects(b.sayimiOnayla(kim.mudur, id, { sayilmayanlar: "degistirme", surum: (await belge(id)).surum, bakilan: isaret }, o.db), { message: BAKILMADI }, "liste değil");
    await assert.rejects(onayla(id, "degistirme", [isaret], { surum: null }), { message: BAKILMADI }, "sürümsüz işaret");
    assert.equal(await fotograf(), once);
    await onayla(id, "degistirme", [isaret]);
    assert.match((await sonIslem()).detail!, /; bakıldı: stoğu azalan 4 ürün \(18 adet\)$/);
  });

  test("stoğu azalan: iptal edilen, geri çekilen, süren ve kasanın uygulamadığı belge önceki kayıt değildir", async () => {
    const [kupa] = await urunler("Item", 1);
    kasa.oyna(kupa.id, 9);
    const iptal = await ac();
    await okut(iptal, [[kupa.barkod, 9]]);
    await b.belgeyiIptalEt(kim.mudur, iptal, "Yeniden sayılacak", o.db);
    const geri = await ac();
    await okut(geri, [[kupa.barkod, 9]]);
    await bitir(geri);
    await onayla(geri, "degistirme");
    await b.belgeyiGeriCek(kim.mudur, geri, "Yeniden sayılacak", o.db);
    await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-3", depo: null }, [[kupa.barkod, 1]], false);
    // Kasada karşılığı olmayan satır: sayım uygulandı ama adet yazılmadı
    kasa.bilinen.delete(kupa.id);
    const [öbür] = await urunler("Other", 1);
    await sayimUygula([[kupa.barkod, 9], [öbür.barkod, 1]]);
    kasa.bilinen.add(kupa.id);
    const id = await ac();
    await okut(id, [[kupa.barkod, 4]]);
    await bitir(id);
    const n = await noktalar(id);
    assert.equal(n?.azalan, undefined);
    assert.equal((await b.farkListesi(kim.mudur, id, N, { suzgec: "azalan" }, o.db)).suzgec, "hepsi", "boş süzgeç bütün listeyi açar");
  });

  // ---------------------------------------------------------------- 2. Önce sayılmış, artıyor

  test("önce sayılmış, artan: yalnız aynı yerde sayılmış ürün, bilgi olarak; işaret istemez", async () => {
    const [kupa, hali, lamba, saat] = await urunler("Item", 4);
    const depo = await depoAc("Back Room");
    const S1 = await sayimUygula([[kupa.barkod, 18], [saat.barkod, 3]]);
    await sayimUygula([[hali.barkod, 6]], { depo });
    await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-1", depo: null }, [[lamba.barkod, 2]]);
    const id = await ac();
    await okut(id, [[kupa.barkod, 25], [hali.barkod, 4], [lamba.barkod, 5], [saat.barkod, 3]]);
    await bitir(id);
    assert.deepEqual(await noktalar(id), { artan: { urun: 1 } });
    const l = await b.farkListesi(kim.mudur, id, N, { suzgec: "artan" }, o.db);
    assert.deepEqual([l.sayilar.artan, l.satirlar.map((x) => [x.urunId, x.beklenen, x.sayilan, x.fark, x.onceki?.id])], [1, [[kupa.id, 18, 25, 7, S1]]]);
    const { html, yazi } = await ekran(id, "en", kim.mudur, { suzgec: "artan" });
    assert.ok(yazi.includes("1 product was counted here before and its stock goes up. The new figure replaces the old one, it isn't added to it."), yazi);
    assert.ok(yazi.includes(`Counted in Count #${S1}: 18 pcs.`), yazi);
    assert.doesNotMatch(html, /data-onay-isareti/);
    assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-onayla=""/, "bilgi onayı kapatmaz");
    await onayla(id, "degistirme");
    assert.doesNotMatch((await sonIslem()).detail!, /bakıldı/);
    await kasa.uygula(id);
    assert.equal(kasa.stok(kupa.id), 25, "eklenmedi, yerine geçti");
  });

  // ---------------------------------------------------------------- 3. Bilinmeyen barkod

  test("bilinmeyen barkod: kod ve adet süzgeçle aynı, işaret ister; geri alınan ve ürün yapılan kod çıkar", async () => {
    const [kupa] = await urunler("Item", 1);
    const id = await ac();
    await okut(id, [[kupa.barkod, 2], ["XX-1", 3], ["XX-1", 1], ["XX-2", 5], ["XX-3", 2]]);
    // XX-3 geri alındı
    const [son] = await o.db.select().from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.barkod, "XX-3"));
    const an = ilerle().toISOString();
    await b.okutmalariYaz(kim.personel, id, { cihaz: "telefon-test-01", cihazAdi: "TC21", gonderim: an, olaylar: [{ id: randomUUID(), barkod: "XX-3", urunId: null, adet: -2, zaman: an, geriAlinan: son.id } as never] }, o.db, { kuyrukta: 0 });
    await bitir(id);
    assert.deepEqual(await noktalar(id), { bilinmeyen: { kod: 2, adet: 9 } });
    const l = await b.farkListesi(kim.mudur, id, N, { suzgec: "bilinmeyen" }, o.db);
    assert.deepEqual([l.sayilar.bilinmeyen, l.bilinmeyenler.reduce((n, x) => n + x.sayilan, 0)], [2, 9]);
    const { html, yazi } = await ekran(id, "en");
    assert.ok(yazi.includes("2 unknown barcodes (9 pcs) will not go into stock."), yazi);
    assert.ok(yazi.includes("Approve without these 9 pcs"), yazi);
    assert.equal(yazi.match(/unknown barcodes/g)?.length, 1, "aynı şey iki kez söylenmez");
    assert.match(html, /suzgec=bilinmeyen#fark/);
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });

    // Birini ürün yapmak okutmasını bağlar; sayım yeniden kasaya gider, işaret yeniden istenir
    const { urun } = await katalog.urunOlustur(kim.yonetici, N, { ad: "Vase", barkod: "XX-1", fiyat: 900_00 }, o.db);
    kasa.bilinen.add(urun.id);
    await kasa.sonuc(id);
    assert.deepEqual(await noktalar(id), { bilinmeyen: { kod: 1, adet: 5 } });
    await onayla(id, "degistirme", gerekenIsaretler(await noktalar(id), "degistirme"));
    assert.match((await sonIslem()).detail!, /; bakıldı: 1 bilinmeyen barkod \(5 adet\)$/);
    await kasa.uygula(id);
    assert.deepEqual([kasa.stok(kupa.id), kasa.stok(urun.id)], [2, 4]);
  });

  // ---------------------------------------------------------------- 4. Kasada yok

  test("kasada olmayan ürün: işaretle dışarıda kalır; kasa ürünü alınca sayım yeniden açılıp bitirilir, nokta gider", async () => {
    const [kupa] = await urunler("Item", 1);
    const yok = await urunler("New Item", 2, false);
    const say = async () => {
      const id = await ac();
      await okut(id, [[kupa.barkod, 2], [yok[0].barkod, 3], [yok[1].barkod, 4]]);
      await bitir(id);
      return id;
    };
    const A = await say();
    assert.deepEqual(await noktalar(A), { kasadaYok: { urun: 2 } });
    const l = await b.farkListesi(kim.mudur, A, N, { suzgec: "kasada_yok" }, o.db);
    assert.deepEqual([l.sayilar.kasada_yok, l.satirlar.length], [2, 2]);
    const { html, yazi } = await ekran(A, "en");
    assert.ok(yazi.includes("2 products are not at the till yet: they will be left out."), yazi);
    assert.ok(yazi.includes("Approve without these 2 products"), yazi);
    assert.match(html, /suzgec=kasada_yok#fark/);
    await assert.rejects(onayla(A, "degistirme"), { message: BAKILMADI });
    await onayla(A, "degistirme", gerekenIsaretler(await noktalar(A), "degistirme"));
    assert.match((await sonIslem()).detail!, /; bakıldı: kasada olmayan 2 ürün$/);
    await kasa.uygula(A);
    assert.deepEqual([kasa.stok(kupa.id), kasa.stok(yok[0].id)], [2, 0]);

    // Bir sonrakinde kasa ürünleri çekti
    const B = await say();
    for (const x of yok) kasa.bilinen.add(x.id);
    await b.saymayaDevam(kim.mudur, B, o.db);
    await bitir(B);
    assert.equal(await noktalar(B), undefined);
    await onayla(B, "degistirme");
    await kasa.uygula(B);
    assert.deepEqual([kasa.stok(yok[0].id), kasa.stok(yok[1].id)], [3, 4]);
  });

  test("sayılanların hiçbiri kasada yoksa blok yok: onay eski iletisiyle kapalı, işaretle açılmaz", async () => {
    const [yok] = await urunler("New Item", 1, false);
    const id = await ac();
    await okut(id, [[yok.barkod, 3], ["XX-1", 1]]);
    await bitir(id);
    assert.equal(await noktalar(id), undefined);
    const { html } = await ekran(id, "en");
    assert.deepEqual(noktaAdlari(html), []);
    assert.match(html, /data-hicbiri-kasada-yok/);
    await assert.rejects(onayla(id, "degistirme", ["kasada_yok:1", "bilinmeyen:1:1"]), /kasada henüz yok/);
  });

  // ---------------------------------------------------------------- 5. Sıfırla

  test("Sıfırla: yalnız seçilince işaret ister; silinecek ürün, adet ve daha önce sayıldıkları sayımlar; Değiştirme istemez", async () => {
    const raf1 = await urunler("Cup", 3);
    const raf2 = await urunler("Towel", 2);
    const [yeni, eksi, belgesiz] = await urunler("Lamp", 3);
    const depo = await depoAc("Back Room");
    const S1 = await sayimUygula(raf1.map((x) => [x.barkod, 4] as const));
    const S2 = await sayimUygula(raf2.map((x) => [x.barkod, 5] as const), { depo });
    for (const x of raf2) kasa.oyna(x.id, 1); // depoda sayılmış, Mağaza'da belgesiz birer adet
    kasa.oyna(eksi.id, -2);
    kasa.oyna(belgesiz.id, 7);
    const ac2 = async () => {
      const id = await ac();
      await okut(id, [[yeni.barkod, 2]]);
      await bitir(id);
      return id;
    };
    const id = await ac2();
    const n = await noktalar(id);
    assert.deepEqual(n, { sifirla: { urun: 7, adet: 12 + 2 + 7, sayimlar: [{ id: S1, urun: 3 }, { id: S2, urun: 2, yer: "Back Room" }] } });
    const l = await b.farkListesi(kim.mudur, id, N, {}, o.db);
    assert.deepEqual([l.sayilar.sayilmayan, l.ozet.sayilmayanBeklenen], [7, 21], "ekrandaki öbür sayılarla aynı");
    assert.deepEqual([gerekenIsaretler(n, "degistirme"), gerekenIsaretler(n, null), gerekenIsaretler(n, "sifirla")], [[], [], ["sifirla:7:21"]]);
    const { html, yazi } = await ekran(id, "en");
    assert.deepEqual(noktaAdlari(html), [], "seçilmeden nokta yok");
    assert.doesNotMatch(html, /<input[^>]*type="radio"[^>]*checked/, "karar seçili gelmez");
    assert.ok(yazi.includes("Products not scanned in this count keep their stock. The safe choice when you count the store in several counts."), yazi);

    await assert.rejects(onayla(id, "sifirla"), { message: BAKILMADI });
    await assert.rejects(onayla(id, "sifirla", ["sifirla:7:20"]), { message: BAKILMADI });
    await onayla(id, "sifirla", ["sifirla:7:21"]);
    assert.match((await sonIslem()).detail!, /; bakıldı: sıfırlanacak 7 ürün \(21 adet\)$/);
    await kasa.uygula(id);
    assert.deepEqual([kasa.stok(raf1[0].id), kasa.stok(raf2[0].id), kasa.stok(raf2[0].id, depo), kasa.stok(eksi.id), kasa.stok(yeni.id)], [0, 0, 5, 0, 2]);

    // Değiştirme: aynı durumda işaretsiz, kaydı bugünkü gibi
    kasa.oyna(raf1[0].id, 4);
    const B = await ac2();
    assert.equal((await noktalar(B))?.sifirla?.urun, 1);
    await onayla(B, "degistirme");
    assert.doesNotMatch((await sonIslem()).detail!, /bakıldı/);
  });

  test("hesapsız ürün: kasanın iki listede de bildirmediği sayılan ürün söylenir, satırları süzgeçte; işaretsiz onaylanmaz, kasaya giden aynı", async () => {
    const [kupa, kumas] = await urunler("Item", 2);
    kasa.kesirli.add(kumas.id);
    const id = await ac();
    await okut(id, [[kupa.barkod, 3], [kumas.barkod, 2]]);
    await bitir(id);
    assert.deepEqual(await noktalar(id), { hesapsiz: { urun: 1 } });
    const l = await b.farkListesi(kim.mudur, id, N, { suzgec: "hesapsiz" }, o.db);
    assert.deepEqual([l.suzgec, l.sayilar.hesapsiz, l.satirlar.map((x) => [x.urunId, x.sayilan, x.beklenen, x.fark, x.kasadaYok])], ["hesapsiz", 1, [[kumas.id, 2, null, null, false]]]);
    const { html, yazi } = await ekran(id, "en", kim.mudur, { suzgec: "hesapsiz" });
    for (const x of ["The till gave no figure for 1 product: it will be left out.", "Approve without this product"]) assert.ok(yazi.includes(x), `${x} yok: ${yazi}`);
    assert.deepEqual(noktaAdlari(html), ["hesapsiz"]);
    assert.ok((await ekran(id, "tr")).yazi.includes("Kasa 1 ürünün farkını göndermedi: sayım dışında kalacak."));
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });
    await onayla(id, "degistirme", ["hesapsiz:1"]);
    assert.match((await sonIslem()).detail!, /; bakıldı: kasanın farkını göndermediği 1 ürün$/);
    const giden = (await o.db.transaction(async (tx) => cikti.belgeCikti(tx, await belge(id), 4))) as { satirlar: number[][] };
    assert.deepEqual(giden.satirlar.map((x) => x[0]), [kupa.id]);
    await kasa.uygula(id);
    assert.deepEqual([kasa.stok(kupa.id), kasa.stok(kumas.id)], [3, 0]);
  });

  test("sayılırken hareketi olup tutmayan ürün: iki dilde söylenir, satırı süzgeçte ve farksız; hareketiyle tutan satır 0 okunur; işaretsiz onaylanmaz, ikisi de kasaya gitmez", async () => {
    // Kararı tests/tam-sayim-db.test.ts sınar; burada yazılmış satırın ekranı ve onayı
    const [kupa, tabak, bardak] = await urunler("Item", 3);
    const id = await ac();
    await okut(id, [[kupa.barkod, 3], [tabak.barkod, 9], [bardak.barkod, 12]]);
    await bitir(id);
    const r = s.magazaStokBelgeSatirlari;
    for (const [urun, beklenen] of [[tabak.id, 7], [bardak.id, 12]]) await o.db.update(r).set({ fark: null, beklenen }).where(and(eq(r.belgeId, id), eq(r.urunId, urun)));
    assert.deepEqual(await noktalar(id), { karisik: { urun: 1 } });
    const l = await b.farkListesi(kim.mudur, id, N, { suzgec: "karisik" }, o.db);
    assert.deepEqual([l.suzgec, l.sayilar.karisik, l.sayilar.hesapsiz, l.satirlar.map((x) => [x.urunId, x.sayilan, x.beklenen, x.fark])], ["karisik", 1, undefined, [[tabak.id, 9, 7, null]]]);
    const hepsi = await b.farkListesi(kim.mudur, id, N, {}, o.db);
    assert.deepEqual([hepsi.ozet.farkOlan, hepsi.satirlar.find((x) => x.urunId === bardak.id)?.fark], [1, 0], "farkı olan yalnız kupa");
    const { html, yazi } = await ekran(id, "en", kim.mudur, { suzgec: "karisik" });
    for (const x of ["Stock came in or went out while 1 product was being counted", "Approve without this product", "Moved while counting"]) assert.ok(yazi.includes(x), `${x} yok: ${yazi}`);
    assert.deepEqual(noktaAdlari(html), ["karisik"]);
    assert.ok((await ekran(id, "tr")).yazi.includes("1 ürün sayılırken mal geldi ya da çıktı, sayısı beklenenle tutmuyor."));
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });
    await onayla(id, "degistirme", ["karisik:1"]);
    assert.match((await sonIslem()).detail!, /; bakıldı: sayılırken hareketi olup sayımın dışında kalan 1 ürün$/);
    const giden = (await o.db.transaction(async (tx) => cikti.belgeCikti(tx, await belge(id), 4))) as { satirlar: number[][] };
    assert.deepEqual(giden.satirlar.map((x) => x[0]), [kupa.id]);
  });

  // ---------------------------------------------------------------- 6. Telefonda bekleyen okutma

  test("telefonda bekleyen okutma: son bildiriminde bekleyeni olan telefon işaret ister; hepsini gönderen, bildirmeyen istemez", async () => {
    const [kupa] = await urunler("Item", 1);
    const id = await ac();
    await okut(id, [[kupa.barkod, 1]], { cihaz: "telefon-test-01" });
    await okut(id, [[kupa.barkod, 1]], { cihaz: "telefon-test-02", kisi: kim.mudur, kuyrukta: 3 });
    // Eski sayfa: bekleyenini bildirmez
    const an = ilerle().toISOString();
    await b.okutmalariYaz(kim.personel, id, { cihaz: "telefon-test-03", cihazAdi: "Old", gonderim: an, olaylar: [{ id: randomUUID(), barkod: kupa.barkod, urunId: null, adet: 1, zaman: an }] }, o.db);
    await bitir(id);
    const n = await noktalar(id);
    assert.deepEqual(n, { telefon: [{ cihaz: "telefon-test-02", cihazAdi: "TC21", kisi: "mudur", kuyrukta: 3, sonTemas: n!.telefon![0].sonTemas }] });
    const { yazi } = await ekran(id, "en");
    for (const x of ["1 phone may still hold scans that were not sent.", "mudur · TC21 · T-02: 3 scans waiting on the phone", "Approve without waiting for these 3 scans"]) assert.ok(yazi.includes(x), `${x} yok: ${yazi}`);
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });

    // Telefon internete çıkınca okutmaları gelir, sayım yeniden kasaya gider, nokta kalkar
    await okut(id, [[kupa.barkod, 1], [kupa.barkod, 1], [kupa.barkod, 1]], { cihaz: "telefon-test-02", kisi: kim.mudur, kuyrukta: 0 });
    assert.equal((await belge(id)).durum, "kasada");
    await kasa.sonuc(id);
    assert.equal(await noktalar(id), undefined);
    await onayla(id, "degistirme");
    await kasa.uygula(id);
    assert.equal(kasa.stok(kupa.id), 6);
  });

  test("telefonda bekleyen okutma: kaybolan telefon sayımı kilitlemez, işaretle onaylanır; bekleyen sayı artarsa işaret yeniden istenir", async () => {
    const [kupa] = await urunler("Item", 1);
    const id = await ac();
    await okut(id, [[kupa.barkod, 1]], { cihaz: "telefon-test-02", kuyrukta: 2 });
    await bitir(id);
    const isaret = gerekenIsaretler(await noktalar(id), "degistirme");
    assert.deepEqual(isaret, ["telefon:1:2"]);
    // Belgeye yeni okutma yazılmadan bildirim: sürüm aynı, sayı değişti
    await o.db.update(s.magazaStokCihazlari).set({ kuyrukta: 5 }).where(eq(s.magazaStokCihazlari.belgeId, id));
    await assert.rejects(onayla(id, "degistirme", isaret), { message: BAKILMADI });
    await onayla(id, "degistirme", ["telefon:1:5"]);
    assert.match((await sonIslem()).detail!, /; bakıldı: telefonda bekleyen 5 okutma$/);
  });

  test("çevrimdışı okutma notu: yalnız telefonla sayıldıysa ve onay beklerken; nokta değildir, işaret istemez", async () => {
    const [kupa] = await urunler("Item", 1);
    const NOT = { en: "Scans made while a phone was offline don't show here until it connects. Ask the people who counted.", tr: "Telefon çevrimdışıyken okutulanlar, o telefon internete bağlanana kadar burada görünmez. Sayanlara sorun." };
    const liste = (id: number) => b.farkListesi(kim.mudur, id, N, {}, o.db);
    const A = await ac();
    await okut(A, [[kupa.barkod, 1]]);
    await bitir(A);
    const l = await liste(A);
    assert.deepEqual([l.telefonlaSayildi, "noktalar" in l], [true, false]);
    for (const dil of DILLER) {
      const { html, yazi } = await ekran(A, dil);
      assert.equal(yazi.split(NOT[dil]).length, 2, yazi);
      assert.deepEqual(noktaAdlari(html), []);
      assert.doesNotMatch((await ekran(A, dil, kim.personel)).html, /data-telefon-notu/);
    }
    await onayla(A, "degistirme");
    assert.equal("telefonlaSayildi" in (await liste(A)), false, "onaylandı");
    await kasa.uygula(A);

    // Kasada ve dosyadan sayılan: telefon yok
    const B = await ac();
    await okut(B, [[kupa.barkod, 1]], { cihaz: "telefon-test-01" });
    await okut(B, [[kupa.barkod, 1]], { cihaz: "telefon-test-02" });
    for (const [eski, cihaz] of [["telefon-test-01", "kasa:till-01"], ["telefon-test-02", `dosya:${"a".repeat(16)}`]]) await o.db.update(s.magazaStokCihazlari).set({ cihaz, kuyrukta: null }).where(and(eq(s.magazaStokCihazlari.belgeId, B), eq(s.magazaStokCihazlari.cihaz, eski)));
    await bitir(B);
    assert.equal("telefonlaSayildi" in (await liste(B)), false);
    assert.doesNotMatch((await ekran(B)).html, /data-telefon-notu/);
  });

  // ---------------------------------------------------------------- 7. Yoldaki belge

  test("yoldaki belge: aynı yerde kasayı bekleyen belge bağlantısıyla yazar, işaret istemez; başka yerinki ve uygulanan yazmaz", async () => {
    const [kupa] = await urunler("Item", 1);
    kasa.oyna(kupa.id, 100);
    const [depo, uzak] = [await depoAc("Back Room"), await depoAc("Loft")];
    kasa.oyna(kupa.id, 50, depo);
    const kabul = (yer: number | null, no: string, uygulansin = false) => fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: no, depo: yer }, [[kupa.barkod, 1]], uygulansin);
    const M = await kabul(null, "IMP-1");
    await kabul(depo, "IMP-2");
    await kabul(null, "IMP-3", true);
    const T = await fis({ tur: "transfer", depo, hedefDepo: null }, [[kupa.barkod, 1]], false);
    await fis({ tur: "transfer", depo, hedefDepo: uzak }, [[kupa.barkod, 1]], false);
    const C = await fis({ tur: "cikis", neden: "hasar", depo: null }, [[kupa.barkod, 1]], false);
    const id = await ac();
    await okut(id, [[kupa.barkod, 101]]);
    await bitir(id);
    assert.deepEqual(await noktalar(id), { yolda: { sayi: 3, belgeler: [{ id: C, tur: "cikis" }, { id: T, tur: "transfer" }, { id: M, tur: "mal_kabul" }] } });
    const { html, yazi } = await ekran(id, "en");
    assert.ok(yazi.includes("3 documents for this place are still waiting for the till. The expected figures can change when the till applies them."), yazi);
    for (const [yol, ad] of [[belgeYolu("cikis", C), `Removal #${C}`], [belgeYolu("transfer", T), `Transfer #${T}`], [belgeYolu("mal_kabul", M), `Receipt #${M}`]]) assert.ok(html.includes(`href="${yol}"`) && yazi.includes(ad), ad);
    assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-onayla=""/, "bilgi onayı kapatmaz");
    await onayla(id, "degistirme");
    assert.doesNotMatch((await sonIslem()).detail!, /bakıldı/);

    // Depo sayımında kaynağı ya da girişi o depo olan belgeler
    await kasa.uygula(id);
    const D = await ac({ depo });
    await okut(D, [[kupa.barkod, 50]]);
    await bitir(D);
    assert.equal((await noktalar(D))?.yolda?.sayi, 3);
  });

  // ---------------------------------------------------------------- Bitir penceresi

  test("Bitir penceresi: onaylayan stoğu azalacak ürünü saymaya devam edebilecekken görür; sayan yalnız bugünkü yanıtı alır", async () => {
    const mallar = await urunler("Cup", 7);
    const [kupa] = mallar;
    const [hali, saat] = await urunler("Rug", 2);
    const S1 = await sayimUygula([...mallar.map((x) => [x.barkod, 18] as const), [hali.barkod, 4]]);
    const T = await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-1", depo: null }, [[saat.barkod, 1]], false);
    await kasa.ozet();
    const id = await ac();
    await okut(id, [...mallar.slice(0, 6).map((x, i) => [x.barkod, 11 + i] as const), [hali.barkod, 9], [saat.barkod, 2]]);
    const c = await b.sayimCihazlari(kim.mudur, id, N, o.db);
    assert.deepEqual(c.onayda?.azalan, {
      urun: 6,
      adet: 7 + 6 + 5 + 4 + 3 + 2,
      ornekler: [0, 1, 2, 3, 4].map((i) => ({ ad: `Cup 0${i + 1}`, stok: 18, sayilan: 11 + i, onceki: { id: S1, tur: "sayim", adet: 18, an: c.onayda!.azalan!.ornekler[0].onceki.an } })),
    });
    assert.deepEqual([c.onayda?.artan, c.onayda?.yolda], [{ urun: 1 }, { sayi: 1, belgeler: [{ id: T, tur: "mal_kabul" }] }]);
    assert.equal(typeof c.onayda?.an, "string");
    // Sayan: anahtar hiç yok, öbürleri aynı
    const { onayda, simdi, ...hepsi } = c;
    const { simdi: _, ...sayan } = await b.sayimCihazlari(kim.personel, id, N, o.db);
    assert.deepEqual([sayan, !!onayda, !!simdi], [hepsi, true, true]);

    // Gösterilen tahmin kasanın sonucuyla aynı (arada satış yoksa); bitince pencere değil onay kartı söyler
    await bitir(id);
    const n = await noktalar(id);
    assert.deepEqual([n?.azalan, n?.artan], [{ urun: 6, adet: 27 }, { urun: 1 }]);
    assert.equal("onayda" in (await b.sayimCihazlari(kim.mudur, id, N, o.db)), false);
    assert.equal(kasa.stok(kupa.id), 18);
  });

  test("Bitir penceresi: söylenecek nokta yoksa ve kasa stok bildirmediyse yanıt bugünkü gibi", async () => {
    const [kupa, saat] = await urunler("Cup", 2);
    await sayimUygula([[kupa.barkod, 18]]);
    await o.db.delete(s.magazaStokOzetleri);
    const id = await ac();
    await okut(id, [[kupa.barkod, 5]]);
    assert.equal("onayda" in (await b.sayimCihazlari(kim.mudur, id, N, o.db)), false, "kasanın stoğu bilinmiyor");
    kasa.oyna(saat.id, 9);
    kasa.oyna(kupa.id, -13);
    await kasa.ozet();
    await okut(id, [[saat.barkod, 1]]);
    assert.equal("onayda" in (await b.sayimCihazlari(kim.yonetici, id, N, o.db)), false, "sayılan stokla aynı; öbürü önceden sayılmamış");
  });

  test("Bitir penceresi: okutulup geri alınan ürün sayılmamıştır, stoğu ne azalır ne artar denir", async () => {
    const [kupa, eksi, saat] = await urunler("Cup", 3);
    await sayimUygula([[kupa.barkod, 40], [eksi.barkod, 2], [saat.barkod, 6]]);
    kasa.oyna(eksi.id, -5); // stok −3
    await kasa.ozet();
    const id = await ac();
    const an = ilerle().toISOString();
    const yaz = (olaylar: { id: string; barkod: string; adet: number; geriAlinan?: string }[]) =>
      b.okutmalariYaz(kim.personel, id, { cihaz: "telefon-test-01", cihazAdi: "TC21", gonderim: an, olaylar: olaylar.map((x) => ({ urunId: null, zaman: an, ...x })) }, o.db, { kuyrukta: 0 });
    for (const x of [kupa, eksi]) {
      const okutma = randomUUID();
      await yaz([{ id: okutma, barkod: x.barkod, adet: 1 }]);
      await yaz([{ id: randomUUID(), barkod: x.barkod, adet: -1, geriAlinan: okutma }]);
    }
    assert.equal("onayda" in (await b.sayimCihazlari(kim.mudur, id, N, o.db)), false);
    // Yerinde duran okutma söylenmeye devam eder
    await okut(id, [[saat.barkod, 1]]);
    assert.deepEqual((await b.sayimCihazlari(kim.mudur, id, N, o.db)).onayda?.azalan?.ornekler.map((x) => [x.ad, x.stok, x.sayilan]), [["Cup 03", 6, 1]]);
    await bitir(id);
    const n = await noktalar(id);
    assert.deepEqual([n?.azalan, n?.artan], [{ urun: 1, adet: 5 }, undefined]);
  });

  // ---------------------------------------------------------------- Prova: mağazanın yaşayacağı onay, baştan sona

  test("prova: iki sayım, depoya taşıma, süren sayım; her uyarı görünür, işaretsiz onaylanmaz, her biri çözülür ve onaydan sonra stok belgenin dediğidir", async () => {
    const eski = await urunler("Old Cushion", 27);
    const raf1 = await urunler("Cup", 30);
    const raf2 = await urunler("Towel", 48);
    const yeni = await urunler("Lamp", 39);
    const kasasiz = await urunler("New Rug", 4, false);
    const adet = (i: number) => (i % 7) + 2;
    const liste = (l: { barkod: string }[]) => l.map((x, i) => [x.barkod, adet(i)] as const);
    const depo = await depoAc("Back Room");

    const iptal = await ac();
    await okut(iptal, liste(eski));
    await b.belgeyiIptalEt(kim.mudur, iptal, "Yeniden sayılacak", o.db);
    const S1 = await sayimUygula(liste(raf1));
    const S2 = await sayimUygula(liste(raf2));
    // Mallar depoya taşındı; ikinci transferi kasa henüz almadı
    const tasima = { tur: "transfer", depo: null, hedefDepo: depo };
    await fis(tasima, liste(raf1));
    const T2 = await fis(tasima, liste(raf2), false);

    // Rafta 45 ürün: ikisi önceden sayılmış (biri eksiğiyle, biri fazlasıyla), 26 tanınmayan barkod
    const [az, cok] = [raf2[5], raf2[1]];
    const id = await ac();
    const kodlar = Array.from({ length: 26 }, (_, i) => [`XX-${100 + i}`, i % 5 ? 1 : 2] as const);
    await okut(id, [...liste(yeni), ...liste(kasasiz), [az.barkod, 3], [cok.barkod, 9]]);
    await okut(id, kodlar, { cihaz: "telefon-test-02", kisi: kim.mudur, kuyrukta: 3 });
    await bitir(id);

    const toplam2 = raf2.reduce((n, _, i) => n + adet(i), 0);
    const l = await b.farkListesi(kim.mudur, id, N, {}, o.db);
    const { sonTemas } = l.noktalar!.telefon![0];
    assert.deepEqual(l.noktalar, {
      azalan: { urun: 1, adet: adet(5) - 3 },
      artan: { urun: 1 },
      bilinmeyen: { kod: 26, adet: 32 },
      kasadaYok: { urun: 4 },
      sifirla: { urun: 46, adet: toplam2 - adet(5) - adet(1), sayimlar: [{ id: S2, urun: 46 }] },
      telefon: [{ cihaz: "telefon-test-02", cihazAdi: "TC21", kisi: "mudur", kuyrukta: 3, sonTemas }],
      yolda: { sayi: 1, belgeler: [{ id: T2, tur: "transfer" }] },
    });
    assert.deepEqual([l.sayilar.azalan, l.sayilar.artan, l.sayilar.bilinmeyen, l.sayilar.kasada_yok, l.sayilar.sayilmayan], [1, 1, 26, 4, 46]);
    for (const dil of DILLER) {
      const { html, yazi } = await ekran(id, dil);
      // Sıfırla henüz seçilmedi: işareti de yok
      assert.deepEqual(noktaAdlari(html), ["azalan", "artan", "bilinmeyen", "kasada_yok", "telefon", "yolda"]);
      assert.match(html, /<button[^>]*disabled=""[^>]*data-onayla=""/);
      assert.ok(yazi.includes(dil === "tr" ? "Onaylamadan önce bakın" : "Check before you approve"), yazi);
      assert.ok(yazi.includes(dil === "tr" ? `Depo transferi #${T2}` : `Transfer #${T2}`), yazi);
    }

    // İşaretsiz ya da bir işareti eksik onay: hiçbir şey yazılmaz
    const once = await fotograf();
    const gereken = gerekenIsaretler(l.noktalar, "degistirme");
    assert.deepEqual(gereken.map((x) => x.split(":")[0]), ["azalan", "bilinmeyen", "kasada_yok", "telefon"]);
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });
    for (const eksik of gereken) await assert.rejects(onayla(id, "degistirme", gereken.filter((x) => x !== eksik)), { message: BAKILMADI }, eksik);
    await assert.rejects(onayla(id, "sifirla", gereken), { message: BAKILMADI }, "Sıfırla kendi işaretini ister");
    assert.equal(gerekenIsaretler(l.noktalar, "sifirla").length, 5);
    assert.equal(await fotograf(), once);

    // Telefon internete çıktı: üç okutma başka raftan; belge yeni sürüm aldı, eski işaret geçmez
    const eskiSurum = (await belge(id)).surum;
    await okut(id, [[az.barkod, 1], [az.barkod, 1], [az.barkod, 2]], { cihaz: "telefon-test-02", kisi: kim.mudur, kuyrukta: 0 });
    await assert.rejects(onayla(id, "degistirme", gereken, { surum: eskiSurum }), { message: "Belge değişti, yeniden yükleyin" });
    // Kasa yoldaki transferi aldı: Mağaza'nın payı gitti, sayılmayan ve azalan ürün kalmadı
    await kasa.uygula(T2);
    await kasa.sonuc(id);
    const l2 = await b.farkListesi(kim.mudur, id, N, {}, o.db);
    assert.deepEqual(l2.noktalar, { artan: { urun: 2 }, bilinmeyen: { kod: 26, adet: 32 }, kasadaYok: { urun: 4 } });

    // 24 barkod ürün yapıldı: okutmaları eşleşti. Kasa ürünleri çekince sayım yeniden açılıp bitirildi
    const eklenen: number[] = [];
    for (const [barkod] of kodlar.slice(0, 24)) eklenen.push((await katalog.urunOlustur(kim.yonetici, N, { ad: `Vase ${barkod}`, barkod, fiyat: 900_00 }, o.db)).urun.id);
    await kasa.sonuc(id);
    assert.deepEqual((await b.farkListesi(kim.mudur, id, N, {}, o.db)).noktalar?.kasadaYok, { urun: 28 });
    for (const x of [...eklenen, ...kasasiz.map((k) => k.id)]) kasa.bilinen.add(x);
    await b.saymayaDevam(kim.mudur, id, o.db);
    await bitir(id);
    assert.deepEqual((await b.farkListesi(kim.mudur, id, N, {}, o.db)).noktalar, { artan: { urun: 2 }, bilinmeyen: { kod: 2, adet: 3 } });

    // Kalan iki barkod için işaret; onay kaydı neyin işaretlendiğini söyler
    await assert.rejects(onayla(id, "degistirme"), { message: BAKILMADI });
    await onayla(id, "degistirme", gerekenIsaretler(await noktalar(id), "degistirme"));
    assert.match((await sonIslem()).detail!, /; bakıldı: 2 bilinmeyen barkod \(3 adet\)$/);
    await kasa.uygula(id);
    const satirlar = await o.db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id));
    assert.equal(satirlar.length, 45 + 24);
    for (const x of satirlar) assert.equal(kasa.stok(x.urunId), x.sayilan, `ürün ${x.urunId}`);
    assert.equal(kasa.stok(az.id), 7);
    raf1.forEach((x, i) => assert.deepEqual([kasa.stok(x.id), kasa.stok(x.id, depo)], [0, adet(i)], "depodaki mal değişmedi"));
    raf2.forEach((x, i) => assert.equal(kasa.stok(x.id, depo), adet(i)));
    // Onaydan sonra blok gider, tanınmayan barkodlar okunur kalır
    const { html } = await ekran(id, "en", kim.mudur, { suzgec: "bilinmeyen" });
    assert.deepEqual(noktaAdlari(html), []);
    assert.match(html, /XX-125/);
    assert.ok(S1 < S2, "sayımlar sırayla açıldı");
  });

  // ---------------------------------------------------------------- Rastgele geçmiş, onay yolları, yetki

  test("rastgele geçmiş: işaretlenen ürünler tam olarak stoğu onayla düşecek ve daha önce girmiş olanlar; önceki kayıt son belge", async () => {
    let durum = 20261226;
    const r = (n: number) => {
      durum = (durum * 48271) % 2147483647;
      return durum % n;
    };
    const gorulen = { azalan: 0, artan: 0, degisen: 0 };
    for (let tur = 0; tur < 6; tur++) {
      await o.db.execute(sql`truncate magaza_stok_belgeleri, magaza_depolari, perakende_urunler cascade`);
      kasa = new SayimKasasi(o.db, N, KASA, { belge: b, kasa: kasaModulu, cikti }, ilerle);
      const mallar = await urunler("Item", 14);
      const yerler = [null, await depoAc("Back Room"), await depoAc("Loft")];
      // Başvuru modeli: uygulanan belgeler sırayla, panelin tablolarına bakmadan
      const gecmis: { id: number; tur: string; yer: number | null; urunler: Map<number, number> }[] = [];
      const secilen = (en: number) => mallar.filter(() => r(en) === 0).map((x) => [x, r(9) + 1] as const);
      const yaz = (id: number, belgeTuru: string, yer: number | null, l: readonly (readonly [{ id: number }, number])[]) => gecmis.push({ id, tur: belgeTuru, yer, urunler: new Map(l.map(([x, n]) => [x.id, n])) });
      const barkodlu = (l: readonly (readonly [{ barkod: string }, number])[]) => l.map(([x, n]) => [x.barkod, n] as const);
      for (let i = 0; i < 9; i++) {
        const l = secilen(3);
        const yer = yerler[r(3)];
        const ne = r(7);
        if (!l.length) continue;
        if (ne <= 1) yaz(await sayimUygula(barkodlu(l), { depo: yer }, r(3) ? "degistirme" : "sifirla"), "sayim", yer, l);
        else if (ne === 2) yaz(await fis({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: `IMP-${i}`, depo: yer }, barkodlu(l)), "mal_kabul", yer, l);
        else if (ne === 3) {
          const hedef = yerler[(yerler.indexOf(yer) + 1 + r(2)) % 3];
          yaz(await fis({ tur: "transfer", depo: yer, hedefDepo: hedef }, barkodlu(l)), "transfer", hedef, l);
        } else if (ne === 4) await fis({ tur: "cikis", neden: "hasar", depo: yer }, barkodlu(l));
        else if (ne === 5) {
          // Onaylanıp geri çekilen ya da iptal edilen sayım önceki kayıt değildir
          const id = await ac({ depo: yer });
          await okut(id, barkodlu(l));
          if (r(2)) await b.belgeyiIptalEt(kim.mudur, id, "Yeniden sayılacak", o.db);
          else {
            await bitir(id);
            await onayla(id, "degistirme", gerekenIsaretler(await noktalar(id), "degistirme"));
            await b.belgeyiGeriCek(kim.mudur, id, "Yeniden sayılacak", o.db);
          }
        } else for (const [x, n] of l) kasa.oyna(x.id, -n, null); // satış
      }
      const yer = yerler[r(3)];
      const sayilan = secilen(2);
      if (!sayilan.length) continue;
      const id = await ac({ depo: yer });
      await okut(id, barkodlu(sayilan));
      await bitir(id);

      const onceki = (u: number) => {
        const adaylar = gecmis.filter((g) => g.urunler.has(u) && (g.tur !== "transfer" || g.yer === yer));
        const sayimlar = adaylar.filter((g) => g.tur === "sayim");
        const sira = [sayimlar.filter((g) => g.yer === yer), sayimlar, adaylar.filter((g) => g.yer === yer), adaylar];
        return sira.find((x) => x.length)?.at(-1);
      };
      const once = new Map(mallar.map((x) => [x.id, kasa.stok(x.id, yer)]));
      const beklenen = { azalan: [] as unknown[], artan: [] as unknown[], adet: 0 };
      for (const [x, n] of [...sayilan].sort(([p], [q]) => p.id - q.id)) {
        const k = onceki(x.id);
        if (n < once.get(x.id)! && k) {
          beklenen.azalan.push([x.id, k.id, k.urunler.get(x.id)]);
          beklenen.adet += once.get(x.id)! - n;
        }
        if (n > once.get(x.id)! && k?.tur === "sayim" && k.yer === yer) beklenen.artan.push([x.id, k.id, k.urunler.get(x.id)]);
      }
      const suzgec = async (x: "azalan" | "artan") => {
        const l = await b.farkListesi(kim.mudur, id, N, { suzgec: x }, o.db);
        return l.suzgec === x ? l.satirlar.map((s) => [s.urunId, s.onceki!.id, s.onceki!.adet]).sort((p, q) => p[0] - q[0]) : [];
      };
      const n = await noktalar(id);
      assert.deepEqual([await suzgec("azalan"), await suzgec("artan")], [beklenen.azalan, beklenen.artan], `tur ${tur}`);
      assert.deepEqual([n?.azalan?.urun ?? 0, n?.azalan?.adet ?? 0, n?.artan?.urun ?? 0], [beklenen.azalan.length, beklenen.adet, beklenen.artan.length], `tur ${tur}`);

      gorulen.azalan += beklenen.azalan.length;
      gorulen.artan += beklenen.artan.length;
      gorulen.degisen += sayilan.filter(([x, adet]) => adet !== once.get(x.id)).length;
      // Onay satırlara dokunmaz, kasaya giden her satır belgenin dediği
      const satirlar = async () => (await o.db.select().from(s.magazaStokBelgeSatirlari).where(eq(s.magazaStokBelgeSatirlari.belgeId, id))).sort((p, q) => p.urunId - q.urunId);
      const onceSatir = await satirlar();
      await onayla(id, "degistirme", gerekenIsaretler(n, "degistirme"));
      assert.deepEqual(await satirlar(), onceSatir);
      await kasa.uygula(id);
      const son = new Map(sayilan.map(([x, adet]) => [x.id, adet]));
      for (const x of mallar) assert.equal(kasa.stok(x.id, yer), son.get(x.id) ?? once.get(x.id), `tur ${tur}, ürün ${x.id}`);
    }
    assert.ok(gorulen.azalan > 5 && gorulen.artan > 5 && gorulen.degisen > gorulen.azalan + gorulen.artan, `geçmiş yeterince karışık: ${JSON.stringify(gorulen)}`);
  });

  test("denemede girilip gerçek stok olmayan sayım önceki kayıt değildir; deneme sürerken önceki kayıttır", async () => {
    const [kupa] = await urunler("Item", 1);
    kasa.egitim = true;
    const S1 = await sayimUygula([[kupa.barkod, 9]]);
    const say = async () => {
      const id = await ac();
      await okut(id, [[kupa.barkod, 4]]);
      await bitir(id);
      return id;
    };
    const A = await say();
    assert.deepEqual((await noktalar(A))?.azalan, { urun: 1, adet: 5 });
    assert.equal((await b.farkListesi(kim.mudur, A, N, { suzgec: "azalan" }, o.db)).satirlar[0].onceki?.id, S1);
    await b.belgeyiIptalEt(kim.mudur, A, "Deneme bitti", o.db);
    // Deneme devirsiz bitti: denemenin stoğu silindi
    await kasaModulu.kasaOzetiYaz(N, { kasa: KASA, anahtar: "deneme-bitti-1", egitim: true, an: ilerle(), neden: "deneme_bitti", gun: null, bakiyeler: [], disarida: 0 } as unknown as Parameters<typeof kasaModulu.kasaOzetiYaz>[1], o.db);
    kasa.egitim = false;
    kasa.oyna(kupa.id, 0);
    await kasa.ozet();
    const B = await say();
    assert.equal((await noktalar(B))?.azalan, undefined);
    await onayla(B, "degistirme");
  });

  test("onayın her yolu: işaret eksikse aynı anda gelen iki onay da eski sekme de geçmez; işaretliyse biri geçer, ikincisi yinelenmez", async () => {
    const [kupa] = await urunler("Item", 1);
    await sayimUygula([[kupa.barkod, 9]]);
    const id = await ac();
    await okut(id, [[kupa.barkod, 4]]);
    await bitir(id);
    const surum = (await belge(id)).surum;
    const isaret = gerekenIsaretler(await noktalar(id), "degistirme");
    // Eski sekme (0.164.0): alanı hiç bilmez. Sunucu eylemi kişinin dilinde cümle döndürür, atmaz
    const { stokSayiminiOnayla } = await import("../src/server/actions/stok-belgesi");
    for (const [dil, cumle] of [["tr", BAKILMADI], ["en", /^Not approved: some points must be checked first\. Reload the page/]] as const) {
      await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kim.mudur.id));
      await girisYap(o, kim.mudur.id, N);
      const y = await stokSayiminiOnayla(id, { sayilmayanlar: "degistirme", surum });
      assert.equal(y.ok, false);
      assert.match(y.ok ? "" : y.error, cumle);
    }
    const ikisi = await Promise.allSettled([onayla(id, "degistirme"), onayla(id, "degistirme", isaret, { surum: null })]);
    assert.deepEqual(ikisi.map((x) => x.status), ["rejected", "rejected"]);
    const ayni = await Promise.allSettled([0, 1].map(() => onayla(id, "degistirme", isaret, { surum })));
    assert.deepEqual(ayni.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await o.db.select().from(s.activityLog).where(eq(s.activityLog.action, "Stok sayımı onaylandı"))).filter((x) => x.detail?.startsWith(`Sayım #${id}:`)).length, 1);
    await assert.rejects(onayla(id, "degistirme", isaret), "onaylanmış sayım yeniden onaylanmaz");
  });

  test("kim görür: yönetici, müdür ve o şubeyi gören sınırlı yönetici aynı noktaları; personel hiçbirini; başka şubenin müdürü ve kapsam dışı yönetici belgeyi açamaz", async () => {
    const [kupa] = await urunler("Item", 1);
    await sayimUygula([[kupa.barkod, 9]]);
    const id = await ac();
    await okut(id, [[kupa.barkod, 4], ["XX-1", 2]]);
    await bitir(id);
    const n = await noktalar(id);
    assert.deepEqual(Object.keys(n!), ["azalan", "bilinmeyen"]);
    const sinirli: Kisi = { ...kim.yonetici, subeKapsami: [N] };
    for (const kisi of [kim.yonetici, sinirli]) assert.deepEqual((await b.farkListesi(kisi, id, N, {}, o.db)).noktalar, n);
    const kapsamDisi: Kisi = { ...kim.yonetici, subeKapsami: ["baska"] };
    const baskaMudur: Kisi = { ...kim.mudur, branchId: "baska" };
    for (const kisi of [kim.personel, kapsamDisi, baskaMudur]) {
      await assert.rejects(b.farkListesi(kisi, id, N, {}, o.db));
      await assert.rejects(onayla(id, "degistirme", gerekenIsaretler(n, "degistirme"), { kisi }));
    }
    for (const dil of DILLER) {
      const { html, yazi } = await ekran(id, dil, kim.personel);
      assert.doesNotMatch(html, /onay-nokta|data-onay/);
      assert.doesNotMatch(yazi, /azalacak|goes down|bilinmeyen barkod|unknown barcode/i);
    }
  });

  test("bakılacak bir şey yoksa ekran ve onay bugünkü gibi: blok yok, işaret istenmez, kayıt aynı", async () => {
    const [havlu, tabak] = await urunler("Towel", 2);
    await sayimUygula([[havlu.barkod, 5]]);
    // Satıştan sonra raftaki kadar sayıldı; hiç sayılmamış ürün ilk kez
    kasa.oyna(havlu.id, -2);
    const id = await ac();
    await okut(id, [[havlu.barkod, 3], [tabak.barkod, 4]]);
    await bitir(id);
    const l = await b.farkListesi(kim.mudur, id, N, {}, o.db);
    assert.equal("noktalar" in l, false);
    assert.deepEqual(l.sayilar, { hepsi: 2, fark: 1, sayilmayan: 0, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 });
    for (const dil of DILLER) {
      const { html } = await ekran(id, dil);
      assert.deepEqual(noktaAdlari(html), []);
      assert.doesNotMatch(html, /data-onay-noktalari|data-onay-isareti/);
      assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*data-onayla=""/, "Onayla açık");
    }
    await onayla(id, "degistirme");
    assert.equal((await sonIslem()).detail, `Sayım #${id}: 1 satırda fark (net +4, 0); sayılmayanlar değişmeyecek`);
  });
});
