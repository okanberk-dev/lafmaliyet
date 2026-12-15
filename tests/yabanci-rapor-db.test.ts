// Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede (P10a; docs/PARA-BICIMI.md › P10a, src/lib/yabanci-rapor.ts),
// gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts, "verili": Nairobi KES perakende, işaretli
// 777.777 KES verisiyle: ay satırı, satış satırı, kasa raporları, gider) para birimi KES olan bir kafe şubesi (Mombasa)
// eklenir:
// - sayfalar: Nairobi seçiliyken üç ekranın kapısı açık, sunucu çizimi tutarı şilinle yazar ("777.777 KES"), "₺" ya da
//   " TL" yazmaz; Türkiye'ye özgü kartlar (net satış, brüt ve net kâr, ay sonu tahmini, maliyet hedefi, ödemeler, nakit
//   planı, eşleştirme, KDV hariç ciro, kâr / zarar satırı) çizilmez, yerine KDV hariç notu gelir. Tuzla seçiliyken aynı
//   sayfalar Türkiye görünümünü çizer (kartlar yerinde; Tuzla, Marina ve "Tümü"nün verisi bayt bayt para altınında);
// - Satışlar'ın yazan eylemleri: Türkiye ürününe bağlayan, ürün açan (lira fiyatlı) ve ad hafızasına yazan yollar KES
//   şubesinde reddedilir (P7; ekran "hazir" olunca para kapısı reddetmez, ret eylemin kendisinde); ay bilgisi ve satış
//   satırı şubenin kendi satırına şilinle yazılır, küsurat reddedilir;
// - Gelir-gider'in elle hücresi (işletme geneli Türk lirası) ve kâr hedefi (ay sonu tahmini P11) KES şubesinde yazılmaz;
//   Tuzla'da bugünkü gibi.
//
// YABANCI_RAPOR_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yabanci-rapor-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static";

import { ALL_BRANCHES } from "../src/lib/branches";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import { YABANCI_KAR_HEDEFI, YABANCI_PNL_HUCRESI } from "../src/lib/yabanci-rapor";
import * as s from "../src/server/db/schema";

import { girisYap, KENYA, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.YABANCI_RAPOR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yabanci_rapor_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };
/** Nairobi'nin işaretli tutarı şilinle */
const KES_IZ = /777\.777\s+KES/;
/** Ad eşlemesinin ret metni (src/lib/ad-esleme.ts yabanciSatirMetni) */
const P7_RET = /başka para birimiyle \(KES\) çalışıyor; satışları paneldeki ürünlere bağlanmaz/;

const require = createRequire(import.meta.url);
// Stil modülleri (grafik bileşenleri): sınıf adı yerine adın kendisi
require.extensions[".css"] = (m) => {
  m.exports = new Proxy({}, { get: (_, key) => (key === "__esModule" ? false : typeof key === "string" ? key : undefined) });
};

/**
 * Sunucu ağacının async bileşenlerini (sayfanın içeriği, kapı, içgörü bölümü) çağırıp çözer; istemci ve eşzamanlı
 * bileşenler çizime kalır. Prop'taki öğeler de (başlığın düğmeleri, kapının başlığı) çözülür
 */
async function coz(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(coz));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<Record<string, unknown>>;
  const t = el.type as unknown;
  if (typeof t === "function" && t.constructor.name === "AsyncFunction") return coz(await (t as (p: unknown) => Promise<unknown>)(el.props));
  const props: Record<string, unknown> = {};
  let degisti = false;
  for (const [k, v] of Object.entries(el.props ?? {})) {
    if (isValidElement(v) || Array.isArray(v)) {
      props[k] = await coz(v);
      degisti = true;
    }
  }
  return degisti ? cloneElement(el, props) : el;
}

