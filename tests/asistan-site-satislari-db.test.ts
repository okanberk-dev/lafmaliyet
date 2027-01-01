// "Site satışlarını yenile" kartı (docs/ASISTAN-ISLEMLER.md § 2.9): Gelir-gider'deki "Siteden yenile"nin eylemi, 1–3 ay. Kart her
// zaman sorar, kapanmış ayda iki kez; neyin yeniden okunacağını ve neyi değiştirebileceğini söyler; okunamayan ayın eski kaydı
// kalır ve ileti bunu söyler; kartla geri alınmaz. Site sahtedir (laffogato.net'e gidilmez); saat 18 Aralık 2026'da durur.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-site-satislari-db.test.ts

import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { like } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import { monthRange, SITE_SALES_VERSION } from "../src/lib/site-sales/schema";
import * as s from "../src/server/db/schema";
import { kartTezgahi } from "./helpers/kart-db";

const URL_ = process.env.ASISTAN_TEST_DATABASE_URL;
const NOW = "2026-12-18T12:00:00+03:00";

/** Sitenin sahte satış ucu: ay başına ciro ya da hata kodu */
const site = { netMinor: 120_000, dusen: {} as Record<string, number>, sorulan: [] as string[] };
function yanit(ay: string) {
  const sifir = { grossMinor: 0, discountMinor: 0, deliveryMinor: 0, refundedMinor: 0, netMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 };
  return {
    version: SITE_SALES_VERSION,
    now: new Date().toISOString(),
    ...monthRange(ay),
    closed: false,
    cafe: { orders: 4, ...sifir, grossMinor: site.netMinor, netMinor: site.netMinor, lines: [] },
    shop: { orders: 0, ...sifir },
    karaoke: { bookings: 0, collectedMinor: 0, refundedMinor: 0, netMinor: 0, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
    counter: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
}

describe("site satışlarını yenileme kartı: veritabanında", { skip: !URL_ && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  const kayitlar = async () => (await x.t.db.select({ key: s.integrationState.key, value: s.integrationState.value }).from(s.integrationState).where(like(s.integrationState.key, "site\\_sales:%")).orderBy(s.integrationState.key)).map((r) => ({ key: r.key, ...(r.value as { pulledAt: string; cafe: { netMinor: number } }) }));
  const ozet = async () => (await kayitlar()).map((r) => [r.key.slice(-7), r.cafe.netMinor, r.pulledAt]);
  const x = kartTezgahi({ ad: "asistan_site", url: URL_, now: NOW, bosalt: "reminders", tablolar: async () => ({ kayit: await kayitlar() }) });
  const { ac, onayla, acilmaz, satirlari } = x;
  const arac = "site_satislarini_yenile" as const;
  const AR = "2026-12", KA = "2026-11", EK = "2026-10";
  const kapat = (ay: string) => x.t.db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { [ay]: { at: NOW, by: "Ali" } } } });

  beforeEach(() => {
    Object.assign(process.env, { LAFFOGATO_URL: "http://site.test", KARAOKE_SYNC_SECRET: "site-satis-karti-test-anahtari-gercek-degil-0123" });
    Object.assign(site, { netMinor: 120_000, dusen: {}, sorulan: [] });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      assert.equal(`${url.origin}${url.pathname}`, "http://site.test/api/panel/sales");
      const ay = url.searchParams.get("month")!;
      site.sorulan.push(ay);
      return site.dusen[ay] ? Response.json({ error: "x" }, { status: site.dusen[ay] }) : Response.json(yanit(ay));
    }) as typeof fetch;
  });

  test("kart ayları ve son okunuşu gösterir, siteye sormaz; bir onay yeniden okur, yazılan tutar; geri alınmaz", async () => {
    await onayla(await ac(arac, { aylar: [AR] }));
    site.sorulan.length = 0;
    x.saat(60 * 60_000);
    site.netMinor = 90_000;
    const once = await ozet();
    const k = await ac(arac, { aylar: [KA, AR, AR] }, { kapsam: ALL_BRANCHES, soz: "Kasım ve Aralık site satışlarını yenile" });
    assert.equal(k.title, "Site satışları yeniden okunacak: Aralık 2026, Kasım 2026");
    assert.deepEqual(satirlari(k), ["Aralık 2026: son okuma 18.12.2026 12:00 → siteden yeniden okunacak", "Kasım 2026: hiç okunmadı → siteden yeniden okunacak"]);
    assert.deepEqual([k.sinif, k.undoable, k.branch, k.effects], ["birKez", false, "İşletme geneli", ["gelirGider", "stok"]], "açık söz de en az bir kez sorulur");
    assert.match(k.warnings.join(" "), /yerine yazılır[^]*gelir[^]*kâr[^]*tahmini stok[^]*Kasa cirosu[^]*değişmez/);
    assert.deepEqual([site.sorulan, await ozet()], [[], once], "kart siteye sormaz ve yazmaz");

    const out = await onayla(k);
    assert.deepEqual([out.status, out.message, out.undoUntil], ["done", "Siteden yeniden okundu: Aralık 2026, Kasım 2026.", null]);
    assert.deepEqual((await ozet()).map(([ay, net]) => [ay, net]), [[KA, 90_000], [AR, 90_000]]);
    assert.deepEqual([...new Set(site.sorulan)].sort(), [KA, AR], "yalnız istenen aylar");
    assert.ok((await x.gecmis()).some((g) => g.action === "laffogato.net online satışları çekildi" && /asistan/i.test(JSON.stringify(g))), JSON.stringify(await x.gecmis()));
    const sonra = await ozet();
    assert.notEqual((await x.geriAl(k)).status, "undone");
    await onayla(k);
    assert.deepEqual(await ozet(), sonra, "ikinci onay yeniden okumaz");
  });

  test("kapanmış ay iki kez sorulur ve kart söyler; kart açıkken kapanan aya tek onayla yazılmaz", async () => {
    const acik = await ac(arac, { aylar: [KA] });
    assert.equal(acik.sinif, "birKez");
    await kapat(KA);
    const gec = await onayla(acik);
    assert.equal(gec.status, "failed");
    assert.match(gec.message, /Kasım 2026/);
    assert.deepEqual(site.sorulan, []);

    const k = await ac(arac, { aylar: [AR, KA] });
    assert.equal(k.sinif, "ikiKez");
    assert.match(k.warnings.join(" "), /Kasım 2026 kapanmış/);
    const { confirmOp } = await import("../src/server/assistant-ops/confirm");
    const ilk = await confirmOp(x.t.me as never, k.id, undefined, [], "tr", { niyet: "onay", kanal: "ekran" });
    assert.ok(ilk.ikinci, JSON.stringify(ilk));
    assert.deepEqual(site.sorulan, [], "birinci onay siteye sormaz");
    assert.equal((await onayla(k)).status, "done");
  });

  test("bir ay okunamazsa öteki yazılır, ileti hangisinin kaldığını söyler; hiçbiri okunamazsa yapılmadı", async () => {
    await onayla(await ac(arac, { aylar: [AR, KA] }));
    const once = await ozet();
    x.saat(60 * 60_000);
    Object.assign(site, { netMinor: 70_000, dusen: { [KA]: 503 } });
    const k = await ac(arac, { aylar: [AR, KA] });
    const out = await onayla(k);
    assert.equal(out.status, "done");
    assert.equal(out.verify, undefined, "okunamayan ay doğrulamayı düşürmez: ileti söyler");
    assert.match(out.message, /^Siteden yeniden okundu: Aralık 2026\. Okunamadı, önceki kaydı duruyor: Kasım 2026: /);
    assert.deepEqual((await ozet()).map(([ay, net]) => [ay, net]), [[KA, 120_000], [AR, 70_000]]);
    assert.deepEqual((await ozet())[0], once[0]);

    Object.assign(site, { dusen: { [AR]: 503, [KA]: 503 } });
    const kalan = await ozet();
    const dusen = await onayla(await ac(arac, { aylar: [AR, KA] }));
    assert.equal(dusen.status, "failed");
    assert.match(dusen.message, /Aralık 2026: .*Kasım 2026: /);
    assert.deepEqual(await ozet(), kalan);
  });

  test("kart açıkken ay başka yerden yenilendiyse yeniden okunmaz", async () => {
    const k = await ac(arac, { aylar: [AR] });
    await onayla(await ac(arac, { aylar: [AR] }));
    site.sorulan.length = 0;
    const out = await onayla(k);
    assert.equal(out.status, "failed");
    assert.match(out.message, /bu arada yenilendi/);
    assert.deepEqual(site.sorulan, []);
  });

  test("düğmenin sınırları: ileri ay, siparişlerden önceki ay, üçten çok ay ve kurulmamış bağlantıda kart açılmaz", async () => {
    assert.match((await acilmaz(arac, { aylar: ["2027-01"] })).message, /İleri bir ay/);
    assert.match((await acilmaz(arac, { aylar: ["2025-12"] })).message, /Ocak 2026/);
    await acilmaz(arac, { aylar: [] });
    await acilmaz(arac, { aylar: [AR, KA, EK, "2026-09"] });
    await acilmaz(arac, { aylar: ["Aralık"] });
    delete process.env.KARAOKE_SYNC_SECRET;
    assert.match((await acilmaz(arac, { aylar: [AR] })).message, /bağlantısı kurulmamış/);
    assert.deepEqual(site.sorulan, []);
  });

  test("yetki: müdür ve personel kart açamaz; işletme geneli olmayan yönetici onaylayamaz", async () => {
    for (const kim of [x.mert, x.ayse]) await assert.rejects(ac(arac, { aylar: [AR] }, { kim }), () => true, kim.role);
    const k = await ac(arac, { aylar: [AR] });
    for (const kim of [x.mert, x.ayse, { ...x.ali, subeKapsami: ["marina"], anaIsletme: false }]) {
      x.t.me = kim;
      assert.notEqual((await onayla(k)).status, "done", kim.role);
    }
    assert.deepEqual([site.sorulan, await ozet()], [[], []]);
  });

  test("planda yalnız son adım; aynı ay iki adımda yenilenmez", async () => {
    const { planSteps } = await import("../src/server/assistant-ops/plan");
    const yenile = (aylar: string[]) => ({ islem: arac, girdi: JSON.stringify({ aylar }) });
    const hatirlat = { islem: "hatirlatici_ekle", girdi: JSON.stringify({ baslik: "Çay al", tur: "diger", ilkTarih: "2026-12-21", tekrar: "none", sube: "Tuzla" }) };
    await assert.rejects(planSteps(x.t.me as never, { adimlar: [yenile([AR]), hatirlat] }, { scope: "tuzla" }), /Plan kartı açılmadı/);
    const k = await planSteps(x.t.me as never, { adimlar: [hatirlat, yenile([AR])] }, { scope: "tuzla" });
    assert.equal(k.sinif, "birKez");
    await kapat(KA);
    assert.equal((await planSteps(x.t.me as never, { adimlar: [hatirlat, yenile([KA])] }, { scope: "tuzla" })).sinif, "ikiKez");
    assert.equal(k.steps!.at(-1)!.undoable, false);
  });

  test("İngilizce kart", async () => {
    const k = await ac(arac, { aylar: [AR] }, { dil: "en" });
    assert.equal(k.title, "Website sales will be read again: December 2026");
    assert.deepEqual(satirlari(k), ["December 2026: never read → will be read again from the site"]);
    assert.equal((await onayla(k, { dil: "en" })).message, "Read again from the site: December 2026.");
  });
});
