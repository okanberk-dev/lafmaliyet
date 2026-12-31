// Kaçak raporu mağazada (PN13, K-13; docs/RAPORLAR.md › Kaçak raporu › Mağazada), gerçek Postgres'te. Para altınının
// kurulumuna (tests/helpers/para-altin-db.ts, "verili": Nairobi KES perakende) Nairobi'nin kataloğu, sayımları (kasanın
// sonucuyla), mal kabul ve stok çıkışı ile gün alımında kataloğa bağlanmış satış satırları eklenir:
// - Nairobi: rapor açık, tutarlar şilinle (alış maliyetiyle), "₺" ya da " TL" yok; açılış, deneme ve geri çekilen sayım
//   rapora girmez; ay şubenin saat diliminde; ürünün satışı perakende kimliğinin bağından (KP-20b), bağsız satış sayılır;
//   kafeye özgü kavram (reçete, genel fire, zayi, Tahmini stok) yok; sekmeler Kaçak raporu ve Kayıp önleme; stok kapalıyken
//   boş durum; sesli asistanın kacak_kayip aracı bu raporu okur (adet farkı, tutar şilinle yalnız yöneticiye);
// - Kenya kafesi (Mombasa): rapor para biriminde kapalı (Türk lirası reçetesi);
// - Tuzla, Marina ve "Tümü": sayfanın çizimi PN13 öncesi sayfanınkiyle (tests/fixtures/kacak-taban/page.tsx) bayt bayt aynı
//   (yalnız köşe kararının katlanır bölüm sınıfı eşlenir); Nairobi'nin verisi ve şilin karışmaz.
//
// KACAK_MAGAZA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kacak-magaza-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { PARA_KAPALI_BASLIK } from "../src/lib/ekran-para";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.KACAK_MAGAZA_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kacak_magaza_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };
const TL_IZI = /₺|\bTL\b/;

type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;

