// Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede (P10a; docs/PARA-BICIMI.md › P10a, src/lib/yabanci-rapor.ts),
// gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts, "verili": Nairobi KES perakende, işaretli
// 777.777 KES verisiyle: ay satırı, satış satırı, kasa raporları, gider) para birimi KES olan bir kafe şubesi (Mombasa)
// eklenir:
// - sayfalar: Nairobi seçiliyken üç ekranın kapısı açık, sunucu çizimi tutarı şilinle yazar ("777.777 KES"), "₺" ya da
//   " TL" yazmaz; Türkiye'ye özgü kartlar (reçeteyle brüt ve net kâr, ay sonu tahmini, maliyet hedefi, ödemeler, nakit planı,
//   eşleştirme, Türkiye'nin gider bölümleri) çizilmez. KDV hariç ciro ve kayıtlı giderlerle kâr P11'den beri yabancı
//   şubenin kendi kartı ve satırıdır (sayıları tests/yabanci-kdv-db.test.ts sınar); not neyin dahil olmadığını söyler.
//   Tuzla seçiliyken aynı sayfalar Türkiye görünümünü çizer (kartlar yerinde; Tuzla, Marina ve "Tümü"nün verisi bayt bayt
//   para altınında). Satışlar'da Nairobi mağazanın kendi görünümünü (satırlar AsilPOS'tan), Mombasa yurt dışı kafenin
//   bugünkü görünümünü çizer;
// - Satışlar'ın yazan eylemleri: Türkiye ürününe bağlayan, ürün açan (lira fiyatlı) ve ad hafızasına yazan yollar KES
//   şubesinde reddedilir (P7; ekran "hazir" olunca para kapısı reddetmez, ret eylemin kendisinde); ay bilgisi ve satış
//   satırı şubenin kendi satırına şilinle yazılır, küsurat reddedilir;
// - Gelir-gider'in elle hücresi (işletme geneli Türk lirası) ve kâr hedefi (ay sonu tahmini Türkiye'nin bordrosu ve mal
//   maliyetiyle kurulur, bu şubede kapalı) KES şubesinde yazılmaz; Tuzla'da bugünkü gibi.
//
// YABANCI_RAPOR_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-rapor-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { isValidElement, Suspense, type ReactElement, type ReactNode } from "react";

import { ALL_BRANCHES } from "../src/lib/branches";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import { YABANCI_KAR_HEDEFI, YABANCI_PNL_HUCRESI } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, coz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.YABANCI_RAPOR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_rapor_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };
/** Nairobi'nin işaretli tutarı şilinle */
const KES_IZ = /777\.777\s+KES/;
/** Ad eşlemesinin ret metni (src/lib/ad-esleme.ts yabanciSatirMetni) */
const P7_RET = /başka para birimiyle \(KES\) çalışıyor; satışları paneldeki ürünlere bağlanmaz/;

