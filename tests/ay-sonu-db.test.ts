// Ay sonu tahmini kartı gerçek Postgres'te ve gerçek sayfalarla (docs/planlar/ay-sonu-tahmini.md §15.3, §15.4, §9 hedef kâr; kullanıcı belgesi docs/AY-SONU-TAHMINI.md). Saat süren ayın 21'ine sabitlenir (mock.timers, yalnız Date). Tohum:
// iki fiziksel şube (Tuzla eski, Marina yeni açılmış), son 8 haftanın kasa raporları, kapalı günler (special_days'e
// doğrudan; biri geçmiş, biri ileri tarihli), sabit giderler (biri işletme geneli), bir çalışan, bir "her ay girilir"
// kategori. Denetlenen:
// - Gelir-gider (yönetici; "Tümü" ve şube): kartın "Bugüne kadar net"i aynı ayın KÂR / ZARAR hücresi; kâr tahmini
//   aySonuOf(model) ile aynı.
// - Genel bakış (yönetici): kart ve "Ay sonu tahmini kâr/zarar" KPI'ı aynı orta tahmini taşır; eski "gidişatı" kartı yok;
//   başabaş KPI'ının adı "Olağan bir ayda günlük başabaş".
// - Kapalı gün okuması Özel günler ekranından değil tablodan; online kanalda iki ekranda da kart yok.
// - Roller: muhasebeci Gelir-gider'de kartı görür (kişi adı, kişisel ücret ve "Hedef kâr" yok), Genel bakış'a giremez; müdür
//   iki ekrana da giremez.
// - Hedef kâr (§9): yönetici kapsam başına kaydeder ve kaldırır (işlem geçmişine satır), kart kapsamın hedefini okur;
//   muhasebeci ve müdür reddedilir, bilinmeyen şube ve geçersiz tutar reddedilir; Ayarlar'ın genel kaydı anahtara dokunmaz.
// Bütün tutarlar ve adlar uydurmadır.
//
// AY_SONU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: AY_SONU_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ay-sonu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { AySonu } from "../src/lib/calc/ay-sonu";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { tl } from "../src/lib/format";
import { addDays } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.AY_SONU_TEST_DATABASE_URL;
const DB_NAME = `laffogato_ay_sonu_${process.pid}`;
const SECRET = "ay-sonu-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar";
/** Süren ay ve "şimdi": 21 Kasım 2026, İstanbul 12:00 (iş günü 21 Kasım) */
const MONTH = "2026-11";
const NOW = new Date("2026-11-21T09:00:00Z");
const THROUGH = "2026-11-20";
/** Kişi: adı ve ücreti sayfada yalnız maaşı görene (muhasebecinin kartında hiç) */
const WORKER = { name: "Nevra Uydurmaca", netSalary: 33_333 };
/** Tuzla'nın günlük cirosu haftanın gününe göre (0 pazar) */
const TUZLA_DAY = [52_000, 21_000, 20_000, 22_000, 25_000, 30_000, 41_000];

const span = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** Tarayıcının çerez kutusu: dal.ts cookies() ile bunu okur ve yazar */
class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

/** Ağaçta `pick(props)` tutan ilk öğenin prop'ları (sunucu bileşenleri çağrılmadan durur: ağaç sayfanın döndürdüğü) */
function findProps<T>(node: unknown, pick: (p: Record<string, unknown>) => boolean, seen = new WeakSet<object>()): T | null {
  if (!node || typeof node !== "object" || seen.has(node)) return null;
  seen.add(node);
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props && pick(props)) return props as T;
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith("_")) continue;
    const hit = findProps<T>(v, pick, seen);
    if (hit) return hit;
  }
  return null;
}
/** Ağaçtaki bütün metinler (bölünmez boşluk düz) */
function strings(node: unknown, out: string[] = [], seen = new WeakSet<object>()): string[] {
  if (typeof node === "string") out.push(node.replace(/ /g, " "));
  else if (node && typeof node === "object" && !seen.has(node)) {
    seen.add(node);
    for (const [k, v] of Object.entries(node)) if (!k.startsWith("_") && k !== "$$typeof") strings(v, out, seen);
  }
  return out;
}
const isCard = (p: Record<string, unknown>) => p.place !== undefined && p.data !== undefined && (p.data as AySonu).todate !== undefined;
const isGrid = (p: Record<string, unknown>) => Array.isArray(p.sections) && p.months !== undefined;
const isThirdStat = (p: Record<string, unknown>) => "aySonu" in p && "d" in p;