/** Ağacı söz çözülene dek bekleyerek çizer (React'in akışlı ön çizimi: useParaBicimi'nin sözü, Suspense) */
async function ciz(node: unknown): Promise<string> {
  const { prelude } = await prerenderToNodeStream((await coz(node)) as ReactNode);
  const parcalar: Buffer[] = [];
  for await (const p of prelude) parcalar.push(Buffer.from(p as Uint8Array));
  return Buffer.concat(parcalar).toString("utf8").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** Boş öğeler (kapanış etiketi yok) */
const BOS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * Ekran okuyucunun okuduğu metin: etiketler, betik ve stil gövdeleri, yorumlar ve `aria-hidden` altı atılır (kayan sayacın
 * hane şeritleri değil son değeri: "777.777 KES"); etiket sınırı boşluk olur. Düzenli ifadeyle süzmez, baştan sona tarar
 * (yalnız React'in sunucu çıktısını okur; süzgeç değildir)
 */
function metin(html: string): string {
  const kucuk = html.toLowerCase();
  let out = "";
  let gizli = 0;
  let i = 0;
  while (i < html.length) {
    if (html[i] !== "<") {
      const j = html.indexOf("<", i);
      const son = j < 0 ? html.length : j;
      if (!gizli) out += html.slice(i, son);
      i = son;
      continue;
    }
    if (html.startsWith("<!--", i)) {
      const j = html.indexOf("-->", i + 4);
      i = j < 0 ? html.length : j + 3;
      continue;
    }
    const kapanis = html.indexOf(">", i);
    if (kapanis < 0) break;
    const ic = html.slice(i + 1, kapanis);
    i = kapanis + 1;
    out += " ";
    const kapatan = ic.startsWith("/");
    const govde = kapatan ? ic.slice(1) : ic;
    let k = 0;
    while (k < govde.length && /[\w-]/.test(govde[k])) k++;
    const ad = govde.slice(0, k).toLowerCase();
    if (!ad) continue;
    if (kapatan) {
      if (gizli) gizli--;
      continue;
    }
    if (ad === "script" || ad === "style") {
      // Gövde atlanır: kapanış etiketine dek (büyük küçük harf fark etmez)
      const j = kucuk.indexOf(`</${ad}`, i);
      const jk = j < 0 ? -1 : html.indexOf(">", j);
      i = jk < 0 ? html.length : jk + 1;
      continue;
    }
    const nitelik = govde.slice(k);
    if (nitelik.endsWith("/") || BOS.has(ad)) continue;
    if (gizli) gizli++;
    else if (/\baria-hidden(="true")?(\s|\/?$)/.test(nitelik)) gizli = 1;
  }
  return out;
}

describe("Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede (P10a), veritabanında", { skip: !SERVER_URL && "YABANCI_RAPOR_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  const sayfalar: Record<"genel" | "satislar" | "gelirGider", Sayfa> = {} as never;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    await o.db.insert(s.branches).values(MOMBASA);
    // İstemci bileşenlerinin kancaları (yönlendirici, adres) ve Next'in istek dışı işlevleri: sayfalar bunlardan sonra yüklenir
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    const nav = require("next/navigation") as Record<string, unknown>;
    stub("next/navigation", {
      ...nav,
      useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} }),
      usePathname: () => "/panel",
      useSearchParams: () => new URLSearchParams(""),
      useParams: () => ({}),
      useSelectedLayoutSegment: () => null,
      useSelectedLayoutSegments: () => [],
    });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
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

  test("Genel bakış (Nairobi): POS cirosu şilinle, ₺ yok; Türkiye'ye özgü kartlar yok, KDV hariç notu var", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("genel");
    const yazi = metin(html);
    assert.match(yazi, /Kenya şubesinde KDV hariç rakamlar henüz hesaplanmıyor/);
    assert.match(yazi, /POS cirosu \(KDV dahil\)/);
    assert.match(yazi, /Günlük ortalama ciro/);
    assert.match(yazi, KES_IZ, "ayın POS cirosu şilinle");
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    // Türk KDV'si, bordro, Türk lirası reçeteler ve işletme geneli kayıtlarla kurulan kartlar
    for (const kart of ["Brüt kâr", "Net kâr / zarar", "Ay sonu tahmini kâr/zarar", "Maliyet hedefi", "Yaklaşan ödemeler", "Para nereye gitti", "Reçeteye göre mi, faturaya göre mi?", "En büyük aylık gider kalemleri"]) {
      assert.ok(!yazi.includes(kart), `${kart} çizilmez`);
    }
    // Ödemeler, Vergi, Nakit planı ve "para" sınıfındaki ekranlara bağlantı yok (Kasa ve Satışlar hazır)
    for (const href of ["/panel/hatirlaticilar", "/panel/vergi", "/panel/faturalar", "/panel/zayi", "/panel/giderler", "/panel/personel", "/panel/urunler"]) {
      assert.ok(!html.includes(`href="${href}`), `${href} bağlantısı yok`);
    }
  });

  test("Satışlar (Nairobi): satır ve ay cirosu şilinle; eşleştirme, maliyet ve yeni ürün yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("satislar", { ay: o.ay });
    const yazi = metin(html);
    assert.match(yazi, /Kenya şubesinde KDV hariç rakamlar henüz hesaplanmıyor/);
    assert.match(yazi, /Satış satırları/);
    assert.match(yazi, /Nairobi Espresso/);
    assert.match(yazi, KES_IZ, "satırın cirosu şilinle");
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    // "POS komisyonu" notun gerekçesinde geçer (neden çizilmediği); kartın kendisi ("Net ciro") yok
    for (const kart of ["Brüt kâr", "Eşleşen ürün", "Ürünle eşleştir", "Yeni ürün aç", "Net ciro", "Kart payı"]) assert.ok(!yazi.includes(kart), `${kart} çizilmez`);
  });

  test("Gelir-gider (Nairobi): salt okunur yıl tablosu şilinle; KDV hariç ciro, personel ve kâr / zarar satırı yok", async () => {
    await girisYap(o, o.users.admin, KENYA.id);
    const html = await sayfa("gelirGider", { yil: o.ay.slice(0, 4) });
    const yazi = metin(html);
    assert.match(yazi, /Kenya şubesinde KDV hariç rakamlar henüz hesaplanmıyor/);
    assert.match(yazi, /Aylık ciro \(KDV dahil – POS\)/);
    assert.match(yazi, KES_IZ, "ayın cirosu ve gideri şilinle");
    assert.doesNotMatch(yazi, /₺|\bTL\b/, "Türk lirası işareti yok");
    // ⌘K "Kâr / zarar" çapası bu şubede notun üstüne iner (ölü çapa yok)
    assert.match(html, /id="kar-zarar"/);
    for (const satir of ["Kâr / zarar", "Aylık ciro (KDV hariç)", "Personel giderleri", "Komisyon giderleri", "Mal alışları", "ay sonu tahmini", "Şubelere göre"]) {
      assert.ok(!yazi.includes(satir), `${satir} çizilmez`);
    }
  });

  test("Tuzla: aynı sayfalar Türkiye görünümünü çizer (kartlar yerinde, ₺ ile)", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const genel = metin(await sayfa("genel"));
    assert.match(genel, /Brüt kâr/);
    assert.match(genel, /₺/);
    assert.doesNotMatch(genel, /KDV hariç rakamlar henüz hesaplanmıyor/);
    assert.doesNotMatch(genel, /\bKES\b/);
    const gg = metin(await sayfa("gelirGider", { yil: o.ay.slice(0, 4) }));
    assert.match(gg, /Kâr \/ zarar/);
    assert.match(gg, /Aylık ciro \(KDV hariç\)/);
    assert.doesNotMatch(gg, /KDV hariç rakamlar henüz hesaplanmıyor|\bKES\b/);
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