describe("Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede (P10a), veritabanında", { skip: !SERVER_URL && "YABANCI_RAPOR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"genel" | "satislar" | "gelirGider", Sayfa> = {} as never;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.insert(s.branches).values(MOMBASA);
    // İstemci bileşenlerinin kancaları (yönlendirici, adres) ve Next'in istek dışı işlevleri: sayfalar bunlardan sonra yüklenir
    istemciKancalari("/panel");
    sayfalar.genel = (await import("../src/app/panel/page")).default as never;
    sayfalar.satislar = (await import("../src/app/panel/satislar/page")).default as never;
    sayfalar.gelirGider = (await import("../src/app/panel/gelir-gider/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  /** Sayfanın sunucu çizimi: Suspense'in içindeki içerik (yükleniyor görünümü değil) */
  const sayfa = async (ad: keyof typeof sayfalar, sp: Record<string, string> = {}) => {
    const dis = sayfalar[ad]({ searchParams: Promise.resolve(sp) }) as ReactElement<{ children: ReactNode }>;
    return ciz(dis.props.children);
  };

  test("Nairobi: üç ekranın kapısı açık, eylem kapısı serbest; seçili biçim KES", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const { tipKapisi } = await import("../src/components/panel/tip-kapisi");
    const ekran = await import("../src/server/ekran-tipi");
    const { seciliPara } = await import("../src/server/para");
    for (const yol of ["/panel", "/panel/satislar", "/panel/gelir-gider"]) {
      assert.equal(await tipKapisi(yol, { admin: true }), null, `${yol}: sayfa kapısı açık`);
      assert.equal(await ekran.ekranKapaliHatasi(yol), null, `${yol}: eylem kapısı para birimince reddetmez (ret eylemin kendisinde)`);
    }
    assert.equal((await seciliPara()).birim, "KES");
  });

  test("Genel bakış (Nairobi): POS cirosu şilinle, ₺ yok; Türkiye'ye özgü kartlar yok, kendi net satış ve kâr kartı var", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("genel");
    const yazi = metin(html);
    assert.match(yazi, /Kenya şubesinde kâr kayıtlı giderlerle hesaplanır/);
    assert.match(yazi, /POS cirosu \(KDV dahil\)/);
    assert.match(yazi, /Günlük ortalama ciro/);
    assert.match(yazi, /Net satış \(KDV hariç\)/);
    assert.match(yazi, /Kâr \/ zarar \(kayıtlı giderlerle\)/);
    assert.match(yazi, KES_IZ, "ayın POS cirosu şilinle");
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    // Türk KDV'si, bordro, Türk lirası reçeteler ve işletme geneli kayıtlarla kurulan kartlar. Türkiye'nin "Brüt kâr" kartı
    // (reçeteyle) yok; mağazanın alış fiyatıyla brüt marjı (PN12) kendi adıyla ayrı karttır (sayıları
    // tests/yabanci-brut-marj-db.test.ts sınar)
    assert.doesNotMatch(yazi, /Brüt kâr(?! \(alış fiyatıyla\))/, "Türkiye'nin brüt kâr kartı çizilmez");
    assert.match(yazi, /Brüt kâr \(alış fiyatıyla\)/, "mağazanın brüt marj kartı");
    for (const kart of ["Net kâr / zarar", "Ay sonu tahmini kâr/zarar", "Maliyet hedefi", "Yaklaşan ödemeler", "Para nereye gitti", "Reçeteye göre mi, faturaya göre mi?", "En büyük aylık gider kalemleri"]) {
      assert.ok(!yazi.includes(kart), `${kart} çizilmez`);
    }
    // Ödemeler, Vergi, Nakit planı ve "para" sınıfındaki ekranlara bağlantı yok (Kasa ve Satışlar hazır)
    for (const href of ["/panel/hatirlaticilar", "/panel/vergi", "/panel/faturalar", "/panel/zayi", "/panel/giderler", "/panel/personel", "/panel/urunler"]) {
      assert.ok(!html.includes(`href="${href}`), `${href} bağlantısı yok`);
    }
  });

  test("yüklenirken: Satışlar'ın ve Yardım'ın başlığı seçili şubenin ve okuyanın dilinde; kafede bugünkü başlık", async () => {
    const yardim = (await import("../src/app/panel/yardim/page")).default as unknown as Sayfa;
    /** Dış iskelet, başlık okununca görünen yazı (içteki Suspense'in yerine `fallback`'i) ve yazının dili */
    const yuklenirken = async (s: Sayfa) => {
      const dis = s({ searchParams: Promise.resolve({ ay: o.ay }) }) as ReactElement<{ fallback: ReactNode; children: ReactNode }>;
      const iskelet = (n: unknown): unknown => {
        if (Array.isArray(n)) return n.map(iskelet);
        if (!isValidElement<Record<string, unknown>>(n)) return n;
        if (n.type === Suspense) return iskelet(n.props.fallback);
        return { ...n, props: Object.fromEntries(Object.entries(n.props).map(([k, v]) => [k, iskelet(v)])) };
      };
      const ic = await ciz(iskelet(await coz(dis.props.children)));
      return { dis: metin(await ciz(dis.props.fallback)).trim(), ic: metin(ic).replace(/\s+/g, " ").trim(), lang: /<div lang="(\w+)"/.exec(ic)?.[1] ?? null };
    };
    const dilSec = (locale: "tr" | "en" | null) => o.db.update(s.users).set({ locale }).where(eq(s.users.id, o.users.admin));
    try {
      for (const [dil, sube, satis, yardimi] of [
        ["en", KENYA.id, /Sales list Lines come from AsilPOS/, /^Help What to do when, common questions and the screens in the menu\. Staff help$/],
        [null, KENYA.id, /Sales list Lines come from AsilPOS/, /^Help What to do when/],
        ["tr", KENYA.id, /Satışlar Satırlar AsilPOS'tan gelir/, /^Yardım Ne zaman ne yapılır.* Personelin Yardım'ı$/],
        ["en", "tuzla", /Satışlar Eski kasa dönemi: ürün listesi salt okunur/, /^Yardım Ne zaman ne yapılır.* Personelin Yardım'ı$/],
        [null, "tuzla", /Satışlar Eski kasa dönemi: ürün listesi salt okunur/, /^Yardım Ne zaman ne yapılır/],
      ] as const) {
        await dilSec(dil);
        await girisYap(o, o.users.admin, sube);
        const [s1, y1] = [await yuklenirken(sayfalar.satislar), await yuklenirken(yardim)];
        const ad = `${dil} ${sube}`;
        assert.deepEqual([s1.dis, y1.dis], ["", ""], `${ad}: dış iskelet yazısız`);
        assert.match(s1.ic, satis, ad);
        assert.match(y1.ic, yardimi, ad);
        const ingilizce = sube === KENYA.id && dil !== "tr";
        const ekranin = sube === KENYA.id && dil !== "tr" ? "en" : "tr";
        // Yardım'ın dil kökü `lang`'ı yalnız sayfanınkinden (<html lang>) farklıysa yazar
        assert.deepEqual([s1.lang, y1.lang], [sube === KENYA.id ? ekranin : null, ekranin === (dil ?? "tr") ? null : ekranin], ad);
        if (ingilizce) assert.doesNotMatch(`${s1.ic} ${y1.ic}`, /[çğıöşüÇĞİÖŞÜ]/, ad);
      }
    } finally {
      await dilSec(null);
    }
  });

  test("Satışlar (Nairobi, mağaza): satırlar AsilPOS'tan; geçiş günü boşken boş durum, elle satır girişi ve uymayan cümleler yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("satislar", { ay: o.ay });
    const yazi = metin(html);
    assert.match(yazi, /Lines come from AsilPOS/);
    assert.match(yazi, /Fills in once the till is set up and the switch-over day is entered/);
    // Ayarlar bu para biriminde kapalı: günü giremeyen yönetici düğme değil kimden isteyeceğini görür, asıl yönetici konsolun yolunu
    assert.match(yazi, /Ask the primary admin\./);
    assert.doesNotMatch(html, /href="\/panel\/ayarlar/);
    const oncekiAsil = process.env.LADMIN_ANA_ADMIN;
    process.env.LADMIN_ANA_ADMIN = (await o.db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, o.users.admin)))[0].email;
    try {
      const asil = await sayfa("satislar", { ay: o.ay });
      assert.match(asil, /href="[^"]*\/yonetim\/sube\/[^"]*"[^>]*>Enter the switch-over day</);
      assert.match(metin(asil), /Enter it in the management console/);
      assert.doesNotMatch(asil, /href="\/panel\/ayarlar/);
    } finally {
      if (oncekiAsil === undefined) delete process.env.LADMIN_ANA_ADMIN;
      else process.env.LADMIN_ANA_ADMIN = oncekiAsil;
    }
    // Kurulumun önceden elle yazılmış satırı kaybolmaz: bağsız bölümde, silinebilir; yenisi eklenemez
    assert.match(yazi, /Unlinked lines · 1 line/);
    assert.match(yazi, /Nairobi Espresso/);
    assert.match(yazi, /777,777\s+KES/, "satırın cirosu şilinle, mağazanın sayı biçimiyle");
    assert.match(html, /aria-label="Delete: Nairobi Espresso"/);
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    for (const kart of ["Satır ekle", "elle girilir", "Türk lirası", "Türkiye'nin ürünlerine", "Brüt kâr", "Eşleşen ürün", "Ürünle eşleştir", "Yeni ürün aç", "Net ciro", "Kart payı"]) assert.ok(!yazi.includes(kart), `${kart} çizilmez`);
  });

  test("Gelir-gider (Nairobi): salt okunur yıl tablosu şilinle; KDV hariç ciro ve kayıtlı giderlerle kâr var, personel yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("gelirGider", { yil: o.ay.slice(0, 4) });
    const yazi = metin(html);
    assert.match(yazi, /Kenya şubesinde kâr kayıtlı giderlerle hesaplanır/);
    assert.match(yazi, /Aylık ciro \(KDV dahil – POS\)/);
    assert.match(yazi, /Aylık ciro \(KDV hariç\)/);
    assert.match(yazi, /Kâr \/ zarar \(kayıtlı giderlerle\)/);
    assert.match(yazi, KES_IZ, "ayın cirosu ve gideri şilinle");
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    // ⌘K "Kâr / zarar" çapası bu şubede kâr satırı olan tabloya iner (ölü çapa yok)
    assert.match(html, /id="kar-zarar"/);
    for (const satir of ["Personel giderleri", "Komisyon giderleri", "Mal alışları", "ay sonu tahmini", "Şubelere göre"]) {
      assert.ok(!yazi.includes(satir), `${satir} çizilmez`);
    }
  });

  test("Tuzla: aynı sayfalar Türkiye görünümünü çizer (kartlar yerinde, ₺ ile)", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const genel = metin(await sayfa("genel"));
    assert.match(genel, /Brüt kâr/);
    assert.match(genel, /₺/);
    assert.doesNotMatch(genel, /KDV hariç rakamlar henüz hesaplanmıyor|kayıtlı giderlerle/);
    assert.doesNotMatch(genel, /\bKES\b/);
    const gg = metin(await sayfa("gelirGider", { yil: o.ay.slice(0, 4) }));
    assert.match(gg, /Kâr \/ zarar/);
    assert.match(gg, /Aylık ciro \(KDV hariç\)/);
    assert.doesNotMatch(gg, /KDV hariç rakamlar henüz hesaplanmıyor|kayıtlı giderlerle|\bKES\b/);
  });

  test("Satışlar'ın eylemleri (Mombasa): Türkiye ürününe bağlama, ürün açma ve ad hafızası reddedilir; ay bilgisi ve satır şilinle", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const sales = await import("../src/server/actions/sales");
    const ay = o.ay;
    const [cat] = await o.db.select({ id: s.categories.id }).from(s.categories).limit(1);
    const [urun] = await o.db.select({ id: s.products.id }).from(s.products).limit(1);
    const urunSayisi = async () => (await o.db.select({ id: s.products.id }).from(s.products)).length;
    const hafiza = async () => (await o.db.select().from(s.posMappings)).length;

    // Ad hafızasında Türkiye ürününe bağlı bir ad: Mombasa'nın aynı adlı satırına uygulanmaz
    await o.db.insert(s.posMappings).values({ posName: "MOMBASA LATTE", productId: urun.id });
    const once = { urun: await urunSayisi(), hafiza: await hafiza() };

    // Ay bilgisi: kuruşsuz para biriminde küsurat reddedilir; tam şilin şubenin kendi ay satırına
    const bilgi = { month: ay, openDays: 20, posRevenue: 52_600.5, discounts: null, offRevenue: null, note: null, branchId: MOMBASA.id };
    assert.deepEqual(await sales.saveMonthInfo(bilgi), { ok: false, error: KESIRSIZ_TUTAR });
    const yazildi = await sales.saveMonthInfo({ ...bilgi, posRevenue: 52_600 });
    assert.equal(yazildi.ok, true, JSON.stringify(yazildi));
    const [satir] = await o.db.select().from(s.months).where(and(eq(s.months.month, ay), eq(s.months.branchId, MOMBASA.id)));
    assert.equal(satir?.posRevenue, 52_600, "Mombasa'nın ay satırı, şilin");

    // Satış satırı: küsurat reddedilir; tam şilin yazılır, hafızadaki Türkiye ürünü uygulanmaz
    const yeni = { id: null, month: ay, posName: "MOMBASA LATTE", qty: 2, revenue: 700.25, branchId: MOMBASA.id };
    assert.deepEqual(await sales.saveLine(yeni), { ok: false, error: KESIRSIZ_TUTAR });
    const r = await sales.saveLine({ ...yeni, revenue: 700 });
    assert.equal(r.ok, true, JSON.stringify(r));
    const [line] = await o.db.select().from(s.salesLines).where(and(eq(s.salesLines.branchId, MOMBASA.id), eq(s.salesLines.posName, "MOMBASA LATTE")));
    assert.ok(line, "satır yazıldı");
    assert.equal(line.revenue, 700);
    assert.equal(line.productId, null, "ad hafızası Türkiye ürününe bağlamadı");

    // Türkiye ürününe bağlama, HİZMET, eski ürün, öneri ve yeni ürün (lira fiyatlı) reddedilir; hiçbir şey yazılmaz
    const ret = (x: { ok: boolean; error?: string }, ne: string) => {
      assert.equal(x.ok, false, `${ne}: reddedilmedi`);
      assert.match(x.error ?? "", P7_RET, ne);
    };
    ret(await sales.setLineMatch(line.id, urun.id, false), "ürüne bağlama");
    ret(await sales.setLineMatch(line.id, null, true), "HİZMET");
    ret(await sales.setLegacyMatch({ month: ay, posName: "MOMBASA LATTE", lineId: line.id }), "eski ürün");
    ret(await sales.applyLineMatches(ay, [{ lineId: line.id, productId: urun.id }]), "öneri");
    ret(await sales.createProductForSalesLine({ month: ay, posName: "MOMBASA LATTE", lineId: line.id, name: "Mombasa Latte", size: "Tek", categoryId: cat.id, price: 250 }), "yeni ürün (satırla)");
    ret(await sales.createProductForSalesLine({ month: ay, posName: "MOMBASA CHAI", lineId: null, name: "Mombasa Chai", size: "Tek", categoryId: cat.id, price: 250 }), "yeni ürün (Mombasa seçiliyken, satırsız)");
    assert.equal((await o.db.select().from(s.salesLines).where(eq(s.salesLines.id, line.id)))[0].productId, null);
    assert.deepEqual({ urun: await urunSayisi(), hafiza: await hafiza() }, once, "ürün ve ad hafızası değişmedi");

    // Mağaza olmayan yurt dışı şubesinin Satışlar'ı bugünkü gibi: elle satır girişi, notu ve ay bilgisi şilinle
    const yazi = metin(await sayfa("satislar", { ay }));
    assert.match(yazi, /Kenya şubesinde satırlar KDV dahil/);
    assert.match(yazi, /ayın KDV hariç cirosu Genel bakış'ta ve Gelir-gider'de/);
    assert.match(yazi, /MOMBASA LATTE/);
    assert.match(yazi, /\b700\s+KES/);
    assert.match(yazi, /Satır ekle/);
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");

    // Mağazaya yeni elle satır yazılmaz: satışlar kasanın gün sonlarından gelir
    const magaza = await sales.saveLine({ ...yeni, revenue: 700, branchId: KENYA.id });
    assert.equal(magaza.ok, false);
    assert.match(magaza.ok ? "" : (magaza.error ?? ""), /lines are not typed in/);

    // Tuzla'da aynı yollar bu kapılara takılmaz (kendi doğrulamaları sürer)
    await girisYap(o, o.users.admin, "tuzla");
    const tr = await sales.saveLine({ id: null, month: ay, posName: "MOMBASA LATTE", qty: 1, revenue: 120.5, branchId: "tuzla" });
    assert.doesNotMatch(tr.ok ? "" : (tr.error ?? ""), new RegExp(`${KESIRSIZ_TUTAR}|başka para birimiyle`));
  });

  test("Gelir-gider ve kâr hedefi (Mombasa): elle hücre ve hedef yazılmaz; ay cirosu şilinle; Tuzla'da bugünkü gibi", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const pnl = await import("../src/server/actions/pnl");
    const aySonu = await import("../src/server/actions/ay-sonu");
    const ay = o.ay;
    const elle = async () => (await o.db.select().from(s.pnlEntries)).length;
    const n = await elle();
    assert.deepEqual(await pnl.setPnlCell(ay, "manual:harici", 5_000), { ok: false, error: YABANCI_PNL_HUCRESI });
    assert.deepEqual(await pnl.setPnlCell(ay, "personnel:net", 5_000), { ok: false, error: YABANCI_PNL_HUCRESI });
    assert.equal(await elle(), n, "elle hücre yazılmadı");
    assert.deepEqual(await aySonu.saveProfitTarget({ scope: MOMBASA.id, amount: 100_000 }), { ok: false, error: YABANCI_KAR_HEDEFI });
    // Tuzla seçiliyken de Mombasa'ya hedef yazılmaz (kapsam formdan)
    await girisYap(o, o.users.admin, "tuzla");
    assert.deepEqual(await aySonu.saveProfitTarget({ scope: MOMBASA.id, amount: 100_000 }), { ok: false, error: YABANCI_KAR_HEDEFI });
    // Ay cirosu: Mombasa'nın kendi satırına şilinle; küsurat reddedilir
    assert.deepEqual(await pnl.setMonthField(ay, "posRevenue", 1_000.5, MOMBASA.id), { ok: false, error: KESIRSIZ_TUTAR });
    assert.equal((await pnl.setMonthField(ay, "posRevenue", 61_000, MOMBASA.id)).ok, true);
    const [satir] = await o.db.select().from(s.months).where(and(eq(s.months.month, ay), eq(s.months.branchId, MOMBASA.id)));
    assert.equal(satir?.posRevenue, 61_000);
    // Tuzla: elle hücre ve hedef bugünkü gibi (Türk lirası, kuruşlu)
    await girisYap(o, o.users.admin, "tuzla");
    assert.equal((await aySonu.saveProfitTarget({ scope: "tuzla", amount: 100_000 })).ok, true);
    assert.equal((await pnl.setMonthField(ay, "posRevenue", 1_000.5, "tuzla")).ok, true, "Türk lirası kuruşlu");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tum = await pnl.setPnlCell(ay, "manual:harici", 5_000);
    assert.equal(tum.ok, true, JSON.stringify(tum));
    assert.equal(KENYA_TUTAR, 777_777, "işaretli tutar (fikstür)");
  });
});
