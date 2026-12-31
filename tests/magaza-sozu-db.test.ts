// Mağazanın ekranları gerçek Postgres'te, sayfanın kendisi çizilerek (docs/DIL.md › Mağazanın sözü): Son kararlar okuyanın
// dilinde; mağazada açık sayfaların hiçbirinde kafeye özgü söz yok (iki dilde), kafede metin bugünkü gibi. Para altınının veritabanı ve "verili" uydurma mağaza (tests/helpers/para-altin-db.ts: Nairobi, KES, perakende).
//
// MAGAZA_SOZU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-sozu-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";

import { eq } from "drizzle-orm";
import { createElement } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { cashOutRequestTitle, photoRemovalTitle } from "../src/lib/cash-out-requests";
import { cashDaySubject, correctionTitle, lateTitle } from "../src/lib/cash-requests";
import { closedTitle } from "../src/lib/closed-days";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { EKRAN_PARA_SINIFI, ekranParadaAcik } from "../src/lib/ekran-para";
import { ekranParaMetin } from "../src/lib/ekran-para-metin";
import { istekNotuMetin } from "../src/lib/istek-notu-metin";
import { istekTuruMetin } from "../src/lib/personel-istek-metin";
import { ekranTipteAcik, type SubeTipi, tipKapaliMetni, tipliEkran } from "../src/lib/sube-tipi";
import * as s from "../src/server/db/schema";

