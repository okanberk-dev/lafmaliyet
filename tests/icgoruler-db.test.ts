// İçgörülerin yükleyicisi (AI1-a; src/server/data/icgoruler.ts) gerçek Postgres'te: şube seçimine uyar (Marina seçiliyken
// yalnız Marina, Tuzla seçiliyken Marina'nın içgörüsü yok, "Tümü"de şube adıyla), kasa satırlarından içgörü çıkar (art arda
// eksik kasa), veri yokken `veri: false`, online kanal seçiliyken null; yalnız okur (iş tablolarına yazmaz). Yeni dört türün
// (harcama artışı, nakit, sık tükenen, karaokenin boş saatleri) rakamları götürdükleri ekranın okuyucusundan yeniden okunur;
// Bugün'ün çağrısı onlar için hiç sorgu yapmaz. Saf kurallar tests/icgoruler.test.ts ve tests/icgoruler-yeni-turler.test.ts.
//
// ICGORULER_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: ICGORULER_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/icgoruler-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { count, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Icgoru } from "../src/lib/calc/icgoruler";
import { businessDate } from "../src/lib/cash-report";
import { paraBicimi } from "../src/lib/format";
import { aramaSozcukleri, dayKey, eskiAralikGunleri } from "../src/lib/islem-gecmisi";
import { computeOccupancy, dayStart, emptiestBlock, KARAOKE_ROOMS, periodBounds, resolvePeriod, weekdayIndex } from "../src/lib/karaoke/occupancy";
import { percentText } from "../src/lib/karaoke/occupancy-text";
import { addDays, dayLocativeTR } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ICGORULER_TEST_DATABASE_URL;
const DB_NAME = `lm_icgoruler_${process.pid}`;

