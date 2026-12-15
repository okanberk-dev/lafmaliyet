// Bugün'ün para birimi (P8; docs/PARA-BICIMI.md), gerçek Postgres'te. Para altınının kurulumuna (tests/helpers/para-altin-db.ts,
// "verisiz": Nairobi kütükte) para birimi KES olan bir kafe şubesi (Mombasa) ve iki haftalık kasa raporu yazılır:
// - Mombasa seçiliyken Bugün açık (sayfa ve eylem kapısı), kartları çizilir; ödemeler kartı ve Genel bakış bağlantısı yok;
// - içgörüler ve şubelerin günü KES yazar ("KES'ten"), "₺" yazmaz; işlerin hiçbiri "₺" yazmaz (işletme geneli Türk lirası
//   satırları süzgeçte düşer), maliyet modeli kurulmaz (zam satırı yok);
// - Tuzla seçiliyken biçim bugünkünün kendisi (Türk lirası işlevleri). Tuzla, Marina ve "Tümü"nün bayt bayt çıktısı para
//   altınında (tests/para-altin-db.test.ts › bugun, bugun-subelerde-gun, genel-bakis-icgoruler).
//
// BUGUN_PARA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/bugun-para-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { addDays } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.BUGUN_PARA_TEST_DATABASE_URL;
const DB_NAME = `laffogato_bugun_para_${process.pid}`;

/** Kenya kafesi: para birimi KES, kafe (Bugün kafede hazır) */
const MOMBASA = { id: "mombasa", name: "Mombasa", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 6, country: "KE", currency: "KES", businessType: "kafe" as const, locale: "en" as const, features: [] as string[] };
const NBSP = " ";