import { kafeSozleri, magazaKusurlari } from "./helpers/kafe-sozu";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { SayimKasasi } from "./helpers/sayim-kasasi";
import { agacMetni, balonlariAc, ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const URL_ = process.env.MAGAZA_SOZU_TEST_DATABASE_URL;
const MAGAZA_TIPI: SubeTipi = { businessType: "perakende", sector: null, country: KENYA.country };
const TURKCE = new Set<string>(TURKCE_ASCII);
/** Tohumun kişi, ürün ve not adları (tests/helpers/para-altin-db.ts): veri, çevrilmez */
const TOHUM_ADLARI = ["Nairobi Ürünü", "Nairobi Kasa", "Nairobi kasa notu"];
const duz = (html: string) => metin(html).replace(/\s+/g, " ").trim();

describe("mağazanın ekranları okuyanın dilinde ve mağazanın sözüyle", { skip: !URL_ && "MAGAZA_SOZU_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    istemciKancalari("/panel/onaylar");
    balonlariAc();
    o = await kur(URL_!, `laffogato_magaza_sozu_${process.pid}`, "verili");
    await o.db.delete(s.staffRequests);
  });
  after(async () => {
    await o?.kapat();
  });

  /** Yönetici, dili `dil` (Türkçe: dil seçmemiş), seçicide `sube` */
  async function yonetici(dil: Dil, sube: string): Promise<void> {
    await o.db.update(s.users).set({ locale: dil === "en" ? "en" : null }).where(eq(s.users.id, o.users.admin));
    await girisYap(o, o.users.admin, sube);
  }

  test("Onaylar › Son kararlar: başlık ve sistemin notu okuyanın dilinde, yöneticinin notu yazıldığı gibi; kayıt ve Türkçesi aynı", async () => {
    const gun = o.seed.d1;
    const b = KENYA.id;
    const satirlar = [
      { kind: "kapali-gun", title: closedTitle(gun), status: "approved", reviewNote: "Sorry, see you Monday", payload: { branchId: b } },
      { kind: "kasa-duzeltme", title: correctionTitle(gun), status: "superseded", reviewNote: istekNotuMetin.tr.raporSilindi, payload: {} },
      { kind: "kasa-gec", title: lateTitle(gun), status: "superseded", reviewNote: istekNotuMetin.tr.gununRaporuGirildi, payload: { branchId: b } },
      { kind: "kasa-cikan", title: cashOutRequestTitle("duzelt", gun), status: "rejected", reviewNote: "The receipt is missing", payload: { branchId: b } },
      { kind: "foto-kaldir", title: photoRemovalTitle("kasa-z", gun), status: "withdrawn", reviewNote: null, payload: {} },
    ] as const;
    await o.db.insert(s.staffRequests).values(
      satirlar.map((r, i) => ({ ...r, subject: r.kind === "kasa-duzeltme" ? cashDaySubject(gun, b) : `son-karar:${i}`, day: gun, requestedBy: o.users.tuzlaStaff, requestedByName: "Uydurma Personel", message: "", reviewedByName: null })) as never,
    );
    const { RecentDecisions } = await import("../src/app/panel/onaylar/recent-decisions");
    const oku = async (dil: Dil, sube: string) => {
      await yonetici(dil, sube);
      return duz(await ciz(createElement(RecentDecisions as never)));
    };
    const tr = await oku("tr", ALL_BRANCHES);
    for (const r of satirlar) {
      assert.ok(tr.includes(`${istekTuruMetin.tr[r.kind]}: ${r.title.replace(/\s+/g, " ")}`), `Türkçesi kayıttaki gibi: ${r.title}\n${tr}`);
      if (r.reviewNote) assert.ok(tr.includes(r.reviewNote), r.reviewNote);
    }
    const en = await oku("en", ALL_BRANCHES);
    assert.deepEqual(turkceKalanlar(en.replaceAll("Uydurma Personel", ""), TURKCE), [], en);
    for (const beklenen of [/Closed day · 24 November/, /Cash report correction · 24 November/, /Late cash report · 24 November/, /Cash out correction · 24 November/, /Z report photo removal · 24 November|photo removal · 24 November/, /The report was deleted/, /This day’s report was entered/, /Sorry, see you Monday/, /The receipt is missing/]) assert.match(en, beklenen);
    // Tür iki kez yazılmaz ("Closed day: Closed day · …")
    assert.doesNotMatch(en, /(Closed day|Late cash report|Cash out|Cash report correction|Photo removal): /);
    assert.match(await oku("en", b), /Closed day · 24 November/, "mağaza seçiliyken de");
    const kayit = await o.db.select({ title: s.staffRequests.title, not: s.staffRequests.reviewNote }).from(s.staffRequests).orderBy(s.staffRequests.id);
    assert.deepEqual(kayit, satirlar.map((r) => ({ title: r.title, not: r.reviewNote })), "kayıt Türkçe kalır");
  });

  /** Mağazada açık sayfalar (kapalıların başlığı ve kartı ayrı testte); `[id]`: mağazanın kendi listesi */
  const SAYFALAR = [
    "/panel",
    "/panel/bugun",
    "/panel/onaylar",
    "/panel/kasa",
    "/panel/vardiya",
    "/panel/hatirlaticilarim",
    "/panel/kontrol",
    "/panel/kontrol/duzenle",
    "/panel/kontrol/duzenle/[id]",
    "/panel/satislar",
    "/panel/giderler",
    "/panel/harcamalar",
    "/panel/gelir-gider",
    "/panel/raporlar/kayip",
    "/panel/raporlar/kacak",
    "/panel/kasa/teslim",
    "/panel/kontrol/gecmis",
    "/panel/personel/belgeler",
    "/panel/kullanicilar",
    "/panel/magaza/stok",
    "/panel/magaza/urunler",
    "/panel/magaza/urun-bul",
    "/panel/magaza/etiket",
    "/panel/magaza/sayim",
    "/panel/magaza/sayim/yeni",
    "/panel/magaza/bolumler",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/stok-cikisi",
    "/panel/magaza/depolar",
    "/panel/magaza/depo-transferi",
    "/panel/magaza/bolumler-arasi",
    "/panel/yardim",
    "/panel/yardim/personel",
  ] as const;

  let liste = 0;
  async function sayfa(yol: string, adres: Record<string, string> = {}): Promise<string> {
    istemciKancalari(yol);
    const mod = (await import(`../src/app${yol}/page`)) as { default: unknown };
    return ciz(createElement(mod.default as never, { searchParams: Promise.resolve(yol === "/panel/magaza/bolumler" && liste ? { ...adres, yer: String(liste) } : adres), params: Promise.resolve({ id: String(liste) }) } as never));
  }

  test("mağaza seçiliyken açık sayfaların hiçbirinde kafeye özgü söz yok, İngilizcede ve Türkçede", async () => {
    await o.db.delete(s.staffRequests);
    const gun = o.seed.d1;
    await o.db.insert(s.staffRequests).values({
      kind: "kasa-gec", title: lateTitle(gun), status: "rejected", reviewNote: "The receipt is missing", payload: { branchId: KENYA.id },
      subject: "son-karar:magaza", day: gun, requestedBy: o.users.tuzlaStaff, requestedByName: "Uydurma Personel", message: "", reviewedByName: null,
    } as never);
    [{ id: liste }] = await o.db.insert(s.checklistTemplates).values({ name: "Opening", branchId: KENYA.id, opensAt: "09:00", dueAt: "10:00", weekdays: [1, 2, 3, 4, 5, 6, 7] } as never).returning({ id: s.checklistTemplates.id });
    const bulunan: string[] = [];
    for (const dil of ["en", "tr"] as const) {
      await yonetici(dil, KENYA.id);
      for (const yol of SAYFALAR) {
        const html = await sayfa(yol);
        assert.match(html, /<h1/, `${yol} ${dil}: sayfa çizilmedi`);
        // Tohumun uydurma ürünü ("Nairobi Espresso") elle yazılan satırın adıdır, panelin sözü değil
        for (const soz of kafeSozleri(html.replaceAll("Nairobi Espresso", "Nairobi Ürünü"))) bulunan.push(`${yol} ${dil}: ${soz}`);
      }
    }
    assert.deepEqual(bulunan, []);
  });

  test("stoğu açık mağaza: sayım onayının uyarıları, azalan ürün haberi ve belge ekranları iki dilde eksiksiz; Bugün, zil, sabah e-postası", async () => {
    const n = KENYA.id;
    await o.db.update(s.branches).set({ features: ["stok", "sayim", "malkabul", "icdepo", "barkod", "varyant"] }).where(eq(s.branches.id, n));
    const b = await import("../src/server/perakende/stok-belgesi");
    const kasaModulu = await import("../src/server/perakende/stok-kasa");
    const kasa = new SayimKasasi(o.db, n, "KASA-ornek-0001", { belge: b, kasa: kasaModulu, cikti: await import("../src/server/perakende/stok-kasa-cikti") }, () => (mock.timers.tick(1000), new Date()));
    await kasaModulu.noteKasaStok(o.db, n, 4);
    const [{ id: mudurId }] = await o.db.insert(s.users).values({ name: "Wanjiru", email: "magaza-sozu-mudur@ornek.com", role: "manager", branchId: n, passwordHash: "x" }).returning({ id: s.users.id });
    const mudur = { id: mudurId, name: "Wanjiru", role: "manager" as const, branchId: n };
    const urunler = await o.db
      .insert(s.perakendeUrunler)
      .values(["Towel", "Curtain", "Plate", "Lamp", "Rug"].map((ad, i) => ({ branchId: n, ad: `Sample ${ad}`, barkod: `ORN-${i}`, fiyat: 500_00 })))
      .returning({ id: s.perakendeUrunler.id, barkod: s.perakendeUrunler.barkod });
    // Son ürünü kasa henüz çekmedi
    for (const u of urunler.slice(0, 4)) kasa.bilinen.add(u.id);
    const [{ id: depo }] = await o.db.insert(s.magazaDepolari).values({ branchId: n, ad: "Back room" }).returning({ id: s.magazaDepolari.id });
    const ac = async (ek: Record<string, unknown>) => (await b.belgeAc(mudur, n, ek as unknown as Parameters<typeof b.belgeAc>[2], o.db)).id;
    const okut = async (id: number, kodlar: readonly (readonly [string, number])[], kuyrukta = 0, raf: string | null = null) => {
      const zaman = new Date().toISOString();
      await b.okutmalariYaz(mudur, id, { cihaz: "telefon-ornek-01", cihazAdi: "TC21", gonderim: zaman, olaylar: kodlar.map(([barkod, adet]) => ({ id: randomUUID(), barkod, urunId: null, adet, zaman, bolum: raf })) }, o.db, { kuyrukta });
    };
    // İlk sayım uygulandı, ikincisi iptal edildi; mal kabul geldi, stok çıkışı ve transfer tamamlanmayı bekliyor
    const ilk = await ac({ tur: "sayim", kapsam: "tam" });
    await okut(ilk, [["ORN-0", 12], ["ORN-1", 2], ["ORN-2", 2], ["ORN-3", 4]], 0, "Shelf 3");
    const { surum } = await b.sayimiBitir(mudur, ilk, o.db);
    await kasa.sonuc(ilk);
    await b.sayimiOnayla(mudur, ilk, { sayilmayanlar: "degistirme", surum, bakilan: [] }, o.db);
    await kasa.uygula(ilk);
    const iptal = await ac({ tur: "sayim", kapsam: "tam" });
    await okut(iptal, [["ORN-3", 4], ["XX-1", 1]]);
    await b.belgeyiIptalEt(mudur, iptal, "Counted again", o.db);
    const malKabul = await ac({ tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "IMP-1", depo: null });
    await okut(malKabul, [["ORN-2", 1]]);
    const cikis = await ac({ tur: "cikis", neden: "hasar", depo: null });
    await okut(cikis, [["ORN-0", 1]]);
    const transfer = await ac({ tur: "transfer", depo: null, hedefDepo: depo });
    await okut(transfer, [["ORN-0", 1]]);
    await kasa.ozet();
    const kusur: string[] = [];
    const bak = (yer: string, dil: Dil, html: string) => kusur.push(...magazaKusurlari(html.replaceAll("Nairobi Espresso", "Nairobi Ürünü"), dil, TOHUM_ADLARI).map((x) => `${yer} ${dil}: ${x}`));
    // Süren ya da onay bekleyen sayım varken yeni sayım ekranı ona götürür
    for (const dil of ["en", "tr"] as const) {
      await yonetici(dil, n);
      bak("/panel/magaza/sayim/yeni", dil, await sayfa("/panel/magaza/sayim/yeni"));
    }
    const sayim = await ac({ tur: "sayim", kapsam: "tam" });
    await okut(sayim, [["ORN-0", 3], ["ORN-1", 9], ["ORN-4", 2], ["XX-2", 1]], 3);
    /** Mağazanın ekranı `dil`'de: yönetici dilini seçmiş (seçmemişse mağazanın ekranı şubenin dilindedir) */
    const dilSecmis = async (dil: Dil) => {
      await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, o.users.admin));
      await girisYap(o, o.users.admin, n);
    };
    // Okutma ekranı: Raf notu kutusunun altında ipucu
    for (const dil of ["en", "tr"] as const) {
      await dilSecmis(dil);
      liste = sayim;
      const html = await sayfa("/panel/magaza/sayim/[id]");
      assert.match(duz(html), dil === "en" ? /Shown as the product's location once the count is approved/ : /Sayım onaylanıp kasada uygulanınca ürünün yeri olarak görünür/);
      bak("sayım ekranı", dil, html);
    }
    await b.sayimiBitir(mudur, sayim, o.db);
    await kasa.sonuc(sayim);

    const cizimler = [
      ["/panel", 0],
      ["/panel/bugun", 0],
      ["/panel/kasa", 0],
      ["/panel/yardim", 0],
      ["/panel/yardim/personel", 0],
      ["/panel/magaza/stok", 0],
      ["/panel/magaza/urunler", 0],
      ["/panel/magaza/urunler/[id]", urunler[0].id],
      ["/panel/magaza/urunler/yeni", 0],
      ["/panel/magaza/urunler/ice-aktar", 0],
      ["/panel/magaza/urun-bul", 0],
      ["/panel/magaza/etiket", 0],
      ["/panel/magaza/sayim", 0],
      ["/panel/magaza/sayim/[id]", sayim],
      ["/panel/magaza/sayim/[id]", iptal],
      ["/panel/magaza/sayim/[id]", ilk],
      ["/panel/magaza/mal-kabul", 0],
      ["/panel/magaza/mal-kabul/yeni", 0],
      ["/panel/magaza/mal-kabul/[id]", malKabul],
      ["/panel/magaza/stok-cikisi", 0],
      ["/panel/magaza/stok-cikisi/yeni", 0],
      ["/panel/magaza/stok-cikisi/[id]", cikis],
      ["/panel/magaza/depo-transferi", 0],
      ["/panel/magaza/depo-transferi/yeni", 0],
      ["/panel/magaza/depo-transferi/[id]", transfer],
      ["/panel/magaza/depolar", 0],
      ["/panel/magaza/bolumler", 0],
      ["/panel/magaza/bolumler", depo],
      ["/panel/magaza/bolumler-arasi", 0],
    ] as const;
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const { loadDigestExtras } = await import("../src/server/notify/digest-extras");
    const { renderDigest } = await import("../src/server/notify/digest-template");
    for (const dil of ["en", "tr"] as const) {
      for (const kisi of [o.users.admin, mudurId]) {
        await o.db.update(s.users).set({ locale: dil }).where(eq(s.users.id, kisi));
        await girisYap(o, kisi, n);
        for (const [yol, id] of cizimler) {
          // Genel bakış ve yönetici yardımı müdüre kapalıdır
          if ((yol === "/panel/yardim" || yol === "/panel") && kisi === mudurId) continue;
          liste = id;
          const html = await sayfa(yol);
          assert.match(html, /<h1/, `${yol} ${dil}: sayfa çizilmedi`);
          // Yönetici yardımının iki Türkçe kılavuzu Türkçe olduğunu söyler: orada yalnız kafe sözü aranır (gerisi tests/yardim-magaza.test.ts)
          bak(yol, yol === "/panel/yardim" ? "tr" : dil, html);
          const yazi = duz(html);
          // Kontrol boşa düşmesin: yeni bölümler gerçekten çizildi
          if (yol === "/panel/bugun") assert.match(yazi, dil === "en" ? /\d items are running low \(as of the till’s summary of/ : /\d ürün az kaldı \(kasanın .* özetine göre\)/);
          if (id === sayim && yol.endsWith("sayim/[id]")) {
            assert.match(yazi, dil === "en" ? /Check before you approve/ : /Onaylamadan önce bakın/);
            assert.deepEqual([...html.matchAll(/data-onay-noktasi="([a-z_]+)"/g)].map((m) => m[1]), ["azalan", "artan", "bilinmeyen", "kasada_yok", "telefon"]);
          }
        }
        const zil = await loadPanelNotifications();
        assert.ok(zil.some((r) => r.id.startsWith("az-kalan-")) && zil.some((r) => r.id.startsWith("magaza-transfer-")), JSON.stringify(zil.map((r) => r.id)));
        for (const r of zil) bak(`zil ${r.id}`, dil, `${r.title} · ${r.body} · ${r.timeLabel}`);
      }
      const { extras } = await loadDigestExtras("2026-11-25", { preview: true, scope: n, dil });
      assert.ok(extras.azKalan, "az kalan kutusu var");
      const eposta = renderDigest([], "2026-11-25", null, null, null, { azKalan: extras.azKalan }, undefined, undefined, undefined, dil);
      assert.match(eposta.subject, dil === "en" ? /Nairobi: \d items are running low/ : /Nairobi: \d ürün az kaldı/);
      bak("sabah e-postası", dil, `${eposta.subject} · ${eposta.html} · ${eposta.text}`);
    }

    // Ürün bul'un kartı ve arama sonucu (okutunca açılır, sayfanın ilk çiziminde yok): son bilinen yer, sonra yalnız deneme özeti varken
    const { Kart, SonucListesi } = await import("../src/components/magaza/urun-bul-ekrani");
    const { urunAdlaBul, urunKarti } = await import("../src/server/perakende/urun-bul");
    const parca = (bilesen: unknown, dil: Dil, props: object) =>
      ciz(createElement(bilesen as never, { b: { dil, yerel: dil === "en" ? "en-GB" : "tr-TR", currency: KENYA.currency, saatDilimi: "Africa/Nairobi" }, onAc: () => {}, onCesit: () => {}, onYer: () => {}, depolar: [{ id: 987_654, ad: "Back room" }], katalogYonet: true, kdvKodlu: true, ...props } as never));
    await o.db.update(s.perakendeUrunler).set({ grupKodu: "ORN" }).where(eq(s.perakendeUrunler.branchId, n));
    const kartlariBak = async (deneme: boolean) => {
      const kart = (await urunKarti(mudur, n, urunler[0].id, o.db))!;
      const sonuc = await urunAdlaBul(mudur, n, "Sample", o.db);
      assert.ok(kart.raflar?.length && kart.cesitler.some((c) => c.raflar?.length) && sonuc.urunler.length > 1);
      for (const dil of ["en", "tr"] as const) {
        const html = await parca(Kart, dil, { kart });
        const yazi = duz(html);
        assert.match(yazi, dil === "en" ? /Last known location ?Shelf 3 ?last noted: / : /Son bilinen yeri ?Shelf 3 ?son bilgi: /);
        assert.equal(yazi.includes(dil === "en" ? "Training stock" : "Deneme stoğu"), deneme, yazi);
        assert.match(html, /data-dagilim/, "yerlere dağılım");
        bak(`ürün kartı${deneme ? " (deneme)" : ""}`, dil, html);
        bak(`ad araması${deneme ? " (deneme)" : ""}`, dil, await parca(SonucListesi, dil, { s: { ...sonuc, fazla: true, q: "Sample" } }));
        bak("ad araması boş", dil, await parca(SonucListesi, dil, { s: { urunler: [], fazla: false, q: "Sample" } }));
        // Stoğun öbür hâlleri aynı kartta: kör sayım, özette yok, bildirilmedi, kapalı; arşivdeki ürün
        for (const stok of [{ durum: "gizli" }, { durum: "ozette_yok", an: new Date().toISOString(), ...(deneme ? { deneme } : {}) }, { durum: "bildirilmedi" }, { durum: "kapali" }])
          bak(`ürün kartı, stok ${stok.durum}`, dil, await parca(Kart, dil, { kart: { ...kart, urun: { ...kart.urun, aktif: false, arsivlendi: new Date() }, stok, cesitler: kart.cesitler.map((c) => ({ ...c, stok })) } }));
      }
    };
    await kartlariBak(false);
    // Mağaza denemede: gerçek özet yok, sayı kasanın deneme özetinden; rozet listede, üründe ve kartta
    await o.db.delete(s.magazaStokOzetleri).where(eq(s.magazaStokOzetleri.branchId, n));
    kasa.egitim = true;
    await kasa.ozet();
    await kartlariBak(true);
    await o.db.insert(s.magazaDepoBolumleri).values({ branchId: n, depoId: depo, ad: "A1" });
    for (const dil of ["en", "tr"] as const) {
      await dilSecmis(dil);
      for (const [yol, id] of [["/panel/magaza/urunler", 0], ["/panel/magaza/urunler/[id]", urunler[0].id], ["/panel/magaza/stok", 0], ["/panel/magaza/bolumler", depo], ["/panel/magaza/bolumler-arasi", 0], ["/panel/bugun", 0]] as const) {
        liste = id;
        const html = await sayfa(yol);
        if (yol.startsWith("/panel/magaza/urunler")) assert.ok(duz(html).includes(dil === "en" ? "Training stock" : "Deneme stoğu"), `${yol} ${dil}`);
        bak(`${yol} (deneme)`, dil, html);
      }
      // Stok özetinin deneme sekmesi aynı stoğu aynı adla anar
      const ozet = await sayfa("/panel/magaza/stok", { ozet: "deneme", yer: String(depo) });
      assert.ok(duz(ozet).includes(dil === "en" ? "Training stock isn't split into sections" : "Deneme stoğu bölümlere ayrılmaz"), duz(ozet));
      bak("stok özeti (deneme)", dil, ozet);
    }
    assert.deepEqual([...new Set(kusur)], []);
  });

  test("Hesabım: mağazada parola açıklaması kafeyi anmaz, kafede bugünkü gibi", async () => {
    await yonetici("tr", KENYA.id);
    const magazada = duz(await sayfa("/panel/hesap"));
    assert.match(magazada, /\(12345678, işletmenin adı, e-postanız\)/);
    await yonetici("tr", "tuzla");
    assert.match(duz(await sayfa("/panel/hesap")), /\(12345678, kafenin adı, e-postanız\)/);
  });

  test("kafe seçiliyken sözler bugünkü gibi; mağazayı da içeren Tümü'de tür sayılmaz", async () => {
    await yonetici("tr", "tuzla");
    assert.match(duz(await sayfa("/panel/onaylar")), /Personelin önerileri ve istekleri: kasa, zayi ve ikram, karaoke, reçete\. Ret notunuz/);
    assert.match(await sayfa("/panel/hatirlaticilarim"), /placeholder="ör\. Süt siparişi ver"/);
    assert.match(await sayfa("/panel/vardiya"), /“18-02 bar”[^<]*karaoke rezervasyonlarının/);
    await yonetici("en", "tuzla");
    assert.match(duz(await sayfa("/panel/onaylar")), /Staff proposals and requests: cash, waste and comps, karaoke, recipes\. Staff can/);
    await yonetici("tr", ALL_BRANCHES);
    const karma = duz(await sayfa("/panel/onaylar"));
    assert.match(karma, /Personelin önerileri ve istekleri\. Ret notunuz/);
  });

  test("Onaylar, Tümü'de: her kasa kartı kendi şubesinin sözüyle; görünmeyen şubenin kimliği karta gitmez", async () => {
    await o.db.delete(s.staffRequests);
    const gun = o.seed.d1;
    for (const branchId of [KENYA.id, "marina"])
      await o.db.insert(s.staffRequests).values({ kind: "kapali-gun", title: closedTitle(gun), status: "pending", payload: { branchId }, subject: `gun:${gun}:${branchId}`, day: gun, requestedBy: o.users.tuzlaStaff, requestedByName: "Uydurma Personel", message: "" } as never);
    await yonetici("tr", ALL_BRANCHES);
    const { KasaRequests } = await import("../src/app/panel/onaylar/kasa-section");
    const agac = (await (KasaRequests as () => Promise<unknown>)()) as { props: { cards: { id: number; branchId: string }[]; isYerleri: Record<number, string> } };
    const { cards, isYerleri } = agac.props;
    assert.deepEqual(Object.fromEntries(cards.map((c) => [c.branchId, isYerleri[c.id]])), { [KENYA.id]: "magaza", marina: "kafe" });
    // Marina seçiliyken mağazanın izi istemciye gitmez
    await yonetici("tr", "marina");
    assert.ok(!agacMetni(await (KasaRequests as () => Promise<unknown>)()).includes(KENYA.id));
    await o.db.delete(s.staffRequests);
  });

  /** Mağazada kapalı her ekran (tip ya da para birimi); `[id]` ve `[cari]` uydurma */
  const KAPALI = Object.keys(EKRAN_PARA_SINIFI).filter((yol) => !ekranTipteAcik(yol, MAGAZA_TIPI) || !ekranParadaAcik(yol, KENYA.currency, MAGAZA_TIPI));

  test("kapalı ekranın başlığı kartıyla aynı dilde ve adda; açıklaması ve düğmesi yok", async () => {
    const { ekranAdi } = await import("../src/server/ekran-tipi");
    assert.ok(KAPALI.length > 25, KAPALI.join(", "));
    const kusur: string[] = [];
    for (const dil of ["en", "tr"] as const) {
      await yonetici(dil, KENYA.id);
      for (const yol of KAPALI) {
        istemciKancalari(yol);
        const mod = (await import(`../src/app${yol}/page`)) as { default: unknown };
        const html = await ciz(createElement(mod.default as never, { searchParams: Promise.resolve({}), params: Promise.resolve({ id: "1", cari: "uydurma" }) } as never));
        const basliklar = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => duz(m[1]));
        const bas = duz(/<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? "");
        const sayfa_ = duz(html);
        const tipte = !ekranTipteAcik(yol, MAGAZA_TIPI);
        // Tipte kapalı kart kişinin, seçmemişse şubenin dilinde ve ekranın adıyla; para biriminde kapalı kart kişinin dilinde
        const kart = tipte ? tipKapaliMetni(tipliEkran(yol)!, "en").baslik : ekranParaMetin(dil).baslik;
        const beklenen = tipte ? tipliEkran(yol)!.en : ekranAdi(yol, dil);
        if (!sayfa_.includes(kart)) kusur.push(`${yol} ${dil}: kart yok (${kart})`);
        if (basliklar.length !== 1 || basliklar[0] !== beklenen) kusur.push(`${yol} ${dil}: başlık "${basliklar.join('" + "')}", kart "${kart}"`);
        if (bas !== beklenen) kusur.push(`${yol} ${dil}: başlıkta fazlası var: ${bas}`);
        if (dil === "en" && turkceKalanlar((basliklar[0] ?? "").replace("Paraşüt", ""), TURKCE).length) kusur.push(`${yol}: İngilizce başlıkta Türkçe: ${basliklar[0]}`);
      }
    }
    assert.deepEqual(kusur, []);
  });

  test("yurt dışı kafesinde kapalı ekranın başlığı değişmedi", async () => {
    await o.db.update(s.branches).set({ businessType: "kafe" }).where(eq(s.branches.id, KENYA.id));
    try {
      await yonetici("tr", KENYA.id);
      const urunler = duz(await sayfa("/panel/urunler"));
      assert.match(urunler, /^\S.*Ürünler & kârlılık \S/, "başlık açıklamasıyla");
      assert.ok(urunler.includes(ekranParaMetin.tr.baslik));
    } finally {
      await o.db.update(s.branches).set({ businessType: "perakende" }).where(eq(s.branches.id, KENYA.id));
    }
  });
});