describe("içgörülerin yükleyicisi: veritabanında", { skip: !SERVER_URL && "ICGORULER_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let load: typeof import("../src/server/data/icgoruler").loadIcgoruler;
  let scope: typeof import("../src/server/branch-scope");
  const me = { id: 1, name: "Ali", role: "admin" as const };
  const now = new Date();
  const today = businessDate(now);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "icgoruler-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, requireCan: async () => me });
    scope = await import("../src/server/branch-scope");
    load = (await import("../src/server/data/icgoruler")).loadIcgoruler;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const run = (branch: string) => scope.withBranchScope(branch, () => load({ now }));

  test("veri yokken veri: false ve içgörü yok; online kanal seçiliyken null", async () => {
    const r = await run("marina");
    assert.deepEqual([r?.veri, r?.items.length], [false, 0]);
    assert.equal(await run("online"), null);
  });

  test("Marina'da art arda 4 gün eksik kasa: Marina'da var, Tuzla'da yok, Tümü'nde şube adıyla; yükleyici yazmaz", async () => {
    for (let i = 1; i <= 4; i++) {
      await db.insert(s.cashReports).values({ date: addDays(today, -i), branchId: "marina", zTotal: 1000, cash: 1000, receipts: 20, cashDiff: -150, submittedByName: "Ayşe" });
    }
    await db.insert(s.cashReports).values({ date: addDays(today, -1), branchId: "tuzla", zTotal: 2000, cash: 2000, receipts: 40, cashDiff: 0, submittedByName: "Mert" });
    const before = (await db.select({ n: count() }).from(s.cashReports))[0].n;
    const marina = await run("marina");
    assert.equal(marina?.veri, true);
    const kasa = marina?.items.find((x) => x.tur === "kasa-farki");
    assert.ok(kasa, `Marina'da kasa farkı içgörüsü yok: ${JSON.stringify(marina?.items.map((x) => x.tur))}`);
    assert.match(kasa.baslik, /kasa 4 gün üst üste eksik çıktı/);
    const tuzla = await run("tuzla");
    assert.equal(tuzla?.items.some((x) => x.tur === "kasa-farki"), false, "Tuzla'da Marina'nın kasası yok");
    const tumu = await run(ALL_BRANCHES);
    const t = tumu?.items.find((x) => x.tur === "kasa-farki");
    assert.match(t?.baslik ?? "", /^Marina: kasa 4 gün üst üste eksik çıktı/);
    assert.deepEqual(tumu?.branchNames.sort(), ["Marina", "Tuzla"]);
    assert.equal((await db.select({ n: count() }).from(s.cashReports))[0].n, before, "yalnız okur");
    assert.equal((await db.select({ n: count() }).from(s.activityLog).where(eq(s.activityLog.action, "İçgörü")))[0].n, 0);
  });

  // ---------------------------------------------------------------- Yeni dört tür

  describe("yeni türler", () => {
    /** Sabit an (21 Aralık 2026 öğlen): tohumun ayları buna göre */
    const NOW = new Date("2026-12-21T12:00:00+03:00");
    const BUGUN = "2026-12-21";
    const GECMIS = { Eylul: "2026-09", Ekim: "2026-10", Kasim: "2026-11", Aralik: "2026-12" };
    const nb = (v: string) => v.replace(/\u00a0/g, " ");
    const sorgular: string[] = [];
    let gunlukluIstemci: postgres.Sql;
    let gunlukluDb: DB;
    let loadModel: typeof import("../src/server/data/dataset").loadModel;
    let loadAreaCashPlan: typeof import("../src/server/data/cash-plan").loadAreaCashPlan;
    let reklam = 0;

    /** Genel bakış'ın çağrısı: seçili kapsamın modeliyle (Türk lirası görünümü) */
    const genelBakis = (branch: string, o: NonNullable<Parameters<typeof load>[0]> = {}) => scope.withBranchScope(branch, async () => load({ now: NOW, model: await loadModel(), ...o }));
    /** Yabancı para birimli şubenin çağrısı: yalnız Gelir-gider'in modeli */
    const yabanci = (branch: string) => scope.withBranchScope(branch, async () => load({ now: NOW, giderModeli: await loadModel() }));
    const bul = (r: { items: Icgoru[] } | null, tur: Icgoru["tur"]) => r?.items.filter((x) => x.tur === tur) ?? [];
    /** `is` çalışırken veritabanına giden sorgular */
    async function sorgulari<T>(is: () => Promise<T>): Promise<{ sonuc: T; giden: string[] }> {
      const g = globalThis as unknown as { __lafDb?: DB };
      const asil = g.__lafDb;
      sorgular.length = 0;
      g.__lafDb = gunlukluDb;
      try {
        return { sonuc: await is(), giden: [...sorgular] };
      } finally {
        g.__lafDb = asil;
      }
    }
    /** Bağlantının açtığı ekran: adresteki arama ve aralık "Daha eski kayıtlar"ın kendi yolundan (eylemin yaptığı gibi) geçer; satırların gün başlıkları. `subesi`: yalnız o şubenin ve şubesiz satırlar (testte kapatılan şubenin geçmişi "Tümü"de durur) */
    async function ekran(href: string, kapsam: string, subesi: string | null = null): Promise<string[]> {
      const adres = new URL(href, "https://panel.ornek.com").searchParams;
      const aralik = eskiAralikGunleri("ozel", BUGUN, adres.get("bas"), adres.get("bit"));
      assert.ok(!("hata" in aralik), href);
      const { eskiIslemSatirlari } = await import("../src/server/data/islem-gecmisi");
      const { satirlar, sonraki } = await eskiIslemSatirlari(db, kapsam, { ...aralik, tur: null, kisi: null, sozcukler: aramaSozcukleri(adres.get("ara")), imlec: null }, { ...me, subeKapsami: null, anaIsletme: true });
      assert.equal(sonraki, null);
      assert.ok(satirlar.length && satirlar.every((r) => r.action === "Tükendi"), "yalnız sayılan işaretler");
      return [...new Set(satirlar.filter((r) => !subesi || !r.branchId || r.branchId === subesi).map((r) => dayKey(r.at)))];
    }
    const EK_SORGU = /from "(staff|activity_log|karaoke_sessions)"/;

    before(async () => {
      gunlukluIstemci = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void sorgular.push(q) });
      gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
      ({ loadModel } = await import("../src/server/data/dataset"));
      ({ loadAreaCashPlan } = await import("../src/server/data/cash-plan"));
      await db.insert(s.branches).values([
        { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 8, features: ["siparis"], country: "KE", currency: "KES", businessType: "kafe", locale: "en" },
        { id: "dukkan", name: "Dükkân", kind: "fiziksel", posSource: "asilpos", active: true, sortOrder: 9, features: [], businessType: "perakende" },
      ] as never);
      const aylar = Object.values(GECMIS);
      await db.insert(s.months).values(["tuzla", "marina", "nairobi", "dukkan"].flatMap((branchId) => aylar.map((month) => ({ month, branchId, openDays: 30, posRevenue: 600_000 }))));
      const kategori = async (name: string) => (await db.insert(s.expenseCategories).values({ name, section: "genel", panelGroup: "diger", sortOrder: 90 }).returning({ id: s.expenseCategories.id }))[0].id;
      reklam = await kategori("Tanıtım Örneği");
      const selin = await kategori("Selin");
      const usta = await kategori("Usta maaşı deneme");
      const kamer = await kategori("Kamere nakit");
      // Panelin göçle açtığı kategori
      const [{ id: bakim }] = await db.select({ id: s.expenseCategories.id }).from(s.expenseCategories).where(eq(s.expenseCategories.name, "Bakım & onarım"));
      await db.insert(s.staff).values({ name: "Selin Sınar", branchId: "marina", netSalary: 41_237, active: false });
      await db.insert(s.users).values({ name: "Kamer Sınar", email: "kamer@ornek.com", passwordHash: "x", role: "manager", branchId: "tuzla", active: false });
      const harcama = (categoryId: number, branchId: string | null, tutarlar: readonly number[]) => tutarlar.map((amount, i) => ({ categoryId, branchId, amount, date: `${aylar[i]}-05` }));
      await db.insert(s.expenseEntries).values([
        ...harcama(reklam, "tuzla", [14_000, 16_000, 15_000, 24_300]),
        ...harcama(reklam, "marina", [20_000, 20_000, 20_000, 20_000]),
        ...harcama(reklam, "dukkan", [10_000, 10_000, 10_000, 15_000]),
        ...harcama(bakim, "nairobi", [14_000, 16_000, 15_000, 24_300]),
        // Kenya'da Maaşlar kapalı: ücret Aylık harcamalar'da, adı kişinin yazdığı kategoride
        ...harcama(reklam, "nairobi", [15_000, 15_000, 15_000, 97_000]),
        // İşletme geneli kayıt hiçbir şubenin artışına girmez
        ...harcama(reklam, null, [1_000, 1_000, 1_000, 77_000]),
        // Kişiyle ve ücretle ilgili kategoriler daha çok artsa da yazılmaz
        ...harcama(selin, "tuzla", [15_000, 15_000, 15_000, 95_000]),
        ...harcama(usta, "tuzla", [15_000, 15_000, 15_000, 96_000]),
        ...harcama(kamer, "tuzla", [15_000, 15_000, 15_000, 94_000]),
      ]);
      const isaret = (date: string, branchId: string | null, over: Record<string, unknown> = {}) => ({ at: new Date(`${date}T16:00:00+03:00`), userName: "Derya Deneme", action: "Tükendi", detail: "Tiramisu (M, L) · laffogato.net, uygulama ve QR menü", branchId, ...over });
      await db.insert(s.activityLog).values([
        ...["2026-12-02", "2026-12-09", "2026-12-15", "2026-12-20"].map((d) => isaret(d, "marina")),
        // Gece yarısından sonraki işaret ekranın takvim gününde (iş gününde 8 Aralık'a yazılırdı)
        isaret("2026-12-09", "marina", { at: new Date("2026-12-09T02:00:00+03:00") }),
        // Sonradan yazılan 70 kayıt: işaretler kartın son 60 kaydında yok
        ...Array.from({ length: 70 }, (_, i) => isaret("2026-12-21", "marina", { action: "Fatura eklendi", detail: `Deneme ${i}`, at: new Date(new Date("2026-12-21T09:00:00+03:00").getTime() + i * 60_000) })),
        // Sayılmayanlar: başka eylem, başka ürün, pencerenin dışı, şubesiz kayıt
        isaret("2026-12-03", "marina", { action: "Satışa açıldı" }),
        isaret("2026-12-04", "marina", { action: "Tükendi: kapalı tutuldu", detail: "Tiramisu (M, L) · satışa yalnız yönetici açar" }),
        isaret("2026-12-05", "marina", { detail: "Cheesecake · laffogato.net, uygulama ve QR menü" }),
        isaret("2026-11-10", "marina"),
        isaret("2026-12-08", null),
        isaret("2026-12-06", "tuzla"),
        isaret("2026-12-07", "tuzla"),
        ...["2026-12-02", "2026-12-09", "2026-12-15"].flatMap((d) => ["nairobi", "dukkan"].map((b) => isaret(d, b))),
      ]);
      // Karaoke (Tuzla): akşamları her gün, öğleden sonraları yalnız hafta sonu dolu
      const donem = resolvePeriod("4h", undefined, NOW.getTime());
      const oturum = (date: string, saat: number, sure: number) => {
        const an = dayStart(date) + (saat - 5) * 3_600_000;
        return { source: "panel" as const, date, startsAt: new Date(an), endsAt: new Date(an + sure * 3_600_000), customerName: "Derya Deneme", status: "confirmed" as const, paymentStatus: "none" as const };
      };
      await db.insert(s.karaokeSessions).values(
        Array.from({ length: 28 }, (_, i) => addDays(donem.from, i)).flatMap((d) => [oturum(d, 18, 6), ...(weekdayIndex(d) >= 5 ? [oturum(d, 12, 6)] : [])]),
      );
    });

    after(async () => {
      await gunlukluIstemci?.end();
    });

    test("harcama artışı: rakam Gelir-gider'in aynı hücresi; ortak kayıt ve öteki şube karışmaz; 'Tümü'nün bağlantısı şubeyi taşır", async () => {
      const tuzla = await genelBakis("tuzla");
      const [x, ...baska] = bul(tuzla, "gider-artisi");
      assert.ok(x, JSON.stringify(tuzla?.items.map((i) => i.id)));
      assert.equal(baska.length, 0);
      assert.match(x.baslik, /^“Tanıtım Örneği” harcaması önceki 3 ayın ortalamasının şimdiden %62 üstünde$/);
      assert.equal(x.href, "/panel/gelir-gider?yil=2026&ay=2026-12");
      const hucre = await scope.withBranchScope("tuzla", async () => {
        const m = await loadModel();
        return (ay: string) => m.pnlValue(m.pnlMonth(ay), `expense:${reklam}`).value!;
      });
      const { tl } = paraBicimi("TRY");
      const ort = (hucre(GECMIS.Eylul) + hucre(GECMIS.Ekim) + hucre(GECMIS.Kasim)) / 3;
      assert.equal(nb(x.rakam), nb(`${tl(hucre(GECMIS.Aralik))} · Aralık 2026 (önceki 3 ayın ortalaması ${tl(ort)}, +${tl(hucre(GECMIS.Aralik) - ort)})`));
      assert.deepEqual(bul(await genelBakis("marina"), "gider-artisi"), []);
      const tumu = bul(await genelBakis(ALL_BRANCHES), "gider-artisi");
      assert.deepEqual(tumu.map((i) => i.id).sort(), ["gider-artisi:dukkan", "gider-artisi:tuzla"]);
      const t = tumu.find((i) => i.sube?.id === "tuzla")!;
      assert.equal(t.baslik, `Tuzla: ${x.baslik}`);
      assert.equal(t.rakam, x.rakam);
      assert.equal(t.href, `${x.href}&sube=tuzla`);
    });

    test("harcama artışı: kişinin adını (başka şubenin ayrılmış personeli, kapalı panel hesabı da) ya da ücreti taşıyan kategori ve tutarı hiçbir nota girmez", async () => {
      for (const kapsam of ["tuzla", ALL_BRANCHES]) {
        const hepsi = JSON.stringify((await genelBakis(kapsam))!.items);
        assert.doesNotMatch(hepsi, /Selin|Usta|maaş|Kamer|94\.000|95\.000|96\.000|41\.237|Derya/i, kapsam);
      }
    });

    test("sık tükenen: yalnız işaretin şubesinde; gün sayısı İşlem geçmişi'nin kendi sorgusundan", async () => {
      assert.deepEqual(bul(await genelBakis("tuzla"), "tukenen"), [], "Tuzla'da iki gün");
      const [x] = bul(await genelBakis("marina"), "tukenen");
      assert.equal(nb(x.baslik), "Tiramisu son 4 haftada 4 ayrı gün Tükendi yapıldı");
      assert.equal(nb(x.rakam), "4 gün · son kez 20 Aralık");
      const gunler = await ekran(x.href, "marina");
      assert.equal(gunler.length, 4, "bağlantının açtığı ekrandaki gün başlıkları");
      assert.ok(nb(x.rakam).startsWith(`${gunler.length} gün`), x.rakam);
      const tumu = bul(await genelBakis(ALL_BRANCHES), "tukenen");
      assert.deepEqual(tumu.map((i) => [i.id, i.href]), [["tukenen:marina", x.href.replace("#", "&sube=marina#")]], "mağazanın ve yabancı şubenin işaretleri okunmaz");
    });

    test("sık tükenen: tek kafeli işletmede 'Tümü' seçiliyken yazılan şubesiz işaretler o kafenindir; bağlantı şubesiz, ekran aynı satırları gösterir", async () => {
      const otekiler = sql`${s.branches.id} in ('marina', 'dukkan', 'nairobi', 'online')`;
      await db.update(s.branches).set({ active: false }).where(otekiler);
      try {
        // Tuzla'nın iki günü ve 8 Aralık'ın şubesiz işareti
        const [y] = bul(await genelBakis(ALL_BRANCHES), "tukenen");
        assert.equal(nb(y.rakam), "3 gün · son kez 8 Aralık");
        assert.deepEqual(await ekran(y.href, ALL_BRANCHES, "tuzla"), ["2026-12-08", "2026-12-07", "2026-12-06"]);
        assert.doesNotMatch(y.neden, /“Tümü” seçiliyken/, "bu işletmede sayıldılar");
        assert.deepEqual(bul(await genelBakis("tuzla"), "tukenen"), [], "şube seçiliyken ekran şubesiz kaydı göstermez, not da saymaz");
        // Seçicisi olmayan işletmede harcama artışı "Tümü"nün tablosuyla aynı: işletme geneli kayıt da sayılır, bağlantı şubesiz
        const [g] = bul(await genelBakis(ALL_BRANCHES), "gider-artisi");
        const hucre = await scope.withBranchScope(ALL_BRANCHES, async () => {
          const m = await loadModel();
          return m.pnlValue(m.pnlMonth(GECMIS.Aralik), `expense:${reklam}`).value!;
        });
        assert.ok(nb(g.rakam).startsWith(nb(paraBicimi("TRY").tl(hucre))), `${g.rakam} ↔ ${hucre}`);
        assert.equal(g.href, "/panel/gelir-gider?yil=2026&ay=2026-12");
        assert.doesNotMatch(g.neden, /işletme geneli/);
        // Online kanal açılınca seçici çizilir: harcama Tuzla'nın görünümüyle ve bağlantısıyla, işaretlerin bağlantısı yine şubesiz
        await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "online"));
        const kanalli = await genelBakis(ALL_BRANCHES);
        assert.deepEqual([...bul(kanalli, "gider-artisi"), ...bul(kanalli, "tukenen")].map((i) => i.href), ["/panel/gelir-gider?yil=2026&ay=2026-12&sube=tuzla", y.href]);
        assert.match(nb(bul(kanalli, "gider-artisi")[0].rakam), /^24\.300 ₺/);
      } finally {
        await db.update(s.branches).set({ active: true }).where(otekiler);
      }
    });

    test("karaoke: boş saatler Doluluk ekranının okuyucusundan; yalnız karaokenin şubesinde", async () => {
      const [x] = bul(await genelBakis("tuzla"), "karaoke-bos");
      const { loadOccupancySessions, readKaraokeHours } = await import("../src/server/karaoke/occupancy");
      const p = resolvePeriod("4h", undefined, NOW.getTime());
      const { start, end } = periodBounds(p);
      const { grid, summary } = computeOccupancy(await loadOccupancySessions(new Date(start), new Date(end)), p, { hours: (await readKaraokeHours()).hours, rooms: KARAOKE_ROOMS });
      const b = emptiestBlock(grid)!;
      assert.equal(x.baslik, `karaoke Pazartesi–Perşembe ${b.h0}–${b.h1} arası ${percentText(b.ratio)} dolu`);
      assert.ok(x.rakam.endsWith(percentText(summary.ratio!)), x.rakam);
      assert.deepEqual(bul(await genelBakis("marina"), "karaoke-bos"), []);
      assert.deepEqual(bul(await genelBakis(ALL_BRANCHES), "karaoke-bos").map((i) => [i.id, i.baslik.startsWith("Tuzla: karaoke")]), [["karaoke-bos:tuzla", true]]);
    });

    test("yabancı para birimli şube: yalnız harcama artışı, kendi biriminde ve yalnız panelin kendi kategorisiyle (Maaşlar orada kapalı); işlem geçmişi ve karaoke okunmaz. Mağazada tükenen ve karaoke yok", async () => {
      const { sonuc, giden } = await sorgulari(() => yabanci("nairobi"));
      const yeni = sonuc!.items.filter((x) => ["gider-artisi", "nakit", "tukenen", "karaoke-bos"].includes(x.tur));
      assert.deepEqual(yeni.map((x) => x.id), ["gider-artisi:nairobi"]);
      assert.match(nb(yeni[0].rakam), /^24\.300 KES/);
      assert.match(yeni[0].baslik, /^“Bakım & onarım” harcaması/);
      assert.doesNotMatch(JSON.stringify(sonuc), /Tanıtım|97\.000/);
      assert.doesNotMatch(JSON.stringify(yeni), /₺|TL/);
      assert.deepEqual(giden.filter((q) => /from "(activity_log|karaoke_sessions)"/.test(q)), []);
      const dukkan = await sorgulari(() => genelBakis("dukkan"));
      assert.deepEqual(dukkan.sonuc!.items.filter((x) => ["gider-artisi", "nakit", "tukenen", "karaoke-bos"].includes(x.tur)).map((x) => x.id), ["gider-artisi:dukkan"]);
      assert.deepEqual(dukkan.giden.filter((q) => /from "(activity_log|karaoke_sessions)"/.test(q)), []);
    });

    test("Bugün'ün çağrısı yeni türler için hiç sorgu yapmaz ve onları göstermez; Genel bakış en çok dört küçük sorgu ekler; online kanalda null", async () => {
      const bugun = await sorgulari(() => scope.withBranchScope(ALL_BRANCHES, () => load({ now: NOW, dil: "tr" })));
      assert.deepEqual(bugun.giden.filter((q) => EK_SORGU.test(q)), []);
      assert.deepEqual(bugun.sonuc!.items.filter((x) => ["gider-artisi", "nakit", "tukenen", "karaoke-bos"].includes(x.tur)), []);
      const model = await scope.withBranchScope("tuzla", () => loadModel());
      const yalin = await sorgulari(() => scope.withBranchScope("tuzla", () => load({ now: NOW })));
      const genel = await sorgulari(() => scope.withBranchScope("tuzla", () => load({ now: NOW, model, priceAlerts: { impacts: [] } as never })));
      assert.equal(genel.giden.length - yalin.giden.length, 4, genel.giden.join("\n"));
      const ek = genel.giden.filter((q) => EK_SORGU.test(q));
      assert.deepEqual(ek.filter((q) => /from "staff"/.test(q)), ['(select "name" from "staff") union (select "name" from "users")'], "personelin ve hesapların yalnız adı okunur, ücreti okunmaz");
      const gecmis = ek.find((q) => /from "activity_log"/.test(q))!;
      assert.doesNotMatch(gecmis.slice(0, gecmis.indexOf(" from ")), /user/, "işareti yapan okunmaz");
      assert.equal(await genelBakis("online"), null);
    });

    test("nakit: ilk eksi gün Nakit planı'nın kendi planından; şubenin akışında ve plan verilmeyince yok", async () => {
      const bugun = businessDate(new Date());
      await db.insert(s.integrationState).values({ key: "cashflow.plan", value: { balance: 1_000, balanceDate: bugun, excluded: [] } }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: { balance: 1_000, balanceDate: bugun, excluded: [] } } });
      await db.insert(s.invoices).values({ date: bugun, supplier: "Deneme Toptan", category: "Hammadde & İçecek", amount: 5_000_000, vat: 0, payable: 5_000_000, unpaid: true, dueDate: addDays(bugun, 3), branchId: "tuzla", companyWide: false } as never);
      const alan = await scope.withBranchScope(ALL_BRANCHES, () => loadAreaCashPlan(ALL_BRANCHES));
      const eksi = alan.view.plan.firstNegative!;
      assert.ok(eksi, "plan eksiye düşer");
      const [x] = bul(await genelBakis(ALL_BRANCHES, { nakit: alan }), "nakit");
      assert.equal(x.id, "nakit:isletme");
      assert.equal(x.baslik, `İşletme geneli: ${dayLocativeTR(eksi.date)} para yetmeyebilir`);
      assert.ok(x.rakam.includes(`−${paraBicimi("TRY").tl(-eksi.balance)}`), x.rakam);
      assert.doesNotMatch(JSON.stringify(x), /Deneme Toptan/);
      const sube = await scope.withBranchScope("tuzla", () => loadAreaCashPlan("tuzla"));
      assert.ok(sube.flow);
      assert.deepEqual(bul(await genelBakis("tuzla", { nakit: sube }), "nakit"), [], "şubenin akışında bakiye yok");
      assert.deepEqual(bul(await genelBakis("tuzla", { nakit: { view: alan.view, flow: sube.flow } }), "nakit"), [], "akış, planı ne derse desin firmanın uyarısı değildir");
      assert.equal(bul(await genelBakis("tuzla", { nakit: alan }), "nakit")[0]?.baslik, x.baslik, "şube seçiliyken firma kipi: yine işletme geneli");
      assert.deepEqual(bul(await scope.withBranchScope("nairobi", async () => load({ now: NOW, giderModeli: await loadModel(), nakit: alan })), "nakit"), [], "yabancı şubede Türk lirası planı yok");
      assert.deepEqual(bul(await genelBakis(ALL_BRANCHES), "nakit"), []);
    });

    test("bir kaynak okunamazsa yalnız onun notu düşer; kişi adları okunamazsa harcama notu da (ad elenemez)", async () => {
      const model = await scope.withBranchScope("tuzla", () => loadModel());
      const marina = await scope.withBranchScope("marina", () => loadModel());
      const turleri = async (kapsam: string, m: typeof model) => (await scope.withBranchScope(kapsam, () => load({ now: NOW, model: m, priceAlerts: { impacts: [] } as never })))!.items.map((x) => x.tur as string);
      const tam = await turleri("tuzla", model);
      assert.ok(tam.includes("gider-artisi") && tam.includes("karaoke-bos"));
      const hata = console.error;
      console.error = () => {};
      try {
        for (const [tablo, kapsam, m, dusen] of [["staff", "tuzla", model, "gider-artisi"], ["karaoke_sessions", "tuzla", model, "karaoke-bos"], ["activity_log", "marina", marina, "tukenen"]] as const) {
          const once = await turleri(kapsam, m);
          assert.ok(once.includes(dusen), dusen);
          await db.execute(sql.raw(`alter table ${tablo} rename to ${tablo}_x`));
          try {
            assert.deepEqual(await turleri(kapsam, m), once.filter((t) => t !== dusen), tablo);
          } finally {
            await db.execute(sql.raw(`alter table ${tablo}_x rename to ${tablo}`));
          }
        }
      } finally {
        console.error = hata;
      }
    });
  });
});