const require = createRequire(import.meta.url);
// Stil modülleri (grafik bileşenleri): sınıf adı yerine adın kendisi
require.extensions[".css"] = (m) => {
  m.exports = new Proxy({}, { get: (_, key) => (key === "__esModule" ? false : typeof key === "string" ? key : undefined) });
};

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("Bugün'ün para birimi, veritabanında", { skip: !SERVER_URL && "BUGUN_PARA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verisiz");
    await o.db.insert(s.branches).values(MOMBASA);
    // İki hafta kasa raporu (dün dahil): geçen hafta günde 60.000, bu hafta 52.600 KES; son beş gün kasa 1.500 KES eksik
    const gunler = Array.from({ length: 14 }, (_, i) => addDays(BUGUN, i - 14));
    await o.db.insert(s.cashReports).values(
      gunler.map((date, i) => {
        const z = i < 7 ? 60_000 : 52_600;
        return { date, branchId: MOMBASA.id, zNo: String(100 + i), receipts: 40, zTotal: z, cash: 12_600, card: z - 12_600, mealCard: 0, cashDiff: i >= 9 ? -1_500 : 0, submittedByName: "Mombasa Kasa" };
      }),
    );
  });

  after(async () => {
    await o?.kapat();
  });

  test("Mombasa: Bugün açık; biçim KES; ödemeler kartı ve Genel bakış bağlantısı yok, şube kartları var", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const { tipKapisi } = await import("../src/components/panel/tip-kapisi");
    const ekran = await import("../src/server/ekran-tipi");
    const { seciliPara } = await import("../src/server/para");
    const { bugunKartlari } = await import("../src/app/panel/bugun/logic");
    assert.equal(await tipKapisi("/panel/bugun", { admin: true }), null, "sayfa kapısı açık");
    assert.equal(await ekran.paraKapaliHatasi("/panel/bugun"), null, "eylem kapısı açık");
    assert.equal((await seciliPara()).birim, "KES");
    assert.deepEqual(bugunKartlari(await ekran.seciliSubeTipi(), await ekran.seciliParaBirimi()), { kafe: true, para: true, odemeler: false, genelBakis: false });
  });

  test("Mombasa: içgörüler ve şubelerin günü KES yazar, ₺ yazmaz", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const { seciliPara } = await import("../src/server/para");
    const { areaScope } = await import("../src/server/branch-scope");
    const { loadIcgoruler } = await import("../src/server/data/icgoruler");
    const { loadBranchDay } = await import("../src/server/data/branch-day");
    const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
    const { TodayBranches } = await import("../src/app/panel/bugun/today-branches");
    const icgoru = await loadIcgoruler({ now: SIMDI });
    assert.ok(icgoru, "içgörüler okundu");
    assert.deepEqual(icgoru.branchNames, ["Mombasa"]);
    const fark = icgoru.items.find((x) => x.tur === "kasa-farki");
    assert.ok(fark, "kasa farkı içgörüsü");
    assert.match(fark.rakam, /Toplam −7\.500 KES/);
    assert.match(fark.neden, /1 KES'ten fazla eksikti/);
    const yazi = icgoru.items.map((x) => `${x.baslik} ${x.rakam} ${x.neden}`).join("\n");
    assert.doesNotMatch(yazi, /₺|\bTL\b/);
    const kart = html(createElement(IcgoruKarti, { items: icgoru.items, veri: icgoru.veri, birim: (await seciliPara()).birim, kisa: true }));
    assert.match(kart, new RegExp(`7\\.500${NBSP}KES`));
    assert.doesNotMatch(kart, /₺/);

    const gun = await loadBranchDay(SIMDI);
    assert.ok(gun, "şubelerin günü okundu");
    assert.deepEqual(
      gun.rows.map((r) => [r.id, r.revenue]),
      [["mombasa", 52_600]],
    );
    const subeler = html(createElement(TodayBranches, { data: gun, para: await seciliPara(await areaScope("karsilastirma")) }));
    assert.match(subeler, new RegExp(`52\\.600${NBSP}KES`));
    assert.match(subeler, new RegExp(`Kasa eksik 1\\.500${NBSP}KES`));
    assert.doesNotMatch(subeler, /₺|\bTL\b/);
  });

  test("Mombasa: işlerin hiçbiri ₺ yazmaz; işletme geneli satırlar düşer, maliyet modeli kurulmaz", async () => {
    await girisYap(o, o.users.admin, MOMBASA.id);
    const { getCurrentUser } = await import("../src/server/auth/dal");
    const { loadToday } = await import("../src/server/data/today");
    const { acikIsler, dayTasks } = await import("../src/app/panel/bugun/logic");
    const ekran = await import("../src/server/ekran-tipi");
    const { seciliPara } = await import("../src/server/para");
    const data = await loadToday((await getCurrentUser())!);
    assert.equal(data.facts.prices, null, "zam satırının olgusu yok (model kurulmadı)");
    const tasks = acikIsler(dayTasks(data.facts, await seciliPara()), await ekran.seciliSubeTipi(), await ekran.seciliParaBirimi());
    const keys: string[] = tasks.map((t) => t.key);
    for (const k of ["odeme", "komisyon", "fatura", "urun", "fiyat-yok", "onay", "fiyat-onay", "zam"]) assert.ok(!keys.includes(k), `${k} düşer`);
    assert.doesNotMatch(tasks.map((t) => `${t.title} ${t.badge ?? ""} ${t.detail}`).join("\n"), /₺|\bTL\b/);
  });

  test("Tuzla: biçim bugünkünün kendisi (Türk lirası işlevleri); kartların hepsi açık", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const { seciliPara } = await import("../src/server/para");
    const { ANA_PARA_BICIMI } = await import("../src/lib/para");
    const { bugunKartlari } = await import("../src/app/panel/bugun/logic");
    const ekran = await import("../src/server/ekran-tipi");
    assert.equal(await seciliPara(), ANA_PARA_BICIMI);
    assert.deepEqual(bugunKartlari(await ekran.seciliSubeTipi(), await ekran.seciliParaBirimi()), { kafe: true, para: true, odemeler: true, genelBakis: true });
  });
});