describe("Kaçak raporu mağazada (PN13), veritabanında", { skip: !SERVER_URL && "KACAK_MAGAZA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let yeni: Sayfa;
  let taban: Sayfa;
  const u = { towel: 0, bedsheet: 0, pillow: 0, mug: 0, rug: 0 };

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik (yükleniyor görünümü değil) */
  const ciz1 = async (sayfa: Sayfa, sp: Record<string, string> = {}) => {
    const dis = sayfa({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    // Çevrilmiş sayfanın içeriği bir Suspense içinde (docs/DIL.md): React'in sınır işareti içerik değildir
    const html = (await ciz(dis.props.children)).replace(/^<!--\$-->([\s\S]*)<!--\/\$-->$/, "$1");
    if (process.env.KACAK_MAGAZA_DOK) console.log(`---- ${JSON.stringify(sp)}\n${metin(html).replace(/\s+/g, " ")}`);
    return html;
  };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    // Rapor mağaza ekranlarının dilinde (kişinin seçimi, yoksa şubeninki); aşağıdaki testler Türkçe seçmiş yöneticiyle
    await o.db.update(s.users).set({ locale: "tr" }).where(eq(s.users.id, o.users.admin));
    await o.db.update(s.branches).set({ features: ["stok"] }).where(eq(s.branches.id, KENYA.id));
    const urun = async (ad: string, sku: string, alisMaliyeti: number | null) => {
      const [x] = await o.db.insert(s.perakendeUrunler).values({ branchId: KENYA.id, ad, sku, fiyat: 500_000, alisMaliyeti }).returning({ id: s.perakendeUrunler.id });
      return x.id;
    };
    u.towel = await urun("Towel", "TW-1.", 120_000);
    u.bedsheet = await urun("Bedsheet", "BS-2", 250_000);
    u.pillow = await urun("Pillow", "PL-3", null);
    u.mug = await urun("Mug", "MG-4", 50_000);
    u.rug = await urun("Rug", "RG-5", 300_000);
    let surum = 0;
    const belge = async (v: { tur?: "sayim" | "mal_kabul" | "cikis"; durum: string; an: string; acilis?: boolean; egitim?: boolean; sayilmayanlar?: "sifirla" | "degistirme" }, satirlar: { urunId: number; sayilan: number; beklenen?: number | null; fark?: number | null; sayilmadi?: boolean }[]) => {
      const tur = v.tur ?? "sayim";
      const [b] = await o.db
        .insert(s.magazaStokBelgeleri)
        .values({
          branchId: KENYA.id,
          tur,
          durum: v.durum,
          surum: ++surum,
          kapsam: tur === "sayim" ? "tam" : null,
          neden: tur === "cikis" ? "hasar" : null,
          acilis: v.acilis ?? false,
          egitim: v.egitim ?? false,
          sayilmayanlar: v.sayilmayanlar ?? null,
          bittiAt: tur === "sayim" ? new Date(v.an) : null,
          onaylandiAt: new Date(v.an),
        })
        .returning({ id: s.magazaStokBelgeleri.id });
      await o.db.insert(s.magazaStokBelgeSatirlari).values(satirlar.map((x) => ({ belgeId: b.id, ...x })));
    };
    const ay = o.ay;
    // Ayın sayımları: iki tam sayım (biri onaylı, biri uygulanmış) ve ayın ilk gecesi Nairobi saatiyle (UTC 22:30 → 01:30)
    await belge({ durum: "uygulandi", an: `${ay}-10T09:00:00Z` }, [
      { urunId: u.towel, sayilan: 7, beklenen: 10, fark: -3 },
      { urunId: u.bedsheet, sayilan: 12, beklenen: 10, fark: 2 },
      { urunId: u.pillow, sayilan: 1, beklenen: 3, fark: -2 },
      { urunId: u.rug, sayilan: 0, beklenen: 4, fark: null, sayilmadi: true },
    ]);
    await belge({ durum: "onaylandi", an: `${ay}-20T09:00:00Z` }, [{ urunId: u.towel, sayilan: 4, beklenen: 5, fark: -1 }]);
    const onceki = `${Number(ay.slice(0, 4)) - (ay.endsWith("-01") ? 1 : 0)}-${ay.endsWith("-01") ? "12" : String(Number(ay.slice(5)) - 1).padStart(2, "0")}`;
    const onceSonGun = new Date(Date.UTC(Number(ay.slice(0, 4)), Number(ay.slice(5)) - 1, 0)).getUTCDate();
    await belge({ durum: "uygulandi", an: `${onceki}-${onceSonGun}T22:30:00Z` }, [{ urunId: u.mug, sayilan: 2, beklenen: 3, fark: -1 }]);
    // Önceki ayın sayımı: Sıfırla ile onaylandı, Mug hiç okutulmadı (kasanın yazdığı sayılmayan satır)
    await belge({ durum: "uygulandi", an: `${onceki}-20T09:00:00Z`, sayilmayanlar: "sifirla" }, [
      { urunId: u.rug, sayilan: 5, beklenen: 9, fark: -4 },
      { urunId: u.mug, sayilan: 0, beklenen: 6, fark: -6, sayilmadi: true },
    ]);
    // Rapora girmeyenler: açılış sayımı, deneme kipi, geri çekilen
    await belge({ durum: "uygulandi", an: `${ay}-02T09:00:00Z`, acilis: true }, [{ urunId: u.towel, sayilan: 100, beklenen: 0, fark: 100 }]);
    await belge({ durum: "uygulandi", an: `${ay}-05T09:00:00Z`, egitim: true }, [{ urunId: u.bedsheet, sayilan: 1, beklenen: 51, fark: -50 }]);
    await belge({ durum: "geri_cekildi", an: `${ay}-06T09:00:00Z` }, [{ urunId: u.towel, sayilan: 1, beklenen: 71, fark: -70 }]);
    // Ayın hareketleri: mal kabul, stok çıkışı (deneme kipindeki mal kabul girmez)
    await belge({ tur: "mal_kabul", durum: "uygulandi", an: `${ay}-08T09:00:00Z` }, [{ urunId: u.towel, sayilan: 20 }]);
    await belge({ tur: "mal_kabul", durum: "uygulandi", an: `${ay}-08T10:00:00Z`, egitim: true }, [{ urunId: u.towel, sayilan: 500 }]);
    await belge({ tur: "cikis", durum: "uygulandi", an: `${ay}-09T09:00:00Z` }, [{ urunId: u.towel, sayilan: 1 }]);
    // Satış (KP-20b): perakende kimliğiyle kataloğa bağlı satır; bağsız satır; önceki ayın satışı girmez
    await o.db.insert(s.posDailySales).values([
      { date: `${ay}-12`, branchId: KENYA.id, posName: "TOWEL", qty: 14, revenue: 70_000, perakendeKimligi: u.towel, perakendeUrunId: u.towel },
      { date: `${ay}-12`, branchId: KENYA.id, posName: "LOOSE ITEM", qty: 2, revenue: 1_000 },
      { date: `${onceki}-12`, branchId: KENYA.id, posName: "TOWEL", qty: 99, revenue: 9_900, perakendeKimligi: u.towel, perakendeUrunId: u.towel },
    ]);
    istemciKancalari("/panel/raporlar/kacak");
    yeni = (await import("../src/app/panel/raporlar/kacak/page")).default as never;
    taban = (await import("./fixtures/kacak-taban/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  test("Tuzla, Marina ve Tümü: sayfanın çizimi PN13 öncesi sayfayla bayt bayt aynı; Nairobi ve şilin karışmaz", async () => {
    // Bilinen tek fark köşe kararı (docs/TASARIM.md §1 "Köşe rolü"): katlanır bölüm 20 px'ten kartın 18 px'ine geçti, özeti
    // dış kabın köşesini aldı. Taban dosyası değişmez; çizimi bu iki sınıf eşlenerek karşılaştırılır. Metin katalogdan tek
    // parça gelince React komşu metinlerin arasına boş açıklama koymaz: o ayraç iki yanda da atılır. Sonradan eklenen iki parça
    // (docs/RAPORLAR.md): rapor varken dışa aktarma bağlantısı ve yalnız Tümü'de "Toplamda yok" satırı; ikisi çıkınca bayt farkı yoktur
    const ayracsiz = (html: string) => html.replaceAll("<!-- -->", "");
    const kose = (html: string) =>
      html
        .replaceAll('class="rounded-3xl bg-panel"', 'class="rounded-card bg-panel"')
        .replaceAll('<summary class="cursor-pointer px-5 py-4 ', '<summary class="cursor-pointer rounded-card px-5 py-4 ');
    for (const secim of ["tuzla", "marina", ALL_BRANCHES]) {
      for (const sp of [{}, { ay: o.ay }, { ay: "2026-10" }] as Record<string, string>[]) {
        await girisYap(o, o.users.admin, secim);
        const bugun = await ciz1(yeni, sp);
        await girisYap(o, o.users.admin, secim);
        const once = await ciz1(taban, sp);
        assert.ok(!bugun.includes("rounded-3xl"), "kaçak raporunda 20 px köşe kalmadı");
        const toplamdaYok = /<p class="[^"]*" data-toplamda-yok="1">.*?<\/p>/.exec(bugun)?.[0] ?? "";
        assert.equal(metin(toplamdaYok).replace(/\s+/g, " ").trim(), secim === ALL_BRANCHES ? "Toplamda yok: Nairobi (Kenya şilini)" : "", `${secim}: toplamda yok`);
        const gerisi = bugun.replace(toplamdaYok, "").replace(/<a href="\/api\/export\/rapor\?.*?<\/a>/, "");
        assert.equal(ayracsiz(gerisi), ayracsiz(kose(once)), `${secim} ${JSON.stringify(sp)}`);
        assert.doesNotMatch(gerisi, /\bKES\b|Nairobi|Towel/, `${secim}: yabancı şube karışmaz`);
      }
    }
  });

  test("Nairobi: rapor açık, tutarlar şilinle; açılış, deneme ve geri çekilen sayım girmez; satış kimliğin bağından", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await ciz1(yeni, { ay: o.ay });
    const yazi = metin(html);
    assert.doesNotMatch(yazi, TL_IZI, "Türk lirası işareti yok");
    assert.ok(!yazi.includes(PARA_KAPALI_BASLIK), "kapalı değil");
    // Towel −4 × 1.200 = 4.800; Mug −1 × 500 (ayın ilk gecesi Nairobi saatiyle bu ay); Bedsheet +2 × 2.500 = 5.000
    assert.match(yazi, /Kaçak \(eksik çıkan\)\s*5\.300\sKES/);
    assert.match(yazi, /Fazla çıkan\s*5\.000\sKES/);
    assert.match(yazi, /3 onaylı sayım/);
    assert.match(yazi, /Towel/);
    assert.match(yazi, /4\.800\sKES/);
    assert.match(yazi, /1\.200\sKES/, "alış maliyeti şilinle");
    assert.match(yazi, /ay içinde mal kabul 20 · satış 14 · stok çıkışı 1/, "satış perakende kimliğinin bağından; deneme mal kabulü girmez");
    assert.match(yazi, /TW-1 · /, "stok kodunun sonundaki nokta ekranda yazılmaz");
    assert.match(yazi, /maliyet yok/, "Pillow: alış maliyeti girilmemiş");
    assert.match(yazi, /Alış maliyeti girilmemiş 1 ürünün farkı \(2 adet eksik\) değere çevrilmedi: Pillow/);
    // Maliyeti olmayan ürün eksik listesinde de var; kutu bilinen değeri, dışında kalan ürün ve adedi yazar
    assert.match(yazi, /3 ürün, 7 adet\. 1 ürünün \(2 adet\) alış maliyeti yok, değeri eklenmedi/);
    const eksikler = metin(/En çok kaçan ürünler[^]*?<\/table>/.exec(html)?.[0] ?? "");
    assert.match(eksikler, /Towel[^]*Mug[^]*Pillow[^]*maliyet yok\s+—/);
    assert.match(yazi, /sayılmayan 1 ürün rapora girmedi/);
    // Maliyetsiz ürün rapordadır: kendi başlığında, "Rapora girmeyenler"in altında değil
    assert.match(yazi, /Alış maliyeti girilmemiş ürünler\s*Ayrıntı\s*Gizle\s*Alış maliyeti girilmemiş 1 ürünün farkı/);
    assert.match(yazi, /Rapora girmeyenler\s*Ayrıntı\s*Gizle\s*Sayımın kapsamında olup sayılmayan 1 ürün/);
    assert.doesNotMatch(yazi, /ürün daha var/, "liste kesilmedi");
    assert.match(yazi, /satış satırı kataloğa bağlı değil \(.*LOOSE ITEM/);
    // Önceki ayın Rug'ı bu ayda yok (bu ayın sayımında sayılmadı: yalnız sayısı notta)
    assert.ok(!yazi.includes("Rug"), "Rug yok");
    // Kafeye özgü kavramlar yok
    for (const x of ["reçete", "genel fire", "Zayi", "zayi", "Tahmini stok", "AsilPOS gün sonu", "hammadde", "malzeme"]) assert.ok(!yazi.includes(x), x);
    // Sekmeler: Kaçak raporu ve Kayıp önleme (Şube karşılaştırma ve İşçilik para biriminde kapalı)
    assert.ok(html.includes('href="/panel/raporlar/kayip"'), "Kayıp önleme sekmesi");
    assert.ok(html.includes('href="/panel/raporlar/kacak"'), "Kaçak raporu sekmesi");
    assert.ok(!html.includes('href="/panel/raporlar"') && !html.includes('href="/panel/raporlar/iscilik"'), "para ekranlarının sekmesi yok");
  });

  test("Nairobi: rapor mağazanın dilinde; İngilizcede Türkçe metin kalmaz, dil seçmemiş yöneticide şubenin dili", async () => {
    const { generateMetadata } = await import("../src/app/panel/raporlar/kacak/page");
    for (const locale of ["en", null] as const) {
      await o.db.update(s.users).set({ locale }).where(eq(s.users.id, o.users.admin));
      await girisYap(o, o.users.admin, KENYA.id);
      const yazi = metin(await ciz1(yeni, { ay: o.ay }));
      assert.match(yazi, /Leakage report/);
      assert.match(yazi, /Leakage \(short\)\s*5,300\sKES/);
      assert.match(yazi, /3 approved counts/);
      assert.match(yazi, /this month received 20 · sold 14 · removed 1/);
      assert.match(yazi, /The difference of 1 product with no purchase cost \(2 units short\) has no value: Pillow/);
      assert.match(yazi, /Products with no purchase cost\s*(?:Details\s*Hide|Ayrıntı\s*Gizle)\s*The difference of 1 product/);
      assert.match(yazi, /Not in the report\s*(?:Details\s*Hide|Ayrıntı\s*Gizle)\s*1 product in the scope of the count but not counted/);
      // Ortak parçalar (ay seçici, uyarının düğmesi) isteğin dilindedir: dil seçmemiş kişide bugünkü gibi Türkçe
      if (locale) assert.doesNotMatch(yazi, /[çğışöü]/, "Türkçe harf");
      assert.match(metin(await ciz1(yeni, { ay: "2025-01" })), /No count at Nairobi in January 2025/);
      // Sekmenin sonundaki panel adı kişinin dilinde; dil seçmemişte düzenin kalıbı koyar (bugünkü gibi)
      assert.deepEqual(await generateMetadata(), { title: locale ? { absolute: "Leakage report · Asil admin panel" } : "Leakage report" });
    }
    await o.db.update(s.users).set({ locale: "tr" }).where(eq(s.users.id, o.users.admin));
    await girisYap(o, o.users.admin, KENYA.id);
    assert.deepEqual(await generateMetadata(), { title: "Kaçak raporu" });
    // Kafede sekmenin adı ve rapor kişinin dilinde; Türkçesi bugünkü
    await girisYap(o, o.users.admin, "marina");
    assert.deepEqual(await generateMetadata(), { title: "Kaçak raporu" });
    await o.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, o.users.admin));
    await girisYap(o, o.users.admin, "marina");
    assert.deepEqual(await generateMetadata(), { title: { absolute: "Leakage report · Asil admin panel" } });
    const kafe = metin(await ciz1(yeni, { ay: o.ay }));
    assert.match(kafe, /Leakage report/);
    assert.doesNotMatch(kafe, /[çğışöü]/, "Türkçe harf");
    await o.db.update(s.users).set({ locale: "tr" }).where(eq(s.users.id, o.users.admin));
  });

  test("Nairobi: ayın satırları; açılış, deneme ve geri çekilen sayım girmez; önceki ay seçilir; sayımsız ay boş durum", async () => {
    const { magazaKacakOku } = await import("../src/server/perakende/kacak");
    const varsayilan = await magazaKacakOku(KENYA.id, null);
    assert.equal(varsayilan.ay, o.ay, "ay verilmezse son ay");
    assert.equal(varsayilan.aylar.length, 2);
    const r = varsayilan.rapor;
    assert.ok(r, "rapor var");
    assert.equal(r.sayimSayisi, 3);
    // Açılış (+100), deneme (−50) ve geri çekilen (−70) sayım girmez: Towel −3 −1, Bedsheet +2
    assert.deepEqual(
      r.satirlar.map((l) => [l.ad, l.beklenen, l.sayilan, l.fark, l.deger, l.hareket.malKabul, l.hareket.satis, l.hareket.cikis]),
      [
        ["Towel", 15, 11, -4, -480_000, 20, 14, 1],
        ["Mug", 3, 2, -1, -50_000, 0, 0, 0],
        ["Pillow", 3, 1, -2, null, 0, 0, 0],
        ["Bedsheet", 10, 12, 2, 500_000, 0, 0, 0],
      ],
    );
    assert.deepEqual([r.kacakToplam, r.fazlaToplam, r.net, r.sayilmayan], [-530_000, 500_000, -30_000, 1]);
    assert.ok(r.bagsizSatis.adlar.includes("LOOSE ITEM") && !r.bagsizSatis.adlar.includes("TOWEL"), "bağlı satır bağsız sayılmaz");
    const onceki = await magazaKacakOku(KENYA.id, varsayilan.aylar[0]);
    assert.equal(onceki.durum, "ok");
    assert.deepEqual(
      onceki.rapor?.satirlar.map((l) => [l.ad, l.fark, l.deger]),
      [
        ["Rug", -4, -1_200_000],
        ["Mug", -6, -300_000],
      ],
      "Sıfırla ile onaylanan sayımda sayılmayan Mug kayıptır",
    );
    assert.equal((await magazaKacakOku(KENYA.id, "2025-01")).durum, "sayim-yok");
    await girisYap(o, o.users.admin, KENYA.id);
    assert.match(metin(await ciz1(yeni, { ay: "2025-01" })), /Nairobi'de Ocak 2025 sayımı yok/);
    // Ayın hiçbir ürününün alış maliyeti yoksa (maliyetler henüz girilmedi): fazla ve eksik adetle yazılır, "ürün yok" denmez
    const urunMaliyetleri = await o.db.select({ id: s.perakendeUrunler.id, m: s.perakendeUrunler.alisMaliyeti }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, KENYA.id));
    await o.db.update(s.perakendeUrunler).set({ alisMaliyeti: null }).where(eq(s.perakendeUrunler.branchId, KENYA.id));
    const maliyetsiz = metin(await ciz1(yeni, { ay: o.ay }));
    assert.match(maliyetsiz, /Kaçak \(eksik çıkan\)\s*7 adet\s*3 ürün, alış maliyeti girilmediği için değeri hesaplanamadı/);
    assert.match(maliyetsiz, /Fazla çıkan\s*2 adet\s*1 ürün, alış maliyeti girilmediği için değeri hesaplanamadı/);
    assert.match(maliyetsiz, /Net fark\s*-5 adet\s*4 ürün karşılaştırıldı, alış maliyeti girilmediği için değeri hesaplanamadı/);
    assert.doesNotMatch(maliyetsiz, /çıkan ürün yok/);
    for (const x of urunMaliyetleri) await o.db.update(s.perakendeUrunler).set({ alisMaliyeti: x.m }).where(eq(s.perakendeUrunler.id, x.id));
    // Kafe şubesinde mağaza tabloları okunmaz: veri katmanı reddeder
    await assert.rejects(magazaKacakOku("marina", null), /yalnız mağaza şubesinde/);
  });

  test("sesli asistanın kacak_kayip aracı Nairobi'de mağazanın raporunu okur: adet farkı, tutar şilinle yalnız yöneticiye; Sıfırla kaçak; Marina bugünkü gibi", async () => {
    const { ekOkuyucular } = await import("../src/server/asistan-ses/ek-okuyucular");
    const { ekAraclar } = await import("../src/server/asistan-ses/ek-araclar");
    const { sesVerisi } = await import("../src/server/asistan-ses/bicim");
    const { subeParasi } = await import("../src/lib/para");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const yonetici = { id: o.users.admin, name: "Yönetici", role: "admin", active: true, sessionVersion: 1, branchId: null, branchActive: null, sinirli: false } as const;
    const mudur = { ...yonetici, role: "manager", branchId: KENYA.id, branchActive: true } as const;
    const simdi = new Date();
    const calistir = (kisi: typeof yonetici | typeof mudur, kapsam: string, args: Record<string, unknown>) =>
      withBranchScope(kapsam, async () => {
        const t = ekAraclar(ekOkuyucular(kisi, "yazili")).find((x) => x.name === "kacak_kayip")!;
        return (await (t.run as (a: unknown, c: unknown) => Promise<unknown>)(t.inputSchema.parse(args), { base: "", now: simdi, sesKanali: true })) as Record<string, unknown>;
      });

    // Okuyucu: mağazanın raporu (kafenin hammadde yolu değil), tutar alt birimden şilin
    const oku = await withBranchScope(KENYA.id, () => ekOkuyucular(yonetici, "yazili").kacak(undefined, simdi));
    assert.deepEqual([oku.ay, oku.durum, oku.sube, oku.magaza, oku.rapor], [o.ay, "ok", KENYA.name, true, null], "ay verilmezse sayımı olan son ay");
    assert.deepEqual(oku.magazaRaporu && [oku.magazaRaporu.kacakToplam, oku.magazaRaporu.fazlaToplam, oku.magazaRaporu.net, oku.magazaRaporu.sayimSayisi], [-5_300, 5_000, -300, 3]);

    const r = await calistir(yonetici, KENYA.id, {});
    assert.deepEqual([r.kacakTutari, r.fazlaTutari, r.netTutar, r.sayimSayisi, r.sayilmayanKalem, r.maliyetsizKalem], [5_300, 5_000, -300, 3, 1, 1]);
    assert.deepEqual(r.enCokKacan, [
      { urun: "Towel", eksikMiktar: 4, birim: "adet", tutar: 4_800 },
      { urun: "Pillow", eksikMiktar: 2, birim: "adet", tutar: null },
      { urun: "Mug", eksikMiktar: 1, birim: "adet", tutar: 500 },
    ]);
    assert.deepEqual(r.enCokFazla, [{ urun: "Bedsheet", fazlaMiktar: 2, birim: "adet", tutar: 5_000 }]);
    assert.equal(r.panelAdresi, "/panel/raporlar/kacak");
    // Sesli okunuş şubenin para biriminde; Türk lirası izi yok
    const [nairobi] = await o.db.select().from(s.branches).where(eq(s.branches.id, KENYA.id));
    const ses = sesVerisi(r, subeParasi(nairobi), "kacak_kayip");
    assert.doesNotMatch(JSON.stringify(ses), TL_IZI);
    assert.match(JSON.stringify(ses), /Kenya şilini|KES/);

    // Önceki ay: Sıfırla ile onaylanan sayımda okutulmayan Mug'ın beklenen stoğu kaçak, işaretli
    const { magazaKacakOku } = await import("../src/server/perakende/kacak");
    const once = await calistir(yonetici, KENYA.id, { ay: (await magazaKacakOku(KENYA.id, null)).aylar[0] });
    assert.deepEqual(once.enCokKacan, [
      { urun: "Mug", eksikMiktar: 6, birim: "adet", tutar: 3_000, sifirlandi: true },
      { urun: "Rug", eksikMiktar: 4, birim: "adet", tutar: 12_000 },
    ]);

    // "Tümü"den adıyla aynı okuma
    assert.deepEqual(await calistir(yonetici, ALL_BRANCHES, { sube: KENYA.name }), r);

    // Müdür (araç yalnız yöneticiye; okuyucunun ikinci kilidi): tutar yok, miktarlar var
    const m = await calistir(mudur, KENYA.id, {});
    assert.doesNotMatch(JSON.stringify(m), /"tutar"|Tutari/);
    assert.deepEqual((m.enCokKacan as object[])[0], { urun: "Towel", eksikMiktar: 4, birim: "adet" });

    // Sayımsız ay
    assert.equal((await calistir(yonetici, KENYA.id, { ay: "2025-01" })).durum, "Bu ay onaylanmış sayım yok");

    // Marina: kafenin yolu, mağaza alanı yok
    const marina = await withBranchScope("marina", () => ekOkuyucular(yonetici, "yazili").kacak(o.ay, simdi));
    assert.ok(!("magaza" in marina) && !("magazaRaporu" in marina), JSON.stringify(marina));
  });

  test("Nairobi: listeler kesilince maliyetsiz ürün maliyetlilerin arkasında kaybolmaz; gösterilmeyen ürün sayısı ve tam tablo yazılır", async () => {
    const [b] = await o.db
      .insert(s.magazaStokBelgeleri)
      .values({ branchId: KENYA.id, tur: "sayim", durum: "uygulandi", surum: 1, kapsam: "tam", bittiAt: new Date("2025-06-10T09:00:00Z"), onaylandiAt: new Date("2025-06-10T09:00:00Z") })
      .returning({ id: s.magazaStokBelgeleri.id });
    const urunler = await o.db
      .insert(s.perakendeUrunler)
      .values([...Array.from({ length: 12 }, (_, i) => ({ ad: `Pin ${i + 1}`, alisMaliyeti: 100 })), { ad: "Curtain", alisMaliyeti: null }].map((x) => ({ ...x, branchId: KENYA.id, fiyat: 500 })))
      .returning({ id: s.perakendeUrunler.id, ad: s.perakendeUrunler.ad });
    await o.db.insert(s.magazaStokBelgeSatirlari).values(urunler.map((x) => ({ belgeId: b.id, urunId: x.id, ...(x.ad === "Curtain" ? { sayilan: 900, beklenen: 0, fark: 900 } : { sayilan: 2, beklenen: 1, fark: 1 }) })));
    for (const [locale, bolum, aciklama, gizlenen] of [
      ["tr", /Fazla çıkanlar[^]*?<\/section>/, /ikisinden de en çok 10 ürün/, /2 ürün daha var; hepsi alttaki “Bütün ürünler \(13\)” tablosunda/],
      ["en", /Products over[^]*?<\/section>/, /up to 10 of each/, /2 more products are not shown; they are all in the “All products \(13\)” table below/],
    ] as const) {
      await o.db.update(s.users).set({ locale }).where(eq(s.users.id, o.users.admin));
      await girisYap(o, o.users.admin, KENYA.id);
      const fazla = metin(bolum.exec(await ciz1(yeni, { ay: "2025-06" }))?.[0] ?? "");
      assert.match(fazla, /Curtain/, `${locale}: adedi en çok ürün listede`);
      assert.equal(fazla.match(/Pin \d+/g)?.length, 10);
      assert.match(fazla, aciklama);
      assert.match(fazla, gizlenen);
    }
    await o.db.update(s.users).set({ locale: "tr" }).where(eq(s.users.id, o.users.admin));
  });

  test("Nairobi stoğu kapalı: boş durum; Kenya kafesi (Mombasa): para biriminde kapalı", async () => {
    await o.db.update(s.branches).set({ features: [] }).where(eq(s.branches.id, KENYA.id));
    await girisYap(o, o.users.admin, KENYA.id);
    assert.match(metin(await ciz1(yeni, { ay: o.ay })), /Bu mağazada stok kapalı/);
    await o.db.update(s.branches).set({ features: ["stok"] }).where(eq(s.branches.id, KENYA.id));
    await o.db.insert(s.branches).values(MOMBASA);
    await girisYap(o, o.users.admin, MOMBASA.id);
    const yazi = metin(await ciz1(yeni, { ay: o.ay }));
    assert.ok(yazi.includes(PARA_KAPALI_BASLIK), "Kenya kafesinde kapalı");
    assert.doesNotMatch(yazi, /Towel|KES/);
    // Başlık şubeyi bilir: kafenin "TL olarak" açıklaması ve TL'li uzun metni yok, para biriminde kapalı sekmeler (Şube
    // karşılaştırma, İşçilik / ciro) çizilmez
    assert.doesNotMatch(yazi, TL_IZI, "Kenya kafesinin kapalı kartında TL izi yok");
    assert.doesNotMatch(yazi, /Şube karşılaştırma|İşçilik \/ ciro/, "para biriminde kapalı sekmeler yok");
    assert.ok(yazi.includes("Şubenin ay sonu sayımıyla beklenen stok arasındaki fark."));
  });
});