describe("Ay sonu tahmini kartı: veritabanında, iki ekran ve roller", { skip: !SERVER_URL && "AY_SONU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let dataset: typeof import("../src/server/data/dataset");
  let aySonuOf: typeof import("../src/lib/calc/ay-sonu").aySonuOf;
  let businessDate: typeof import("../src/lib/cash-report").businessDate;
  let PnlPage: typeof import("../src/app/panel/gelir-gider/page").default;
  let DashboardPage: typeof import("../src/app/panel/page").default;
  let AySonuCard: typeof import("../src/app/panel/ay-sonu-card").AySonuCard;
  let saveProfitTarget: typeof import("../src/server/actions/ay-sonu").saveProfitTarget;
  let jar = new Jar();
  const ids = { ali: 0, zeynep: 0, mert: 0 };

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    // Stil modülleri (Genel bakış'ın grafik bileşenleri): sınıf adı yerine adın kendisi
    require.extensions[".css"] = (m) => {
      m.exports = new Proxy({}, { get: (_, key) => (typeof key === "string" ? key : undefined) });
    };
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/navigation", {
      ...require("next/navigation"),
      redirect: (to: string) => {
        throw Object.assign(new Error(`NEXT_REDIRECT ${to}`), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });

    // Şubeler: Tuzla eski, Marina 5 Kasım'da açıldı (yeni: kalan günleri kaba tahmin)
    for (const b of DEFAULT_BRANCHES) {
      const openedOn = b.id === "marina" ? "2026-11-05" : null;
      await db
        .insert(s.branches)
        .values({ ...b, openedOn, active: true })
        .onConflictDoUpdate({ target: s.branches.id, set: { active: true, openedOn } });
    }
    const users = await db
      .insert(s.users)
      .values([
        { name: "Ali", email: "ali@ornek.invalid", passwordHash: "x", role: "admin" },
        { name: "Zeynep", email: "zeynep@ornek.invalid", passwordHash: "x", role: "accountant" },
        { name: "Mert", email: "mert@ornek.invalid", passwordHash: "x", role: "manager", branchId: "tuzla" },
      ])
      .returning({ id: s.users.id });
    Object.assign(ids, { ali: users[0].id, zeynep: users[1].id, mert: users[2].id });

    // Kasa raporları: Tuzla 8 haftadan uzun (11 Kasım kapalıydı: raporu yok), Marina açılışından beri
    const tuzlaDays = span("2026-09-14", THROUGH).filter((d) => d !== "2026-11-11");
    const marinaDays = span("2026-11-05", THROUGH);
    await db.insert(s.cashReports).values([
      ...tuzlaDays.map((date) => {
        const z = TUZLA_DAY[weekday(date)];
        return { date, branchId: "tuzla", zTotal: z, card: z * 0.6, cash: z * 0.4, mealCard: 0, discounts: 0, offRevenue: 0, submittedByName: "Kasa" };
      }),
      ...marinaDays.map((date) => ({ date, branchId: "marina", zTotal: 12_000, card: 7_000, cash: 5_000, mealCard: 0, discounts: 0, offRevenue: 0, submittedByName: "Kasa" })),
    ]);
    // Kapalı günler tablodan (Özel günler ekranına bağlı değil): Tuzla 11 Kasım (geçmiş) ve 25 Kasım (ileri tarihli)
    await db.insert(s.specialDays).values([
      { dateFrom: "2026-11-11", dateTo: "2026-11-11", kind: "kapali", title: "Tadilat", createdByName: "Ali", branchId: "tuzla" },
      { dateFrom: "2026-11-25", dateTo: "2026-11-25", kind: "kapali", title: "İlaçlama", createdByName: "Ali", branchId: "tuzla" },
    ]);
    // Sabit giderler: Tuzla'nın kirası, işletme geneli elektrik
    await db.insert(s.fixedExpenses).values([
      { name: "Kira", section: "kira", period: "aylik", amount: 90_000, branchId: "tuzla", sortOrder: 1 },
      { name: "Elektrik", section: "faturalar", period: "aylik", amount: 30_000, branchId: null, sortOrder: 2 },
    ]);
    await db.insert(s.staff).values({ name: WORKER.name, branchId: "tuzla", netSalary: WORKER.netSalary, extras: 0, sortOrder: 1 });
    // "Her ay girilir" kategori: Ekim'de girildi, Kasım'da henüz yok (tahmin edilen kalem)
    const [cat] = await db.insert(s.expenseCategories).values({ name: "Reklam", section: "genel", panelGroup: "reklam", monthly: true }).returning({ id: s.expenseCategories.id });
    await db.insert(s.expenseEntries).values({ date: "2026-10-01", categoryId: cat.id, amount: 10_000, branchId: null });

    dal = await import("../src/server/auth/dal");
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
    dataset = await import("../src/server/data/dataset");
    aySonuOf = (await import("../src/lib/calc/ay-sonu")).aySonuOf;
    businessDate = (await import("../src/lib/cash-report")).businessDate;
    PnlPage = (await import("../src/app/panel/gelir-gider/page")).default;
    DashboardPage = (await import("../src/app/panel/page")).default;
    AySonuCard = (await import("../src/app/panel/ay-sonu-card")).AySonuCard;
    saveProfitTarget = (await import("../src/server/actions/ay-sonu")).saveProfitTarget;
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Bu tarayıcıda (yeni çerez kutusu) oturum */
  const signIn = async (k: keyof typeof ids) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
  };
  /** Sayfanın içeriği: <Suspense> içindeki sunucu bileşeni oturumla, verilen kapsamda çağrılır */
  const render = (Page: (p: never) => unknown, searchParams: Record<string, string>, scope: string): Promise<unknown> =>
    withBranchScope(scope, async () => {
      const outer = Page({ searchParams: Promise.resolve(searchParams) } as never) as ReactElement<{ children: ReactElement }>;
      const inner = outer.props.children;
      return await (inner.type as (p: unknown) => Promise<unknown>)(inner.props);
    });
  const gelirGider = (scope: string) => render(PnlPage as never, { yil: MONTH.slice(0, 4) }, scope);
  const genelBakis = (scope: string) => render(DashboardPage as never, {}, scope);
  const monthIdx = Number(MONTH.slice(5, 7)) - 1;

  for (const scope of [ALL_BRANCHES, "tuzla"]) {
    test(`Gelir-gider (yönetici, ${scope === ALL_BRANCHES ? "Tümü" : scope}): "Bugüne kadar net" aynı ayın KÂR / ZARAR hücresi; tahmin aySonuOf ile aynı`, async () => {
      await signIn("ali");
      const tree = await gelirGider(scope);
      const card = findProps<{ data: AySonu; role: string; place: string }>(tree, isCard);
      assert.ok(card, "kart ağaçta");
      assert.equal(card.place, "gelir-gider");
      assert.equal(card.data.state, "tahmin", "8 haftalık kasa geçmişiyle tahmin var");
      assert.ok(card.data.profit && card.data.breakEven, "kâr tahmini ve başabaş var");
      const grid = findProps<{ sections: { rows: { def: { key: string }; cells: { value: number | null }[] }[] }[] }>(tree, isGrid);
      assert.ok(grid, "tablo ağaçta");
      const profitCell = grid.sections.flatMap((x) => x.rows).find((r) => r.def.key === "profit")?.cells[monthIdx].value;
      assert.equal(typeof profitCell, "number", "Kasım'ın KÂR / ZARAR hücresi");
      assert.equal(card.data.todate.profit, profitCell, "Bugüne kadar net = Gelir-gider hücresi");
      // Kartın yazdığı tutar hücrenin tam lirası
      const html = renderToStaticMarkup(createElement(AySonuCard, { data: card.data, role: "admin", place: "gelir-gider" })).replace(/ /g, " ");
      const shown = profitCell! < 0 ? `−${tl(-profitCell!)}` : tl(profitCell!);
      assert.ok(html.includes(shown.replace(/ /g, " ")), `kartta ${shown}`);
      // Aynı kapsamın modeliyle aySonuOf: aynı tahmin
      const model = await withBranchScope(scope, () => dataset.loadModel({ personal: true }));
      const expected = aySonuOf(model, { today: businessDate(), target: null });
      assert.ok(expected, "aySonuOf bir sonuç verdi");
      assert.equal(card.data.state, expected.state);
      assert.deepEqual(card.data.profit, expected.profit);
      assert.deepEqual(card.data.breakEven, expected.breakEven);
    });
  }

  test("kapalı gün okuması tablodan: ileri tarihli kapalı gün kalan günlere girmez; şube 'Tümü'de kendi kapalı günüyle", async () => {
    await signIn("ali");
    const tuzla = findProps<{ data: AySonu }>(await gelirGider("tuzla"), isCard)!.data;
    assert.ok(tuzla.remaining.closed.some((c) => c.date === "2026-11-25"), "25 Kasım kapalı");
    assert.equal(tuzla.remaining.days, 9, "21–30 Kasım, 25'i hariç");
    assert.ok(!tuzla.remaining.dayList.some((d) => d.date === "2026-11-25"));
    // 11 Kasım kapalı işaretli: raporu yok ama eksik gün sayılmaz
    assert.ok(!tuzla.notes.some((n) => n.code === "eksik-gun"));
    const all = findProps<{ data: AySonu }>(await gelirGider(ALL_BRANCHES), isCard)!.data;
    // "Tümü"de 25 Kasım'da Marina açık: kalan gün sayılır, Tuzla'nın o günü kapalı
    assert.equal(all.remaining.days, 10);
    assert.ok(all.remaining.closed.some((c) => c.date === "2026-11-25" && c.branchId === "tuzla"));
    // İki şube de tahmine kendi geçmişiyle katılır (Marina 5 Kasım'da açıldı: açılış günü geçmişe girmez)
    assert.deepEqual(
      all.basis.branches.map((b) => b.id),
      ["tuzla", "marina"],
    );
    assert.ok(all.basis.branches.find((b) => b.id === "marina")!.observed <= 15, "Marina'nın açılış günü sayılmadı");
  });

  test("Genel bakış (yönetici): kart ve 'Ay sonu tahmini kâr/zarar' aynı orta tahmin; eski gidişat kartı yok; başabaşın yeni adı", async () => {
    await signIn("ali");
    const tree = await genelBakis(ALL_BRANCHES);
    const card = findProps<{ data: AySonu; place: string }>(tree, isCard);
    assert.ok(card, "kart ağaçta");
    assert.equal(card.place, "genel-bakis");
    const third = findProps<{ aySonu: AySonu | null }>(tree, isThirdStat);
    assert.ok(third, "üçüncü rakam (satış listesi yok)");
    assert.ok(third.aySonu?.profit, "üçüncü rakam tahmini taşır");
    assert.deepEqual(third.aySonu.profit, card.data.profit, "aynı tahmin");
    const text = strings(tree).join("\n");
    assert.ok(!text.includes("gidişatı"), "eski gidişat kartı yok");
    assert.ok(!text.includes("Zarar etmemek için günlük satış (başabaş)"), "eski ad yok");
    assert.ok(text.includes("Olağan bir ayda günlük başabaş"), "yeni ad");
  });

  test("online kanal seçiliyken iki ekranda da kart yok", async () => {
    await signIn("ali");
    assert.equal(findProps(await gelirGider("online"), isCard), null);
    assert.equal(findProps(await genelBakis("online"), isCard), null);
  });

  test("muhasebeci: Gelir-gider'de kartı görür; kişi adı, kişisel ücret ve 'Hedef kâr' yok; Genel bakış'a giremez", async () => {
    await signIn("ali");
    const adminCard = findProps<{ data: AySonu }>(await gelirGider(ALL_BRANCHES), isCard)!.data;
    await signIn("zeynep");
    const me = await dal.getCurrentUser();
    assert.equal(me?.role, "accountant");
    const tree = await gelirGider(ALL_BRANCHES);
    const card = findProps<{ data: AySonu; role: string }>(tree, isCard);
    assert.ok(card, "muhasebeci kartı görür");
    assert.equal(card.role, "accountant");
    // Aynı rakamlar (kart yeni bir rakam açmaz; personel toplamın içinde)
    assert.equal(card.data.todate.profit, adminCard.todate.profit);
    assert.deepEqual(card.data.profit, adminCard.profit);
    const html = renderToStaticMarkup(createElement(AySonuCard, { data: card.data, role: "accountant", place: "gelir-gider" }));
    const payload = JSON.stringify(card.data) + html;
    for (const v of ["Nevra", "Uydurmaca", "33.333", "33333"]) assert.ok(!payload.includes(v), `${v} kartta`);
    assert.doesNotMatch(html, /Hedef kâr/);
    assert.equal(findProps<{ actions?: unknown }>(tree, isCard)?.actions ?? null, null, "muhasebeciye Hedef kâr düğmesi yok");
    await assert.rejects(genelBakis(ALL_BRANCHES), /NEXT_REDIRECT/);
  });

  test("hedef kâr: yönetici kapsam başına kaydeder ve kaldırır; kart kapsamın hedefini okur; öbür roller ve geçersiz girdi reddedilir", async () => {
    const stored = async () => (await db.select().from(s.settings).where(eq(s.settings.key, "aySonuHedef")))[0]?.value ?? null;
    const denied = async (input: { scope: string; amount: number | null }) => {
      const r = await saveProfitTarget(input).catch((e: unknown) => e);
      assert.ok(!(r && typeof r === "object" && "ok" in r && r.ok === true), `reddedilmeli: ${JSON.stringify(input)}`);
    };
    await signIn("ali");
    // Genel bakış'ta yöneticiye düğme var, hedef yokken satır yok
    const before = findProps<{ data: AySonu; actions?: { props: { id: string; name: string; amount: number | null } } }>(await genelBakis("tuzla"), isCard)!;
    assert.deepEqual(before.actions?.props, { id: "tuzla", name: "Tuzla", amount: null });
    assert.equal(before.data.target, null);

    assert.deepEqual(await saveProfitTarget({ scope: "tuzla", amount: 40_000 }), { ok: true, data: null });
    assert.deepEqual(await saveProfitTarget({ scope: ALL_BRANCHES, amount: 60_000 }), { ok: true, data: null });
    assert.deepEqual(await stored(), { tuzla: 40_000, [ALL_BRANCHES]: 60_000 });
    const tuzla = findProps<{ data: AySonu; actions?: { props: { amount: number | null } } }>(await gelirGider("tuzla"), isCard)!;
    assert.equal(tuzla.data.target?.amount, 40_000, "şubenin kendi hedefi");
    assert.equal(tuzla.actions?.props.amount, 40_000);
    assert.equal(findProps<{ data: AySonu }>(await gelirGider(ALL_BRANCHES), isCard)!.data.target?.amount, 60_000, "Tümü'nün hedefi şubelerin toplamı değil");
    assert.equal(findProps<{ data: AySonu }>(await gelirGider("marina"), isCard)!.data.target, null, "Marina'nın hedefi yok");
    const html = renderToStaticMarkup(createElement(AySonuCard, { data: tuzla.data, role: "admin", place: "gelir-gider" })).replace(/ /g, " ");
    assert.ok(html.includes(`Hedef kâr ${tl(40_000).replace(/ /g, " ")} için günde en az`), "kartın hedef satırı");
    const log = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Hedef kâr"));
    assert.deepEqual(log.map((l) => l.detail?.replace(/ /g, " ")).sort(), [`Tuzla: yok → ${tl(40_000)}`, `Tümü: yok → ${tl(60_000)}`].map((x) => x.replace(/ /g, " ")).sort());
    assert.equal(log.find((l) => l.detail?.startsWith("Tuzla"))?.branchId, "tuzla");

    // Geçersiz girdi: tutar sıfır ya da eksi, bilinmeyen şube, online kanal
    await denied({ scope: "tuzla", amount: 0 });
    await denied({ scope: "tuzla", amount: -5 });
    await denied({ scope: "yok-boyle-sube", amount: 10_000 });
    await denied({ scope: "online", amount: 10_000 });
    // Muhasebeci ve müdür: yazamaz, değer değişmez
    await signIn("zeynep");
    await denied({ scope: ALL_BRANCHES, amount: 1 });
    await signIn("mert");
    await denied({ scope: "tuzla", amount: 1 });
    assert.deepEqual(await stored(), { tuzla: 40_000, [ALL_BRANCHES]: 60_000 });

    // Kaldırma: yalnız o kapsam; son kapsam kalkınca satır silinir
    await signIn("ali");
    assert.deepEqual(await saveProfitTarget({ scope: "tuzla", amount: null }), { ok: true, data: null });
    assert.deepEqual(await stored(), { [ALL_BRANCHES]: 60_000 });
    assert.deepEqual(await saveProfitTarget({ scope: ALL_BRANCHES, amount: null }), { ok: true, data: null });
    assert.equal(await stored(), null);
    assert.equal(findProps<{ data: AySonu }>(await gelirGider("tuzla"), isCard)!.data.target, null);
  });

  test("müdür: Gelir-gider'e ve Genel bakış'a giremez (kart hiçbir yoldan gitmez)", async () => {
    await signIn("mert");
    await assert.rejects(gelirGider("tuzla"), /NEXT_REDIRECT/);
    await assert.rejects(genelBakis("tuzla"), /NEXT_REDIRECT/);
  });
});
